import type { ReactNode } from "react";
import { useDevice } from "../input/hands";
import type { PadPictures } from "../input/pad/brand";
import { padName, type PadPicture, type PicturedAction } from "../input/pad/pad-names";
import { usePadPicture, usePadPictures } from "../input/use-pad-look";
import "./pad-print.css";

/**
 * The buttons of a controller, drawn by us in one color as strokes on a field
 * of 24 units. By their place on the controller: `south` is the lowest of the
 * four, whatever is printed on it.
 */

const Word = ({ x, y = 16.4, size = 12.5, children }: { x: number; y?: number; size?: number; children: string }) => (
  <text x={x} y={y} fontSize={size} textAnchor="middle">{children}</text>
);

const Face = ({ children }: { children: ReactNode }) => (
  <>
    <circle className="ground" cx="12" cy="12" r="10" />
    {children}
  </>
);

/** The four buttons as they lie, this one large. */
const Dots = ({ on }: { on: "south" | "east" | "west" | "north" }) =>
  ([["north", 12, 5], ["east", 19, 12], ["south", 12, 19], ["west", 5, 12]] as const).map(([name, x, y]) => (
    <circle key={name} className={name === on ? "full" : "faint"} cx={x} cy={y} r={name === on ? 4.2 : 2.2} />
  ));

/** Left ones; the right ones are their mirror. */
const BUMPER = "M2.5 19v-4.5C2.5 8.5 6.5 5 13 5h12.5a2.5 2.5 0 0 1 2.5 2.5V19z";
const TRIGGER = "M4 22v-9.5C4 6 7.5 2 14 2h6.5A2.5 2.5 0 0 1 23 4.5V22z";

const Bumper = ({ right = false, word }: { right?: boolean; word: string }) => (
  <>
    <path className="ground" d={BUMPER} transform={right ? "matrix(-1 0 0 1 30.5 0)" : undefined} />
    <Word x={right ? 14.6 : 15.9} y={16.2} size={11}>{word}</Word>
  </>
);
const Trigger = ({ right = false, word }: { right?: boolean; word: string }) => (
  <>
    <path className="ground" d={TRIGGER} transform={right ? "matrix(-1 0 0 1 27 0)" : undefined} />
    <Word x={right ? 12.8 : 14.2} y={17} size={11}>{word}</Word>
  </>
);

/** Without a word: the triggers and bumpers of both sides as they lie, this one full. */
const Shoulder = ({ on }: { on: "l1" | "r1" | "l2" | "r2" }) => (
  <>
    <path className={on === "l2" ? "full" : "faint"} d="M3 11.5C3 5.5 5.5 2 10.5 2H13v9.5z" />
    <path className={on === "l1" ? "full" : "faint"} d="M1.5 22v-3c0-2.5 1.5-4 4-4H13v7z" />
    <path className={on === "r2" ? "full" : "faint"} d="M27 11.5C27 5.5 24.5 2 19.5 2H17v9.5z" />
    <path className={on === "r1" ? "full" : "faint"} d="M28.5 22v-3c0-2.5-1.5-4-4-4H17v7z" />
  </>
);

const ARMS = { up: "M9 3h6v6l-3 3-3-3z", right: "M21 9v6h-6l-3-3 3-3z", down: "M15 21H9v-6l3-3 3 3z", left: "M3 15V9h6l3 3-3 3z" };
const Cross = ({ arm }: { arm?: keyof typeof ARMS }) => (
  <>
    <path className="ground" d="M9 2.5h6V9h6.5v6H15v6.5H9V15H2.5V9H9z" />
    {arm ? <path className="full" d={ARMS[arm]} /> : null}
  </>
);

/** Moved: arrows round it. Pressed: a full cap. */
const Stick = ({ side, pressed = false }: { side: "L" | "R"; pressed?: boolean }) => (
  <>
    {pressed
      ? <circle className="ground" cx="12" cy="12" r="10" />
      : <path className="full" d="M12 .8 14.6 4H9.4zM23.2 12 20 14.6V9.4zM12 23.2 9.4 20h5.2zM.8 12 4 9.4v5.2z" />}
    <circle className={pressed ? "full" : "ground"} cx="12" cy="12" r={pressed ? 7 : 6.6} />
    <g className={pressed ? "on-full" : undefined}><Word x={12} y={15.4} size={9.5}>{side}</Word></g>
  </>
);

