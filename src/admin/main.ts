/** The owner's private page: totals from the stats server. Everything it shows comes after logging in. */
import './style.css';
import { WORLDS } from '../stages/stages';
import type { Place } from '../stats/protocol';
import { KEEP_DAYS, RANGES, SLOW_FPS, type Report } from '../stats/report';
import { gaveUp, gaveUpShare, hardest, minutes, niceTop, percent, totalSec, type StageRow } from './numbers';

const root = document.getElementById('admin') as HTMLElement;
const PLACE_NAMES: Record<Place, string> = { menu: 'Menus', free: 'Free play', adventure: 'Adventure', daily: 'Daily puzzle' };
const NO_PASSWORD = 'No password is set on the server yet (it needs at least 12 characters).';
const OPEN_WORLDS = WORLDS.filter((w) => w.stages.length);
const STAGES = new Map(WORLDS.flatMap((w, wi) => w.stages.map((s, i) => [s.id, { name: `${s.emoji} ${s.title}`, world: w, order: wi * 100 + i }] as const)));

let days = 7;
let world = 'all';
let sort: { key: string; down: boolean } = { key: 'order', down: false };
let shown: Report | null = null;

type Child = Node | string;

/** Make an element. Text always goes in as text, never as HTML: error messages come from the internet. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...children);
  return e;
}

function svg(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

function press(text: string, run: () => void, attrs: Record<string, string> = {}): HTMLButtonElement {
  const b = el('button', { type: 'button', ...attrs }, text);
  b.addEventListener('click', run);
  return b;
}

// ---------- Logging in ----------

function loginPage(problem = ''): void {
  shown = null;
  const input = el('input', { type: 'password', name: 'password', autocomplete: 'current-password', id: 'pw', required: '' });
  const note = el('p', { class: 'problem', role: 'alert' }, problem);
  const form = el('form', { class: 'login' }, el('h1', {}, 'Tilly Tiles admin'), el('label', { for: 'pw' }, 'Password'), input, el('button', { type: 'submit' }, 'Log in'), note);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    note.textContent = '';
    void logIn(input.value).then((wrong) => {
      note.textContent = wrong;
      if (wrong) input.select();
    });
  });
  root.replaceChildren(form);
  input.focus();
}

/** What went wrong, in words; empty when it worked. */
async function logIn(password: string): Promise<string> {
  try {
    const r = await fetch('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) });
    if (r.status === 429) return 'Too many tries. Wait a minute.';
    if (r.status === 503) return NO_PASSWORD;
    if (!r.ok) return 'That password is not right.';
  } catch {
    return 'No connection to the server.';
  }
  await load();
  return '';
}

async function load(): Promise<void> {
  const want = days;
  let r: Response;
  try {
    r = await fetch(`/api/admin/report?days=${want}&offset=${-new Date().getTimezoneOffset()}`);
  } catch {
    loginPage('No connection to the server.');
    return;
  }
  if (r.status === 401) return loginPage();
  if (!r.ok) return loginPage(r.status === 503 ? NO_PASSWORD : `The server had a problem (${r.status}).`);
  const data = (await r.json()) as Report;
  if (want !== days) return; // another range was picked meanwhile
  shown = data;
  draw(data);
}

// ---------- The page ----------

function draw(r: Report): void {
  const range = el('div', { class: 'range', role: 'group', 'aria-label': 'Time' });
  for (const d of RANGES) {
    const pick = (): void => {
      days = d;
      void load();
    };
    range.append(press(d === 1 ? 'Today' : `${d} days`, pick, { 'aria-pressed': String(d === r.days) }));
  }
  const logOut = (): void => void fetch('/api/admin/logout', { method: 'POST' }).then(() => loginPage());
  const t = r.totals;
  const sec = totalSec(r);
  const tile = (name: string, value: string, more = ''): HTMLElement => el('div', { class: 'tile' }, el('span', {}, name), el('b', {}, value), el('small', {}, more));
  const period = r.days === 1 ? 'today' : `in ${r.days} days`;
  root.replaceChildren(
    el('header', {}, el('h1', {}, 'Tilly Tiles'), range, press('Refresh', () => void load()), press('Log out', logOut)),
    el(
      'div',
      { class: 'tiles' },
      tile('Players today', `${r.active.today}`),
      tile('Players, 7 days', `${r.active.week}`),
      tile('Players, 30 days', `${r.active.month}`),
      tile('New players', `${t.fresh}`, `of ${t.devices} ${period}`),
      tile('Visits', `${t.visits}`, period),
      tile('Average visit', t.visits ? minutes(sec / t.visits) : '–', `${minutes(sec)} played ${period}`),
    ),
    playersPerDay(r),
    el('div', { class: 'two' }, places(r), worlds(r)),
    stagesTable(r),
    el('div', { class: 'two' }, devicesTable(r), errorsTable(r)),
    el('p', { class: 'sub' }, `A player here means a device: two children sharing a tablet count as one. Everything older than ${KEEP_DAYS} days is deleted automatically.`),
  );
}

const dayName = (d: string, long = false): string =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: 'UTC', day: 'numeric', month: 'short', ...(long ? { weekday: 'short' } : {}) });

