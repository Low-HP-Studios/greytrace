/**
 * The one live 3D view of the menu and everything that is ready to be shown in it. It is made when Customize
 * is opened for the first time and goes, with all it holds on the graphics card, when
 * play starts. The newest pick always wins.
 */
import type { KnifeCue } from "../../audio/knife-sounds";
import { isPhone } from "../../phone/phone-profile";
import { setHasPicture, showFirst } from "../../phone/picture-first";
import { whenIdle } from "../../scene/gun-readiness";
import { restStance } from "../../scene/runtime/weapon-stance";
import type { WeaponId } from "../../weapons/catalog";
import { getModelKey } from "../../weapons/collections";
import type { MeleeLookId } from "../../weapons/melee-looks";
import type { PlayPlace } from "../play/play-places";
import { describeClothCards, describeHairCards, describeOutfitCards, SuitPictures } from "../suit-pictures";
import { type BodyLook, createMenuBody, type MenuBody } from "./body-model";
import { createMenuGun, type GunLook, type MenuGun } from "./gun-model";
import { createMenuKnife, type MenuKnife } from "./knife-model";
import { LiveView } from "./live-view";
import { Shelf } from "./shelf";

/** Guns kept ready: a gun is about 40 MB on the graphics card, a quarter of that on a phone. */
const MAX_GUNS = isPhone ? 8 : 5;
/** While a phone shows him, only what he holds: his clothes need the room, and a still picture stands in until a gun is back. */
const MAX_GUNS_BESIDE_BODY = isPhone ? 0 : MAX_GUNS;
const MAX_BODIES = 2;
const MAX_KNIVES = 2;

/** What a body can have in his hands: a gun, a knife in the right one, or his fists held up: "fists" from near by, "guard" the whole of him. */
export type InHand = GunLook | MeleeLookId | "fists" | "guard" | null;

/** `shown`: it is there; `missing`: a file could not be loaded; `outdated`: something else was asked for meanwhile. */
export type Shown = "shown" | "missing" | "outdated";

/** How it makes its parts; tests put in their own. */
export type InspectorParts = {
  createView: () => LiveView;
  createGun: typeof createMenuGun;
  createKnife?: typeof createMenuKnife;
  createBody: typeof createMenuBody;
};

const PARTS: InspectorParts = { createView: () => new LiveView(), createGun: createMenuGun, createKnife: createMenuKnife, createBody: createMenuBody };

