import type { CSSProperties, ReactNode } from "react";
import { loadGlbAsset } from "../AssetLoader";
import { KeyPrint } from "../hud/KeyPrint";
import { ActionPrint } from "../hud/PadPrint";
import { useDevice } from "../input/hands";
import { useFistButton } from "../input/touch/use-fist-button";
import { useHasKeys } from "../phone/has-keys";
import { isPhone } from "../phone/phone-profile";
import type { ControlBindings } from "../types";
import { getMeleeLook, type MeleeLook } from "../weapons/melee-looks";
import { Tiles } from "./Choices";
import { FISTS, FISTS_PICTURE, MELEE_CHOICES } from "./melee-choice";

/**
 * Choosing what is in the player's hands without a gun (melee-choice.ts): a tile for each, and how he uses the one chosen.
 */

const getTileStyle = ({ id }: { id: string }): CSSProperties => {
  const look = getMeleeLook(id);
  return {
    backgroundImage: `url("${look?.picture ?? FISTS_PICTURE}")`,
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundSize: look ? "92% auto" : "cover",
  };
};

export function EmptyHandTiles({ current, onPick }: { current: MeleeLook | null; onPick: (id: string) => void }) {
  return (
    <div
      className="gt-empty-hand"
      // As with the guns: on a phone it is unpacked from the touch on.
      onPointerDown={isPhone
        ? ({ target }) => {
          const look = getMeleeLook((target as Element).closest<HTMLElement>("[data-option]")?.dataset.option);
          if (look) void loadGlbAsset(look.model);
        }
        : undefined}
    >
      <Tiles
        name="Empty hands"
        kind="melee"
        options={MELEE_CHOICES}
        current={current?.id ?? FISTS.id}
        // One knife shows its whole length; with more of them all stand in one row.
        isWide={({ id }) => id !== FISTS.id && MELEE_CHOICES.length < 3}
        getStyle={getTileStyle}
        onPick={({ id }) => onPick(id)}
      />
    </div>
  );
}

export const StillMelee = ({ look }: { look: MeleeLook | null }) => (
  <img className={`gt-still-melee${look ? "" : " is-fists"}`} src={look?.picture ?? FISTS_PICTURE} alt="" draggable={false} />
);

const Cap = ({ code, print }: { code: string; print?: string }) => <span className="gt-key"><KeyPrint code={code} print={print} /></span>;

/** How he uses it, with his own keys, the buttons of his controller, or in words for a finger. */
export function MeleeUse({ look, keys }: { look: MeleeLook | null; keys: ControlBindings }) {
  const device = useDevice();
  const hasFist = useFistButton();
  const byKeys = useHasKeys() && device !== "pad";
  const strikes = look ? "Slash, slash back, stab" : "Left, right, left";
  const hard = look ? "A heavy stab: slower, hits much harder" : "A heavy punch: slower, hits much harder";
  const flies = look ? "In the air: a flying stab. It hits harder" : "In the air: a flying punch. It hits harder";
  const looks = look?.carried === "reverse" ? "A trick. Keep pressing for more" : look ? "Look at it" : "Box the air. Again and again: your rhythm";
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
      <h2>How to use {look ? "it" : "them"}</h2>
      <ul>
        {rows.map(({ id, caps, text }) => (
          <li key={id}>
            {caps ? <span className="gt-melee-caps">{caps}</span> : null}
            <span>{text}</span>
          </li>
        ))}
      </ul>
      <p className="gt-pages-line">
        {withGun
          ? <>With a gun in your hand, {withGun} is a punch with your left{look ? ", and the knife stays away" : ""}.</>
          : look ? "The knife is only a look: your fists hit exactly the same." : null}
      </p>
    </section>
  );
}
