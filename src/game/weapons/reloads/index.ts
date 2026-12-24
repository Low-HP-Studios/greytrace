import type { WeaponId } from "../catalog";
import { anvil } from "./anvil";
import { arc } from "./arc";
import { breach } from "./breach";
import { forge } from "./forge";
import type { GunReload } from "./gun-reload";
import { grinder } from "./grinder";
import { hornet } from "./hornet";
import { hush } from "./hush";
import { kestrel } from "./kestrel";
import { lancer } from "./lancer";
import { pike } from "./pike";
import { actionOnly, type Plan, PlanBuilder, type PlanKind, type PlanNeed } from "./plan";
import { tally } from "./tally";
import { viper } from "./viper";
import { wren } from "./wren";

export const GUN_RELOADS: Readonly<Record<WeaponId, GunReload>> = {
  wren, hornet, lancer, anvil, viper, hush, arc, forge, breach, grinder, tally, pike, kestrel,
};

const plans = new Map<string, Plan>();

/**
 * The plan of one gun for one need, built the first time it is asked for.
 * `need.ms` is the time of the whole reload, also for `action`, whose plan
 * says itself how much of that is left.
 */
export function getPlan(id: WeaponId, kind: PlanKind, need: PlanNeed): Plan {
  const key = `${id}|${kind}|${need.ms}|${need.rounds}|${need.open ? 1 : 0}`;
  let plan = plans.get(key);
  if (!plan) {
    plan = buildPlan(GUN_RELOADS[id], kind, need);
    plans.set(key, plan);
  }
  return plan;
}

function buildPlan(gun: GunReload, kind: PlanKind, need: PlanNeed): Plan {
  if (kind === "action") return gun.action?.(need) ?? actionOnly(gun.empty(need));
  if (kind === "stroke") return gun.stroke?.(need) ?? new PlanBuilder("stroke", need.ms).done();
  return gun[kind](need);
}
