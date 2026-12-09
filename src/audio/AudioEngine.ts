import type * as THREE from 'three';
import { AUDIO } from '../config';
import * as synth from './synth';

export type SoundName =
  | 'snap'
  | 'chime'
  | 'whoosh'
  | 'pop'
  | 'creak'
  | 'knock'
  | 'pickup'
  | 'drop'
  | 'bloop'
  | 'trash'
  | 'crash'
  | 'fanfare'
  | 'ui'
  | 'turn'
  | 'rumble';

export interface PlayOptions {
  /** World position for 3D panning (omit for UI sounds). */
  position?: THREE.Vector3;
  /** 0..1, scales loudness/brightness where the sound supports it. */
  strength?: number;
  /** Note frequency for `chime`. */
  freq?: number;
  /** Seconds from now. */
  delay?: number;
  /** Length in seconds, for sounds that last (rumble). */
  duration?: number;
}

type Recipe = (v: synth.Voice, o: PlayOptions) => number;

const RECIPES: Record<SoundName, Recipe> = {
  snap: (v, o) => synth.snapClick(v, o.strength ?? 0.5),
  chime: (v, o) => synth.chime(v, o.freq ?? 660, o.strength ?? 1),
  whoosh: (v) => synth.whoosh(v),
  pop: (v) => synth.pop(v),
  creak: (v) => synth.creakTick(v),
  knock: (v, o) => synth.knock(v, o.strength ?? 0.5),
  pickup: (v) => synth.pickup(v),
  drop: (v) => synth.putDown(v),
  bloop: (v) => synth.bloop(v),
  trash: (v) => synth.trash(v),
  crash: (v) => synth.crashThump(v),
  fanfare: (v) => synth.fanfare(v),
  ui: (v) => synth.uiTick(v),
  turn: (v) => synth.turn(v),
  rumble: (v, o) => synth.rumble(v, o.duration ?? 2, o.strength ?? 0.5),
};

interface SampleManifest {
  [name: string]: string[] | undefined;
}

