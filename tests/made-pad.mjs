/** A controller made up for the tests: like Chrome it gives new objects at every reading. */
const NAMES = ["south", "east", "west", "north", "l1", "r1", "l2", "r2", "view", "menu", "l3", "r3", "up", "down", "left", "right"];

export function makePad({ index = 0, id = "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", mapping = "standard" } = {}) {
  const values = NAMES.map(() => 0);
  const axes = [0, 0, 0, 0];
  return {
    index,
    id,
    mapping,
    set(name, value = 1) {
      values[NAMES.indexOf(name)] = value;
    },
    /** Up is positive here; the browser gives it negative. */
    stick(side, x, y) {
      const at = side === "left" ? 0 : 2;
      axes[at] = x;
      axes[at + 1] = -y;
    },
    rest() {
      values.fill(0);
      axes.fill(0);
    },
    read: () => ({
      index, id, mapping, connected: true, timestamp: 0, axes: [...axes],
      buttons: values.map((value) => ({ value, pressed: value > 0, touched: value > 0 })),
    }),
  };
}

/** What `navigator.getGamepads` gives, with a count of how often it was asked. */
export function makePads(...pads) {
  const list = { pads, calls: 0, getGamepads: () => [] };
  list.getGamepads = () => {
    list.calls += 1;
    const slots = [null, null, null, null];
    for (const pad of list.pads) slots[pad.index] = pad.read();
    return slots;
  };
  return list;
}
