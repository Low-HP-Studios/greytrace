/**
 * Lighting of the one static environment: the beach range on a clear day.
 * The sky colours and the sun direction live in beach/beach-shaders.ts and
 * runtime/sun-shadow.ts; these lights are matched to them. Most of the fill
 * comes from the sky environment map (SkyEnvironment.tsx); the hemisphere
 * light only lifts it a little. The fog is the horizon colour of the sky.
 */

export type SceneLighting = {
  background: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  skyLight: string;
  groundLight: string;
  hemisphereIntensity: number;
  sunIntensity: number;
  sunColor: string;
  /** Strength of the sky environment map (fill light and reflections). */
  environmentIntensity: number;
  exposure: number;
};

export type EnvironmentTheme = {
  /** Plain stand-in for the sand floor (the dev review page). */
  ground: { color: string; roughness: number; metalness: number };
  lighting: SceneLighting;
};

export const DAY_ENVIRONMENT: EnvironmentTheme = {
  ground: { color: "#d6ccb9", roughness: 0.95, metalness: 0 },
  lighting: {
    background: "#cfe0ea",
    fog: "#cfe0ea",
    fogNear: 110,
    fogFar: 760,
    skyLight: "#d6e6f5",
    groundLight: "#d8c8aa",
    hemisphereIntensity: 0.3,
    sunIntensity: 3,
    sunColor: "#fff1dc",
    environmentIntensity: 1,
    exposure: 1,
  },
};
