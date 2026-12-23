import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { DaySky } from "../src/game/scene/DaySky";
import { SkyEnvironment } from "../src/game/scene/SkyEnvironment";
import { CANVAS_GL } from "../src/game/scene/scene-constants";
import { SUN_DIRECTION } from "../src/game/scene/runtime/sun-shadow";
import { DAY_ENVIRONMENT } from "../src/game/scene/day-environment";
import { DEFAULT_GAME_SETTINGS } from "../src/game/settings/settings-storage";
import type { WeaponId } from "../src/game/weapons/catalog";
import { IRON_SIGHTS } from "../src/game/weapons/iron-sights";
import { createGunParts, GunPartAnimator, type GunPartShot } from "../src/game/weapons/gun-parts";
import { useReviewCharacter } from "./character";
import { buildGunRig, setGunRigScoped, useGlb, type GunRig } from "./gun-rig";

export type ViewMode = "turntable" | "firstPerson" | "sight" | "thirdPerson";
export type LightingMode = "game" | "studio";

/** Orbit shared by every viewport, so side-by-side guns turn together. */
export type OrbitState = {
  azimuth: number;
  polar: number;
  zoom: number;
  dragging: boolean;
};

// Camera-space hip position of the gun's grip (right, up, forward), metres:
// keeps the stock below the frame. The game's camera-held weapon uses the same
// values (CAMERA_HIP_OFFSET in src/game/scene/runtime/weapon-visuals.ts).
const CAMERA_HIP_OFFSET = { x: 0.15, y: -0.25, z: 0.5 };
const EYE_HEIGHT = 1.6;
const TURNTABLE_FOV = 35;
const THIRD_PERSON_FOV = 40;
const THIRD_PERSON_TARGET = new THREE.Vector3(0, 1.15, 0);
const THIRD_PERSON_DISTANCE = 2.7;

// The review GLBs point the barrel along +Z. The camera looks along -Z, and
// the game's weapon group (hand mount) points the barrel along +X.
const BARREL_TO_CAMERA_FORWARD = Math.PI;
const BARREL_TO_WEAPON_GROUP = Math.PI / 2;

const GAME_LIGHTING = DAY_ENVIRONMENT.lighting;
const GAME_FLOOR = DAY_ENVIRONMENT.ground;
const STUDIO_BACKGROUND = "#85878a";
const SUN_POSITION = SUN_DIRECTION.clone().multiplyScalar(100).toArray();

function Lighting({ mode, floorY }: { mode: LightingMode; floorY: number }) {
  if (mode === "studio") {
    return (
      <>
        <color attach="background" args={[STUDIO_BACKGROUND]} />
        <fog attach="fog" args={[STUDIO_BACKGROUND, 6, 40]} />
        <hemisphereLight args={["#ffffff", "#6c6e70", 0.9]} />
        <ambientLight intensity={0.25} />
        <directionalLight position={[2.5, 4, 3]} intensity={1.5} />
        <directionalLight position={[-3, 1.5, -2.5]} intensity={0.5} />
        <mesh rotation-x={-Math.PI / 2} position-y={floorY}>
          <planeGeometry args={[200, 200]} />
          <meshStandardMaterial color="#77797c" roughness={1} metalness={0} />
        </mesh>
      </>
    );
  }
  // The range's sun, sky and reflections (SceneCanvas.tsx); the
  // shared CANVAS_GL gives this page the range's tone mapping and exposure.
  return (
    <>
      <color attach="background" args={[GAME_LIGHTING.background]} />
      <fog attach="fog" args={[GAME_LIGHTING.fog, GAME_LIGHTING.fogNear, GAME_LIGHTING.fogFar]} />
      <DaySky />
      <SkyEnvironment intensity={GAME_LIGHTING.environmentIntensity} />
      <hemisphereLight
        args={[GAME_LIGHTING.skyLight, GAME_LIGHTING.groundLight, GAME_LIGHTING.hemisphereIntensity]}
      />
      <directionalLight
        position={SUN_POSITION}
        intensity={GAME_LIGHTING.sunIntensity}
        color={GAME_LIGHTING.sunColor}
      />
      <mesh rotation-x={-Math.PI / 2} position-y={floorY}>
        <planeGeometry args={[1200, 1200]} />
        <meshStandardMaterial
          color={GAME_FLOOR.color}
          roughness={GAME_FLOOR.roughness}
          metalness={GAME_FLOOR.metalness}
        />
      </mesh>
    </>
  );
}

