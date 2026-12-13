/**
 * Anonymous play counts for the game's owner: how long, which stages, how
 * smoothly. Only in builds made with a stats address (`npm run deploy`), and
 * never when a grown-up has switched it off. See protocol.ts for everything
 * that can be sent.
 */
import { BROWSERS, LIMITS, PLACES, isId, tidyError, type Batch, type Browser, type DeviceKind, type ErrorEvent, type Place, type StageEvent, type StatEvent, type Visit } from './protocol';

/** Where counts go; empty in ordinary builds, and then nothing is counted at all. */
export const STATS_URL: string = import.meta.env.VITE_STATS_URL ?? '';

const KEY = 'tilly.stats';
/** A device that still has to be forgotten by the server (it was offline when stats were switched off). */
const FORGET_KEY = 'tilly.stats.forget';
const TICK_SEC = 5;
const SEND_EVERY_SEC = 120;
/** Soon after opening: whatever is left from last time. */
const FIRST_SEND_MS = 15_000;
/** No touch for this long: nobody is playing, stop counting. */
const IDLE_MS = 2 * 60_000;
/** Away for this long: coming back is a new visit. */
const NEW_VISIT_MS = 30 * 60_000;
const KEEP_VISITS = 20;
const KEEP_EVENTS = 200;
const MAX_ERRORS = 5;

export interface StatsEnv {
  url: string;
  now(): number;
  uuid(): string;
  store: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  /** Send; resolves to whether the server has it (or will never want it), so it needn't be sent again. */
  post(url: string, body: string): Promise<boolean>;
  kind: DeviceKind;
  browser: Browser;
  version: string;
}

interface Saved {
  device: string;
  /** The last moment of the newest visit, and its next event number: opened again soon, it goes on. */
  seen: number;
  seq: number;
  visits: { visit: Visit; events: StatEvent[] }[];
}

export class Stats {
  /** What the child is doing and how smoothly it runs; set once the app is up. */
  place: () => Place = () => 'menu';
  fps: () => number = () => 0;

  private device = '';
  private visit: Visit | null = null;
  private events: StatEvent[] = [];
  private older: Saved['visits'] = [];
  private seq = 0;
  private lastTouch = 0;
  private lastSeen = 0;
  private sinceSent = 0;
  private changed = false;
  private sending = false;
  private sendingNow: Promise<void> = Promise.resolve();
  private errors = new Set<string>();
  private fpsSum = 0;
  private fpsCount = 0;
  private attempt: { stage: string; hint: boolean; sec: number } | null = null;

  constructor(
    private readonly env: StatsEnv,
    private on: boolean,
  ) {
    if (this.active) this.begin();
    if (env.url) void this.sendForget();
  }

  private get active(): boolean {
    return this.on && !!this.env.url;
  }

  /** The grown-ups' switch. Off also deletes what was sent before. */
  setOn(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (!this.env.url) return;
    if (on) {
      this.begin();
      return;
    }
    const device = this.device;
    this.device = '';
    this.visit = null;
    this.events = [];
    this.older = [];
    this.attempt = null;
    this.remove(KEY);
    if (device) {
      this.write(FORGET_KEY, device);
      // After anything still on its way, or that would arrive last and be kept.
      void this.sendingNow.then(() => this.sendForget());
    }
  }

  private begin(): void {
    const saved = this.load();
    this.device = saved?.device ?? this.env.uuid();
    this.older = saved?.visits ?? [];
    this.lastTouch = this.lastSeen = this.env.now();
    const last = this.older.at(-1);
    if (saved && last && last.visit.version === this.env.version && Math.abs(this.lastSeen - saved.seen) < NEW_VISIT_MS) {
      // Closed and opened again (or reloaded): still the same visit.
      this.older.pop();
      this.visit = last.visit;
      this.events = last.events;
      this.seq = saved.seq;
      this.changed = true;
    } else this.newVisit(!saved);
  }

  private newVisit(fresh: boolean): void {
    if (this.visit) this.older.push({ visit: this.visit, events: this.events });
    this.older = this.older.slice(-KEEP_VISITS);
    this.events = [];
    this.seq = 0;
    this.errors.clear();
    this.fpsSum = this.fpsCount = 0;
    this.visit = {
      id: this.env.uuid(),
      at: this.env.now(),
      fresh,
      kind: this.env.kind,
      browser: this.env.browser,
      version: this.env.version,
      sec: { menu: 0, free: 0, adventure: 0, daily: 0 },
      fps: 0,
    };
    this.changed = true;
    this.save();
  }

