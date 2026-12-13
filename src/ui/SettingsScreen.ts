import type { QualitySetting } from '../core/quality';
import { t, type Key } from '../text';
import { SCREEN_TIME_CHOICES, type Settings } from '../storage/settings';

export interface SettingsHost {
  /** Settings changed (already merged); apply and save. */
  onChange(s: Settings): void;
  quality(): QualitySetting;
  setQuality(q: QualitySetting): void;
  /** Ask the device for motion; resolves to whether shaking now works. */
  setShake(on: boolean): Promise<boolean>;
  replayTutorial(): void;
  resetStars(): void;
  /** This build sends anonymous play counts. */
  statsHere: boolean;
  /** The browser's own privacy setting keeps them off. */
  statsBlocked: boolean;
  vibrationSupported: boolean;
  shakeSupported: boolean;
}

const HOLD_MS = 1200;

/**
 * The grown-ups' settings sheet. Everything a parent might want, in one
 * place; children can't reach it by tapping (the gear needs a long press
 * while the child lock is on).
 */
export class SettingsScreen {
  readonly el: HTMLDivElement;
  private settings: Settings;

  constructor(
    parent: HTMLElement,
    settings: Settings,
    private readonly host: SettingsHost,
  ) {
    this.settings = { ...settings };
    const el = document.createElement('div');
    el.className = 'screen settings-screen';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('settings.title'));
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.appendChild(el);
    this.el = el;
  }

  get isOpen(): boolean {
    return this.el.classList.contains('open');
  }

  open(settings: Settings): void {
    this.settings = { ...settings };
    this.render();
    this.el.classList.add('open');
  }

  close(): void {
    this.el.classList.remove('open');
  }

  private set<K extends keyof Settings>(k: K, v: Settings[K]): void {
    this.settings = { ...this.settings, [k]: v };
    this.host.onChange(this.settings);
  }

  private render(): void {
    const s = this.settings;
    const sheet = document.createElement('div');
    sheet.className = 'settings-sheet';
    const head = document.createElement('div');
    head.className = 'settings-head';
    head.innerHTML = `<h2>⚙️ ${t('settings.title')}</h2>`;
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'settings-done';
    done.textContent = t('settings.close');
    done.addEventListener('click', () => this.close());
    head.appendChild(done);
    sheet.appendChild(head);

    const toggle = (k: 'sound' | 'bedtime' | 'vibration' | 'speech' | 'symbols' | 'childLock' | 'stats', icon: string, label: Key, hidden = false): void => {
      const row = this.row(icon, label, hidden);
      const i = document.createElement('input');
      i.type = 'checkbox';
      i.setAttribute('role', 'switch');
      i.checked = s[k];
      i.dataset.k = k;
      if (k === 'stats') i.disabled = this.host.statsBlocked;
      i.addEventListener('input', () => this.set(k, i.checked));
      row.appendChild(i);
      sheet.appendChild(row);
    };
    const choice = <V extends string | number>(icon: string, label: Key, values: readonly V[], current: V, name: (v: V) => string, pick: (v: V) => void): void => {
      const row = this.row(icon, label);
      const seg = document.createElement('div');
      seg.className = 'seg';
      for (const v of values) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = name(v);
        b.dataset.v = String(v);
        b.classList.toggle('on', v === current);
        b.addEventListener('click', () => {
          for (const o of seg.children) o.classList.toggle('on', o === b);
          pick(v);
        });
        seg.appendChild(b);
      }
      row.appendChild(seg);
      sheet.appendChild(row);
    };

    toggle('sound', '🔊', 'settings.sound');
    const volRow = this.row('🎚️', 'settings.volume');
    const vol = document.createElement('input');
    vol.type = 'range';
    vol.min = '0';
    vol.max = '100';
    vol.value = String(Math.round(s.volume * 100));
    vol.dataset.k = 'volume';
    vol.addEventListener('input', () => this.set('volume', Number(vol.value) / 100));
    volRow.appendChild(vol);
    sheet.appendChild(volRow);
    toggle('bedtime', '🌙', 'settings.bedtime');
    toggle('vibration', '📳', 'settings.vibration', !this.host.vibrationSupported);
    toggle('speech', '🗣️', 'settings.speech');

    // Shake asks the device for permission, so it is switched by the result.
    const shakeRow = this.row('🌋', 'settings.shake', !this.host.shakeSupported);
    const shake = document.createElement('input');
    shake.type = 'checkbox';
    shake.setAttribute('role', 'switch');
    shake.checked = s.shake;
    shake.dataset.k = 'shake';
    shake.addEventListener('input', () => {
      const want = shake.checked;
      void this.host.setShake(want).then((on) => {
        shake.checked = on;
        this.set('shake', on);
      });
    });
    shakeRow.appendChild(shake);
    sheet.appendChild(shakeRow);

    choice<QualitySetting>('✨', 'settings.quality', ['auto', 'low', 'high'], this.host.quality() === 'medium' ? 'high' : this.host.quality(), (v) => t(`settings.quality.${v as 'auto' | 'low' | 'high'}`), (v) =>
      this.host.setQuality(v),
    );
    toggle('symbols', '🔣', 'settings.symbols');
    toggle('childLock', '🔒', 'settings.childLock');
    choice<number>('⏰', 'settings.screenTime', SCREEN_TIME_CHOICES, s.screenTime, (v) => (v ? t('settings.minutes', { x: v }) : t('settings.off')), (v) =>
      this.set('screenTime', v),
    );

    toggle('stats', '📊', 'settings.stats', !this.host.statsHere);

    const actions = document.createElement('div');
    actions.className = 'settings-actions';
    const tut = document.createElement('button');
    tut.type = 'button';
    tut.className = 'settings-action';
    tut.textContent = `👋 ${t('settings.tutorial')}`;
    tut.addEventListener('click', () => {
      this.close();
      this.host.replayTutorial();
    });
    actions.append(tut, this.holdAction(`🗑️ ${t('settings.resetStars')}`, () => this.host.resetStars()));
    sheet.appendChild(actions);

    const note = document.createElement('p');
    note.className = 'settings-privacy';
    note.textContent = `🔐 ${t(this.host.statsHere ? 'settings.privacyStats' : 'settings.privacy')} `;
    if (this.host.statsHere) {
      const a = document.createElement('a');
      a.href = './privacy';
      a.target = '_blank';
      a.textContent = t('settings.privacyLink');
      note.appendChild(a);
    }
    sheet.appendChild(note);
    this.el.replaceChildren(sheet);
  }

  private row(icon: string, label: Key, hidden = false): HTMLLabelElement {
    const row = document.createElement('label');
    row.className = 'set-row';
    row.hidden = hidden;
    const span = document.createElement('span');
    span.textContent = `${icon} ${t(label)}`;
    row.appendChild(span);
    return row;
  }

  /** A button that only acts after being held. */
  private holdAction(text: string, run: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'settings-action danger';
    b.textContent = text;
    let timer = 0;
    const stop = (): void => {
      window.clearTimeout(timer);
      b.classList.remove('holding');
    };
    b.addEventListener('pointerdown', () => {
      b.classList.add('holding');
      timer = window.setTimeout(() => {
        stop();
        run();
        b.textContent = '✔';
      }, HOLD_MS);
    });
    b.addEventListener('pointerup', stop);
    b.addEventListener('pointerleave', stop);
    b.addEventListener('pointercancel', stop);
    return b;
  }
}
