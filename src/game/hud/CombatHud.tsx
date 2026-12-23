import { type CSSProperties, type ReactNode, useMemo } from "react";
import { CROSSHAIR_COLOR_HEX } from "../settings/crosshair-colors";
import type { ControlBindings, CrosshairSettings, HudOverlayToggles } from "../types";
import type { CombatHudState } from "./combat-hud-state";
import { AdsSpreadTicks, Crosshair } from "./Crosshair";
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
  keybinds: ControlBindings;
  /** In a range, also behind the pause menu. */
  visible: boolean;
  /** Markers, numbers and the crosshair are dropped while paused and start fresh. */
  paused: boolean;
  /** The gun block stays while guns are picked: it is where a pick shows. */
  pickingGuns: boolean;
  isAimingDownSight: boolean;
  /** The settings window: it sits above the scope, in the middle of the screen. */
  children?: ReactNode;
};

/** Everything drawn over the range during play: crosshair, scope, hits, guns, stance, stats. */
export function CombatHud({
  state,
  crosshair,
  panels,
  keybinds,
  visible,
  paused,
  pickingGuns,
  isAimingDownSight,
  children,
}: CombatHudProps) {
  const { activeWeapon, boltCycle, aimingState } = state;
  // `scoped` turns on with the aimed accuracy: the scope never lies about it.
  const scopeVisible = isAimingDownSight && aimingState.scoped;
  // A sniper scope has no sights to look over while the gun comes up.
  const hipCrosshairVisible = !isAimingDownSight ||
    (activeWeapon === "sniper" && !scopeVisible);
  const activeBoltCycle = activeWeapon === "sniper" ? boltCycle : null;
  // Beside the open rack the caps show the keys that work there.
  const gunKeys = useMemo(() => {
    if (!pickingGuns) return keybinds;
    const { primary, sidearm } = getSlotKeys(keybinds);
    return { ...keybinds, equipRifle: primary, equipSniper: sidearm };
  }, [keybinds, pickingGuns]);

  return (
    <>
      <div className="ui-overlay">
        {visible && !paused ? <MinimalStatsBar mode={panels.statsBar} /> : null}

        <div className="center-stack">
          {visible && scopeVisible && activeWeapon !== "sniper"
            ? <div className="optic-scope-mask" />
            : null}
          {/* Rifle-class guns aim through the sights on their own model (iron, red dot, 2x),
              so no screen crosshair is drawn over them while aiming. */}
          {scopeVisible && activeWeapon === "sniper" && visible
            ? (
              <div
                className="sniper-scope-overlay"
                style={
                  {
                    "--scope-dot-size": `${crosshair.ads.sniperDotSize}`,
                    "--scope-dot-color":
                      CROSSHAIR_COLOR_HEX[
                        crosshair.ads.sniperDotColor
                      ],
                    "--ch-outline-enabled": crosshair.outline.enabled
                      ? "1"
                      : "0",
                    "--ch-outline-thickness": `${crosshair.outline.thickness}`,
                    "--ch-outline-opacity": `${crosshair.outline.opacity}`,
                  } as CSSProperties
                }
              >
                <div className="sniper-ads-reticle">
                  <div className="scope-reticle">
                    <div className="scope-line vertical" />
                    <div className="scope-line horizontal" />
                    <div className="scope-center-dot" />
                    <div className="scope-hash hash-1" />
                    <div className="scope-hash hash-2" />
                    <div className="scope-hash hash-3" />
                  </div>
                  {activeBoltCycle
                    ? <RechamberRing className="around-scope" cycle={activeBoltCycle} />
                    : null}
                </div>
              </div>
            )
            : null}
          {visible && !paused
            ? (
              <div className="spread-readout" ref={setSpreadElement}>
                {hipCrosshairVisible
                  ? (
                    <>
                      <Crosshair crosshair={crosshair} />
                      {activeBoltCycle
                        ? (
                          <RechamberRing
                            className="around-crosshair"
                            cycle={activeBoltCycle}
                          />
                        )
                        : null}
                    </>
                  )
                  : crosshair.dynamic.enabled
                  ? <AdsSpreadTicks crosshair={crosshair} />
                  : null}
              </div>
            )
            : null}
          {visible && !paused
            ? (
              <HitFeedback />
            )
            : null}
          {children}
        </div>

        {visible && !paused && panels.stanceSign
          ? <StanceSign walkKey={keybinds.walkModifier} />
          : null}
        {visible && (!paused || pickingGuns) ? <GunHud keybinds={gunKeys} /> : null}
      </div>
      {visible && !paused ? <KillPulse /> : null}
    </>
  );
}
