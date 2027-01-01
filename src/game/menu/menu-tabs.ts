/** The pages of the menu, in the order of the top bar. */
export type MenuTab = "play" | "challenges" | "customize" | "store" | "career";

/** What one changes under Customize. */
export type CustomizePart = "guns" | "knife" | "character";

export const MENU_TABS: readonly { id: MenuTab; label: string }[] = [
  { id: "play", label: "Play" },
  { id: "challenges", label: "Challenges" },
  { id: "customize", label: "Customize" },
  { id: "store", label: "Store" },
  { id: "career", label: "Career" },
];

export const CUSTOMIZE_PARTS: readonly { id: CustomizePart; name: string }[] = [
  { id: "guns", name: "Guns" },
  { id: "knife", name: "Knife" },
  { id: "character", name: "Character" },
];
