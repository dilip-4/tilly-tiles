import './ui/style.css';
import { App } from './core/App';
import { initRapier } from './physics/PhysicsWorld';
import { registerOffline } from './core/offline';
import { describe, startStats } from './stats/Stats';
import { loadSettings } from './storage/settings';

const canvas = document.getElementById('scene');
const ui = document.getElementById('ui');
if (!(canvas instanceof HTMLCanvasElement) || !(ui instanceof HTMLElement)) {
  throw new Error('Missing #scene canvas or #ui root');
}

const stats = startStats(loadSettings().stats);
try {
  await initRapier();
  const app = new App(canvas, ui, stats);
  app.start();
  // Development only: reach the app from the browser console.
  if (import.meta.env.DEV) (window as unknown as { __mt: App }).__mt = app;
  if (import.meta.env.PROD) registerOffline(ui);
} catch (err) {
  console.error(err);
  stats.error(`Could not start: ${err instanceof Error ? describe(err) : String(err)}`);
  void stats.flush();
  ui.innerHTML = '<div style="position:absolute;inset:0;display:grid;place-items:center;font-size:48px;pointer-events:auto">😢</div>';
}
