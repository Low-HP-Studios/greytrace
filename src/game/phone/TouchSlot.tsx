import { type ComponentType, lazy, Suspense } from "react";
import { useDevice } from "../input/hands";
import { TOUCH_PLAY } from "../internal";
import type { WeaponLoadout } from "../weapons/catalog";

type TouchSlotProps = { paused: boolean; loadout: WeaponLoadout };

const load = () => import("../hud/touch/TouchHud");
const TouchHud: ComponentType<TouchSlotProps> = lazy(load);
// Asked for with the first page, so that the buttons are there in the first frame of play.
if (TOUCH_PLAY) load().catch(() => undefined);

/**
 * The place of the buttons on the glass, over the combat HUD. What goes here is
 * loaded only on a phone and shown only while a finger plays.
 */
export function TouchSlot(props: TouchSlotProps) {
  const device = useDevice();
  if (!TOUCH_PLAY || device !== "touch") return null;
  return <Suspense fallback={null}><TouchHud {...props} /></Suspense>;
}
