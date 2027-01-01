import { BLOOD } from "../scene/runtime/shot-fx/blood";
import { BULLET_INSTANT_METRES } from "../scene/scene-constants";
import { TARGET_RULES } from "../target-health";
import { LOWER_MS } from "../weapons/ads";
import { getBulletSpeed, getWeapon, hitsToKill, WEAPON_IDS, type WeaponDefinition, type WeaponId } from "../weapons/catalog";
import {
  damageAt,
  farDistance,
  type FireMode,
  GUN_FAMILIES,
  type GunFamily,
  type GunRules,
  HEAD_FACTOR,
  hipRingAt,
  pelletReach,
  recoilAt,
  reloadDurationMs,
} from "../weapons/gun-rules";
import { IRON_SIGHTS } from "../weapons/iron-sights";
import { RECOIL_KICK_OMEGA } from "../weapons/recoil-spring";
import { jog } from "./movement-values";
import { isStep, lastShotOf, ownShape, type PathShape, plainPath, settles, shapedPath } from "./recoil-shapes";
import type { TunedGroup, TunedNumbers, TunedValue, TuningTab } from "./values";

/**
 * The Guns tab: the same groups for every gun, each gun with numbers of its
 * own (`viper.damage`). They are written into the catalog's definition, which
 * the game reads at every use; `GUN_RULES` and `GUN_FAMILIES` in gun-rules.ts
 * are where a number goes once it is settled, and `code` says to which.
 *
 * Numbers a gun does not name itself (its family's hip ring, the time down from
 * the sight) are shown as they are and written into the gun once changed.
 */
type Live<T> = { -readonly [K in keyof T]: T[K] };

const live = (id: WeaponId) => getWeapon(id) as Live<WeaponDefinition>;
const today = Object.fromEntries(WEAPON_IDS.map((id) => [id, { ...getWeapon(id) }])) as Record<WeaponId, WeaponDefinition>;

/** The gun as the game has it by itself. */
export const todaysGun = (id: WeaponId) => today[id];

const FAMILY_NAMES: Record<GunFamily, string> = { close: "close", middle: "middle", far: "far" };
export const familyName = (id: WeaponId) => FAMILY_NAMES[getWeapon(id).family];
export const gunsOfFamily = (id: WeaponId) => WEAPON_IDS.filter((other) => getWeapon(other).family === getWeapon(id).family);

const round = (value: number, decimals: number) => Number(value.toFixed(decimals));
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const degrees = (value: number) => `${round(value, 2)}°`;
const DEG = Math.PI / 180;

