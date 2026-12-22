import * as THREE from "three";
import type { LoadedGun } from "../../src/game/scene/WeaponModels";
import { contactMarks, measureMotion, type MotionReport, type RestRotations } from "./measure";
import type { NewMotion } from "./new-motion";
import type { LabRig } from "./rig";
import { LabStage, type Tile, VIEW_LABELS, type ViewName } from "./stage";
import { getLabState, LAB_STATES, type LabState, SCENE_PRESS_S, type SpeedSet } from "./states";
import { findSoles, type MotionTrack, recordTrack, type SoleMap } from "./track";

/** Today's clips, or the ones being made. */
export type SourceName = "old" | "new";
/** The body as others see it, or as the player wears it under the camera. */
export type BodyName = "thirdPerson" | "firstPerson";
export const SOURCE_LABELS: Record<SourceName, string> = { old: "Today", new: "New" };
export const BODY_LABELS: Record<BodyName, string> = {
  thirdPerson: "Seen by others",
  firstPerson: "Worn by the player",
};

type RigEntry = { rig: LabRig; soles: SoleMap; rest: RestRotations };

export type Smoothness =
  & Pick<MotionReport, "state" | "footJump" | "kinks" | "view">
  & Pick<MotionReport["trunk"], "twistDeg">
  & Pick<MotionReport["feet"], "sinkCm" | "slideCm" | "worstSlideCm">;

export type SheetOptions = {
  state: string;
  sources?: SourceName[];
  views?: ViewName[];
  /** Body for the outside views; the first-person view always shows the player's. */
  body?: BodyName;
  /** Speeds per source; by default today's for the old clips, the planned ones for the new. */
  speeds?: Partial<Record<SourceName, SpeedSet>>;
  /** Pictures over one cycle (or one scene). */
  columns?: number;
  /** Part of the cycle or scene to show, 0..1. */
  from?: number;
  to?: number;
  tileWidth?: number;
  marks?: boolean;
};

export const DEFAULT_SPEEDS: Record<SourceName, SpeedSet> = { old: "today", new: "planned" };
const SHEET_VIEWS: ViewName[] = ["firstPerson", "front", "side", "threeQuarter"];
const SHEET_HEADER = 26;
const SHEET_LABEL = 20;
const OUTSIDE_TILE_ASPECT = 0.8;

export class Lab {
  private readonly rigs = new Map<string, RigEntry>();
  private readonly tracks = new Map<string, MotionTrack>();
  private readonly newMotion: NewMotion | null;
  private pitch = 0;

  constructor(
    readonly stage: LabStage,
    rigs: Array<{ source: SourceName; body: BodyName; rig: LabRig }>,
    newMotion: NewMotion | null,
  ) {
    this.newMotion = newMotion;
    for (const { source, body, rig } of rigs) {
      // Before anything moves it: the sole and the bone frames come from the rest pose.
      const rest: RestRotations = {};
      for (const bone of rig.bones) rest[bone.name] = bone.getWorldQuaternion(new THREE.Quaternion());
      this.rigs.set(`${source}/${body}`, { rig, soles: findSoles(rig.model), rest });
      stage.add(rig);
    }
  }

  has(source: SourceName, stateId: string): boolean {
    return source === "old" ? !getLabState(stateId).newOnly : this.newMotion?.covers(stateId) === true;
  }

  private entry(source: SourceName, body: BodyName): RigEntry {
    const entry = this.rigs.get(`${source}/${body}`);
    if (!entry) throw new Error("There is no new motion yet: see review/anim/motion/README.md");
    return entry;
  }

  rig(source: SourceName, body: BodyName): LabRig {
    return this.entry(source, body).rig;
  }

  setGun(gun: LoadedGun | null): void {
    for (const { rig } of this.rigs.values()) rig.setGun(gun);
    this.tracks.clear();
  }

  /** Radians. Safe to call every frame: only a change costs anything. */
  setPitch(pitch: number): void {
    if (this.pitch === pitch) return;
    this.pitch = pitch;
    for (const { rig } of this.rigs.values()) rig.setPitch(pitch);
    this.tracks.clear();
  }

  track(source: SourceName, body: BodyName, state: LabState, speeds: SpeedSet): MotionTrack {
    const key = `${source}/${body}/${state.id}/${speeds}`;
    let track = this.tracks.get(key);
    if (!track) {
      const { rig, soles } = this.entry(source, body);
      track = recordTrack(rig, soles, state, speeds);
      this.tracks.set(key, track);
    }
    return track;
  }

  measure(
    source: SourceName,
    body: BodyName,
    stateId: string,
    speeds: SpeedSet = DEFAULT_SPEEDS[source],
  ): MotionReport {
    const state = getLabState(stateId);
    if (!this.has(source, stateId)) throw new Error(`No new motion for "${stateId}"`);
    const track = this.track(source, body, state, speeds);
    const mirrored = this.has(source, state.mirror)
      ? {
        track: this.track(source, body, getLabState(state.mirror), speeds),
        name: state.mirror === state.id ? "its own other half" : state.mirror,
      }
      : null;
    return measureMotion(track, state, this.entry(source, body).rest, SCENE_PRESS_S, mirrored);
  }

