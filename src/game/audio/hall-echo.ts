import { createRandom } from "../../sim/random";

/**
 * The echo of the range's three halls. Every sound of the range goes through the
 * room one stands in: shots, reloads, steps, hits and kills; the buttons of the
 * menu and the signals of the range do not. The room is worked out in code while
 * loading, there is no file. Outdoors there is none.
 *
 * It hangs on the sound context, so it stands in a pause like all sounds, and
 * `cut` ends it at once on the way to the menu.
 */

export type HallEchoId = "range" | "bots" | "drones";

type Room = {
  /** Metres to the walls at the sides, behind the shooter and past the targets. */
  side: number;
  back: number;
  ahead: number;
  /** The echo is 60 dB down after this long (seconds). */
  fallsS: number;
};

const CEILING = 7;
const EAR = 1.6;
const SOUND_SPEED = 343;

const ROOMS: Record<HallEchoId, Room> = {
  range: { side: 33.5, back: 9, ahead: 76, fallsS: 1.05 },
  bots: { side: 22, back: 9, ahead: 38, fallsS: 0.8 },
  drones: { side: 22, back: 9, ahead: 40, fallsS: 0.85 },
};
const HALL_IDS = Object.keys(ROOMS) as HallEchoId[];
/** The walls between the halls. */
const BETWEEN = 33.75;

/** Which hall a place of the range lies in. */
export const echoAt = (x: number): HallEchoId => (x < -BETWEEN ? "drones" : x > BETWEEN ? "bots" : "range");

export const ECHO = {
  /** How much of a shot goes into the room; of one that follows another within `sprayS` this share of it, or a long spray blurs. */
  shots: 0.4,
  sprayShare: 0.5,
  sprayS: 0.25,
  steps: 0.5,
  /** Hits and kills: the further away it happens, the more of it is room. */
  hitNear: 0.25,
  hitFar: 0.7,
  farMetres: 45,
  /** From one hall to the next (seconds). */
  changeS: 0.15,
  /** The echo recorded with each gun is that of a forest: this share of it is left in a hall. A phone's short room needs more of it. */
  forest: 0.35,
  forestShort: 0.6,
} as const;

/**
 * A phone gets the first part of the room, in mono. A room costs Chrome a lot of memory, by its length:
 * 17 MB for this one, 33 for twice as long, and 68 for the one of a PC.
 */
const SHORT = { lastsS: 0.3, falls: 0.6 } as const;
/** The loudness the numbers above were found with. */
const LEVEL = 0.1;
const RATE = 48_000;
/** After this long nothing is left of any room. */
const RUNG_OUT_S = 2;
/** ... and how much of a sound a wall throws back. */
const WALL = 1.1;

/** What a clap sounds like in the hall: soft noise that falls off and grows duller, and the first repeat of each wall. */
export function makeEcho(id: HallEchoId, rate: number, short: boolean): Float32Array<ArrayBuffer>[] {
  const { side, back, ahead, fallsS } = ROOMS[id];
  const falls = short ? fallsS * SHORT.falls : fallsS;
  const lasts = short ? SHORT.lastsS : falls * 1.2;
  const walls: readonly (readonly [number, number])[] = [
    [2 * (CEILING - EAR), 0.34], [2 * back, 0.3], [2 * side, 0.22], [2 * ahead, 0.26],
  ];
  const random = createRandom(7);
  const length = Math.floor(lasts * rate);
  // As loud, and as dull, at any rate of the device.
  const level = LEVEL * Math.sqrt(RATE / rate);
  const per = RATE / rate;
  return Array.from({ length: short ? 1 : 2 }, (_, channel) => {
    const data = new Float32Array(length);
    let dull = 0;
    let slow = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / rate;
      const open = 1 - (1 - Math.min(0.9, 0.55 * Math.exp(-t * 2.6) + 0.06)) ** per;
      dull += (random() * 2 - 1 - dull) * open;
      // Without the deepest part, which would drone under a spray.
      slow += (dull - slow) * 0.018 * per;
      const grown = Math.min(1, t / 0.04);
      const ends = Math.min(1, (lasts - t) / 0.05);
      data[i] = (dull - slow) * 10 ** ((-3 * t) / falls) * grown * ends * level;
    }
    for (const [metres, loud] of walls) {
      // The two ears hear each wall a little apart.
      const at = Math.floor((metres / SOUND_SPEED) * rate) + channel * Math.round(0.0008 * rate);
      const burst = Float32Array.from({ length: Math.floor(0.005 * rate) }, (_, i) => (random() * 2 - 1) * Math.exp(-i / (0.00094 * rate)));
      const own = Math.sqrt(burst.reduce((sum, value) => sum + value * value, 0));
      for (let i = 0; i < burst.length && at + i < length; i += 1) data[at + i] += (burst[i] / own) * loud * WALL;
    }
    return data;
  });
}

