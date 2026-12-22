import * as THREE from "three";

/**
 * Crossfades between looping clips that never snap.
 *
 * three.js fades always run a clip in from 0 and out from 1, so a fade that is
 * interrupted (A to D, a tapped crouch, any start that passes walk on its way
 * to jog) jumps to a new pose in one frame. Here every fade starts from the
 * weights on screen: the new clip rises to 1 and all others fall to 0 over the
 * same time, so a layer's weights always sum to 1 (less would mix in the bind
 * pose).
 *
 * A clip that is still visible keeps its playback time when it becomes the
 * target again. Gait loops are locked to one stride phase, across layers too:
 * they start on the phase of the loops already playing and advance together,
 * so walk and jog do not drift apart while they blend.
 *
 * Each layer drives its own set of bones (legs, upper body). Call `update`
 * once before the mixer's own update.
 */
export type ClipFadeOptions = {
  /** Seconds. The first clip of a layer always starts at full weight. */
  fade: number;
  timeScale: number;
  /** Clip position (0-1) to jump to; for one-shots driven by a move's progress. */
  seek?: number | null;
};

type Voice = {
  action: THREE.AnimationAction;
  duration: number;
  gait: boolean;
  weight: number;
  /** Weight when the running fade began. */
  from: number;
};

type Layer = {
  voices: Voice[];
  current: Voice | null;
  elapsed: number;
  fade: number;
};

export class ClipCrossfade {
  private readonly layers: Layer[] = [];
  private readonly voices = new Map<THREE.AnimationAction, Voice>();
  private readonly isGait: (clipName: string) => boolean;

  constructor(layerCount: number, isGait: (clipName: string) => boolean) {
    this.isGait = isGait;
    for (let i = 0; i < layerCount; i += 1) {
      this.layers.push({ voices: [], current: null, elapsed: 0, fade: 0 });
    }
  }

  current(layerIndex: number): THREE.AnimationAction | null {
    return this.layers[layerIndex].current?.action ?? null;
  }

  /** Makes `action` the layer's clip. Safe to call every frame with the same action. */
  play(layerIndex: number, action: THREE.AnimationAction, options: ClipFadeOptions): void {
    const layer = this.layers[layerIndex];
    const voice = this.voiceFor(action);
    if (layer.current !== voice) {
      const visible = layer.voices.includes(voice);
      const oneShot = action.loop === THREE.LoopOnce;
      if (!visible) {
        const start = this.startTime(voice);
        action.reset();
        action.time = start;
        voice.weight = 0;
        layer.voices.push(voice);
        action.play();
      } else if (oneShot) {
        action.reset();
      }
      const first = layer.current === null;
      for (const other of layer.voices) other.from = first ? 0 : other.weight;
      layer.current = voice;
      layer.elapsed = 0;
      layer.fade = first ? 0 : Math.max(0, options.fade);
    }
    action.timeScale = options.timeScale;
    if (options.seek != null) action.time = voice.duration * options.seek;
  }

  /** Drops every clip of a layer at once; the next one starts at full weight. */
  clear(layerIndex: number): void {
    const layer = this.layers[layerIndex];
    for (const voice of layer.voices) {
      voice.weight = 0;
      voice.action.stop();
    }
    layer.voices.length = 0;
    layer.current = null;
  }

  update(delta: number): void {
    const stride = this.strideRate();
    for (const layer of this.layers) {
      layer.elapsed += delta;
      const t = layer.fade > 0 ? Math.min(1, layer.elapsed / layer.fade) : 1;
      let kept = 0;
      for (const voice of layer.voices) {
        voice.weight = voice.from + ((voice === layer.current ? 1 : 0) - voice.from) * t;
        voice.action.setEffectiveWeight(voice.weight);
        if (voice.gait && stride > 0) voice.action.timeScale = stride * voice.duration;
        if (voice !== layer.current && t >= 1) {
          // Off, but left in the mixer: removing it would reorder the blend.
          voice.action.enabled = false;
          continue;
        }
        layer.voices[kept] = voice;
        kept += 1;
      }
      layer.voices.length = kept;
    }
  }

  private voiceFor(action: THREE.AnimationAction): Voice {
    let voice = this.voices.get(action);
    if (!voice) {
      const clip = action.getClip();
      voice = {
        action,
        duration: clip.duration,
        gait: this.isGait(clip.name),
        weight: 0,
        from: 0,
      };
      this.voices.set(action, voice);
    }
    return voice;
  }

  /** Where a clip that is not on screen yet starts: in step with what is. */
  private startTime(voice: Voice): number {
    const name = voice.action.getClip().name;
    for (const layer of this.layers) {
      for (const other of layer.voices) {
        if (other === voice || !(other.duration > 0)) continue;
        // The same clip on the other layer, or any gait loop.
        if (other.action.getClip().name === name || (voice.gait && other.gait)) {
          return ((other.action.time / other.duration) % 1) * voice.duration;
        }
      }
    }
    return 0;
  }

  /** Strides per second of the gait that is wanted now (0: none, fading loops keep their rate). */
  private strideRate(): number {
    for (const layer of this.layers) {
      const voice = layer.current;
      if (voice?.gait && voice.duration > 0) return voice.action.timeScale / voice.duration;
    }
    return 0;
  }
}
