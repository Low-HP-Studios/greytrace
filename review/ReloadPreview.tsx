import { useEffect, useRef, useState } from "react";

/**
 * "Reload" and "Dry fire" preview for the game's reload cue sets
 * (public/assets/audio/weapons/<gun>/reload.json -> reload/<family>/reload.json).
 * Plays the family's cues in order with plausible gaps, so the sets can be heard
 * without the game. Same 0.7 level as the review player's default.
 */

type Step = readonly [cue: string, atS: number];

const SEQUENCES: Record<string, readonly Step[]> = {
  rifle: [["magRelease", 0], ["magOut", 0.08], ["magPouch", 0.55], ["magIn", 1.05], ["magSlap", 1.55],
    ["chargingBack", 2.0], ["chargingForward", 2.45]],
  pistol: [["magRelease", 0], ["magOut", 0.06], ["magPouch", 0.45], ["magIn", 0.9], ["magSlap", 1.2],
    ["slideRelease", 1.55]],
  boltAction: [["boltUp", 0], ["boltBack", 0.25], ["magRelease", 0.7], ["magOut", 0.78], ["magPouch", 1.2],
    ["magIn", 1.7], ["boltForward", 2.3], ["boltDown", 2.65]],
  shotgun: [["magPouch", 0], ["shellInsert", 0.45], ["shellInsert", 0.95], ["shellInsert", 1.45],
    ["shellInsert", 1.95], ["pumpBack", 2.5], ["pumpForward", 2.75]],
  revolver: [["cylinderOpen", 0], ["shellsEject", 0.5], ["magPouch", 1.0], ["speedloaderIn", 1.5],
    ["cylinderClose", 2.1]],
  heavy: [["coverOpen", 0], ["boxOut", 0.55], ["magPouch", 1.2], ["boxIn", 1.7], ["beltLay", 2.2],
    ["coverClose", 3.1], ["chargingBack", 3.6], ["chargingForward", 4.1]],
};

type LoadedReload = {
  family: string;
  rate: number;
  gain: number;
  cues: Map<string, { buffers: AudioBuffer[]; gain: number }>;
  dryFire: AudioBuffer | null;
};

const readJson = (url: string) =>
  fetch(url, { cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null) as Promise<Record<string, unknown> | null>;

const resolvePath = (base: string, file: string) => new URL(file, `http://local${base}`).pathname;

async function loadBuffer(context: AudioContext, url: string): Promise<AudioBuffer | null> {
  try {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) return null;
    return await context.decodeAudioData(await response.arrayBuffer());
  } catch {
    return null;
  }
}

async function loadReload(context: AudioContext, gunId: string): Promise<LoadedReload | null> {
  const gunDir = `/assets/audio/weapons/${gunId}/`;
  const gun = await readJson(`${gunDir}reload.json`);
  const family = typeof gun?.family === "string" ? gun.family : null;
  if (!gun || !family) return null;
  const familyDir = `/assets/audio/weapons/reload/${family}/`;
  const info = await readJson(`${familyDir}reload.json`);
  const rawCues = info?.cues && typeof info.cues === "object" ? (info.cues as Record<string, unknown>) : {};
  const cues = new Map<string, { buffers: AudioBuffer[]; gain: number }>();
  await Promise.all(Object.entries(rawCues).map(async ([cue, value]) => {
    const entry = value as { files?: unknown; gain?: unknown };
    const files = Array.isArray(entry.files) ? entry.files.filter((f): f is string => typeof f === "string") : [];
    const buffers = (await Promise.all(files.map((file) => loadBuffer(context, resolvePath(familyDir, file)))))
      .filter((buffer): buffer is AudioBuffer => buffer !== null);
    if (buffers.length > 0) cues.set(cue, { buffers, gain: typeof entry.gain === "number" ? entry.gain : 1 });
  }));
  const dryFire = typeof info?.dryfire === "string"
    ? await loadBuffer(context, resolvePath(familyDir, info.dryfire))
    : null;
  return {
    family,
    rate: typeof gun.rate === "number" ? gun.rate : 1,
    gain: typeof gun.gain === "number" ? gun.gain : 1,
    cues,
    dryFire,
  };
}

export function ReloadPreview({ gunId }: { gunId: string }) {
  const contextRef = useRef<AudioContext | null>(null);
  const [reload, setReload] = useState<LoadedReload | null | undefined>(undefined);

  useEffect(() => {
    contextRef.current ??= new AudioContext();
    let disposed = false;
    setReload(undefined);
    void loadReload(contextRef.current, gunId).then((loaded) => {
      if (!disposed) setReload(loaded);
    });
    return () => {
      disposed = true;
    };
  }, [gunId]);

  useEffect(() => () => {
    void contextRef.current?.close();
    contextRef.current = null;
  }, []);

  const play = (buffer: AudioBuffer, at: number, gain: number) => {
    const context = contextRef.current;
    if (!context || !reload) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = reload.rate * (1 + (Math.random() * 2 - 1) * 0.025);
    const level = context.createGain();
    level.gain.value = 0.7 * reload.gain * gain;
    source.connect(level).connect(context.destination);
    source.start(at);
  };

  const playSequence = async () => {
    const context = contextRef.current;
    if (!context || !reload) return;
    await context.resume();
    const start = context.currentTime + 0.05;
    const last = new Map<string, AudioBuffer>();
    for (const [cue, atS] of SEQUENCES[reload.family] ?? []) {
      const sounds = reload.cues.get(cue);
      if (!sounds) continue;
      const choices = sounds.buffers.filter((buffer) => buffer !== last.get(cue));
      const pick = (choices.length > 0 ? choices : sounds.buffers)[Math.floor(Math.random() * (choices.length || 1))];
      last.set(cue, pick);
      play(pick, start + atS, sounds.gain);
    }
  };

  const playDryFire = async () => {
    const context = contextRef.current;
    if (!context || !reload?.dryFire) return;
    await context.resume();
    play(reload.dryFire, context.currentTime, 1);
  };

  return (
    <div className="toolbar-group">
      <span className="toolbar-label">
        {reload ? `Reload cues (${reload.family})` : reload === null ? "No reload cues" : "Reload cues"}
      </span>
      <div className="toolbar-buttons">
        <button type="button" disabled={!reload} onClick={() => void playSequence()}>Reload</button>
        <button type="button" disabled={!reload?.dryFire} onClick={() => void playDryFire()}>Dry fire</button>
      </div>
    </div>
  );
}
