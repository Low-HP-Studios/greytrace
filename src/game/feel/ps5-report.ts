/**
 * The messages that move the motors and triggers of a PS5 controller, as bytes.
 * Pure: `ps5-outlet.ts` sends them. Both files are loaded only once somebody
 * connects such a controller.
 *
 * Written from tables, no line is taken from anybody. The places of the bytes
 * agree in several public descriptions (named in the plan's study of the feel);
 * the maker has not published them, so only the four main trigger effects are
 * used and lights, microphone and speaker are never touched.
 */
import type { TriggerFeel } from "./feel-data";

const TABLE = new Uint32Array(256).map((_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

const crcStep = (crc: number, byte: number) => TABLE[(crc ^ byte) & 255] ^ (crc >>> 8);

/** The usual CRC-32 of the first `length` bytes, behind up to two others. */
export function crc32(bytes: Uint8Array, length = bytes.length, first = -1, second = -1): number {
  let crc = 0xffffffff;
  if (first >= 0) crc = crcStep(crc, first);
  if (second >= 0) crc = crcStep(crc, second);
  for (let i = 0; i < length; i += 1) crc = crcStep(crc, bytes[i]);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Whatever comes in, only a whole number inside the range goes out. */
const whole = (value: number, from: number, to: number) =>
  Math.min(to, Math.max(from, Math.round(Number.isFinite(value) ? value : from)));

const OFF = 0x05;
const WALL = 0x25;
const PUSH = 0x21;
const BEAT = 0x26;
/** A trigger's part of the message. */
const TRIGGER_BYTES = 11;
const ZONES = 10;

/** Writes one trigger's 11 bytes at `at`. */
export function writeTrigger(out: Uint8Array, at: number, feel: TriggerFeel): void {
  out.fill(0, at, at + TRIGGER_BYTES);
  const strength = whole(feel.strength, 0, 8);
  const hz = whole(feel.hz, 0, 255);
  if (feel.kind === "off" || strength === 0 || (feel.kind === "beat" && hz === 0)) {
    out[at] = OFF;
    return;
  }
  if (feel.kind === "wall") {
    const from = whole(feel.from, 2, 7);
    const zones = (1 << from) | (1 << whole(feel.to, from + 1, 8));
    out[at] = WALL;
    out[at + 1] = zones & 255;
    out[at + 2] = zones >> 8;
    out[at + 3] = strength - 1;
    return;
  }
  // One bit for each zone, and three bits of strength.
  let zones = 0;
  let strengths = 0;
  for (let zone = whole(feel.from, 0, ZONES - 1); zone < ZONES; zone += 1) {
    zones |= 1 << zone;
    strengths += (strength - 1) * 2 ** (3 * zone);
  }
  out[at] = feel.kind === "push" ? PUSH : BEAT;
  out[at + 1] = zones & 255;
  out[at + 2] = zones >> 8;
  for (let i = 0; i < 4; i += 1) out[at + 3 + i] = Math.floor(strengths / 2 ** (8 * i)) & 255;
  if (feel.kind === "beat") out[at + 9] = hz;
}

/** How a message goes out: its number, its length without the number, and where the common part begins. */
export type Way = Readonly<{ id: number; length: number; common: number }>;
export const CABLE: Way = { id: 0x02, length: 47, common: 0 };
export const BLUETOOTH: Way = { id: 0x31, length: 77, common: 2 };

export type Ps5State = {
  strong: number;
  weak: number;
  /** False: the browser drives the motors itself, and the message leaves them alone. */
  motors: boolean;
  /** The newer way to run them (firmware 2.21 and later, and every Edge). */
  newMotors: boolean;
  /** Only when that trigger changes, else null: it goes on as it is. */
  right: TriggerFeel | null;
  left: TriggerFeel | null;
};

/** Fills `out` for `sendReport(way.id, out)`. `count` goes up by one with every message (Bluetooth only). */
export function writeReport(out: Uint8Array, way: Way, state: Ps5State, count = 0): void {
  out.fill(0);
  const at = way.common;
  if (way === BLUETOOTH) {
    out[0] = (count & 15) << 4;
    out[1] = 0x10;
  }
  if (state.motors) {
    out[at] = state.newMotors ? 0x02 : 0x03;
    if (state.newMotors) out[at + 38] = 0x04;
    out[at + 2] = whole(state.weak * 255, 0, 255);
    out[at + 3] = whole(state.strong * 255, 0, 255);
  }
  if (state.right) {
    out[at] |= 0x04;
    writeTrigger(out, at + 10, state.right);
  }
  if (state.left) {
    out[at] |= 0x08;
    writeTrigger(out, at + 21, state.left);
  }
  if (way === BLUETOOTH) {
    const end = way.length - 4;
    const crc = crc32(out, end, 0xa2, way.id);
    for (let i = 0; i < 4; i += 1) out[end + i] = (crc >>> (8 * i)) & 255;
  }
}
