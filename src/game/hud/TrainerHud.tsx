import React from "react";
import type { PlayerSnapshot } from "../types";
import { getWeapon } from "../weapons/catalog";
import "./trainer-hud.css";

type TrainerHudProps = {
  player: PlayerSnapshot;
  visible: boolean;
};

function TrainerHudInner({ player, visible }: TrainerHudProps) {
  if (!visible) return null;

  const { weaponLoadout, weaponReload } = player;
  const activeSlot = weaponLoadout.activeSlot === "slotA"
    ? weaponLoadout.slotA
    : weaponLoadout.slotB;
  if (!weaponLoadout.weaponRaised || !activeSlot.hasWeapon) return null;

  const reloadPercent = Math.round(
    Math.max(0, Math.min(1, weaponReload.progress)) * 100,
  );

  return (
    <div className="trainer-hud" role="status" aria-label="Ammo">
      {activeSlot.weaponId ? (
        <span className="trainer-hud__name">{getWeapon(activeSlot.weaponId).name}</span>
      ) : null}
      <span className="trainer-hud__mag">{activeSlot.magAmmo}</span>
      <span className="trainer-hud__reserve">
        / {activeSlot.infiniteReserveAmmo ? "∞" : activeSlot.reserveAmmo}
      </span>
      {weaponReload.active ? (
        <div className="trainer-hud__reload">
          <div
            className="trainer-hud__reload-fill"
            style={{ width: `${reloadPercent}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

export const TrainerHud = React.memo(TrainerHudInner);
