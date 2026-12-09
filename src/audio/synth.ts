/**
 * Procedural sound recipes (zero assets). Each recipe schedules short-lived
 * Web Audio nodes into `out` starting at time `t`, and returns how long it
 * lasts. Every call is slightly different (random pitch, filter, timing), so
 * nothing ever sounds robotic.
 */

export interface Voice {
  ctx: AudioContext;
  out: AudioNode;
  t: number;
  noise: AudioBuffer;
}

const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Exponential "pluck" envelope on a fresh gain node. */
function env(v: Voice, peak: number, attack: number, decay: number, at = v.t): GainNode {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  g.connect(v.out);
  return g;
}

function noise(v: Voice, dest: AudioNode, at: number, dur: number): void {
  const s = v.ctx.createBufferSource();
  s.buffer = v.noise;
  s.connect(dest);
  s.start(at, Math.random() * (v.noise.duration - dur - 0.01), dur + 0.01);
}

function filter(v: Voice, type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode {
  const f = v.ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(dest);
  return f;
}

function tone(v: Voice, type: OscillatorType, f0: number, f1: number, glide: number, dest: AudioNode, at: number, dur: number): void {
  const o = v.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + glide);
  o.connect(dest);
  o.start(at);
  o.stop(at + dur + 0.02);
}

/** Magnet snap: plastic "clack" — a bright tick and a hollow knock. Harder = louder & sharper. */
export function snapClick(v: Voice, strength: number): number {
  const s = (0.35 + 0.65 * strength) * 2;
  const bright = rand(0.85, 1.15) * (0.8 + 0.5 * strength);
  const tick = env(v, 0.5 * s, 0.001, 0.03);
  noise(v, filter(v, 'bandpass', 3400 * bright, 1.3, tick), v.t, 0.04);
  const body = env(v, 0.35 * s, 0.001, 0.06, v.t + 0.006);
  tone(v, 'triangle', rand(1500, 1900) * bright, rand(900, 1100), 0.03, body, v.t + 0.006, 0.07);
  const knock = env(v, 0.3 * s, 0.002, 0.07, v.t + 0.008);
  noise(v, filter(v, 'bandpass', rand(900, 1300), 4, knock), v.t + 0.008, 0.08);
  return 0.12;
}

/** A soft bell note in the tile's colour (pentatonic, so snaps always sound nice together). */
export function chime(v: Voice, freq: number, level = 1): number {
  const f = freq * rand(0.997, 1.003);
  const g = env(v, 0.12 * level, 0.006, 0.9);
  tone(v, 'sine', f, f, 0, g, v.t, 1);
  const g2 = env(v, 0.035 * level, 0.004, 0.45);
  tone(v, 'sine', f * 2.01, f * 2.01, 0, g2, v.t, 0.5);
  const g3 = env(v, 0.015 * level, 0.002, 0.2);
  tone(v, 'sine', f * 3.03, f * 3.03, 0, g3, v.t, 0.25);
  return 1;
}

/** Final magnetic pull-in: a soft rising zip. */
export function whoosh(v: Voice): number {
  const dur = rand(0.14, 0.2);
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(0.0001, v.t);
  g.gain.exponentialRampToValueAtTime(0.3, v.t + dur * 0.7);
  g.gain.exponentialRampToValueAtTime(0.0001, v.t + dur);
  g.connect(v.out);
  const f = filter(v, 'bandpass', 400, 2.2, g);
  f.frequency.setValueAtTime(rand(350, 450), v.t);
  f.frequency.exponentialRampToValueAtTime(rand(2200, 2800), v.t + dur);
  noise(v, f, v.t, dur);
  return dur;
}

/** Pulling tiles apart: short tick + pop. */
export function pop(v: Voice): number {
  const g = env(v, 0.28, 0.002, 0.07);
  tone(v, 'sine', rand(800, 1000), rand(220, 280), 0.06, g, v.t, 0.09);
  const n = env(v, 0.2, 0.001, 0.02);
  noise(v, filter(v, 'highpass', 2500, 0.7, n), v.t, 0.03);
  return 0.1;
}

/** Hinge folding: one faint plastic creak tick. */
export function creakTick(v: Voice): number {
  const g = env(v, rand(0.04, 0.08), 0.001, rand(0.01, 0.025));
  noise(v, filter(v, 'bandpass', rand(1200, 2200), 9, g), v.t, 0.03);
  return 0.03;
}

/** Light plastic knock, scaled by impact strength 0..1. */
export function knock(v: Voice, strength: number): number {
  const s = Math.pow(strength, 0.8);
  const g = env(v, 0.4 * s + 0.03, 0.001, rand(0.03, 0.06) + 0.03 * s);
  noise(v, filter(v, 'bandpass', rand(900, 2000), rand(3, 6), g), v.t, 0.08);
  const b = env(v, 0.22 * s + 0.02, 0.001, rand(0.04, 0.07));
  tone(v, 'triangle', rand(420, 780), rand(300, 500), 0.05, b, v.t, 0.08);
  return 0.1;
}

