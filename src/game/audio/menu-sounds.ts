/** After the last menu sound its context may rest: it would cost a little for as long as he plays. */
const REST_AFTER_MS = 1500;

/**
 * The sounds of buttons, with an audio context of their own: they are heard
 * while the range and its sounds stand still.
 */
export class MenuSounds {
  private out: { context: AudioContext; master: GainNode; ui: GainNode } | null = null;
  private volumes = { master: 1, ui: 1 };
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly createContext: () => AudioContext | null) {}

  setVolumes(master: number, ui: number): void {
    this.volumes = { master, ui };
    if (!this.out) return;
    this.out.master.gain.value = master;
    this.out.ui.gain.value = ui;
  }

  play(buffer: AudioBuffer, level: number, rate: number): void {
    const out = this.out ??= this.create();
    if (!out) return;
    clearTimeout(this.timer);
    const { context, ui } = out;
    const start = () => {
      if (context.state !== 'running') return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = context.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(ui);
      source.start();
    };
    if (context.state === 'running') start();
    else void context.resume().then(start, () => undefined);
  }

  /** Play goes on: no more buttons for a while. */
  rest(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.out?.context.suspend().catch(() => undefined), REST_AFTER_MS);
  }

  dispose(): void {
    clearTimeout(this.timer);
    void this.out?.context.close();
    this.out = null;
  }

  private create() {
    const context = this.createContext();
    if (!context) return null;
    const master = context.createGain();
    const ui = context.createGain();
    ui.connect(master).connect(context.destination);
    master.gain.value = this.volumes.master;
    ui.gain.value = this.volumes.ui;
    return { context, master, ui };
  }
}
