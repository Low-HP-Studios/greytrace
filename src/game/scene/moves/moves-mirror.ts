import * as THREE from "three";
import { compileAhead } from "../runtime/compile-ahead";
import type { MovesState } from "./moves-shader";

/**
 * The real picture in the water: the map once more from under it, drawn small just before the water
 * is. It is the same mesh in a scene of its own, so this costs one draw call and no light, no shadow
 * and no walk through the whole scene. Characters are not in it; the water draws the player himself.
 */

/** How large it is, as a share of the picture's width and height. The swell hides the rest. */
export const MIRROR_SHARE = { high: 0.5, medium: 0.35 } as const;

const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
const _size = new THREE.Vector2();
const _at = new THREE.Vector3();
const _look = new THREE.Vector3();
const _plane = new THREE.Plane();
const _clip = new THREE.Vector4();
const _q = new THREE.Vector4();

export class MovesMirror {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly target = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, depthBuffer: true });

  constructor(
    private readonly state: MovesState,
    geometry: THREE.BufferGeometry,
    private readonly material: THREE.ShaderMaterial,
    private readonly waterY: number,
    private readonly share: number,
  ) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    this.scene.matrixWorldAutoUpdate = false;
    this.camera.matrixAutoUpdate = false;
  }

  /** Builds its shader and sends the mesh to the graphics card, unseen. */
  async prepare(gl: THREE.WebGLRenderer, stopped: () => boolean): Promise<void> {
    const before = gl.getRenderTarget();
    gl.setRenderTarget(this.target);
    // It reads where it is drawn to before it returns.
    const built = compileAhead(gl, this.scene, this.camera);
    gl.setRenderTarget(before);
    await built;
    if (stopped()) return;
    this.render(gl);
  }

  /** What `camera` sees in the water. Call it right before the water is drawn. */
  draw(gl: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera): void {
    const above = _at.setFromMatrixPosition(camera.matrixWorld).y - this.waterY;
    if (above <= 0.01) return;
    gl.getDrawingBufferSize(_size);
    const width = Math.max(2, Math.round(_size.x * this.share));
    const height = Math.max(2, Math.round(_size.y * this.share));
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height);
    (this.material.uniforms.uPicture.value as THREE.Vector2).set(width, height);

    // The same view from as far under the water.
    const mirrored = this.camera;
    _look.set(0, 0, -1).transformDirection(camera.matrixWorld);
    mirrored.up.set(0, 1, 0).transformDirection(camera.matrixWorld);
    mirrored.up.y *= -1;
    mirrored.position.set(_at.x, this.waterY - above, _at.z);
    _look.y *= -1;
    // `lookAt` goes by the matrix, which still says where it was in the frame before.
    mirrored.updateMatrix();
    mirrored.matrixWorld.copy(mirrored.matrix);
    mirrored.lookAt(_look.add(mirrored.position));
    mirrored.updateMatrix();
    mirrored.matrixWorld.copy(mirrored.matrix);
    mirrored.matrixWorldInverse.copy(mirrored.matrixWorld).invert();
    mirrored.projectionMatrix.copy(camera.projectionMatrix);
    this.state.mirrorView.value.copy(bias).multiply(mirrored.projectionMatrix).multiply(mirrored.matrixWorldInverse);

    // Nothing under the water may stand in the way: its surface is the near plane (an oblique one).
    _plane.setComponents(0, 1, 0, -this.waterY).applyMatrix4(mirrored.matrixWorldInverse);
    const p = mirrored.projectionMatrix.elements;
    _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
    _q.set((Math.sign(_clip.x) + p[8]) / p[0], (Math.sign(_clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    _clip.multiplyScalar(2 / _clip.dot(_q));
    p[2] = _clip.x;
    p[6] = _clip.y;
    p[10] = _clip.z + 1;
    p[14] = _clip.w;
    mirrored.projectionMatrixInverse.copy(mirrored.projectionMatrix).invert();
    this.render(gl);
  }

  private render(gl: THREE.WebGLRenderer) {
    const before = gl.getRenderTarget();
    const { autoClear } = gl;
    gl.autoClear = true;
    gl.setRenderTarget(this.target);
    gl.render(this.scene, this.camera);
    gl.setRenderTarget(before);
    gl.autoClear = autoClear;
    this.state.mirror.value = this.target.texture;
    this.state.hasMirror.value = 1;
  }

  dispose() {
    this.state.hasMirror.value = 0;
    this.state.mirror.value = null;
    this.target.dispose();
    this.material.dispose();
  }
}
