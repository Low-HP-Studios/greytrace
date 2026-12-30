import { lazyPart } from "../../parts/lazy-part";
import { loadPart } from "../../parts/load-part";
import { useDevice } from "../input/hands";
import { TOUCH_PLAY } from "../internal";
import type { WeaponLoadout } from "../weapons/catalog";

type TouchSlotProps = { paused: boolean; loadout: WeaponLoadout };

const load = () => import("../hud/touch/TouchHud");
const TouchHud = lazyPart<Awaited<ReturnType<typeof load>>, TouchSlotProps>("buttons", load, (hud) => hud.default);
// Asked for with the first page, so that the buttons are there in the first frame of play.
if (TOUCH_PLAY) loadPart("buttons", load).catch(() => undefined);

/**
 * The place of the buttons on the glass, over the combat HUD. What goes here is
 * loaded only on a phone and shown only while a finger plays.
 */
export function TouchSlot(props: TouchSlotProps) {
  const device = useDevice();
  if (!TOUCH_PLAY || device !== "touch") return null;
  return <TouchHud {...props} />;
}