export class Inspector {
  readonly view: LiveView;
  /** By model: a collection is a gun of its own here. */
  private readonly guns: Shelf<string, MenuGun>;
  private readonly knives: Shelf<MeleeLookId, MenuKnife>;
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
    this.bodies = new Shelf(MAX_BODIES, (body) => this.isOf(body));
    this.guns = new Shelf(MAX_GUNS, (gun) =>
      this.view.current === gun.subject || this.bodies.items().some(({ held }) => held === gun));
    this.knives = new Shelf(MAX_KNIVES, (knife) =>
      this.view.current === knife.subject || this.bodies.items().some(({ held, strapped }) => held === knife || strapped === knife));
    this.pictures = new SuitPictures(this.view, this.isClosed);
  }

  private getGun(look: GunLook) {
    return this.guns.get(getModelKey(look.id, look.finish), () => this.parts.createGun(look, this.view, this.isClosed));
  }

  private getKnife(id: MeleeLookId) {
    return this.knives.get(id, async () => await this.parts.createKnife?.(id, this.view, this.isClosed) ?? null);
  }

  /** He is in the picture, whole or with his fists up. */
  private isOf(body: MenuBody) {
    const { current } = this.view;
    return current !== null && (current === body.subject || current === body.fists);
  }

  private track<T>(work: Promise<T>): Promise<T> {
    this.working.add(work);
    const done = () => void this.working.delete(work);
    work.then(done, done);
    return work;
  }

  /** There is one model of a gun: whoever has it gives it back. */
  private takeFromHands(thing: MenuGun | MenuKnife, except?: MenuBody) {
    for (const body of this.bodies.items()) {
      if (body !== except && body.held === thing) body.hold(null);
    }
  }

  /** The gun as it lies in the page. */
  showGun(look: GunLook): Promise<Shown> {
    return showFirst(this.layGun(look));
  }

  private async layGun(look: GunLook): Promise<Shown> {
    const mine = ++this.asked;
    const outdated = () => this.closed || mine !== this.asked;
    this.guns.keep(MAX_GUNS);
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

  /** A knife as it lies in the page. */
  showKnife(id: MeleeLookId): Promise<Shown> {
    return showFirst(this.layKnife(id));
  }

  private async layKnife(id: MeleeLookId): Promise<Shown> {
    const mine = ++this.asked;
    const knife = await this.getKnife(id);
    if (this.closed || mine !== this.asked) return "outdated";
    if (!knife) return "missing";
    if (this.view.current !== knife.subject) {
      this.takeFromHands(knife);
      knife.layDown();
      this.view.show(knife.subject);
    }
    return "shown";
  }

  workKnife(id: MeleeLookId) {
    this.knives.items().find(({ look, subject }) => look.id === id && subject === this.view.current)?.work();
  }

  /**
   * Gets ready what he may tap next, one after the other in the browser's spare moments: paint for the gun he
   * looks at, other guns, another body. Whatever he really asks for ends it.
   */
  async prepare(guns: readonly GunLook[], bodies: readonly BodyLook[] = [], knives: readonly MeleeLookId[] = []): Promise<void> {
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
    for (const id of knives) {
      await whenIdle();
      if (outdated()) return;
      await this.getKnife(id);
    }
    for (const look of bodies) {
      await whenIdle();
      if (outdated()) return;
      const body = await this.bodies.get(look.characterId, () => this.parts.createBody(look, this.view, this.isClosed));
      // He may have been made in other clothes.
      if (body && !outdated() && !this.isOf(body)) await this.track(body.wear(look));
    }
  }

  workGun(id: WeaponId) {
    const gun = this.guns.items().find(({ subject }) => subject === this.view.current);
    if (gun?.loaded.id === id) gun.work();
  }

  shootGun(id: WeaponId, shots: number, apartMs: number) {
    const gun = this.guns.items().find(({ subject }) => subject === this.view.current);
    if (gun?.loaded.id === id) gun.shoot(shots, apartMs);
  }

  /**
   * What the key for a look does in play without a gun: his fists box the air, a knife goes through his tricks, one move more
   * with each click. `rested`: he has stopped.
   */
  play(rested?: () => void, onCue?: (cue: KnifeCue) => void) {
    this.bodies.items().find(({ fists }) => fists === this.view.current)?.play(rested, onCue);
  }

  /**
   * The body in its clothes, with a gun, a knife or nothing in its hands; with "fists", or `near`, it is seen from near by.
   * `melee`: the knife he has chosen, whose sheath is on his thigh.
   */
  showBody(look: BodyLook, held: InHand, more: { near?: boolean; melee?: MeleeLookId | null } = {}): Promise<Shown> {
    return showFirst(this.standBody(look, held, { near: held === "fists", ...more }));
  }

  /** The player with his gun up, in the picture of a place (menu/play/Figure.tsx). Any other page takes him out of it. */
  standIn(place: PlayPlace, look: BodyLook, gun: GunLook, melee: MeleeLookId | null = null): Promise<Shown> {
    return showFirst(this.standBody(look, gun, { place, melee }));
  }

  private async standBody(
    look: BodyLook,
    held: InHand,
    { near = false, place = null, melee = null }: { near?: boolean; place?: PlayPlace | null; melee?: MeleeLookId | null },
  ): Promise<Shown> {
    const mine = ++this.asked;
    const outdated = () => this.closed || mine !== this.asked;
    const wanted = typeof held === "string" ? null : held;
    const bare = held === "fists" || held === "guard";
    const [body, gun, knife, worn] = await Promise.all([
      this.bodies.get(look.characterId, () => this.parts.createBody(look, this.view, this.isClosed)),
      wanted && this.getGun(wanted),
      typeof held === "string" && held !== "fists" && held !== "guard" ? this.getKnife(held) : null,
      melee && this.getKnife(melee),
    ]);
    if (outdated()) return "outdated";
    if (!body) return "missing";
    const seen = this.isOf(body);
    const dressed = this.track(body.wear(look));
    // Someone who is not in the picture yet comes in dressed.
    if (!seen) await dressed;
    if (gun && wanted) await this.track(gun.dress(wanted));
    if (outdated()) return "outdated";
    const thing = bare ? "fists" : gun ?? knife;
    const changed = body.held !== thing;
    if (thing && thing !== "fists") this.takeFromHands(thing, body);
    body.hold(thing, place !== null);
    for (const other of this.bodies.items()) if (other !== body && other.strapped) other.strap(null);
    body.strap(worn);
    if (near) {
      this.view.show(body.fists);
      return "shown";
    }
    const keepView = this.view.current?.key.startsWith("body|") ?? false;
    this.view.show(body.subject, keepView, place);
    this.guns.keep(MAX_GUNS_BESIDE_BODY);
    // Also the gun of the page before, if it was still loading.
    void this.guns.settled().then(() => !outdated() && this.guns.keep(MAX_GUNS_BESIDE_BODY));
    // His views go by what he holds and how tall he is.
    if (keepView && (changed || !seen)) this.view.lookAgain();
    return "shown";
  }

  /** The tiles of his clothes and hair (image URLs); null: keep what is there. Ask once the body is shown: they use its shaders. */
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
    await Promise.all([this.pictures.dispose(), this.bodies.clear(), this.guns.clear(), this.knives.clear()]);
    this.view.dispose();
  }
}
