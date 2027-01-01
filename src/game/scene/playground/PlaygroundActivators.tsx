import { type RefObject, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CHALLENGES } from "../../challenges/challenges";
import { isRunUp, runKeys } from "../../challenges/run-store";
import { gameNow } from "../../game-clock";
import { registerProbeSource } from "../runtime/behaviour-probe";
import type { BulletHitListener } from "../runtime/ballistics";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import {
  ACTIVATOR_PLATE,
  ACTIVATOR_PLATES,
  type ActivatorPlate,
  PLAYGROUND_SECTION_IDS,
  PLAYGROUND_SECTIONS,
  type PlaygroundSectionId,
  SECTION_LIGHT,
  sectionContains,
} from "./layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  getPlaygroundHud,
  type PlaygroundHudState,
  subscribePlaygroundHud,
} from "./playground-store";
import { stepBotDifficulty, stepBotSpeed, toggleChallengePlates, togglePlaygroundSection } from "./sections";

/**
 * The in-world section switches: plates on a board at the wall behind the
 * shooter (hall/hall-pieces.ts), each with a lit target ring and a label, plus
 * each section's floor light strips. Shooting a toggle plate
 * turns its section on or off; the bot console's other two plates step the
 * bot speed and difficulty. Apart from those, in every area, one plate starts its
 * challenge (a triangle), and the one beside it switches all of these off and on.
 * During a challenge no plate answers. Else a plate answers only a player standing in its own
 * area, so no section is ever switched on from another one. Lit from the
 * playground store on change only; the frame loop runs just for the short
 * flash after a switch.
 *
 * Draw calls: one for all plate bodies (the bullet-hittable mesh), one glow
 * mesh per section (ring, dot and strips share the section's material), one
 * for the option rings, two for the challenges and one for all labels (a canvas atlas). One more mesh is
 * never drawn: the floor strips as bullets meet them.
 */

const OFF_GLOW = new THREE.Color("#3b4149");
const FLASH_GLOW = new THREE.Color("#ffffff");
const OPTION_GLOW = new THREE.Color("#d9dde2");
/** A start that does nothing. */
const CLOSED_GLOW = "#2b3036";
const PLATE_BODY = "#1f2328";
const FLASH_S = 0.28;
/** Pellets of one shotgun shot (or a fast spray) switch a plate once. */
const PLATE_DEBOUNCE_MS = 350;
/** A hit this close to a plate's centre counts for that plate. */
const PLATE_PICK_RADIUS = 0.62;
const STRIP_HEIGHT = 0.012;
/** The ring and the dot stand this far off a plate's face; the label lies between. */
const RAISED = 0.008;

const LABEL_W = 512;
const LABEL_H = 256;
/** Its two lines can be read from the firing line. */
const LABEL_SIZE = { width: 0.64, height: 0.32, y: -0.235 } as const;
const RING = { y: 0.165, outer: 0.19, width: 0.036, dot: 0.068 } as const;

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3(1, 1, 1);
const _offset = new THREE.Matrix4();

function plateMatrix(plate: ActivatorPlate, out: THREE.Matrix4) {
  _position.fromArray(plate.at);
  // They look toward the targets.
  _quat.setFromEuler(_euler.set(0, Math.PI, 0));
  return out.compose(_position, _quat, _scale);
}

function plateCenter(plate: ActivatorPlate, out: THREE.Vector3) {
  plateMatrix(plate, _matrix);
  return out.set(0, RING.y, 0).applyMatrix4(_matrix);
}

/** A box in the plate's frame (face at z = 0, +Z out of the face). */
function plateBox(plate: ActivatorPlate, w: number, h: number, d: number, x: number, y: number, z: number) {
  const geometry = new THREE.BoxGeometry(w, h, d);
  geometry.applyMatrix4(_offset.makeTranslation(x, y, z));
  geometry.applyMatrix4(plateMatrix(plate, _matrix));
  return geometry;
}

/** The lit target ring and centre dot on a plate face. */
function plateRing(plate: ActivatorPlate): THREE.BufferGeometry[] {
  const { outer, width, dot, y } = RING;
  const z = RAISED / 2;
  // The dot is a diamond: a square turned 45 degrees about the face normal.
  const dotGeometry = new THREE.BoxGeometry(dot * 2, dot * 2, RAISED);
  dotGeometry.rotateZ(Math.PI / 4);
  dotGeometry.translate(0, y, z);
  dotGeometry.applyMatrix4(plateMatrix(plate, _matrix));
  const parts = [
    plateBox(plate, outer * 2, width, RAISED, 0, y + outer - width / 2, z),
    plateBox(plate, outer * 2, width, RAISED, 0, y - outer + width / 2, z),
    plateBox(plate, width, outer * 2 - width * 2, RAISED, -outer + width / 2, y, z),
    plateBox(plate, width, outer * 2 - width * 2, RAISED, outer - width / 2, y, z),
    dotGeometry,
  ];
  return parts;
}

