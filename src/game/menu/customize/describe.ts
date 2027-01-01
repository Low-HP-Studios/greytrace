import { CHARACTER_REGISTRY } from "../../characters";
import { describeGun, getHitsToKill } from "../../hud/rack/gun-facts";
import { getOutfit, getSuitColors, getSuitPattern, type OutfitId } from "../../suits/catalog";
import { getHairColor, getHairStyle } from "../../suits/hair-catalog";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import { getFinishChoices, getGunLook, isCollection } from "../../weapons/collections";
import { DEFAULT_FINISH_ID, type FinishId, getFinish } from "../../weapons/finishes/catalog";
import { getSightChoices, SIGHT_NAMES, type SightId } from "../../weapons/sight-choice";
import { type BodyWear, type GunWear, onlyOther } from "./looking-at";

/*
 * What Customize says: the names of things, and the sentence at its foot about what he wears and what he only looks
 * at. Everything comes from the data of the game, and it runs without a page.
 */

const count = (n: number) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][n] ?? `${n}`;
/** In the middle of a sentence: "dot sight", but "2x scope". */
const lower = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
const list = (parts: readonly string[]) => parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/* ── Guns ────────────────────────────────────────────────── */

/** The kinds of a gun's looks: a skin is another shape, a paint another color of the standard one. */
export const getSkins = (gun: WeaponId) => getFinishChoices(gun).filter(({ id }) => isCollection(id));
export const getPaints = (gun: WeaponId) => getFinishChoices(gun).filter(({ id }) => !isCollection(id));

/** The paint under the tile of the standard shape: what he wears or looked at last, for a skin has none. */
export const getStandardPaint = (...finishes: readonly (FinishId | undefined)[]): FinishId =>
  finishes.find((finish) => finish !== undefined && !isCollection(finish)) ?? DEFAULT_FINISH_ID;

export function describeKills(gun: WeaponId): string {
  const { body, head } = getHitsToKill(gun, 0);
  if (body === null) return "";
  if (head === null) return `Up close ${count(body)} ${body === 1 ? "hit kills" : "hits kill"}.`;
  const one = `${count(head)} to the head ${head === 1 ? "kills" : "kill"}`;
  return `${one.charAt(0).toUpperCase()}${one.slice(1)}, ${count(body)} to the body.`;
}

export const describeKind = (gun: WeaponId) => `${describeGun(gun)}. ${describeKills(gun)}`;

/** What a skin or a paint is, in one sentence. */
export const describeFinish = (gun: WeaponId, finish: FinishId) => getGunLook(gun, finish)?.line ?? getFinish(finish).description;

const hasSights = (gun: WeaponId) => getSightChoices(gun).length > 0;

/** "Factory, dot sight" */
export const describeGunWear = (gun: WeaponId, { finish, sight }: GunWear) =>
  hasSights(gun) ? `${getFinish(finish).name}, ${lower(SIGHT_NAMES[sight])}` : getFinish(finish).name;

/** "Strake and holo sight": only what would change. */
export const describeGunLook = ({ finish, sight }: Partial<GunWear>) =>
  list([...(finish === undefined ? [] : [getFinish(finish).name]), ...(sight === undefined ? [] : [finish === undefined ? SIGHT_NAMES[sight] : lower(SIGHT_NAMES[sight])])]);

export const nameGun = (gun: WeaponId) => getWeapon(gun).name;
export const nameSight = (sight: SightId) => SIGHT_NAMES[sight];

/* ── Character ───────────────────────────────────────────── */

const OUTFIT_NOTES: Record<OutfitId, string> = {
  none: "And shorts",
  fitted: "Close, light",
  watch: "Sweater, cap",
  marshal: "Vest, muffs",
  marram: "Sun shirt",
  squall: "Smock, cape",
};

/** A few words under its tile. */
export const noteOutfit = (outfit: OutfitId) => OUTFIT_NOTES[outfit];
export const nameOutfit = (outfit: OutfitId) => {
  const { name, cardName } = getOutfit(outfit);
  return cardName ?? name;
};
export const nameBody = (characterId: string) => CHARACTER_REGISTRY.find(({ id }) => id === characterId)?.displayName ?? "";

/** What it has on its head: "Hat", "Hood" ..., or null. */
export const nameHat = (outfit: OutfitId): string | null => {
  const { files, hatName } = getOutfit(outfit);
  return files ? hatName ?? "Hat" : null;
};
/** Cloth and color only show on a suit. */
export const isPlain = (outfit: OutfitId) => outfit === "none";

/** What stands over his hair, in the middle of a sentence. */
export const getHairCover = ({ outfit, hat, hair }: Pick<BodyWear, "outfit" | "hat" | "hair">) =>
  hat && hair !== "none" ? nameHat(outfit)?.toLowerCase() ?? null : null;

/** "Marshal in Graphite" */
export const describeBodyWear = ({ outfit, color }: Pick<BodyWear, "outfit" | "color">) =>
  isPlain(outfit) ? nameOutfit(outfit) : `${nameOutfit(outfit)} in ${getSuitColors(color).name}`;

/** Everything Equip would change, also the hair a new body brings: nothing changes without being named. */
export function describeBodyLook(worn: BodyWear, shown: BodyWear): string {
  const other = onlyOther(worn, shown);
  const parts: string[] = [];
  if (other.characterId !== undefined) parts.push(nameBody(other.characterId));
  if (other.outfit !== undefined) parts.push(nameOutfit(other.outfit));
  if (other.pattern !== undefined) parts.push(getSuitPattern(other.pattern).name);
  if (other.color !== undefined) parts.push(getSuitColors(other.color).name);
  if (other.hair !== undefined) parts.push(other.hair === "none" ? "shaved head" : `${getHairStyle(other.hair).name} hair`);
  if (other.hairColor !== undefined) parts.push(`${lower(getHairColor(other.hairColor).name)} hair`);
  if (other.hat !== undefined) parts.push(`${(nameHat(shown.outfit) ?? "hat").toLowerCase()} ${other.hat ? "on" : "off"}`);
  const text = list(parts);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