  /** The child touched something. */
  touched(): void {
    this.lastTouch = this.env.now();
  }

  /** Every few seconds while the page can be seen. */
  tick(): void {
    if (!this.active || !this.visit) return;
    const now = this.env.now();
    const gap = now - this.lastSeen;
    this.lastSeen = now;
    if (gap > NEW_VISIT_MS) {
      this.newVisit(false);
      return;
    }
    if (now - this.lastTouch < IDLE_MS) {
      const place = this.place();
      const sec = Math.min(TICK_SEC * 2, Math.max(0, gap / 1000));
      this.visit.sec[place] += sec;
      if (this.attempt) this.attempt.sec += sec;
      this.changed = true;
      // The first moments are always slow: loading, and the first pictures.
      if (place !== 'menu' && this.visit.sec[place] > 10) {
        const fps = this.fps();
        if (fps > 0) {
          this.fpsSum += fps;
          this.fpsCount++;
          this.visit.fps = Math.round(this.fpsSum / this.fpsCount);
        }
      }
    }
    this.sinceSent += gap / 1000;
    if (this.sinceSent >= SEND_EVERY_SEC) void this.flush();
  }

  /** The page was hidden or closed: save, and send what there is. */
  hidden(): void {
    this.tick();
    this.save();
    void this.flush();
  }

  shown(): void {
    if (!this.active) return;
    if (this.env.now() - this.lastSeen > NEW_VISIT_MS) this.newVisit(false);
    // Time away doesn't count.
    this.lastSeen = this.env.now();
    this.touched();
    void this.sendForget();
  }

  // ---------- Stages ----------

  /** "Start again" in the middle of a stage is still the same try. */
  stageStart(stage: string): void {
    if (!this.active || this.attempt?.stage === stage) return;
    this.stageLeft();
    this.attempt = { stage, hint: false, sec: 0 };
    this.stage('start', 0);
  }

  stageHint(): void {
    if (this.attempt) this.attempt.hint = true;
  }

  stageDone(stars: number): void {
    this.tickNow();
    this.stage('done', stars);
    this.attempt = null;
  }

  stageLeft(): void {
    this.tickNow();
    this.stage('quit', 0);
    this.attempt = null;
  }

  private tickNow(): void {
    if (this.attempt) this.tick();
  }

  private stage(how: StageEvent['how'], stars: number): void {
    const a = this.attempt;
    if (a) this.add({ kind: 'stage', seq: this.seq++, at: this.env.now(), stage: a.stage, how, hint: a.hint, stars, sec: Math.round(a.sec) });
  }

  /** Something went wrong in the code. The same problem counts once a visit. */
  error(message: string): void {
    if (!this.active || this.errors.size >= MAX_ERRORS) return;
    const m = tidyError(message);
    if (!m || this.errors.has(m)) return;
    this.errors.add(m);
    const e: ErrorEvent = { kind: 'error', seq: this.seq++, at: this.env.now(), message: m };
    this.add(e);
  }

  private add(e: StatEvent): void {
    if (!this.active) return;
    this.events.push(e);
    if (this.events.length > KEEP_EVENTS) this.events.shift();
    this.changed = true;
    this.save();
  }

  // ---------- Sending ----------

  /** Send what is waiting: earlier visits (played with no internet) first. */
  flush(): Promise<void> {
    this.sinceSent = 0;
    if (this.active && !this.sending) this.sendingNow = this.sendAll();
    return this.sendingNow;
  }

  private async sendAll(): Promise<void> {
    this.sending = true;
    try {
      while (this.older[0]) {
        const o = this.older[0];
        if (!(await this.post(o.visit, o.events))) return;
        if (!o.events.length) this.older = this.older.filter((x) => x !== o);
      }
      const v = this.visit;
      const events = this.events;
      while (v && v === this.visit && this.active && (this.changed || events.length)) {
        this.changed = false;
        if (!(await this.post(v, events))) {
          this.changed = true;
          return;
        }
      }
    } finally {
      this.sending = false;
      this.save();
    }
  }

  private async post(visit: Visit, events: StatEvent[]): Promise<boolean> {
    const sent = events.slice(0, LIMITS.events);
    const batch: Batch = { device: this.device, now: this.env.now(), visit, events: sent };
    if (!(await this.env.post(this.env.url, JSON.stringify(batch)))) return false;
    // Only what was sent: more may have happened meanwhile.
    for (const e of sent) {
      const i = events.indexOf(e);
      if (i >= 0) events.splice(i, 1);
    }
    return this.active;
  }