/** What starts something: a triangle that points on. */
function plateTriangle(plate: ActivatorPlate): THREE.BufferGeometry {
  const { outer, y } = RING;
  const shape = new THREE.Shape([[-0.75, 1], [-0.75, -1], [1, 0]].map(([x, up]) => new THREE.Vector2(x * outer, up * outer)));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: RAISED, bevelEnabled: false });
  geometry.translate(0, y, 0);
  geometry.applyMatrix4(plateMatrix(plate, _matrix));
  return geometry;
}

function stripBox(minX: number, maxX: number, minZ: number, maxZ: number) {
  const geometry = new THREE.BoxGeometry(maxX - minX, STRIP_HEIGHT, maxZ - minZ);
  geometry.translate((minX + maxX) / 2, STRIP_HEIGHT / 2, (minZ + maxZ) / 2);
  return geometry;
}

function merge(parts: THREE.BufferGeometry[]) {
  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function buildGeometry() {
  const body = merge(ACTIVATOR_PLATES.map((plate) =>
    plateBox(plate, ACTIVATOR_PLATE.width, ACTIVATOR_PLATE.height, ACTIVATOR_PLATE.depth, 0, 0, -ACTIVATOR_PLATE.depth / 2)
  ));
  const glow = {} as Record<PlaygroundSectionId, THREE.BufferGeometry>;
  for (const id of PLAYGROUND_SECTION_IDS) {
    const parts: THREE.BufferGeometry[] = [];
    for (const plate of ACTIVATOR_PLATES) {
      if (plate.section === id && plate.kind === "toggle") parts.push(...plateRing(plate));
    }
    for (const strip of PLAYGROUND_SECTIONS[id].strips) parts.push(stripBox(strip.minX, strip.maxX, strip.minZ, strip.maxZ));
    glow[id] = merge(parts);
  }
  const ofKind = (...kinds: ActivatorPlate["kind"][]) => ACTIVATOR_PLATES.filter((plate) => kinds.includes(plate.kind));
  const option = merge(ofKind("botSpeed", "botDifficulty").flatMap(plateRing));
  const challengeSwitch = merge(ofKind("challengeSwitch").flatMap(plateRing));
  const start = merge(ofKind("challenge").map(plateTriangle));

  // The strips stand a little proud of the floor: a bullet that went through them
  // left its mark underneath, out of sight.
  const stripStops = merge(PLAYGROUND_SECTION_IDS.flatMap((id) =>
    PLAYGROUND_SECTIONS[id].strips.map((strip) => stripBox(strip.minX, strip.maxX, strip.minZ, strip.maxZ))
  ));

  // Labels: one quad per plate, each on its own row of the atlas.
  const labelParts = ACTIVATOR_PLATES.map((plate, index) => {
    const geometry = new THREE.PlaneGeometry(LABEL_SIZE.width, LABEL_SIZE.height);
    const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
    const rows = ACTIVATOR_PLATES.length;
    for (let i = 0; i < uv.count; i += 1) {
      uv.setY(i, (rows - 1 - index + uv.getY(i)) / rows);
    }
    geometry.applyMatrix4(_offset.makeTranslation(0, LABEL_SIZE.y, 0.005));
    geometry.applyMatrix4(plateMatrix(plate, _matrix));
    return geometry;
  });
  const labels = merge(labelParts);
  return { body, glow, option, challengeSwitch, start, stripStops, labels };
}

function plateLabel(plate: ActivatorPlate, hud: PlaygroundHudState): { title: string; value: string; lit: boolean; closed?: boolean } {
  if (plate.kind === "botSpeed") return { title: "SPEED", value: BOT_SPEEDS[hud.botSpeed].label, lit: false };
  if (plate.kind === "botDifficulty") {
    return { title: "LEVEL", value: BOT_DIFFICULTIES[hud.botDifficulty].label, lit: false };
  }
  const { challengePlates } = hud;
  if (plate.kind === "challengeSwitch") return { title: "CHALLENGES", value: challengePlates ? "ON" : "OFF", lit: challengePlates };
  if (plate.kind === "challenge") {
    const name = CHALLENGES.find(({ area }) => area === plate.section)?.name ?? "";
    return { title: "START", value: challengePlates ? name : "OFF", lit: false, closed: !challengePlates };
  }
  const title = plate.section === "range" ? "TARGETS" : plate.section === "bots" ? "BOTS" : "DRONES";
  const on = hud.sections[plate.section];
  return { title, value: on ? "ON" : "OFF", lit: on };
}

function drawLabels(ctx: CanvasRenderingContext2D, hud: PlaygroundHudState) {
  ACTIVATOR_PLATES.forEach((plate, index) => {
    const y = index * LABEL_H;
    const { title, value, lit, closed } = plateLabel(plate, hud);
    const isSwitch = plate.kind === "toggle" || plate.kind === "challengeSwitch";
    ctx.fillStyle = "#05070a";
    ctx.fillRect(0, y, LABEL_W, LABEL_H);
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = closed ? "#6d757d" : "#f2f1ed";
    ctx.font = "800 132px 'Big Shoulders Display', 'Archivo Variable', 'Arial Narrow', sans-serif";
    ctx.fillText(title, LABEL_W / 2, y + 118, LABEL_W - 36);
    ctx.fillStyle = lit ? SECTION_LIGHT : closed ? "#6d757d" : isSwitch ? "#8b939b" : "#c9cdd0";
    ctx.font = "700 84px 'Archivo Variable', 'Segoe UI', Arial, sans-serif";
    ctx.fillText(value.toUpperCase(), LABEL_W / 2, y + 214, LABEL_W - 60);
  });
}

const STRIP_USER_DATA = { bulletHittable: true, bulletSurface: "metal" };

type GlowState = {
  material: THREE.MeshBasicMaterial;
  target: THREE.Color;
  flash: number;
};

export function PlaygroundActivators({ runtimeRef }: { runtimeRef: RefObject<GameplayRuntimeHandle | null> }) {
  const geometry = useMemo(buildGeometry, []);
  const centers = useMemo(() => ACTIVATOR_PLATES.map((plate) => plateCenter(plate, new THREE.Vector3())), []);
  const lastHitRef = useRef<number[]>(ACTIVATOR_PLATES.map(() => 0));
  const bodyMaterial = useMemo(
    () => new THREE.MeshStandardMaterial({ color: PLATE_BODY, roughness: 0.55, metalness: 0.2 }),
    [],
  );
  const optionMaterial = useMemo(() => new THREE.MeshBasicMaterial({ color: OPTION_GLOW, toneMapped: false }), []);
  const challengeMaterials = useMemo(() => ({
    onOff: new THREE.MeshBasicMaterial({ toneMapped: false }),
    start: new THREE.MeshBasicMaterial({ toneMapped: false }),
  }), []);
  const glows = useMemo(() => {
    const result = {} as Record<PlaygroundSectionId, GlowState>;
    for (const id of PLAYGROUND_SECTION_IDS) {
      result[id] = {
        material: new THREE.MeshBasicMaterial({ color: OFF_GLOW, toneMapped: false }),
        target: OFF_GLOW.clone(),
        flash: 0,
      };
    }
    return result;
  }, []);
  const labels = useMemo(() => {
    const canvas = typeof document !== "undefined" ? document.createElement("canvas") : null;
    if (!canvas) return null;
    canvas.width = LABEL_W;
    canvas.height = LABEL_H * ACTIVATOR_PLATES.length;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    return { ctx, texture, material };
  }, []);
  const flashingRef = useRef(false);

  useEffect(() => () => {
    geometry.body.dispose();
    geometry.option.dispose();
    geometry.challengeSwitch.dispose();
    geometry.start.dispose();
    geometry.stripStops.dispose();
    geometry.labels.dispose();
    for (const id of PLAYGROUND_SECTION_IDS) {
      geometry.glow[id].dispose();
      glows[id].material.dispose();
    }
    bodyMaterial.dispose();
    optionMaterial.dispose();
    challengeMaterials.onOff.dispose();
    challengeMaterials.start.dispose();
    labels?.texture.dispose();
    labels?.material.dispose();
  }, [bodyMaterial, challengeMaterials, geometry, glows, labels, optionMaterial]);

  // Dev (?behaviour): each section's lights.
  useEffect(() => registerProbeSource("effects", "plates", () =>
    Object.fromEntries(PLAYGROUND_SECTION_IDS.map((id) => [
      id,
      [glows[id].flash, ...glows[id].material.color.toArray()],
    ]))), [glows]);

  // Light the plates, strips and labels from the store (on change only).
  useEffect(() => {
    let last: PlaygroundHudState | null = null;
    const apply = () => {
      const hud = getPlaygroundHud();
      const changed = !last ||
        last.sections !== hud.sections ||
        last.botSpeed !== hud.botSpeed ||
        last.botDifficulty !== hud.botDifficulty ||
        last.challengePlates !== hud.challengePlates;
      if (!changed) return;
      challengeMaterials.onOff.color.set(hud.challengePlates ? SECTION_LIGHT : OFF_GLOW);
      challengeMaterials.start.color.set(hud.challengePlates ? OPTION_GLOW : CLOSED_GLOW);
      for (const id of PLAYGROUND_SECTION_IDS) {
        const glow = glows[id];
        const on = hud.sections[id];
        glow.target.set(on ? SECTION_LIGHT : OFF_GLOW);
        if (last && last.sections[id] !== on) {
          glow.flash = FLASH_S;
          flashingRef.current = true;
        } else if (glow.flash <= 0) {
          glow.material.color.copy(glow.target);
        }
      }
      if (labels) {
        drawLabels(labels.ctx, hud);
        labels.texture.needsUpdate = true;
      }
      last = hud;
    };
    apply();
    // Redraw once the label fonts have loaded.
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (cancelled || !labels) return;
      drawLabels(labels.ctx, getPlaygroundHud());
      labels.texture.needsUpdate = true;
    });
    const unsubscribe = subscribePlaygroundHud(apply);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [challengeMaterials, glows, labels]);

  // Shots on the plate bodies: pick the nearest plate and act once per shot.
  const onBulletHit = useMemo<BulletHitListener>(() => (point) => {
    let best = -1;
    let bestDistance = PLATE_PICK_RADIUS;
    for (let index = 0; index < centers.length; index += 1) {
      const distance = centers[index].distanceTo(point);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    if (best < 0 || isRunUp()) return;
    const plate = ACTIVATOR_PLATES[best];
    const player = runtimeRef.current?.getPlayerPosition();
    if (!player || !sectionContains(PLAYGROUND_SECTIONS[plate.section], player.x, player.z)) return;
    const now = gameNow();
    if (now - lastHitRef.current[best] < PLATE_DEBOUNCE_MS) return;
    lastHitRef.current[best] = now;
    if (plate.kind === "toggle") togglePlaygroundSection(plate.section);
    else if (plate.kind === "botSpeed") stepBotSpeed();
    else if (plate.kind === "botDifficulty") stepBotDifficulty();
    else if (plate.kind === "challengeSwitch") toggleChallengePlates();
    else if (getPlaygroundHud().challengePlates) runKeys.current.plate(plate.section);
  }, [centers, runtimeRef]);

  const bodyUserData = useMemo(() => ({ bulletHittable: true, bulletSurface: "metal", bulletMarkLift: RAISED + 0.001, onBulletHit }), [onBulletHit]);

  // A switch flashes the section's lights white, then settles on the new colour.
  useRangeFrame((_, delta) => {
    if (!flashingRef.current) return;
    let any = false;
    for (const id of PLAYGROUND_SECTION_IDS) {
      const glow = glows[id];
      if (glow.flash <= 0) continue;
      glow.flash = Math.max(0, glow.flash - delta);
      glow.material.color.lerpColors(glow.target, FLASH_GLOW, glow.flash / FLASH_S);
      if (glow.flash > 0) any = true;
    }
    flashingRef.current = any;
  });

  return (
    <group name="playground-activators">
      <mesh geometry={geometry.body} material={bodyMaterial} userData={bodyUserData} receiveShadow />
      {PLAYGROUND_SECTION_IDS.map((id) => (
        <mesh key={id} geometry={geometry.glow[id]} material={glows[id].material} />
      ))}
      <mesh geometry={geometry.option} material={optionMaterial} />
      <mesh geometry={geometry.challengeSwitch} material={challengeMaterials.onOff} />
      <mesh geometry={geometry.start} material={challengeMaterials.start} />
      <mesh geometry={geometry.stripStops} material={optionMaterial} visible={false} userData={STRIP_USER_DATA} />
      {labels ? <mesh geometry={geometry.labels} material={labels.material} /> : null}
    </group>
  );
}
