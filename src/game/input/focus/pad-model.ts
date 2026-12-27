import type { TurnedModel } from "./focus-move";

/** The 3D view on the page now, for the right stick; `front` puts it back into its first view. */
export const padModel: { current: { view: TurnedModel; front: () => void } | null } = { current: null };
