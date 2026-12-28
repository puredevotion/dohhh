import type { Locale } from '../types.js';

/**
 * Checked in rather than computed at startup, so a device can tell which pack a
 * game uses without downloading and hashing both. Peers refuse a mismatch
 * (R-11), so pack.test.ts fails, and prints the new value, when content changes.
 */
export const PACK_HASHES: Readonly<Record<Locale, string>> = {
  en: 'a70f26ab5c64d7ac8c17a863abfd61fc18937c582c9c1559e2907029a16667fd',
  nl: '05e704e2f12edc39b100aa0fc908a2e265f27903c054bb04c7bbf3b5d33050c2',
};
