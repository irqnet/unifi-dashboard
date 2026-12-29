import { NextResponse } from 'next/server';
import { getClientIp, getSession, rateLimited } from '@/lib/auth';
import { apiError } from '@/lib/i18n/server';
import { SESSION_COOKIE, TV_SESSION_DAYS, createTvSessionToken, sessionCookieOptions } from '@/lib/session';
import { claimPairing, startPairing } from '@/lib/tv-pairing';
import { readJson } from '@/lib/validate';

export const dynamic = 'force-dynamic';

async function signedIn(tv: { id: number; key: string }) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await createTvSessionToken(tv), sessionCookieOptions(TV_SESSION_DAYS * 24 * 3600));
  return res;
}

/**
 * Sign-in of the TV app:
 *  - valid TV session        → { ok: true }, session extended
 *  - { secret } (polling)    → { ok: true } once confirmed, { waiting: true } or 410 if expired
 *  - otherwise               → { code, secret } to show on the TV
 */
export async function POST(req: Request) {
  const body = (await readJson(req)) as { secret?: unknown } | null;
  if (typeof body?.secret === 'string') {
    const result = claimPairing(body.secret);
    if (result === 'waiting') return NextResponse.json({ waiting: true });
    return result ? signedIn(result) : NextResponse.json({ expired: true }, { status: 410 });
  }

  const session = await getSession();
  if (session?.tv) return signedIn(session.tv);

  if (rateLimited(`tv:${(await getClientIp()) || 'unknown'}`)) return apiError('api.tooManyAttempts', 429);
  return NextResponse.json(startPairing());
}
