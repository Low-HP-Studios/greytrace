/** The pages of the menu, in the order of the top bar. Movement has no tab: a card on Play opens it. */
export type MenuTab = "play" | "challenges" | "movement" | "customize" | "store" | "career";

/** The tab that is lit over a page. */
export const tabOf = (page: MenuTab): MenuTab => (page === "movement" ? "play" : page);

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
