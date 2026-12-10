import { toast } from '../ui/toast';

/**
 * Keep the app working with no internet. A new version downloads quietly in
 * the background and is used the next time the app is opened, so play is
 * never interrupted.
 */
export function registerOffline(ui: HTMLElement): void {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = (): void => {
    navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((reg) => {
        reg.addEventListener('updatefound', () => {
          const next = reg.installing;
          next?.addEventListener('statechange', () => {
            // Only an update (not the very first install) is worth a word.
            if (next.state === 'installed' && navigator.serviceWorker.controller) toast(ui, '✨ New tiles are ready for next time!', 3500);
          });
        });
      })
      .catch(() => {
        /* offline support is a bonus; the app works without it */
      });
  };
  // After the page has loaded, so it never slows down the first start.
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
  // Switch to a waiting new version only when the app is closed or hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    void navigator.serviceWorker.getRegistration().then((reg) => reg?.waiting?.postMessage('skip-waiting'));
  });
}
