import { useCallback, useState } from "react";
import { gameNow } from "../game-clock";
import type { AimingState } from "../scene/SceneCanvas";
import type { SniperRechamberState, WeaponKind } from "../Weapon";
import type { BoltCycle } from "./RechamberRing";

/** What the scene last told the combat HUD, and the callbacks it reports through. */
export function useCombatHudState() {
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
