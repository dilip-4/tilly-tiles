/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Where anonymous play counts go. Only set for `npm run deploy` (.env.live). */
  readonly VITE_STATS_URL?: string;
  readonly VITE_VERSION?: string;
  /** Shown on the privacy page. */
  readonly VITE_CONTACT_EMAIL?: string;
}
