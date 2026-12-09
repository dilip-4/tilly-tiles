import { describe, expect, it } from 'vitest';
import { DEVICE_SHAKE } from '../src/config';
import { ShakeDetector } from '../src/interaction/DeviceShake';

const hard = { x: DEVICE_SHAKE.threshold + 3, y: 0, z: 0 };
const soft = { x: DEVICE_SHAKE.threshold * 0.6, y: 0, z: 0 };

describe('device shake', () => {
  it('needs several hard jolts close together', () => {
    const d = new ShakeDetector();
    let fired = 0;
    for (let i = 0; i < DEVICE_SHAKE.jolts; i++) if (d.feed(1000 + i * 150, hard, null)) fired++;
    expect(fired).toBe(1);
  });

  it('ignores gentle movement and a single bump', () => {
    const d = new ShakeDetector();
    for (let i = 0; i < 40; i++) expect(d.feed(i * 50, soft, null)).toBe(false);
    expect(d.feed(5000, hard, null)).toBe(false);
    expect(d.feed(5000 + DEVICE_SHAKE.windowMs + 200, hard, null)).toBe(false);
  });

  it('rests after a shake', () => {
    const d = new ShakeDetector();
    let t = 0;
    for (let i = 0; i < DEVICE_SHAKE.jolts; i++) d.feed((t += 150), hard, null);
    let again = false;
    for (let i = 0; i < DEVICE_SHAKE.jolts; i++) again ||= d.feed((t += 150), hard, null);
    expect(again).toBe(false);
  });

  it('works from gravity-included readings too', () => {
    const d = new ShakeDetector();
    for (let i = 0; i < 30; i++) d.feed(i * 16, null, { x: 0, y: 9.8, z: 0 });
    let fired = false;
    for (let i = 0; i < 8; i++) fired ||= d.feed(1000 + i * 120, null, { x: (i % 2 ? 1 : -1) * 30, y: 9.8, z: 0 });
    expect(fired).toBe(true);
  });
});
