import { createHash } from 'node:crypto';
import { transformWithOxc, type Plugin } from 'vite';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Builds `sw.js` next to the app: the service worker from sw/sw.ts with the
 * list of every output file baked in, plus a version hash of their contents.
 */
export function serviceWorker(): Plugin {
  return {
    name: 'tilly-service-worker',
    apply: 'build',
    async generateBundle(_, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && f !== 'sw.js' && !/(^|\/)(admin|privacy|_headers)\b/.test(f));
      const hash = createHash('sha256');
      for (const f of files.sort()) {
        const item = bundle[f];
        if (!item) continue;
        hash.update(f);
        hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      // Files in public/ (manifest, icons) are copied as they are, outside the bundle.
      const pub = fileURLToPath(new URL('../public', import.meta.url));
      const walk = (dir: string): string[] =>
        readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [relative(pub, join(dir, n)).split(sep).join('/')]));
      const publicFiles = walk(pub);
      for (const f of publicFiles) hash.update(readFileSync(join(pub, f)));
      const precache = ['./', ...[...files.filter((f) => f !== 'index.html'), ...publicFiles].map((f) => `./${f}`)];
      const version = hash.digest('hex').slice(0, 12);
      const src = readFileSync(new URL('../sw/sw.ts', import.meta.url), 'utf8');
      const js = (await transformWithOxc(src, 'sw.ts', { lang: 'ts' })).code
        // A classic worker script: no module syntax.
        .replace(/^export\s*\{\s*\};?.*$/m, '')
        .replace('__PRECACHE__', JSON.stringify(precache))
        .replace('__VERSION__', JSON.stringify(version));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: js });
    },
  };
}
