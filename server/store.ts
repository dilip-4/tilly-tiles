import { PLACES, type Batch, type Browser, type DeviceKind, type Place } from '../src/stats/protocol';
import { KEEP_DAYS, SLOW_FPS, type Report } from '../src/stats/report';
import type { Database } from './db';

const DAY = 86_400_000;

/** Keep a batch. Safe to do twice: totals only go up, and events have numbers. */
export async function save(db: Database, b: Batch, now: number): Promise<void> {
  // Put a wrong device clock right; things played offline keep how long ago they were.
  const fix = (at: number): number => Math.round(now - Math.max(0, b.now - at));
  const oldest = now - KEEP_DAYS * DAY;
  const v = b.visit;
  if (fix(v.at) < oldest) return;
  const rows = b.events.map((e) => ({ ...e, at: fix(e.at) })).filter((e) => e.at >= oldest);
  const stages = rows.filter((e) => e.kind === 'stage');
  const errors = rows.filter((e) => e.kind === 'error');
  const list = [
    db
      .prepare(
        `INSERT INTO visits (id, device, at, fresh, kind, browser, version, menu, free, adventure, daily, fps)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET menu = max(menu, excluded.menu), free = max(free, excluded.free),
           adventure = max(adventure, excluded.adventure), daily = max(daily, excluded.daily),
           fps = CASE WHEN excluded.fps > 0 THEN excluded.fps ELSE fps END
         WHERE device = excluded.device`,
      )
      .bind(v.id, b.device, fix(v.at), v.fresh ? 1 : 0, v.kind, v.browser, v.version, v.sec.menu, v.sec.free, v.sec.adventure, v.sec.daily, v.fps),
  ];
  // Only into a visit of this same device.
  const mine = 'EXISTS (SELECT 1 FROM visits WHERE id = ? AND device = ?)';
  if (stages.length)
    list.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO stages (visit, seq, at, stage, how, hint, stars, sec)
           SELECT ?, value->>'seq', value->>'at', value->>'stage', value->>'how', value->>'hint', value->>'stars', value->>'sec'
           FROM json_each(?) WHERE ${mine}`,
        )
        .bind(v.id, JSON.stringify(stages), v.id, b.device),
    );
  if (errors.length)
    list.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO errors (visit, seq, at, message)
           SELECT ?, value->>'seq', value->>'at', value->>'message' FROM json_each(?) WHERE ${mine}`,
        )
        .bind(v.id, JSON.stringify(errors), v.id, b.device),
    );
  await db.batch(list);
}

/** A grown-up switched stats off: delete everything from that device. */
export async function forget(db: Database, device: string): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM stages WHERE visit IN (SELECT id FROM visits WHERE device = ?)').bind(device),
    db.prepare('DELETE FROM errors WHERE visit IN (SELECT id FROM visits WHERE device = ?)').bind(device),
    db.prepare('DELETE FROM visits WHERE device = ?').bind(device),
  ]);
}

/** Every night: delete what is too old. */
export async function prune(db: Database, now: number): Promise<void> {
  const oldest = now - KEEP_DAYS * DAY;
  await db.batch(['stages', 'errors', 'visits'].map((t) => db.prepare(`DELETE FROM ${t} WHERE at < ?`).bind(oldest)));
}

interface Row {
  [k: string]: string | number | null;
}