const _target = new THREE.Vector3();

function Stage({
  rig,
  view,
  adsFov,
  scoped,
  orbit,
  onCharacterError,
  weaponId,
  fireCount,
}: {
  rig: GunRig;
  weaponId: WeaponId | null;
  /** Each increment fires one shot through the moving parts. */
  fireCount: number;
  view: ViewMode;
  /** Looking through a scope: only its reticle is drawn, the page masks the rest. */
  scoped: boolean;
  adsFov: number;
  orbit: OrbitState;
  onCharacterError: (failed: boolean) => void;
}) {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const holder = useMemo(() => new THREE.Group(), []);
  const characterState = useReviewCharacter(view === "thirdPerson");
  const character = characterState.status === "ready" ? characterState.character : null;
  const characterFailed = characterState.status === "error" ||
    (character !== null && character.handMount === null);

  useEffect(() => {
    onCharacterError(characterFailed);
  }, [characterFailed, onCharacterError]);

  useEffect(() => {
    const root = rig.root;
    root.position.set(0, 0, 0);
    root.rotation.set(0, 0, 0);
    holder.position.set(0, 0, 0);
    holder.rotation.set(0, 0, 0);

    let parent: THREE.Object3D | null = holder;
    if (view === "turntable") {
      // Turn about the middle of the gun, not the grip.
      root.position.copy(rig.center).negate();
    } else if (view === "firstPerson") {
      holder.position.set(CAMERA_HIP_OFFSET.x, CAMERA_HIP_OFFSET.y, -CAMERA_HIP_OFFSET.z);
      holder.rotation.y = BARREL_TO_CAMERA_FORWARD;
    } else if (view === "thirdPerson") {
      parent = character?.handMount ?? null;
      root.rotation.y = BARREL_TO_WEAPON_GROUP;
    }
    parent?.add(root);
    // Through a magnified scope only the reticle and the world show: the barrel
    // below the line of sight would otherwise poke into the bottom of the lens.
    setGunRigScoped(rig, scoped);
    return () => {
      parent?.remove(root);
    };
  }, [rig, view, scoped, character, holder]);

  const parts = useMemo(() => (weaponId ? createGunParts(rig.root, weaponId) : null), [rig, weaponId]);
  const animator = useMemo(() => new GunPartAnimator(), []);
  const pendingShots = useRef<GunPartShot[]>([]);
  const firedCount = useRef(fireCount);
  useEffect(() => {
    if (fireCount === firedCount.current || !weaponId) return;
    firedCount.current = fireCount;
    pendingShots.current.push({ timestamp: performance.now(), pelletIndex: 0, weaponId });
  }, [fireCount, weaponId]);
  useEffect(() => () => animator.reset(), [animator]);

  useFrame((_, delta) => {
    character?.mixer.update(delta);
    animator.update(parts, performance.now(), pendingShots.current, false, null);
    pendingShots.current.length = 0;

    let fov = TURNTABLE_FOV;
    if (view === "firstPerson") {
      fov = DEFAULT_GAME_SETTINGS.fov;
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
    } else if (view === "sight") {
      fov = adsFov;
      camera.position.copy(rig.eye);
      _target.copy(rig.eye);
      _target.z += 1;
      camera.up.set(0, 1, 0);
      camera.lookAt(_target);
    } else {
      const thirdPerson = view === "thirdPerson";
      const distance = (thirdPerson
        ? THIRD_PERSON_DISTANCE
        : Math.max(rig.radius, 0.06) * 2.5) / orbit.zoom;
      if (thirdPerson) {
        fov = THIRD_PERSON_FOV;
        _target.copy(THIRD_PERSON_TARGET);
      } else {
        _target.set(0, 0, 0);
      }
      // The body faces +Z with the gun on its -X side: start in front of it.
      const azimuth = orbit.azimuth + (thirdPerson ? Math.PI : 0);
      const sinPolar = Math.sin(orbit.polar);
      camera.position.set(
        _target.x + distance * Math.sin(azimuth) * sinPolar,
        _target.y + distance * Math.cos(orbit.polar),
        _target.z + distance * Math.cos(azimuth) * sinPolar,
      );
      camera.up.set(0, 1, 0);
      camera.lookAt(_target);
    }
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  });

  return (
    <>
      <primitive object={holder} />
      {view === "thirdPerson" && character
        ? <primitive object={character.model} />
        : null}
    </>
  );
}