function playersPerDay(r: Report): HTMLElement {
  const box = el('section', {}, el('h2', {}, 'Players per day'));
  const table = simpleTable(
    ['Day', 'Players', 'New', 'Returning', 'Visits', 'Play time'],
    [...r.daily].reverse().map((d) => [dayName(d.day, true), `${d.devices}`, `${d.fresh}`, `${d.devices - d.fresh}`, `${d.visits}`, minutes(d.sec)]),
  );
  if (r.days === 1) {
    box.append(table);
    return box;
  }
  const W = Math.max(260, Math.min(1080, window.innerWidth) - 66);
  const H = 200;
  const left = 34;
  const base = H - 24;
  const topY = 10;
  const max = niceTop(Math.max(...r.daily.map((d) => d.devices)));
  const y = (v: number): number => base - (v / max) * (base - topY);
  const step = (W - left) / r.daily.length;
  const w = Math.min(24, Math.max(2, step - 2));
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Players per day for ${r.days} days. The same numbers are in the table below.` });
  for (const v of [0, max / 2, max]) {
    s.append(svg('line', { x1: left, x2: W, y1: y(v), y2: y(v), stroke: v ? 'var(--grid)' : 'var(--axis)' }), svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, `${v}`));
  }
  const tip = el('div', { class: 'tip', hidden: '' });
  const every = Math.ceil(r.daily.length / Math.max(2, Math.floor(W / 80)));
  r.daily.forEach((d, i) => {
    const mid = left + step * (i + 0.5);
    const back = d.devices - d.fresh;
    const column = (lo: number, hi: number, color: string, round: boolean): void => {
      if (hi <= lo) return;
      // A thin gap between the two parts of a column.
      const bottom = y(lo) - (lo ? 2 : 0);
      const h = Math.max(1, bottom - y(hi));
      const k = round ? Math.min(4, w / 2, h) : 0;
      s.append(svg('path', { d: `M${mid - w / 2} ${bottom}v${-(h - k)}q0 ${-k} ${k} ${-k}h${w - 2 * k}q${k} 0 ${k} ${k}v${h - k}z`, fill: `var(${color})` }));
    };
    column(0, back, '--one', d.fresh === 0);
    column(back, d.devices, '--two', true);
    if (i % every === 0) s.append(svg('text', { x: mid, y: H - 6, 'text-anchor': 'middle' }, dayName(d.day)));
    const hit = svg('rect', { x: left + step * i, y: 0, width: step, height: base, fill: 'transparent' });
    const show = (): void => {
      tip.textContent = `${dayName(d.day, true)}: ${d.devices} (${back} returning, ${d.fresh} new), ${d.visits} visits`;
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      const wide = s.clientWidth;
      tip.style.left = `${Math.max(half, Math.min(wide - half, (mid / W) * wide))}px`;
    };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', () => (tip.hidden = true));
    s.append(hit);
  });
  const swatch = (c: string, name: string): HTMLElement => el('span', {}, el('i', { style: `background:var(${c})` }), name);
  box.append(
    el('p', { class: 'legend' }, swatch('--one', 'Returning'), swatch('--two', 'New')),
    el('div', { class: 'chart' }, s, tip),
    el('details', {}, el('summary', {}, 'Show as a table'), table),
  );
  return box;
}

const bar = (share: number, color = '--one'): HTMLElement => el('span', { class: 'bar' }, el('i', { style: `width:${(share * 100).toFixed(1)}%;background:var(${color})` }));
const players = (n: number): string => `${n} ${n === 1 ? 'player' : 'players'}`;
const nothing = (): HTMLElement => el('p', { class: 'sub' }, 'Nothing yet for this time.');

function bars(rows: { name: string; value: number; text: string; more?: string }[]): HTMLElement {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const g = el('div', { class: 'bars' });
  for (const r of rows) g.append(el('span', {}, r.name), bar(r.value / max), el('span', { class: 'v' }, `${r.text} `, el('small', {}, r.more ?? '')));
  return g;
}

function places(r: Report): HTMLElement {
  const total = totalSec(r);
  const rows = r.places
    .map((p) => ({ name: PLACE_NAMES[p.place], value: r.totals.sec[p.place], text: percent(r.totals.sec[p.place], total), more: players(p.devices) }))
    .sort((a, b) => b.value - a.value);
  return el('section', {}, el('h2', {}, 'What they play'), el('p', { class: 'sub' }, 'Share of play time'), total ? bars(rows) : nothing());
}

function worlds(r: Report): HTMLElement {
  const rows = OPEN_WORLDS.map((w) => {
    const value = r.stages.filter((s) => STAGES.get(s.stage)?.world === w).reduce((a, s) => a + s.starts, 0);
    return { name: `${w.emoji} ${w.name}`, value, text: `${value}` };
  });
  return el('section', {}, el('h2', {}, 'Worlds'), el('p', { class: 'sub' }, 'Times a stage was started, in the order of the map'), rows.some((x) => x.value) ? bars(rows) : nothing());
}

function simpleTable(head: string[], rows: Child[][], wideFirst = false): HTMLElement {
  const body = el('tbody');
  for (const r of rows) body.append(el('tr', {}, ...r.map((c, i) => el('td', wideFirst && i === 0 ? { class: 'msg' } : {}, c))));
  return el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, el('tr', {}, ...head.map((h) => el('th', { scope: 'col' }, h)))), body));
}

// ---------- Stages ----------

type Line = StageRow & { name: string; order: number; world: string };
interface Column {
  key: string;
  name: string;
  by(s: Line): number;
  cell(s: Line): Child[];
}
const COLUMNS: Column[] = [
  { key: 'order', name: 'Stage', by: (s) => s.order, cell: (s) => [s.name] },
  { key: 'starts', name: 'Started', by: (s) => s.starts, cell: (s) => [`${s.starts}`] },
  { key: 'done', name: 'Finished', by: (s) => s.done, cell: (s) => [`${s.done}`] },
  { key: 'gaveup', name: 'Gave up', by: gaveUpShare, cell: (s) => (s.starts ? [bar(gaveUpShare(s), '--two'), el('span', { class: 'n' }, `${gaveUp(s)} (${percent(gaveUp(s), s.starts)})`)] : ['–']) },
  { key: 'hints', name: 'Used a hint', by: (s) => (s.starts ? s.hints / s.starts : 0), cell: (s) => [percent(Math.min(s.hints, s.starts), s.starts)] },
  { key: 'stars', name: 'Stars (of 3)', by: (s) => s.stars, cell: (s) => [s.done ? s.stars.toFixed(1) : '–'] },
  { key: 'sec', name: 'Time to finish', by: (s) => s.sec, cell: (s) => [s.done ? minutes(s.sec) : '–'] },
];

function stagesTable(r: Report): HTMLElement {
  const none: StageRow = { stage: '', devices: 0, starts: 0, done: 0, hints: 0, stars: 0, sec: 0 };
  const got = new Map(r.stages.map((s) => [s.stage, s]));
  const lines: Line[] = [...STAGES].map(([id, s]) => ({ ...none, ...got.get(id), stage: id, name: s.name, order: s.order, world: s.world.id }));
  lines.push({ ...none, ...got.get('daily'), stage: 'daily', name: '📅 Daily puzzle (all days)', order: 1e6, world: 'daily' });
  const hard = hardest(lines) as Line[];
  const box = el('section');

  const render = (): void => {
    const col = COLUMNS.find((c) => c.key === sort.key) ?? (COLUMNS[0] as Column);
    const list = lines.filter((l) => world === 'all' || l.world === world).sort((a, b) => (col.by(a) - col.by(b)) * (sort.down ? -1 : 1) || a.order - b.order);
    const pick = el('select', { 'aria-label': 'World' }, el('option', { value: 'all' }, 'All worlds'), ...OPEN_WORLDS.map((w) => el('option', { value: w.id }, `${w.emoji} ${w.name}`)));
    pick.value = world;
    pick.addEventListener('change', () => {
      world = pick.value;
      render();
      box.querySelector('select')?.focus();
    });
    const head = el('tr');
    for (const c of COLUMNS) {
      const on = c === col;
      const b = press(`${c.name}${on ? (sort.down ? ' ↓' : ' ↑') : ''}`, () => {
        // Numbers: biggest first. The stage column: the order of the map.
        sort = { key: c.key, down: on ? !sort.down : c.key !== 'order' };
        render();
        box.querySelector<HTMLElement>('th[aria-sort] button')?.focus();
      });
      head.append(el('th', on ? { scope: 'col', 'aria-sort': sort.down ? 'descending' : 'ascending' } : { scope: 'col' }, b));
    }
    const body = el('tbody');
    for (const l of list) body.append(el('tr', l.starts ? {} : { class: 'none' }, ...COLUMNS.map((c) => el('td', {}, ...c.cell(l)))));
    box.replaceChildren(el('h2', {}, 'Stages'), el('p', { class: 'sub' }, '“Gave up” means started but not finished, including anyone playing it right now.'));
    if (hard.length) box.append(el('p', { class: 'hard' }, el('b', {}, 'Where children get stuck: '), hard.map((s) => `${s.name} (${percent(gaveUp(s), s.starts)} of ${s.starts} tries)`).join(', ')));
    box.append(el('p', {}, pick), el('div', { class: 'scroll' }, el('table', {}, el('thead', {}, head), body)));
  };
  render();
  return box;
}

// ---------- Devices and problems ----------

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function devicesTable(r: Report): HTMLElement {
  const rows = r.devices.map((d) => [`${capital(d.kind)}, ${capital(d.browser)}`, `${d.devices}`, d.fps === null ? '–' : `${Math.round(d.fps)}`, d.measured ? `${d.slow} of ${d.measured}` : '–']);
  return el(
    'section',
    {},
    el('h2', {}, 'Devices'),
    el('p', { class: 'sub' }, `Frames a second: 60 is smooth, under ${SLOW_FPS} feels slow`),
    rows.length ? simpleTable(['Device', 'Players', 'Frames a second', 'Slow'], rows) : nothing(),
  );
}

function errorsTable(r: Report): HTMLElement {
  const rows = r.errors.map((e) => {
    const where = `${e.browsers.split(',').map(capital).join(', ')} · version ${e.versions.split(',').join(', ')}`;
    const when = new Date(e.last).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return [el('span', {}, e.message, el('small', { class: 'sub', style: 'display:block;margin:0' }, where)), `${e.devices}`, when];
  });
  return el(
    'section',
    {},
    el('h2', {}, 'Problems'),
    el('p', { class: 'sub' }, 'Things that broke in the game'),
    rows.length ? simpleTable(['What happened', 'Players', 'Last time'], rows, true) : el('p', {}, 'None 🎉'),
  );
}

// The chart is drawn to fit: draw it again when the window changes size.
let resizing = 0;
let width = window.innerWidth;
window.addEventListener('resize', () => {
  window.clearTimeout(resizing);
  resizing = window.setTimeout(() => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    if (shown) draw(shown);
  }, 200);
});

void load();
