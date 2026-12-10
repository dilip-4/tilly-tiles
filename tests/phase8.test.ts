import { describe, expect, it } from 'vitest';
import { BreakTimer } from '../src/audio/Speech';
import { t, targetName } from '../src/text';
import { addBuild, MAX_BUILDS, parseBuilds, type SavedBuild } from '../src/storage/builds';
import { DEFAULT_SETTINGS, parseSettings } from '../src/storage/settings';

describe('words', () => {
  it('fills blanks', () => {
    expect(t('goal.shape', { x: targetName('cube') })).toBe('Build a cube!');
    expect(targetName('nope')).toBe('nope');
  });
});

describe('settings', () => {
  it('fills in defaults and drops bad values', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.viewLock).toBe(false);
    expect(parseSettings('{"viewLock":true}').viewLock).toBe(true);
    expect(parseSettings('{"viewLock":"yes"}').viewLock).toBe(false);
    const s = parseSettings(JSON.stringify({ volume: 7, screenTime: 17, symbols: true, childLock: 'yes' }));
    expect(s.volume).toBe(DEFAULT_SETTINGS.volume);
    expect(s.screenTime).toBe(0);
    expect(s.symbols).toBe(true);
    expect(s.childLock).toBe(true);
  });

  it('keeps older saved settings working', () => {
    const s = parseSettings(JSON.stringify({ sound: false, volume: 0.3, bedtime: true, vibration: false }));
    expect(s).toMatchObject({ sound: false, volume: 0.3, bedtime: true, vibration: false, shake: false, childLock: true });
  });
});

describe('my builds', () => {
  const build = { tiles: [{ id: 1, shape: 'square', color: 'red', p: [0, 0, 0], q: [0, 0, 0, 1] }], connections: [] } as unknown as SavedBuild['build'];

  it('reads only well-formed saves', () => {
    expect(parseBuilds(null)).toEqual([]);
    expect(parseBuilds('{')).toEqual([]);
    const ok: SavedBuild = { id: 'a', at: 1, thumb: 'data:image/jpeg;base64,AA', build };
    expect(parseBuilds(JSON.stringify([ok, { id: 3 }, null, { ...ok, thumb: 'https://example.com/x.png' }]))).toEqual([ok]);
  });

  it('adds at the front and stops when full', () => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    let list: SavedBuild[] = [];
    for (let i = 0; i < MAX_BUILDS; i++) {
      const next = addBuild(list, build, 't', 1000 + i);
      expect(next).not.toBeNull();
      list = next ?? list;
    }
    expect(list[0]?.at).toBe(1000 + MAX_BUILDS - 1);
    expect(addBuild(list, build, 't')).toBeNull();
  });
});

describe('break reminder', () => {
  it('fires once after the chosen minutes, never when off', () => {
    const b = new BreakTimer();
    let n = 0;
    b.onDue = () => n++;
    for (let i = 0; i < 100; i++) b.update(60);
    expect(n).toBe(0);
    const c = new BreakTimer();
    c.onDue = () => n++;
    c.set(15);
    for (let i = 0; i < 14 * 60; i++) c.update(1);
    expect(n).toBe(0);
    for (let i = 0; i < 120; i++) c.update(1);
    expect(n).toBe(1);
    for (let i = 0; i < 3600; i++) c.update(1);
    expect(n).toBe(1);
  });
});
