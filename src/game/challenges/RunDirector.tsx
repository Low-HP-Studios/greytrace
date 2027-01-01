import { type RefObject, useEffect, useRef } from "react";
import * as THREE from "three";
import { sharedAudioManager } from "../Audio";
import { getRecord } from "../career/career-data";
import { usualScore } from "../career/career-numbers";
import { careerOf } from "../career/career-store";
import { whyNotCounted } from "../career/counting";
import { shotLedger } from "../career/shot-ledger";
import { feel } from "../feel/feel";
import { gameNow } from "../game-clock";
import { getActionWord } from "../input/action-word";
import { handSettings, onHandSettings } from "../input/hand-settings";
import { type Device, DEVICES, hands, type OtherDevice } from "../input/hands";
import { type AssistStrength, strongerAssist } from "../input/pad/pad-settings";
import { LOADOUT_SLOT, WEAPON_SLOT } from "../hud/rack/rack-places";
import { getPlaygroundArea, type PlaygroundSectionId } from "../scene/playground/layout";
import { dropPlaygroundToast, getPlaygroundHud, setPlaygroundSection, showPlaygroundToast } from "../scene/playground/playground-store";
import type { KeptPlay } from "../scene/runtime/kept-play";
import { useRangeFrame } from "../scene/runtime/range-frame";
import type { GameplayRuntimeHandle } from "../scene/runtime/types";
import { getSession, subscribeSession } from "../session";
import type { TargetCast, TargetStore } from "../targets/target-store";
import { getWeapon, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { getAdvice } from "./advice";
import { CHALLENGES, getChallenge, RUN_MS, RUN_RESPAWN_MS, scoreRun } from "./challenges";
import { COUNT_BEAT_MS, COUNT_BEATS } from "./count";
import { FALLEN_GOES_AFTER_MS, FirstShotOrder, NEXT_AFTER_MS } from "./first-shot";
import { nextSeed, startRun } from "./next-run";
import {
  addToTally,
  clearRunTally,
  dispatchRun,
  getRun,
  isRunCardUp,
  isRunOn,
  isRunUp,
  type RunResult,
  type RunState,
  runTally,
  setRunKeys,
  subscribeRun,
} from "./run-store";

/**
 * Brings a challenge onto the range: puts the player on his line with a full
 * gun, lets the targets of the challenge in, watches the time and the line, and
 * makes the score. The state itself is in run-store.ts; the picture in
 * hud/RunHud.tsx.
 *
 * Whoever ends a run, the range is given back in one place (`onRunChange`), so
 * free practice never keeps a challenge's targets.
 */

/** Bullets fired before the end still land and count, but not for longer. */
const SETTLE_MS = 300;
/** The strip the player stays in, from the area's spawn. */
const STRIP = { side: 4, ahead: 1, behind: 4 } as const;
const OUTSIDE_MS = 2000;
const LAST_SHOWN = 10;
/** A second device may turn the view by so much in all: somebody knocked against the mouse. */
const OTHERS_TURN = 5 * THREE.MathUtils.DEG2RAD;
const TWO_DEVICES = "two devices";

/** An empty range. */
const NOBODY: TargetCast = { ids: new Set(), respawnMs: null, play: null };

/** What the director remembers of the run under way; outside the canvas, which can be rebuilt. */
type Course = {
  /** The run it has prepared the range for. */
  phase: RunState["phase"];
  count: number;
  isPlaced: boolean;
  beat: number;
  /** The area he had switched off before its plate was hit: it is off again afterwards. */
  wasEmpty: PlaygroundSectionId | null;
  outsideSince: number | null;
  /** Something in this run makes it worthless as a score. */
  notSaved: string | null;
  /** Who fired first: the run is his. */
  device: Device | null;
  /** The strongest aim assist since Go: another tab can change it in the middle. */
  help: Record<OtherDevice, AssistStrength>;
  // First shot only.
  order: FirstShotOrder | null;
  standing: string;
  fellAt: number | null;
  fallen: string | null;
  fallenGoesAt: number;
};

const newCourse = (): Course => ({
  phase: "idle",
  count: 0,
  isPlaced: false,
  beat: -1,
  wasEmpty: null,
  outsideSince: null,
  notSaved: null,
  device: null,
  help: { pad: "off", touch: "off" },
  order: null,
  standing: "",
  fellAt: null,
  fallen: null,
  fallenGoesAt: 0,
});

const _spawn = new THREE.Vector3();

export function RunDirector({ kept, runtimeRef, store, loadout }: {
  kept: KeptPlay;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  store: TargetStore;
  loadout: WeaponLoadout;
}) {
  const course = kept.get("run.course", newCourse);
  const loadoutRef = useRef(loadout);
  loadoutRef.current = loadout;

  // The range follows the state of the run.
  useEffect(() => {
    const onRunChange = () => {
      const run = getRun();
      if (run.phase === course.phase && run.count === course.count) return;
      course.phase = run.phase;
      course.count = run.count;
      // An old message is about what was before, and a card would stand on it.
      // At Go one from the count would jump down just as the first target comes.
      if (run.phase === "countdown" || run.phase === "running" || isRunCardUp()) dropPlaygroundToast();
      switch (run.phase) {
        case "idle":
          dropPlaygroundToast();
          store.setCast(null, "all");
          runtimeRef.current?.cancelTrigger();
          if (course.wasEmpty) setPlaygroundSection(course.wasEmpty, false);
          course.wasEmpty = null;
          break;
        case "countdown":
          course.isPlaced = false;
          course.beat = -1;
          course.outsideSince = null;
          course.notSaved = null;
          course.device = null;
          clearRunTally();
          store.setCast(NOBODY, "all");
          runtimeRef.current?.cancelTrigger();
          break;
        case "running":
          hands.clearTurned();
          course.help.pad = handSettings.pad.assist;
          course.help.touch = handSettings.touch.assist;
          letTargetsIn(run, course, store);
          break;
        case "settling":
          runtimeRef.current?.cancelTrigger();
          break;
        case "result":
        case "stopped":
          store.setCast(NOBODY, "all");
          runtimeRef.current?.cancelTrigger();
          break;
      }
    };
    onRunChange();
    return subscribeRun(onRunChange);
  }, [course, runtimeRef, store]);

  useEffect(() => onHandSettings(() => {
    course.help.pad = strongerAssist(course.help.pad, handSettings.pad.assist);
    course.help.touch = strongerAssist(course.help.touch, handSettings.touch.assist);
  }), [course]);

  // A pause, a lost mouse, a left window and the gun rack end the run under way; what
  // comes back is a new count. The menu ends it for good.
  useEffect(() => {
    let byRack = false;
    return subscribeSession(() => {
      const { phase, overlay } = getSession();
      if (phase === "menu") {
        dispatchRun({ type: "end" });
      } else if (overlay !== "none") {
        byRack = overlay === "guns" || (byRack && getRun().covered);
        dispatchRun({ type: "covered" });
      } else {
        const { covered, challenge, gun } = getRun();
        if (covered && challenge && gun) {
          dispatchRun({
            type: "uncovered",
            gun: byRack ? gunInHand(runtimeRef.current, loadoutRef.current, gun) : sameSlot(loadoutRef.current, gun),
            seed: nextSeed(challenge),
            byRack,
          });
        }
        byRack = false;
      }
    });
  }, [runtimeRef]);

  useEffect(() => shotLedger.listen((shot) => {
    const { phase, startedAt } = getRun();
    if (startedAt === null || (phase !== "running" && phase !== "settling")) return;
    const at = shot.firedAtMs - startedAt;
    if (at < 0 || at >= RUN_MS) return;
    course.device ??= shot.device;
    course.notSaved ??= whyNotCounted() ?? (shot.device === course.device ? null : TWO_DEVICES);
    addToTally(shot);
  }), [course]);

  useEffect(() => setRunKeys({
    again: () => {
      const { challenge, gun } = getRun();
      if (!challenge || !gun) return false;
      startRun(challenge, isRunCardUp() ? gunInHand(runtimeRef.current, loadoutRef.current, gun) : gun);
      return true;
    },
    otherGun: () => {
      if (!isRunOn()) return false;
      const rack = getActionWord("guns");
      showPlaygroundToast(`One gun per run.${rack && ` ${rack} to change it.`}`);
      return true;
    },
    plate: (area) => {
      const challenge = CHALLENGES.find((entry) => entry.area === area);
      if (isRunUp() || !challenge) return false;
      course.wasEmpty = getPlaygroundHud().sections[challenge.area] ? null : challenge.area;
      startRun(challenge.id, gunInHand(runtimeRef.current, loadoutRef.current, loadoutRef.current.primary));
      return true;
    },
  }), [course, runtimeRef]);

  useRangeFrame(() => {
    const run = getRun();
    const runtime = runtimeRef.current;
    if (run.phase === "idle" || run.covered || !run.challenge || !run.gun || !runtime) return;
    if (getSession().phase !== "playing") return;
    const nowMs = gameNow();
    switch (run.phase) {
      case "countdown": {
        const slot = WEAPON_SLOT[getWeapon(run.gun).slot];
        if (!course.isPlaced || runtime.getSlotInHand() !== slot) {
          placePlayer(run, runtime, !course.isPlaced);
          course.isPlaced = true;
          return;
        }
        if (run.countAt === null) {
          if (runtime.isGunUp(slot)) dispatchRun({ type: "gunUp", nowMs });
          return;
        }
        const beat = Math.floor((nowMs - run.countAt) / COUNT_BEAT_MS);
        if (beat >= COUNT_BEATS) {
          sharedAudioManager.playPlaygroundCue("checkpoint");
          feel.go();
          dispatchRun({ type: "go", nowMs });
          return;
        }
        if (beat !== course.beat) {
          course.beat = beat;
          sharedAudioManager.playPlaygroundCue("option");
          feel.count(COUNT_BEATS - beat);
        }
        watchLine(run, course, runtime, nowMs);
        return;
      }
      case "running":
        if (nowMs - (run.startedAt ?? nowMs) >= RUN_MS) {
          dispatchRun({ type: "timeUp" });
          return;
        }
        if (course.order) stepFirstShot(course, store, nowMs);
        watchLine(run, course, runtime, nowMs);
        return;
      case "settling": {
        const startedAt = run.startedAt ?? nowMs;
        const endedAt = startedAt + RUN_MS;
        if (nowMs - endedAt < SETTLE_MS && shotLedger.countOpen(startedAt, endedAt) > 0) return;
        sharedAudioManager.playPlaygroundCue("finish");
        finish(run, course, store, nowMs);
        return;
      }
    }
  });

  return null;
}

/** The gun he holds, if he holds one. */
function gunInHand(runtime: GameplayRuntimeHandle | null, loadout: WeaponLoadout, otherwise: WeaponId): WeaponId {
  const slot = runtime?.getSlotInHand();
  return slot ? loadout[LOADOUT_SLOT[slot]] : sameSlot(loadout, otherwise);
}

/** The gun that is now in this one's slot: a pasted profile can change it behind the pause menu. */
const sameSlot = (loadout: WeaponLoadout, gun: WeaponId): WeaponId => loadout[getWeapon(gun).slot];

function placePlayer({ challenge, gun }: RunState, runtime: GameplayRuntimeHandle, onLine: boolean) {
  if (!challenge || !gun) return;
  const { area } = getChallenge(challenge);
  if (onLine) {
    const { position, yaw, pitch } = getPlaygroundArea(area).spawn;
    runtime.teleportPlayer(_spawn.fromArray(position), yaw, pitch);
    setPlaygroundSection(area, true);
  }
  runtime.readyGuns(WEAPON_SLOT[getWeapon(gun).slot]);
}

function letTargetsIn({ challenge: id, seed }: RunState, course: Course, store: TargetStore) {
  if (!id) return;
  const { cast, pattern, respawnMs = RUN_RESPAWN_MS } = getChallenge(id);
  course.fellAt = course.fallen = null;
  if (cast.length > 0) {
    course.order = null;
    store.setCast({ ids: new Set(cast), respawnMs, play: { seed, pattern } }, "all");
    return;
  }
  course.order = new FirstShotOrder(seed);
  standUp(course, store, course.order.next().id);
}

function standUp(course: Course, store: TargetStore, id: string) {
  course.standing = id;
  course.fellAt = null;
  // The fallen one lies there a little longer. None comes back by itself.
  const ids = new Set(course.fallen ? [course.fallen, id] : [id]);
  store.setCast({ ids, respawnMs: null, play: null }, [id]);
}

function stepFirstShot(course: Course, store: TargetStore, nowMs: number) {
  if (course.fallen && nowMs >= course.fallenGoesAt) {
    course.fallen = null;
    store.setCast({ ids: new Set([course.standing]), respawnMs: null, play: null }, []);
  }
  if (course.fellAt === null) {
    if (isDown(store, course.standing)) course.fellAt = nowMs;
    return;
  }
  if (nowMs - course.fellAt < NEXT_AFTER_MS || !course.order) return;
  course.fallen = course.standing;
  course.fallenGoesAt = course.fellAt + FALLEN_GOES_AFTER_MS;
  standUp(course, store, course.order.next().id);
}

function isDown(store: TargetStore, id: string): boolean {
  const targets = store.getAll();
  for (let i = 0; i < targets.length; i += 1) if (targets[i].id === id) return targets[i].disabled;
  return false;
}

function watchLine(run: RunState, course: Course, runtime: GameplayRuntimeHandle, nowMs: number) {
  const place = runtime.getPlayerPosition();
  if (!place || !run.challenge) return;
  const { position } = getPlaygroundArea(getChallenge(run.challenge).area).spawn;
  const ahead = position[2] - place.z;
  const isInside = Math.abs(place.x - position[0]) <= STRIP.side && ahead <= STRIP.ahead && -ahead <= STRIP.behind;
  if (isInside) {
    course.outsideSince = null;
  } else if (course.outsideSince === null) {
    course.outsideSince = nowMs;
    showPlaygroundToast("Back to the line", OUTSIDE_MS);
  } else if (nowMs - course.outsideSince >= OUTSIDE_MS) {
    dispatchRun({ type: "leftLine", nowMs });
  }
}

/** Kills there would have been: a target that still stands counts by the health it lost. */
function countHurt(store: TargetStore): number {
  const cast = store.getCast();
  let hurt = 0;
  for (const { id, disabled, hp, maxHp } of store.getAll()) {
    if (!disabled && cast?.ids.has(id)) hurt += 1 - hp / maxHp;
  }
  return hurt;
}

/** Since Go. */
const hasSecondTurned = (device: Device) =>
  DEVICES.some((other) => other !== device && hands.turnedBy[other] > OTHERS_TURN);

function finish({ challenge: id, gun, seed }: RunState, course: Course, store: TargetStore, nowMs: number) {
  if (!id || !gun) return;
  const { shots, hits, heads, kills } = runTally;
  const score = scoreRun(kills + countHurt(store), hits, shots);
  const device = course.device ?? hands.device;
  const career = careerOf(device);
  const before = getRecord(career.get().data, id, device)?.guns[gun];
  const reason = course.notSaved ?? whyNotCounted() ?? (shots === 0 ? "you did not fire a shot" : null) ??
    (hasSecondTurned(device) ? TWO_DEVICES : null);
  const notSaved = reason && `Not saved: ${reason}.`;
  const help = device === "mouse" ? null : course.help[device];
  const result: RunResult = {
    score,
    kills,
    shots,
    hits,
    heads,
    bestBefore: before?.best.score ?? null,
    usualBefore: usualScore(before),
    last: [...(before?.last ?? []), score].slice(-LAST_SHOWN),
    advice: getAdvice(getChallenge(id), gun, runTally),
    notSaved,
    device,
    help,
    tilt: device === "touch" && handSettings.touch.tilt !== "off",
  };
  dispatchRun({ type: "finish", nowMs, result });
  if (notSaved) return;
  // Writing takes a few milliseconds, which this frame does not have.
  setTimeout(() => career.addRun({ challenge: id, gun, score, kills, shots, hits, heads, seed, ...(help && { help }) }));
}
