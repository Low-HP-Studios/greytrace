import { sharedAudioManager } from "../../Audio";
import { PLAYGROUND_SECTIONS, type PlaygroundAreaId, type PlaygroundSectionId } from "./layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  cycleBotDifficulty,
  cycleBotSpeed,
  getPlaygroundHud,
  resetPlaygroundSections,
  setPlaygroundSection,
  showPlaygroundToast,
} from "./playground-store";

/**
 * Section on/off with its feedback (sound and toast); the plates and strips
 * (PlaygroundActivators) light from the store. Called by a shot on an
 * activator plate and by PlaygroundController when the player leaves an area
 * or walks into one.
 */
export function switchPlaygroundSection(
  id: PlaygroundSectionId,
  on: boolean,
  cause: "shot" | "left" | "entered",
) {
  if (getPlaygroundHud().sections[id] === on) return;
  setPlaygroundSection(id, on);
  // Walked into the next area: that one has just said it is on.
  if (cause === "left" && Object.values(getPlaygroundHud().sections).includes(true)) return;
  sharedAudioManager.playPlaygroundCue(on ? "sectionOn" : "sectionOff");
  const name = PLAYGROUND_SECTIONS[id].name;
  showPlaygroundToast(on ? `${name} on` : cause === "left" ? `${name} off: left the area` : `${name} off`, 1400);
}

/**
 * A teleport to an area: its section on, every other off. One cue and no
 * toast (the teleport names the area). The course has no section.
 */
export function startPlaygroundArea(id: PlaygroundAreaId) {
  const section = id === "course" ? null : id;
  const wasOn = section !== null && getPlaygroundHud().sections[section];
  resetPlaygroundSections(section);
  if (section && !wasOn) sharedAudioManager.playPlaygroundCue("sectionOn");
}

export function togglePlaygroundSection(id: PlaygroundSectionId) {
  switchPlaygroundSection(id, !getPlaygroundHud().sections[id], "shot");
}

export function stepBotSpeed() {
  const speed = cycleBotSpeed();
  sharedAudioManager.playPlaygroundCue("option");
  showPlaygroundToast(`Bot speed: ${BOT_SPEEDS[speed].label}`);
}

export function stepBotDifficulty() {
  const difficulty = cycleBotDifficulty();
  sharedAudioManager.playPlaygroundCue("option");
  showPlaygroundToast(`Bot difficulty: ${BOT_DIFFICULTIES[difficulty].label}`);
}
