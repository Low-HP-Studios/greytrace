/**
 * Lighting of the one static environment: the beach range at golden hour.
 * The sky colours and the sun direction live in beach/beach-shaders.ts and
 * runtime/sun-shadow.ts; these lights are matched to them: a low warm sun,
 * a lavender sky fill, warm bounce from the sand, and a peach haze that
 * matches the horizon.
 */

export type SceneLightingPreset = {
  background: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  skyLight: string;
  groundLight: string;
  hemisphereIntensity: number;
  ambientIntensity: number;
  sunIntensity: number;
  sunColor: string;
  fillIntensity: number;
  fillColor: string;
  menuKeyIntensity: number;
  menuKeyColor: string;
};

export type EnvironmentTheme = {
  /** Plain stand-in for the sand floor (the dev review page). */
  ground: { color: string; roughness: number; metalness: number };
  lighting: {
    menu: SceneLightingPreset;
    gameplay: SceneLightingPreset;
  };
};

const GOLDEN_HOUR: SceneLightingPreset = {
  background: "#f0a99a",
  fog: "#e8ab98",
  fogNear: 120,
  fogFar: 620,
  skyLight: "#b4b0dc",
  groundLight: "#c89a6c",
  hemisphereIntensity: 0.6,
  ambientIntensity: 0.12,
  sunIntensity: 2.5,
  sunColor: "#ffb57c",
  fillIntensity: 0.22,
  fillColor: "#8f92d0",
  menuKeyIntensity: 0.2,
  menuKeyColor: "#ffe8c8",
};

export const DAY_ENVIRONMENT: EnvironmentTheme = {
  ground: { color: "#d2b78e", roughness: 0.95, metalness: 0 },
  lighting: {
    menu: { ...GOLDEN_HOUR, menuKeyIntensity: 0.86, menuKeyColor: "#fff0da" },
    gameplay: GOLDEN_HOUR,
  },
};
