import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { sharedAudioManager } from "../../Audio";
import { gameRandom } from "../../game-random";
import { useDevice } from "../../input/hands";
import { useLowGlass } from "../../phone/low-glass";
import { DRONE_PICTURE } from "../menu-pictures";
import { atRest, bringNext, DRONE_ROUND, type DroneSpot, pickWait, shoot, tellAverage } from "./drone-round";

const at = ({ x, y }: DroneSpot) => ({ left: `${x * 100}%`, top: `${y * 100}%` });

/**
 * A drone to shoot while one is in the menu: nothing moves or counts until the first click on it. Only for a mouse or
 * a finger, never in the way of Play, and not on the low window of a phone.
 */
export function ShootDrone() {
  const isLowGlass = useLowGlass();
  const byPad = useDevice() === "pad";
  const [round, setRound] = useState(() => atRest());
  const [hit, setHit] = useState<{ spot: DroneSpot; serial: number } | null>(null);
  const since = useRef<number | null>(null);
  const { phase, serial } = round;

  useEffect(() => {
    if (phase === "rest") return;
    if (phase === "wait") {
      const timer = window.setTimeout(() => setRound((now) => bringNext(now, gameRandom)), pickWait(gameRandom));
      return () => window.clearTimeout(timer);
    }
    // Counted from the frame that shows it.
    since.current = null;
    const frame = requestAnimationFrame((now) => {
      since.current = now;
    });
    const timer = window.setTimeout(() => setRound((now) => atRest(now.times, now.serial + 1)), DRONE_ROUND.staysUp);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [phase, serial]);

  if (isLowGlass || byPad) return null;
  const onShot = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    sharedAudioManager.playUiPress();
    setHit({ spot: round.spot, serial });
    setRound(shoot({ ...round, up: since.current }, event.timeStamp));
  };
  const words = tellAverage(round);
  return (
    <div className="gt-drone-field" aria-hidden="true">
      {hit ? <img key={`hit${hit.serial}`} className="gt-drone-hit" src={DRONE_PICTURE} alt="" draggable={false} style={at(hit.spot)} /> : null}
      {phase === "wait" ? null : (
        <button
          key={serial}
          type="button"
          tabIndex={-1}
          data-needs-mouse=""
          data-own-sound=""
          className={`gt-drone${phase === "rest" ? " is-resting" : ""}`}
          style={at(round.spot)}
          onPointerDown={onShot}
        >
          <img src={DRONE_PICTURE} alt="" draggable={false} />
        </button>
      )}
      <p className={words ? "is-told" : undefined}>{words ?? "Shoot it"}</p>
    </div>
  );
}
