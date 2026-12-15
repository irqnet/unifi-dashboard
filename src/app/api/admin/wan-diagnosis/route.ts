import { NextResponse } from 'next/server';
import { requireRole } from '@/lib/auth';
import { resolveSite } from '@/lib/site';
import { buildWanDiagnosis } from '@/lib/unifi/aggregate';
import { apiError } from '@/lib/i18n/server';

export const dynamic = 'force-dynamic';

/** Live breakdown of the WAN traffic outside the groups ("Other / gateway"). */
export async function GET(req: Request) {
  const auth = await requireRole('admin');
  if ('error' in auth) return auth.error;
  const site = await resolveSite(new URL(req.url).searchParams.get('site'));
  if (!site) return apiError('api.unknownSite', 404);
  return NextResponse.json({ site, ...(await buildWanDiagnosis(site)) });
}