/** Pick up: a light rising blip. */
export function pickup(v: Voice): number {
  const g = env(v, 0.16, 0.004, 0.06);
  tone(v, 'sine', rand(480, 540), rand(760, 840), 0.05, g, v.t, 0.08);
  return 0.08;
}

/** Put down: a soft tap. */
export function putDown(v: Voice): number {
  const g = env(v, 0.3, 0.001, 0.04);
  noise(v, filter(v, 'bandpass', rand(1400, 1800), 3, g), v.t, 0.05);
  const b = env(v, 0.08, 0.001, 0.05);
  tone(v, 'sine', rand(600, 700), 420, 0.04, b, v.t, 0.06);
  return 0.07;
}

/** New tile from the tray: a bubbly "bloop". */
export function bloop(v: Voice): number {
  const g = env(v, 0.16, 0.005, 0.11);
  tone(v, 'sine', rand(260, 320), rand(700, 820), 0.09, g, v.t, 0.13);
  return 0.13;
}

/** Into the bin: a falling swish and a low pop. */
export function trash(v: Voice): number {
  const g = v.ctx.createGain();
  g.gain.setValueAtTime(0.0001, v.t);
  g.gain.exponentialRampToValueAtTime(0.09, v.t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, v.t + 0.22);
  g.connect(v.out);
  const f = filter(v, 'bandpass', 2000, 1.5, g);
  f.frequency.exponentialRampToValueAtTime(300, v.t + 0.22);
  noise(v, f, v.t, 0.22);
  const p = env(v, 0.2, 0.003, 0.12, v.t + 0.16);
  tone(v, 'sine', 300, 110, 0.1, p, v.t + 0.16, 0.14);
  return 0.32;
}

/** Crash: a soft low thump; the clatter itself comes from the real collisions. */
export function crashThump(v: Voice): number {
  const g = env(v, 0.3, 0.005, 0.5);
  noise(v, filter(v, 'lowpass', 260, 0.8, g), v.t, 0.55);
  const b = env(v, 0.25, 0.003, 0.25);
  tone(v, 'sine', 120, 50, 0.2, b, v.t, 0.3);
  return 0.6;
}

/** Celebration: a happy rising arpeggio with a sparkle on top. */
export function fanfare(v: Voice): number {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, i) => {
    const at = v.t + i * 0.09;
    const g = env(v, 0.11, 0.005, 0.7, at);
    tone(v, 'triangle', f, f, 0, g, at, 0.75);
    const h = env(v, 0.04, 0.003, 0.35, at);
    tone(v, 'sine', f * 2, f * 2, 0, h, at, 0.4);
  });
  for (let i = 0; i < 8; i++) {
    const at = v.t + 0.45 + i * 0.05 + Math.random() * 0.03;
    const g = env(v, 0.03, 0.002, 0.12, at);
    const f = rand(2500, 4200);
    tone(v, 'sine', f, f, 0, g, at, 0.15);
  }
  return 1.3;
}

/** Interface button: a tiny tick. */
export function uiTick(v: Voice): number {
  const g = env(v, 0.07, 0.001, 0.025);
  tone(v, 'sine', rand(1300, 1500), 1100, 0.02, g, v.t, 0.04);
  return 0.04;
}

/** Rotate / flip: a quick turning "whirr". */
export function turn(v: Voice): number {
  const g = env(v, 0.3, 0.01, 0.1);
  const f = filter(v, 'bandpass', 900, 3, g);
  f.frequency.exponentialRampToValueAtTime(1800, v.t + 0.1);
  noise(v, f, v.t, 0.12);
  return 0.12;
}

/** Quake: a deep rumble that swells and fades, with a wobble in it. */
export function rumble(v: Voice, duration: number, strength: number): number {
  const s = 0.5 + 0.5 * strength;
  const g = v.ctx.createGain();
  const t = v.t;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5 * s, t + 0.3);
  g.gain.setValueAtTime(0.5 * s, t + Math.max(0.35, duration - 0.5));
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration + 0.2);
  g.connect(v.out);
  // Wobble: a slow tremolo on the rumble.
  const trem = v.ctx.createGain();
  trem.gain.value = 0.7;
  trem.connect(g);
  const lfo = v.ctx.createOscillator();
  lfo.frequency.value = rand(5, 7);
  const depth = v.ctx.createGain();
  depth.gain.value = 0.3;
  lfo.connect(depth);
  depth.connect(trem.gain);
  lfo.start(t);
  lfo.stop(t + duration + 0.3);
  const low = filter(v, 'lowpass', 140 + 80 * strength, 0.9, trem);
  // Noise buffer is 1 s long: chain pieces to cover the whole quake.
  for (let at = 0; at < duration + 0.2; at += 0.9) noise(v, low, t + at, Math.min(0.95, duration + 0.25 - at));
  tone(v, 'sine', 48, 40, duration, trem, t, duration + 0.2);
  return duration + 0.3;
}
