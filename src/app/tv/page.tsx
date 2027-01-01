import { TvPairing } from '@/components/tv/TvPairing';
import { defaultRefreshMs } from '@/lib/refresh';

export const dynamic = 'force-dynamic';

/** Entry point of the TV apps (webOS, Android TV): shows a pairing code or, once connected, the TV view. */
export default function TvPage() {
  return <TvPairing refreshMs={Math.max(10_000, defaultRefreshMs())} />;
}