/**
 * Web Audio engine: procedural sounds by default; recorded samples dropped
 * into public/sounds (listed in manifest.json) are used automatically instead.
 * Master chain: voices → master gain → bedtime low-pass → limiter → speakers.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private soft!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private samples = new Map<string, AudioBuffer[]>();
  private voices = 0;
  private scrapeGain: GainNode | null = null;
  private scrapePanner: PannerNode | null = null;

  private enabled = true;
  private volume: number = AUDIO.defaultVolume;
  private bedtime = false;

  constructor() {
    // Browsers only allow audio after a user gesture (required on mobile).
    const unlock = (): void => {
      this.ensure();
      if (this.ctx?.state === 'running') {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        window.removeEventListener('touchend', unlock, true);
      }
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    window.addEventListener('touchend', unlock, true);
  }

  get ready(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  get activeVoices(): number {
    return this.voices;
  }

  private ensure(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext;
    if (!Ctor) return;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);
    this.soft = ctx.createBiquadFilter();
    this.soft.type = 'lowpass';
    this.soft.connect(limiter);
    this.master = ctx.createGain();
    this.master.connect(this.soft);
    this.applyLevels();

    // One second of white noise, shared by every recipe.
    const n = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = n;

    this.setupScrape();
    void ctx.resume();
    void this.loadSamples();
  }

  private async loadSamples(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    try {
      const res = await fetch(AUDIO.samplesManifest, { cache: 'force-cache' });
      if (!res.ok) return;
      const manifest = (await res.json()) as SampleManifest;
      for (const [name, files] of Object.entries(manifest)) {
        if (!files?.length) continue;
        const bufs: AudioBuffer[] = [];
        for (const f of files) {
          try {
            const r = await fetch(`sounds/${f}`);
            if (r.ok) bufs.push(await ctx.decodeAudioData(await r.arrayBuffer()));
          } catch {
            /* skip a broken file */
          }
        }
        if (bufs.length) this.samples.set(name, bufs);
      }
    } catch {
      /* no samples: procedural sounds are used */
    }
  }

  configure(enabled: boolean, volume: number, bedtime: boolean): void {
    this.enabled = enabled;
    this.volume = Math.min(1, Math.max(0, volume));
    this.bedtime = bedtime;
    this.applyLevels();
  }

  private applyLevels(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const g = this.enabled ? this.volume * AUDIO.masterCap * (this.bedtime ? AUDIO.bedtimeGain : 1) : 0;
    this.master.gain.setTargetAtTime(g, t, 0.05);
    this.soft.frequency.setTargetAtTime(this.bedtime ? AUDIO.bedtimeLowpassHz : 18000, t, 0.05);
  }

  /** Keep the listener where the camera is, so sounds come from where the tiles are. */
  updateListener(camera: THREE.Camera): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const l = ctx.listener;
    const p = camera.position;
    const e = camera.matrixWorld.elements;
    // Forward = -Z column, up = +Y column of the camera matrix.
    const fx = -(e[8] ?? 0);
    const fy = -(e[9] ?? 0);
    const fz = -(e[10] ?? 1);
    const ux = e[4] ?? 0;
    const uy = e[5] ?? 1;
    const uz = e[6] ?? 0;
    if (l.positionX) {
      const t = ctx.currentTime;
      l.positionX.setTargetAtTime(p.x, t, 0.02);
      l.positionY.setTargetAtTime(p.y, t, 0.02);
      l.positionZ.setTargetAtTime(p.z, t, 0.02);
      l.forwardX.setTargetAtTime(fx, t, 0.02);
      l.forwardY.setTargetAtTime(fy, t, 0.02);
      l.forwardZ.setTargetAtTime(fz, t, 0.02);
      l.upX.setTargetAtTime(ux, t, 0.02);
      l.upY.setTargetAtTime(uy, t, 0.02);
      l.upZ.setTargetAtTime(uz, t, 0.02);
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  private panner(pos: THREE.Vector3): PannerNode | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const p = ctx.createPanner();
    p.panningModel = 'equalpower';
    p.distanceModel = 'inverse';
    p.refDistance = AUDIO.refDistance;
    p.rolloffFactor = AUDIO.rolloff;
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else {
      p.setPosition(pos.x, pos.y, pos.z);
    }
    p.connect(this.master);
    return p;
  }

  /** Play one sound. Returns false if it was skipped (muted, locked, or too many voices). */
  play(name: SoundName, o: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.enabled) return false;
    if (this.voices >= AUDIO.maxVoices && name !== 'fanfare' && name !== 'snap') return false;

    const out = o.position ? this.panner(o.position) : this.master;
    if (!out) return false;
    const t = ctx.currentTime + 0.005 + (o.delay ?? 0);
    const dur = this.playSample(name, out, t, o) ?? RECIPES[name]({ ctx, out, t, noise: this.noise }, o);

    this.voices++;
    window.setTimeout(
      () => {
        this.voices--;
        if (out !== this.master) out.disconnect();
      },
      (dur + (o.delay ?? 0) + 0.1) * 1000,
    );
    return true;
  }

  private playSample(name: SoundName, out: AudioNode, t: number, o: PlayOptions): number | null {
    const bufs = this.samples.get(name);
    const ctx = this.ctx;
    if (!bufs?.length || !ctx) return null;
    const buf = bufs[Math.floor(Math.random() * bufs.length)];
    if (!buf) return null;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = 0.95 + Math.random() * 0.1;
    const g = ctx.createGain();
    g.gain.value = (0.6 + 0.4 * (o.strength ?? 0.7)) * (0.9 + Math.random() * 0.2);
    src.connect(g).connect(out);
    src.start(t);
    return buf.duration / src.playbackRate.value;
  }

  // ---------- Continuous sliding scrape ----------

  private setupScrape(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 650;
    bp.Q.value = 0.8;
    const g = ctx.createGain();
    g.gain.value = 0;
    this.scrapePanner = ctx.createPanner();
    this.scrapePanner.panningModel = 'equalpower';
    this.scrapePanner.refDistance = AUDIO.refDistance;
    this.scrapePanner.rolloffFactor = AUDIO.rolloff;
    src.connect(bp).connect(g).connect(this.scrapePanner).connect(this.master);
    src.start();
    this.scrapeGain = g;
  }

  /** level 0..1; position = where the sliding happens. */
  setScrape(level: number, position: THREE.Vector3 | null): void {
    const ctx = this.ctx;
    if (!ctx || !this.scrapeGain || !this.scrapePanner) return;
    const t = ctx.currentTime;
    this.scrapeGain.gain.setTargetAtTime(0.06 * Math.min(1, level), t, 0.06);
    if (position) {
      const p = this.scrapePanner;
      if (p.positionX) {
        p.positionX.setTargetAtTime(position.x, t, 0.05);
        p.positionY.setTargetAtTime(position.y, t, 0.05);
        p.positionZ.setTargetAtTime(position.z, t, 0.05);
      } else p.setPosition(position.x, position.y, position.z);
    }
  }
}
