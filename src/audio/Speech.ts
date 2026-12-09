import { t, type Key } from '../text';
import type { ColorId } from '../tiles/palette';
import type { ShapeId } from '../tiles/shapes';

/** Says tile names aloud with the device's own voice (nothing is downloaded). */
export class Speech {
  enabled = true;
  private lastText = '';
  private lastAt = 0;

  get supported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  /** "Red square". Repeats of the same words within a moment are skipped. */
  sayTile(color: ColorId, shape: ShapeId): void {
    this.say(t('say.tile', { c: t(`color.${color}` as Key), s: t(`shape.${shape}` as Key) }));
  }

  say(text: string): void {
    if (!this.enabled || !this.supported) return;
    const now = performance.now();
    if (text === this.lastText && now - this.lastAt < 1500) return;
    this.lastText = text;
    this.lastAt = now;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').startsWith('en'));
    if (voice) u.voice = voice;
    u.rate = 0.9;
    u.pitch = 1.15;
    synth.speak(u);
  }
}

/** A gentle reminder after a set number of minutes of play (0 = off). */
export class BreakTimer {
  private minutes = 0;
  private played = 0;
  private shown = false;
  onDue: () => void = () => {};

  set(minutes: number): void {
    if (minutes !== this.minutes) this.shown = false;
    this.minutes = minutes;
  }

  /** Call every frame while the app is visible. */
  update(dt: number): void {
    this.played += dt;
    if (!this.minutes || this.shown || this.played < this.minutes * 60) return;
    this.shown = true;
    this.onDue();
  }
}
