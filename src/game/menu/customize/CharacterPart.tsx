import { type CSSProperties, useCallback, useEffect, useMemo, useState } from "react";
import { CHARACTER_REGISTRY } from "../../characters";
import { useLowGlass } from "../../phone/low-glass";
import { isPhone } from "../../phone/phone-profile";
import { getOutfit, getSuitColors, getSuitPattern, OUTFITS, SUIT_COLORS, SUIT_PATTERNS, type SuitChoice, type SuitColors } from "../../suits/catalog";
import { getHairColor, getHairStyle, HAIR_COLORS, HAIR_STYLES, type HairColor, type HairId } from "../../suits/hair-catalog";
import { getLoadoutFinish, type WeaponLoadout } from "../../weapons/catalog";
import { getMeleeLook } from "../../weapons/melee-looks";
import { getLoadoutSight } from "../../weapons/sight-choice";
import type { Inspector } from "../inspector/inspector";
import { InspectorStage } from "../inspector/InspectorStage";
import { followShown, type StageStatus } from "../inspector/stage-status";
import { getFirstStatus, useInspector } from "../inspector/use-inspector";
import { ChoiceRow, ListRow, SentenceBar, Tile } from "../kit/Pieces";
import { getSheetStyle } from "../suit-pictures";
import { describeBodyLook, describeBodyWear, getHairCover, isPlain, nameHat, nameOutfit, noteOutfit } from "./describe";
import type { BodyWear, Wear } from "./looking-at";
import { CustomizeLayout, Group, StageName, Try } from "./Parts";
import { getRoomHere, NARROW_GLASS } from "./stage-room";
import { useLookingAtBody } from "./use-looking-at";

const BODIES = CHARACTER_REGISTRY.map(({ id, displayName }) => ({ id, name: displayName }));
const HAT = [{ id: "on", name: "On" }, { id: "off", name: "Off" }] as const;
const VIEWS = [{ id: "front", name: "Front" }, { id: "back", name: "Back" }, { id: "head", name: "Head" }] as const;
type Topic = "outfit" | "cloth" | "hair" | "hat";

/** He stands up into the row of the tabs, beside his name. */
const ROOM = { left: 1.6, right: 1.6, top: 0.6, bottom: 3.9 };
const LOW_ROOM = { left: 1, right: 1, top: 0.2, bottom: 3 };
const TINY_ROOM = { left: 13.9, right: 7, top: 0, bottom: 0.1 };
/** Under the three parts, beside the buttons for front and back. */
const NARROW_ROOM = { left: 7.5, right: 3, top: 3, bottom: 0.1 };

const getColorStyle = ({ main, panel, accent }: SuitColors): CSSProperties => ({
  backgroundImage: `linear-gradient(115deg, ${main} 0 56%, ${accent} 56% 62%, ${panel} 62% 100%)`,
});
/** The sun makes hair look this much lighter on the head. */
const SUNLIT = 1.45;
const lift = (hex: string) =>
  `rgb(${[1, 3, 5].map((at) => Math.min(255, Math.round(parseInt(hex.slice(at, at + 2), 16) * SUNLIT))).join()})`;
/** Tips and roots. A soft gradient or a filter would hold up the page for 60 ms at its first drawing; flat fields do not. */
const getTipsAndRoots = ({ root, main }: HairColor): CSSProperties => ({
  backgroundImage: `linear-gradient(115deg, ${lift(main)} 0 72%, ${lift(root)} 72% 100%)`,
});

type SheetKind = "outfit" | "cloth" | "hair" | "hatOn" | "hatOff";
/** A sheet of small pictures and the body on it. */
type Sheet = { characterId: string; url: string };

