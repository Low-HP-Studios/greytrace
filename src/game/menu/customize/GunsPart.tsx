import { useEffect, useState } from "react";
import { sharedAudioManager } from "../../Audio";
import { getSwatchBackground } from "../../hud/rack/gun-pictures";
import { RACK_BAYS } from "../../hud/rack/rack-places";
import { SightIcon } from "../../hud/rack/SightIcon";
import { useLowGlass } from "../../phone/low-glass";
import { isPhone } from "../../phone/phone-profile";
import { getTriedShots } from "../../audio/preview-sounds";
import { loadGun } from "../../scene/WeaponModels";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getGunLook, isCollection } from "../../weapons/collections";
import { type FinishId, getFinish } from "../../weapons/finishes/catalog";
import { getLoadoutSight, getSightChoices } from "../../weapons/sight-choice";
import { listGuns } from "../gun-list";
import { InspectorStage } from "../inspector/InspectorStage";
import { followShown, type StageStatus } from "../inspector/stage-status";
import { getFirstStatus, useInspector } from "../inspector/use-inspector";
import { ChoiceRow, ListRow, SentenceBar, Tile } from "../kit/Pieces";
import { StillGun } from "../StillGun";
import { describeFinish, describeGunLook, describeGunWear, describeKind, getPaints, getSkins, getStandardPaint, nameGun, nameSight } from "./describe";
import type { Wear } from "./looking-at";
import { CustomizeLayout, Group, StageName, Try } from "./Parts";
import { getRoomHere } from "./stage-room";
import { useLookingAtGun } from "./use-looking-at";

const BAYS = RACK_BAYS.map((bay) => ({ id: bay.id, name: bay.id === "primary" ? "Main guns" : "Sidearms", guns: listGuns(bay).map((id) => ({ id })) }));
const ALL_GUNS = BAYS.flatMap(({ guns }) => guns.map(({ id }) => id));

/** Free round the gun for its name and what one can try, rem. */
const ROOM = { left: 1.6, right: 1.6, top: 7.4, bottom: 3.6 };
/** On a phone the name stands beside the tabs. */
const LOW_ROOM = { left: 1, right: 1, top: 2.9, bottom: 2.9 };
const TINY_ROOM = { left: 13.9, right: 4.6, top: 0.2, bottom: 2.9 };
/** The tile of the standard shape; a finish has no such name. */
const STANDARD = "standard";

