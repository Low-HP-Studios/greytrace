import { useMemo } from "react";
import type { WeaponId } from "../../src/game/weapons/catalog";
import { BODY_LABELS, type BodyName, type Lab, SOURCE_LABELS, type SourceName } from "./lab";
import type { MotionReport } from "./measure";
import type { SpeedSet } from "./states";

type Column = { source: SourceName; body: BodyName; speeds: SpeedSet };
type Row = { label: string; hint: string; value: (report: MotionReport) => string | null };

const one = (value: number) => value.toFixed(1);
const whole = (value: number) => String(Math.round(value));

const ROWS: Row[] = [
  { label: "Foot slide per step", hint: "How far the touching part of the sole moves over the ground while planted; mean, and the worst step",
    value: (r) => r.speedMps > 0 ? `${one(r.feet.slideCm)} cm, worst ${one(r.feet.worstSlideCm)}` : `${one(r.feet.slideCm)} cm` },
  { label: "Slide across the travel", hint: "The sideways part of it: diagonals played with a straight clip show here",
    value: (r) => r.speedMps > 0 ? `${one(r.feet.acrossCm)} cm` : null },
  { label: "Skim", hint: "Moved close to the ground just before landing and after lift-off, or by a foot that never plants",
    value: (r) => r.speedMps > 0 ? `${one(r.feet.skimCm)} cm` : null },
  { label: "Foot height", hint: "Deepest the sole goes below the ground, and how far above it the feet stay at their lowest",
    value: (r) => `${one(r.feet.sinkCm)} cm below, ${one(r.feet.floatCm)} cm above` },
  { label: "Ground contact", hint: "Time each foot is down, steps per minute, and the share of the cycle in the air",
    value: (r) => r.speedMps > 0
      ? `${whole(r.feet.contactMs)} ms, ${whole(r.feet.stepsPerMinute)} steps/min, ${whole(r.feet.flightPercent)}% in the air` : null },
  { label: "Straightest knee", hint: "Left and right; 0 is a locked leg",
    value: (r) => `${whole(r.knees.Left.minBend)}° and ${whole(r.knees.Right.minBend)}°` },
  { label: "Knee snap", hint: "Largest change of the bending speed between two frames while the leg is nearly straight",
    value: (r) => `${whole(Math.max(r.knees.Left.snapDegPerS, r.knees.Right.snapDegPerS))}°/s` },
  { label: "Ankle and knee kink", hint: "Largest change of speed from one 120 Hz sample to the next: ankle height, and knee at any bend",
    value: (r) => `${one(r.kinks.ankleCm)} cm, ${one(r.kinks.kneeDeg)}°` },
  { label: "Foot jump", hint: "Largest change of an ankle's way over the ground from one 60 Hz frame to the next, and how often it is over 15 cm",
    value: (r) => `${one(r.footJump.cm)} cm, thrown ${r.footJump.thrown} times` },
  { label: "Knee at landing", hint: "Bend when the left and the right foot start to carry",
    value: (r) => r.knees.Left.landBend !== null && r.knees.Right.landBend !== null
      ? `${whole(r.knees.Left.landBend)}° and ${whole(r.knees.Right.landBend)}°` : null },
  { label: "Spine twist", hint: "Largest turn between the hips and the upper chest; a person manages about 45 to 50",
    value: (r) => `${whole(r.trunk.twistDeg)}°` },
  { label: "Head and eye height", hint: "Mean over the cycle: a crouch walk should not lift the head over its cover",
    value: (r) => `${one(r.trunk.headCm)} and ${one(r.trunk.eyeCm)} cm` },
  { label: "Lowest eye and hips", hint: "Over the player's feet: a dip shows here, not in the mean",
    value: (r) => `${one(r.view.eyeLowCm)} and ${one(r.view.hipsLowCm)} cm` },
  { label: "Eye and gun step", hint: "Farthest the eye goes up or down, and the gun in the aim frame, in one 60 Hz frame; sliding in takes 6 cm",
    value: (r) => `${one(r.view.eyeStepCm)} and ${one(r.view.gunStepCm)} cm` },
  { label: "Barrel off the aim", hint: "Mean, left + and up +, and how far it moves",
    value: (r) => `${whole(r.gun.yawDeg)}° and ${whole(r.gun.pitchDeg)}°, moves ${one(r.gun.yawRangeDeg)}° and ${one(r.gun.pitchRangeDeg)}°` },
  { label: "Hips up and down", hint: "And side to side", value: (r) => `${one(r.hips.bounceCm)} cm, sway ${one(r.hips.swayCm)}` },
  { label: "Hips turn, tip, tilt", hint: "Range of yaw, pitch and roll",
    value: (r) => `${one(r.hips.yawDeg)}°, ${one(r.hips.pitchDeg)}°, ${one(r.hips.rollDeg)}°` },
  { label: "Joint speed jump", hint: "Largest change of turning speed between two 60 Hz frames",
    value: (r) => `${whole(r.jumps[0].value)}°/s (${r.jumps[0].joint}), usual ${whole(r.typicalJump)}` },
  { label: "Loop seam", hint: "Pose difference after one cycle, and the joint whose speed jumps most there, against its worst elsewhere",
    value: (r) => r.seam ? `${one(r.seam.gapDeg)}°, ${r.seam.joint} ${whole(r.seam.jumpDegPerS)}°/s, elsewhere ${whole(r.seam.elsewhereDegPerS)}` : null },
  { label: "Left against right", hint: "Mean foot difference to the mirrored legs, and the timing that fits best (0.50 is even)",
    value: (r) => r.symmetry ? `${one(r.symmetry.footCm)} cm, at ${r.symmetry.shift.toFixed(2)}` : null },
  { label: "Peek: head, chest, hips", hint: "Sideways travel at full peek, and the eye's",
    value: (r) => r.peek
      ? `${one(r.peek.headCm)}, ${one(r.peek.chestCm)}, ${one(r.peek.hipsCm)} cm; eye ${one(r.peek.eyeCm)}` : null },
  { label: "Peek: bend per joint", hint: "One large number is a fold at that joint",
    value: (r) => r.peek ? Object.entries(r.peek.bendDeg).map(([joint, bend]) => `${joint} ${whole(bend)}°`).join(", ") : null },
];

/** The measurements of the state on screen, one column per motion and body. */
export function ReportTable({ lab, stateId, columns, gun, pitch }: {
  lab: Lab;
  stateId: string;
  columns: Column[];
  /** The gun in the hands and the look pitch: both change the pose. */
  gun: WeaponId;
  pitch: number;
}) {
  const key = columns.map((column) => `${column.source}/${column.body}/${column.speeds}`).join();
  const reports = useMemo(
    () => {
      lab.setPitch(pitch);
      return columns.map((column) => lab.measure(column.source, column.body, stateId, column.speeds));
    },
    // `columns` is a new array on every render; `key` says when it differs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lab, stateId, key, gun, pitch],
  );
  return (
    <table className="lab-report">
      <thead>
        <tr>
          <th scope="col">Measured over one cycle</th>
          {columns.map((column) => (
            <th scope="col" key={`${column.source}/${column.body}`}>
              {SOURCE_LABELS[column.source]}, {BODY_LABELS[column.body].toLowerCase()}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROWS.map((row) => {
          const values = reports.map(row.value);
          if (values.every((value) => value === null)) return null;
          return (
            <tr key={row.label} title={row.hint}>
              <th scope="row">{row.label}</th>
              {values.map((value, i) => <td key={`${columns[i].source}/${columns[i].body}`}>{value ?? ""}</td>)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
