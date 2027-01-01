/**
 * Pairing of TVs (webOS and Android TV app). The TV asks for a short code and shows it; an admin enters it
 * in the admin area. The TV polls with its own secret and receives the access exactly once.
 * Open requests live in memory only: after a restart the TV simply asks for a new code.
 */
import 'server-only';
import { randomBytes, randomInt } from 'node:crypto';
import { createTvDevice } from './db';

const TTL_MS = 10 * 60 * 1000;
const MAX_PENDING = 200;
export const TV_CODE_LENGTH = 6;
/** Without characters that are easily confused on a screen (0/O, 1/I/L …) */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

interface Pending {
  code: string;
  expiresAt: number;
  approved?: { id: number; key: string };
}

const g = globalThis as unknown as { __udTvPairing?: Map<string, Pending> };
/** Key: secret known only to the requesting TV */
const pending = (g.__udTvPairing ??= new Map());

function prune() {
  const now = Date.now();
  pending.forEach((p, secret) => {
    if (p.expiresAt < now) pending.delete(secret);
  });
}

export function startPairing(): { code: string; secret: string } {
  prune();
  if (pending.size >= MAX_PENDING) pending.delete(pending.keys().next().value!);
  const used = new Set(Array.from(pending.values(), (p) => p.code));
  let code: string;
  do code = Array.from({ length: TV_CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  while (used.has(code));
  const secret = randomBytes(32).toString('base64url');
  pending.set(secret, { code, expiresAt: Date.now() + TTL_MS });
  return { code, secret };
}

/** Admin side: confirms the code shown on the TV. */
export function approvePairing(code: string, name: string): boolean {
  prune();
  const entry = Array.from(pending.values()).find((p) => p.code === code && !p.approved);
  if (!entry) return false;
  entry.approved = createTvDevice(name);
  return true;
}

/** TV side: null = unknown/expired, 'waiting' = not confirmed yet, otherwise the access (once). */
export function claimPairing(secret: string): { id: number; key: string } | 'waiting' | null {
  prune();
  const entry = pending.get(secret);
  if (!entry) return null;
  if (!entry.approved) return 'waiting';
  pending.delete(secret);
  return entry.approved;
}
