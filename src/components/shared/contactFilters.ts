// Filters for contact tracking (073): when we last reached out, through which channel,
// whether they replied and whether they were interested.
// Shared by the clients list and the Excel export so both always show the same rows.

type Query = {
  gte: (c: string, v: string) => Query;
  lt: (c: string, v: string) => Query;
  eq: (c: string, v: unknown) => Query;
  is: (c: string, v: null) => Query;
  not: (c: string, op: string, v: unknown) => Query;
};

/**
 * The summary columns the 073 trigger keeps on `leads`. Add this to any leads select
 * that shows the contact controls or uses the contact filters — the filters run in the
 * database, so a list that filters on them must also be able to read them.
 */
export const CONTACT_COLUMNS =
  'last_contact_at, last_contact_by, last_channel, replied_at, is_interested, contact_attempts_count, next_follow_up_at, follow_up_note';

export const CONTACT_DATE_FILTER_OPTIONS = [
  { value: '', label: 'Any contact date' },
  { value: 'today', label: 'Contacted today' },
  { value: 'yesterday', label: 'Contacted yesterday' },
  { value: 'last7', label: 'Contacted in 7 days' },
  { value: 'last30', label: 'Contacted in 30 days' },
  { value: 'never', label: 'Never contacted' },
];

export const CHANNEL_FILTER_OPTIONS = [
  { value: '', label: 'Any channel' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'call', label: 'Call' },
  { value: 'email', label: 'Email' },
  { value: 'visit', label: 'Visit' },
];

export const REPLIED_FILTER_OPTIONS = [
  { value: '', label: 'Replied or not' },
  { value: 'yes', label: 'Replied' },
  { value: 'no', label: 'No reply' },
];

export const INTERESTED_FILTER_OPTIONS = [
  { value: '', label: 'Interest: any' },
  { value: 'yes', label: 'Interested' },
  { value: 'no', label: 'Not interested' },
  { value: 'unknown', label: 'Not decided yet' },
];

export const FOLLOW_UP_FILTER_OPTIONS = [
  { value: '', label: 'Any follow-up' },
  { value: 'due', label: 'Follow-up due' },
  { value: 'upcoming', label: 'Follow-up upcoming' },
  { value: 'none', label: 'No follow-up set' },
];

export interface ContactFilters {
  contactDate: string;
  channel: string;
  replied: string;
  interested: string;
  followUp: string;
}

export const EMPTY_CONTACT_FILTERS: ContactFilters = {
  contactDate: '', channel: '', replied: '', interested: '', followUp: '',
};

export function hasContactFilters(f: ContactFilters): boolean {
  return !!(f.contactDate || f.channel || f.replied || f.interested || f.followUp);
}

/** Local midnight, so "today" means the user's day and not UTC's. */
function startOfDay(daysAgo = 0): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString();
}

export function applyContactFilters<Q extends Query>(query: Q, f: ContactFilters): Q {
  let q = query;

  switch (f.contactDate) {
    case 'today': q = q.gte('last_contact_at', startOfDay(0)) as Q; break;
    case 'yesterday':
      q = q.gte('last_contact_at', startOfDay(1)).lt('last_contact_at', startOfDay(0)) as Q;
      break;
    case 'last7': q = q.gte('last_contact_at', startOfDay(7)) as Q; break;
    case 'last30': q = q.gte('last_contact_at', startOfDay(30)) as Q; break;
    case 'never': q = q.is('last_contact_at', null) as Q; break;
  }

  if (f.channel) q = q.eq('last_channel', f.channel) as Q;

  if (f.replied === 'yes') q = q.not('replied_at', 'is', null) as Q;
  if (f.replied === 'no') q = q.is('replied_at', null) as Q;

  if (f.interested === 'yes') q = q.eq('is_interested', true) as Q;
  if (f.interested === 'no') q = q.eq('is_interested', false) as Q;
  if (f.interested === 'unknown') q = q.is('is_interested', null) as Q;

  if (f.followUp === 'due') q = q.not('next_follow_up_at', 'is', null).lt('next_follow_up_at', new Date().toISOString()) as Q;
  if (f.followUp === 'upcoming') q = q.gte('next_follow_up_at', new Date().toISOString()) as Q;
  if (f.followUp === 'none') q = q.is('next_follow_up_at', null) as Q;

  return q;
}
