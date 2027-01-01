import { sharedAudioManager } from "../../Audio";
import { PLAYGROUND_SECTIONS, type PlaygroundSectionId } from "./layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  cycleBotDifficulty,
  cycleBotSpeed,
  getPlaygroundHud,
  setChallengePlates,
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

export function togglePlaygroundSection(id: PlaygroundSectionId) {
  switchPlaygroundSection(id, !getPlaygroundHud().sections[id], "shot");
}

export function toggleChallengePlates() {
  const on = !getPlaygroundHud().challengePlates;
  setChallengePlates(on);
  sharedAudioManager.playPlaygroundCue(on ? "sectionOn" : "sectionOff");
  showPlaygroundToast(on ? "Challenges on" : "Challenges off: shooting Start does nothing", on ? 1400 : 2200);
}

export function stepBotSpeed() {
  const speed = cycleBotSpeed();
  sharedAudioManager.playPlaygroundCue("option");
  showPlaygroundToast(`Bot speed: ${BOT_SPEEDS[speed].label}`);
}

export function stepBotDifficulty() {
  const difficulty = cycleBotDifficulty();
  sharedAudioManager.playPlaygroundCue("option");
  showPlaygroundToast(`Bot level: ${BOT_DIFFICULTIES[difficulty].label}`);
}
