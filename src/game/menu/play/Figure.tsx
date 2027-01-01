import { useEffect, useRef, useState } from "react";
import { isPhone } from "../../phone/phone-profile";
import { whenIdle } from "../../scene/gun-readiness";
import type { SuitChoice } from "../../suits/catalog";
import { getLoadoutFinish, type WeaponLoadout } from "../../weapons/catalog";
import { getMeleeLook } from "../../weapons/melee-looks";
import { getLoadoutSight } from "../../weapons/sight-choice";
import type { MapId } from "../../types";
import { cutPicture } from "../inspector/place-view";
import { useInspector } from "../inspector/use-inspector";
import { MAN_FROM, PLAY_PLACES } from "./play-places";

/** Whoever presses Play at once does not pay for him, ms. */
const HEAD_START_MS = 500;
/** The light of another place comes up in the middle of the change of pictures (hall.css), ms. */
const LIGHT_AFTER_MS = 130;
/** So long after a change he stands as he should: where he stands still it is no longer drawn then. */
const SETTLES_MS = 400;

const isStill = () => isPhone || window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The player himself in the picture of the Play page, in his clothes and with the gun he carries, drawn live by the
 * menu's 3D view with the picture's own camera. The picture never waits for him: he comes in once he is ready.
 * On a phone he is drawn once and then stands still.
 */
export function Figure({ place, characterId, suit, loadout, canLoad }: {
  place: MapId;
  characterId: string;
  suit: SuitChoice;
  loadout: WeaponLoadout;
  /** The range behind the menu has what it needs first. */
  canLoad: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [isQuiet, setQuiet] = useState(false);
  const inspector = useInspector(isQuiet);
  const [shown, setShown] = useState<unknown>(null);

  useEffect(() => {
    if (!canLoad) return;
    let wanted = true;
    const timer = window.setTimeout(() => void whenIdle().then(() => wanted && setQuiet(true)), HEAD_START_MS);
    return () => {
      wanted = false;
      window.clearTimeout(timer);
    };
  }, [canLoad]);

  useEffect(() => {
    const strip = host.current;
    const box = strip?.parentElement;
    if (!inspector || !strip || !box) return;
    const { view } = inspector;
    const lay = () => {
      // Which part of the picture is seen is said in the styles (hall.css, phone.css).
      const [x, y] = getComputedStyle(box.firstElementChild!).backgroundPosition.split(" ").map((share) => parseFloat(share) / 100);
      const { inBox, ...cut } = cutPicture({ width: box.clientWidth, height: box.clientHeight }, x, y, MAN_FROM);
      strip.style.left = `${inBox}px`;
      view.place.setCut(cut);
    };
    lay();
    const watch = new ResizeObserver(lay);
    watch.observe(box);
    return () => watch.disconnect();
  }, [inspector]);

  const id = loadout.primary;
  const finish = getLoadoutFinish(loadout, id);
  const sight = getLoadoutSight(loadout, id);
  /** Its sheath is on his thigh. */
  const melee = getMeleeLook(loadout.melee)?.id ?? null;
  const stoodRef = useRef(false);
  useEffect(() => {
    if (!inspector) return;
    const { view } = inspector;
    let over = false;
    let timer = 0;
    const stand = async () => {
      if (stoodRef.current) await new Promise((resolve) => { timer = window.setTimeout(resolve, LIGHT_AFTER_MS); });
      if (over) return;
      const result = await inspector.standIn(PLAY_PLACES[place], { characterId, suit }, { id, finish, sight }, melee);
      // He has left the page meanwhile, and nobody else has asked for the view.
      if (over && result === "shown" && !host.current) view.clear();
      if (over || result === "outdated") return;
      stoodRef.current = true;
      setShown(result === "shown" ? inspector : null);
      // Only now: until then it may hold what another page showed.
      if (result !== "shown" || !host.current) return;
      view.attach(host.current);
      if (isStill()) timer = window.setTimeout(() => view.rest(), SETTLES_MS);
    };
    void stand();
    return () => {
      over = true;
      window.clearTimeout(timer);
    };
  }, [inspector, place, characterId, suit, id, finish, sight, melee]);

  useEffect(() => inspector
    ? () => {
      // The next page must not show him in this picture.
      inspector.view.attach(null);
      inspector.view.clear();
    }
    : undefined, [inspector]);

  return <div ref={host} className={`gt-figure${inspector && shown === inspector ? " is-there" : ""}`} />;
}
