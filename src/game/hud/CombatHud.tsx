import { type ReactNode, useMemo } from "react";
import { isCardPhase, useRun } from "../challenges/run-store";
import type { ControlBindings, CrosshairSettings, HudOverlayToggles } from "../types";
import { useDevice } from "../input/hands";
import type { ActionKeys } from "../settings/bindings";
import type { WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight, isScope } from "../weapons/sight-choice";
import type { CombatHudState } from "./combat-hud-state";
import { Crosshair, GunCrosshairs } from "./Crosshair";
import { GunHud } from "./GunHud";
import { HitFeedback, KillPulse } from "./HitFeedback";
import { MinimalStatsBar } from "./MinimalStatsBar";
import { getSlotKeys } from "./rack/rack-places";
import { RechamberRing } from "./RechamberRing";
import { setSpreadElement } from "./spread-readout";
import { StanceSign } from "./StanceSign";

type CombatHudProps = {
  state: CombatHudState;
  crosshair: CrosshairSettings;
  panels: HudOverlayToggles;
  /** The first key of each action, for the caps, and all of them. */
  keybinds: ControlBindings;
  keys: ActionKeys;
  loadout: WeaponLoadout;
  /** In a range, also behind the pause menu. */
  visible: boolean;
  /** Markers, numbers and the crosshair are dropped while paused and start fresh. */
  paused: boolean;
  /** The gun block stays while guns are picked: it is where a pick shows. */
  pickingGuns: boolean;
  isAimingDownSight: boolean;
  /** The settings window: it sits in the middle of the screen. */
  children?: ReactNode;
};

/** Everything drawn over the range during play: crosshair, hits, guns, stance, stats. */
export function CombatHud({
  state,
  crosshair,
  panels,
  keybinds,
  keys,
  loadout,
  visible,
  paused,
  pickingGuns,
  isAimingDownSight,
  children,
}: CombatHudProps) {
  const { activeWeapon, boltCycle, aimingState } = state;
  // The result of a challenge stands in the middle of the screen.
  const cardUp = isCardPhase(useRun().phase);
  // The buttons on the glass have the guns and the stance on them (hud/touch/TouchHud.tsx).
  const onGlass = useDevice() === "touch";
  const scopeVisible = isAimingDownSight && aimingState.scoped;
  const activeBoltCycle = activeWeapon === "sniper" ? boltCycle : null;
  // In a scope the glass shows the bolt. Over every other sight nothing else does, so
  // there the ring stays while the crosshair fades, wide enough to leave the target clear.
  const overSight = isAimingDownSight && !isScope(getLoadoutSight(loadout, loadout.primary));
  const boltRing = activeBoltCycle && !scopeVisible
    ? <RechamberRing className={`around-crosshair${overSight ? " is-aiming" : ""}`} cycle={activeBoltCycle} />
    : null;
  // Beside the open rack the caps show the keys that work there.
  const gunKeys = useMemo(() => {
    if (!pickingGuns) return keybinds;
    const { primary, sidearm } = getSlotKeys(keys);
    return { ...keybinds, equipRifle: primary[0], equipSniper: sidearm[0] };
  }, [keybinds, keys, pickingGuns]);

  return (
    <>
      <div className={`ui-overlay${cardUp ? " has-card" : ""}`}>
        {visible && !paused ? <MinimalStatsBar mode={panels.statsBar} /> : null}

        <div className="center-stack">
          {/* While aiming the sight in the picture has the mark (scene/runtime/sight-glass.ts, sight-mark.ts). */}
          {visible && !paused && !cardUp
            ? (
              <div className={`spread-readout${crosshair.special ? " has-special" : ""}`} ref={setSpreadElement}>
                <div className="own-crosshair">
                  <Crosshair crosshair={crosshair} />
                </div>
                {crosshair.special ? <GunCrosshairs crosshair={crosshair} /> : null}
                {overSight ? null : boltRing}
              </div>
            )
            : null}
          {visible && !paused && overSight ? boltRing : null}
          {/* The number of the last hit would stand on the card. */}
          {visible && !paused && !cardUp
            ? (
              <HitFeedback />
            )
            : null}
          {children}
        </div>

        {visible && !paused && panels.stanceSign && !onGlass
          ? <StanceSign walkKey={keybinds.walkModifier} />
          : null}
        {visible && (!paused || pickingGuns) && !onGlass ? <GunHud keybinds={gunKeys} loadout={loadout} pickingGuns={pickingGuns} /> : null}
      </div>
      {visible && !paused ? <KillPulse /> : null}
    </>
  );
}
