import { TableSkeleton } from '../shared/motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { generateCode, Lead, User } from '../../data/mockData';
import { normalizeWebsite } from '../../lib/websiteKey';
import { loadMeetingsPage, Meeting } from '../../data/meetings';
import { dateLocale } from '../../i18n/locale';
import { Avatar, Button, RoleBadge, Card, KpiCard, Modal, Pagination, SearchInput, Select, StatusBadge, Table, Td, Tr, WebsiteLink } from '../ui';
import { EditablePhoneCell, LeadEmail, WebsiteStatusToggle } from '../shared/LeadRowControls';
import { SOCIAL_FILTER_OPTIONS, SocialCell, SocialEditModal, applySocialFilter, socialMapOf } from '../shared/LeadSocial';
import { DOMAIN_AGE_FILTER_OPTIONS, DomainAgeBadge, applyDomainAgeFilter } from '../shared/LeadDomainAge';
import { ADS_PIXELS_FILTER_OPTIONS, AdsPixelsBadge, applyAdsPixelsFilter } from '../shared/LeadAdsPixels';
import { SelectFirstN, fetchAllPages } from '../shared/LeadSelection';
import { QUALITY_FILTER_OPTIONS, REGION_OPTIONS } from '../shared/DistributeLeadsModal';
import { EMAIL_FILTER_OPTIONS, PHONE_FILTER_OPTIONS, SEGMENT_FILTER_OPTIONS, STATUS_FILTER_OPTIONS } from '../shared/leadFilterOptions';
import { distributionBuckets } from '../shared/distributionFilter';
import { LeadTypeFilter, applyLeadTypeFilter, useLeadTypes } from '../shared/LeadTypes';
import { WEBSITE_REASON_FILTER_OPTIONS, WEBSITE_STATUS_FILTER_OPTIONS } from '../shared/WebsiteChecks';
import ManagerAutoDistribute, { resultSummary } from './ManagerAutoDistribute';
import { toast } from '../shared/toast';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { recordActivity } from '../../data/activityLog';
import { createNotification } from '../../data/notifications';
import { useI18n } from '../../i18n/I18nProvider';
import { ClientLink } from '../shared/AppOverlays';
import ClientContact from '../shared/ClientContact';
import { AttendanceControl, formatMeetingDate, MeetingWhatsAppButton } from '../shared/MeetingActions';
import { usePermissions } from '../../hooks/usePermissions';
import { applyContactFilters, hasContactFilters } from '../shared/contactFilters';
import { ContactFilterBar, useContactFilters } from '../shared/ContactFilterBar';
import { ContactCell, ContactState, contactStateFromRow } from '../shared/ContactTracking';
import WhatsAppButton from '../shared/WhatsAppButton';
import { LeadReportButton } from '../shared/LeadReportButton';

const DISTRIBUTION_ROLES = ['telesales', 'sales', 'sales_telesales'];

/** manager_distribution_counts() can arrive as an object or a one-row array. */
function distributionCounts(data: unknown) {
  const row = (Array.isArray(data) ? data[0] : data) as { not_distributed?: number | string; distributed?: number | string } | null;
  return { notDistributed: Number(row?.not_distributed ?? 0), distributed: Number(row?.distributed ?? 0) };
}

interface Props {
  userId: string;
}

