import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { gaveUp, hardest, minutes, niceTop, type StageRow } from '../src/admin/numbers';
import { parseBatch, tidyError, type Batch } from '../src/stats/protocol';
import type { Report } from '../src/stats/report';
import { Stats, browserOf, deviceKind, type StatsEnv } from '../src/stats/Stats';
import type { Database, Statement } from '../server/db';
import { handle, type Env } from '../server/worker';
import { prune, report } from '../server/store';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 13, 12);
const HOME = 'https://tilly.test';
const PASSWORD = 'a test password';

/** Cloudflare's database, played by Node's own SQLite. */
function database(): Database {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../server/migrations/0001_stats.sql', import.meta.url), 'utf8'));
  const prepare = (sql: string, values: (string | number | null)[] = []): Statement => ({
    bind: (...v) => prepare(sql, v),
    all: <T>() => Promise.resolve({ results: db.prepare(sql).all(...values) as T[] }),
  });
  return { prepare, batch: async <T>(list: Statement[]) => { const out: { results: T[] }[] = []; for (const s of list) out.push(await s.all<T>()); return out; } };
}

let env: Env;
let clock: number;
beforeEach(() => {
  env = { DB: database(), ADMIN_PASSWORD: PASSWORD };
  clock = NOW;
});

const call = (path: string, body?: unknown, headers: Record<string, string> = { origin: HOME }): Promise<Response> =>
  handle(new Request(HOME + path, body === undefined ? { headers } : { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env, clock);

/** A device playing the game against the real server code. */
function device(): { stats: Stats; store: Map<string, string>; play(sec: number, place?: 'menu' | 'free' | 'adventure' | 'daily'): void; online: boolean; sent: string[]; open(): Stats } {
  const store = new Map<string, string>();
  const d = {
    store,
    online: true,
    sent: [] as string[],
    stats: null as unknown as Stats,
    open(): Stats {
      const e: StatsEnv = {
        url: '/api/stats',
        now: () => clock,
        uuid: () => crypto.randomUUID(),
        store: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
        post: async (url, body) => {
          if (!d.online) return false;
          d.sent.push(body);
          const r = await call(url, body);
          return r.ok || r.status === 400;
        },
        kind: 'phone',
        browser: 'chrome',
        version: 'test',
      };
      d.stats = new Stats(e, true);
      return d.stats;
    },
    play(sec: number, place: 'menu' | 'free' | 'adventure' | 'daily' = 'adventure'): void {
      d.stats.place = () => place;
      for (let s = 0; s < sec; s += 5) {
        clock += 5000;
        d.stats.touched();
        d.stats.tick();
      }
    },
  };
  d.open();
  return d;
}
const look = (days = 7, offset = 0): Promise<Report> => report(env.DB, days, offset, clock);
const stage = (r: Report, id: string): StageRow => r.stages.find((s) => s.stage === id) as StageRow;

describe('counting play', () => {
  it('counts time, stages, hints and stars', async () => {
    const d = device();
    d.play(30, 'free');
    d.stats.stageStart('shadow-1');
    d.play(40);
    d.stats.stageHint();
    d.stats.stageDone(2);
    d.stats.stageStart('shadow-2');
    d.play(20);
    d.stats.stageLeft();
    await d.stats.flush();
    const r = await look();
    expect(r.totals).toMatchObject({ devices: 1, fresh: 1, visits: 1, sec: { free: 30, adventure: 60, menu: 0, daily: 0 } });
    expect(stage(r, 'shadow-1')).toMatchObject({ starts: 1, done: 1, hints: 1, stars: 2, sec: 40 });
    expect(gaveUp(stage(r, 'shadow-2'))).toBe(1);
  });

  it('calls it one try when a stage is started again in the middle, and a new one after finishing', async () => {
    const d = device();
    d.stats.stageStart('shadow-1');
    d.stats.stageStart('shadow-1');
    d.stats.stageDone(3);
    d.stats.stageStart('shadow-1');
    await d.stats.flush();
    expect(stage(await look(), 'shadow-1')).toMatchObject({ starts: 2, done: 1 });
  });

  it('stops counting when nobody touches anything', async () => {
    const d = device();
    d.play(10);
    for (let i = 0; i < 120; i++) {
      clock += 5000;
      d.stats.tick();
    }
    await d.stats.flush();
    expect((await look()).totals.sec.adventure).toBeLessThanOrEqual(130);
  });

  it('counts coming back as a new visit of the same player', async () => {
    const d = device();
    d.play(10);
    d.stats.hidden();
    clock += 2 * DAY;
    d.stats.shown();
    d.play(10);
    await d.stats.flush();
    clock += 3_600_000;
    d.open();
    d.play(10);
    await d.stats.flush();
    const r = await look();
    expect(r.totals).toMatchObject({ devices: 1, fresh: 1, visits: 3 });
    expect(r.daily.map((x) => x.devices)).toEqual([0, 0, 0, 0, 1, 0, 1]);
    expect(r.daily.at(-1)).toMatchObject({ day: '2026-12-15', fresh: 0, visits: 2 });
  });

  it('goes on with the same visit after a reload', async () => {
    const d = device();
    d.stats.stageStart('shadow-1');
    d.play(10);
    d.stats.hidden();
    await d.stats.flush();
    clock += 60_000;
    d.open();
    d.stats.stageStart('shadow-1');
    d.play(10);
    d.stats.stageDone(3);
    await d.stats.flush();
    const r = await look();
    expect(r.totals).toMatchObject({ visits: 1, sec: { adventure: 20 } });
    expect(stage(r, 'shadow-1')).toMatchObject({ starts: 2, done: 1 });
  });

  it('keeps what was played offline and sends it later, on the right day, once', async () => {
    const d = device();
    d.online = false;
    d.stats.stageStart('shadow-1');
    d.play(20);
    d.stats.stageDone(3);
    d.stats.hidden();
    clock += 3 * DAY;
    d.open();
    d.online = true;
    await d.stats.flush();
    // The same message arriving again changes nothing.
    for (const s of d.sent) expect((await call('/api/stats', s)).status).toBe(204);
    const r = await look();
    expect(r.totals).toMatchObject({ devices: 1, visits: 2 });
    expect(stage(r, 'shadow-1')).toMatchObject({ starts: 1, done: 1 });
    expect(r.daily.map((x) => x.visits)).toEqual([0, 0, 0, 1, 0, 0, 1]);
  });

  it('sends more events than fit in one message', async () => {
    const d = device();
    d.online = false;
    for (let i = 0; i < 70; i++) {
      d.stats.stageStart('shadow-1');
      d.stats.stageDone(1);
    }
    d.online = true;
    await d.stats.flush();
    expect(stage(await look(), 'shadow-1').done).toBe(70);
  });

  it('groups every daily puzzle together', async () => {
    const d = device();
    d.stats.stageStart('daily-2026-12-12');
    d.stats.stageDone(1);
    d.stats.stageStart('daily-2026-12-13');
    d.stats.stageDone(3);
    await d.stats.flush();
    expect(stage(await look(), 'daily')).toMatchObject({ starts: 2, done: 2, stars: 2 });
  });

  it('reports each problem once a visit, and slow devices', async () => {
    const d = device();
    d.stats.fps = () => 14;
    d.play(40);
    d.stats.error('TypeError: x (https://tilly.test/assets/index-abc.js:1:22)');
    d.stats.error('TypeError: x (https://tilly.test/assets/index-abc.js:1:22)');
    await d.stats.flush();
    const r = await look();
    expect(r.errors).toMatchObject([{ message: 'TypeError: x (index-abc.js:1:22)', times: 1, devices: 1 }]);
    expect(r.devices).toMatchObject([{ kind: 'phone', browser: 'chrome', fps: 14, slow: 1, measured: 1 }]);
  });
});

describe('the off switch', () => {
  it('stops counting and deletes what was sent, even if it was offline then', async () => {
    const d = device();
    const other = device();
    other.play(10);
    await other.stats.flush();
    d.play(20);
    d.stats.error('oops');
    await d.stats.flush();
    expect((await look()).totals.devices).toBe(2);
    d.online = false;
    d.stats.setOn(false);
    d.play(60);
    d.stats.stageStart('shadow-1');
    await d.stats.flush();
    expect((await look()).totals.devices).toBe(2);
    d.online = true;
    // Opened again with the switch still off.
    const body = d.store.get('tilly.stats.forget') as string;
    expect((await call('/api/forget', { device: body })).status).toBe(204);
    const r = await look();
    expect(r.totals.devices).toBe(1);
    expect(r.errors).toEqual([]);
    expect(d.store.has('tilly.stats')).toBe(false);
  });

  it('waits for what is still being sent before asking to be forgotten', async () => {
    const d = device();
    d.play(20);
    const sending = d.stats.flush();
    d.stats.setOn(false);
    await sending;
    await new Promise((r) => setTimeout(r, 20));
    expect((await look()).totals.devices).toBe(0);
    expect(d.store.size).toBe(0);
  });

  it('does nothing at all in a build without a server', () => {
    const store = new Map<string, string>();
    const s = new Stats(
      { url: '', now: () => clock, uuid: () => crypto.randomUUID(), store: { getItem: () => null, setItem: (k, v) => void store.set(k, v), removeItem: () => undefined }, post: () => Promise.reject(new Error('sent')), kind: 'phone', browser: 'chrome', version: 'x' },
      true,
    );
    s.stageStart('shadow-1');
    s.error('x');
    s.hidden();
    expect(store.size).toBe(0);
  });
});

describe('the server', () => {
  const good = (): Batch => ({
    device: crypto.randomUUID(),
    now: NOW,
    visit: { id: crypto.randomUUID(), at: NOW, fresh: true, kind: 'phone', browser: 'chrome', version: 'x', sec: { menu: 1, free: 2, adventure: 3, daily: 4 }, fps: 60 },
    events: [],
  });

  it('keeps only known fields', () => {
    const b = { ...good(), name: 'Sam' };
    Object.assign(b.visit, { email: 'a@b.c' });
    expect(JSON.stringify(parseBatch(b))).not.toMatch(/Sam|a@b/);
  });

  it('refuses anything else', async () => {
    const bad: unknown[] = [null, 'x', {}, { ...good(), device: 'me' }, { ...good(), visit: { ...good().visit, kind: 'fridge' } }, { ...good(), visit: { ...good().visit, sec: { menu: -1 } } }, { ...good(), events: [{ kind: 'stage', seq: 1, at: 1, stage: "x'; DROP", how: 'done', hint: true, stars: 1, sec: 1 }] }, 'x'.repeat(20_000)];
    for (const b of bad) expect((await call('/api/stats', b as object)).status).toBe(400);
    expect((await call('/api/stats', good(), {})).status).toBe(403);
    expect((await call('/api/stats', good(), { origin: 'https://elsewhere.test' })).status).toBe(403);
    expect((await call('/api/stats')).status).toBe(405);
    expect((await look()).totals.visits).toBe(0);
  });

  it('takes counts from a game hosted elsewhere only when told to', async () => {
    env.GAME_ORIGINS = 'https://play.test, https://two.test';
    const r = await call('/api/stats', good(), { origin: 'https://two.test' });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe('https://two.test');
  });

  it("won't let one device add to another's visit", async () => {
    const a = good();
    await call('/api/stats', a);
    const b = { ...a, device: crypto.randomUUID(), visit: { ...a.visit, sec: { menu: 9999, free: 0, adventure: 0, daily: 0 } }, events: [{ kind: 'error' as const, seq: 1, at: NOW, message: 'fake' }] };
    await call('/api/stats', b);
    const r = await look();
    expect(r.totals.sec.menu).toBe(1);
    expect(r.errors).toEqual([]);
  });

  it('puts a wrong device clock right', async () => {
    const b = good();
    b.now += 400 * DAY;
    b.visit.at = b.now - DAY;
    await call('/api/stats', b);
    expect((await look(2)).daily.map((d) => d.visits)).toEqual([1, 0]);
  });

  it("uses the admin's own days", async () => {
    clock = Date.UTC(2026, 11, 13, 20);
    const b = good();
    b.now = b.visit.at = clock;
    await call('/api/stats', b);
    expect((await look(2)).daily.at(-1)).toMatchObject({ day: '2026-12-13', visits: 1 });
    expect((await look(2, 330)).daily.at(-1)).toMatchObject({ day: '2026-12-14', visits: 1 });
  });

  it('deletes what is older than 90 days', async () => {
    const b = good();
    b.events = [{ kind: 'stage', seq: 0, at: NOW, stage: 'shadow-1', how: 'done', hint: false, stars: 3, sec: 5 }];
    await call('/api/stats', b);
    await prune(env.DB, NOW + 89 * DAY);
    expect((await report(env.DB, 90, 0, NOW + 89 * DAY)).totals.visits).toBe(1);
    await prune(env.DB, NOW + 91 * DAY);
    for (const t of ['visits', 'stages']) expect((await env.DB.prepare(`SELECT * FROM ${t}`).all()).results).toEqual([]);
  });
});

describe('the admin login', () => {
  const login = (password: string, headers?: Record<string, string>): Promise<Response> => call('/api/admin/login', { password }, headers);
  const cookie = (r: Response): string => (r.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  it('lets only the right password in', async () => {
    expect((await call('/api/admin/report')).status).toBe(401);
    expect((await login('wrong')).status).toBe(401);
    expect((await login(PASSWORD, { origin: 'https://elsewhere.test' })).status).toBe(403);
    const r = await login(PASSWORD);
    expect(r.status).toBe(204);
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; Secure; SameSite=Strict/);
    expect((await call('/api/admin/report?days=30', undefined, { cookie: cookie(r) })).status).toBe(200);
  });

  it('ends after a while, and cannot be forged or stretched', async () => {
    const c = cookie(await login(PASSWORD));
    const [, until = '', mac = ''] = c.match(/=(\d+)\.(\w+)/) ?? [];
    const get = async (v: string): Promise<number> => (await call('/api/admin/report', undefined, { cookie: v })).status;
    expect(await get(c.replace(until, String(Number(until) + 999)))).toBe(401);
    expect(await get(c.replace(mac, '0'.repeat(64)))).toBe(401);
    clock += 13 * 3_600_000;
    expect(await get(c)).toBe(401);
    clock = NOW;
    env.ADMIN_PASSWORD = 'another password';
    expect(await get(c)).toBe(401);
  });

  it('stays shut without a good password on the server', async () => {
    for (const p of [undefined, '', 'short']) {
      env.ADMIN_PASSWORD = p;
      expect((await login(p ?? '')).status).toBe(503);
    }
  });

  it('slows down guessing', async () => {
    env.LOGIN_LIMIT = { limit: () => Promise.resolve({ success: false }) };
    expect((await login(PASSWORD)).status).toBe(429);
  });
});

describe('small things', () => {
  it('knows the device and browser', () => {
    const ipad = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
    const pixel = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
    const tab = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Safari/537.36';
    expect([deviceKind(ipad, 5), browserOf(ipad)]).toEqual(['tablet', 'safari']);
    expect(deviceKind(ipad, 0)).toBe('computer');
    expect([deviceKind(pixel, 5), browserOf(pixel)]).toEqual(['phone', 'chrome']);
    expect([deviceKind(tab, 5), browserOf(tab)]).toEqual(['tablet', 'samsung']);
    expect(browserOf('Chrome/140 Safari/537 Edg/140')).toBe('edge');
  });

  it('cleans error messages', () => {
    expect(tidyError('Bad https://x.test/a/b.js?token=9#z:3:4 for me@x.test 123456789')).toBe('Bad b.js:3:4 for … …');
    expect(tidyError('x'.repeat(900)).length).toBe(200);
  });

  it('picks the stages where children get stuck', () => {
    const row = (stage: string, starts: number, done: number): StageRow => ({ stage, starts, done, devices: 1, hints: 0, stars: 0, sec: 0 });
    expect(hardest([row('easy', 20, 19), row('hard', 20, 5), row('few', 2, 0), row('mid', 10, 6)]).map((s) => s.stage)).toEqual(['hard', 'mid']);
  });

  it('writes numbers simply', () => {
    expect([minutes(42), minutes(150), minutes(3700)]).toEqual(['42 s', '3 min', '1 h 2 min']);
    expect([0, 3, 9, 13, 41, 100].map(niceTop)).toEqual([4, 4, 10, 20, 60, 100]);
  });
});
