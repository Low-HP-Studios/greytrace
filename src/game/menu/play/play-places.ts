/**
 * The places of the Play page: from where scripts/menu/make-play-pictures.cjs takes their pictures out of the game,
 * and where the player's own figure stands in them, which the menu draws over the picture with the same camera
 * (menu/inspector/place-view.ts). Plain numbers, in the metres and directions of the maps.
 */
import type { MovementMapId } from "../../../sim/maps/moves/movement-map";
import type { MapId } from "../../types";

/** Width by height of every picture here. */
export const PICTURE_SHAPE = 2;
/** He and his shadow are to the right of this share of its width. */
export const MAN_FROM = 0.6;

export type PictureShot = {
  at: readonly [x: number, y: number, z: number];
  /** Radians, as in the game: 0 looks to -Z, more turns left. */
  yaw: number;
  pitch: number;
  /** Degrees up and down. */
  fov: number;
};

/** What has to be seen before a picture of moving targets is taken: so many, between these shares of its width, no further away. */
export type Wanted = { count: number; from: number; to: number; metres: number };

/** `feet`: where he stands; `yaw`: where he looks. */
export type Standing = { feet: readonly [x: number, y: number, z: number]; yaw: number };

/** The places with pictures of their own; those of the movement maps are made by scripts/moves/make-pictures.cjs. */
export type PlaceId = Exclude<MapId, MovementMapId>;

export type PlayPlace = {
  /** The map the pictures are taken on. */
  map: PlaceId;
  light: "hall" | "day";
  hero: PictureShot;
  man: Standing;
  /** For its card on Play. */
  tile?: PictureShot;
  wanted?: { hero: Wanted; tile: Wanted };
};

const turn = (degrees: number) => degrees * Math.PI / 180;
const shot = (at: PictureShot["at"], yaw: number, pitch: number, fov = 45): PictureShot => ({ at, yaw: turn(yaw), pitch: turn(pitch), fov });

/** He stands so far from the camera (metres), and so far to the right of its middle (degrees). */
const FAR = 3.78;
const ASIDE = 30;
const CAMERA_HEIGHT = 1.09;
/** Degrees up. The same everywhere, so he stays where he is while the place behind him changes. */
const PITCH = 2.1;
/** He looks this much further left than the camera (degrees): one sees his gun from its side and a little of his face. */
const LOOKS_LEFT = 39;

/** The camera beside him. `yaw`: degrees, where it looks. */
function beside(feet: Standing["feet"], yaw: number): Pick<PlayPlace, "hero" | "man"> {
  const way = turn(ASIDE - yaw);
  const [x, y, z] = feet;
  return {
    hero: shot([x - FAR * Math.sin(way), y + CAMERA_HEIGHT, z + FAR * Math.cos(way)], yaw, PITCH),
    man: { feet, yaw: turn(yaw + LOOKS_LEFT) },
  };
}

export const PLAY_PLACES: Record<PlaceId, PlayPlace> = {
  range: { map: "range", light: "hall", ...beside([0, 0, 0], -39.3), tile: shot([0.6, 1.5, -4], 3, -5, 27) },
  bots: {
    map: "bots",
    light: "hall",
    ...beside([56, 0, -4], -14),
    tile: shot([56, 1.5, -3], 0, -5, 34),
    wanted: { hero: { count: 3, from: 0.36, to: 0.7, metres: 30 }, tile: { count: 3, from: 0.15, to: 0.85, metres: 26 } },
  },
  drones: { map: "drones", light: "hall", ...beside([-56, 0, -4.5], -18), tile: shot([-57, 2.1, -5.5], -2, 0, 38) },
  // Behind the stations on the page of the movement maps.
  lab: { map: "lab", light: "day", ...beside([-45.5, 0, 76], -33) },
  saltern: {
    map: "saltern",
    light: "day",
    ...beside([-27, 0, -11.9], -93),
    tile: shot([-31, 1.6, -12.4], -84, -4, 40),
    wanted: { hero: { count: 2, from: 0.36, to: 0.66, metres: 34 }, tile: { count: 1, from: 0.3, to: 0.8, metres: 45 } },
  },
};
