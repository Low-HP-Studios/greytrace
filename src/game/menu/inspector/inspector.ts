/**
 * The one live 3D view of the menu and everything that is ready to be shown in it. It is made when the Guns
 * or the Character page is opened for the first time and goes, with all it holds on the graphics card, when
 * play starts. The newest pick always wins.
 */
import { isPhone } from "../../phone/phone-profile";
import { setHasPicture, showFirst } from "../../phone/picture-first";
import { whenIdle } from "../../scene/gun-readiness";
import { restStance } from "../../scene/runtime/weapon-stance";
import type { WeaponId } from "../../weapons/catalog";
import { getModelKey } from "../../weapons/collections";
import { describeClothCards, describeHairCards, describeOutfitCards, SuitPictures } from "../suit-pictures";
import { type BodyLook, createMenuBody, type MenuBody } from "./body-model";
import { createMenuGun, type GunLook, type MenuGun } from "./gun-model";
import { LiveView } from "./live-view";
import { Shelf } from "./shelf";

/** Guns kept ready: a gun is about 40 MB on the graphics card, a quarter of that on a phone. */
const MAX_GUNS = isPhone ? 8 : 5;
const MAX_BODIES = 2;

/** `shown`: it is there; `missing`: a file could not be loaded; `outdated`: something else was asked for meanwhile. */
export type Shown = "shown" | "missing" | "outdated";

/** How it makes its parts; tests put in their own. */
export type InspectorParts = {
  createView: () => LiveView;
  createGun: typeof createMenuGun;
  createBody: typeof createMenuBody;
};

const PARTS: InspectorParts = { createView: () => new LiveView(), createGun: createMenuGun, createBody: createMenuBody };

export class Inspector {
  readonly view: LiveView;
  /** By model: a collection is a gun of its own here. */
  private readonly guns: Shelf<string, MenuGun>;
  private readonly bodies: Shelf<string, MenuBody>;
  private readonly pictures: SuitPictures;
  /** Work that needs the renderer, besides what the shelves know of. */
  private readonly working = new Set<Promise<unknown>>();
  private asked = 0;
  private closed = false;
  private readonly isClosed = () => this.closed;

  /** Throws where there is no WebGL. */
  constructor(private readonly parts: InspectorParts = PARTS) {
    this.view = parts.createView();
    setHasPicture(true);
    this.bodies = new Shelf(MAX_BODIES, (body) => this.view.current === body.subject);
    this.guns = new Shelf(MAX_GUNS, (gun) =>
      this.view.current === gun.subject || this.bodies.items().some(({ held }) => held === gun));
    this.pictures = new SuitPictures(this.view, this.isClosed);
  }

  private getGun(look: GunLook) {
    return this.guns.get(getModelKey(look.id, look.finish), () => this.parts.createGun(look, this.view, this.isClosed));
  }

  private track<T>(work: Promise<T>): Promise<T> {
    this.working.add(work);
    const done = () => void this.working.delete(work);
    work.then(done, done);
    return work;
  }

  /** There is one model of a gun: whoever has it gives it back. */
  private takeFromHands(gun: MenuGun, except?: MenuBody) {
    for (const body of this.bodies.items()) {
      if (body !== except && body.held === gun) body.hold(null);
    }
  }

  /** The gun as it lies in the page. */
  showGun(look: GunLook): Promise<Shown> {
    return showFirst(this.layGun(look));
  }

  private async layGun(look: GunLook): Promise<Shown> {
    const mine = ++this.asked;
    const outdated = () => this.closed || mine !== this.asked;
    const gun = await this.getGun(look);
    if (outdated()) return "outdated";
    if (!gun) return "missing";
    await this.track(gun.dress(look));
    if (outdated()) return "outdated";
    if (this.view.current !== gun.subject) {
      this.takeFromHands(gun);
      gun.layDown();
      this.view.show(gun.subject);
    }
    return "shown";
  }

  /**
   * Gets ready what he may tap next, one after the other in the browser's spare moments: paint for the gun he
   * looks at, other guns, another body. Whatever he really asks for ends it.
   */
  async prepare(guns: readonly GunLook[], bodies: readonly BodyLook[] = []): Promise<void> {
    const mine = this.asked;
    const outdated = () => this.closed || mine !== this.asked;
    const shown = this.guns.items().find(({ subject }) => subject === this.view.current);
    await whenIdle();
    if (shown && !outdated()) await this.track(shown.readyFinishes());
    for (const look of guns) {
      await whenIdle();
      if (outdated()) return;
      await this.getGun(look);
    }
    for (const look of bodies) {
      await whenIdle();
      if (outdated()) return;
      const body = await this.bodies.get(look.characterId, () => this.parts.createBody(look, this.view, this.isClosed));
      // He may have been made in other clothes.
      if (body && !outdated() && body.subject !== this.view.current) await this.track(body.wear(look));
    }
  }

  workGun(id: WeaponId) {
    const gun = this.guns.items().find(({ subject }) => subject === this.view.current);
    if (gun?.loaded.id === id) gun.work();
  }

  /** The body in its clothes, with a gun in its hands or none. */
  showBody(look: BodyLook, held: GunLook | null): Promise<Shown> {
    return showFirst(this.standBody(look, held));
  }

  private async standBody(look: BodyLook, held: GunLook | null): Promise<Shown> {
    const mine = ++this.asked;
    const outdated = () => this.closed || mine !== this.asked;
    const [body, gun] = await Promise.all([
      this.bodies.get(look.characterId, () => this.parts.createBody(look, this.view, this.isClosed)),
      held && this.getGun(held),
    ]);
    if (outdated()) return "outdated";
    if (!body) return "missing";
    const seen = this.view.current === body.subject;
    const dressed = this.track(body.wear(look));
    // Someone who is not in the picture yet comes in dressed.
    if (!seen) await dressed;
    if (gun && held) await this.track(gun.dress(held));
    if (outdated()) return "outdated";
    const changed = body.held !== gun;
    if (gun) this.takeFromHands(gun, body);
    body.hold(gun);
    const keepView = this.view.current?.key.startsWith("body|") ?? false;
    this.view.show(body.subject, keepView);
    // His views go by what he holds and how tall he is.
    if (keepView && (changed || !seen)) this.view.lookAgain();
    return "shown";
  }

  /** The cards of the Character page (image URLs); null: keep what is there. Ask once the body is shown: they use its shaders. */
  getOutfitCards(look: BodyLook) {
    return this.pictures.get(describeOutfitCards(look));
  }

  getHairCards(look: BodyLook) {
    return this.pictures.get(describeHairCards(look));
  }

  getClothCards(look: BodyLook) {
    return this.pictures.get(describeClothCards(look));
  }

  /** Stops at once, and gives everything back as soon as nothing is being compiled any more. */
  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    setHasPicture(false);
    this.view.onView = null;
    this.view.onLost = null;
    this.view.attach(null);
    this.view.clear();
    // The hand code is shared with play.
    restStance();
    // A shader still waited for after its renderer has gone would throw.
    await Promise.allSettled([...this.working]);
    await Promise.all([this.pictures.dispose(), this.bodies.clear(), this.guns.clear()]);
    this.view.dispose();
  }
}
