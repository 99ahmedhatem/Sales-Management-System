// The contact-tracking filter bar (073), shared by every role's client list.
// One place to change, so the admin, the manager, the sales and the telesales screens
// never drift apart on what "contacted today" means.

import { useState } from 'react';
import { Select } from '../ui';
import {
  CHANNEL_FILTER_OPTIONS,
  CONTACT_DATE_FILTER_OPTIONS,
  ContactFilters,
  EMPTY_CONTACT_FILTERS,
  FOLLOW_UP_FILTER_OPTIONS,
  INTERESTED_FILTER_OPTIONS,
  REPLIED_FILTER_OPTIONS,
} from './contactFilters';

/**
 * Holds the five contact filters as one object, plus a `key` string to put in a
 * useEffect dependency list (so the list reloads from page 0 when a filter changes).
 */
export function useContactFilters() {
  const [filters, setFilters] = useState<ContactFilters>(EMPTY_CONTACT_FILTERS);
  const set = (patch: Partial<ContactFilters>) => setFilters(cur => ({ ...cur, ...patch }));
  const key = [filters.contactDate, filters.channel, filters.replied, filters.interested, filters.followUp].join('|');
  return { filters, set, key, clear: () => setFilters(EMPTY_CONTACT_FILTERS) };
}

export function ContactFilterBar({ filters, onChange }: {
  filters: ContactFilters;
  onChange: (patch: Partial<ContactFilters>) => void;
}) {
  return (
    <>
      <Select value={filters.contactDate} onChange={v => onChange({ contactDate: v })} options={CONTACT_DATE_FILTER_OPTIONS} className="w-44" />
      <Select value={filters.channel} onChange={v => onChange({ channel: v })} options={CHANNEL_FILTER_OPTIONS} className="w-36" />
      <Select value={filters.replied} onChange={v => onChange({ replied: v })} options={REPLIED_FILTER_OPTIONS} className="w-36" />
      <Select value={filters.interested} onChange={v => onChange({ interested: v })} options={INTERESTED_FILTER_OPTIONS} className="w-40" />
      <Select value={filters.followUp} onChange={v => onChange({ followUp: v })} options={FOLLOW_UP_FILTER_OPTIONS} className="w-40" />
    </>
  );
}
