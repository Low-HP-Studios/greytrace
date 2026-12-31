import { MELEE, type MeleeRow } from "../melee/melee-data";
import { TARGET_RULES } from "../target-health";
import type { WeaponLoadout } from "../weapons/catalog";
import { getMeleeLook, MELEE_LOOKS, type MeleeLook } from "../weapons/melee-looks";

/** What is in the player's hands without a gun: his fists, or a knife that hits as hard. */
export const FISTS = { id: "fists", name: "Fists" };
export const FISTS_PICTURE = "/assets/weapons/melee/fists.webp";
export const MELEE_CHOICES: readonly { id: string; name: string }[] = [FISTS, ...MELEE_LOOKS];

/** Every still picture of the two tiles, for a phone's list of files. */
export const MELEE_PICTURES = [FISTS_PICTURE, ...MELEE_LOOKS.map(({ picture }) => picture)];

/** No entry for the fists: they are what everybody has. */
export function withLoadoutMelee(loadout: WeaponLoadout, id: string): WeaponLoadout {
  const next = { ...loadout };
  const look = getMeleeLook(id);
  if (look) next.melee = look.id;
  else delete next.melee;
  return next;
}

const damage = ({ head, body, leg }: MeleeRow) => `${body} body, ${head} head, ${leg} leg`;
const hits = (amount: number) => Math.ceil(TARGET_RULES.health / amount);

/** Out of the rules of the fists: a knife does the same damage, only its quick strikes take longer. */
export function getMeleeFacts() {
  const { punch, heavy, flying, flyingHeavy } = MELEE;
  return [
    { name: "Quick", value: damage(punch) },
    { name: "Heavy", value: damage(heavy) },
    { name: "In a jump", value: `quick ${flying.body}, heavy ${flyingHeavy.body} body` },
    { name: "Hits to kill", value: `quick ${hits(punch.body)}, heavy ${hits(heavy.body)} body` },
  ];
}

export const describeMelee = (look: MeleeLook | null) => look
  ? { name: look.name, kind: "Knife, Strake", line: look.line }
  : { name: FISTS.name, kind: "Empty hands", line: "Always with you, whatever you carry." };
