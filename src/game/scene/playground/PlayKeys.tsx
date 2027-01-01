import { useEffect, useRef } from "react";
import { openGunRack, setPlayHasGuns } from "../../session";
import { movesCard } from "../moves/moves-play";
import { pressBotLevel, pressEndRun, pressHelp, setPlayHasBots } from "./play-actions";
import { getPlaygroundHud, setPlaygroundActive, setPlaygroundSection } from "./playground-store";

/**
 * The keys of play that are the same on every map: H help, B gun rack, N for
 * the bot level where there are bots, or the next map on the card of a run on a
 * movement map, and Backspace out of a challenge. Also says that play is on, for the HUD.
 */
export function PlayKeys({ enabled, bots, guns }: {
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  bots: boolean;
  guns: boolean;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => setPlayHasBots(bots), [bots]);
  useEffect(() => setPlayHasGuns(guns), [guns]);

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
      if (event.code !== "KeyN") return;
      if (movesCard.next) movesCard.next();
      else pressBotLevel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return null;
}
