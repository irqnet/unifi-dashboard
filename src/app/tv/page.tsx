import { TvPairing } from '@/components/tv/TvPairing';

export const dynamic = 'force-dynamic';

/** Entry point of the webOS app: signs the TV in or shows a pairing code. */
export default function TvPage() {
  return <TvPairing />;
}
