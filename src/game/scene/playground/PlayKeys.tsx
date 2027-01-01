import { useEffect, useRef } from "react";
import { openGunRack } from "../../session";
import { pressBotLevel, pressEndRun, pressHelp, setPlayHasBots } from "./play-actions";
import { getPlaygroundHud, setPlaygroundActive, setPlaygroundSection } from "./playground-store";

/**
 * The keys of play that are the same on every map: H help, B gun rack, N for
 * the bot level where there are bots, and Backspace out of a challenge. Also says that play is on, for the HUD.
 */
export function PlayKeys({ enabled, bots }: {
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  bots: boolean;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => setPlayHasBots(bots), [bots]);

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
      if (!enabledRef.current || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code === "KeyH") {
        pressHelp();
        return;
      }
      if (event.code === "KeyB") {
        openGunRack();
        return;
      }
      if (event.code === "Backspace") {
        pressEndRun();
        return;
      }
      if (event.code === "KeyN") pressBotLevel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return null;
}
