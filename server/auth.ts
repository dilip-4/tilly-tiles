/** The admin's login: one password, kept as a secret on the server, and a signed cookie that runs out. */
const COOKIE = '__Host-tilly-admin';
export const MIN_PASSWORD = 12;
const STAY_SEC = 12 * 3600;

const bytes = new TextEncoder();

async function sign(password: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', bytes.encode(password), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, bytes.encode(text));
  return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compare without giving away how much was right. Both sides are signatures of the same length. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** No password set, or a short one: nobody gets in. */
export const ready = (password: string | undefined): password is string => !!password && password.length >= MIN_PASSWORD;

export async function checkPassword(password: string, tried: string): Promise<boolean> {
  return same(await sign(password, 'login:' + password), await sign(password, 'login:' + tried));
}

export async function newCookie(password: string, now: number): Promise<string> {
  const until = Math.floor(now / 1000) + STAY_SEC;
  return `${COOKIE}=${until}.${await sign(password, `admin:${until}`)}; Path=/; Max-Age=${STAY_SEC}; HttpOnly; Secure; SameSite=Strict`;
}

export const goneCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function loggedIn(password: string, cookies: string | null, now: number): Promise<boolean> {
  const c = (cookies ?? '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  const m = c?.slice(COOKIE.length + 1).match(/^(\d{1,12})\.([0-9a-f]{64})$/);
  if (!m?.[1] || !m[2] || Number(m[1]) * 1000 < now) return false;
  return same(m[2], await sign(password, `admin:${m[1]}`));
}
