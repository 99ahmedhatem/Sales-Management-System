import { useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';

/** What a row needs for the contact controls. Matches the summary columns the 073 trigger keeps on `leads`. */
export interface ContactState {
  id: string;
  lastContactAt?: string;
  lastChannel?: string;
  repliedAt?: string;
  isInterested?: boolean | null;
  nextFollowUpAt?: string;
  followUpNote?: string;
}

/** A leads row (snake_case, straight from Supabase) → the shape the controls want. */
export function contactStateFromRow(row: {
  id: string;
  last_contact_at?: string | null;
  last_channel?: string | null;
  replied_at?: string | null;
  is_interested?: boolean | null;
  next_follow_up_at?: string | null;
  follow_up_note?: string | null;
}): ContactState {
  return {
    id: row.id,
    lastContactAt: row.last_contact_at ?? undefined,
    lastChannel: row.last_channel ?? undefined,
    repliedAt: row.replied_at ?? undefined,
    isInterested: row.is_interested ?? null,
    nextFollowUpAt: row.next_follow_up_at ?? undefined,
    followUpNote: row.follow_up_note ?? undefined,
  };
}

/**
 * Both controls in one cell, with the row's contact state kept in a map outside the
 * lead object — so a screen can show them without changing its own Lead type.
 */
export function ContactCell({ state, onChanged }: {
  state: ContactState;
  onChanged: (patch: Partial<ContactState>) => void;
}) {
  return (
    <div className="flex flex-col items-start gap-1">
      <ContactControls lead={state} onChanged={onChanged} />
      <FollowUpControl lead={state} onChanged={onChanged} />
    </div>
  );
}

// لون لكل قناة: الصف كله رمادي، فاللون هو اللي بيخلّي الأزرار دي تتلقط بالعين،
// وبيفرّق بين الواتس والمكالمة من غير ما حد يقرا.
const CHANNELS: { key: string; label: string; icon: string; color: string; ring: string }[] = [
  { key: 'whatsapp', label: 'WhatsApp', icon: '💬', color: '#25d366', ring: '#25d366' },
  { key: 'call', label: 'Call', icon: '📞', color: '#64a0ff', ring: '#64a0ff' },
];

function shortAgo(iso: string | undefined, t: (k: string, v?: Record<string, string | number>) => string): string {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return t('Just now');
  if (mins < 60) return t('{n} min ago', { n: mins });
  const hours = Math.round(mins / 60);
  if (hours < 24) return t('{n} h ago', { n: hours });
  return t('{n} d ago', { n: Math.round(hours / 24) });
}

/**
 * The contact controls on a client row (073): which channel we used, whether they replied,
 * and whether they were interested. Every click stamps its own time in the database —
 * nobody types a timestamp.
 *
 * `onChanged` should reload the row so the summary columns come back fresh.
 */
export function ContactControls({ lead, onChanged, compact = false }: {
  lead: ContactState;
  onChanged: (patch: Partial<ContactState>) => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  const run = async (key: string, fn: () => Promise<{ error: { message: string } | null }>) => {
    setBusy(key); setErr('');
    const { error } = await fn();
    setBusy('');
    if (error) setErr(error.message);
  };

  const logChannel = (channel: string) => run(channel, async () => {
    const { error } = await supabase.rpc('log_contact', { p_lead: lead.id, p_channel: channel });
    if (!error) onChanged({ lastContactAt: new Date().toISOString(), lastChannel: channel });
    return { error };
  });

  const toggleReplied = () => run('replied', async () => {
    const on = !lead.repliedAt;
    const { error } = await supabase.rpc('set_contact_replied', { p_lead: lead.id, p_on: on });
    if (!error) onChanged({ repliedAt: on ? new Date().toISOString() : undefined });
    return { error };
  });

  // Three states on purpose: interested, not interested, and not decided yet.
  const setInterest = (value: boolean) => run('interest', async () => {
    const next = lead.isInterested === value ? null : value;
    const { error } = await supabase.rpc('set_contact_interested', { p_lead: lead.id, p_value: next });
    if (!error) onChanged({ isInterested: next });
    return { error };
  });

  const replied = !!lead.repliedAt;

  return (
    <div className="inline-flex flex-col items-start gap-1" onClick={e => e.stopPropagation()}>
      <div className="inline-flex items-center gap-1">
        {CHANNELS.map(c => (
          <button
            key={c.key}
            type="button"
            disabled={!!busy}
            title={t('Log a {channel} contact', { channel: t(c.label) })}
            onClick={() => void logChannel(c.key)}
            style={lead.lastChannel === c.key
              ? { borderColor: c.ring, backgroundColor: `${c.ring}22` }
              : { borderColor: `${c.ring}55` }}
            className="flex h-6 w-6 items-center justify-center rounded border text-xs transition-colors hover:brightness-125 disabled:opacity-50"
          >
            <span aria-hidden="true">{c.icon}</span>
          </button>
        ))}

        <button
          type="button"
          disabled={!!busy}
          aria-pressed={replied}
          title={replied ? t('Replied at {when}', { when: new Date(lead.repliedAt!).toLocaleString() }) : t('Mark that they replied')}
          onClick={() => void toggleReplied()}
          className={`rounded border px-2 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
            replied
              ? 'border-[#64dc78]/50 bg-[#64dc78]/10 text-[#64dc78]'
              : 'border-[#2a2a2a] text-[#6b6b6b] hover:border-[#4a4a4a] hover:text-white'
          }`}
        >
          {t('Replied')}
        </button>

        <button
          type="button"
          disabled={!!busy}
          aria-pressed={lead.isInterested === true}
          title={t('Interested')}
          onClick={() => void setInterest(true)}
          className={`rounded border px-2 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
            lead.isInterested === true
              ? 'border-[#dfff03]/50 bg-[#dfff03]/10 text-[#dfff03]'
              : 'border-[#2a2a2a] text-[#6b6b6b] hover:border-[#4a4a4a] hover:text-white'
          }`}
        >
          {t('Interested')}
        </button>

        <button
          type="button"
          disabled={!!busy}
          aria-pressed={lead.isInterested === false}
          title={t('Not interested')}
          onClick={() => void setInterest(false)}
          className={`rounded border px-1.5 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
            lead.isInterested === false
              ? 'border-[#ff6b6b]/50 bg-[#ff6b6b]/10 text-[#ff6b6b]'
              : 'border-[#2a2a2a] text-[#6b6b6b] hover:border-[#4a4a4a] hover:text-white'
          }`}
        >
          ✕
        </button>
      </div>

      {!compact && lead.lastContactAt && (
        <span className="text-[10px] text-[#6b6b6b]">
          {t('Last contact: {when}', { when: shortAgo(lead.lastContactAt, t) })}
        </span>
      )}
      {err && <span className="text-[10px] text-[#ff6b6b]" dir="auto">{err}</span>}
    </div>
  );
}

/**
 * Sets the follow-up date. "Suggest" asks the database for the hour this client
 * actually replies at, so the reminder lands when they are reachable.
 */
export function FollowUpControl({ lead, onChanged }: {
  lead: ContactState;
  onChanged: (patch: Partial<ContactState>) => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const due = lead.nextFollowUpAt && new Date(lead.nextFollowUpAt) <= new Date();

  const openPanel = () => {
    setOpen(true); setErr('');
    setValue(lead.nextFollowUpAt ? toLocalInput(lead.nextFollowUpAt) : '');
    setNote(lead.followUpNote ?? '');
  };

  const suggest = async () => {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('suggest_follow_up', { p_lead: lead.id, p_days: 2 });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    if (data?.suggested_at) { setValue(toLocalInput(data.suggested_at)); setHint(String(data.reason ?? '')); }
  };

  const save = async (clear = false) => {
    setBusy(true); setErr('');
    const at = clear || !value ? null : new Date(value).toISOString();
    const { error } = await supabase.rpc('set_follow_up', { p_lead: lead.id, p_at: at, p_note: note || null });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    onChanged({ nextFollowUpAt: at ?? undefined, followUpNote: note || undefined });
    setOpen(false);
  };

  return (
    <div className="inline-block" onClick={e => e.stopPropagation()}>
      <button
        type="button"
        onClick={openPanel}
        title={lead.nextFollowUpAt ? new Date(lead.nextFollowUpAt).toLocaleString() : t('Set a follow-up')}
        className={`rounded border px-2 py-0.5 text-[11px] transition-colors ${
          due
            ? 'border-[#ff9f43]/50 bg-[#ff9f43]/10 text-[#ff9f43]'
            : lead.nextFollowUpAt
              ? 'border-[#2a2a2a] text-[#a0a0a0]'
              : 'border-[#2a2a2a] text-[#6b6b6b] hover:border-[#4a4a4a] hover:text-white'
        }`}
      >
        {due ? t('Follow up now') : lead.nextFollowUpAt ? t('Follow-up set') : t('Follow up')}
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-64 rounded-lg border border-[#2a2a2a] bg-[#141414] p-3 shadow-xl">
          <label className="mb-1 block text-[11px] text-[#a0a0a0]">{t('Follow-up time')}</label>
          <input
            type="datetime-local"
            value={value}
            onChange={e => setValue(e.target.value)}
            className="mb-2 w-full rounded border border-[#2a2a2a] bg-[#0c0c0c] px-2 py-1 text-xs text-white"
          />
          <input
            type="text"
            value={note}
            placeholder={t('Note (optional)')}
            onChange={e => setNote(e.target.value)}
            className="mb-2 w-full rounded border border-[#2a2a2a] bg-[#0c0c0c] px-2 py-1 text-xs text-white"
          />
          {hint && <p className="mb-2 text-[10px] text-[#6b6b6b]" dir="auto">{hint}</p>}
          {err && <p className="mb-2 text-[10px] text-[#ff6b6b]" dir="auto">{err}</p>}
          <div className="flex flex-wrap gap-1.5">
            <button type="button" disabled={busy} onClick={() => void suggest()}
              className="rounded border border-[#2a2a2a] px-2 py-1 text-[11px] text-[#a0a0a0] hover:text-white disabled:opacity-50">
              {t('Suggest a time')}
            </button>
            <button type="button" disabled={busy} onClick={() => void save(false)}
              className="rounded bg-[#dfff03] px-2 py-1 text-[11px] font-medium text-black disabled:opacity-50">
              {t('Save')}
            </button>
            {lead.nextFollowUpAt && (
              <button type="button" disabled={busy} onClick={() => void save(true)}
                className="rounded border border-[#2a2a2a] px-2 py-1 text-[11px] text-[#6b6b6b] hover:text-white disabled:opacity-50">
                {t('Clear')}
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)}
              className="rounded px-2 py-1 text-[11px] text-[#6b6b6b] hover:text-white">
              {t('Cancel')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** ISO → the value a datetime-local input wants, in the browser's own timezone. */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
