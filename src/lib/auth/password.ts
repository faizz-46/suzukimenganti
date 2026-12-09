// Password hashing with WebCrypto PBKDF2-SHA256. 100000 iterations is the Workers runtime maximum.

export const PBKDF2_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const KEY_BITS = 256;
export const PASSWORD_LENGTH = 24;
/** No look-alike characters (I, O, l, o, 0, 1). 58 symbols. */
export const PASSWORD_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_';

export type StoredPassword = { hash: string; salt: string; iterations: number };

export const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
export const fromBase64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, KEY_BITS);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<StoredPassword> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await derive(password, salt, PBKDF2_ITERATIONS);
  return { hash: toBase64(hash), salt: toBase64(salt), iterations: PBKDF2_ITERATIONS };
}

/** Constant-time comparison over the derived bytes. */
export async function verifyPassword(password: string, stored: StoredPassword): Promise<boolean> {
  let expected: Uint8Array;
  let salt: Uint8Array<ArrayBuffer>;
  try {
    expected = fromBase64(stored.hash);
    salt = fromBase64(stored.salt);
  } catch {
    return false;
  }
  const iterations = Number(stored.iterations);
  if (!Number.isFinite(iterations) || iterations < 1) return false;
  const actual = await derive(password, salt, Math.min(iterations, PBKDF2_ITERATIONS));
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ (expected[i] ?? 0);
  return diff === 0;
}

/**
 * A stored value that never matches; verifying against it costs the same PBKDF2 work as a real
 * account, so unknown emails cannot be told apart by timing.
 */
export const DUMMY_PASSWORD: StoredPassword = {
  hash: toBase64(new Uint8Array(32)),
  salt: toBase64(new Uint8Array(16).fill(7)),
  iterations: PBKDF2_ITERATIONS,
};

/** 24 characters from PASSWORD_CHARSET, uniform (rejection sampling avoids modulo bias). */
export function generatePassword(): string {
  const n = PASSWORD_CHARSET.length;
  const limit = 256 - (256 % n);
  let out = '';
  while (out.length < PASSWORD_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(PASSWORD_LENGTH * 2))) {
      if (b < limit) out += PASSWORD_CHARSET[b % n];
      if (out.length === PASSWORD_LENGTH) break;
    }
  }
  return out;
}
