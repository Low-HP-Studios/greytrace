import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { CHARACTER_REGISTRY } from "../characters";
import {
  getOutfit,
  getSuitColors,
  getSuitPattern,
  OUTFITS,
  SUIT_COLORS,
  SUIT_PATTERNS,
  type SuitChoice,
  type SuitColors,
} from "../suits/catalog";
import { useLowGlass } from "../phone/low-glass";
import { isPhone } from "../phone/phone-profile";
import { HAIR_STYLES } from "../suits/hair-catalog";
import { getLoadoutFinish, getWeapon, type WeaponLoadout } from "../weapons/catalog";
import { getMeleeLook } from "../weapons/melee-looks";
import { getLoadoutSight } from "../weapons/sight-choice";
import { Choices, Tiles } from "./Choices";
import { FISTS } from "./melee-choice";
import { HairRows } from "./HairRows";
import type { Inspector } from "./inspector/inspector";
import { InspectorStage } from "./inspector/InspectorStage";
import { followShown, type StageStatus } from "./inspector/stage-status";
import { getFirstStatus, useInspector } from "./inspector/use-inspector";
import { getSheetStyle } from "./suit-pictures";
import "./loadout-pages.css";

const BODIES = CHARACTER_REGISTRY.map(({ id, displayName }) => ({ id, name: displayName }));
const HAT = [{ id: "on", name: "On" }, { id: "off", name: "Off" }];
const VIEWS = [
  { id: "front", name: "Front" },
  { id: "back", name: "Back" },
  { id: "head", name: "Head" },
  { id: "hands", name: "Hands" },
];
/** Free above and below the body, rem. */
const ROOM = { top: 0.4, bottom: 4.1 };
/** Under the tabs of Customize on a phone narrower than this. */
const UNDER_TABS = 3.2;
const NARROW_WINDOW = 760;
/** Between the body and the columns beside it, pixels. */
const ROOM_SIDE = 24;

type InHand = "none" | "primary" | "sidearm";

/** What the page says about the clothes, without a hat that is off. */
function describe({ outfit, pattern, color, hat }: SuitChoice) {
  const { name, cardName, line, lineBare } = getOutfit(outfit);
  return {
    name: cardName ?? name,
    colors: outfit === "none" ? "No suit" : `${getSuitPattern(pattern).name}, ${getSuitColors(color).name}`,
    line: outfit === "fitted" ? getSuitPattern(pattern).description : hat ? line : lineBare ?? line,
  };
}

const getColorStyle = ({ main, panel, accent }: SuitColors): CSSProperties => ({
  backgroundImage: `linear-gradient(115deg, ${main} 0 56%, ${accent} 56% 62%, ${panel} 62% 100%)`,
});

/** A sheet of small pictures and the body on it. */
type Sheet = { characterId: string; url: string };

