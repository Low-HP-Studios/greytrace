/** A page made up for the tests: boxes with names, and just enough of the browser for the focus to walk over them. */
const COMPOUND = /([\w-]+|\*)?((?:\.[\w-]+|\[[^\]]+\]|:disabled)*)/;

function fits(element, selector) {
  return selector.split(",").some((one) => {
    const [, tag, rest] = COMPOUND.exec(one.trim());
    if (tag && tag !== "*" && tag !== element.tag) return false;
    return (rest.match(/\.[\w-]+|\[[^\]]+\]|:disabled/g) ?? []).every((part) => {
      if (part === ":disabled") return element.disabled;
      if (part[0] === ".") return element.classes.includes(part.slice(1));
      const [, name, value] = /\[([\w-]+)(?:="([^"]*)")?\]/.exec(part);
      return name in element.attributes && (value === undefined || element.attributes[name] === value);
    });
  });
}

class MadeElement extends EventTarget {
  parentElement = null;
  children = [];
  clicks = 0;
  shown = true;
  disabled = false;
  dataset = {};
  id = "";

  constructor(page, tag, name, [left, top, width, height] = [0, 0, 10, 10], attributes = {}) {
    super();
    Object.assign(this, { page, tag, textContent: name, box: { left, top, right: left + width, bottom: top + height, width, height } });
    this.classes = (attributes.class ?? "").split(" ");
    this.attributes = attributes;
  }

  add(...children) {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
    return this;
  }

  remove() {
    this.parentElement.children = this.parentElement.children.filter((child) => child !== this);
    this.parentElement = null;
    // As the browser does it.
    if (this.contains(this.page.activeElement)) this.page.activeElement = this.page.body;
  }

  matches(selector) { return fits(this, selector); }
  closest(selector) { return this.matches(selector) ? this : this.parentElement?.closest(selector) ?? null; }
  contains(other) { return other === this || this.children.some((child) => child.contains(other)); }
  all() { return this.children.flatMap((child) => [child, ...child.all()]); }
  querySelectorAll(selector) { return this.all().filter((one) => one.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  getAttribute(name) { return this.attributes[name] ?? null; }
  getBoundingClientRect() { return this.box; }
  getClientRects() { return this.shown ? [this.box] : []; }
  scrollIntoView() { this.page.scrolledTo = this; }
  scrollBy(_, y) { this.scrolled = (this.scrolled ?? 0) + y; }
  focus() { this.page.activeElement = this; }
  click() { this.clicks += 1; this.onclick?.(); }
}

/** A slider with whole steps. */
class MadeSlider extends MadeElement {
  value = "50";
  stepUp(times) { this.value = String(Math.min(100, Number(this.value) + times)); }
  stepDown(times) { this.value = String(Math.max(0, Number(this.value) - times)); }
}

/** Puts the page in the place of `document`; `takeDown` gives back what was there. */
export function makePage() {
  const saved = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, KeyboardEvent: globalThis.KeyboardEvent };
  const page = { activeElement: null, pointerLockElement: null, scrolledTo: null };
  page.body = new MadeElement(page, "body", "");
  page.activeElement = page.body;
  globalThis.document = page;
  globalThis.getComputedStyle = (element) => ({ visibility: "visible", overflowY: element.scrolls ? "auto" : "visible" });
  globalThis.KeyboardEvent = class extends Event {
    constructor(type, init) {
      super(type, init);
      this.key = init.key;
    }
  };
  const box = (tag, name, at, attributes) => new MadeElement(page, tag, name, at, attributes);
  return {
    page,
    box,
    button: (name, at, attributes) => box("button", name, at, attributes),
    slider: (name, at) => new MadeSlider(page, "input", name, at, { type: "range" }),
    at: () => page.activeElement.textContent,
    takeDown: () => Object.assign(globalThis, saved),
  };
}