/** Totals for the last `days` days (today included), in the admin's own time zone (`offset`: minutes ahead of UTC). */
export async function report(db: Database, days: number, offset: number, now: number): Promise<Report> {
  const shift = offset * 60_000;
  const today = Math.floor((now + shift) / DAY) * DAY - shift;
  const from = today - (days - 1) * DAY;
  const since = (n: number): number => today - (n - 1) * DAY;
  const day = `date((at + ${shift}) / 1000, 'unixepoch')`;
  const all = PLACES.join(' + ');
  const q = (sql: string, ...v: number[]) => db.prepare(sql).bind(...v);
  const res = await db.batch<Row>([
    q(`SELECT count(DISTINCT CASE WHEN at >= ? THEN device END) AS today, count(DISTINCT CASE WHEN at >= ? THEN device END) AS week,
         count(DISTINCT device) AS month FROM visits WHERE at >= ?`, today, since(7), since(30)),
    q(`SELECT count(DISTINCT device) AS devices, count(DISTINCT CASE WHEN fresh THEN device END) AS fresh, count(*) AS visits,
         ${PLACES.map((p) => `coalesce(sum(${p}), 0) AS ${p}, count(DISTINCT CASE WHEN ${p} > 0 THEN device END) AS n_${p}`).join(', ')}
         FROM visits WHERE at >= ?`, from),
    q(`SELECT ${day} AS day, count(DISTINCT device) AS devices, count(DISTINCT CASE WHEN fresh THEN device END) AS fresh,
         count(*) AS visits, sum(${all}) AS sec FROM visits WHERE at >= ? GROUP BY 1`, from),
    // Every daily puzzle counts as one "daily" row.
    q(`SELECT CASE WHEN s.stage LIKE 'daily-%' THEN 'daily' ELSE s.stage END AS stage, count(DISTINCT v.device) AS devices,
         sum(how = 'start') AS starts, sum(how = 'done') AS done, sum(how != 'start' AND hint) AS hints,
         avg(CASE WHEN how = 'done' THEN stars END) AS stars, avg(CASE WHEN how = 'done' THEN s.sec END) AS sec
         FROM stages s JOIN visits v ON v.id = s.visit WHERE s.at >= ? GROUP BY 1`, from),
    q(`SELECT kind, browser, count(DISTINCT device) AS devices, avg(CASE WHEN fps > 0 THEN fps END) AS fps,
         count(DISTINCT CASE WHEN fps > 0 THEN device END) AS measured, count(DISTINCT CASE WHEN fps > 0 AND fps < ${SLOW_FPS} THEN device END) AS slow
         FROM visits WHERE at >= ? GROUP BY 1, 2 ORDER BY 3 DESC`, from),
    q(`SELECT message, count(*) AS times, count(DISTINCT v.device) AS devices, max(e.at) AS last,
         group_concat(DISTINCT v.version) AS versions, group_concat(DISTINCT v.browser) AS browsers
         FROM errors e JOIN visits v ON v.id = e.visit WHERE e.at >= ? GROUP BY 1 ORDER BY last DESC LIMIT 50`, from),
  ]);
  const rows = (i: number): Row[] => res[i]?.results ?? [];
  const n = (r: Row | undefined, k: string): number => Number(r?.[k] ?? 0);
  const s = (r: Row, k: string): string => String(r[k] ?? '');
  const a = rows(0)[0];
  const t = rows(1)[0];
  const byDay = new Map(rows(2).map((r) => [s(r, 'day'), r]));
  return {
    days,
    active: { today: n(a, 'today'), week: n(a, 'week'), month: n(a, 'month') },
    totals: {
      devices: n(t, 'devices'),
      fresh: n(t, 'fresh'),
      visits: n(t, 'visits'),
      sec: Object.fromEntries(PLACES.map((p) => [p, n(t, p)])) as Record<Place, number>,
    },
    daily: Array.from({ length: days }, (_, i) => {
      const key = new Date(from + shift + i * DAY).toISOString().slice(0, 10);
      const r = byDay.get(key);
      return { day: key, devices: n(r, 'devices'), fresh: n(r, 'fresh'), visits: n(r, 'visits'), sec: n(r, 'sec') };
    }),
    places: PLACES.map((place) => ({ place, devices: n(t, `n_${place}`) })),
    stages: rows(3).map((r) => ({ stage: s(r, 'stage'), devices: n(r, 'devices'), starts: n(r, 'starts'), done: n(r, 'done'), hints: n(r, 'hints'), stars: n(r, 'stars'), sec: n(r, 'sec') })),
    devices: rows(4).map((r) => ({
      kind: s(r, 'kind') as DeviceKind,
      browser: s(r, 'browser') as Browser,
      devices: n(r, 'devices'),
      fps: r.fps === null ? null : n(r, 'fps'),
      measured: n(r, 'measured'),
      slow: n(r, 'slow'),
    })),
    errors: rows(5).map((r) => ({ message: s(r, 'message'), times: n(r, 'times'), devices: n(r, 'devices'), last: n(r, 'last'), versions: s(r, 'versions'), browsers: s(r, 'browsers') })),
  };
}
