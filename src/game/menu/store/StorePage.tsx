import { PageHead } from "../kit/Pieces";

/** The store. Its tab is not listed yet (`MENU_TABS`): what he can have is put up here first. */
export function StorePage() {
  return (
    <section className="gt-store" aria-labelledby="gt-store-title">
      <PageHead id="gt-store-title" title="Store">Nothing costs money. Skins change looks and sounds, never how a gun shoots.</PageHead>
    </section>
  );
}
