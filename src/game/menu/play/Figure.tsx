import { useEffect, useRef, useState } from "react";
import { isPhone } from "../../phone/phone-profile";
import { whenIdle } from "../../scene/gun-readiness";
import type { SuitChoice } from "../../suits/catalog";
import { getLoadoutFinish, type WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight } from "../../weapons/sight-choice";
import type { MapId } from "../../types";
import { cutPicture } from "../inspector/place-view";
import { useInspector } from "../inspector/use-inspector";
import { MAN_FROM, PICTURE_AT, PLAY_PLACES } from "./play-places";

/** The light of another place comes up in the middle of the change of pictures (hall.css), ms. */
const LIGHT_AFTER_MS = 130;
/** So many frames after a change he stands as he should: where he breathes no longer than that. */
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
    void whenIdle().then(() => wanted && setQuiet(true));
    return () => {
      wanted = false;
    };
  }, [canLoad]);

  useEffect(() => {
    const strip = host.current;
    const box = strip?.parentElement;
    if (!inspector || !strip || !box) return;
    const { view } = inspector;
    const lay = () => {
      const { inBox, ...cut } = cutPicture({ width: box.clientWidth, height: box.clientHeight }, PICTURE_AT.x, PICTURE_AT.y, MAN_FROM);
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
  const stoodRef = useRef(false);
  useEffect(() => {
    if (!inspector) return;
    const { view } = inspector;
    let over = false;
    let timer = 0;
    const stand = async () => {
      if (stoodRef.current) await new Promise((resolve) => { timer = window.setTimeout(resolve, LIGHT_AFTER_MS); });
      if (over) return;
      const result = await inspector.standIn(PLAY_PLACES[place], { characterId, suit }, { id, finish, sight });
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
  }, [inspector, place, characterId, suit, id, finish, sight]);

  useEffect(() => inspector ? () => inspector.view.attach(null) : undefined, [inspector]);

  return <div ref={host} className={`gt-figure${inspector && shown === inspector ? " is-there" : ""}`} />;
}
