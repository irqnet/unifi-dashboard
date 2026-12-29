'use client';

import { Plus, Tv } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useI18n, useT } from '@/components/i18n/I18nProvider';
import { DeleteRow, EmptyRow, FieldRow, Group, LinkButton, Row, Sheet, TextInput, type Api } from './ui';

interface TvRow {
  id: number;
  name: string;
  lastSeenAt: number | null;
}

function ConnectSheet({ onSave, onCancel }: { onSave: (code: string, name: string) => Promise<string | null>; onCancel: () => void }) {
  const t = useT();
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (code.length !== 6) return setError(t('tvs.codeRequired'));
    if (!name.trim()) return setError(t('validate.nameRequired'));
    setBusy(true);
    setError(null);
    const err = await onSave(code, name.trim());
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Sheet title={t('tvs.connect')} onCancel={onCancel} onSubmit={() => void submit()} busy={busy} error={error}>
      <Group footer={t('tvs.codeHint')}>
        <FieldRow label={t('tvs.code')} htmlFor="tv-code">
          <TextInput
            id="tv-code"
            value={code}
            maxLength={8}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="font-mono uppercase"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
          />
        </FieldRow>
        <FieldRow label={t('common.name')} htmlFor="tv-name">
          <TextInput id="tv-name" value={name} maxLength={80} placeholder={t('tvs.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
        </FieldRow>
      </Group>
    </Sheet>
  );
}

/** TVs paired with the webOS app (part of the "Users" section). */
export function TvSection({ api, reloadSignal, onError }: { api: Api; reloadSignal: number; onError: (e: string | null) => void }) {
  const { t, tag } = useI18n();
  const [tvs, setTvs] = useState<TvRow[]>([]);
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const reload = useCallback(async () => {
    const res = await api<{ tvs: TvRow[] }>('/api/admin/tvs');
    if (res.data) setTvs(res.data.tvs);
    if (res.error) onError(res.error);
  }, [api, onError]);

  useEffect(() => {
    void reload();
  }, [reload, reloadSignal]);

  const close = () => {
    setEditing(null);
    setConfirmDelete(false);
  };

  const connect = async (code: string, name: string) => {
    const res = await api<{ tvs: TvRow[] }>('/api/admin/tvs', { method: 'POST', body: JSON.stringify({ code, name }) });
    if (res.error) return res.error;
    close();
    await reload();
    return null;
  };

  const remove = async (id: number) => {
    const res = await api(`/api/admin/tvs/${id}`, { method: 'DELETE' });
    if (res.error) onError(res.error);
    close();
    await reload();
  };

  const seen = (tv: TvRow) =>
    tv.lastSeenAt
      ? t('tvs.lastSeen', { date: new Date(tv.lastSeenAt).toLocaleString(tag, { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) })
      : t('tvs.neverSeen');
  const editTv = typeof editing === 'number' ? tvs.find((x) => x.id === editing) : undefined;
  const connectButton = (
    <LinkButton onClick={() => setEditing('new')}>
      <Plus className="mr-0.5 inline h-3.5 w-3.5" />
      {t('tvs.connect')}
    </LinkButton>
  );

  return (
    <>
      <Group title={t('tvs.title')} footer={t('tvs.footer')} aside={tvs.length ? connectButton : undefined}>
        {!tvs.length && <EmptyRow action={connectButton}>{t('tvs.empty')}</EmptyRow>}
        {tvs.map((tv) => (
          <Row
            key={tv.id}
            icon={
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5e5ce6] text-white">
                <Tv className="h-4 w-4" />
              </span>
            }
            title={tv.name}
            subtitle={seen(tv)}
            onClick={() => setEditing(tv.id)}
          />
        ))}
      </Group>

      {editing === 'new' && <ConnectSheet onSave={connect} onCancel={close} />}
      {editTv && (
        <Sheet title={t('tvs.edit')} onCancel={close} onSubmit={close} busy={false} error={null}>
          <Group>
            <Row title={editTv.name} subtitle={seen(editTv)} />
          </Group>
          <DeleteRow
            label={t('tvs.delete')}
            confirming={confirmDelete}
            onAsk={() => setConfirmDelete(true)}
            onCancel={() => setConfirmDelete(false)}
            onConfirm={() => void remove(editTv.id)}
            hint={t('tvs.deleteHint')}
          />
        </Sheet>
      )}
    </>
  );
}
