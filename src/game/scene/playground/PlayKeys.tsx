import { useEffect, useRef } from "react";
import { dispatchRun, isRunCardUp, isRunUp } from "../../challenges/run-store";
import { openGunRack } from "../../session";
import { getPlaygroundHud, setPlaygroundActive, setPlaygroundSection, togglePlaygroundHelp } from "./playground-store";
import { stepBotDifficulty } from "./sections";

/**
 * The keys of play that are the same on every map: H help, B gun rack, and N for
 * the bot level where there are bots. Also says that play is on, for the HUD.
 */
export function PlayKeys({ enabled, bots }: {
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  bots: boolean;
}) {
  const liveRef = useRef({ enabled, bots });
  liveRef.current = { enabled, bots };

  useEffect(() => {
    setPlaygroundActive(enabled);
    return () => setPlaygroundActive(false);
  }, [enabled]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    // Dev: scripted runs read the HUD state and switch sections without shooting (perf comparisons).
    const target = window as unknown as { __playground?: unknown };
    target.__playground = { hud: getPlaygroundHud, setSection: setPlaygroundSection };
    return () => {
      delete target.__playground;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!liveRef.current.enabled || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code === "KeyH") {
        // From the card of a challenge it leads to free practice.
        if (isRunCardUp()) dispatchRun({ type: "end" });
        else if (!isRunUp()) togglePlaygroundHelp();
        return;
      }
      if (event.code === "KeyB") {
        openGunRack();
        return;
      }
      // A challenge has its own level.
      if (event.code === "KeyN" && liveRef.current.bots && !isRunUp()) {
        stepBotDifficulty();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return null;
}
