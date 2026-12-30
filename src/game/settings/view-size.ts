import { isPhone } from "../phone/phone-profile";
import type { GameSettings, PictureShape } from "../types";

/**
 * How much of the range is seen and how many pixels it is drawn with: the field
 * of view, and the shape of the 3D picture. Rules only, without a browser.
 */

/** Vertical degrees. The gun, the arms and every hold were made and approved in this view. */
export const DEFAULT_FOV = 50;
/** Vertical degrees a save may hold; the slider offers less (`FOV_ACROSS`). */
export const FOV_LIMITS = { min: 45, max: 120 } as const;

/**
 * The slider, in degrees from side to side of a 16:9 picture, as players know
 * the number. Under 75 one sees too little of the range beside the gun. At 110
 * a target is already only 58% as tall as with the default, and what is at the
 * edge of the picture is drawn 3 times as wide as in the middle (1.7 times
 * with the default); both get worse quickly from there.
 */
export const FOV_ACROSS = { min: 75, max: 110 } as const;

const WIDE = 16 / 9;
const DEG = Math.PI / 180;

/** Whole degrees from side to side of a 16:9 picture, for a field of view of `fov` degrees up and down. */
export function fovAcross(fov: number): number {
  return Math.round((2 * Math.atan(Math.tan((fov * DEG) / 2) * WIDE)) / DEG);
}

/** The other way. The default comes back exactly, though it is not a whole number across. */
export function fovFromAcross(across: number): number {
  if (across === fovAcross(DEFAULT_FOV)) return DEFAULT_FOV;
  const fov = (2 * Math.atan(Math.tan((across * DEG) / 2) / WIDE)) / DEG;
  return Math.round(fov * 100) / 100;
}

/** "screen" is the shape of the window. */
export const PICTURE_SHAPES: Record<Exclude<PictureShape, "screen">, number> = {
  "16:10": 16 / 10,
  "4:3": 4 / 3,
  "5:4": 5 / 4,
};

export function readPictureShape(value: unknown): PictureShape {
  return Object.keys(PICTURE_SHAPES).find((shape) => shape === value) as PictureShape | undefined ?? "screen";
}

/** The window in CSS pixels, and how many pixels of the screen one of them is. */
export type WindowSize = { width: number; height: number; pixelRatio: number };

/**
 * The narrower picture: its width in CSS pixels, and how many times as wide it
 * is shown. Null when the picture simply fills the window, also when the window
 * is not wider than the shape: nothing is ever pressed together.
 */
export type StretchedPicture = { width: number; stretch: number };

export function getStretchedPicture(shape: PictureShape, window: WindowSize): StretchedPicture | null {
  if (shape === "screen") return null;
  // Whole pixels: that is how the canvas measures itself (SceneCanvas.tsx).
  const width = Math.round(window.height * PICTURE_SHAPES[shape]);
  return width > 0 && window.width > width ? { width, stretch: window.width / width } : null;
}

/** Lowest pixel ratio dynamic resolution may reach. */
const MIN_PIXEL_RATIO = 0.35;
export const clampPixelRatio = (ratio: number) => Math.min(2, Math.max(MIN_PIXEL_RATIO, ratio));

/** The most pixels a phone and a tablet draw, whatever the preset says: a tablet would draw three times as many as a phone. */
export const MOST_PIXELS = { phone: 1_100_000, tablet: 2_000_000 } as const;
/** Points of the shorter side. */
const TABLET_FROM = 600;

/** Drawn pixels per CSS pixel in a picture of `width` x `height`, before dynamic resolution takes any away. */
export function getBasePixelRatio(
  settings: Pick<GameSettings, "maxPixelRatio" | "pixelRatioScale">,
  { width, height, pixelRatio }: WindowSize,
  phone: boolean = isPhone,
): number {
  const ratio = Math.min(pixelRatio, settings.maxPixelRatio) * settings.pixelRatioScale;
  if (!phone || width * height === 0) return ratio;
  const most = Math.min(width, height) < TABLET_FROM ? MOST_PIXELS.phone : MOST_PIXELS.tablet;
  return Math.min(ratio, Math.sqrt(most / (width * height)));
}

/** The size in pixels the range is drawn at in this window, before dynamic resolution. */
export function getDrawnSize(
  settings: Pick<GameSettings, "maxPixelRatio" | "pixelRatioScale" | "pictureShape">,
  window: WindowSize,
): { width: number; height: number } {
  const width = getStretchedPicture(settings.pictureShape, window)?.width ?? window.width;
  const ratio = clampPixelRatio(getBasePixelRatio(settings, { ...window, width }));
  // As the renderer rounds.
  return { width: Math.floor(width * ratio), height: Math.floor(window.height * ratio) };
}
