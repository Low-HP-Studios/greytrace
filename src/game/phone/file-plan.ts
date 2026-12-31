import { CHARACTER_REGISTRY } from "../characters";
import { CASE_SHEETS, caseSheetsOf } from "../audio/case-sounds";
import { killSoundUrls, type KillSoundId } from "../audio/kill-sounds";
import { markUrl, listOutlines } from "../hud/gun-marks";
import { getFinishTileUrls, getPictureUrls, getRackPictureUrls } from "../hud/rack/gun-pictures";
import { OUTFITS, type SuitChoice } from "../suits/catalog";
import {
  getLoadoutFinish, PRIMARY_WEAPON_IDS, SIDEARM_WEAPON_IDS, type WeaponId, type WeaponLoadout,
} from "../weapons/catalog";
import { getFinishChoices, getGunLook } from "../weapons/collections";
import { MELEE_PICTURES } from "../menu/melee-choice";
import { getMeleeLook, MELEE_LOOKS } from "../weapons/melee-looks";
import type { FileList, Wanted } from "./file-store";
import { EDITOR_RANGE, phoneFile } from "./phone-files";

const ASSETS = "/assets/";
const MODELS = `${ASSETS}models/character/`;
const GUN_SOUNDS = `${ASSETS}audio/weapons/`;

/**
 * Every file behind something a player can click on a phone, those of the next minutes first: what he carries and
 * wears, what the range needs, the pictures of the lists, then gun by gun in the order of the list, the clothes and
 * hair of his body, the collections and the other body.
 */
export function planFiles(files: FileList, { loadout, characterId, suit, killSound }: {
  loadout: WeaponLoadout; characterId: string; suit: SuitChoice; killSound: KillSoundId;
}): Wanted[] {
  const all = Object.keys(files);
  const plan = new Map<string, Wanted>();
  /** Those that the list has: anything else is no file of a phone. */
  const add = (...urls: readonly string[]) => {
    for (const url of urls.map((one) => phoneFile(one, true))) if (url in files && !plan.has(url)) plan.set(url, { url });
  };
  const addFolder = (start: string) => {
    for (const from of [start, start.replace(ASSETS, `${ASSETS}phone/`)]) add(...all.filter((url) => url.startsWith(from)));
  };
  const addPictures = (urls: readonly string[]) => {
    for (const url of urls) if (url.split("?")[0] in files && !plan.has(url)) plan.set(url, { url, isPicture: true });
  };
  const addGun = (gun: WeaponId, collections: boolean) => {
    if (!collections) {
      const model = `${ASSETS}weapons/gt_wpn_${gun}.glb`;
      add(model, `${ASSETS}weapons/finishes/gt_fin_wpn_${gun}.webp`);
      addFolder(`${GUN_SOUNDS}${gun}/`);
      add(...caseSheetsOf(gun).map((kind) => CASE_SHEETS[kind].url));
      return;
    }
    for (const { id } of getFinishChoices(gun)) {
      const look = getGunLook(gun, id);
      if (!look) continue;
      add(look.model);
      if (look.sounds) addFolder(look.sounds);
      if (look.killSound) add(...killSoundUrls(look.killSound, false), ...killSoundUrls(look.killSound, true));
    }
  };
  const bodies = [...CHARACTER_REGISTRY].sort((a, b) => Number(b.id === characterId) - Number(a.id === characterId));
  const letter = (id: string) => (id.startsWith("f-") ? "f" : "m");

  add(`${ASSETS}weapons/weapons.json`, `${ASSETS}weapons/finishes/zones.json`);
  const guns = [...PRIMARY_WEAPON_IDS, ...SIDEARM_WEAPON_IDS];
  const carried = [loadout.primary, loadout.sidearm];
  add(bodies[0].modelUrl, bodies[0].animationUrl ?? "", ...bodies[0].farModelUrls);
  const { files: worn } = OUTFITS.find(({ id }) => id === suit.outfit) ?? OUTFITS[0];
  if (worn) add(`${MODELS}outfits/gt_${letter(bodies[0].id)}_outfit_${worn}.glb`, `${MODELS}outfits/${worn}.webp`);
  addFolder(`${MODELS}hair/gt_${letter(bodies[0].id)}_hair_${suit.hair}`);
  for (const gun of carried) {
    addGun(gun, false);
    if (getGunLook(gun, getLoadoutFinish(loadout, gun))) addGun(gun, true);
  }
  // The knife he has chosen. Its own sounds come with those of the range.
  const knife = getMeleeLook(loadout.melee);
  if (knife) add(knife.model, ...killSoundUrls(knife.killSound, false), ...killSoundUrls(knife.killSound, true));
  // The range: steps, hits, reloads, kills.
  add(...all.filter((url) => /^\/assets\/(phone\/)?audio\/(?!weapons\/|kills\/)/.test(url)));
  add(...killSoundUrls(killSound, false), ...killSoundUrls(killSound, true));
  addFolder(`${GUN_SOUNDS}reload/`);

  addPictures(getRackPictureUrls((gun) => getLoadoutFinish(loadout, gun)));
  addPictures(guns.flatMap((gun) => listOutlines(gun).map(({ sight, finish }) => markUrl(gun, sight, finish))));
  addPictures([...MELEE_PICTURES, ...MELEE_LOOKS.map(({ mark }) => mark)]);
  addPictures([EDITOR_RANGE]);
  addFolder(`${ASSETS}weapons/gt_opt_`);
  addFolder(`${ASSETS}weapons/finishes/gt_fin_opt_`);
  for (const gun of guns) {
    addGun(gun, false);
    addPictures(getFinishTileUrls(gun));
  }
  for (const [index, { id, modelUrl, animationUrl, farModelUrls }] of bodies.entries()) {
    // The targets wear the picked body, so its far bodies come with it; the other one comes last.
    if (index > 0) {
      add(...MELEE_LOOKS.map(({ model }) => model));
      for (const gun of guns) addGun(gun, true);
    }
    add(modelUrl, animationUrl ?? "", ...farModelUrls);
    addFolder(`${MODELS}hair/gt_${letter(id)}_`);
    addFolder(`${MODELS}outfits/gt_${letter(id)}_`);
    addFolder(`${MODELS}outfits/`);
  }
  addFolder(`${ASSETS}audio/kills/`);
  addPictures(guns.flatMap((gun) => getFinishChoices(gun).flatMap(({ id }) => getPictureUrls(gun, id))));
  return [...plan.values()];
}
