/**
 * The one static environment: a clear daytime sky over the practice range.
 * Values are a first pass; the lighting pass in the asset phase will tune them.
 */

export type RangeTextureKind = "tundra" | "ice";

export type RangeSurfaceMaterialPreset = {
  floorColor: string;
  floorRoughness: number;
  floorMetalness: number;
  backdropColor: string;
  backdropRoughness: number;
  backdropMetalness: number;
  oceanColor: string;
  oceanRoughness: number;
  oceanMetalness: number;
};

export type RangeSurfaceTheme = {
  floorTexture: RangeTextureKind;
  backdropTexture: RangeTextureKind;
  oceanTexture: RangeTextureKind;
  menu: RangeSurfaceMaterialPreset;
  gameplay: RangeSurfaceMaterialPreset;
};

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
  range: RangeSurfaceTheme;
  lighting: {
    menu: SceneLightingPreset;
    gameplay: SceneLightingPreset;
  };
};

/** Gradient sky dome settings for a clear midday (see DaySky.tsx). */
export const DAY_SKY = {
  sunPosition: [120, 70, -160] as [number, number, number],
  zenithColor: "#3f7fd0",
  horizonColor: "#bcd8ee",
  groundColor: "#c8dcea",
  sunColor: "#fff6e0",
  horizonSharpness: 0.45,
  sunSize: 0.0009,
  sunGlow: 0.35,
} as const;

export const DAY_ENVIRONMENT: EnvironmentTheme = {
  range: {
    floorTexture: "tundra",
    backdropTexture: "tundra",
    oceanTexture: "ice",
    menu: {
      floorColor: "#d4d9dd",
      floorRoughness: 0.96,
      floorMetalness: 0.02,
      backdropColor: "#c9d1d6",
      backdropRoughness: 0.98,
      backdropMetalness: 0.02,
      oceanColor: "#7fa9bd",
      oceanRoughness: 0.6,
      oceanMetalness: 0.1,
    },
    gameplay: {
      floorColor: "#dfe3e6",
      floorRoughness: 0.95,
      floorMetalness: 0.02,
      backdropColor: "#cfd6db",
      backdropRoughness: 0.98,
      backdropMetalness: 0.02,
      oceanColor: "#6f9fb6",
      oceanRoughness: 0.5,
      oceanMetalness: 0.14,
    },
  },
  lighting: {
    menu: {
      background: "#a9cdea",
      fog: "#c8dcea",
      fogNear: 100,
      fogFar: 540,
      skyLight: "#eef6ff",
      groundLight: "#b8bfb4",
      hemisphereIntensity: 0.8,
      ambientIntensity: 0.4,
      sunIntensity: 0.9,
      sunColor: "#fff4e2",
      fillIntensity: 0.36,
      fillColor: "#a8cbe8",
      menuKeyIntensity: 0.86,
      menuKeyColor: "#fff0da",
    },
    gameplay: {
      background: "#a9cdea",
      fog: "#c8dcea",
      fogNear: 90,
      fogFar: 520,
      skyLight: "#eef6ff",
      groundLight: "#b3bab0",
      hemisphereIntensity: 0.85,
      ambientIntensity: 0.34,
      sunIntensity: 0.95,
      sunColor: "#fff2dc",
      fillIntensity: 0.34,
      fillColor: "#9fc5e6",
      menuKeyIntensity: 0.2,
      menuKeyColor: "#ffe8c8",
    },
  },
};
