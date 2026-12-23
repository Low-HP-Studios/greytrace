import { useEffect, useState } from "react";
import { getCharacterById } from "../../src/game/characters";
import { loadCharacterClipSet } from "../../src/game/scene/character-clip-set";
import { useCharacterModel } from "../../src/game/scene/CharacterModel";
import { loadGun } from "../../src/game/scene/WeaponModels";
import type { WeaponId } from "../../src/game/weapons/catalog";
import { type BodyName, DEFAULT_SPEEDS, Lab, type SheetOptions, type SourceName } from "./lab";
import { LegacyMotion } from "./legacy-motion";
import type { MotionReport } from "./measure";
import { createNewMotion, loadMotionBody, type NewMotion } from "./new-motion";
import { LabRig } from "./rig";
import { LabStage } from "./stage";
import { getLabState, LAB_STATES, type SpeedSet } from "./states";

/** `?character=f-swat` shows the other body. */
const LAB_CHARACTER = getCharacterById(new URLSearchParams(window.location.search).get("character") ?? "m-noedge");

/** For scripts in a headless browser (scripts/anim/lab.cjs). */
export type LabApi = {
  states: string[];
  hasNewMotion: boolean;
  /** The gun in the hands. It and the look pitch come from the page's address. */
  gun: WeaponId;
  sheet: (options: SheetOptions) => string;
  measure: (source: SourceName, body: BodyName, state: string, speeds?: SpeedSet) => MotionReport;
  smoothness: Lab["smoothness"];
  /** For scripts that look closer: the characters, and a state by its id. */
  lab: Lab;
  state: typeof getLabState;
  /** The raw samples behind a measurement (typed arrays come out as plain ones). */
  track: (source: SourceName, body: BodyName, state: string, speeds?: SpeedSet) => unknown;
  measureAll: (source: SourceName, speeds?: SpeedSet) => Record<BodyName, MotionReport[]>;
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
  | { status: "ready"; lab: Lab; hasNewMotion: boolean; gun: WeaponId };

/** Loads the characters, clips and gun, and builds the lab on the canvas. */
export function useLab(canvas: HTMLCanvasElement | null, gunId: WeaponId): LabStatus {
  // The game's own hook, once per body: its clip layers and crossfades are what is judged.
  const others = useCharacterModel(LAB_CHARACTER);
  const own = useCharacterModel(LAB_CHARACTER);
  const [built, setBuilt] = useState<
    | { status: "loading" }
    | { status: "failed"; message: string }
    | { status: "ready"; lab: Lab; hasNewMotion: boolean }
  >({ status: "loading" });
  const loaded = others.model !== null && own.model !== null;
  const failed = (others.ready && !others.model) || (own.ready && !own.model);

  useEffect(() => {
    if (!canvas || !loaded) return;
    let disposed = false;
    let stage: LabStage | null = null;
    void (async () => {
      const clips = await loadCharacterClipSet(LAB_CHARACTER.animationUrl!);
      if (!clips) throw new Error("The character's animation file could not be read");
      const rigs = [
        { source: "old" as const, body: "thirdPerson" as const, character: others },
        { source: "old" as const, body: "firstPerson" as const, character: own },
      ].map(({ source, body, character }) => ({
        source: source as SourceName, body: body as BodyName,
        rig: new LabRig(character.model!, new LegacyMotion(character, clips), LAB_CHARACTER, body === "firstPerson"),
      }));
      let newMotion: NewMotion | null = null;
      for (const body of ["thirdPerson", "firstPerson"] as const) {
        const motionBody = await loadMotionBody(LAB_CHARACTER);
        const driver = motionBody ? await createNewMotion(motionBody, LAB_CHARACTER) : null;
        if (!motionBody || !driver) break;
        newMotion = driver;
        rigs.push({
          source: "new", body, rig: new LabRig(motionBody.model, driver, LAB_CHARACTER, body === "firstPerson"),
        });
      }
      if (disposed) return;
      stage = new LabStage(canvas);
      setBuilt({ status: "ready", lab: new Lab(stage, rigs, newMotion), hasNewMotion: newMotion !== null });
    })().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      window.__animLab = message;
      if (!disposed) setBuilt({ status: "failed", message });
    });
    return () => {
      disposed = true;
      stage?.renderer.dispose();
    };
    // The hook's result object is new on every render; its model is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, loaded]);

  const lab = built.status === "ready" ? built.lab : null;
  const hasNewMotion = built.status === "ready" && built.hasNewMotion;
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
        hasNewMotion,
        gun: gunId,
        sheet: (options) => lab.sheet(options),
        measure: (source, body, state, speeds) => lab.measure(source, body, state, speeds),
        lab,
        state: getLabState,
        smoothness: (...request) => lab.smoothness(...request),
        track: (source, body, state, speeds) => {
          const { velocity, ...track } = lab.track(source, body, getLabState(state), speeds ?? DEFAULT_SPEEDS[source]);
          const plain = JSON.stringify(track, (_, value) => (value instanceof Float32Array ? Array.from(value) : value));
          return { ...JSON.parse(plain), velocity: velocity.toArray() };
        },
        measureAll: (source, speeds) => lab.measureAll(source, speeds),
      };
    });
    return () => {
      disposed = true;
    };
  }, [lab, gunId, hasNewMotion]);

  if (failed) return { status: "failed", message: "The character model could not be read" };
  if (built.status !== "ready") return built;
  return gunReady === null ? { status: "loading" } : { ...built, gun: gunReady };
}
