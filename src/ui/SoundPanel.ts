import type { Settings } from '../storage/settings';

/**
 * Small pop-over for sound & vibration: on/off, volume, quiet bedtime mode.
 * (The full settings screen with child lock comes with the settings phase.)
 */
export class SoundPanel {
  readonly el: HTMLDivElement;
  private readonly sound: HTMLInputElement;
  private readonly volume: HTMLInputElement;
  private readonly bedtime: HTMLInputElement;
  private readonly vibration: HTMLInputElement;
  private open = false;

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private readonly onChange: (s: Settings) => void,
    vibrationSupported: boolean,
  ) {
    const el = document.createElement('div');
    el.className = 'sound-panel';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Sound settings');
    el.innerHTML = `
      <label class="sp-row"><span>🔊 Sound</span><input type="checkbox" data-k="sound" role="switch"></label>
      <label class="sp-row sp-vol"><span>Volume</span><input type="range" min="0" max="100" step="1" data-k="volume"></label>
      <label class="sp-row"><span>🌙 Bedtime (quiet)</span><input type="checkbox" data-k="bedtime" role="switch"></label>
      <label class="sp-row" ${vibrationSupported ? '' : 'hidden'}><span>📳 Vibration</span><input type="checkbox" data-k="vibration" role="switch"></label>`;
    const q = (k: string): HTMLInputElement => {
      const i = el.querySelector<HTMLInputElement>(`input[data-k="${k}"]`);
      if (!i) throw new Error(`sound panel: missing ${k}`);
      return i;
    };
    this.sound = q('sound');
    this.volume = q('volume');
    this.bedtime = q('bedtime');
    this.vibration = q('vibration');
    const changed = (): void => {
      this.settings = {
        sound: this.sound.checked,
        volume: Number(this.volume.value) / 100,
        bedtime: this.bedtime.checked,
        vibration: this.vibration.checked,
      };
      this.volume.disabled = !this.settings.sound;
      this.onChange(this.settings);
    };
    for (const i of [this.sound, this.volume, this.bedtime, this.vibration]) i.addEventListener('input', changed);
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.appendChild(el);
    this.el = el;
    this.sync();
    // Tapping anywhere else closes it.
    window.addEventListener('pointerdown', (e) => {
      if (!this.open) return;
      const t = e.target;
      if (t instanceof Node && (el.contains(t) || (t instanceof Element && t.closest('[data-id="sound"]')))) return;
      this.setOpen(false);
    }, true);
  }

  private sync(): void {
    this.sound.checked = this.settings.sound;
    this.volume.value = String(Math.round(this.settings.volume * 100));
    this.volume.disabled = !this.settings.sound;
    this.bedtime.checked = this.settings.bedtime;
    this.vibration.checked = this.settings.vibration;
  }

  get isOpen(): boolean {
    return this.open;
  }

  setOpen(on: boolean): void {
    this.open = on;
    this.el.classList.toggle('open', on);
  }
}
