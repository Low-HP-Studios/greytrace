import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { MovementMap } from "../../../sim/maps/moves/movement-map";
import { heightOf } from "../../../sim/movement/state";
import { gameNow } from "../../game-clock";
import { isPhone } from "../../phone/phone-profile";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { whenIdle } from "../gun-readiness";
import { HALL_FONT } from "../hall/hall-writing";
import { holdPlay } from "../play-readiness";
import { buildAheadOfPlay } from "../runtime/build-ahead";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import { MIRROR_SHARE, MovesMirror } from "./moves-mirror";
import { buildMoves, type MovesPieces, textsOf } from "./moves-pieces";
import { getMovesHud, movesPlay } from "./moves-play";
import { createMovesMaterial, createMovesState, createWaterMaterial, MOST_GATES, type MovesState } from "./moves-shader";
import { splashes } from "./moves-splash";
import { createMovesWriting } from "./moves-writing";

const DRAWN = { bulletHittable: false };
/** How bright the frame of a checkpoint is: the one to go to, one that is still to come, one he has passed. */
const LEVEL = { next: 2.1, later: 0.5, passed: 0.2 };
/** So fast does it change (a share of the rest in a second). */
const LEVEL_SPEED = 9;
/** The page goes on after this many ms of building. */
const SLICE_MS = 7;
/** Water is lit in squares of this many metres. */
const POOL_CELL = 0.5;