const CANVAS_CAMERA = { fov: TURNTABLE_FOV, near: 0.01, far: 900 };
const ORBIT_VIEWS: ViewMode[] = ["turntable", "thirdPerson"];

export type ModelViewportProps = {
  gunUrl: string | null;
  /** Shown in the "not built yet" state. */
  gunDiskPath: string;
  /** The optic to mount; null for iron sights. */
  optic: { name: string; url: string | null; magnified: boolean } | null;
  view: ViewMode;
  lighting: LightingMode;
  adsFov: number;
  orbit: OrbitState;
  /** Catalog id, for the moving-parts preview (null: not in the catalog). */
  weaponId: WeaponId | null;
  fireCount: number;
};

export function ModelViewport({
  gunUrl,
  gunDiskPath,
  optic: wantedOptic,
  view,
  lighting,
  adsFov,
  orbit,
  weaponId,
  fireCount,
}: ModelViewportProps) {
  const gun = useGlb(gunUrl);
  const optic = useGlb(wantedOptic?.url ?? null);
  const [characterFailed, setCharacterFailed] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const canOrbit = ORBIT_VIEWS.includes(view);

  const gunScene = gun.status === "ready" ? gun.scene : null;
  const opticScene = optic.status === "ready" ? optic.scene : null;
  const rig = useMemo(
    () => (gunScene ? buildGunRig(gunScene, opticScene, weaponId ? IRON_SIGHTS[weaponId].eyeRelief : undefined) : null),
    [gunScene, opticScene, weaponId],
  );
  const scoped = view === "sight" && wantedOptic?.magnified === true &&
    rig !== null && rig.opticBody.length > 0;

  // Wheel zoom needs a non-passive listener to keep the page from scrolling.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !canOrbit) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      orbit.zoom = THREE.MathUtils.clamp(orbit.zoom * Math.exp(-event.deltaY * 0.0012), 0.4, 6);
    };
    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [orbit, canOrbit]);

  const notes: string[] = [];
  if (rig) {
    if (wantedOptic && optic.status === "missing") notes.push(`${wantedOptic.name} not built yet: shown without it`);
    if (wantedOptic && optic.status === "error") notes.push(`${wantedOptic.name} failed to load: shown without it`);
    notes.push(...rig.notes);
    if (view === "sight" && rig.eyeNote) notes.push(rig.eyeNote);
    if (view === "thirdPerson" && characterFailed) notes.push("Character failed to load");
  }

  return (
    <div
      ref={frameRef}
      className={`viewport${canOrbit ? " viewport-orbit" : ""}`}
      onPointerDown={(event) => {
        if (!canOrbit || event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        orbit.dragging = true;
      }}
      onPointerMove={(event) => {
        if (!canOrbit || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        orbit.azimuth -= event.movementX * 0.008;
        orbit.polar = THREE.MathUtils.clamp(orbit.polar - event.movementY * 0.008, 0.15, Math.PI - 0.15);
      }}
      onPointerUp={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        orbit.dragging = false;
      }}
      onPointerCancel={() => {
        orbit.dragging = false;
      }}
    >
      {rig ? (
        <Canvas camera={CANVAS_CAMERA} gl={CANVAS_GL} dpr={[1, 2]}>
          <Lighting mode={lighting} floorY={view === "thirdPerson" ? 0 : -EYE_HEIGHT} />
          <Stage
            rig={rig}
            view={view}
            adsFov={adsFov}
            scoped={scoped}
            orbit={orbit}
            onCharacterError={setCharacterFailed}
            weaponId={weaponId}
            fireCount={fireCount}
          />
        </Canvas>
      ) : (
        <div className="viewport-empty">
          {gun.status === "missing" ? (
            <>
              <strong>Not built yet</strong>
              <code>{gunDiskPath}</code>
            </>
          ) : gun.status === "error" ? (
            <>
              <strong>Could not load</strong>
              <code>{gunDiskPath}</code>
              <span>The file exists but is not a readable GLB.</span>
            </>
          ) : (
            <span>Loading model</span>
          )}
        </div>
      )}
      {scoped ? <div className="scope-mask" /> : null}
      {notes.length > 0 ? (
        <ul className="viewport-notes">
          {notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
    </div>
  );
}
