import type { WeaponId } from "../catalog";
import type { GunLook } from "../collections";
import { restyle } from "../collections/restyle";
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
 * says itself how much of that is left. With a `look` it is the same plan with
 * the touches of that collection: for the picture only, the rules never ask with one.
 */
export function getPlan(id: WeaponId, kind: PlanKind, need: PlanNeed, look: GunLook | null = null): Plan {
  const key = `${id}|${kind}|${need.ms}|${need.rounds}|${need.open ? 1 : 0}|${look?.finish ?? ""}`;
  let plan = plans.get(key);
  if (!plan) {
    plan = look?.inspect && kind === "inspect" ? look.inspect.plan(need) : buildPlan(GUN_RELOADS[id], kind, need);
    if (look?.style && kind !== "inspect") plan = restyle(plan, look.style);
    plans.set(key, plan);
  }
  return plan;
}

function buildPlan(gun: GunReload, kind: PlanKind, need: PlanNeed): Plan {
  if (kind === "action") return gun.action?.(need) ?? actionOnly(gun.empty(need));
  if (kind === "stroke") return gun.stroke?.(need) ?? new PlanBuilder("stroke", need.ms).done();
  return gun[kind](need);
}
