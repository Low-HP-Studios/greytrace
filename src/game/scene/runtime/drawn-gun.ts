import * as THREE from "three";

const _at = new THREE.Vector3();

/**
 * Third person, a gun drawn from empty hands. While it comes up the clips have
 * the body and the arms are solved onto the gun; then PlayerMotion takes the
 * body with that pose still on the bones, solved arms included. The gun placed
 * from such a hand is turned by the hold a second time (the Grinder jumped 26 cm
 * in one frame), so it leaves from where it was drawn to, as fast as the pose does.
 */
export class DrawnGun {
  private gun: object | null = null;
  /** From the player's place, not turned with him: his pose is not either. */
  private readonly position = new THREE.Vector3();
  private readonly quaternion = new THREE.Quaternion();

  /**
   * In every frame in which `gun` is drawn: at the end of it, or for the heavy
   * before it is pulled into the arms' reach. That pull is always at its limit
   * here and comes again in the next frame.
   */
  keep(gun: object, group: THREE.Object3D, player: THREE.Vector3): void {
    this.gun = gun;
    this.position.subVectors(group.position, player);
    this.quaternion.copy(group.quaternion);
  }

  /** Lays the kept place over the one the hand gives; `share` 0 forgets it. */
  lay(gun: object, group: THREE.Object3D, player: THREE.Vector3, share: number): void {
    if (share <= 0) this.gun = null;
    if (this.gun !== gun) return;
    group.position.lerp(_at.addVectors(this.position, player), share);
    group.quaternion.slerp(this.quaternion, share);
  }
}
