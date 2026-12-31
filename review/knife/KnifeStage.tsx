import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { TargetVisualHandle } from "../../src/game/target-logic";
import { PracticeMapEnvironment } from "../../src/game/scene/MapEnvironment";
import { RANGE_PRACTICE_MAP } from "../../src/game/scene/practice-maps";
import { RangeLights } from "../../src/game/scene/RangeLights";
import { CANVAS_GL } from "../../src/game/scene/scene-constants";
import { SceneryClock } from "../../src/game/scene/scenery-time";
import { createKnifeShow, type KnifeShow, START, type StageView } from "./show";

/**
 * A knife in the game's own light: the range with its sun, shadows and sky, the player's body before his own eyes with the
 * knife in his right hand, or the knife beside a gun of the same collection. Dev server only (/review/knife/).
 * `?knife=fantail` takes another one than the first, `?low` the graphics preset. `window.__knife.set({ ... })` changes the view (see `StageView`), `read()` tells what was measured. No motion: that is the game's.
 */
declare global {
  interface Window {
    __knife?: { set(view: Partial<StageView>): void; read(): unknown; try(view: Partial<StageView>): unknown; ready: boolean };
  }
}

function Show() {
  const { scene, camera, gl } = useThree();
  const view = useRef<StageView>({ ...START });
  const show = useRef<KnifeShow | null>(null);
  useEffect(() => {
    let gone = false;
    const change = async (part: Partial<StageView>) => {
      Object.assign(view.current, part);
      window.__knife!.ready = false;
      if (!show.current || show.current.body !== view.current.body) {
        const next = await createKnifeShow(view.current.body, gl);
        if (gone) return;
        if (show.current) scene.remove(show.current.root);
        show.current = next;
        scene.add(next.root);
      }
      window.__knife!.ready = true;
    };
    window.__knife = {
      set: (part) => void change(part),
      read: () => show.current?.read(),
      // Poses it at once, without a picture: for a search through many places.
      try: (part) => {
        show.current?.pose({ ...view.current, ...part }, camera as never);
        return show.current?.read();
      },
      ready: false,
    };
    void change({});
    return () => {
      gone = true;
    };
  }, [camera, gl, scene]);
  useFrame(() => show.current?.pose(view.current, camera as never));
  return null;
}

export function KnifeStage() {
  const targets = useRef(new Map<string, TargetVisualHandle>());
  const [low] = useState(() => new URLSearchParams(location.search).has("low"));
  const map = useMemo(() => <PracticeMapEnvironment practiceMap={RANGE_PRACTICE_MAP} shadows={!low} quality={low ? "low" : "high"} />, [low]);
  return (
    <Canvas shadows={low ? false : "percentage"} dpr={1} gl={{ ...CANVAS_GL, preserveDrawingBuffer: true }} camera={{ near: 0.05, far: 650 }}>
      <SceneryClock />
      <RangeLights shadows={!low} shadowQuality="high" targetVisualRegistryRef={targets} />
      {map}
      <Show />
    </Canvas>
  );
}
