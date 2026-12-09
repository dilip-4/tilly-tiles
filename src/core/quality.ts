export type QualityLevel = 'low' | 'medium' | 'high';
export type QualitySetting = QualityLevel | 'auto';

export interface QualityProfile {
  level: QualityLevel;
  /** Upper bound for devicePixelRatio. */
  maxPixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  /** Soft shadow blur radius (PCF). */
  shadowRadius: number;
  /** Anisotropic filtering for the floor texture. */
  anisotropy: number;
  /** Resolution of the coloured (tinted) shadow map. */
  colorShadowSize: number;
  /** Table reflection resolution as a fraction of the screen (0 = no reflection). */
  reflectionScale: number;
  /** Edge glow and normal-mapped gloss on tiles (off = cheaper plastic). */
  fancyTiles: boolean;
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  low: { level: 'low', maxPixelRatio: 1, antialias: false, shadows: true, shadowMapSize: 1024, shadowRadius: 2, anisotropy: 1, colorShadowSize: 512, reflectionScale: 0, fancyTiles: false },
  medium: { level: 'medium', maxPixelRatio: 1.5, antialias: true, shadows: true, shadowMapSize: 2048, shadowRadius: 4, anisotropy: 4, colorShadowSize: 1024, reflectionScale: 0.35, fancyTiles: true },
  high: { level: 'high', maxPixelRatio: 2, antialias: true, shadows: true, shadowMapSize: 4096, shadowRadius: 5, anisotropy: 8, colorShadowSize: 2048, reflectionScale: 0.5, fancyTiles: true },
};

const STORAGE_KEY = 'mt.quality';

export function loadQualitySetting(): QualitySetting {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'low' || v === 'medium' || v === 'high' || v === 'auto') return v;
  } catch {
    /* storage unavailable (private mode) */
  }
  return 'auto';
}

export function saveQualitySetting(s: QualitySetting): void {
  try {
    localStorage.setItem(STORAGE_KEY, s);
  } catch {
    /* ignore */
  }
}

interface NavigatorExt extends Navigator {
  deviceMemory?: number;
}

/** Inspect a throwaway WebGL context for the GPU name. */
function getGpuName(): string {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    if (!gl) return '';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  } catch {
    return '';
  }
}

/** Heuristic device classification. Runtime fps monitoring refines it later. */
export function detectQuality(): { level: QualityLevel; reason: string } {
  const nav = navigator as NavigatorExt;
  const ua = nav.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (nav.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const cores = nav.hardwareConcurrency || 4;
  const mem = nav.deviceMemory ?? 4;
  const gpu = getGpuName().toLowerCase();

  const weakGpu = /mali-[gt]?[0-6]\d\b|mali-4|adreno \(tm\) [1-5]\d\d|adreno [1-5]\d\d|powervr|swiftshader|llvmpipe|software|intel\(r\) hd graphics [2-5]/.test(gpu);
  const strongGpu = /nvidia|geforce|rtx|radeon rx|apple m\d|apple gpu|adreno \(tm\) [7-9]\d\d|adreno [7-9]\d\d|iris xe|arc/.test(gpu);

  let level: QualityLevel;
  if (weakGpu || mem <= 2 || cores <= 2) level = 'low';
  else if (isMobile) level = strongGpu && mem >= 6 ? 'medium' : 'low';
  else level = strongGpu || cores >= 8 ? 'high' : 'medium';

  return { level, reason: `gpu="${gpu || 'unknown'}" mobile=${isMobile} cores=${cores} mem=${mem}` };
}

export function lowerQuality(level: QualityLevel): QualityLevel | null {
  if (level === 'high') return 'medium';
  if (level === 'medium') return 'low';
  return null;
}