  private async sendForget(): Promise<void> {
    const device = this.read(FORGET_KEY);
    if (!device) return;
    if (await this.env.post(this.env.url.replace(/stats$/, 'forget'), JSON.stringify({ device }))) this.remove(FORGET_KEY);
  }

  // ---------- Kept on the device until sent ----------

  private save(): void {
    if (!this.active || !this.visit) return;
    const s: Saved = { device: this.device, seen: this.lastSeen, seq: this.seq, visits: [...this.older, { visit: this.visit, events: this.events }] };
    this.write(KEY, JSON.stringify(s));
  }

  private load(): Saved | null {
    try {
      const v = JSON.parse(this.read(KEY) ?? 'null') as Saved | null;
      if (!v || !isId(v.device) || !Array.isArray(v.visits) || typeof v.seen !== 'number' || typeof v.seq !== 'number') return null;
      return { device: v.device, seen: v.seen, seq: v.seq, visits: v.visits.filter((x) => isId(x?.visit?.id) && PLACES.every((p) => typeof x.visit.sec?.[p] === 'number') && Array.isArray(x.events)) };
    } catch {
      return null;
    }
  }

  private read(k: string): string | null {
    try {
      return this.env.store.getItem(k);
    } catch {
      return null;
    }
  }

  private write(k: string, v: string): void {
    try {
      this.env.store.setItem(k, v);
    } catch {
      /* storage unavailable */
    }
  }

  private remove(k: string): void {
    try {
      this.env.store.removeItem(k);
    } catch {
      /* storage unavailable */
    }
  }
}

export function deviceKind(ua: string, touchPoints: number): DeviceKind {
  // iPads say they are Macs, but Macs have no touch screen.
  if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1) || (/Android/.test(ua) && !/Mobile/.test(ua))) return 'tablet';
  return /Mobi|iPhone|iPod|Android/i.test(ua) ? 'phone' : 'computer';
}

export function browserOf(ua: string): Browser {
  const known: [RegExp, Browser][] = [
    [/Edg/, 'edge'],
    [/SamsungBrowser/, 'samsung'],
    [/OPR|Opera/, 'opera'],
    [/Firefox|FxiOS/, 'firefox'],
    [/Chrome|CriOS/, 'chrome'],
    [/Safari/, 'safari'],
  ];
  return known.find(([re]) => re.test(ua))?.[1] ?? (BROWSERS[BROWSERS.length - 1] as Browser);
}

/** The real thing, listening to the page. */
export function startStats(on: boolean): Stats {
  const stats = new Stats(
    {
      url: STATS_URL,
      now: () => Date.now(),
      uuid: () => crypto.randomUUID(),
      store: {
        getItem: (k) => localStorage.getItem(k),
        setItem: (k, v) => localStorage.setItem(k, v),
        removeItem: (k) => localStorage.removeItem(k),
      },
      // Plain text, so a game hosted elsewhere needs no extra permission request first.
      post: (url, body) =>
        fetch(url, { method: 'POST', body, keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer', headers: { 'content-type': 'text/plain' } }).then(
          // Refused as wrong: sending it again won't help.
          (r) => r.ok || r.status === 400,
          () => false,
        ),
      kind: deviceKind(navigator.userAgent, navigator.maxTouchPoints),
      browser: browserOf(navigator.userAgent),
      version: import.meta.env.VITE_VERSION ?? 'dev',
    },
    on,
  );
  if (!STATS_URL) return stats;
  for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => stats.touched(), { capture: true, passive: true });
  window.setInterval(() => {
    if (!document.hidden) stats.tick();
  }, TICK_SEC * 1000);
  window.setTimeout(() => void stats.flush(), FIRST_SEND_MS);
  document.addEventListener('visibilitychange', () => (document.hidden ? stats.hidden() : stats.shown()));
  window.addEventListener('pagehide', () => stats.hidden());
  window.addEventListener('error', (e) => {
    // Only this app's own code, not a browser add-on's.
    if (!e.filename?.startsWith(location.origin) || /ResizeObserver/.test(e.message)) return;
    stats.error(`${e.message} (${e.filename}:${e.lineno}:${e.colno})`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason as unknown;
    stats.error(r instanceof Error ? describe(r) : `Promise: ${String(r)}`);
  });
  return stats;
}

/** An error with the place in the code it came from. */
export function describe(e: Error): string {
  const at = e.stack?.split('\n').find((l) => /:\d+:\d+/.test(l))?.trim() ?? '';
  return `${e.name}: ${e.message} ${at}`;
}
