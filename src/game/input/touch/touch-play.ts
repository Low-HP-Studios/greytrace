import { type Finger, Fingers } from "../../../sim/input/touch/fingers";
import { TappedCrouch, WallKick } from "../../../sim/input/touch/helpers";
import { type GlassArea, type Placed, placeAt, placeSpot } from "../../../sim/input/touch/layout";
import { LOOK_RANK, type LookRank, ThumbLook } from "../../../sim/input/touch/thumb-look";
import { ThumbStick } from "../../../sim/input/touch/thumb-stick";
import { type PressKind, TouchPress } from "../../../sim/input/touch/touch-press";
import { LATCHING_PLACES, type TouchButton, type TouchLayout, type TouchPlace } from "../../settings/touch/touch-settings";
import { HAND_ACTIONS, type HandAction } from "../actions";
import { handSettings } from "../hand-settings";
import type { Hands } from "../hands";
import { getMoreButtons, getTouchLayout, READY_LAYOUTS } from "./layouts";
import { TOUCH } from "./touch-numbers";

/** Also on the glass: the plates of the two guns. */
export type GlassPlace = Exclude<TouchPlace, "plates"> | "longGun" | "shortGun";
/** What a finger does. "look" turns the view, "stick" walks. */
type Job = GlassPlace | "look";

/** What a map without guns has on the glass beside its own two plates. */
const RUN_PLACES: ReadonlySet<TouchPlace> = new Set(["stick", "more", "pause", "jump", "crouch", "sprint", "lookAround", "view", "help"]);

const RADIANS = Math.PI / 180;
const STICK_SIZE = READY_LAYOUTS.two.stick?.size ?? 20;
const OTHER_PEEK: Partial<Record<HandAction, HandAction>> = { peekLeft: "peekRight", peekRight: "peekLeft" };

/**
 * In play: from the fingers on the glass to what the hands ask for. It knows
 * no page and no elements: touch-layer.ts brings the events, with the time of
 * each, and calls `step` once before every frame.
 */
export class TouchPlay {
  readonly stick = new ThumbStick(TOUCH);
  /** What can be hit now, in points. */
  placed: Placed<GlassPlace>[] = [];
  /** The sheet under "More", and what is on it. */
  moreOpen = false;
  sheet: Placed<GlassPlace>[] = [];
  private readonly fingers = new Fingers<Job>(TOUCH.mostFingers);
  private readonly look = new ThumbLook(TOUCH);
  /** The same for the finger on the eye button: it turns the view and leaves the aim. */
  private readonly around = new ThumbLook(TOUCH);
  private readonly presses = new Map<HandAction, TouchPress>();
  private readonly kick = new WallKick();
  private readonly tapped = new TappedCrouch();
  private readonly plates: Placed<GlassPlace>[] = [];
  private layout: TouchLayout = {};
  private area: GlassArea = { left: 0, top: 0, right: 0, bottom: 0 };
  private crouchUpAt: number | null = null;
  private sprinted = false;
  private reloaded = false;
  private seenLetGo: number;
  private open = false;
  /** The finger on the gun in the hands; lifted soon and in the same place it puts the gun away. */
  private onHeldGun: { id: number; ms: number } | null = null;
  private shotMs = Number.NEGATIVE_INFINITY;
  private takenMs = Number.NEGATIVE_INFINITY;
  private struckMs = Number.NEGATIVE_INFINITY;
  /** The aim button was pressed with empty hands: that was a heavy blow, and it stays one until it is lifted. */
  private aimStrikes = false;

  /** `getHeldPlate`: the plate of the gun in the hands; null with empty ones. */
  constructor(private readonly hands: Hands, private readonly getHeldPlate: () => "longGun" | "shortGun" | null) {
    this.seenLetGo = hands.letGoes;
  }

  /** Points for a millimetre of the layout, with the size he has set. */
  get perMm(): number {
    return TOUCH.perMm * handSettings.touch.size;
  }

  /** The glass between the edges, the settings or the plates are new. `onlyRuns`: a map without guns, where the buttons for them leave the glass to the view. */
  lay(area: GlassArea, plates: readonly Placed<GlassPlace>[] = this.plates, onlyRuns = false) {
    const { touch } = handSettings;
    this.area = area;
    this.layout = getTouchLayout(touch, (area.bottom - area.top) / this.perMm);
    if (plates !== this.plates) this.plates.splice(0, this.plates.length, ...plates);
    const place = (buttons: TouchLayout) => (Object.entries(buttons) as [TouchPlace, TouchButton][]).flatMap(([name, spot]) =>
      (name === "plates" || (onlyRuns && !RUN_PLACES.has(name)) ? [] : [placeSpot<GlassPlace>(name, spot, area, this.perMm, touch.mirror)]));
    this.sheet = place(getMoreButtons(touch));
    this.placed = [...place(this.layout), ...this.sheet, ...this.plates];
  }

