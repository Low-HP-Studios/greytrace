import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SaveForm } from "./SaveForm";
import { listSaves, type SavedFile } from "./saves";
import { countChanges, otherSlot, type SlotId, TODAY, type Tuner } from "./tuner-store";
import { useLoadoutHud } from "../hud/loadout-hud-store";
import { gunRequest } from "../gun-request";
import { getWeapon, WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { GunBar } from "./GunBar";
import { RecoilDrawing } from "./RecoilDrawing";
import { ValueRow } from "./ValueRow";
import type { TunedGroup } from "./values";

const SLOTS: readonly SlotId[] = ["A", "B"];

type TunerMenuProps = {
  tuner: Tuner;
  /** Closes the menu and takes the mouse back. */
  onPlay: () => void;
};

/** The menu beside the range. It stays mounted, so its folds and drafts outlive a round of play. */
export function TunerMenu({ tuner, onPlay }: TunerMenuProps) {
  const state = useSyncExternalStore(tuner.subscribe, tuner.get);
  const { open, active, slots, blind, undo } = state;
  const tabs = tuner.book.tabs.filter(({ idle }) => !idle);
  const slot = slots[active];
  const [tabId, setTabId] = useState(tabs[0].id);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set(tabs.map((tab) => tab.groups[0].id)));
  const [search, setSearch] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);
  const [saves, setSaves] = useState<readonly SavedFile[]>([]);
  const panelRef = useRef<HTMLElement | null>(null);
  // The tab is about the gun in the hands; a picked one counts until it is there.
  const carried = useLoadoutHud();
  const [picked, setPicked] = useState<WeaponId | null>(null);
  const gunId = picked ?? carried[carried.wanted ?? carried.lastGun].gun ?? WEAPON_IDS[0];

  const refreshSaves = () => listSaves().then(setSaves, () => setSaves([]));
  useEffect(() => {
    if (!open) return;
    setPicked(null);
    panelRef.current?.focus({ preventScroll: true });
    void refreshSaves();
  }, [open]);

  if (!open) return null;

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const filtering = words.length > 0 || changedOnly;
  // A change on an idle tab still counts in the slot, so it can be found and taken out.
  const shownTabs = changedOnly ? tuner.book.tabs : filtering ? tabs : tabs.filter(({ id }) => id === tabId);
  /** Other guns only show what is changed on them, or when the search names them. */
  const isAbout = ({ gun }: TunedGroup) => {
    if (gun === undefined || gun === gunId || changedOnly) return true;
    const gunName = getWeapon(gun).name.toLowerCase();
    return words.some((word) => word.length > 2 && gunName.startsWith(word));
  };
  // The guns share a few values: in a list of several guns each is there once, with this gun if it can be.
  const ofThisGun = new Set(tabs.flatMap((tab) => tab.groups).filter(({ gun }) => gun === gunId).flatMap(({ values }) => values).map(({ key }) => key));
  const seen = new Set<string>();
  const groups = shownTabs.flatMap((tab) => tab.groups).filter(isAbout).map((group) => ({
    group,
    values: group.values.filter((value) => {
      const gunName = group.gun ? getWeapon(group.gun).name : "";
      const text = `${gunName} ${group.name} ${value.name} ${value.hint}`.toLowerCase();
      const matches = value.shown?.() !== false && !seen.has(value.key) &&
        (group.gun === gunId || !ofThisGun.has(value.key)) &&
        (!changedOnly || value.key in slot.values) && words.every((word) => text.includes(word));
      if (matches) seen.add(value.key);
      return matches;
    }),
  })).filter(({ values }) => values.length > 0);
  const showsGun = !filtering && shownTabs.some((tab) => tab.groups.some(({ gun }) => gun === gunId));
  const presets = tabs.flatMap((tab) => tab.presets);

  const toggleGroup = (id: string) =>
    setOpenGroups((before) => {
      const next = new Set(before);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const load = (choice: string) => {
    if (choice === "today") tuner.load(TODAY, { changed: {} });
    const [kind, index] = choice.split(":");
    const preset = kind === "preset" ? presets[Number(index)] : undefined;
    const save = kind === "save" ? saves[Number(index)] : undefined;
    if (preset) tuner.put(preset.values, preset.name);
    if (save) tuner.load(save.name, save.numbers);
  };

  return (
    <>
      {/* A click on the range goes back to play, without a shot. */}
      <div className="gt-tune-range" onMouseDown={(event) => event.preventDefault()} onClick={onPlay} />
      <aside
        ref={panelRef}
        className="gt-tune"
        role="dialog"
        aria-label="Tuning"
        tabIndex={-1}
        // What is typed here must not reach the game's keys on the window.
        onKeyDown={(event) => event.stopPropagation()}
        onKeyUp={(event) => event.stopPropagation()}
      >
        <header className="gt-tune-head">
          <h2 className="gt-display">Tuning</h2>
          <button type="button" className="gt-tune-play" onClick={onPlay}>
            Play <kbd>~</kbd>
          </button>
        </header>

        {blind
          ? (
            <section className="gt-tune-blind">
              <h3>Blind test</h3>
              <p>You are on A or B. Play, press Tab to change over, and stop on the one that feels better.</p>
              <button type="button" className="gt-btn" onClick={tuner.endBlind}>Show me which one this is</button>
            </section>
          )
          : (
            <>
              <section className="gt-tune-compare" aria-label="Compare">
                <div className="gt-tune-slots">
                  {SLOTS.map((id) => (
                    <button
                      key={id}
                      type="button"
                      className={`gt-tune-slot${id === active ? " is-active" : ""}`}
                      aria-pressed={id === active}
                      onClick={() => tuner.use(id)}
                    >
                      <b>{id}</b>
                      <span>
                        <span className="gt-tune-slot-name">{slots[id].name}</span>
                        <small>{countChanges(slots[id]) === 0 ? "nothing changed" : `${countChanges(slots[id])} changed`}</small>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="gt-tune-hint">
                  You change and play {active}. In play, <kbd>Tab</kbd> swaps A and B.
                </p>
                <div className="gt-tune-line">
                  <button type="button" className="gt-tune-small" onClick={tuner.copyToOther}>
                    Copy {active} to {otherSlot(active)}
                  </button>
                  <button type="button" className="gt-tune-small" onClick={() => tuner.startBlind(Math.random())}>
                    Blind test
                  </button>
                  <button type="button" className="gt-tune-small" disabled={undo.length === 0} onClick={tuner.undo}>Undo</button>
                  <select
                    aria-label={`Load values into ${active}`}
                    value=""
                    onChange={(event) => load(event.currentTarget.value)}
                  >
                    <option value="" disabled>Load into {active}</option>
                    <option value="today">{TODAY}</option>
                    {tabs.filter((tab) => tab.presets.length > 0).map((tab) => (
                      <optgroup key={tab.id} label={tab.name}>
                        {tab.presets.map((preset) => (
                          <option key={preset.name} value={`preset:${presets.indexOf(preset)}`} title={preset.hint}>
                            {preset.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {saves.length > 0
                      ? (
                        <optgroup label="Saved">
                          {saves.map(({ name, note }, index) => (
                            <option key={name} value={`save:${index}`} title={note}>{name}</option>
                          ))}
                        </optgroup>
                      )
                      : null}
                  </select>
                </div>
              </section>

              <div className="gt-tune-line gt-tune-filter">
                <input
                  type="search"
                  placeholder="Search"
                  aria-label="Search the values"
                  value={search}
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    setSearch("");
                    panelRef.current?.focus({ preventScroll: true });
                  }}
                />
                <button
                  type="button"
                  className={`gt-tune-small${changedOnly ? " is-on" : ""}`}
                  aria-pressed={changedOnly}
                  onClick={() => setChangedOnly(!changedOnly)}
                >
                  Changed only
                </button>
                <button
                  type="button"
                  className="gt-tune-small"
                  disabled={countChanges(slot) === 0}
                  onClick={() => tuner.reset(Object.keys(slot.values))}
                >
                  Reset all
                </button>
              </div>

              <div className="gt-tune-tabs" role="tablist" aria-label="What to tune">
                {tabs.map(({ id, name }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={!filtering && id === tabId}
                    className={!filtering && id === tabId ? "is-active" : ""}
                    onClick={() => {
                      setTabId(id);
                      setSearch("");
                      setChangedOnly(false);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>

              {showsGun
                ? (
                  <GunBar
                    tuner={tuner}
                    slot={slot}
                    gun={gunId}
                    onPick={(gun) => {
                      setPicked(gun);
                      gunRequest.take(gun);
                    }}
                  />
                )
                : null}

              <div className="gt-tune-list">
                {groups.length === 0
                  ? <p className="gt-tune-none">{changedOnly && !words.length ? `Nothing is changed in ${active}.` : "Nothing found."}</p>
                  : null}
                {groups.map(({ group, values }) => {
                  const { gun } = group;
                  const isOpen = filtering || openGroups.has(group.id);
                  const changedKeys = (filtering ? values : group.values).map(({ key }) => key).filter((key) => key in slot.values);
                  const name = filtering && gun ? `${getWeapon(gun).name}: ${group.name}` : group.name;
                  return (
                    <section key={`${gun ?? ""}.${group.id}`} className="gt-tune-group">
                      <div className="gt-tune-group-head">
                        <button type="button" aria-expanded={isOpen} disabled={filtering} onClick={() => toggleGroup(group.id)}>
                          <span className="gt-tune-fold" aria-hidden="true" />
                          <span className="gt-tune-group-name">{name}</span>
                          {changedKeys.length > 0 ? <span className="gt-tune-count">{changedKeys.length} changed</span> : null}
                        </button>
                        <button
                          type="button"
                          className="gt-tune-small"
                          disabled={changedKeys.length === 0}
                          aria-label={`Reset ${name}`}
                          onClick={() => tuner.reset(changedKeys)}
                        >
                          Reset group
                        </button>
                      </div>
                      {isOpen
                        ? (
                          <>
                            {group.live
                              ? <p className="gt-tune-group-live">{gun ? group.live() : `Now: ${group.live()}`}</p>
                              : null}
                            {gun && group.drawsRecoil ? <RecoilDrawing key={gun} gun={gun} tuner={tuner} /> : null}
                            {values.map((value) => (
                              <ValueRow
                                key={value.key}
                                value={value}
                                changed={slot.values[value.key]}
                                own={tuner.book.byItself(value.key, slot.values)}
                                tuner={tuner}
                              />
                            ))}
                          </>
                        )
                        : null}
                    </section>
                  );
                })}
              </div>

              <SaveForm tuner={tuner} slotId={active} slot={slot} saves={saves} onSaved={refreshSaves} />
            </>
          )}
      </aside>
    </>
  );
}
