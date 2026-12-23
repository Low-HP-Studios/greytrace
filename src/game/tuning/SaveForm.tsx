import { useState } from "react";
import { describeSave, type SavedFile, writeSave } from "./saves";
import type { SlotId, Tuner, TunerSlot } from "./tuner-store";

type SaveFormProps = {
  tuner: Tuner;
  slotId: SlotId;
  slot: TunerSlot;
  saves: readonly SavedFile[];
  onSaved: () => void;
};

/** Writes the slot in use to a file that the builders read. */
export function SaveForm({ tuner, slotId, slot, saves, onSaved }: SaveFormProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const taken = saves.some((save) => save.name.toLowerCase() === name.trim().toLowerCase());

  const save = async () => {
    setBusy(true);
    try {
      const file = await writeSave(name.trim(), describeSave(tuner.book, slot, note, new Date().toISOString()));
      setAnswer({ ok: true, text: `Saved: ${file}` });
      setOpen(false);
      onSaved();
    } catch (error) {
      setAnswer({ ok: false, text: `Not saved. ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="gt-tune-save"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !busy) void save();
      }}
    >
      {open
        ? (
          <>
            <label>
              Name
              <input
                autoFocus
                type="text"
                maxLength={40}
                placeholder="for example: quick jog"
                value={name}
                onChange={(event) => setName(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.currentTarget.blur();
                }}
              />
            </label>
            <label>
              What felt right?
              <textarea
                rows={2}
                maxLength={4000}
                value={note}
                onChange={(event) => setNote(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") event.currentTarget.blur();
                }}
              />
            </label>
          </>
        )
        : null}
      {answer ? <p className={answer.ok ? "gt-tune-hint" : "gt-tune-error"} role="status">{answer.text}</p> : null}
      <div className="gt-tune-line">
        {open
          ? (
            <>
              <button type="submit" className="gt-btn" disabled={!name.trim() || busy}>
                {taken ? "Replace the saved one" : `Save ${slotId}`}
              </button>
              <button type="button" className="gt-btn gt-btn--quiet" onClick={() => setOpen(false)}>Cancel</button>
            </>
          )
          : (
            <button
              type="button"
              className="gt-btn"
              onClick={() => {
                setAnswer(null);
                setOpen(true);
              }}
            >
              Save {slotId}
            </button>
          )}
      </div>
    </form>
  );
}
