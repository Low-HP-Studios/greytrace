import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { BOT_ARENA_COVER } from "../playground/layout";
import { HALL_UNIFORMS } from "./hall-shader";
import { getHall, HALL_BACK_Z } from "./halls";

/**
 * An easter egg: a hand-painted line. It is on the wall behind the shooter in the
 * target hall, beside the shelf, and once more on the back of the middle cover in
 * the bot hall, where only a player who walks round it finds it. The owner is fond
 * of it: whoever builds the range anew takes it along to a place one comes past.
 *
 * The letters are strokes of our own, so it needs no font. Glyph units: the
 * baseline is y 0, capitals reach -100, small letters -58.
 */

const NOTE = ["Claude and Ayush", "were here"];

type Glyph = { width: number; path: string };

const GLYPHS: Record<string, Glyph> = {
  C: { width: 74, path: "M66 -82 C52 -104 10 -104 7 -50 C5 4 50 6 68 -18" },
  A: { width: 80, path: "M4 2 C16 -34 28 -70 40 -100 C50 -68 62 -32 74 3 M17 -34 L62 -38" },
  a: { width: 56, path: "M46 -44 C34 -64 6 -56 6 -26 C6 4 36 4 45 -22 M46 -54 C44 -34 43 -10 52 1" },
  d: { width: 58, path: "M46 -40 C34 -62 6 -56 6 -26 C6 4 36 6 46 -20 M50 -102 C47 -66 45 -26 52 2" },
  e: { width: 52, path: "M8 -28 C24 -28 42 -34 41 -44 C38 -62 6 -60 6 -26 C6 6 34 4 46 -12" },
  h: { width: 56, path: "M9 -102 C10 -66 9 -34 8 1 M9 -30 C18 -60 42 -62 43 -36 C44 -22 43 -10 46 1" },
  l: { width: 24, path: "M12 -102 C11 -66 9 -34 13 1" },
  n: { width: 56, path: "M8 -56 C10 -36 9 -18 8 1 M9 -30 C18 -60 42 -62 43 -36 C44 -22 43 -10 46 1" },
  r: { width: 42, path: "M8 -56 C10 -36 9 -18 8 1 M9 -30 C14 -50 26 -60 38 -52" },
  s: { width: 46, path: "M39 -50 C26 -64 6 -56 9 -42 C13 -28 40 -32 38 -14 C35 6 12 4 4 -8" },
  u: { width: 56, path: "M8 -56 C6 -30 6 2 24 1 C38 0 44 -24 45 -56 M45 -56 C44 -34 44 -12 51 1" },
  w: { width: 76, path: "M5 -56 C10 -34 14 -16 21 0 C28 -14 32 -28 37 -44 C42 -26 47 -12 53 0 C60 -18 65 -36 70 -57" },
  y: { width: 54, path: "M7 -56 C9 -36 14 -24 24 -20 M46 -57 C40 -28 30 14 6 34" },
};
const SPACE = 34;

const CANVAS_W = 1024;
const CANVAS_H = 384;
/** Metres in front of the wall. */
const NOTE_RAISE_M = 0.004;
/** The high block right in the middle of the hall: its back is turned to the shooter. */
const COVER = BOT_ARENA_COVER[2].volumes[0];
/** `wide`: metres the canvas covers. All look down range, away from the wall or cover they are on. */
const PLACES = [
  // Free wall between the shelf and the fuse box.
  { hall: getHall("range"), x: 16.85, y: 1.62, z: HALL_BACK_Z, wide: 1.95 },
  { hall: getHall("bots"), x: COVER.center[0], y: 1.45, z: COVER.center[2] - COVER.size[2] / 2, wide: 1.7 },
] as const;
/** So bright is the paint in a hall whose lamps are off. */
const IN_THE_DARK = 0.1;
/** Off-white paint as it looks in the shade. */
const PAINT = "#ece6d8";

/** The same small numbers on every load, so the paint always looks the same. */
function createRandom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const lineWidth = (text: string) =>
  [...text].reduce((sum, letter) => sum + (letter === " " ? SPACE : GLYPHS[letter].width), 0);

function paintNote(ctx: CanvasRenderingContext2D) {
  const random = createRandom(2312);
  ctx.strokeStyle = PAINT;
  ctx.fillStyle = PAINT;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const scale = (CANVAS_W * 0.9) / Math.max(...NOTE.map(lineWidth));
  NOTE.forEach((text, row) => {
    let x = (CANVAS_W - lineWidth(text) * scale) / 2;
    const baseline = CANVAS_H * (row === 0 ? 0.4 : 0.84);
    for (const letter of text) {
      if (letter === " ") {
        x += SPACE * scale;
        continue;
      }
      const glyph = GLYPHS[letter];
      const path = new Path2D(glyph.path);
      ctx.save();
      ctx.translate(x, baseline + (random() - 0.5) * 9);
      ctx.rotate((random() - 0.5) * 0.06);
      ctx.scale(scale, scale);
      // Thin paint at the edge of the brush, then the full stroke.
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 14;
      ctx.stroke(path);
      ctx.globalAlpha = 1;
      ctx.lineWidth = 10;
      ctx.stroke(path);
      ctx.restore();
      // Now and then the paint ran.
      if (random() < 0.24) {
        const dripX = x + 8 * scale;
        const length = 14 + random() * 34;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        ctx.moveTo(dripX, baseline - 6);
        ctx.lineTo(dripX, baseline + length);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(dripX, baseline + length, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      x += glyph.width * scale;
    }
  });
  // Bare concrete shows through where the brush ran dry.
  ctx.globalCompositeOperation = "destination-out";
  for (let i = 0; i < 1400; i += 1) {
    ctx.globalAlpha = 0.25 + random() * 0.5;
    ctx.fillRect(random() * CANVAS_W, random() * CANVAS_H, 1 + random() * 7, 1 + random() * 1.5);
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
}

function createNoteTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const ctx = canvas.getContext("2d");
  if (ctx) paintNote(ctx);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function Note({ place: { hall, x, y, z, wide }, texture }: { place: (typeof PLACES)[number]; texture: THREE.Texture }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.MeshBasicMaterial>(null);

  return (
    <mesh
      ref={meshRef}
      name="wall-note"
      position={[x, y, z - NOTE_RAISE_M]}
      rotation={[0, Math.PI, 0]}
      // Drawn once wherever the player looks, so its shader is built while the
      // range loads and not when the note is found.
      frustumCulled={false}
      onBeforeRender={() => {
        // Paint does not shine: it goes dark with the lamps of its hall.
        const level = HALL_UNIFORMS.uLevel.value.getComponent(hall.index);
        materialRef.current?.color.setScalar(IN_THE_DARK + (1 - IN_THE_DARK) * level);
      }}
      onAfterRender={() => {
        if (meshRef.current) meshRef.current.frustumCulled = true;
      }}
    >
      <planeGeometry args={[wide, (wide * CANVAS_H) / CANVAS_W]} />
      <meshBasicMaterial
        ref={materialRef}
        map={texture}
        transparent
        opacity={0.88}
        depthWrite={false}
        toneMapped={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-4}
      />
    </mesh>
  );
}

export function WallNote() {
  const texture = useMemo(createNoteTexture, []);
  useEffect(() => () => texture.dispose(), [texture]);
  return PLACES.map((place) => <Note key={place.hall.id} place={place} texture={texture} />);
}
