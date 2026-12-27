import { useState } from "react";

/** On a phone that cannot play by touch yet (play-closed.ts): what stands there instead of Play and Start. */
export function ClosedPlay() {
  const [answer, setAnswer] = useState("Copy link");
  const address = `${window.location.origin}/`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      setAnswer("Copied");
    } catch {
      // Not allowed: then he can read it.
      setAnswer(address.replace(/^https?:\/\/|\/$/g, ""));
    }
  };
  return (
    <div className="gt-closed">
      <p className="gt-closed-line">Greytrace needs a mouse and keyboard for now</p>
      <p>Open it on a computer. Or connect a controller and press a button.</p>
      <button type="button" className="gt-btn" onClick={() => void copy()}>{answer}</button>
    </div>
  );
}
