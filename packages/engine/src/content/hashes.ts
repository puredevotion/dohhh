import type { Locale } from '../types.js';

/**
 * Checked in rather than computed at startup, so a device can tell which pack a
 * game uses without downloading and hashing both. Peers refuse a mismatch
 * (R-11), so pack.test.ts fails, and prints the new value, when content changes.
 */
export const PACK_HASHES: Readonly<Record<Locale, string>> = {
  en: 'f4c12af9fe1830a0a8950a9bf93a8ecedef3b7dceb3eada71eb92f5320e39333',
  nl: '035271b0ece414c2991c3d0f8a2439664befa7c75c111cfb3fdd74aaa070f34b',
};