/** How every gun looks: its skin, its paint and its sight. Which guns he carries is picked in play, with the rack. */
export function GunsPart({ gun, onGunChange, loadout, onWear }: {
  /** The one that is shown. */
  gun: WeaponId;
  onGunChange: (gun: WeaponId) => void;
  loadout: WeaponLoadout;
  onWear: (wear: Wear) => void;
}) {
  const inspector = useInspector();
  const isLowGlass = useLowGlass();
  const [status, setStatus] = useState<StageStatus>(getFirstStatus);
  /** Counts the picks: a file that was missing is asked for again. */
  const [picks, setPicks] = useState(0);
  const { worn, shown, look, isLooking, lookAt, equip } = useLookingAtGun(gun, loadout, onWear);
  /** The paint he saw last on this gun, for the tile of the standard shape while a skin is on. */
  const [lastPaint, setLastPaint] = useState<{ gun: WeaponId; finish: FinishId } | null>(null);
  const { finish, sight } = shown;
  const paint = getStandardPaint(finish, lastPaint?.gun === gun ? lastPaint.finish : undefined, worn.finish);
  const skin = getGunLook(gun, finish);
  const name = nameGun(gun);

  useEffect(() => {
    if (!inspector) return;
    return followShown(inspector.showGun({ id: gun, finish, sight }), setStatus);
  }, [inspector, gun, finish, sight, picks]);

  // On a phone one gun at a time is unpacked: next the one he sees in its skins, and those beside it in the list.
  useEffect(() => {
    if (!isPhone || !inspector || status !== "shown") return;
    const at = ALL_GUNS.indexOf(gun);
    const wears = (id: WeaponId, itsFinish = getLoadoutFinish(loadout, id)) => ({ id, finish: itsFinish, sight: getLoadoutSight(loadout, id) });
    void inspector.prepare([
      ...getSkins(gun).map((entry) => wears(gun, entry.id)),
      ...[ALL_GUNS[at + 1], ALL_GUNS[at - 1]].filter(Boolean).map((id) => wears(id)),
    ]);
  }, [inspector, gun, loadout, status, finish, sight]);

  const pick = (change: Parameters<typeof lookAt>[0]) => {
    setPicks((count) => count + 1);
    if (!isCollection(finish)) setLastPaint({ gun, finish });
    lookAt(change);
  };
  const skins = [{ id: STANDARD }, ...getSkins(gun)];
  const sights = getSightChoices(gun).map((id) => ({ id }));
  const shoot = () => {
    const { shots, apartMs } = getTriedShots(gun);
    sharedAudioManager.previews.shoot(gun, skin?.sounds ?? null, () => inspector?.shootGun(gun, shots, apartMs));
  };

  return (
    <CustomizeLayout
      kind="guns"
      list={BAYS.map((bay) => (
        <Group
          key={bay.id}
          name={bay.name}
          className="gt-rows"
          options={bay.guns}
          current={gun}
          onPick={({ id }) => {
            setPicks((count) => count + 1);
            onGunChange(id);
          }}
        >
          {({ id }, rest) => {
            const its = getLoadoutFinish(loadout, id);
            return (
              <ListRow
                key={id}
                name={nameGun(id)}
                note={getFinish(its).name}
                lit={isCollection(its)}
                picture={<StillGun id={id} finish={its} sight={getLoadoutSight(loadout, id)} className="gt-still" />}
                // As in the gun rack: on a phone it loads from the touch on.
                onPointerDown={isPhone ? () => void loadGun(id, its) : undefined}
                {...rest}
              />
            );
          }}
        </Group>
      ))}
      stage={
        <InspectorStage
          inspector={inspector}
          status={inspector === null ? "missing" : status}
          label={`${name} in 3D`}
          front="right"
          getRoom={() => getRoomHere(isLowGlass, ROOM, LOW_ROOM, TINY_ROOM)}
          fallback={<StillGun id={gun} finish={finish} sight={sight} className={`gt-still is-large is-${getWeapon(gun).slot}`} />}
          tries={
            <>
              <Try first onClick={() => inspector?.workGun(gun)}>Inspect</Try>
              <Try sounds onClick={shoot}>Shoot</Try>
              <Try sounds onClick={() => sharedAudioManager.previews.hit("body", skin?.hitSound ?? null)}>Hit sound</Try>
              <Try sounds onClick={() => sharedAudioManager.previews.hit("head", skin?.hitSound ?? null)}>Headshot sound</Try>
            </>
          }
        >
          <StageName name={name} look={getFinish(finish).name} lit={skin !== null}>
            <p>{describeKind(gun)}</p>
            <p>{describeFinish(gun, finish)}</p>
          </StageName>
        </InspectorStage>
      }
      tiles={
        <Group
          name="Skins"
          label={false}
          className="gt-cards"
          options={skins}
          current={skin ? finish : STANDARD}
          onPick={({ id }) => pick({ finish: id === STANDARD ? paint : id as FinishId })}
        >
          {({ id }, rest) => {
            const isStandard = id === STANDARD;
            const its = isStandard ? paint : id as FinishId;
            return (
              <Tile
                key={id}
                name={isStandard ? "Standard" : getFinish(its).name}
                note={isStandard ? `${getFinish(its).name} paint` : "Own shape and sounds"}
                collection={!isStandard}
                worn={worn.finish === its}
                picture={<StillGun id={gun} finish={its} sight={sight} className="gt-still" />}
                onPointerDown={isPhone ? () => void loadGun(gun, its) : undefined}
                {...rest}
              />
            );
          }}
        </Group>
      }
      side={
        <>
          {sights.length > 0
            ? (
              <Group name="Sight" className="gt-picks" options={sights} current={sight} onPick={({ id }) => pick({ sight: id })}>
                {({ id }, rest) => <ChoiceRow key={id} name={nameSight(id)} before={<SightIcon sight={id} />} worn={worn.sight === id} {...rest} />}
              </Group>
            )
            : null}
          <Group
            name="Paint, for the standard shape"
            className="gt-picks is-swatches"
            options={getPaints(gun)}
            current={skin ? null : finish}
            onPick={({ id }) => pick({ finish: id })}
          >
            {({ id, name: itsName }, rest) =>
              <ChoiceRow key={id} name={itsName} before={<i style={getSwatchBackground(gun, id)} />} worn={worn.finish === id} {...rest} />}
          </Group>
        </>
      }
      foot={
        <SentenceBar
          on={`On your ${name}`}
          // Beside what he looks at a phone has one line for it, and the sight has its tick.
          worn={isLowGlass && isLooking ? getFinish(worn.finish).name : describeGunWear(gun, worn)}
          looking={isLooking ? describeGunLook(look) : null}
          onEquip={equip}
        />
      }
    />
  );
}
