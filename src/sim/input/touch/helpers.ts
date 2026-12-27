/** Two small helps for a thumb that has too much to do. Both give plain presses; what comes of them is up to the movement. */

/**
 * Keep the jump down and he pushes off the next wall: the same press a mouse
 * player makes at the touch. One for each touch, and none where he is about
 * to climb.
 */
export class WallKick {
  private done = false;

  /** True: let go of the jump and press it again. */
  step(held: boolean, wall: boolean, climbs: boolean): boolean {
    if (!wall) this.done = false;
    if (!held || !wall || climbs || this.done) return false;
    this.done = true;
    return true;
  }
}

/**
 * A crouch that was only tapped. A tap is far shorter than a slide, so the
 * crouch stays; when the slide is over he gets up if he still goes ahead, and
 * a sprint always gets him up.
 */
export class TappedCrouch {
  private slid = false;
  private sprinted = false;

  /** True: get up. A slide that goes off an edge is not over yet: it goes on where it lands. */
  step(latched: boolean, sliding: boolean, onGround: boolean, ahead: boolean, sprints: boolean): boolean {
    const slideEnds = this.slid && !sliding && onGround;
    const sprintStarts = sprints && !this.sprinted;
    if (sliding) this.slid = true;
    else if (onGround || !latched) this.slid = false;
    this.sprinted = sprints;
    return latched && !sliding && ((slideEnds && ahead) || sprintStarts);
  }
}
