import type { GunPose, Plan, ReloadCue, Vec3 } from "../reloads/plan";

/** What a collection changes about a reload. Only the picture and the sounds: see `restyle`. */
export type PlanStyle = {
  /** How much louder or softer some of the sounds are. */
  gain?: Partial<Record<ReloadCue, number>>;
  /** A push on the gun after the rounds are in. The gun may not come nearer to the eye with it. */
  seated?: { pose: GunPose; afterMs: number; attackMs: number; decayMs: number };
  /** Added to the spin of a magazine that is thrown away, degrees a second. */
  spin?: Vec3;
};

/**
 * A copy of a plan with these touches. Times, hands, parts and the way of every loose thing stay as
 * they are, so it takes as long, looks as clear and can be cut at the same moments; and the rules
 * (Weapon.ts) never see it, they read the normal plan.
 */
export function restyle(plan: Plan, { gain, seated, spin }: PlanStyle): Plan {
  const pushes = [...plan.pushes];
  const [seat] = plan.seats;
  if (seated && seat !== undefined) {
    pushes.push({ t: seat + seated.afterMs / plan.ms, pose: seated.pose, attack: seated.attackMs / plan.ms, decay: seated.decayMs / plan.ms });
  }
  return {
    ...plan,
    pushes,
    cues: plan.cues.map((key) => ({ ...key, gain: key.gain * (gain?.[key.cue] ?? 1) })),
    things: plan.things.map(({ node, keys, state }) => ({
      node,
      keys: !spin ? keys : keys.map((key) => key.mode !== "thrown" ? key : {
        ...key,
        spin: [key.spin[0] + spin[0], key.spin[1] + spin[1], key.spin[2] + spin[2]] as const,
      }),
      // Every plan writes into states of its own.
      state: { ...state },
    })),
  };
}
