/** The pages of the menu, in the order of the top bar. */
export type MenuTab = "play" | "challenges" | "movement" | "customize" | "store" | "career";

/** What one changes under Customize. */
export type CustomizePart = "guns" | "knife" | "character";

type Page = { id: MenuTab; label: string; ready: boolean };

const PAGES: readonly Page[] = [
  { id: "play", label: "Play", ready: true },
  { id: "challenges", label: "Challenges", ready: true },
  { id: "movement", label: "Movement", ready: true },
  { id: "customize", label: "Customize", ready: true },
  // Listed as soon as store/StorePage.tsx has something on it.
  { id: "store", label: "Store", ready: false },
  { id: "career", label: "Career", ready: true },
];

/** The pages there are; one that is not ready yet has no tab. */
export const MENU_TABS: readonly Page[] = PAGES.filter(({ ready }) => ready);

export const CUSTOMIZE_PARTS: readonly { id: CustomizePart; name: string }[] = [
  { id: "guns", name: "Guns" },
  { id: "knife", name: "Knife" },
  { id: "character", name: "Character" },
];
