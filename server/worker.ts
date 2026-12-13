/**
 * The stats server (a Cloudflare Worker). It serves the built game, takes the
 * anonymous counts the game sends, and gives totals to the admin page.
 * Internet addresses are never stored.
 */
import { LIMITS, isId, parseBatch } from '../src/stats/protocol';
import { KEEP_DAYS } from '../src/stats/report';
import { checkPassword, goneCookie, loggedIn, newCookie, ready } from './auth';
import type { Database } from './db';
import { forget, prune, report, save } from './store';

interface Limiter {
  limit(o: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  DB: Database;
  ASSETS?: { fetch(r: Request): Promise<Response> };
  /** Set with `npx wrangler secret put ADMIN_PASSWORD`. */
  ADMIN_PASSWORD?: string;
  /** Only if the game is hosted somewhere else: its address, e.g. https://example.com (several: separated by commas). */
  GAME_ORIGINS?: string;
  STATS_LIMIT?: Limiter;
  LOGIN_LIMIT?: Limiter;
}

const reply = (status: number, body: unknown = null, headers: Record<string, string> = {}): Response =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
  });

async function readJson(r: Request, max: number): Promise<unknown> {
  const text = await r.text();
  if (text.length > max) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function within(l: Limiter | undefined, r: Request): Promise<boolean> {
  return !l || (await l.limit({ key: r.headers.get('cf-connecting-ip') ?? 'local' })).success;
}

export async function handle(r: Request, env: Env, now = Date.now()): Promise<Response> {
  const url = new URL(r.url);
  const path = url.pathname;
  const origin = r.headers.get('origin');
  const own = origin === url.origin;

  if (path === '/api/stats' || path === '/api/forget') {
    if (r.method !== 'POST') return reply(405);
    const friends = (env.GAME_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
    if (!origin || (!own && !friends.includes(origin))) return reply(403);
    const cors: Record<string, string> = own ? {} : { 'access-control-allow-origin': origin, vary: 'origin' };
    if (!(await within(env.STATS_LIMIT, r))) return reply(429, null, cors);
    const body = await readJson(r, LIMITS.bytes);
    if (path === '/api/forget') {
      const device = (body as { device?: unknown } | null)?.device;
      if (!isId(device)) return reply(400, null, cors);
      await forget(env.DB, device);
      return reply(204, null, cors);
    }
    const batch = parseBatch(body);
    if (!batch) return reply(400, null, cors);
    await save(env.DB, batch, now);
    return reply(204, null, cors);
  }

  if (path.startsWith('/api/admin/')) {
    const password = env.ADMIN_PASSWORD;
    if (!ready(password)) return reply(503, { error: 'no-password' });
    if (path === '/api/admin/login' && r.method === 'POST') {
      if (!own) return reply(403);
      if (!(await within(env.LOGIN_LIMIT, r))) return reply(429, { error: 'wait' });
      const tried = (((await readJson(r, 1000)) ?? {}) as { password?: unknown }).password;
      if (typeof tried !== 'string' || !(await checkPassword(password, tried))) return reply(401, { error: 'wrong' });
      return reply(204, null, { 'set-cookie': await newCookie(password, now) });
    }
    if (path === '/api/admin/logout' && r.method === 'POST') return own ? reply(204, null, { 'set-cookie': goneCookie }) : reply(403);
    if (!(await loggedIn(password, r.headers.get('cookie'), now))) return reply(401, { error: 'login' });
    if (path === '/api/admin/report' && r.method === 'GET') {
      const whole = (k: string, lo: number, hi: number, or: number): number => {
        const v = Number(url.searchParams.get(k) ?? or);
        return Number.isInteger(v) ? Math.min(hi, Math.max(lo, v)) : or;
      };
      return reply(200, await report(env.DB, whole('days', 1, KEEP_DAYS, 7), whole('offset', -840, 840, 0), now));
    }
    return reply(404);
  }
  if (path.startsWith('/api/')) return reply(404);
  return env.ASSETS ? env.ASSETS.fetch(r) : reply(404);
}

export default {
  fetch: (r: Request, env: Env): Promise<Response> => handle(r, env),
  /** Every night (see wrangler.jsonc). */
  scheduled: (_: unknown, env: Env): Promise<void> => prune(env.DB, Date.now()),
};
