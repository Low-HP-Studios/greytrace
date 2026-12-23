import { useCallback, useRef, useState } from "react";
import { gameNow } from "../game-clock";
import type { AimingState } from "../scene/SceneCanvas";
import { DEFAULT_PLAYER_SNAPSHOT, type PlayerSnapshot } from "../types";
import type { SniperRechamberState, WeaponKind } from "../Weapon";
import type { BoltCycle } from "./RechamberRing";

function isLoadoutSlotEqual(
  previous: PlayerSnapshot["weaponLoadout"]["slotA"],
  next: PlayerSnapshot["weaponLoadout"]["slotA"],
) {
  return previous.weaponId === next.weaponId &&
    previous.weaponKind === next.weaponKind &&
    previous.hasWeapon === next.hasWeapon &&
    previous.magAmmo === next.magAmmo &&
    previous.reserveAmmo === next.reserveAmmo &&
    previous.infiniteReserveAmmo === next.infiniteReserveAmmo &&
    previous.maxMagAmmo === next.maxMagAmmo &&
    previous.maxReserveAmmo === next.maxReserveAmmo &&
    previous.maxPacks === next.maxPacks &&
    previous.packAmmo === next.packAmmo;
}

// Only the fields the DOM HUD reads. Position and speed change every snapshot
// while moving (20 Hz) and nothing in the HUD shows them, so they must not
// re-render GameRoot.
function isPlayerSnapshotEqual(previous: PlayerSnapshot, next: PlayerSnapshot) {
  return previous.grounded === next.grounded &&
    previous.moving === next.moving &&
    previous.sprinting === next.sprinting &&
    previous.movementTier === next.movementTier &&
    previous.crouched === next.crouched &&
    previous.pointerLocked === next.pointerLocked &&
    previous.weaponLoadout.activeSlot === next.weaponLoadout.activeSlot &&
    previous.weaponLoadout.weaponRaised === next.weaponLoadout.weaponRaised &&
    isLoadoutSlotEqual(previous.weaponLoadout.slotA, next.weaponLoadout.slotA) &&
    isLoadoutSlotEqual(previous.weaponLoadout.slotB, next.weaponLoadout.slotB) &&
    previous.weaponReload.active === next.weaponReload.active &&
    previous.weaponReload.weaponKind === next.weaponReload.weaponKind &&
    previous.weaponReload.progress === next.weaponReload.progress &&
    previous.weaponReload.remainingMs === next.weaponReload.remainingMs;
}

/** What the scene last told the combat HUD, and the callbacks it reports through. */
export function useCombatHudState() {
  const [player, setPlayerRaw] = useState<PlayerSnapshot>(
    DEFAULT_PLAYER_SNAPSHOT,
  );
  const playerRef = useRef(player);
  const setPlayer = useCallback((snapshot: PlayerSnapshot) => {
    const prev = playerRef.current;
    if (isPlayerSnapshotEqual(prev, snapshot)) {
      return;
    }
    playerRef.current = snapshot;
    setPlayerRaw(snapshot);
  }, []);
  const [, setWeaponEquipped] = useState(false);
  const [activeWeapon, setActiveWeapon] = useState<WeaponKind>("rifle");
  /** The bolt cycle under way, if any. */
  const [boltCycle, setBoltCycle] = useState<BoltCycle | null>(null);
  const handleSniperRechamberChange = useCallback((state: SniperRechamberState) => {
    if (!state.active) {
      setBoltCycle(null);
      return;
    }
    const durationMs = state.remainingMs / Math.max(0.01, 1 - state.progress);
    setBoltCycle({
      startedAt: gameNow() + state.remainingMs - durationMs,
      durationMs,
    });
  }, []);
  const [aimingState, setAimingState] = useState<AimingState>({
    ads: false,
    firstPerson: false,
    scoped: false,
  });

  return {
    player,
    setPlayer,
    setWeaponEquipped,
    activeWeapon,
    setActiveWeapon,
    boltCycle,
    handleSniperRechamberChange,
    aimingState,
    setAimingState,
  };
}

export type CombatHudState = ReturnType<typeof useCombatHudState>;
