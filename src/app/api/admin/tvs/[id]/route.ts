import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { deleteTvDevice } from '@/lib/db';
import { apiError } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole('admin');
  if ('error' in auth) return auth.error;
  const id = Number.parseInt((await params).id, 10);
  if (!Number.isInteger(id) || id <= 0) return apiError('api.badId', 400);
  if (!deleteTvDevice(id)) return apiError('api.tvNotFound', 404);
  return NextResponse.json({ ok: true });
}
