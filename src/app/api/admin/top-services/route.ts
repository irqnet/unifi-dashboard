import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { dpiStatus } from '@/lib/dpi';
import { apiError } from '@/lib/i18n/server';
import { resolveSite } from '@/lib/site';

export const dynamic = 'force-dynamic';

/** Status of the DPI readings for "Top services per household" (admin area). */
export async function GET(req: Request) {
  const auth = await requireRole('admin');
  if ('error' in auth) return auth.error;
  const site = await resolveSite(new URL(req.url).searchParams.get('site'));
  if (!site) return apiError('api.unknownSite', 404);
  return NextResponse.json(dpiStatus(site), { headers: { 'Cache-Control': 'no-store' } });
}
