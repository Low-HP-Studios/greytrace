import { useCallback, useEffect, useState } from "react";
import { loadGlbAsset } from "../../AssetLoader";
import { sharedAudioManager } from "../../Audio";
import { useLowGlass } from "../../phone/low-glass";
import { isPhone } from "../../phone/phone-profile";
import type { SuitChoice } from "../../suits/catalog";
import type { ControlBindings } from "../../types";
import type { WeaponLoadout } from "../../weapons/catalog";
import { getMeleeLook, type MeleeLook } from "../../weapons/melee-looks";
import { InspectorStage } from "../inspector/InspectorStage";
import { followShown, type StageStatus } from "../inspector/stage-status";
import { getFirstStatus, useInspector } from "../inspector/use-inspector";
import { SectionLabel, SentenceBar, Tile } from "../kit/Pieces";
import { describeMelee, FISTS, FISTS_PICTURE, getMeleeFacts, MELEE_CHOICES } from "../melee-choice";
import type { Wear } from "./looking-at";
import { MeleeUse } from "./MeleeUse";
import { CustomizeLayout, Group, StageName, Try } from "./Parts";
import { getRoomHere } from "./stage-room";
import { useLookingAtHands } from "./use-looking-at";

const ROOM = { left: 1.6, right: 1.6, top: 7.2, bottom: 3.6 };
const LOW_ROOM = { left: 1, right: 1, top: 2.9, bottom: 2.9 };
const TINY_ROOM = { left: 13.9, right: 6, top: 0.2, bottom: 2.9 };

const StillMelee = ({ look, className }: { look: MeleeLook | null; className: string }) => (
  <img className={`${className}${look ? "" : " is-fists"}`} src={look?.picture ?? FISTS_PICTURE} alt="" draggable={false} />
);

const loadAhead = (look: MeleeLook | null) => look && isPhone ? () => void loadGlbAsset(look.model) : undefined;

/** What he has in his hands without a gun: his fists, or a knife that hits as hard. */
export function KnifePart({ loadout, onWear, characterId, suit, keys }: {
  loadout: WeaponLoadout;
  onWear: (wear: Wear) => void;
  /** Whose hands they are. */
  characterId: string;
  suit: SuitChoice;
  keys: ControlBindings;
}) {
  const inspector = useInspector();
  const isLowGlass = useLowGlass();
  const { previews } = sharedAudioManager;
  const [status, setStatus] = useState<StageStatus>(getFirstStatus);
  const [picks, setPicks] = useState(0);
  const { worn, shown, isLooking, lookAt, equip } = useLookingAtHands(loadout, onWear);
  const knife = getMeleeLook(shown.melee);
  const wornKnife = getMeleeLook(worn.melee);
  /** The knife is in his hand for a trick; when he has stopped it lies there again. */
  const [inHand, setInHand] = useState(false);

  const doTrick = useCallback(() => {
    inspector?.play(() => setInHand(false), (cue) => previews.handle(cue));
  }, [inspector, previews]);

  useEffect(() => {
    if (!inspector) return;
    const body = { characterId, suit };
    if (!knife) return followShown(inspector.showBody(body, "fists"), setStatus);
    if (!inHand) return followShown(inspector.showKnife(knife.id), setStatus);
    return followShown(inspector.showBody(body, knife.id, { near: true, melee: knife.id }), (next) => {
      setStatus(next);
      if (next === "shown") doTrick();
    });
  }, [inspector, knife, inHand, characterId, suit, picks, doTrick]);

  const text = describeMelee(knife);
  const pick = (melee: string) => {
    setPicks((count) => count + 1);
    setInHand(false);
    lookAt({ melee });
  };

  return (
    <CustomizeLayout
      kind={inHand ? "knife is-in-hand" : "knife"}
      list={<MeleeUse look={knife} keys={keys} />}
      stage={
        <InspectorStage
          inspector={inspector}
          status={inspector === null ? "missing" : status}
          label={`${text.name} in 3D`}
          front={knife && !inHand ? "right" : "front"}
          getRoom={() => getRoomHere(isLowGlass, ROOM, LOW_ROOM, TINY_ROOM)}
          fallback={<StillMelee look={knife} className="gt-still-melee" />}
          tries={knife
            ? (
              <>
                <Try
                  first
                  onClick={() => {
                    if (!inHand) return inspector?.workKnife(knife.id);
                    setInHand(false);
                  }}
                >
                  Inspect
                </Try>
                <Try
                  sounds
                  onClick={() => {
                    previews.readyKnife(knife.id);
                    if (inHand) doTrick();
                    else setInHand(true);
                  }}
                >
                  {inHand ? "Next trick" : "Trick"}
                </Try>
                <Try sounds onClick={() => previews.blade(knife.id, "strike")}>Strike</Try>
                <Try sounds onClick={() => previews.blade(knife.id, "hit")}>Hit sound</Try>
              </>
            )
            : (
              <>
                <Try first onClick={() => inspector?.play()}>Box the air</Try>
                <Try sounds onClick={() => previews.fist("light")}>Hit sound</Try>
                <Try sounds onClick={() => previews.fist("heavy")}>Heavy hit sound</Try>
              </>
            )}
        >
          <StageName name={text.name} look={text.kind} lit={knife !== null}>
            <p>{text.line}</p>
          </StageName>
        </InspectorStage>
      }
      tiles={
        <Group name="Fists or a knife" label={false} className="gt-cards" options={MELEE_CHOICES} current={shown.melee} onPick={({ id }) => pick(id)}>
          {({ id, name }, rest) => {
            const look = getMeleeLook(id);
            return (
              <Tile
                key={id}
                name={name}
                note={look ? "The knife of Strake" : "No knife"}
                collection={look !== null}
                worn={worn.melee === id}
                picture={<StillMelee look={look} className="gt-melee-picture" />}
                onPointerDown={loadAhead(look)}
                {...rest}
              />
            );
          }}
        </Group>
      }
      side={
        <>
          <SectionLabel>Damage</SectionLabel>
          <dl className="gt-facts">
            {getMeleeFacts().map(({ name, value }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <p className="gt-soft">Fists and knives hit equally hard.</p>
        </>
      }
      foot={
        <SentenceBar
          on="In your empty hands"
          worn={wornKnife?.name ?? FISTS.name}
          looking={isLooking ? text.name : null}
          onEquip={equip}
        />
      }
    />
  );
}