type Buses = { gun: AudioNode; steps: AudioNode; hits: readonly AudioNode[] };

export class HallEcho {
  private readonly shots: GainNode;
  private steps: GainNode;
  private hits: GainNode;
  /** What all three go into, and what comes out of the rooms. */
  private readonly input: GainNode;
  private output: GainNode;
  private readonly buffers = new Map<HallEchoId, AudioBuffer>();
  /** The room he is in and, until it has rung out, the one he left. */
  private readonly rooms = new Map<HallEchoId, { door: GainNode; room: ConvolverNode }>();
  private hall: HallEchoId | null = null;
  private lastShotS = -1;
  private changedS = 0;

  constructor(private readonly context: BaseAudioContext, private readonly destination: AudioNode, private readonly short: boolean) {
    const gain = (value: number) => {
      const node = context.createGain();
      node.gain.value = value;
      return node;
    };
    this.input = gain(1);
    this.output = gain(1);
    this.output.connect(destination);
    this.shots = gain(ECHO.shots);
    this.steps = gain(ECHO.steps);
    this.hits = gain(ECHO.hitNear);
    for (const send of [this.shots, this.steps, this.hits]) send.connect(this.input);
  }

  /** The ways the sounds go. A bus that was made anew is given again. */
  listen({ gun, steps, hits }: Partial<Buses>) {
    gun?.connect(this.shots);
    steps?.connect(this.steps);
    for (const bus of hits ?? []) bus.connect(this.hits);
  }

  /** Works out what the three halls sound like, a few ms each: while loading, one at a time. */
  async build(): Promise<void> {
    for (const id of HALL_IDS) {
      this.getBuffer(id);
      await new Promise((resolve) => setTimeout(resolve));
    }
  }

  private getBuffer(id: HallEchoId): AudioBuffer {
    let buffer = this.buffers.get(id);
    if (!buffer) {
      const data = makeEcho(id, this.context.sampleRate, this.short);
      buffer = this.context.createBuffer(data.length, data[0].length, this.context.sampleRate);
      for (let i = 0; i < data.length; i += 1) buffer.copyToChannel(data[i], i);
      this.buffers.set(id, buffer);
    }
    return buffer;
  }

  /** `open`: how far its door is at first. */
  private open(id: HallEchoId, open: number) {
    const room = this.context.createConvolver();
    room.normalize = false;
    room.buffer = this.getBuffer(id);
    const door = this.context.createGain();
    door.gain.value = open;
    this.input.connect(door).connect(room).connect(this.output);
    this.rooms.set(id, { door, room });
  }

  private close(id: HallEchoId) {
    const entry = this.rooms.get(id);
    if (!entry) return;
    this.input.disconnect(entry.door);
    entry.door.disconnect();
    entry.room.disconnect();
    this.rooms.delete(id);
  }

  get isInside(): boolean {
    return this.hall !== null;
  }

  /** Where he stands; null: outdoors. What still sounds in the old hall fades there by itself. */
  enter(hall: HallEchoId | null) {
    if (hall === this.hall) return;
    const left = this.hall;
    this.hall = hall;
    const now = this.context.currentTime;
    this.changedS = now;
    for (const id of this.rooms.keys()) if (id !== hall && id !== left) this.close(id);
    if (hall && !this.rooms.has(hall)) this.open(hall, 0);
    // Down to nothing at all, or a room that is left would be worked out for ever.
    for (const [id, { door: { gain } }] of this.rooms) {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
      gain.linearRampToValueAtTime(id === hall ? 1 : 0, now + ECHO.changeS);
    }
  }

  /** Before each shot. */
  shot() {
    const now = this.context.currentTime;
    if (this.rooms.size > (this.hall ? 1 : 0) && now - this.changedS > RUNG_OUT_S) {
      for (const id of this.rooms.keys()) if (id !== this.hall) this.close(id);
    }
    const goesOn = this.lastShotS >= 0 && now - this.lastShotS < ECHO.sprayS;
    this.lastShotS = now;
    this.shots.gain.setTargetAtTime(ECHO.shots * (goesOn ? ECHO.sprayShare : 1), now, 0.003);
  }

  /** Before the sound of a hit or a kill: how far from his ears it happens. */
  hitAt(metres: number) {
    const share = Math.min(1, Math.max(0, metres / ECHO.farMetres));
    this.hits.gain.setTargetAtTime(ECHO.hitNear + (ECHO.hitFar - ECHO.hitNear) * share, this.context.currentTime, 0.003);
  }

  /** Nothing of it is heard any more: the rooms are emptied by leaving them behind. */
  cut() {
    this.output.disconnect();
    this.output = this.context.createGain();
    this.output.connect(this.destination);
    this.lastShotS = -1;
    for (const id of this.rooms.keys()) this.close(id);
    if (this.hall) this.open(this.hall, 1);
  }
}
