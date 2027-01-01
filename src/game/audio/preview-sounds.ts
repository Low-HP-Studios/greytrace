import { getWeapon, type WeaponId } from '../weapons/catalog';
import type { MeleeLookId } from '../weapons/melee-looks';
import type { PunchWeight } from './fight-voice';
import { GunSoundPlayer } from './gun-sounds';
import { HIT_SHEET, SKIN_HIT_SHEETS, type SkinHitSoundId } from './hit-sounds';
import { KNIFE_LANDS_S, type KnifeCue, KnifeSounds } from './knife-sounds';
import { MeleeSounds } from './melee-sounds';
import type { MenuSounds, PreviewBus } from './menu-sounds';
import { TakeSheet } from './take-sheet';

/** An automatic gun is heard for so many shots. */
const SPRAY_SHOTS = 5;

/** What one pull of the trigger gives when a gun is tried in the menu, and how far apart its shots are (ms). */
export function getTriedShots(id: WeaponId): { shots: number; apartMs: number } {
  const { fireMode, burst, fireIntervalMs } = getWeapon(id);
  if (burst) return { shots: burst.count, apartMs: burst.intervalMs };
  return { shots: fireMode === 'auto' ? SPRAY_SHOTS : 1, apartMs: fireIntervalMs };
}

/**
 * The sounds of play as they are tried under Customize: the very files and the very loudness of the range, through the
 * context of the menu, because that of the range stands still there. Each is loaded when it is first asked for.
 */
export class PreviewSounds {
  private guns: { context: AudioContext; player: GunSoundPlayer } | null = null;
  private readonly hits = new TakeSheet(HIT_SHEET);
  private readonly skins: Record<SkinHitSoundId, TakeSheet<'body' | 'head'>> = { squash: new TakeSheet(SKIN_HIT_SHEETS.squash) };
  private readonly knife = new KnifeSounds();
  private readonly fists = new MeleeSounds();
  /** Counts what was asked for: the newest is heard, whatever comes late. */
  private asked = 0;

  constructor(private readonly menu: MenuSounds) {}

  /** One pull of the trigger, with the sounds in `dir` if it wears a collection. `began` is called as it is heard. */
  shoot(id: WeaponId, dir: string | null, began: () => void): void {
    this.play('gun', (context, output) => {
      if (this.guns?.context !== context) this.guns = { context, player: new GunSoundPlayer(context, output) };
      return this.guns.player.preload(id, dir);
    }, () => {
      const player = this.guns!.player;
      player.stopAll();
      player.setLook(id, dir);
      const { shots } = getTriedShots(id);
      // Asked for at once, the player keeps them apart itself.
      for (let shot = 0; shot < shots; shot += 1) player.playShot(id);
      began();
    });
  }

  /** What one hears when a bullet of it hits somebody. Without the file of a skin it is the common one. */
  hit(kind: 'body' | 'head', skin: SkinHitSoundId | null): void {
    let sheet = skin ? this.skins[skin] : this.hits;
    this.play('hit', async (context) => {
      if (await sheet.load(context)) return;
      sheet = this.hits;
      await sheet.load(context);
    }, (context, output) => sheet.play(context, output, kind));
  }

  /** A knife in the air, or in somebody. */
  blade(look: MeleeLookId, what: 'strike' | 'hit'): void {
    this.play('hit', (context) => this.knife.load(context, look), (context, output) => {
      if (what === 'strike') this.knife.strike(context, output, 'slash', KNIFE_LANDS_S.slash);
      else this.knife.land(context, output, 'cut');
    });
  }

  /** What his hand does with a knife. One that is not loaded yet is left out, or it would come late. */
  handle({ sound, level = 1 }: Readonly<KnifeCue>): void {
    this.menu.preview('hit', (context, output) => this.knife.hand(context, output, sound, level));
  }

  /** Before a trick, so that its first sound is heard. */
  readyKnife(look: MeleeLookId): void {
    this.menu.preview('hit', (context) => void this.knife.load(context, look));
  }

  fist(weight: PunchWeight): void {
    this.play('hit', (context) => this.fists.load(context), (context, output) => this.fists.land(context, output, 'body', weight));
  }

  private play(
    bus: PreviewBus,
    load: (context: AudioContext, output: AudioNode) => Promise<unknown>,
    sound: (context: AudioContext, output: AudioNode) => void,
  ): void {
    const mine = ++this.asked;
    this.menu.preview(bus, (context, output) => {
      // The context may have gone to rest while it loaded.
      void load(context, output).then(() => mine === this.asked && this.menu.preview(bus, sound));
    });
  }
}