  // ── Events ────────────────────────────────────────────────

  /** `nowMs`: the event's own time. `atMs`: the same on the clock of the game. */
  down(id: number, x: number, y: number, nowMs: number, atMs: number) {
    if (!this.open) return;
    const finger = this.fingers.down(id, x, y, nowMs);
    if (!finger) return;
    const wasMore = this.moreOpen;
    const least = TOUCH.leastButton * TOUCH.perMm;
    // In a layout of his own the open sheet can lie on other buttons: then it is on top.
    const place = ((wasMore && placeAt(this.sheet, x, y, 0, this.isOpen)) || placeAt(this.placed, x, y, least, this.isOpen))?.place ?? null;
    // Any finger beside the sheet closes it, and does its own work, too.
    if (wasMore) this.moreOpen = false;
    if (place === null) this.beside(finger, nowMs);
    else if (place === "more") {
      finger.job = "more";
      this.moreOpen = !wasMore;
    } else {
      finger.job = place;
      if (place === "longGun" || place === "shortGun") this.touchGun(place, id, nowMs, atMs);
      else this.press(this.actionOf(place), nowMs, atMs);
    }
  }

  move(id: number, x: number, y: number, nowMs: number) {
    const finger = this.fingers.find(id);
    if (!finger) return;
    const rank = this.rankOf(finger.job);
    if (finger.job === "stick") {
      this.stick.move(x, y, nowMs);
    } else if (finger.job === "lookAround") {
      this.setSpeed();
      this.around.move(finger, x, y, LOOK_RANK.free, nowMs);
    } else if (rank !== null) {
      this.setSpeed();
      this.look.move(finger, x, y, rank, nowMs);
    }
    finger.x = x;
    finger.y = y;
    finger.atMs = nowMs;
  }

  up(id: number, nowMs: number, atMs: number) {
    const finger = this.fingers.up(id);
    if (!finger) return;
    this.look.up(id);
    this.around.up(id);
    const { job } = finger;
    if (job === "stick") this.stick.up();
    if (job === null || job === "look") return;
    if (this.onHeldGun?.id === id) {
      const isTap = nowMs - this.onHeldGun.ms < TOUCH.tapMs &&
        Math.hypot(finger.x - finger.fromX, finger.y - finger.fromY) < TOUCH.awaySlip * TOUCH.perMm;
      if (isTap && !this.fights(nowMs)) this.press("unarm", nowMs, atMs);
      this.onHeldGun = null;
    }
    const action = this.actionOf(job);
    if (!action || !HAND_ACTIONS[action].held) return;
    if (action === "fire") this.shotMs = nowMs;
    this.pressOf(action).lift(this.kindOf(job), nowMs, TOUCH.tapMs);
    this.tell(action, atMs);
  }

