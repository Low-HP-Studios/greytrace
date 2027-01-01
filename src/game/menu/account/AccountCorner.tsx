import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { dayOf } from "../../career/career-data";
import { careerOf } from "../../career/career-store";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { closeOnBack } from "../../phone/close-on-back";
import type { PersistedSettings } from "../../settings/settings-storage";
import { useBack } from "../back";
import { PlainButton } from "../kit/Buttons";
import { PersonIcon } from "../kit/icons";
import { askBeforeLoading, type FileReading, type Loaded, loadSaveFile, nameSaveFile, readSaveFile, writeSaveFile } from "./save-file";
import "./account.css";

const REFUSED: Record<Exclude<FileReading["state"], "ok">, string> = {
  foreign: "This is not a file saved by Greytrace.",
  broken: "This file is damaged and cannot be read.",
  newer: "This file is from a newer version of the game. Reload the page and try again.",
};

/**
 * The corner for who plays. There are no accounts: everybody is a guest, and what he has lies in this browser. The
 * board under it says so and takes all of it out to a file and back in.
 */
export function AccountCorner({ settingsJson, onSettings }: {
  settingsJson: string;
  onSettings: (settings: PersistedSettings) => void;
}) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<Loaded | null>(null);
  /** Why a file was not taken; it stands on the board, next to what he did. */
  const [refused, setRefused] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const byPad = useDevice() === "pad";

  const close = () => {
    setAsked(null);
    setRefused(null);
    setOpen(false);
    // The focus must not go with the board.
    if (boardRef.current?.contains(document.activeElement)) buttonRef.current?.focus({ preventScroll: true });
  };
  const keep = () => {
    setAsked(null);
    boardRef.current?.focus({ preventScroll: true });
  };
  const stepBack = () => asked ? keep() : close();
  useBack(stepBack, open);
  const back = useRef(stepBack);
  useEffect(() => {
    back.current = stepBack;
  });

  useFocusLayer({ id: "account", level: 1, root: () => boardRef.current, start: ".gt-plain", buttons: { east: stepBack } }, open);

  useEffect(() => {
    if (!open) return;
    boardRef.current?.focus({ preventScroll: true });
    const onPointerDown = ({ target }: PointerEvent) => {
      if (rootRef.current?.contains(target as Node)) return;
      setAsked(null);
      setRefused(null);
      setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    const gone = closeOnBack(() => back.current());
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      gone();
    };
  }, [open]);

  const save = () => {
    const now = new Date();
    const url = URL.createObjectURL(new Blob([writeSaveFile(settingsJson, careerOf, now)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = nameSaveFile(now);
    link.click();
    // Some browsers fetch it only after the click is over.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const read = async ({ currentTarget: input }: ChangeEvent<HTMLInputElement>) => {
    const file = input.files?.[0];
    if (!file) return;
    const text = await file.text().catch(() => "");
    // The same file can be picked again.
    input.value = "";
    const reading = readSaveFile(text, file.name, dayOf(new Date()));
    setRefused(reading.state === "ok" ? null : REFUSED[reading.state]);
    setAsked(reading.state === "ok" ? reading.loaded : null);
  };

  const load = () => {
    if (!asked) return;
    if (loadSaveFile(asked, careerOf, onSettings)) {
      toast.success("Everything in the file is loaded.");
      close();
      return;
    }
    setRefused("Your browser has no room for it.");
    keep();
  };

  const question = asked && askBeforeLoading(asked, careerOf, dayOf(new Date()));
  return (
    <div className="gt-account" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={`gt-corner-btn gt-account-btn${open ? " is-open" : ""}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => open ? close() : setOpen(true)}
      >
        <PersonIcon />
        <span>
          <b>Guest</b>
          <small>Saved on this device</small>
        </span>
      </button>
      {open
        ? (
          <div ref={boardRef} className="gt-account-board" role="dialog" aria-labelledby="gt-account-title" tabIndex={-1}>
            {question
              ? (
                <div role="alertdialog" aria-labelledby="gt-account-title" aria-describedby="gt-account-question">
                  <h2 id="gt-account-title" className="gt-display">Replace it?</h2>
                  <div id="gt-account-question">
                    <p>{question.file}</p>
                    <p><b>{question.here}</b></p>
                    {question.stays ? <p>{question.stays}</p> : null}
                  </div>
                  <div className="gt-account-row">
                    <PlainButton onClick={load}>Replace</PlainButton>
                    <PlainButton data-safe autoFocus className="is-safe" onClick={keep}>Keep what I have</PlainButton>
                  </div>
                </div>
              )
              : (
                <>
                  <h2 id="gt-account-title" className="gt-display">Guest</h2>
                  <p>
                    You play without an account. Your settings, skins and career are saved in this browser, on this device.
                    {" "}<b>If you clear the browser's data, they are gone.</b>
                  </p>
                  <div className="gt-account-row">
                    <PlainButton onClick={save}>Save to a file</PlainButton>
                    <PlainButton data-needs-mouse onClick={() => fileRef.current?.click()}>Load a file</PlainButton>
                  </div>
                  {refused ? <p className="is-refused" role="alert"><b>{refused}</b> Nothing was changed.</p> : null}
                  <p className="is-small">
                    {byPad ? "To load a file, use the mouse or a finger." : "Keep the file safe, or take it to another computer or phone."}
                  </p>
                </>
              )}
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(event) => void read(event)} />
          </div>
        )
        : null}
    </div>
  );
}