/** The player's body live in 3D, and everything it can wear. */
export function CharacterPage({ characterId, onCharacterPick, suit, onSuitPick, loadout }: {
  characterId: string;
  onCharacterPick: (characterId: string) => void;
  suit: SuitChoice;
  onSuitPick: (suit: SuitChoice) => void;
  loadout: WeaponLoadout;
}) {
  const page = useRef<HTMLDivElement>(null);
  const inspector = useInspector();
  const isLowGlass = useLowGlass();
  const [status, setStatus] = useState<StageStatus>(getFirstStatus);
  /** The clothes or hair the mouse is on. */
  const [look, setLook] = useState<SuitChoice | null>(null);
  /** For looking only: never saved, and play starts as ever. */
  const [inHand, setInHand] = useState<InHand>("none");
  /** Counts the picks: a file that was missing is asked for again. */
  const [picks, setPicks] = useState(0);
  /** Who stands in the picture, and in which 3D view. */
  const [standing, setStanding] = useState<{ inspector: Inspector; characterId: string } | null>(null);
  const [cards, setCards] = useState<Sheet | null>(null);
  const [cloths, setCloths] = useState<Sheet | null>(null);
  const [heads, setHeads] = useState<Sheet | null>(null);
  /** Hair is being chosen: the head comes near, and a hat is off for as long. */
  const [onHair, setOnHair] = useState(false);

  const picked = look ?? suit;
  const shown = useMemo(() => onHair && picked.hat ? { ...picked, hat: false } : picked, [picked, onHair]);
  // A cloth or a color alone says nothing: with the T-shirt on, picking one puts on the fitted suit.
  const undressed = suit.outfit === "none";
  const dressed: SuitChoice = undressed ? { ...suit, outfit: "fitted" } : suit;
  const worn = getOutfit(suit.outfit);
  const text = describe(picked);
  /** Without a gun he has what he chose on the Guns page: a knife, or his fists up as in play. */
  const melee = getMeleeLook(loadout.melee);

  useEffect(() => {
    if (!inspector) return;
    const id = inHand === "none" ? null : loadout[inHand];
    const thing = id === null ? melee?.id ?? "guard" : { id, finish: getLoadoutFinish(loadout, id), sight: getLoadoutSight(loadout, id) };
    return followShown(inspector.showBody({ characterId, suit: shown }, thing), (next) => {
      setStatus(next);
      if (next === "shown") setStanding({ inspector, characterId });
    });
  }, [inspector, characterId, shown, inHand, loadout, melee, picks]);

  useEffect(() => {
    if (!inspector || !onHair) return;
    inspector.view.glance("head");
    return () => inspector.view.glanceBack();
  }, [inspector, onHair]);

  const drawsCards = inspector && standing?.inspector === inspector && standing.characterId === characterId;
  useEffect(() => {
    if (!drawsCards) return;
    let over = false;
    const keep = (set: (sheet: Sheet) => void) => (url: string | null) => {
      if (!over && url) set({ characterId, url });
    };
    const drawn = [
      inspector.getOutfitCards({ characterId, suit }).then(keep(setCards)),
      inspector.getClothCards({ characterId, suit: suit.outfit === "none" ? { ...suit, outfit: "fitted" } : suit }).then(keep(setCloths)),
      inspector.getHairCards({ characterId, suit }).then(keep(setHeads)),
    ];
    // On a phone everything is unpacked only when he may tap it next: the other body after all pictures of this one.
    if (isPhone) {
      void Promise.all(drawn).then(() => {
        if (!over) void inspector.prepare([], BODIES.filter(({ id }) => id !== characterId).map(({ id }) => ({ characterId: id, suit })));
      });
    }
    return () => {
      over = true;
    };
  }, [inspector, drawsCards, characterId, suit, picks]);

  const pick = (next: SuitChoice) => {
    setLook(null);
    setPicks((count) => count + 1);
    onSuitPick(next);
  };
  /** The last pictures stay until new ones are drawn, unless they show the other body. */
  const getTileStyle = (sheet: Sheet | null, options: readonly { id: string }[], id: string) =>
    sheet?.characterId === characterId ? getSheetStyle(sheet.url, options, id) : undefined;
  const widthOf = (column: string) => page.current?.querySelector<HTMLElement>(column)?.offsetWidth ?? 0;
  const getRoom = () => {
    const room = { ...ROOM, left: widthOf(".gt-pages-left") + ROOM_SIDE, right: widthOf(".gt-pages-right") + ROOM_SIDE };
    if (!isLowGlass) return room;
    // There the tabs of Customize lie over the picture: he stands beside them, or under them where that is too narrow.
    const tabs = document.querySelector<HTMLElement>(".gt-kinds")?.offsetWidth ?? 0;
    return window.innerWidth > NARROW_WINDOW ? { ...room, left: room.left + tabs } : { ...room, top: UNDER_TABS };
  };
  const guns = [
    { id: "none", name: melee?.name ?? FISTS.name },
    { id: "primary", name: getWeapon(loadout.primary).name },
    { id: "sidearm", name: getWeapon(loadout.sidearm).name },
  ] satisfies { id: InHand; name: string }[];

  return (
    <div className="gt-pages is-character" ref={page}>
      <aside className="gt-pages-left" aria-label="Character">
        <header className="gt-inspect-head">
          <p>{text.colors}</p>
          <h1 key={picked.outfit} className="gt-display">{text.name}</h1>
          <p className="is-line">{text.line}</p>
        </header>
        <Choices
          name="Body"
          options={BODIES}
          current={characterId}
          onPick={({ id }) => {
            setPicks((count) => count + 1);
            onCharacterPick(id);
          }}
        />
        <HairRows
          suit={suit}
          hiddenBy={worn.files && suit.hat ? worn.hatName ?? "Hat" : null}
          getStyle={({ id }) => getTileStyle(heads, HAIR_STYLES, id)}
          onLook={setLook}
          onPick={(next) => {
            pick(next);
            inspector?.view.glance("head");
            inspector?.view.stay();
          }}
          onHair={setOnHair}
        />
        {worn.files
          ? (
            <Choices
              name={worn.hatName ?? "Hat"}
              options={HAT}
              current={suit.hat ? "on" : "off"}
              onPick={({ id }) => pick({ ...suit, hat: id === "on" })}
            />
          )
          : null}
        <Choices name="In hand" options={guns} current={inHand} onPick={({ id }) => setInHand(id)} />
      </aside>

      <InspectorStage
        inspector={inspector}
        status={inspector === null ? "missing" : status}
        label="Your character in 3D"
        views={VIEWS}
        getRoom={getRoom}
        fallback={<p>{status === "late" ? "Loading" : inspector ? "The model did not load. Pick the body again to retry." : null}</p>}
      />

      <aside className="gt-pages-right" aria-label="Clothes">
        <Tiles
          name="Outfit"
          kind="outfit"
          options={OUTFITS}
          current={suit.outfit}
          getStyle={({ id }) => getTileStyle(cards, OUTFITS, id)}
          onPick={({ id }) => pick({ ...suit, outfit: id })}
          onLook={(entry) => setLook(entry && { ...suit, outfit: entry.id })}
        />
        <Tiles
          name="Cloth"
          kind="cloth"
          options={SUIT_PATTERNS}
          current={suit.pattern}
          idle={undressed}
          getStyle={({ id }) => getTileStyle(cloths, SUIT_PATTERNS, id)}
          onPick={({ id }) => pick({ ...dressed, pattern: id })}
          onLook={(entry) => setLook(entry && { ...dressed, pattern: entry.id })}
        />
        <Tiles
          name="Color"
          kind="color"
          options={SUIT_COLORS}
          current={suit.color}
          idle={undressed}
          getStyle={getColorStyle}
          onPick={({ id }) => pick({ ...dressed, color: id })}
          onLook={(entry) => setLook(entry && { ...dressed, color: entry.id })}
        />
      </aside>
    </div>
  );
}
