import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../../src/game/AssetLoader";
import { type CharacterDefinition, getCharacterById } from "../../src/game/characters";
import { cloneCharacterMaterials } from "../../src/game/scene/CharacterModel";
import { shareCharacterSkeletons } from "../../src/game/scene/runtime/skeleton-share";
import { CHARACTER_TARGET_HEIGHT } from "../../src/game/scene/scene-constants";
import { loadGun } from "../../src/game/scene/WeaponModels";
import type { WeaponId } from "../../src/game/weapons/catalog";
import { HumanDriver } from "./human-driver";
import { type BodyName, Lab, type SheetOptions } from "./lab";
import type { MotionReport } from "./measure";
import { LabRig } from "./rig";
import { LabStage } from "./stage";
import { getLabState, LAB_STATES } from "./states";

/** `?character=f-swat` shows the other body. */
const LAB_CHARACTER = getCharacterById(new URLSearchParams(window.location.search).get("character") ?? "m-noedge");

/** For scripts in a headless browser (scripts/anim/lab.cjs). */
export type LabApi = {
  states: string[];
  /** The gun in the hands. It and the look pitch come from the page's address. */
  gun: WeaponId;
  sheet: (options: SheetOptions) => string;
  measure: (body: BodyName, state: string) => MotionReport;
  smoothness: Lab["smoothness"];
  /** For scripts that look closer: the characters, and a state by its id. */
  lab: Lab;
  state: typeof getLabState;
  /** The raw samples behind a measurement (typed arrays come out as plain ones). */
  track: (body: BodyName, state: string) => unknown;
  measureAll: () => Record<BodyName, MotionReport[]>;
};

declare global {
  interface Window {
    /** Set once everything has loaded; a string if it failed. */
    __animLab?: LabApi | string;
  }
}

export type LabStatus =
  | { status: "loading" }
  | { status: "failed"; message: string }
  /** `gun` is the one in the hands now. */
  | { status: "ready"; lab: Lab; gun: WeaponId };

/** A body prepared as useCharacterModel prepares the game's: feet at y 0, facing +Z, at the game's height. */
async function loadBody(definition: CharacterDefinition): Promise<THREE.Object3D> {
  const [source, SkeletonUtils] = await Promise.all([
    loadGlbAsset(definition.modelUrl),
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  if (!source) throw new Error("The character model could not be read");
  const model = SkeletonUtils.clone(source);
  shareCharacterSkeletons(model);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.setScalar(CHARACTER_TARGET_HEIGHT / size.y);
  model.position.y = -new THREE.Box3().setFromObject(model).min.y;
  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false;
  });
  cloneCharacterMaterials(model);
  return model;
}

/** Loads the characters and the gun, and builds the lab on the canvas. */
export function useLab(canvas: HTMLCanvasElement | null, gunId: WeaponId): LabStatus {
  const [built, setBuilt] = useState<
    | { status: "loading" }
    | { status: "failed"; message: string }
    | { status: "ready"; lab: Lab }
  >({ status: "loading" });

  useEffect(() => {
    if (!canvas) return;
    let disposed = false;
    let stage: LabStage | null = null;
    void (async () => {
      const rigs: Array<{ body: BodyName; rig: LabRig }> = [];
      for (const body of ["thirdPerson", "firstPerson"] as const) {
        const model = await loadBody(LAB_CHARACTER);
        rigs.push({
          body, rig: new LabRig(model, new HumanDriver(model, LAB_CHARACTER), LAB_CHARACTER, body === "firstPerson"),
        });
      }
      if (disposed) return;
      stage = new LabStage(canvas);
      setBuilt({ status: "ready", lab: new Lab(stage, rigs) });
    })().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      window.__animLab = message;
      if (!disposed) setBuilt({ status: "failed", message });
    });
    return () => {
      disposed = true;
      stage?.renderer.dispose();
    };
  }, [canvas]);

  const lab = built.status === "ready" ? built.lab : null;
  const [gunReady, setGunReady] = useState<WeaponId | null>(null);
  useEffect(() => {
    if (!lab) return;
    let disposed = false;
    void loadGun(gunId).then((gun) => {
      if (disposed) return;
      lab.setGun(gun);
      setGunReady(gunId);
      window.__animLab = {
        states: LAB_STATES.map((state) => state.id),
        gun: gunId,
        sheet: (options) => lab.sheet(options),
        measure: (body, state) => lab.measure(body, state),
        lab,
        state: getLabState,
        smoothness: (...request) => lab.smoothness(...request),
        track: (body, state) => {
          const { velocity, ...track } = lab.track(body, getLabState(state));
          const plain = JSON.stringify(track, (_, value) => (value instanceof Float32Array ? Array.from(value) : value));
          return { ...JSON.parse(plain), velocity: velocity.toArray() };
        },
        measureAll: () => lab.measureAll(),
      };
    });
    return () => {
      disposed = true;
    };
  }, [lab, gunId]);

  if (built.status !== "ready") return built;
  return gunReady === null ? { status: "loading" } : { ...built, gun: gunReady };
}
