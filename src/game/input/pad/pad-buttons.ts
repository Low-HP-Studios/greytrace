import { LetGoGuard, PressEdge } from "../../../sim/input/press";
import { pressedFrom, releasedFrom } from "./pad-reader";
import { PAD_BUTTONS, type PadButton, type PadState } from "./pad-state";

/** Presses and releases of the 16 buttons, for play and for the menus alike: whoever is on top gets them. */
export class PadButtons {
  private readonly edges = PAD_BUTTONS.map(() => new PressEdge());
  private readonly guard = new LetGoGuard(PAD_BUTTONS.length);
  private readonly counts = PAD_BUTTONS.map(() => false);

  /** What is held now counts again only once it was let go. `kept`: these go on. */
  arm(kept: (button: PadButton) => boolean = () => false) {
    for (let i = 0; i < PAD_BUTTONS.length; i += 1) {
      if (!this.edges[i].down || kept(PAD_BUTTONS[i])) continue;
      this.guard.arm(i);
      this.counts[i] = false;
    }
  }

  /** The same for a controller that is read for the first time. */
  take(state: PadState) {
    for (let i = 0; i < PAD_BUTTONS.length; i += 1) {
      this.edges[i].down = state.values[i] >= pressedFrom(i);
      this.counts[i] = false;
    }
    this.arm();
  }

  step(state: PadState, onChange: (button: PadButton, down: boolean) => void) {
    for (let i = 0; i < PAD_BUTTONS.length; i += 1) {
      const edge = this.edges[i];
      edge.step(state.values[i], pressedFrom(i), releasedFrom(i));
      const counts = this.guard.step(i, edge.down);
      if (counts === this.counts[i]) continue;
      this.counts[i] = counts;
      onChange(PAD_BUTTONS[i], counts);
    }
  }
}