  /**
   * Plays states at `hz` steps a second and says only how smooth they were:
   * for many random scenes (`random-mixed@7`), which are not worth keeping.
   */
  smoothness(source: SourceName, body: BodyName, stateIds: readonly string[], hz: number): Smoothness[] {
    return stateIds.filter((id) => this.has(source, id)).map((id) => {
      const state = getLabState(id);
      const { rig, soles, rest } = this.entry(source, body);
      const track = recordTrack(rig, soles, state, DEFAULT_SPEEDS[source], hz);
      const { footJump, kinks, view, trunk, feet } = measureMotion(track, state, rest, SCENE_PRESS_S, null);
      return {
        state: id, footJump, kinks, view, twistDeg: trunk.twistDeg, sinkCm: feet.sinkCm, slideCm: feet.slideCm,
        worstSlideCm: feet.worstSlideCm,
      };
    });
  }

  /** Every state the source has, on both bodies. */
  measureAll(source: SourceName, speeds: SpeedSet = DEFAULT_SPEEDS[source]): Record<BodyName, MotionReport[]> {
    const of = (body: BodyName) =>
      LAB_STATES.filter((state) => this.has(source, state.id))
        .map((state) => this.measure(source, body, state.id, speeds));
    return { thirdPerson: of("thirdPerson"), firstPerson: of("firstPerson") };
  }

  /** Pictures in even steps over one cycle, a row per view, as a PNG data URL. */
  sheet(options: SheetOptions): string {
    const state = getLabState(options.state);
    const body = options.body ?? "thirdPerson";
    const views = options.views ?? SHEET_VIEWS;
    const columns = options.columns ?? 8;
    const width = options.tileWidth ?? 240;
    const from = options.from ?? 0;
    const to = options.to ?? 1;
    const sources = (options.sources ?? ["old", "new"]).filter((source) => this.has(source, state.id));
    if (sources.length === 0) throw new Error(`No new motion for "${state.id}"`);
    const heights = views.map((view) => Math.round(view === "firstPerson" ? (width * 9) / 16 : width / OUTSIDE_TILE_ASPECT));
    const blockHeight = heights.reduce((sum, height) => sum + height, 0);
    const output = document.createElement("canvas");
    output.width = columns * width;
    output.height = SHEET_HEADER + sources.length * (SHEET_LABEL + blockHeight);
    const context = output.getContext("2d")!;
    context.fillStyle = "#14181c";
    context.fillRect(0, 0, output.width, output.height);
    context.fillStyle = "#ffffff";
    context.font = "600 15px sans-serif";
    context.fillText(`${state.label} (${state.id})`, 8, 18);

    // A whole cycle's last picture would repeat its first; a part or a scene shows both ends.
    const whole = state.duration === null && from === 0 && to === 1;
    const shareAt = (column: number) => from + ((to - from) * column) / Math.max(1, whole ? columns : columns - 1);
    const canvas = this.stage.renderer.domElement;
    sources.forEach((source, block) => {
      const speeds = options.speeds?.[source] ?? DEFAULT_SPEEDS[source];
      const outside = this.rig(source, body);
      const own = this.rig(source, "firstPerson");
      const marks = options.marks === false ? null : contactMarks(this.track(source, body, state, speeds));
      const top = SHEET_HEADER + block * (SHEET_LABEL + blockHeight);
      this.stage.setSize(output.width, blockHeight, 1);
      let period = 0;
      // Once through, picture after picture, as it plays: what jumps here jumps there.
      outside.seek(state, speeds, 0);
      own.seek(state, speeds, 0);
      for (let column = 0; column < columns; column += 1) {
        const share = shareAt(column);
        period = outside.period();
        const time = Math.min(share * period, state.duration === null ? Infinity : period - 1e-4);
        outside.seek(state, speeds, time);
        own.seek(state, speeds, time);
        let y = 0;
        const tiles = views.map((view, row): Tile => {
          const tile = {
            x: column * width, y, width, height: heights[row], view, marks,
            rig: view === "firstPerson" ? own : outside,
          };
          y += heights[row];
          return tile;
        });
        this.stage.render(tiles, blockHeight, column === 0);
      }
      context.drawImage(canvas, 0, top + SHEET_LABEL);
      context.fillStyle = "#c9d3da";
      context.font = "13px sans-serif";
      context.fillText(
        `${SOURCE_LABELS[source]}: ${outside.driver.describe()}, ${state.speed(speeds).toFixed(2)} m/s. ` +
          `Views: ${views.map((view) => VIEW_LABELS[view]).join(", ")}. Outside views: ${BODY_LABELS[body].toLowerCase()}.`,
        8, top + 14,
      );
      context.fillStyle = "#ffffff";
      for (let column = 0; column < columns; column += 1) {
        context.fillText(`${Math.round(shareAt(column) * period * 1000)} ms`, column * width + 6, top + SHEET_LABEL + 15);
      }
    });
    return output.toDataURL("image/png");
  }
}
