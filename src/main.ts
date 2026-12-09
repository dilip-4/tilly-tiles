import './ui/style.css';
import { App } from './core/App';
import { initRapier } from './physics/PhysicsWorld';

const canvas = document.getElementById('scene');
const ui = document.getElementById('ui');
if (!(canvas instanceof HTMLCanvasElement) || !(ui instanceof HTMLElement)) {
  throw new Error('Missing #scene canvas or #ui root');
}

try {
  await initRapier();
  const app = new App(canvas, ui);
  app.start();
  // Expose for debugging in the console only.
  (window as unknown as { __mt: App }).__mt = app;
} catch (err) {
  console.error(err);
  ui.innerHTML = '<div style="position:absolute;inset:0;display:grid;place-items:center;font-size:48px;pointer-events:auto">😢</div>';
}