const VIEW = <Face><path d="M7.5 7.5h6v5h-6zM10.8 15.8h5.7v-5" /></Face>;
const MENU = <Face><path d="M7.5 8.2h9M7.5 12h9M7.5 15.8h9" /></Face>;

type Drawing = readonly [width: number, drawing: ReactNode];

const ON_ALL = {
  l3: [24, <Stick side="L" pressed />],
  r3: [24, <Stick side="R" pressed />],
  leftStick: [24, <Stick side="L" />],
  rightStick: [24, <Stick side="R" />],
  dpad: [24, <Cross />],
  up: [24, <Cross arm="up" />],
  down: [24, <Cross arm="down" />],
  left: [24, <Cross arm="left" />],
  right: [24, <Cross arm="right" />],
} satisfies Partial<Record<PadPicture, Drawing>>;

const DRAWINGS: Record<PadPictures, Record<PadPicture, Drawing>> = {
  letters: {
    ...ON_ALL,
    south: [24, <Face><Word x={12}>A</Word></Face>],
    east: [24, <Face><Word x={12}>B</Word></Face>],
    west: [24, <Face><Word x={12}>X</Word></Face>],
    north: [24, <Face><Word x={12}>Y</Word></Face>],
    l1: [30.5, <Bumper word="LB" />],
    r1: [30.5, <Bumper word="RB" right />],
    l2: [27, <Trigger word="LT" />],
    r2: [27, <Trigger word="RT" right />],
    view: [24, VIEW],
    menu: [24, MENU],
  },
  shapes: {
    ...ON_ALL,
    south: [24, <Face><path d="M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6" /></Face>],
    east: [24, <Face><circle cx="12" cy="12" r="4.6" /></Face>],
    west: [24, <Face><path d="M8 8h8v8H8z" /></Face>],
    north: [24, <Face><path d="M12 6.8l5 8.4H7z" /></Face>],
    l1: [30.5, <Bumper word="L1" />],
    r1: [30.5, <Bumper word="R1" right />],
    l2: [27, <Trigger word="L2" />],
    r2: [27, <Trigger word="R2" right />],
    view: [24, <><rect className="ground" x="8" y="9.5" width="8" height="12.5" rx="4" /><path d="M12 6V2M7.2 7 5 3.8M16.8 7 19 3.8" /></>],
    menu: [24, <><rect className="ground" x="8" y="11" width="8" height="11.5" rx="4" /><path d="M7.5 2.2h9M7.5 5.2h9M7.5 8.2h9" /></>],
  },
  dots: {
    ...ON_ALL,
    south: [24, <Dots on="south" />],
    east: [24, <Dots on="east" />],
    west: [24, <Dots on="west" />],
    north: [24, <Dots on="north" />],
    l1: [30, <Shoulder on="l1" />],
    r1: [30, <Shoulder on="r1" />],
    l2: [30, <Shoulder on="l2" />],
    r2: [30, <Shoulder on="r2" />],
    view: [24, VIEW],
    menu: [24, MENU],
  },
};

/** One button, as high as a key cap (1.5 em). */
export function PadPrint({ picture, set }: { picture: PadPicture; set: PadPictures }) {
  const [width, drawing] = DRAWINGS[set][picture];
  return (
    <svg className="pad-print" viewBox={`0 0 ${width} 24`} style={{ width: `${(width / 24) * 1.5}em` }} role="img" aria-label={padName(picture, set)}>
      {drawing}
    </svg>
  );
}

/** A button for the menus' own hints and rows, in the pictures of the controller in use. */
export function PadPicturePrint({ picture }: { picture: PadPicture }) {
  return <PadPrint picture={picture} set={usePadPictures()} />;
}

/** Wherever a key cap stands for an action: `children` is that cap. A controller gets its button, a phone nothing. */
export function ActionPrint({ action, children }: { action: PicturedAction; children: ReactNode }) {
  const device = useDevice();
  const picture = usePadPicture(action);
  if (picture) return <PadPicturePrint picture={picture} />;
  return device === "touch" ? null : children;
}

export type PadHint = { pictures: readonly PadPicture[]; text: string };

/** The line of buttons at the foot of a menu. Only with a controller. */
export function PadHints({ hints }: { hints: readonly PadHint[] }) {
  const set = usePadPictures();
  if (useDevice() !== "pad") return null;
  return (
    <div className="pad-hints" aria-hidden="true">
      {hints.map(({ pictures, text }) => (
        <span key={text}>
          {pictures.map((picture) => <PadPrint key={picture} picture={picture} set={set} />)}
          {text}
        </span>
      ))}
    </div>
  );
}
