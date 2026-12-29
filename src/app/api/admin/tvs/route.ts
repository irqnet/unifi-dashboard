import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { listTvDevices } from '@/lib/db';
import { apiError } from '@/lib/i18n/server';
import { approvePairing } from '@/lib/tv-pairing';
import { readJson } from '@/lib/validate';

export const dynamic = 'force-dynamic';

export async function GET() {
  const auth = await requireRole('admin');
  if ('error' in auth) return auth.error;
  return NextResponse.json({ tvs: listTvDevices() });
}

/** Confirms the code a TV is showing: { code, name } */
export async function POST(req: Request) {
  const auth = await requireRole('admin');
  if ('error' in auth) return auth.error;
  const body = (await readJson(req)) as { code?: unknown; name?: unknown } | null;
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) return apiError('validate.nameRequired', 400);
  if (name.length > 80) return apiError('validate.nameTooLong', 400);
  const code = typeof body?.code === 'string' ? body.code.replace(/[\s-]/g, '').toUpperCase() : '';
  if (!approvePairing(code, name)) return apiError('api.badTvCode', 404);
  return NextResponse.json({ tvs: listTvDevices() }, { status: 201 });
}
