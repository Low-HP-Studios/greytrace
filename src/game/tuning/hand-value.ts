import type { TunedValue } from "./values";

type About = Omit<TunedValue, "key" | "get" | "set" | "code">;

/** Makes the values of one list of numbers: a field of it, shown `scale` times as large. */
export const valuesOf = <K extends string>(live: Record<K, number>, prefix: string, place: string) =>
  (field: K, scale: number, about: About): TunedValue => ({
    ...about,
    key: `${prefix}.${field}`,
    code: {
      at: `${place}.${field}`,
      text: () => `${field}: ${Number(live[field].toFixed(4))}`,
    },
    get: () => live[field] * scale,
    set: (value) => {
      live[field] = value / scale;
    },
  });

export const PERCENT = { unit: "%", step: 1 } as const;
export const DEGREES = { unit: "°", step: 1 } as const;
export const MILLISECONDS = { unit: "ms", step: 1 } as const;
