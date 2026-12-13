import { execSync } from 'node:child_process';
import type { Plugin } from 'vite';

/** Build date and commit, so the admin page can say which release a problem came from. */
export function version(): string {
  let commit = 'local';
  try {
    commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    /* not a git checkout */
  }
  return `${new Date().toISOString().slice(0, 10)}.${commit}`;
}

// The private page: not in a frame, not in search results, and no code or data from any other site.
const HEADERS = `/admin
  X-Frame-Options: DENY
  X-Robots-Tag: noindex
  Referrer-Policy: no-referrer
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'
/sw.js
  Cache-Control: no-cache
`;

/** The live build needs an address for parents to write to, and some rules for the server. */
export function live(env: Record<string, string>): Plugin {
  return {
    name: 'tilly-live',
    apply: 'build',
    buildStart() {
      if (!env.VITE_CONTACT_EMAIL) this.error('Set VITE_CONTACT_EMAIL in .env.live first: the privacy page must say how parents can reach you.');
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: HEADERS });
    },
  };
}
