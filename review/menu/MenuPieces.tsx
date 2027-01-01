import { useState } from "react";
import { getSwatchBackground } from "../../src/game/hud/rack/gun-pictures";
import { SightIcon } from "../../src/game/hud/rack/SightIcon";
import { BigButton, PlainButton } from "../../src/game/menu/kit/Buttons";
import { Kinds } from "../../src/game/menu/kit/Kinds";
import { ChoiceRow, ListRow, PageHead, Panel, SectionLabel, SentenceBar, Tile } from "../../src/game/menu/kit/Pieces";
import { CUSTOMIZE_PARTS, type CustomizePart } from "../../src/game/menu/menu-tabs";
import { PointerRing } from "../../src/game/menu/pointer/PointerRing";
import { StillGun } from "../../src/game/menu/StillGun";
import { useLookingAtGun } from "../../src/game/menu/customize/use-looking-at";
import { getFinish } from "../../src/game/weapons/finishes/catalog";
import { SIGHT_NAMES } from "../../src/game/weapons/sight-choice";
import { DEFAULT_WEAPON_LOADOUT, getWeapon, type WeaponId } from "../../src/game/weapons/catalog";
import "../../src/game/menu/menu.css";
import "../../src/game/menu/hall.css";
import "../../src/game/menu/kit/kit.css";
import "./menu-pieces.css";

const GUNS: WeaponId[] = ["viper", "hush", "forge"];

/** Every piece of the menu on one page, joined the way Customize joins them: a click looks, Equip wears. Dev server only (/review/menu/). */
export function MenuPieces() {
  const [part, setPart] = useState<CustomizePart>("guns");
  const [gun, setGun] = useState<WeaponId>("forge");
  const [loadout, setLoadout] = useState(DEFAULT_WEAPON_LOADOUT);
  const { shown, worn, look, isLooking, lookAt, equip } = useLookingAtGun(gun, loadout, (wear) => setLoadout(wear.loadout ?? loadout));
  const name = getWeapon(gun).name;
  const words = [look.finish && getFinish(look.finish).name, look.sight && SIGHT_NAMES[look.sight].toLowerCase()].filter(Boolean);
  return (
    <div className="app-shell phase-menu">
      <div className="gt-menu gt-menu--customize">
        <div className="gt-hall is-customize"><i style={{ backgroundImage: 'url("/assets/menu/bench.webp")' }} /></div>
        <main className="gt-stage pieces">
          <PageHead title="Pieces">Every part of the menu, on the dev server only.</PageHead>
          <Kinds name="Customize" kinds={CUSTOMIZE_PARTS} current={part} onPick={setPart} controls="pieces" />
          <div className="pieces-columns" id="pieces">
            <div>
              <SectionLabel>List rows</SectionLabel>
              {GUNS.map((id) => (
                <ListRow
                  key={id}
                  name={getWeapon(id).name}
                  note={getFinish(loadout.finishes?.[id] ?? "factory").name}
                  lit={loadout.finishes?.[id] === "strake"}
                  picked={id === gun}
                  picture={<StillGun id={id} finish={loadout.finishes?.[id] ?? "factory"} sight="irons" className="pieces-gun" />}
                  onClick={() => setGun(id)}
                />
              ))}
              <ListRow name="Outfit" note="T-shirt" picked={false} />
            </div>
            <div>
              <SectionLabel>Buttons</SectionLabel>
              <BigButton size="go" label="Play" />
              <BigButton label="Equip" />
              <BigButton label="Start" disabled />
              <p className="pieces-row"><PlainButton>Inspect</PlainButton><PlainButton on>Front</PlainButton><PlainButton disabled>Shoot</PlainButton></p>
            </div>
            <div>
              <SectionLabel>Choice rows</SectionLabel>
              {(["irons", "dot"] as const).map((sight) => (
                <ChoiceRow key={sight} name={SIGHT_NAMES[sight]} before={<SightIcon sight={sight} />} worn={worn.sight === sight} picked={shown.sight === sight} onClick={() => lookAt({ sight })} />
              ))}
              {(["factory", "regatta"] as const).map((finish) => (
                <ChoiceRow key={finish} name={getFinish(finish).name} before={<i style={getSwatchBackground(gun, finish)} />} worn={worn.finish === finish} picked={shown.finish === finish} onClick={() => lookAt({ finish })} />
              ))}
            </div>
            <Panel title="A panel" line="What is only to be read."><p>It stands on the wall of the hall.</p></Panel>
          </div>
          <div className="pieces-tiles">
            {(["factory", "strake"] as const).map((finish) => (
              <Tile
                key={finish}
                name={finish === "factory" ? "Standard" : getFinish(finish).name}
                note={finish === "factory" ? "Factory paint" : "Own shape and sounds"}
                collection={finish === "strake"}
                worn={worn.finish === finish}
                picked={shown.finish === finish}
                picture={<StillGun id={gun} finish={finish} sight="irons" className="pieces-gun is-large" />}
                onClick={() => lookAt({ finish })}
              />
            ))}
          </div>
          <SentenceBar on={`On your ${name}`} worn={`${getFinish(worn.finish).name}, ${SIGHT_NAMES[worn.sight].toLowerCase()}`} looking={isLooking ? words.join(", ") : null} onEquip={equip} />
        </main>
      </div>
      <PointerRing active />
    </div>
  );
}