  /** The fingers that really touch, by the browser: all others were lifted and nobody said so. */
  keep(isThere: (id: number) => boolean, nowMs: number, atMs: number) {
    const { list } = this.fingers;
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (!isThere(list[i].id)) this.up(list[i].id, nowMs, atMs);
    }
  }

  // ── Before every frame ────────────────────────────────────

  /** `open`: play runs and a finger has it. */
  sync(open: boolean, atMs: number) {
    const { hands } = this;
    if (hands.letGoes !== this.seenLetGo) {
      this.seenLetGo = hands.letGoes;
      // Only at Go something stays: the way he walks, the view and the sight.
      if (open && this.open && hands.lastKept.includes("aim")) this.keepAtGo();
      else this.stop(atMs);
    }
    if (!open && this.open) this.stop(atMs);
    this.open = open;
  }

  step(nowMs: number, atMs: number) {
    if (!this.open) return;
    const { hands, stick, look, around } = this;
    const { seen } = hands;
    stick.perMm = this.stickMm;
    stick.step(nowMs, seen.aims);
    if (stick.sprints) hands.press("touch", "sprint", atMs);
    else hands.release("touch", "sprint", atMs);
    hands.stick(stick.way.x, stick.way.y, stick.way.push, stick.fresh);

    if (look.yaw !== 0 || look.pitch !== 0) hands.drag(look.yaw, look.pitch);
    look.clear();
    // With the sight up there is nothing to look round for. The finger still there turns nothing until it was lifted.
    if (seen.aims && this.fingers.has("lookAround")) this.endLookAround(atMs);
    if (around.yaw !== 0 || around.pitch !== 0) hands.around(around.yaw, around.pitch);
    around.clear();

    const ahead = stick.way.push > 0 && stick.way.y > 0.3;
    const { holdJumpKicks } = handSettings.touch;
    if (this.kick.step(holdJumpKicks && this.fingers.has("jump") && hands.held("jump"), seen.wall, seen.canClimb && ahead)) {
      hands.release("touch", "jump", atMs);
      hands.press("touch", "jump", atMs);
    }

    // Put away with the sight tapped up: it must not come up with the next gun by itself.
    if (this.getHeldPlate() === null) this.unlatch("aim", atMs);
    // A tapped sight ends with the reload that takes it down; a finger still on the button keeps it, as a held mouse button does.
    if (seen.reloads && !this.reloaded) this.unlatch("aim", atMs);
    this.reloaded = seen.reloads;

    const crouch = this.pressOf("crouch");
    const isUsed = this.crouchUpAt !== null && nowMs >= this.crouchUpAt;
    if (this.tapped.step(crouch.latched, seen.sliding, seen.onGround, ahead, stick.sprints) || isUsed) this.unlatch("crouch", atMs);
    if (isUsed || !crouch.latched) this.crouchUpAt = null;
    if (stick.sprints && !this.sprinted) {
      this.unlatch("peekLeft", atMs);
      this.unlatch("peekRight", atMs);
    }
    this.sprinted = stick.sprints;
  }

  /** For the picture: held or staying. */
  isDown(place: GlassPlace): boolean {
    return this.kindOf(place) === "hold" ? this.fingers.has(place) : this.presses.get(place as HandAction)?.down === true;
  }

  /** A finger is on the glass. */
  get touched(): boolean {
    return this.fingers.list.length > 0;
  }

  get zooms(): boolean {
    const { seen } = this.hands;
    // The sheet under "More" takes its place: on a low glass they would lie on each other.
    return seen.aims && seen.zoomSteps > 1 && !this.moreOpen;
  }

  /** The eye button is there: like the zoom it makes room for the sheet, and with the sight up its place is free glass. */
  get canLookAround(): boolean {
    return !this.hands.seen.aims && !this.moreOpen;
  }

  /** The end of everything the fingers do. Those still there do nothing until they were lifted. */
  private stop(atMs: number) {
    const { hands } = this;
    this.fingers.dropAll();
    this.stick.stop();
    this.look.stop();
    this.around.stop();
    for (const [action, press] of this.presses) {
      press.clear();
      hands.release("touch", action, atMs);
    }
    hands.release("touch", "sprint", atMs);
    hands.stick(0, 0, 0, false);
    this.crouchUpAt = null;
    this.onHeldGun = null;
    this.sprinted = false;
    this.moreOpen = false;
  }

  // ── Inside ────────────────────────────────────────────────

  /** No button under it: the stick on its side, the view everywhere else. */
  private beside(finger: Finger<Job>, nowMs: number) {
    const shareOf = (x: number) => (x - this.area.left) / (this.area.right - this.area.left);
    // He walks on the side where he has put the stick.
    const stick = this.placed.find(({ place }) => place === "stick");
    const isRight = stick !== undefined && shareOf(stick.x) > 0.5;
    const share = shareOf(finger.x);
    if ((isRight ? 1 - share : share) >= TOUCH.stickShare) {
      finger.job = "look";
    } else if (!this.fingers.has("stick")) {
      finger.job = "stick";
      this.stick.perMm = this.stickMm;
      this.stick.down(finger.x, finger.y, nowMs);
    }
  }

  private readonly isOpen = (place: GlassPlace): boolean => {
    if (place === "stick") return false;
    if (place === "zoom") return this.zooms;
    if (place === "lookAround") return this.canLookAround;
    return this.moreOpen || !this.isInSheet(place);
  };

  isInSheet(place: GlassPlace): boolean {
    return this.sheet.some((button) => button.place === place);
  }

  /** A larger ring wants longer ways of the thumb. */
  private get stickMm(): number {
    return (this.perMm * (this.layout.stick?.size ?? STICK_SIZE)) / STICK_SIZE;
  }

  private actionOf(place: GlassPlace): HandAction | null {
    if (place === "stick" || place === "more" || place === "longGun" || place === "shortGun") return null;
    return place === "fireLeft" ? "fire" : place;
  }

  /** The gun that is not in the hands is taken at once; the one in the hands is put away when the finger lifts. */
  private touchGun(plate: "longGun" | "shortGun", id: number, nowMs: number, atMs: number) {
    if (this.getHeldPlate() !== plate) {
      this.takenMs = nowMs;
      this.press(plate === "longGun" ? "primary" : "sidearm", nowMs, atMs);
    } else if (!this.fights(nowMs)) {
      this.onHeldGun = { id, ms: nowMs };
    }
  }

  /** A finger that comes to the gun in the hands now is there by accident, or taps a second time out of haste. */
  private fights(nowMs: number): boolean {
    const { hands } = this;
    return hands.held("fire") || hands.held("aim") || hands.seen.raise > 0 ||
      nowMs - this.shotMs < TOUCH.awayAfterShotMs || nowMs - this.takenMs < TOUCH.awayAfterTakeMs ||
      nowMs - this.struckMs < TOUCH.awayAfterMeleeMs;
  }

  private buttonOf(place: GlassPlace): TouchButton | undefined {
    return place === "longGun" || place === "shortGun" ? undefined : this.layout[place];
  }

  /** What only happens on the press cannot stay down. */
  private kindOf(place: GlassPlace): PressKind {
    // With empty hands it strikes: a tap is one blow, a finger that stays goes on.
    if (place === "aim" && this.aimStrikes) return "hold";
    return LATCHING_PLACES.includes(place as TouchPlace) ? this.buttonOf(place)?.press ?? "hold" : "hold";
  }

  private rankOf(job: Job | null): LookRank | null {
    if (job === null || job === "stick" || job === "lookAround") return null;
    if (job === "look") return LOOK_RANK.free;
    const button = this.buttonOf(job);
    if (!button?.look) return null;
    return (button.fromX === "left") !== handSettings.touch.mirror ? LOOK_RANK.left : LOOK_RANK.button;
  }

  private pressOf(action: HandAction): TouchPress {
    let press = this.presses.get(action);
    if (!press) this.presses.set(action, press = new TouchPress());
    return press;
  }

  private press(action: HandAction | null, nowMs: number, atMs: number) {
    if (!action) return;
    if (action === "melee") this.struckMs = nowMs;
    if (action === "aim") this.aimStrikes = this.getHeldPlate() === null;
    if (!HAND_ACTIONS[action].held) {
      this.hands.press("touch", action, atMs);
      this.hands.release("touch", action, atMs);
      return;
    }
    this.pressOf(action).press(nowMs);
    const other = OTHER_PEEK[action];
    if (other) this.unlatch(other, atMs);
    if (action === "jump" && this.pressOf("crouch").latched) this.crouchUpAt = nowMs + TOUCH.crouchAfterJumpMs;
    this.tell(action, atMs);
  }

  private unlatch(action: HandAction, atMs: number) {
    const press = this.presses.get(action);
    if (!press?.latched) return;
    press.stop();
    this.tell(action, atMs);
  }

  private endLookAround(atMs: number) {
    for (const finger of this.fingers.list) if (finger.job === "lookAround") finger.job = null;
    this.pressOf("lookAround").clear();
    this.around.stop();
    this.tell("lookAround", atMs);
  }

  private tell(action: HandAction, atMs: number) {
    if (this.pressOf(action).down) this.hands.press("touch", action, atMs);
    else this.hands.release("touch", action, atMs);
  }

  private setSpeed() {
    const { thumb, thumbBy, invert, swipeBoost } = handSettings.touch;
    const { look, around } = this;
    look.turn = thumb * thumbBy.hip * RADIANS;
    look.turnUp = invert ? -look.turn : look.turn;
    around.turn = look.turn * TOUCH.aroundTimes;
    around.turnUp = look.turnUp * TOUCH.aroundUpTimes;
    look.boosts = swipeBoost && this.hands.seen.raise === 0;
    look.perMm = TOUCH.perMm;
  }

  /** The trigger and all the rest has to be let go once; a finger on it only turns the view. */
  private keepAtGo() {
    for (const [action, press] of this.presses) if (action !== "aim" && action !== "lookAround") press.clear();
    for (const finger of this.fingers.list) {
      const { job } = finger;
      if (job === "stick" || job === "look" || job === "aim" || job === "lookAround") continue;
      finger.job = this.rankOf(job) === null ? null : "look";
    }
    this.crouchUpAt = null;
  }
}
