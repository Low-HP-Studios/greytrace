import { actuatorOf, hasTriggerMotors, isPs5Pad } from "../../src/game/feel/outlets";

/** What the page says about a connected controller. */
export type PadInfo = {
  index: number;
  /** In plain words. */
  name: string;
  /** As the browser calls it. */
  id: string;
  /** The browser knows which button is which. */
  isStandard: boolean;
  isPs5: boolean;
  motors: boolean;
  triggerMotors: boolean;
};

/** The numbers of the browser's standard layout. */
export const BUTTON = {
  south: 0, east: 1, west: 2, north: 3, l1: 4, r1: 5, l2: 6, r2: 7,
  view: 8, menu: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15,
} as const;
export type ButtonPlace = keyof typeof BUTTON;
export const PLACES = Object.keys(BUTTON) as ButtonPlace[];

const PLACE_NAMES: Record<ButtonPlace, string> = {
  south: "Bottom", east: "Right", west: "Left", north: "Top", l1: "L1", r1: "R1", l2: "L2", r2: "R2",
  view: "View", menu: "Menu", l3: "L3", r3: "R3", up: "Up", down: "Down", left: "Left", right: "Right",
};
const XBOX_NAMES: Partial<Record<ButtonPlace, string>> = {
  south: "A", east: "B", west: "X", north: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", l3: "LS", r3: "RS",
};
const PLAYSTATION_NAMES: Partial<Record<ButtonPlace, string>> = {
  south: "Cross", east: "Circle", west: "Square", north: "Triangle", view: "Create", menu: "Options",
};

const isXbox = (id: string) => /045e|xbox|xinput/i.test(id);
const isPlayStation = (id: string) => /054c/i.test(id);

export function buttonName(place: ButtonPlace, id = ""): string {
  const own = isXbox(id) ? XBOX_NAMES : isPlayStation(id) ? PLAYSTATION_NAMES : {};
  return own[place] ?? PLACE_NAMES[place];
}

const PLAYSTATION_SIGNS: Partial<Record<ButtonPlace, string>> = {
  south: "\u2715", east: "\u25cb", west: "\u25a1", north: "\u25b3",
};
/** Short enough to stand on the button. */
export const buttonSign = (place: ButtonPlace, id: string) =>
  (isPlayStation(id) && PLAYSTATION_SIGNS[place]) || buttonName(place, id);

export function describePad(pad: Gamepad): PadInfo {
  const { id } = pad;
  const actuator = actuatorOf(pad);
  return {
    index: pad.index,
    name: isPs5Pad(id) ? (/0df2/i.test(id) ? "PS5 Edge controller" : "PS5 controller")
      : isXbox(id) ? "Xbox controller"
      : isPlayStation(id) ? "PlayStation controller"
      : "Controller",
    id,
    isStandard: pad.mapping === "standard",
    isPs5: isPs5Pad(id),
    motors: actuator !== null,
    triggerMotors: actuator !== null && hasTriggerMotors(actuator),
  };
}

/** What this controller can do in this browser, in one or two sentences. */
export function whatItCan({ isPs5, isStandard, motors, triggerMotors }: PadInfo, triggers: "no" | "ask" | "yes"): string {
  if (isPs5 && triggers === "yes") return "Vibration works, and its triggers push back.";
  if (isPs5) {
    if (triggers === "ask") {
      return motors
        ? "Vibration works right away. For the push back of the triggers, press Connect below."
        : "This browser gives it no vibration by itself. Press Connect below: then the motors and the triggers both work, by cable.";
    }
    return motors
      ? "Vibration works. This browser cannot reach the triggers: use Chrome or Edge on a computer."
      : "This browser can reach neither its motors nor its triggers. Use Chrome or Edge on a computer.";
  }
  if (!motors) return `This browser cannot make this controller vibrate.${isStandard ? " Sticks and buttons work." : ""}`;
  return triggerMotors
    ? "Vibration works right away, also a buzz inside the triggers. These triggers cannot push back: they have no motor for it."
    : "Vibration works right away. Its triggers have no motors.";
}