/** How much light falls on the water, place by place, and how much of the lamps is seen from there. */
function* createPool(map: MovementMap, pieces: MovesPieces): Generator<void, THREE.DataTexture> {
  const { minX, maxX, minZ, maxZ } = map.hall;
  const columns = Math.ceil((maxX - minX) / POOL_CELL);
  const rows = Math.ceil((maxZ - minZ) / POOL_CELL);
  const data = new Uint8Array(columns * rows * 4);
  const byte = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 255);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const [lamps, , teal, open] = pieces.source.at([minX + (column + 0.5) * POOL_CELL, map.waterY + 0.01, minZ + (row + 0.5) * POOL_CELL], [0, 1, 0]);
      const i = (row * columns + column) * 4;
      data[i] = byte(lamps);
      data[i + 2] = byte(teal);
      data[i + 3] = byte((lamps - 0.2) * 2.2 * open);
    }
    yield;
  }
  const texture = new THREE.DataTexture(data, columns, rows, THREE.RGBAFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

type Made = MovesPieces & { map: MovementMap; pool: THREE.DataTexture; writing: ReturnType<typeof createMovesWriting> };

function* make(map: MovementMap): Generator<void, Made> {
  const writing = createMovesWriting(textsOf(map));
  const pieces = yield* buildMoves(map, writing.rectOf, isPhone ? 0.6 : 1);
  const pool = yield* createPool(map, pieces);
  return { ...pieces, map, pool, writing };
}

function freeMade({ geometry, hits, light, pool, writing }: Made) {
  for (const it of [geometry, hits, light, pool, writing.texture]) it.dispose();
}

/**
 * A movement map: one mesh with its light, the water, and the plain blocks fists meet, which are never
 * drawn. All of it is worked out from the map's data when the map is picked, in slices, and freed when it
 * is left; play waits for it.
 */
export function MovesStatic({ map, quality, shadows, blockShadows, playing, runtimeRef }: {
  map: MovementMap;
  quality: EnvironmentQuality;
  /** Part of every shader: whether the light casts in play. */
  shadows: boolean;
  blockShadows: boolean;
  /** He is on it already (the canvas was rebuilt): all of it is made at once. */
  playing: boolean;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
}) {
  const [made, setMade] = useState<Made | null>(null);
  const hurryRef = useRef(playing);
  hurryRef.current = playing;

  useEffect(() => {
    let left = false;
    let done: Made | null = null;
    const letGo = holdPlay();
    void (async () => {
      const work = make(map);
      for (;;) {
        const until = performance.now() + SLICE_MS; // eslint-disable-line no-restricted-properties -- real time: what a slice costs
        do {
          const step = work.next();
          if (step.done) done = step.value;
        } while (!done && (hurryRef.current || performance.now() < until)); // eslint-disable-line no-restricted-properties -- real time: as above
        if (left || done) break;
        await whenIdle();
        if (left) return;
      }
      if (left || !done) return;
      setMade(done);
    })().catch((error: unknown) => console.warn("[Scene] Making the movement map failed", error)).finally(letGo);
    return () => {
      left = true;
      letGo();
      setMade(null);
      if (done) freeMade(done);
    };
  }, [map]);

  if (!made || made.map !== map) return null;
  return <MadeMoves key={map.id} made={made} quality={quality} shadows={shadows} blockShadows={blockShadows} runtimeRef={runtimeRef} />;
}

function stepGates(state: MovesState, map: MovementMap, deltaS: number) {
  const { gate, phase } = getMovesHud();
  const levels = state.gates.value;
  const share = 1 - Math.exp(-LEVEL_SPEED * deltaS);
  for (let i = 0; i < map.gates.length; i += 1) {
    // Before the start its line is what counts, and the first frame already shows the way.
    const isNext = phase !== "finished" && i === gate + 1;
    const wanted = isNext || (i === 0 && phase === "ready") ? LEVEL.next : i > gate ? LEVEL.later : LEVEL.passed;
    levels[i] += (wanted - levels[i]) * share;
  }
}

function MadeMoves({ made, quality, shadows, blockShadows, runtimeRef }: {
  made: Made;
  quality: EnvironmentQuality;
  shadows: boolean;
  blockShadows: boolean;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  const { map, geometry, light, pool, writing } = made;
  const share = isPhone || quality === "low" ? 0 : MIRROR_SHARE[quality];

  const drawn = useMemo(() => {
    const state = createMovesState();
    state.gates.value.fill(LEVEL.later, 0, MOST_GATES);
    state.gates.value[0] = state.gates.value[1] = LEVEL.next;
    return {
      state,
      built: createMovesMaterial(map, state, light, writing.texture, false),
      water: createWaterMaterial(map, state, pool),
      plane: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      plain: new THREE.MeshBasicMaterial(),
    };
  }, [light, map, pool, writing]);
  useEffect(() => () => {
    for (const it of [drawn.built, drawn.water, drawn.plane, drawn.plain]) it.dispose();
  }, [drawn]);

  const mirror = useMemo(
    () => (share > 0 ? new MovesMirror(drawn.state, geometry, createMovesMaterial(map, drawn.state, light, writing.texture, true), map.waterY, share) : null),
    [drawn, geometry, light, map, share, writing],
  );
  useEffect(() => () => mirror?.dispose(), [mirror]);

  useLayoutEffect(() => {
    drawn.state.fine.value = isPhone || quality === "low" ? 0 : 1;
  }, [drawn, quality]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    let left = false;
    const stopped = () => left;
    const letGo = holdPlay();
    void (async () => {
      // The first painting uses a fallback font if the game's own has not loaded yet.
      await document.fonts.load(HALL_FONT).catch(() => undefined);
      if (left) return;
      writing.redraw();
      for (const texture of [light, pool, writing.texture]) gl.initTexture(texture);
      await mirror?.prepare(gl, stopped);
      if (!left) await buildAheadOfPlay(gl, group, camera, scene, shadows, stopped);
    })().catch((error: unknown) => console.warn("[Scene] Getting the movement map ready failed", error)).finally(letGo);
    return () => {
      left = true;
      letGo();
    };
  }, [camera, drawn, gl, light, mirror, pool, scene, shadows, writing]);

  // The picture gets smaller and larger in play (dynamic resolution).
  useFrame(() => {
    gl.getDrawingBufferSize(drawn.built.uniforms.uPicture.value as THREE.Vector2);
  });

  useRangeFrame((_, deltaS) => {
    const { state } = drawn;
    stepGates(state, map, deltaS);
    const nowS = gameNow() / 1000;
    state.now.value = nowS;
    splashes.step(nowS, state.splash.value);
    const runtime = runtimeRef.current;
    const at = runtime?.getPlayerPosition();
    const sim = runtime?.getMover()?.sim;
    if (!at) return;
    state.feet.value = at.y;
    state.body.value.set(at.x, at.y, at.z, movesPlay.run && sim ? heightOf(sim.state) : 0);
  });

  const { minX, maxX, minZ, maxZ } = map.hall;
  const size: [number, number, number] = [maxX - minX + 0.2, 1, maxZ - minZ + 0.2];
  return (
    <group ref={groupRef} name="moves-static">
      <mesh geometry={geometry} material={drawn.built} receiveShadow={blockShadows} userData={DRAWN} />
      <mesh
        geometry={drawn.plane}
        material={drawn.water}
        position={[(minX + maxX) / 2, map.waterY, (minZ + maxZ) / 2]}
        scale={size}
        userData={DRAWN}
        onBeforeRender={(renderer, _scene, eye) => mirror?.draw(renderer, eye as THREE.PerspectiveCamera)}
      />
      <mesh geometry={made.hits} material={drawn.plain} visible={false} userData={{ bulletHittable: true, waterY: map.waterY }} />
    </group>
  );
}