/** His body and everything on it: one of the four things is changed at a time, and the colors stand beside it. */
export function CharacterPart({ characterId, suit, hairOf, loadout, onWear }: {
  characterId: string;
  suit: SuitChoice;
  /** The hair a body brings as long as he has picked none. */
  hairOf: (characterId: string) => HairId | null;
  loadout: WeaponLoadout;
  onWear: (wear: Wear) => void;
}) {
  const inspector = useInspector();
  const isLowGlass = useLowGlass();
  const [status, setStatus] = useState<StageStatus>(getFirstStatus);
  const [picks, setPicks] = useState(0);
  const [topic, setTopic] = useState<Topic>("outfit");
  const [view, setView] = useState<string | null>("front");
  /** Who stands in the picture, and in which 3D view. */
  const [standing, setStanding] = useState<{ inspector: Inspector; characterId: string } | null>(null);
  const [sheets, setSheets] = useState<Partial<Record<SheetKind, Sheet>>>({});
  const { worn, shown, isLooking, lookAt, equip } = useLookingAtBody(characterId, suit, hairOf, onWear);

  const plain = isPlain(shown.outfit);
  const hatName = nameHat(shown.outfit);
  const onHair = topic === "hair";
  const body = shown.characterId;
  const { outfit, pattern, color, hat, hair, hairColor } = shown;
  const clothes = useMemo<SuitChoice>(
    () => ({ outfit, pattern, color, hat, hair, hairColor }),
    [outfit, pattern, color, hat, hair, hairColor],
  );
  /** While he looks at hair, a hat is off for as long. */
  const seen = useMemo(() => onHair && clothes.hat ? { ...clothes, hat: false } : clothes, [clothes, onHair]);

  useEffect(() => {
    if (!inspector) return;
    const { primary } = loadout;
    // On a phone his clothes need the memory of a gun.
    const melee = getMeleeLook(loadout.melee)?.id ?? null;
    const held = isPhone
      ? melee ?? "guard"
      : { id: primary, finish: getLoadoutFinish(loadout, primary), sight: getLoadoutSight(loadout, primary) };
    return followShown(inspector.showBody({ characterId: body, suit: seen }, held, { melee }), (next) => {
      setStatus(next);
      if (next === "shown") setStanding({ inspector, characterId: body });
    });
  }, [inspector, body, seen, loadout, picks]);

  useEffect(() => {
    if (!inspector || !onHair) return;
    inspector.view.glance("head");
    return () => inspector.view.glanceBack();
  }, [inspector, onHair]);

  const draws = inspector && standing?.inspector === inspector && standing.characterId === body;
  useEffect(() => {
    if (!draws) return;
    let over = false;
    const draw = async (kind: SheetKind) => {
      if (over) return;
      const dressed: SuitChoice = isPlain(clothes.outfit) ? { ...clothes, outfit: "fitted" } : clothes;
      const url = await {
        outfit: () => inspector.getOutfitCards({ characterId: body, suit: clothes }),
        hatOn: () => inspector.getOutfitCards({ characterId: body, suit: { ...clothes, hat: true } }),
        hatOff: () => inspector.getOutfitCards({ characterId: body, suit: { ...clothes, hat: false } }),
        cloth: () => inspector.getClothCards({ characterId: body, suit: dressed }),
        hair: () => inspector.getHairCards({ characterId: body, suit: clothes }),
      }[kind]();
      if (!over && url) setSheets((before) => ({ ...before, [kind]: { characterId: body, url } }));
    };
    void (async () => {
      // First what the page shows now.
      const first: SheetKind[] = topic === "hat" ? ["hatOn", "hatOff"] : [topic];
      for (const kind of first) await draw(kind);
      for (const kind of (["outfit", "hair", "cloth"] as const)) if (!first.includes(kind)) await draw(kind);
      // On a phone everything is unpacked only when he may tap it next: the other body after all pictures of this one.
      if (isPhone && !over) void inspector.prepare([], BODIES.filter(({ id }) => id !== body).map(({ id }) => ({ characterId: id, suit: clothes })));
    })();
    return () => {
      over = true;
    };
  }, [inspector, draws, body, clothes, topic, picks]);

  const pick = (change: Partial<BodyWear>) => {
    setPicks((count) => count + 1);
    lookAt(change);
  };
  const pickOutfit = ({ id }: { id: SuitChoice["outfit"] }) => pick({
    outfit: id,
    // What does not show on it is not changed with it either.
    ...(isPlain(id) ? { pattern: worn.pattern, color: worn.color } : {}),
    ...(nameHat(id) ? {} : { hat: worn.hat }),
  });
  /** The button goes with the topic, so the focus goes to the row. */
  const showOutfits = () => {
    setTopic("outfit");
    document.querySelector<HTMLElement>('.gt-cz-list [data-option="outfit"]')?.focus();
  };
  const onView = useCallback((next: string | null) => setView(next), []);

  /** The last pictures stay until new ones are drawn, unless they show the other body. */
  const getPicture = (kind: SheetKind, options: readonly { id: string }[], id: string) => {
    const sheet = sheets[kind];
    return sheet?.characterId === body ? <i className={`is-${kind}`} style={getSheetStyle(sheet.url, options, id)} /> : null;
  };
  const wornHat = nameHat(worn.outfit);
  const topics: { id: Topic; name: string; note: string }[] = [
    { id: "outfit", name: "Outfit", note: nameOutfit(worn.outfit) },
    { id: "cloth", name: "Cloth", note: isPlain(worn.outfit) ? "Not on the T-shirt" : getSuitPattern(worn.pattern).name },
    { id: "hair", name: "Hair", note: getHairStyle(worn.hair).name },
    { id: "hat", name: wornHat ?? "Hat", note: wornHat === null ? "None" : worn.hat ? "On" : "Off" },
  ];

  const cover = getHairCover(shown);
  const { line, lineBare } = getOutfit(shown.outfit);
  const text = onHair
    ? {
      name: getHairStyle(shown.hair).name,
      look: shown.hair === "none" ? undefined : getHairColor(shown.hairColor).name,
      line: cover ? `Shown without the ${cover}, which hides most of it.` : null,
    }
    : {
      name: nameOutfit(shown.outfit),
      look: plain ? undefined : `${getSuitColors(shown.color).name}, ${getSuitPattern(shown.pattern).name.toLowerCase()}`,
      line: topic === "cloth" && !plain ? getSuitPattern(shown.pattern).description : shown.hat ? line : lineBare ?? line,
    };

  const bareWords = topic === "cloth" && plain
    ? "The T-shirt has one cloth and one color."
    : topic === "hat" && hatName === null ? "This outfit has no hat." : null;

  return (
    <CustomizeLayout
      kind={`character is-${topic}`}
      list={
        <>
          <Group name="Body" className="gt-rows" options={BODIES} current={body} onPick={({ id }) => pick({ characterId: id })}>
            {({ id, name }, rest) => <ListRow key={id} name={name} worn={worn.characterId === id} {...rest} />}
          </Group>
          <Group name="What to change" className="gt-rows" options={topics} current={topic} onPick={({ id }) => setTopic(id)}>
            {({ id, name, note }, rest) => <ListRow key={id} name={name} note={note} {...rest} />}
          </Group>
        </>
      }
      stage={
        <InspectorStage
          inspector={inspector}
          status={inspector === null ? "missing" : status}
          label="Your character in 3D"
          front="front"
          getRoom={() => getRoomHere(isLowGlass, ROOM, window.innerWidth > NARROW_GLASS ? LOW_ROOM : NARROW_ROOM, TINY_ROOM)}
          onView={onView}
          fallback={<p>{status === "late" ? "Loading" : inspector ? "The model did not load. Pick the body again to retry." : null}</p>}
          tries={VIEWS.map(({ id, name }) => (
            <Try key={id} on={view === id} onClick={() => inspector?.view.look(id)}>{name}</Try>
          ))}
        >
          <StageName name={text.name} look={text.look}>{text.line ? <p>{text.line}</p> : null}</StageName>
        </InspectorStage>
      }
      tiles={bareWords !== null
        ? (
          <p className="gt-cz-none">
            {bareWords} Pick another outfit first.
            <Try onClick={showOutfits}>Show the outfits</Try>
          </p>
        )
        : topic === "outfit"
        ? (
          <Group name="Outfit" label={false} className="gt-cards" options={OUTFITS} current={shown.outfit} onPick={pickOutfit}>
            {({ id }, rest) => (
              <Tile key={id} name={nameOutfit(id)} note={noteOutfit(id)} worn={worn.outfit === id} picture={getPicture("outfit", OUTFITS, id)} {...rest} />
            )}
          </Group>
        )
        : topic === "cloth"
        ? (
          <Group name="Cloth" label={false} className="gt-cards" options={SUIT_PATTERNS} current={shown.pattern} onPick={({ id }) => pick({ pattern: id })}>
            {({ id, name }, rest) => (
              <Tile key={id} name={name} worn={!isPlain(worn.outfit) && worn.pattern === id} picture={getPicture("cloth", SUIT_PATTERNS, id)} {...rest} />
            )}
          </Group>
        )
        : topic === "hair"
        ? (
          <Group name="Hair" label={false} className="gt-cards" options={HAIR_STYLES} current={shown.hair} onPick={({ id }) => pick({ hair: id })}>
            {({ id, name }, rest) => <Tile key={id} name={name} worn={worn.hair === id} picture={getPicture("hair", HAIR_STYLES, id)} {...rest} />}
          </Group>
        )
        : (
          <Group name={hatName ?? "Hat"} label={false} className="gt-cards" options={HAT} current={shown.hat ? "on" : "off"} onPick={({ id }) => pick({ hat: id === "on" })}>
            {({ id, name }, rest) => (
              <Tile
                key={id}
                name={`${hatName} ${name}`}
                worn={wornHat !== null && worn.hat === (id === "on")}
                picture={getPicture(id === "on" ? "hatOn" : "hatOff", OUTFITS, shown.outfit)}
                {...rest}
              />
            )}
          </Group>
        )}
      side={onHair
        ? (
          <Group
            name={shown.hair === "none" ? "Hair color, not for a shaved head" : "Hair color"}
            className="gt-picks is-swatches"
            options={HAIR_COLORS}
            current={shown.hair === "none" ? null : shown.hairColor}
            onPick={({ id }) => pick({ hairColor: id })}
          >
            {(color, rest) => (
              <ChoiceRow key={color.id} name={color.name} before={<i style={getTipsAndRoots(color)} />} worn={worn.hair !== "none" && worn.hairColor === color.id} disabled={shown.hair === "none"} {...rest} />
            )}
          </Group>
        )
        : (
          <Group
            name={plain ? "Color, not for the T-shirt" : "Color"}
            className="gt-picks is-swatches"
            options={SUIT_COLORS}
            current={plain ? null : shown.color}
            onPick={({ id }) => pick({ color: id })}
          >
            {(color, rest) => (
              <ChoiceRow key={color.id} name={color.name} before={<i style={getColorStyle(color)} />} worn={!isPlain(worn.outfit) && worn.color === color.id} disabled={plain} {...rest} />
            )}
          </Group>
        )}
      foot={
        <SentenceBar on="You wear" worn={describeBodyWear(worn)} looking={isLooking ? describeBodyLook(worn, shown) : null} onEquip={equip} />
      }
    />
  );
}
