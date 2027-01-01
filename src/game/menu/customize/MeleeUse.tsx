import type { ReactNode } from "react";
import { KeyPrint } from "../../hud/KeyPrint";
import { ActionPrint } from "../../hud/PadPrint";
import { useDevice } from "../../input/hands";
import { useFistButton } from "../../input/touch/use-fist-button";
import { useHasKeys } from "../../phone/has-keys";
import type { ControlBindings } from "../../types";
import type { MeleeLook } from "../../weapons/melee-looks";
import { SectionLabel } from "../kit/Pieces";

const Cap = ({ code, print }: { code: string; print?: string }) => <span className="gt-key"><KeyPrint code={code} print={print} /></span>;

/** How he uses it, with his own keys, the buttons of his controller, or in words for a finger. */
export function MeleeUse({ look, keys }: { look: MeleeLook | null; keys: ControlBindings }) {
  const device = useDevice();
  const hasFist = useFistButton();
  const byKeys = useHasKeys() && device !== "pad";
  const strikes = look ? "Slash, slash back, rip" : "Left, right, left";
  const hard = look ? "A big slash down: slow but hard" : "A heavy punch: slower, hits much harder";
  const flies = look ? "In the air: a flying slash. It hits harder" : "In the air: a flying punch. It hits harder";
  const looks = look ? "A long look. Again for tricks, fast to spin it" : "Box the air. Again and again: your rhythm";
  const rows: { id: string; caps: ReactNode; text: string }[] = [];
  if (byKeys) {
    if (keys.unarm) rows.push({ id: "unarm", caps: <Cap code={keys.unarm} />, text: look ? "Guns away, knife out" : "Guns away" });
    rows.push({
      id: "fire",
      caps: <><Cap code="" print="Left mouse" />{keys.melee ? <Cap code={keys.melee} /> : null}</>,
      text: strikes,
    });
    rows.push({ id: "aim", caps: <Cap code="" print="Right mouse" />, text: hard });
    if (keys.jump) rows.push({ id: "jump", caps: <Cap code={keys.jump} />, text: flies });
    if (keys.inspect) rows.push({ id: "inspect", caps: <Cap code={keys.inspect} />, text: looks });
  } else if (device === "pad") {
    rows.push(
      { id: "unarm", caps: <ActionPrint action="unarm">{null}</ActionPrint>, text: look ? "Hold: guns away, knife out" : "Hold: guns away" },
      {
        id: "fire",
        caps: <><ActionPrint action="fire">{null}</ActionPrint><ActionPrint action="melee">{null}</ActionPrint></>,
        text: strikes,
      },
      { id: "aim", caps: <ActionPrint action="aim">{null}</ActionPrint>, text: hard },
      { id: "jump", caps: <ActionPrint action="jump">{null}</ActionPrint>, text: flies },
      { id: "inspect", caps: <ActionPrint action="inspect">{null}</ActionPrint>, text: looks },
    );
  } else {
    rows.push(
      { id: "unarm", caps: null, text: "Tap the gun in your hand to put it away" },
      { id: "fire", caps: null, text: `Fire${hasFist ? ", or the fist button" : ""}: ${strikes.toLowerCase()}` },
      { id: "aim", caps: null, text: `Aim: ${hard.charAt(0).toLowerCase()}${hard.slice(1)}` },
      { id: "jump", caps: null, text: flies },
    );
  }
  // Beside a gun: what does it on the device he holds.
  let withGun: ReactNode = hasFist ? "the fist button" : null;
  if (byKeys) withGun = keys.melee ? <Cap code={keys.melee} /> : null;
  else if (device === "pad") withGun = <ActionPrint action="melee">{null}</ActionPrint>;
  return (
    <section className="gt-melee-use">
      <SectionLabel>How to use {look ? "it" : "them"}</SectionLabel>
      <ul>
        {rows.map(({ id, caps, text }) => (
          <li key={id}>
            {caps ? <span className="gt-melee-caps">{caps}</span> : null}
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p className="gt-soft">
        {withGun
          ? <>With a gun in your hand, {withGun} is a punch with your left{look ? ", and the knife stays away" : ""}.</>
          : look ? "It hits as hard as your fists. Its quick strikes are a little slower." : null}
      </p>
    </section>
  );
}
