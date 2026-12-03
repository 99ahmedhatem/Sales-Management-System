// The "distribution state" filter of the clients list: unassigned · a manager · sales · telesales ·
// any user · one named user. Shared by the admin leads page and the manager page (scoped to his team).
// No database columns of its own: the buckets are built from the users the page already loaded.

export interface FilterUser {
  id: string;
  fullName: string;
  role: string;
  status: 'active' | 'inactive';
}

/** No client can have this id, so a filter with nobody in it returns zero rows instead of every row. */
const NO_MATCH_ID = '00000000-0000-0000-0000-000000000000';

export const DISTRIBUTION_FILTER_OPTIONS = [
  { value: '', label: 'All Assignments' },
  { value: 'unassigned', label: 'Not distributed' },
  { value: 'manager', label: 'Distributed to a manager' },
  { value: 'sales', label: 'Distributed to sales' },
  { value: 'telesales', label: 'Distributed to telesales' },
  { value: 'any_user', label: 'Distributed to any user' },
];

/**
 * Active user ids per role bucket. "Telesales + Sales" counts in both sales and telesales,
 * because that person does both jobs.
 */
export function distributionBuckets(users: FilterUser[]): Record<string, string[]> {
  const active = users.filter(u => u.status === 'active');
  return {
    manager: active.filter(u => u.role === 'manager').map(u => u.id),
    sales: active.filter(u => u.role === 'sales' || u.role === 'sales_telesales').map(u => u.id),
    telesales: active.filter(u => u.role === 'telesales' || u.role === 'sales_telesales').map(u => u.id),
  };
}

/** The filter options plus one entry per active user ("user:<id>"), under a group heading. */
export function distributionOptionsWithUsers(
  users: FilterUser[],
  extra: { value: string; label: string }[] = [],
): { value: string; label: string; group?: string }[] {
  const people = users
    .filter(u => u.status === 'active')
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'))
    .map(u => ({ value: `user:${u.id}`, label: u.fullName, group: 'One user' }));
  return [...DISTRIBUTION_FILTER_OPTIONS, ...extra, ...people];
}

/**
 * Adds the distribution condition to a leads query. `filter` is the Select's value;
 * '' leaves the query untouched. Use it for the list, the Excel export and "Select first N" alike,
 * so what you export is what you see.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applyDistributionFilter(query: any, filter: string, users: FilterUser[]) {
  if (!filter) return query;
  if (filter === 'unassigned') return query.is('assigned_to', null);
  if (filter.startsWith('user:')) return query.eq('assigned_to', filter.slice(5));
  if (filter === 'any_user') return query.not('assigned_to', 'is', null);
  const ids = distributionBuckets(users)[filter] ?? [];
  return ids.length ? query.in('assigned_to', ids) : query.eq('id', NO_MATCH_ID);
}
