'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { AuthShell } from '@/components/ui/AuthShell';
import { TvDashboard } from './TvDashboard';
import { enableTvMode } from './tv-mode';

const POLL_MS = 3000;
const RETRY_MS = 5000;

const post = (body: object) =>
  fetch('/api/auth/tv', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' });

export function TvPairing({ refreshMs }: { refreshMs: number }) {
  const t = useT();
  const [code, setCode] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    enableTvMode();
    let secret: string | null = null;
    let timer = 0;
    let stopped = false;

    // One request at a time: sign in or get a code, then poll until an admin confirms it
    const step = async () => {
      let delay = POLL_MS;
      try {
        const res = await post(secret ? { secret } : {});
        if (stopped) return;
        if (res.status === 410) {
          secret = null;
          setCode(null);
          delay = 0;
        } else if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        } else {
          const data = (await res.json()) as { ok?: boolean; code?: string; secret?: string };
          if (stopped) return;
          if (data.ok) {
            setConnected(true);
            return;
          }
          if (data.code && data.secret) {
            secret = data.secret;
            setCode(data.code);
          }
        }
        setOffline(false);
      } catch {
        if (stopped) return;
        setOffline(true);
        delay = RETRY_MS;
      }
      timer = window.setTimeout(() => void step(), delay);
    };
    // Deferred, so the double mount in development does not request two codes
    timer = window.setTimeout(() => void step(), 0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  if (connected) return <TvDashboard refreshMs={refreshMs} />;

  return (
    <AuthShell title={t('tv.title')} subtitle={t('tv.subtitle')}>
      {code ? (
        <>
          <p className="text-sm text-noc-soft">{t('tv.instructions')}</p>
          <div className="my-6 text-center font-mono text-5xl font-semibold tracking-[0.15em] text-noc-strong" data-testid="tv-code">
            {code}
          </div>
          <p className="text-center text-sm text-noc-muted">{offline ? t('tv.retrying') : t('tv.waiting')}</p>
        </>
      ) : (
        <p className="py-6 text-center text-sm text-noc-muted">{offline ? t('tv.retrying') : t('tv.connecting')}</p>
      )}
    </AuthShell>
  );
}
