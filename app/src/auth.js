const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Returns the number as 01XXXXXXXXX, or null when it isn't an Egyptian mobile number. */
export function egyptianPhone(raw) {
  const digits = String(raw ?? '')
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0)
    .replace(/[\s().-]/g, '');
  const m = digits.match(/^(?:(?:\+|00)?20|0)(1[0125]\d{8})$/);
  return m ? '0' + m[1] : null;
}

export async function hashPassword(password, salt) {
  const s = salt ? unb64(salt) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: 100000 }, key, 256);
  return { salt: b64(s), hash: b64(bits) };
}

export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

export const sha256 = async (t) => b64(await crypto.subtle.digest('SHA-256', enc.encode(t)));
export const newToken = () => b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]);

export function temporaryPassword() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  while (out.length < 10) {
    const [n] = crypto.getRandomValues(new Uint8Array(1));
    if (n < 248) out += abc[n % 31];
  }
  return out;
}
