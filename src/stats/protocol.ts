/**
 * What the game tells the stats server, and nothing else: the server throws away
 * anything that doesn't look exactly like this. No names, ages, places or typed
 * text, and nothing a child built. Shared by the game, the server and the tests.
 */
export type DeviceKind = 'phone' | 'tablet' | 'computer';
export type Browser = 'chrome' | 'safari' | 'firefox' | 'edge' | 'samsung' | 'opera' | 'other';
/** Where the child is in the app. */
export type Place = 'menu' | 'free' | 'adventure' | 'daily';

export const KINDS: readonly DeviceKind[] = ['phone', 'tablet', 'computer'];
export const BROWSERS: readonly Browser[] = ['chrome', 'safari', 'firefox', 'edge', 'samsung', 'opera', 'other'];
export const PLACES: readonly Place[] = ['menu', 'free', 'adventure', 'daily'];

/** A stage was begun, finished, or left before the end. */
export interface StageEvent {
  kind: 'stage';
  seq: number;
  at: number;
  stage: string;
  how: 'start' | 'done' | 'quit';
  hint: boolean;
  stars: number;
  sec: number;
}

export interface ErrorEvent {
  kind: 'error';
  seq: number;
  at: number;
  message: string;
}

export type StatEvent = StageEvent | ErrorEvent;

/** One visit so far. The totals only ever grow, so sending it twice changes nothing. */
export interface Visit {
  id: string;
  at: number;
  /** The first visit of this device. */
  fresh: boolean;
  kind: DeviceKind;
  browser: Browser;
  version: string;
  sec: Record<Place, number>;
  /** Average frames a second while playing; 0 = not measured. */
  fps: number;
}

export interface Batch {
  /** A random number made up by the device. It says nothing about who is playing. */
  device: string;
  /** The device's clock when this was sent, so a wrong clock can be put right. */
  now: number;
  visit: Visit;
  events: StatEvent[];
}

export const LIMITS = { bytes: 16_000, events: 50, message: 200, daySec: 86_400 } as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STAGE = /^[a-z][a-z0-9-]{0,40}$/;

export const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const num = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const time = (v: unknown): v is number => num(v, 0, 8e15);

function parseEvent(v: unknown): StatEvent | null {
  if (!obj(v) || !num(v.seq, 0, 1e6) || !time(v.at)) return null;
  const seq = Math.floor(v.seq);
  if (v.kind === 'stage') {
    if (typeof v.stage !== 'string' || !STAGE.test(v.stage)) return null;
    if (v.how !== 'start' && v.how !== 'done' && v.how !== 'quit') return null;
    if (typeof v.hint !== 'boolean' || !num(v.stars, 0, 3) || !num(v.sec, 0, LIMITS.daySec)) return null;
    return { kind: 'stage', seq, at: v.at, stage: v.stage, how: v.how, hint: v.hint, stars: Math.round(v.stars), sec: Math.round(v.sec) };
  }
  if (v.kind === 'error' && typeof v.message === 'string') return { kind: 'error', seq, at: v.at, message: tidyError(v.message) };
  return null;
}

/** A batch with only the known fields, or null if it isn't one. */
export function parseBatch(v: unknown): Batch | null {
  if (!obj(v) || !isId(v.device) || !time(v.now) || !obj(v.visit) || !Array.isArray(v.events) || v.events.length > LIMITS.events) return null;
  const w = v.visit;
  const s = w.sec;
  if (!isId(w.id) || !time(w.at) || typeof w.fresh !== 'boolean' || !obj(s) || !num(w.fps, 0, 1000)) return null;
  if (!KINDS.includes(w.kind as DeviceKind) || !BROWSERS.includes(w.browser as Browser)) return null;
  if (typeof w.version !== 'string' || !/^[\w.+-]{1,40}$/.test(w.version)) return null;
  const sec = {} as Record<Place, number>;
  for (const p of PLACES) {
    const n = s[p];
    if (!num(n, 0, 7 * LIMITS.daySec)) return null;
    sec[p] = Math.round(n);
  }
  const events = v.events.map(parseEvent);
  if (events.some((e) => !e)) return null;
  return {
    device: v.device,
    now: v.now,
    visit: { id: w.id, at: w.at, fresh: w.fresh, kind: w.kind as DeviceKind, browser: w.browser as Browser, version: w.version, sec, fps: Math.round(w.fps) },
    events: events as StatEvent[],
  };
}

/** An error message without web addresses, e-mail addresses or long numbers, and not too long. */
export function tidyError(m: string): string {
  return m
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s)'"]*\/([^\s/)'"?#]*)[^\s)'":]*/gi, '$1')
    .replace(/\S+@\S+/g, '…')
    .replace(/\d{6,}/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LIMITS.message);
}