export default function ManagerDashboard({ userId }: Props) {
  const { t, lang } = useI18n();
  const { can } = usePermissions();
  const [users, setUsers] = useState<User[]>([]);
  const [allLeads, setAllLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const me = users.find(u => u.id === userId);

  // My team: all Sales/Telesales who have managerId = me
  const myTeam = users.filter(u => u.managerId === userId);

  // Team meetings come from the real meetings table (exact counts per sales agent).
  const [salesMeetingCounts, setSalesMeetingCounts] = useState<Record<string, { total: number; won: number }>>({});
  const [upcomingMeetings, setUpcomingMeetings] = useState<Meeting[]>([]);
  const teamMeetingTotal = Object.values(salesMeetingCounts).reduce((sum, row) => sum + row.total, 0);
  const won = Object.values(salesMeetingCounts).reduce((sum, row) => sum + row.won, 0);

  // Exact per-user lead counts (get_team_lead_stats), not just the leads on the current page.
  const [leadStats, setLeadStats] = useState<Record<string, { total: number; contacted: number; converted: number }>>({});
  const statsFor = (id: string) => leadStats[id] ?? { total: 0, contacted: 0, converted: 0 };
  const teamLeadTotal = Object.values(leadStats).reduce((sum, row) => sum + row.total, 0);
  const converted = Object.values(leadStats).reduce((sum, row) => sum + row.converted, 0);

  const [attendedCount, setAttendedCount] = useState(0);
  const [missedCount, setMissedCount] = useState(0);
  const patchMeeting = (id: string, patch: Partial<Meeting>) =>
    setUpcomingMeetings(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));

  const telesalesTeam = myTeam.filter(u => u.role === 'telesales' || u.role === 'sales_telesales');
  // Recipients: active telesales / sales / sales + telesales of the manager's own team (the DB rejects anyone else)
  const distributionTeam = myTeam
    .filter(u => DISTRIBUTION_ROLES.includes(u.role) && u.status === 'active')
    .map(u => ({ id: u.id, fullName: u.fullName, role: u.role }));
  const salesTeam = myTeam.filter(u => u.role === 'sales' || u.role === 'sales_telesales');

  // Distribute selected (to one or several team members)
  const [assignModal, setAssignModal] = useState(false);
  const [assignLeads, setAssignLeads] = useState<string[]>([]);
  const [assignTo, setAssignTo] = useState<string[]>([]);
  const [assignMaxOpen, setAssignMaxOpen] = useState('');
  const [selectedPoolLeads, setSelectedPoolLeads] = useState<string[]>([]);
  const [editingCustomerNumberId, setEditingCustomerNumberId] = useState<string | null>(null);
  const [editingCustomerNumber, setEditingCustomerNumber] = useState('');
  const [editingPhone, setEditingPhone] = useState('');
  // Filters: same as the admin leads page, inside the manager's scope (RLS: his clients + his team's)
  const [leadSearch, setLeadSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [leadStatus, setLeadStatus] = useState('');
  const [leadCountry, setLeadCountry] = useState('');
  const [leadTypeFilter, setLeadTypeFilter] = useState<string[]>([]);
  const [typeMatchAll, setTypeMatchAll] = useState(false);
  const { types: leadTypes } = useLeadTypes();
  const [leadQuality, setLeadQuality] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [websiteFilter, setWebsiteFilter] = useState('');
  const [websiteReasonFilter, setWebsiteReasonFilter] = useState('');
  // Distribution: '' = still with me (the default) · team · a role in my team · user:<id>
  const [distribution, setDistribution] = useState('');
  // 071: the email found on the client's site, and companies (B2B) / shops (B2C)
  const [emailFilter, setEmailFilter] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('');
  const [socialFilter, setSocialFilter] = useState('');
  // 108: عمر الدومين — الفلتر في الداتابيز
  const [domainAgeFilter, setDomainAgeFilter] = useState('');
  // 113: البكسلات الإعلانية — فلتر في الداتابيز
  const [adsFilter, setAdsFilter] = useState('');
  /** 102: العميل المفتوح له مودال حسابات السوشيال */
  const [socialLead, setSocialLead] = useState<Lead | null>(null);
  // 073: contact tracking — the five filters run in the database, the row state in its own map
  const contactF = useContactFilters();
  const [contactState, setContactState] = useState<Record<string, ContactState>>({});
  const [leadsLoading, setLeadsLoading] = useState(true);
  const leadsRequest = useRef(0);
  const [detailLead, setDetailLead] = useState<Lead | null>(null);
  const [leadPage, setLeadPage] = useState(0);
  const [totalTeamLeads, setTotalTeamLeads] = useState(0);
  const [receivedCount, setReceivedCount] = useState(0);
  const [distributedCount, setDistributedCount] = useState(0);
    const [workedClientCount, setWorkedClientCount] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [addClientOpen, setAddClientOpen] = useState(false);
  const [newClient, setNewClient] = useState(EMPTY_CLIENT);
  const [addingClient, setAddingClient] = useState(false);
  const [addClientError, setAddClientError] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [savingPhone, setSavingPhone] = useState(false);
  const pageSize = 100;
  useEffect(() => {
    async function loadManagerData() {
      setLoading(true);
      setErrorMsg('');
      const usersRes = await supabase.from('users').select('*');
      if (usersRes.error) {
        setErrorMsg(usersRes.error.message || 'Could not load manager data.');
      } else {
        const mappedUsers = (usersRes.data ?? []).map(row => ({
          id: row.id,
          username: row.username,
          fullName: row.full_name,
          role: row.role,
          status: row.status,
          email: row.email,
          lastLogin: row.last_login,
          managerId: row.manager_id ?? undefined,
        }));
        setUsers(mappedUsers);
        const teamIds = mappedUsers.filter(user => user.managerId === userId).map(user => user.id);
        const salesIds = mappedUsers.filter(user => user.managerId === userId && (user.role === 'sales' || user.role === 'sales_telesales')).map(user => user.id);
        const meetingCount = (salesId: string, outcome?: string) => {
          let query = supabase.from('meetings').select('id', { count: 'exact', head: true }).eq('assigned_sales_id', salesId);
          if (outcome) query = query.eq('outcome', outcome);
          return query;
        };
        // Meetings hosted by the manager himself or his team (061: a manager can host meetings too)
        const hostIds = [userId, ...teamIds];
        const now = new Date().toISOString();
        const [distributionRes, workedRes, leadStatsRes, upcomingRes, attendedRes, missedRes, ...salesCountRes] = await Promise.all([
          supabase.rpc('manager_distribution_counts'),
          teamIds.length ? supabase.rpc('get_worked_clients_count', { p_user_ids: teamIds }) : Promise.resolve({ data: 0, error: null }),
          supabase.rpc('get_team_lead_stats', { p_user_ids: [userId, ...teamIds] }),
          loadMeetingsPage({ page: 0, pageSize: 10, assignedSalesIds: [userId, ...salesIds], outcome: 'Scheduled', proposedAfter: now }),
          supabase.from('meetings').select('id', { count: 'exact', head: true }).in('assigned_sales_id', hostIds).not('attended_at', 'is', null),
          supabase.from('meetings').select('id', { count: 'exact', head: true }).in('assigned_sales_id', hostIds).is('attended_at', null).lt('proposed_date', now),
          ...salesIds.flatMap(id => [meetingCount(id), meetingCount(id, 'Deal Closed – Won')]),
        ]);
        const countError = distributionRes.error?.message || workedRes.error?.message
          || leadStatsRes.error?.message || upcomingRes.error || attendedRes.error?.message || missedRes.error?.message
          || salesCountRes.find(res => res.error)?.error?.message;
        if (countError) setErrorMsg(countError);
        setLeadStats(Object.fromEntries(((leadStatsRes.data ?? []) as { user_id: string; total: number; contacted: number; converted: number }[])
          .map(row => [row.user_id, { total: Number(row.total), contacted: Number(row.contacted), converted: Number(row.converted) }])));
        const counts = distributionCounts(distributionRes.data);
        setReceivedCount(counts.notDistributed);
        setDistributedCount(counts.distributed);
        setWorkedClientCount(Number(workedRes.data ?? 0));
        setUpcomingMeetings(upcomingRes.data ?? []);
        setAttendedCount(attendedRes.count ?? 0);
        setMissedCount(missedRes.count ?? 0);
        setSalesMeetingCounts(Object.fromEntries(salesIds.map((id, index) => [id, {
          total: salesCountRes[index * 2]?.count ?? 0,
          won: salesCountRes[index * 2 + 1]?.count ?? 0,
        }])));
      }
      setLoading(false);
    }
    loadManagerData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshVersion]);

  /** Active members of my own team — the only people my clients can be with, besides me. */
  const activeTeam = useMemo(() => myTeam.filter(u => u.status === 'active'), [myTeam]);

  const distributionOptions = useMemo(() => [
    { value: '', label: 'With me' },
    { value: 'team', label: 'Distributed to my team' },
    { value: 'sales', label: 'Distributed to sales' },
    { value: 'telesales', label: 'Distributed to telesales' },
    ...activeTeam
      .slice()
      .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'))
      .map(u => ({ value: `user:${u.id}`, label: u.fullName, group: 'One user' })),
  ], [activeTeam]);

  /** Whose clients the table shows. A role with nobody in it returns zero rows, never every row. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyDistribution = (query: any) => {
    if (!distribution) return query.eq('assigned_to', userId);
    if (distribution.startsWith('user:')) return query.eq('assigned_to', distribution.slice(5));
    const ids = distribution === 'team' ? activeTeam.map(u => u.id) : distributionBuckets(activeTeam)[distribution] ?? [];
    return ids.length ? query.in('assigned_to', ids) : query.eq('id', '00000000-0000-0000-0000-000000000000');
  };

  /**
   * Every list filter. By default the table shows only the clients still with the manager (assigned_to = me):
   * once he distributes one, it leaves this table and shows in "My Queue" (ManagerMyList) under the member's name.
   * The distribution filter brings a team member's (or a role's) clients into this table instead.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyLeadFilters = (query: any) => {
    let q = applyDistribution(query);
    const s = debouncedSearch.replace(/[%,()]/g, ' ').trim();
    if (s) q = q.or(`name.ilike.%${s}%,phone.ilike.%${s}%,company.ilike.%${s}%`);
    if (leadStatus) q = q.eq('status', leadStatus);
    if (leadCountry) q = q.eq('region', leadCountry);
    if (leadPhone === 'missing') q = q.is('phone', null);
    if (leadPhone === 'has') q = q.not('phone', 'is', null);
    q = applyLeadTypeFilter(q, leadTypeFilter, typeMatchAll);
    if (leadQuality) q = q.eq('data_quality', leadQuality);
    if (websiteFilter === 'working' || websiteFilter === 'not_working') q = q.eq('website_status', websiteFilter);
    if (websiteFilter === 'unchecked') q = q.not('website', 'is', null).is('website_checked_at', null).is('website_status', null);
    if (websiteReasonFilter) q = q.eq('website_check_category', websiteReasonFilter);
    if (emailFilter === 'has') q = q.not('email', 'is', null);
    if (emailFilter === 'missing') q = q.is('email', null);
    if (emailFilter === 'business') q = q.not('email', 'is', null).eq('email_enrich_note', 'found');
    if (segmentFilter === 'b2b') q = q.eq('is_b2b', true);
    if (segmentFilter === 'b2c') q = q.eq('is_b2b', false);
    q = applySocialFilter(q, socialFilter);
    q = applyDomainAgeFilter(q, domainAgeFilter);
    q = applyAdsPixelsFilter(q, adsFilter);
    q = applyContactFilters(q, contactF.filters);
    return q;
  };

  // Wait 300ms after typing before querying the database
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(leadSearch), 300);
    return () => clearTimeout(timer);
  }, [leadSearch]);

  const filtersKey = [debouncedSearch, leadStatus, leadCountry, leadTypeFilter.join(','), typeMatchAll, leadQuality, leadPhone, websiteFilter, websiteReasonFilter, distribution, emailFilter, segmentFilter, socialFilter, domainAgeFilter, adsFilter, contactF.key].join('|');
  useEffect(() => setLeadPage(0), [filtersKey]);

  // The leads table: filtered and paged on the server
  useEffect(() => {
    const reqId = ++leadsRequest.current;
    setLeadsLoading(true);
    (async () => {
      const { data, error, count } = await applyLeadFilters(supabase.from('leads').select('*', { count: 'exact' })
        .order('created_at', { ascending: false }).order('id', { ascending: false }))
        .range(leadPage * pageSize, (leadPage + 1) * pageSize - 1);
      if (reqId !== leadsRequest.current) return; // a newer request replaced this one
      if (error) setErrorMsg(error.message);
      else {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setAllLeads(((data ?? []) as any[]).map(row => ({
          id: row.id,
          customerNumber: row.customer_number ?? undefined,
          website: row.website ?? undefined,
          websiteStatus: row.website_status ?? undefined,
          websiteStatusSource: row.website_status_source ?? undefined,
          phoneSource: row.phone_source ?? undefined,
          quantity: row.quantity ?? 0,
          clientCode: row.client_code,
          name: row.name,
          phone: row.phone ?? '',
          company: row.company ?? undefined,
          region: row.region ?? undefined,
          source: row.source ?? undefined,
          isSallaStore: row.is_salla_store ?? false,
          email: row.email ?? undefined,
          emailSource: row.email_source ?? undefined,
          emailEnrichNote: row.email_enrich_note ?? undefined,
          social: socialMapOf(row),
          socialCount: row.social_count ?? 0,
          isB2b: row.is_b2b ?? undefined,
          dataQuality: row.data_quality ?? 'normal',
          status: row.status,
          assignedTo: row.assigned_to ?? undefined,
          assignedBy: row.assigned_by ?? undefined,
          notes: row.notes ?? undefined,
          callbackDate: row.callback_date ?? undefined,
          freeTrialEndDate: row.free_trial_end_date ?? undefined,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })));
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        setContactState(Object.fromEntries(((data ?? []) as any[]).map(row => [row.id as string, contactStateFromRow(row)])));
        setTotalTeamLeads(count ?? 0);
      }
      setLeadsLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadPage, refreshVersion, filtersKey]);

  useRealtimeRefresh(['leads', 'users', 'meetings'], () => setRefreshVersion(version => version + 1));

  const agentStats = telesalesTeam.map(agent => {
    const { total, contacted, converted: conv } = statsFor(agent.id);
    return { agent, total, contacted, converted: conv, rate: total ? Math.round(conv / total * 100) : 0 };
  });

  const salesStats = salesTeam.map(agent => {
    const { total, won: dealWon } = salesMeetingCounts[agent.id] ?? { total: 0, won: 0 };
    return { agent, total, won: dealWon, rate: total ? Math.round(dealWon / total * 100) : 0 };
  });

  const nameOf = (id: string) => users.find(u => u.id === id)?.fullName ?? '—';
  const openAssign = (leadIds: string[]) => {
    setAssignLeads(leadIds);
    setAssignTo(distributionTeam.length === 1 ? [distributionTeam[0].id] : []);
    setAssignMaxOpen('');
    setAssignModal(true);
  };

  /** Selected clients: one member = assign_leads; several = distribute_leads_evenly (spread evenly). */
  const handleAssign = async () => {
    if (!assignTo.length || assignLeads.length === 0 || assigning) return;
    setAssigning(true);
    setErrorMsg('');
    let moved = 0;
    let summary = '';
    if (assignTo.length === 1) {
      const { error } = await supabase.rpc('assign_leads', { p_lead_ids: assignLeads, p_assignee: assignTo[0] });
      if (error) { setErrorMsg(error.message); setAssigning(false); return; }
      moved = assignLeads.length;
      summary = `${nameOf(assignTo[0])} ${moved}`;
      await Promise.all(assignLeads.map(leadId => recordActivity({
        leadId,
        actorId: userId,
        actorName: me?.fullName || 'Manager',
        actorRole: 'manager',
        activityType: 'assignment',
        outcome: 'Assigned',
        notes: `Assigned to ${nameOf(assignTo[0])}`,
      })));
      await createNotification(assignTo[0], 'New leads assigned', `${moved} client(s) were assigned to you by ${me?.fullName || 'your manager'}.`);
    } else {
      const maxOpen = Math.floor(Number(assignMaxOpen));
      const { data, error } = await supabase.rpc('distribute_leads_evenly', {
        p_lead_ids: assignLeads,
        p_user_ids: assignTo,
        p_max_open_per_user: assignMaxOpen.trim() && maxOpen > 0 ? maxOpen : null,
      });
      if (error) { setErrorMsg(error.message); setAssigning(false); return; }
      const rows = ((data ?? []) as { user_id: string | null; assigned_count: number }[]).map(r => ({ user_id: r.user_id, assigned_count: Number(r.assigned_count) }));
      moved = rows.filter(r => r.user_id).reduce((sum, r) => sum + r.assigned_count, 0);
      summary = resultSummary(rows, nameOf);
    }
    const notMoved = assignLeads.length - moved;
    toast(moved ? t('{n} clients distributed: {list}', { n: moved, list: summary }) : t('No clients were distributed (none match, or everyone reached the limit).'), moved > 0);
    if (notMoved > 0) setErrorMsg(t('{n} of the selected clients were not distributed (limit reached, or not in your pool).', { n: notMoved }));
    setAssignModal(false);
    setAssignLeads([]);
    setAssignTo([]);
    setSelectedPoolLeads([]);
    setAssigning(false);
    setRefreshVersion(version => version + 1);
  };

  const saveCustomerNumber = async (leadId: string) => {
    const value = editingCustomerNumber.trim();
    const number = value ? Number(value) : null;
    if (number !== null && (!Number.isSafeInteger(number) || number <= 0)) {
      setErrorMsg('Customer number must be a positive whole number.');
      setEditingCustomerNumberId(null);
      return;
    }
    const { error } = await supabase.rpc('set_lead_customer_number', { target_lead_id: leadId, new_customer_number: number });
    if (error) { setErrorMsg(error.message); return; }
    setAllLeads(prev => prev.map(lead => lead.id === leadId ? { ...lead, customerNumber: number ?? undefined } : lead));
    setEditingCustomerNumberId(null);
  };

  const savePhone = async (leadId: string) => {
    if (savingPhone) return;
    const phone = editingPhone.trim();
    setSavingPhone(true);
    setErrorMsg('');
    const { error } = await supabase.from('leads').update({ phone: phone || null, phone_source: phone ? 'manual' : null, updated_at: new Date().toISOString() }).eq('id', leadId);
    setSavingPhone(false);
    if (error) { setErrorMsg(error.message); return; }
    setAllLeads(prev => prev.map(lead => lead.id === leadId ? { ...lead, phone } : lead));
    setRefreshVersion(version => version + 1);
  };

  const saveInlinePhone = async (lead: Lead, value: string) => {
    const phone = value.replace(/[^\d+]/g, '');
    const { error } = await supabase.from('leads').update({ phone: phone || null, phone_source: phone ? 'manual' : null, updated_at: new Date().toISOString() }).eq('id', lead.id);
    if (error) {
      setErrorMsg(error.message);
      throw new Error(error.message);
    }
    setAllLeads(prev => prev.map(item => item.id === lead.id ? { ...item, phone, phoneSource: phone ? 'manual' : undefined } : item));
  };

  const toggleWebsiteStatus = async (lead: Lead, nextStatus: 'working' | 'not_working') => {
    const previousStatus = lead.websiteStatus;
    setAllLeads(prev => prev.map(item => item.id === lead.id ? { ...item, websiteStatus: nextStatus, websiteStatusSource: 'manual' } : item));
    const { error } = await supabase.from('leads').update({ website_status: nextStatus, website_status_source: 'manual', updated_at: new Date().toISOString() }).eq('id', lead.id);
    if (error) {
      setAllLeads(prev => prev.map(item => item.id === lead.id ? { ...item, websiteStatus: previousStatus, websiteStatusSource: lead.websiteStatusSource } : item));
      setErrorMsg(error.message);
      throw new Error(error.message);
    }
  };

  const togglePoolLead = (leadId: string) => {
    setSelectedPoolLeads(prev => prev.includes(leadId) ? prev.filter(id => id !== leadId) : [...prev, leadId]);
  };
  // "Select all" = the leads on the current page only; selections on other pages stay.
  const allPoolSelected = allLeads.length > 0 && allLeads.every(lead => selectedPoolLeads.includes(lead.id));
  const toggleAllPoolLeads = () => {
    const pageIds = new Set(allLeads.map(lead => lead.id));
    setSelectedPoolLeads(prev => allPoolSelected ? prev.filter(id => !pageIds.has(id)) : [...new Set([...prev, ...pageIds])]);
  };
  const hasFilters = Boolean(leadSearch.trim() || leadStatus || leadCountry || leadTypeFilter.length || leadQuality || leadPhone || websiteFilter || websiteReasonFilter || distribution || emailFilter || segmentFilter || socialFilter || hasContactFilters(contactF.filters));
  const clearFilters = () => {
    setLeadSearch(''); setLeadStatus(''); setLeadCountry(''); setLeadTypeFilter([]); setLeadQuality(''); setLeadPhone(''); setWebsiteFilter(''); setWebsiteReasonFilter(''); setDistribution(''); setEmailFilter(''); setSegmentFilter(''); contactF.clear();
  };

  /** Manager adds a client himself: it is assigned to him, so he can work it or distribute it to his team. */
  const addClient = async () => {
    if (!newClient.name.trim() || addingClient) return;
    setAddingClient(true);
    setAddClientError('');
    const phone = newClient.phone.replace(/[^\d+]/g, '');
    const { error } = await supabase.from('leads').insert({
      client_code: generateCode('CLT'),
      name: newClient.name.trim(),
      phone: phone || null,
      phone_source: phone ? 'manual' : null,
      company: newClient.company.trim() || null,
      website: newClient.website.trim() || null,
      website_key: normalizeWebsite(newClient.website.trim()) || null,
      region: newClient.region.trim() || null,
      source: 'Manual',
      quantity: 0,
      data_quality: 'normal',
      status: 'New',
      assigned_to: userId,
    });
    setAddingClient(false);
    if (error) {
      setAddClientError(error.code === '23505' ? 'A lead with this website already exists, so nothing was added.' : error.message);
      return;
    }
    setNewClient(EMPTY_CLIENT);
    setAddClientOpen(false);
    setRefreshVersion(version => version + 1);
  };

  /** "Select first N": the manager's own clients not yet given to the team (assigned_to = me), with the current filters. */
  const selectFirstN = async (n: number) => {
    setErrorMsg('');
    try {
      const rows = await fetchAllPages((from, to) => applyLeadFilters(supabase.from('leads').select('id')
        .order('created_at', { ascending: false }).order('id', { ascending: false })).range(from, to), n);
      setSelectedPoolLeads(rows.map(row => row.id as string));
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Could not select clients.');
    }
  };

  if (loading) {
    return <div className="p-6 text-[#a0a0a0] text-sm"><TableSkeleton /></div>;
  }

  return (
    <div className="p-6 space-y-6">
      {errorMsg && <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-lg p-3 anim-banner">{t(errorMsg)}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-white text-2xl font-bold">{t('Team Overview')}</h1>
          <p className="text-[#6b6b6b] text-sm mt-0.5">{me?.fullName || t('Manager')} — {t('Manager')}</p>
        </div>
        <div className="flex gap-2">
          {can('leads.distribute') && (
            <Button variant="primary" size="sm" disabled={!selectedPoolLeads.length} onClick={() => openAssign(selectedPoolLeads)}>
              {t('Distribute Selected ({n})', { n: selectedPoolLeads.length })}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 anim-stagger">
        <KpiCard label="Clients Worked" value={workedClientCount} sub="Distinct team clients" />
        <KpiCard label="Team Members" value={myTeam.length} sub={t('{a} telesales · {b} sales', { a: telesalesTeam.length, b: salesTeam.length })} />
        <KpiCard label="Not distributed (with me)" value={receivedCount} sub="Waiting in your pool" />
        <KpiCard label="Distributed (to my team)" value={distributedCount} sub="You gave them to your team" />
        <KpiCard label="Converted" value={converted} accent sub={t('{n}% rate', { n: teamLeadTotal > 0 ? Math.round(converted / teamLeadTotal * 100) : 0 })} />
        <KpiCard label="Deals Won" value={won} sub={t('{n} total meetings', { n: teamMeetingTotal })} />
        <KpiCard label="Attended meetings" value={attendedCount} sub="You + your team" />
        <KpiCard label="Missed without attendance" value={missedCount} sub="Time passed, not marked attended" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Telesales Performance */}
        <Card className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-white font-semibold">{t('Telesales Team')}</h3>
          </div>
          {telesalesTeam.length === 0 && <p className="text-[#4a4a4a] text-sm">{t('No telesales agents assigned to your team.')}</p>}
          <div className="space-y-3">
            {agentStats.map(({ agent, total, contacted, converted, rate }) => (
              <div key={agent.id} className="p-3 bg-[#1a1a1a] rounded-lg">
                <div className="flex items-center gap-3 mb-2">
                  <Avatar name={agent.fullName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-white text-sm font-medium">{agent.fullName}</div>
                    <div className="text-[#6b6b6b] text-xs">{t('{a} leads · {b} contacted', { a: total, b: contacted })}</div>
                  </div>
                  <div className="text-end">
                    <div className="text-[#dfff03] font-bold text-lg font-mono">{rate}%</div>
                    <div className="text-[#6b6b6b] text-xs">{t('{n} cvt', { n: converted })}</div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#262626] rounded-full">
                  <div className="h-full bg-[#dfff03] rounded-full anim-bar" style={{ width: `${rate}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Sales Performance */}
        <Card className="p-5">
          <h3 className="text-white font-semibold mb-4">{t('Sales Team')}</h3>
          {salesTeam.length === 0 && <p className="text-[#4a4a4a] text-sm">{t('No sales agents assigned to your team.')}</p>}
          <div className="space-y-3">
            {salesStats.map(({ agent, total, won, rate }) => (
              <div key={agent.id} className="p-3 bg-[#1a1a1a] rounded-lg">
                <div className="flex items-center gap-3 mb-2">
                  <Avatar name={agent.fullName} size="md" />
                  <div className="flex-1 min-w-0">
                    <div className="text-white text-sm font-medium">{agent.fullName}</div>
                    <div className="text-[#6b6b6b] text-xs">{t('{a} meetings · {b} won', { a: total, b: won })}</div>
                  </div>
                  <div className="text-end">
                    <div className="text-[#64dc78] font-bold text-lg font-mono">{rate}%</div>
                    <div className="text-[#6b6b6b] text-xs">{t('win rate')}</div>
                  </div>
                </div>
                <div className="h-1.5 bg-[#262626] rounded-full">
                  <div className="h-full bg-[#64dc78] rounded-full anim-bar" style={{ width: `${rate}%` }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Auto distribution: the manager's clients spread evenly over the chosen team members */}
      {can('leads.distribute') && (
        <ManagerAutoDistribute team={distributionTeam} onDone={() => setRefreshVersion(version => version + 1)} />
      )}

      {/* Team Leads Table */}
      <Card className="p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-white font-semibold">{t('Clients ({n})', { n: totalTeamLeads.toLocaleString('en-US') })}</h3>
          {allLeads.length > 0 && (
            <button onClick={toggleAllPoolLeads} className="text-[#dfff03] text-xs hover:underline">
              {allPoolSelected ? t('Clear selection') : t('Select all')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-start gap-3 mb-4">
          <SearchInput value={leadSearch} onChange={setLeadSearch} placeholder="Search name, phone, company..." />
          <Select value={leadStatus} onChange={setLeadStatus} options={STATUS_FILTER_OPTIONS} className="w-40" />
          <Select value={leadCountry} onChange={setLeadCountry} options={REGION_OPTIONS} className="w-48" />
          <LeadTypeFilter types={leadTypes} value={leadTypeFilter} onChange={setLeadTypeFilter} matchAll={typeMatchAll} onMatchAllChange={setTypeMatchAll} />
          <Select value={leadQuality} onChange={setLeadQuality} options={QUALITY_FILTER_OPTIONS} className="w-40" />
          <Select value={leadPhone} onChange={setLeadPhone} options={PHONE_FILTER_OPTIONS} className="w-36" />
          <Select value={websiteFilter} onChange={setWebsiteFilter} options={WEBSITE_STATUS_FILTER_OPTIONS} className="w-44" />
          <Select value={websiteReasonFilter} onChange={setWebsiteReasonFilter} options={WEBSITE_REASON_FILTER_OPTIONS} className="w-52" />
          <Select value={distribution} onChange={setDistribution} options={distributionOptions} className="w-52" />
          <Select value={emailFilter} onChange={setEmailFilter} options={EMAIL_FILTER_OPTIONS} className="w-44" />
          <Select value={segmentFilter} onChange={setSegmentFilter} options={SEGMENT_FILTER_OPTIONS} className="w-40" />
          <Select value={socialFilter} onChange={setSocialFilter} options={SOCIAL_FILTER_OPTIONS} className="w-48" />
          <Select value={domainAgeFilter} onChange={setDomainAgeFilter} options={DOMAIN_AGE_FILTER_OPTIONS} className="w-44" />
          <Select value={adsFilter} onChange={setAdsFilter} options={ADS_PIXELS_FILTER_OPTIONS} className="w-44" />
          <ContactFilterBar filters={contactF.filters} onChange={contactF.set} />
          {hasFilters && <Button variant="ghost" size="sm" onClick={clearFilters}>{t('Clear filters')}</Button>}
          <Button variant="primary" size="sm" onClick={() => { setAddClientError(''); setAddClientOpen(true); }}>{t('+ Add Lead')}</Button>
          <SelectFirstN selectedCount={selectedPoolLeads.length} max={null} defaultValue="100" onSelect={selectFirstN} onClear={() => setSelectedPoolLeads([])} />
        </div>
        {leadsLoading && allLeads.length === 0 ? (
          <TableSkeleton />
        ) : allLeads.length === 0 ? (
          <p className="text-[#4a4a4a] text-sm py-4">
            {hasFilters ? t('No clients match these filters.') : receivedCount === 0 ? t('All leads have been distributed to your team members.') : t('No clients yet.')}
          </p>
        ) : (
          <div>
            <Table headers={['', 'No.', 'Code', 'Name', 'Contact', 'Phone', 'Email', 'Social', 'Company', 'Website', 'Website Status', 'Quantity', 'Status', 'Assigned To', '']}>
              {allLeads.map(l => (
                <Tr key={l.id} onClick={() => setDetailLead(l)}>
                <Td>
                  <input type="checkbox" checked={selectedPoolLeads.includes(l.id)} onChange={() => togglePoolLead(l.id)} className="accent-[#dfff03]" />
                </Td>
                <Td>
                  <div onDoubleClick={e => { e.stopPropagation(); setEditingCustomerNumberId(l.id); setEditingCustomerNumber(String(l.customerNumber ?? '')); }}>
                    {editingCustomerNumberId === l.id ? (
                      <input autoFocus type="number" min="1" value={editingCustomerNumber} onChange={e => setEditingCustomerNumber(e.target.value)} onBlur={() => saveCustomerNumber(l.id)} onKeyDown={e => { if (e.key === 'Enter') saveCustomerNumber(l.id); if (e.key === 'Escape') setEditingCustomerNumberId(null); }} onClick={e => e.stopPropagation()} className="w-20 bg-[#1a1a1a] border border-[#dfff03] rounded px-2 py-1 text-xs text-white" />
                    ) : <span className="font-mono text-xs text-[#a0a0a0] cursor-text">{l.customerNumber ?? '—'}</span>}
                  </div>
                </Td>
                <Td><span className="font-mono text-xs text-[#dfff03]">{l.clientCode}</span></Td>
                <Td><ClientLink leadId={l.id} className="text-white font-medium">{l.name}</ClientLink></Td>
                <Td>
                  <ContactCell
                    state={contactState[l.id] ?? { id: l.id }}
                    onChanged={patch => setContactState(cur => ({ ...cur, [l.id]: { ...(cur[l.id] ?? { id: l.id }), ...patch } }))}
                  />
                </Td>
                <Td><EditablePhoneCell phone={l.phone} onSave={phone => saveInlinePhone(l, phone)} /></Td>
                <Td><LeadEmail email={l.email} note={l.emailEnrichNote} /></Td>
                <Td><SocialCell social={socialMapOf({ social: l.social })} onEdit={() => setSocialLead(l)} /></Td>
                <Td><span className="text-[#a0a0a0] text-xs">{l.company || '—'}</span></Td>
                <Td>
                  <div className="flex flex-col gap-0.5 items-start">
                    <WebsiteLink url={l.website} className="text-[#a0a0a0] text-xs truncate max-w-40 inline-block" />
                    <DomainAgeBadge row={l as never} />
                    <AdsPixelsBadge row={l as never} />
                  </div>
                </Td>
                <Td><WebsiteStatusToggle status={l.websiteStatus} onToggle={nextStatus => toggleWebsiteStatus(l, nextStatus)} /></Td>
                <Td><span className="font-mono text-xs text-[#a0a0a0]">{l.quantity ?? 0}</span></Td>
                <Td><StatusBadge status={l.status} /></Td>
                <Td>
                  {l.assignedTo && l.assignedTo !== userId ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-[#a0a0a0] text-xs" dir="auto">{nameOf(l.assignedTo)}</span>
                      <RoleBadge role={users.find(u => u.id === l.assignedTo)?.role} />
                    </span>
                  ) : (
                    <span className="text-[#6b6b6b] text-xs">{t('With me')}</span>
                  )}
                </Td>
                <Td>
                  <div className="flex items-center gap-3" onClick={e => e.stopPropagation()}>
                    {l.phone && <WhatsAppButton variant="icon" leadId={l.id} leadStatus={l.status} />}
                    <LeadReportButton
                      lead={{ id: l.id, name: l.name, clientCode: l.clientCode, phone: l.phone,
                              website: l.website, company: l.company, region: l.region }}
                    />
                    <button
                      onClick={() => openAssign([l.id])}
                      className="text-[#dfff03] text-xs hover:underline"
                    >
                      {t('Assign')}
                    </button>
                  </div>
                </Td>
                </Tr>
              ))}
            </Table>
            <Pagination page={leadPage} pageSize={pageSize} total={totalTeamLeads} onChange={setLeadPage} />
          </div>
        )}
      </Card>

      <Modal open={!!detailLead} onClose={() => setDetailLead(null)} title="Lead Details">
        {detailLead && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                ['Name', detailLead.name], ['Website', detailLead.website || '—'],
                ['Quantity', detailLead.quantity ?? 0], ['Company', detailLead.company || '—'], ['Region', detailLead.region || '—'],
                ['Source', detailLead.source || '—'], ['Data Quality', detailLead.dataQuality || 'normal'],
              ].map(([label, value]) => <div key={label} className="bg-[#1a1a1a] rounded p-3"><div className="text-[#6b6b6b] text-xs mb-1">{t(String(label))}</div><div className="text-white text-sm font-medium break-all">{label === 'Website' ? <WebsiteLink url={String(value)} /> : label === 'Data Quality' ? t(String(value)) : value}</div></div>)}
            </div>
            <div className="bg-[#1a1a1a] rounded p-3">
              <div className="text-[#6b6b6b] text-xs mb-1">{t('Phone Number')}</div>
              <div className="flex gap-2">
                <input value={editingPhone || detailLead.phone} onChange={e => setEditingPhone(e.target.value)} placeholder={t('Add phone number')} dir="ltr" className="flex-1 bg-[#0e0e0e] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white" />
                <Button variant="primary" size="sm" disabled={savingPhone} onClick={() => savePhone(detailLead.id)}>{savingPhone ? t('Saving...') : t('Save Phone')}</Button>
              </div>
            </div>
            <div className="bg-[#1a1a1a] rounded p-3">
              <div className="text-[#6b6b6b] text-xs mb-1">{t('Customer Number')}</div>
              <div className="flex gap-2">
                <input type="number" min="1" value={editingCustomerNumberId === detailLead.id ? editingCustomerNumber : String(detailLead.customerNumber ?? '')} onChange={e => { setEditingCustomerNumberId(detailLead.id); setEditingCustomerNumber(e.target.value); }} placeholder={t('Enter customer number')} className="flex-1 bg-[#0e0e0e] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white" />
                <Button variant="primary" size="sm" onClick={() => saveCustomerNumber(detailLead.id)}>{t('Save Number')}</Button>
              </div>
            </div>
            <Button variant="ghost" onClick={() => setDetailLead(null)}>{t('Close')}</Button>
          </div>
        )}
      </Modal>

      {/* Upcoming meetings */}
      <Card className="p-5">
        <h3 className="text-white font-semibold mb-4">{t('Team Upcoming Meetings')}</h3>
        <div className="space-y-2">
          {upcomingMeetings.map(m => {
            const salesUser = users.find(u => u.id === m.assignedSalesId);
            return (
              <div key={m.id} className="flex items-center gap-4 p-3 bg-[#1a1a1a] rounded-lg">
                <div className="flex-1">
                  <div className="text-white text-sm font-medium"><ClientLink leadId={m.leadId}>{m.leadName}</ClientLink></div>
                  <div className="flex flex-wrap items-center gap-2">
                    <ClientContact leadId={m.leadId} phone={m.leadPhone} code={m.clientCode} phoneClassName="text-[#6b6b6b]" />
                    <MeetingWhatsAppButton meeting={m} onChange={patch => patchMeeting(m.id, patch)} />
                  </div>
                  <div className="mt-2"><AttendanceControl meeting={m} onChange={patch => patchMeeting(m.id, patch)} /></div>
                </div>
                <div className="text-end">
                  <div className="text-[#dfff03] text-xs">{formatMeetingDate(m.proposedDate, lang)}</div>
                  <div className="text-[#6b6b6b] text-xs">{salesUser?.fullName ?? m.assignedSalesName}</div>
                </div>
                <StatusBadge status={m.outcome} />
              </div>
            );
          })}
          {upcomingMeetings.length === 0 && (
            <p className="text-[#4a4a4a] text-sm py-4">{t('No upcoming meetings.')}</p>
          )}
        </div>
      </Card>

      <Modal open={assignModal} onClose={() => setAssignModal(false)} title="Distribute Leads to Team Member">
        <div className="space-y-4">
          <p className="text-[#a0a0a0] text-sm">{t('Choose one team member, or several to spread the clients evenly between them.')}</p>
          <div>
            <div className="mb-2 flex items-center justify-between">
              <label className="block text-xs text-[#a0a0a0]">{t('Assign to:')}</label>
              {distributionTeam.length > 1 && (
                <button type="button" onClick={() => setAssignTo(assignTo.length === distributionTeam.length ? [] : distributionTeam.map(u => u.id))} className="text-xs text-[#dfff03] hover:underline">
                  {assignTo.length === distributionTeam.length ? t('Clear all') : t('Select all')}
                </button>
              )}
            </div>
            {distributionTeam.length === 0 && <p className="text-sm text-[#6b6b6b]">{t('No active team members to distribute to.')}</p>}
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {distributionTeam.map(u => (
                <label
                  key={u.id}
                  className={`flex w-full cursor-pointer items-center gap-3 p-3 rounded-lg border transition-all ${assignTo.includes(u.id) ? 'border-[#dfff03] bg-[#dfff03]/5' : 'border-[#2a2a2a] bg-[#1a1a1a] hover:border-[#3a3a3a]'}`}
                >
                  <input type="checkbox" checked={assignTo.includes(u.id)} onChange={() => setAssignTo(prev => prev.includes(u.id) ? prev.filter(id => id !== u.id) : [...prev, u.id])} className="accent-[#dfff03]" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-white text-sm font-medium">{u.fullName} <RoleBadge role={u.role} /></div>
                    <div className="text-[#6b6b6b] text-xs">{t('{n} leads currently assigned', { n: statsFor(u.id).total })}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>
          {assignTo.length > 1 && (
            <label className="block text-xs text-[#a0a0a0]">{t('Max open clients per agent (optional)')}
              <input type="number" min="1" value={assignMaxOpen} onChange={e => setAssignMaxOpen(e.target.value)} placeholder={t('No limit')} className="mt-1 w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white" />
            </label>
          )}
          <div className="bg-[#1a1a1a] rounded p-3 text-xs text-[#6b6b6b]">
            {assignLeads.length > 0 ? t('{n} lead(s) selected', { n: assignLeads.length }) : t('Select leads from your pool first')}
          </div>
          <div className="flex gap-2">
            <Button variant="primary" disabled={!assignTo.length || assigning} onClick={handleAssign}>{assigning ? t('Saving...') : assignTo.length > 1 ? t('Distribute evenly') : t('Assign Leads')}</Button>
            <Button variant="ghost" onClick={() => setAssignModal(false)}>{t('Cancel')}</Button>
          </div>
        </div>
      </Modal>

      <Modal open={addClientOpen} onClose={() => setAddClientOpen(false)} title="Add Lead">
        <div className="space-y-3">
          {addClientError && <div role="alert" className="rounded border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-400 anim-shake">{t(addClientError)}</div>}
          {([
            ['name', 'Name *'],
            ['phone', 'Phone'],
            ['company', 'Company'],
            ['website', 'Website'],
            ['region', 'Country'],
          ] as const).map(([key, label]) => (
            <label key={key} className="block text-xs text-[#a0a0a0]">{t(label)}
              <input
                value={newClient[key]}
                onChange={e => setNewClient(prev => ({ ...prev, [key]: e.target.value }))}
                dir={key === 'phone' || key === 'website' ? 'ltr' : 'auto'}
                className="mt-1 w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white placeholder-[#4a4a4a] focus:outline-none focus:border-[#dfff03]/60"
              />
            </label>
          ))}
          <p className="text-[11px] text-[#6b6b6b]">{t('The client is assigned to you; you can work it or distribute it to your team.')}</p>
          <div className="flex gap-2 pt-1">
            <Button variant="primary" disabled={!newClient.name.trim() || addingClient} onClick={() => void addClient()}>{addingClient ? t('Saving...') : t('Add Lead')}</Button>
            <Button variant="ghost" onClick={() => setAddClientOpen(false)}>{t('Cancel')}</Button>
          </div>
        </div>
      </Modal>
      {/* 102: تعديل حسابات السوشيال للعميل — الصف بيتحدّث باللي السيرفر رجّعه */}
      {socialLead && (
        <SocialEditModal
          open
          onClose={() => setSocialLead(null)}
          leadId={socialLead.id}
          social={socialMapOf({ social: socialLead.social })}
          onSaved={saved => {
            setAllLeads(prev => prev.map(l => (l.id === socialLead.id
              ? { ...l, social: saved, socialCount: Object.keys(saved).length }
              : l)));
            setSocialLead(prev => (prev ? { ...prev, social: saved } : prev));
          }}
        />
      )}
    </div>
  );
}

const EMPTY_CLIENT = { name: '', phone: '', company: '', website: '', region: '' };