/** A number as it stands in the code. */
const written = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(written).join(", ")}]`
    : typeof value === "object" && value !== null
    ? `{ ${Object.entries(value).map(([key, part]) => `${key}: ${written(part)}`).join(", ")} }`
    : typeof value === "string"
    ? `'${value}'`
    : String(value);

// ── The recoil path ──

/** Where each gun's recoil sliders stand; its path is worked out from them (recoil-shapes.ts). */
const shapes = Object.fromEntries(WEAPON_IDS.map((id) => [id, ownShape(id)])) as Record<WeaponId, PathShape>;

/** Up and side that bring the aim here at the last shot of a magazine. */
export function valuesForPathEnd(id: WeaponId, up: number, right: number): TunedNumbers {
  const shape = shapes[id];
  const shot = Math.max(1, getWeapon(id).magazine - 1);
  const withFirst = (of: PathShape, axis: 0 | 1) =>
    plainPath(id, of, shot)[axis] + (shape.first / 100 - 1) * plainPath(id, of, 1)[axis];
  const fullUp = withFirst({ ...shape, up: 100 }, 0);
  const unleaned = withFirst({ ...shape, side: 0 }, 1);
  const lean = withFirst({ ...shape, side: 1 }, 1) - unleaned;
  return {
    [`${id}.up`]: (up / fullUp) * 100,
    ...(Math.abs(lean) > 0.05 && { [`${id}.${isStep(id) ? "sideStep" : "side"}`]: (right - unleaned) / lean }),
  };
}

// ── The values ──

const MODES: readonly FireMode[] = ["auto", "semi", "burst"];
const MODE_NAMES = ["Hold", "Click", "Burst"];
/** The pump, the revolver and the bolts have only the one way to fire. */
const hasModes = (id: WeaponId) => today[id].fireMode !== "bolt" && id !== "breach" && id !== "anvil";
const NEW_BURST = { count: 3, intervalMs: 60 };
const NEW_SETTLE_SHOTS = 15;
const USUAL_EASE_MS = 1000 / RECOIL_KICK_OMEGA;
/** From here on the slider means "never". */
const NEVER_M = 100;

const PELLETS = today.breach.pellets ?? [];
/** More pellets than today go into the gaps between the inner and the outer ones. */
const MORE_PELLETS = [90, 18, 162, 234, 306].map((angle) => [Math.cos(angle * DEG), Math.sin(angle * DEG)] as const);
const pelletShape = { count: PELLETS.length, spread: 100 };

type About = Omit<TunedValue, "key" | "get" | "set" | "code">;
type Numeric = { [K in keyof WeaponDefinition]-?: number extends WeaponDefinition[K] ? K : WeaponDefinition[K] extends number | undefined ? K : never }[keyof WeaponDefinition];

const RULES_FILE = "src/game/weapons/gun-rules.ts";

function gunGroups(id: WeaponId): TunedGroup[] {
  const gun = live(id);
  const { family } = gun;
  const key = (field: string) => `${id}.${field}`;
  /** Writes these entries of the gun as they are now. */
  const text = (...entries: (keyof GunRules)[]) => () =>
    entries.filter((entry) => gun[entry] !== undefined).map((entry) => `${entry}: ${written(gun[entry])}`).join(", ");
  const code = (entry: keyof GunRules, ...others: (keyof GunRules)[]) => ({
    at: `${RULES_FILE}: GUN_RULES.${id}.${entry}`, text: text(entry, ...others),
  });

  /** A value that is one number of the gun; `unnamed` is what counts while the gun does not name it. */
  const one = (entry: Numeric, about: About, unnamed: () => number = () => 0, ...others: (keyof GunRules)[]): TunedValue => ({
    field: entry,
    ...about,
    key: key(about.field ?? entry),
    code: code(entry as keyof GunRules, ...others),
    get: () => gun[entry] ?? unnamed(),
    set: (value) => {
      gun[entry] = value;
    },
  });
  const shape = shapes[id];
  const path = (entry: keyof PathShape, about: About & { field: string }): TunedValue => ({
    ...about,
    key: key(about.field),
    code: code("recoil"),
    get: () => shape[entry],
    set: (value) => {
      shape[entry] = value;
      gun.recoil = shapedPath(id, shape);
    },
  });
  const pellets = (entry: keyof typeof pelletShape, about: About & { field: string }): TunedValue => ({
    ...about,
    key: key(about.field),
    code: code("pellets"),
    get: () => pelletShape[entry],
    set: (value) => {
      pelletShape[entry] = value;
      gun.pellets = [...PELLETS, ...MORE_PELLETS].slice(0, pelletShape.count)
        .map(([right, up]) => [round(right * pelletShape.spread / 100, 3), round(up * pelletShape.spread / 100, 3)] as const);
    },
  });
  const zoom = (step: number, about: About & { field: string }): TunedValue => ({
    ...about,
    key: key(about.field),
    code: { at: `src/game/weapons/catalog.ts: LOOKS, ${id}, adsZoom`, text: () => `adsZoom: ${written(gun.adsZoom)}` },
    get: () => gun.adsZoom[step],
    set: (value) => {
      gun.adsZoom = gun.adsZoom.map((old, index) => (index === step ? value : old));
    },
  });

  const irons = IRON_SIGHTS[id].view;
  const familySpeed = `bulletSpeed.${family}`;

  const pelletGun = gun.pellets !== undefined;
  /** At the first shot. Not `hipRingAt`: that one never goes below where the ring closes to, which is measured by this. */
  const wholeRing = () => gun.hipRing ?? GUN_FAMILIES[family].hipRing;
  const noRing = (numberOf: (key: string) => number) => numberOf(key("ring")) === 0;
  const bodyKey = key(pelletGun ? "pelletDamage" : "damage");
  const step = isStep(id);
  const lastShot = lastShotOf(id);
  const end = () => recoilAt(gun, step ? 1 : lastShot);

  return [
    {
      id: "gun-damage",
      gun: id,
      name: "Damage",
      live: () => describeKill(id),
      values: [
        one("damage", {
          field: pelletGun ? "pelletDamage" : "damage",
          name: pelletGun ? "Body, each pellet" : "Body", hint: "What one hit takes, legs the same. Far away moves along with it.",
          unit: "", min: 1, max: pelletGun ? 60 : 200, step: 1,
        }, undefined, "damageFar"),
        one("headFactor", {
          name: "Head", hint: "How many times as much a head hit takes.",
          unit: "x", min: 1, max: 5, step: 0.1, live: () => `${round(damageAt(gun, "head", 0), 1)} damage`,
        }, () => HEAD_FACTOR),
        one("damageFar", {
          field: pelletGun ? "pelletDamageFar" : "damageFar",
          name: "Far away", hint: "What a body hit takes past the distance below. It moves along with the body until you set it yourself.",
          unit: "", min: 1, max: pelletGun ? 60 : 200, step: 1, dependsOn: [bodyKey],
          follows: ({ [bodyKey]: body = today[id].damage }) =>
            Math.max(1, Math.round((today[id].damageFar ?? today[id].damage) * body / today[id].damage)),
          live: () => (Number.isFinite(farDistance(gun)) ? `counts past ${farDistance(gun)} m` : "this gun does not get weaker; set the distance below first"),
        }, () => gun.damage, "farFrom"),
        {
          ...one("farFrom", {
            name: "Gets weaker past", hint: `From here on the far damage counts. ${NEVER_M} means never.`,
            unit: "m", min: 5, max: NEVER_M, step: 1,
            live: () => (Number.isFinite(farDistance(gun)) ? `past ${farDistance(gun)} m` : "never"),
          }, undefined, "damageFar"),
          get: () => Math.min(NEVER_M, farDistance(gun)),
          set: (value) => {
            gun.farFrom = value >= NEVER_M ? Infinity : value;
          },
        },
        TARGET_HEALTH_VALUE,
        BLOOD_VALUE,
      ],
    },
    {
      id: "gun-fire",
      gun: id,
      name: "Fire",
      live: () => describeFire(gun),
      values: [
        ...(hasModes(id)
          ? [{
            key: key("mode"), field: "mode",
            name: "Trigger", hint: "Hold: fires on. Click: one shot each. Burst: a few with each click.",
            unit: "", min: 0, max: 2, step: 1, options: MODE_NAMES,
            code: code("fireMode", "burst", "returnWaitMs"),
            get: () => MODES.indexOf(gun.fireMode),
            set: (value: number) => {
              gun.fireMode = MODES[value];
              if (gun.fireMode === "burst") gun.burst = today[id].burst ?? NEW_BURST;
              else delete gun.burst;
            },
          } satisfies TunedValue]
          : []),
        one("fireIntervalMs", {
          field: "interval",
          name: "Time between shots", hint: "Lower: fires faster. With bursts, the pause from one to the next.",
          unit: "ms",
          ...(gun.fireMode === "bolt" ? { min: 300, max: 2500, step: 10 } : pelletGun ? { min: 200, max: 2000, step: 10 } : { min: 35, max: 1000, step: 1 }),
        }),
        ...(hasModes(id)
          ? ([["count", "burstCount", "Shots in a burst", "How many come with one click.", "", 2, 6, 1],
            ["intervalMs", "burstGap", "Time inside a burst", "Between the shots of one burst.", "ms", 35, 200, 1]] as const)
            .map(([entry, field, name, hint, unit, min, max, stepSize]): TunedValue => ({
              key: key(field), field, name, hint, unit, min, max, step: stepSize,
              code: code("burst"),
              shown: () => gun.fireMode === "burst",
              get: () => (gun.burst ?? today[id].burst ?? NEW_BURST)[entry],
              set: (value) => {
                if (gun.burst) gun.burst = { ...gun.burst, [entry]: value };
              },
            }))
          : []),
        one("magazine", {
          name: "Magazine", hint: "Rounds before a reload. Shots already fired stay fired.",
          unit: "rounds", min: 1, max: pelletGun ? 12 : 150, step: 1,
        }),
      ],
    },
    {
      id: "gun-recoil",
      gun: id,
      name: "Recoil",
      drawsRecoil: true,
      values: [
        path("up", {
          field: "up",
          name: "Strength up", hint: "How hard the aim climbs. 0: not at all.",
          unit: "%", min: 0, max: 300, step: 5,
          live: () => (step ? `${degrees(end()[0])} with a shot` : `${degrees(end()[0])} up after ${lastShot} shots`),
        }),
        path("side", step
          ? {
            field: "sideStep",
            name: "Strength to the side", hint: "With each shot. Below 0 it goes left, above 0 right.",
            unit: "°", min: -2, max: 2, step: 0.02,
          }
          : {
            field: "side",
            name: "Strength to the side", hint: "Where the path ends. Below 0 it goes left, above 0 right.",
            unit: "°", min: -8, max: 8, step: 0.1,
          }),
        ...(step ? [] : [path("bend", settles(id)
          ? {
            field: "settle",
            name: "Settles after", hint: "It swings from side to side for so many shots. Lower: calm sooner.",
            unit: "shots", min: 4, max: 60, step: 1,
          }
          : {
            field: "bend",
            name: "Bends from shot", hint: "It goes straight up until then. Lower: leans to the side sooner.",
            unit: "", min: 0, max: Math.min(20, lastShot - 1), step: 1,
            live: () => (shape.side === 0 ? "nothing to bend while the side is 0" : `leans ${shape.side > 0 ? "right" : "left"} after shot ${shape.bend}`),
          })]),
        ...(settles(id)
          ? [path("sway", {
            field: "sway",
            name: "Swing at the start", hint: "How far it goes from side to side before it settles.",
            unit: "%", min: 0, max: 300, step: 5,
          })]
          : []),
        path("first", {
          field: "first",
          name: "First shot", hint: "The kick of the first shot of a spray, against the ones after it.",
          unit: "%", min: 0, max: 400, step: 10,
        }),
        one("hopUp", {
          field: "hop",
          name: "Hop", hint: "The view jumps up with each shot and is back by itself. The mouse cannot hold it.",
          unit: "°", min: 0, max: 4, step: 0.1,
        }),
        {
          ...one("kickEaseMs", {
            field: "ease",
            name: "Softness of the kick", hint: "Low: a hard knock. High: a slow push.",
            unit: "ms", min: 5, max: 200, step: 1,
            live: () => `two thirds of it are in after ${Math.round((gun.kickEaseMs ?? USUAL_EASE_MS) * 2.3)} ms`,
          }, () => USUAL_EASE_MS),
          set: (value) => {
            // A saved file has the usual softness with three decimals.
            if (Math.abs(value - USUAL_EASE_MS) < 0.001) delete gun.kickEaseMs;
            else gun.kickEaseMs = value;
          },
        },
        one("returnWaitMs", {
          field: "wait",
          name: "Wait before it comes back",
          hint: gun.fireMode === "auto" ? "After the last shot, once the next one would have come." : gun.burst ? "After the last shot of a burst." : "After each shot.",
          unit: "ms", min: 0, max: 1000, step: 10, dependsOn: hasModes(id) ? [key("mode")] : undefined,
        }, () => (gun.fireMode === "auto" || gun.burst ? 40 : 50)),
        one("returnMs", {
          field: "return",
          name: "Coming back takes", hint: "Lower: the sight is back on the target sooner.",
          unit: "ms", min: 60, max: 2000, step: 10,
        }),
        {
          key: key("ownReturn"), field: "ownReturn",
          name: "Comes back by itself", hint: "Yes: all the way, so do not pull. No: what you pull down is not given back.",
          unit: "", min: 0, max: 1, step: 1, options: ["No", "Yes"],
          code: code("ownReturn"),
          get: () => (gun.ownReturn ? 1 : 0),
          set: (value) => {
            gun.ownReturn = value === 1;
          },
        },
      ],
    },
    {
      id: "gun-hip",
      gun: id,
      name: "Spray from the hip",
      values: [
        ...(pelletGun
          ? [
            pellets("count", {
              field: "pellets", name: "Pellets", hint: "How many leave with one shot.",
              unit: "", min: 1, max: PELLETS.length + MORE_PELLETS.length, step: 1,
            }),
            pellets("spread", {
              field: "pelletSpread", name: "Pellets spread", hint: "Lower: closer together, so it reaches further.",
              unit: "%", min: 10, max: 300, step: 5,
              live: () => `${across(pelletReach(gun))}, from the hip and aimed`,
            }),
          ]
          : []),
        one("hipRing", {
          field: "ring",
          name: "Ring", hint: "Every hip shot lands inside it. Smaller: you hit more without aiming.",
          unit: "°", min: 0, max: 12, step: 0.1, live: () => (hipRingAt(gun, 0) > 0 ? across(hipRingAt(gun, 0)) : "no ring, every shot goes to the middle"),
        }, () => GUN_FAMILIES[family].hipRing, "hipSettle"),
        {
          key: key("ringEnd"), field: "ringEnd",
          name: "Ring closes to", hint: "Its size late in a spray. 100: it stays as it is.",
          unit: "%", min: 10, max: 100, step: 1, dependsOn: [key("ring")],
          code: code("hipSettle", "hipRing"),
          shown: () => wholeRing() > 0,
          saysNothing: noRing,
          get: () => (gun.hipSettle && wholeRing() > 0 ? (gun.hipSettle.ring / wholeRing()) * 100 : 100),
          set: (value) => {
            if (value >= 100) delete gun.hipSettle;
            else gun.hipSettle = { ring: round(wholeRing() * value / 100, 3), shots: gun.hipSettle?.shots ?? NEW_SETTLE_SHOTS };
          },
        },
        {
          key: key("ringShots"), field: "ringShots",
          name: "Closed after", hint: "How many shots that takes.",
          unit: "shots", min: 1, max: 60, step: 1,
          code: code("hipSettle"),
          shown: () => gun.hipSettle !== undefined && wholeRing() > 0,
          saysNothing: noRing,
          get: () => gun.hipSettle?.shots ?? NEW_SETTLE_SHOTS,
          set: (value) => {
            if (gun.hipSettle) gun.hipSettle = { ...gun.hipSettle, shots: value };
          },
        },
      ],
    },
    {
      id: "gun-handling",
      gun: id,
      name: "Handling",
      values: [
        one("raiseMs", {
          field: "raise",
          name: "Raising the sight", hint: "Until the shot is exact. Lower: you aim quicker.",
          unit: "ms", min: 40, max: 1000, step: 10,
        }),
        one("lowerMs", {
          field: "lower",
          name: "Lowering it", hint: "Back to the hip.",
          unit: "ms", min: 40, max: 800, step: 10,
        }, () => LOWER_MS),
        one("equipMs", {
          field: "equip",
          name: "Taking it in hand", hint: "Comes after the 200 ms that put the other gun away.",
          unit: "ms", min: 50, max: 2000, step: 10,
        }),
        ...(gun.reloadRoundMs === undefined
          ? [one("reloadMs", {
            field: "reload",
            name: "Reload", hint: "The hands and the sounds follow it. Counts from the next reload.",
            unit: "ms", min: 300, max: 8000, step: 50,
          })]
          : [
            one("reloadRoundMs", {
              field: "reloadRound",
              name: "Reload, each shell", hint: "The hands and the sounds follow it. Counts from the next reload.",
              unit: "ms", min: 100, max: 1000, step: 10,
              live: () => `${seconds(reloadDurationMs(gun, gun.magazine))} for all ${gun.magazine}`,
            }),
            one("reloadMs", {
              field: "reloadBase",
              name: "Reload, the rest", hint: "What it takes besides the shells.",
              unit: "ms", min: 100, max: 2000, step: 10,
            }),
          ]),
        AIM_SPEED_VALUES[family],
        {
          ...one("bulletSpeed", {
            name: "Bullet speed",
            hint: today[id].bulletSpeed === undefined
              ? `Of this gun alone. It is that of all ${FAMILY_NAMES[family]} guns until you set it yourself.`
              : "How fast its bullet flies after the first 5 m, which take no time. Slower needs more lead on a runner.",
            unit: "m/s", ...BULLET_SPEEDS, dependsOn: [familySpeed],
            follows: ({ [familySpeed]: all = todaysFamilySpeed[family] }) => today[id].bulletSpeed ?? all,
            live: () => describeFlight(getBulletSpeed(id)),
          }, () => families[family].bulletSpeed),
          // Before a gun could have its own, it had its family's. Every save with all numbers has the `equip`.
          before: { beside: key("equip"), was: (numberOf) => numberOf(familySpeed) },
        },
        BULLET_SPEED_VALUES[family],
        zoom(0, {
          field: "zoom",
          name: gun.adsZoom.length > 1 ? "Zoom, first step" : "Zoom", hint: "How many times larger everything is down the sight.",
          unit: "x", min: 1, max: 12, step: 0.05,
        }),
        ...(gun.adsZoom.length > 1
          ? [zoom(1, {
            field: "zoom2",
            name: "Zoom, second step", hint: "With the mouse wheel.",
            unit: "x", min: 1, max: 12, step: 0.05,
          })]
          : []),
        ...(irons
          ? [{
            key: key("ironZoom"),
            name: "Zoom, iron sights", hint: "On a gun with a scope also for the dot and the holo sight.",
            unit: "x", min: 1, max: 12, step: 0.05,
            code: {
              at: `src/game/weapons/iron-sights.ts: IRON_SIGHTS, ${id}, view.adsZoom`,
              text: () => `adsZoom: ${written(irons.adsZoom)}`,
            },
            get: () => irons.adsZoom[0],
            set: (value: number) => {
              irons.adsZoom = [value];
            },
          }]
          : []),
      ],
    },
  ];
}

const across = (halfAngle: number) => `${Math.round(2000 * Math.tan(halfAngle * DEG))} cm across at 10 m`;

/** From the first to the last of so many shots, fired as fast as the gun can. */
export function shotTimeMs({ fireIntervalMs, burst }: GunRules, shots: number): number {
  if (!burst) return (shots - 1) * fireIntervalMs;
  const { count, intervalMs } = burst;
  return Math.floor((shots - 1) / count) * ((count - 1) * intervalMs + fireIntervalMs) + ((shots - 1) % count) * intervalMs;
}

/** Shots to kill, with every shot (and pellet) a hit. */
function describeKill(id: WeaponId): string {
  const gun = getWeapon(id);
  const far = farDistance(gun);
  const count = (zone: "body" | "head", distance: number) => {
    const hits = hitsToKill(id, zone, distance);
    return `${hits} (${hits === 1 ? "at once" : seconds(shotTimeMs(gun, hits))})`;
  };
  const both = (distance: number) => `body ${count("body", distance)}, head ${count("head", distance)}`;
  const pellets = gun.pellets ? "With every pellet on the target." : "";
  return `Shots to kill: ${both(0)}.${Number.isFinite(far) ? `\nPast ${far} m: ${both(far + 1)}.` : ""}${pellets && `\n${pellets}`}`;
}

function describeFire(gun: GunRules): string {
  const { burst, fireIntervalMs, magazine } = gun;
  const perMinute = burst
    ? (60_000 * burst.count) / ((burst.count - 1) * burst.intervalMs + fireIntervalMs)
    : 60_000 / fireIntervalMs;
  return `${Math.round(perMinute)} rounds a minute. The magazine lasts ${seconds(shotTimeMs(gun, magazine))}.`;
}

const TARGET_HEALTH_VALUE: TunedValue = {
  key: "targetHealth",
  name: "Health of the targets, for all guns",
  hint: "Dummies, bots and drones. Hurt ones keep their share of it.",
  unit: "", min: 25, max: 400, step: 5,
  code: { at: "src/game/target-health.ts: DEFAULT_HEALTH", text: () => String(TARGET_RULES.health) },
  get: () => TARGET_RULES.health,
  set: (value) => {
    TARGET_RULES.health = value;
  },
};

const BLOOD_VALUE: TunedValue = {
  key: "blood",
  name: "Blood, for all guns and hands",
  hint: "How much flies off a dummy or a bot. Harder hits and heads always throw more. 0 is none.",
  unit: "%", min: 0, max: 250, step: 5,
  code: { at: "src/game/scene/runtime/shot-fx/blood.ts: BLOOD.amount", text: () => `amount: ${round(BLOOD.amount, 4)}` },
  get: () => BLOOD.amount * 100,
  set: (value) => {
    BLOOD.amount = value / 100;
  },
};

const families: Record<GunFamily, Live<(typeof GUN_FAMILIES)[GunFamily]>> = GUN_FAMILIES;
const aimSpeedValue = (family: GunFamily): TunedValue => ({
  key: `aimShare.${family}`,
  name: `Walking while aiming, all ${FAMILY_NAMES[family]} guns`,
  hint: "The most you move down the sight, as a part of the jog. Character motion: New.",
  unit: "%", min: 30, max: 100, step: 1,
  live: () => `${(jog() * families[family].aimShare).toFixed(1)} m/s`,
  code: { at: `${RULES_FILE}: GUN_FAMILIES.${family}.aimShare`, text: () => `aimShare: ${families[family].aimShare}` },
  get: () => families[family].aimShare * 100,
  set: (value) => {
    families[family].aimShare = value / 100;
  },
});
const AIM_SPEED_VALUES: Record<GunFamily, TunedValue> = {
  close: aimSpeedValue("close"),
  middle: aimSpeedValue("middle"),
  far: aimSpeedValue("far"),
};

const BULLET_SPEEDS = { min: 150, max: 3000, step: 10 };
const describeFlight = (speed: number) => `${Math.round((40 - BULLET_INSTANT_METRES) / speed * 1000)} ms to 40 m`;
const todaysFamilySpeed: Record<GunFamily, number> = {
  close: GUN_FAMILIES.close.bulletSpeed, middle: GUN_FAMILIES.middle.bulletSpeed, far: GUN_FAMILIES.far.bulletSpeed,
};
const bulletSpeedValue = (family: GunFamily): TunedValue => ({
  key: `bulletSpeed.${family}`,
  name: `Bullet speed, ${FAMILY_NAMES[family]} guns without their own`,
  hint: "How fast a bullet flies after its first 5 m, which take no time. Slower needs more lead on a runner. A gun with a speed of its own keeps it.",
  shown: () => WEAPON_IDS.some((id) => today[id].family === family && today[id].bulletSpeed === undefined),
  unit: "m/s", ...BULLET_SPEEDS,
  live: () => describeFlight(families[family].bulletSpeed),
  code: { at: `${RULES_FILE}: GUN_FAMILIES.${family}.bulletSpeed`, text: () => `bulletSpeed: ${families[family].bulletSpeed}` },
  get: () => families[family].bulletSpeed,
  set: (value) => {
    families[family].bulletSpeed = value;
  },
});
const BULLET_SPEED_VALUES: Record<GunFamily, TunedValue> = {
  close: bulletSpeedValue("close"),
  middle: bulletSpeedValue("middle"),
  far: bulletSpeedValue("far"),
};

const groups = WEAPON_IDS.flatMap(gunGroups);
/** Every gun's own climb, so many times as strong. */
const climbTimes = (factor: number) => Object.fromEntries(WEAPON_IDS.map((id) => [`${id}.up`, ownShape(id).up * factor]));

export const GUNS_TAB: TuningTab = {
  id: "guns",
  name: "Guns",
  sources: [...WEAPON_IDS.map(getWeapon), ...WEAPON_IDS.map((id) => IRON_SIGHTS[id]), GUN_FAMILIES, TARGET_RULES, BLOOD, shapes, pelletShape],
  groups,
  presets: [
    {
      name: "All guns as today",
      hint: "Takes every change of the guns out and leaves the movement.",
      values: Object.fromEntries(groups.flatMap((group) => group.values.map((value) => [value.key, value.get()]))),
    },
    { name: "Calm recoil", hint: "Every gun climbs about a third less than today.", values: climbTimes(0.65) },
    { name: "Strong recoil", hint: "Every gun climbs about half as much again as today.", values: climbTimes(1.5) },
    { name: "Quick kills", hint: "Targets have 75 health.", values: { targetHealth: 75 } },
    { name: "Long fights", hint: "Targets have 125 health.", values: { targetHealth: 125 } },
  ],
};
