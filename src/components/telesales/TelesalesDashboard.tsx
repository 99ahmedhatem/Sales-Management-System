import { TableSkeleton } from "../shared/motion"
import { useEffect, useState } from "react"

import { supabase } from "../../supabaseClient"

import {
  ClientComment,
  Lead,
  LeadStatus,
  Role,
  User,
} from "../../data/crmTypes"

import { addClientComment, loadClientComments } from "../../data/clientComments"

import { recordActivity } from "../../data/activityLog"
import RequestMeetingModal from "../shared/RequestMeetingModal"

import {
  Button,
  Card,
  KpiCard,
  Modal,
  Pagination,
  SearchInput,
  Select,
  StatusBadge,
  Table,
  Td,
  Tr,
  WebsiteLink,
} from "../ui"

import {
  EditablePhoneCell,
  WebsiteStatusToggle,
} from "../shared/LeadRowControls"

import DealCreateModal from "../shared/DealCreateModal"

import { exportRowsToExcel } from "../shared/exportExcel"

import {
  SelectFirstN,
  fetchAllPages,
  fetchLeadsByIds,
} from "../shared/LeadSelection"

import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh"

import { useI18n } from "../../i18n/I18nProvider"
import { ClientLink } from "../shared/AppOverlays"
import { usePermissions } from "../../hooks/usePermissions"
import { loadAllMyContactIds, useMyContacts } from "../../hooks/useMyContacts"
import { CONTACT_FILTER_OPTIONS, ContactStats, ContactedToggle } from "../shared/Contacted"
import { CONTACT_COLUMNS, applyContactFilters } from "../shared/contactFilters"
import { ContactFilterBar, useContactFilters } from "../shared/ContactFilterBar"
import { ContactCell, ContactState, contactStateFromRow } from "../shared/ContactTracking"
import WhatsAppButton from "../shared/WhatsAppButton"
import { LeadReportButton } from "../shared/LeadReportButton"
import { COUNTRY_FILTER_OPTIONS_EN } from "../../lib/countries"
import { DOMAIN_AGE_COLUMNS, DOMAIN_AGE_FILTER_OPTIONS, DomainAgeBadge, applyDomainAgeFilter } from "../shared/LeadDomainAge"
import { ADS_PIXELS_COLUMNS, ADS_PIXELS_FILTER_OPTIONS, AdsPixelsBadge, applyAdsPixelsFilter } from "../shared/LeadAdsPixels"
import {
  SOCIAL_FILTER_OPTIONS,
  SocialCell,
  SocialEditModal,
  SOCIAL_COLUMNS,
  applySocialFilter,
  socialMapOf,
} from "../shared/LeadSocial"

/** A row of the queue query. Loose on purpose — see the `as any` note where it is built. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type QueueRow = { id: string } & Record<string, any>

const QUEUE_COLUMNS =
  "id, customer_number, website, website_status, website_status_source, phone_source, quantity, client_code, name, phone, company, region, source, is_salla_store, data_quality, status, assigned_to, notes, callback_date, free_trial_end_date, needs_meeting, created_at, updated_at, " +
  // 102: حسابات السوشيال — لازم تتجاب مع الصف عشان الخانة والفلتر يشتغلو
  SOCIAL_COLUMNS + ", " +
  // 108: عمر الدومين — لازم يتجاب مع الصف عشان الشارة والفلتر يشتغلو
  DOMAIN_AGE_COLUMNS + ", " +
  // 113: البكسلات الإعلانية — لازم تتجاب مع الصف عشان الشارة والفلتر يشتغلو
  ADS_PIXELS_COLUMNS + ", " +
  CONTACT_COLUMNS

/** The three closing statuses: a client with one of them has left the active queue. */
const DONE_STATUSES = ["Subscribed", "Converted", "Did Not Subscribe"]

/** A uuid no row has, for a filter that must match nothing. */
const NO_ROW_ID = "00000000-0000-0000-0000-000000000000"

/** قايمة واحدة في src/lib/countries.ts — لازم تطابق social_country في 106 */
const ROLE_REGION_OPTIONS = COUNTRY_FILTER_OPTIONS_EN

const ROLE_TYPE_OPTIONS = [
  { value: "", label: "All Types" },
  { value: "software", label: "Software" },
  { value: "salla", label: "Salla Store" },
]

const ROLE_QUALITY_OPTIONS = [
  { value: "", label: "All Quality" },
  { value: "normal", label: "Normal" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "Strong" },
]

const ROLE_PHONE_OPTIONS = [
  { value: "", label: "All Phones" },
  { value: "has", label: "Has phone" },
  { value: "missing", label: "No phone" },
]

const CALL_STATUS_OPTIONS: { value: LeadStatus; label: string }[] = [
  { value: "No Answer", label: "No Answer" },

  { value: "Call Back Later", label: "Call Back Later" },

  { value: "Contacted", label: "Contacted" },

  { value: "Interested", label: "Interested" },

  { value: "Not Interested", label: "Not Interested" },

  { value: "Free Trial", label: "Free Trial" },

  { value: "Subscribed", label: "Subscribed" },

  { value: "Did Not Subscribe", label: "Did Not Subscribe" },

  { value: "Converted", label: "Converted" },
]

interface Props {
  userId: string
  /** Admin and manager open this page as "My Queue" (061); defaults to telesales. */
  role?: Role
}

interface TelesalesLead extends Lead {
  needsMeeting: boolean
}

interface PendingLeadMeetingRequest {
  id: string
  leadId: string
  preferredDate: string | null
}

export default function TelesalesDashboard({ userId, role = "telesales" }: Props) {
  const { t } = useI18n()
  const { can } = usePermissions()

  const [users, setUsers] = useState<User[]>([])

  const me = users.find((u) => u.id === userId)

  const [leads, setLeads] = useState<TelesalesLead[]>([])

  // Exact counts from the server; the full call history is never loaded into the browser.
  const [callCount, setCallCount] = useState(0)

  const [workedClientCount, setWorkedClientCount] = useState(0)

  const [savingCall, setSavingCall] = useState(false)

  const [postingComment, setPostingComment] = useState(false)

  const [savingPhone, setSavingPhone] = useState(false)

  const [cancellingLeadId, setCancellingLeadId] = useState("")

  const [loading, setLoading] = useState(true)

  const [loadError, setLoadError] = useState("")

  const [page, setPage] = useState(0)

  const [totalLeads, setTotalLeads] = useState(0)

  const [refreshVersion, setRefreshVersion] = useState(0)

  const [exporting, setExporting] = useState(false)

  // Selected clients for the Excel export; kept across pages, emptied only by "Clear selection"
  const [selected, setSelected] = useState<string[]>([])

  // Contact tracking (073): the five filters run in the database, and the row state lives
  // in its own map so the shared Lead type stays untouched.
  const contactF = useContactFilters()
  const [contactState, setContactState] = useState<Record<string, ContactState>>({})

  // The list filters. They run in the database (like the manager's list), so they sift the
  // whole queue and not just the 100 rows of the page on screen.
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [countryFilter, setCountryFilter] = useState("")
  const [typeFilter, setTypeFilter] = useState("")
  const [qualityFilter, setQualityFilter] = useState("")
  const [phoneFilter, setPhoneFilter] = useState("")
  const [needsMeetingFilter, setNeedsMeetingFilter] = useState("")
  const [socialFilter, setSocialFilter] = useState("")
  // 108: عمر الدومين — الفلتر في الداتابيز
  const [domainAgeFilter, setDomainAgeFilter] = useState("")
  // 113: البكسلات الإعلانية — فلتر في الداتابيز
  const [adsFilter, setAdsFilter] = useState("")
  /** 102: العميل المفتوح له مودال حسابات السوشيال */
  const [socialLead, setSocialLead] = useState<TelesalesLead | null>(null)
  // "تواصلت" marks (070)
  const [contactFilter, setContactFilter] = useState("")
  const [tab, setTab] = useState<"queue" | "done">("queue")

  // How many clients match the filters in each tab, over the whole queue
  const [activeCount, setActiveCount] = useState(0)
  const [doneCount, setDoneCount] = useState(0)

  const pageSize = 100

  // Wait 300ms after typing before querying the database
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300)
    return () => clearTimeout(timer)
  }, [search])

  /**
   * Every list filter, in the database. `myContactIds` is null unless the "تواصلت" filter
   * is on — those marks live in `lead_contacts` (070), not on the leads row.
   */
  const applyQueueFilters = (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    query: any,
    myContactIds: string[] | null,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): any => {
    let q = query.eq("assigned_to", userId)
    const s = debouncedSearch.replace(/[%,()]/g, " ").trim()
    if (s) q = q.or(`name.ilike.%${s}%,phone.ilike.%${s}%,company.ilike.%${s}%`)
    if (statusFilter) q = q.eq("status", statusFilter)
    if (countryFilter) q = q.eq("region", countryFilter)
    if (typeFilter) q = q.eq("is_salla_store", typeFilter === "salla")
    if (qualityFilter) q = q.eq("data_quality", qualityFilter)
    if (phoneFilter === "has") q = q.not("phone", "is", null)
    if (phoneFilter === "missing") q = q.is("phone", null)
    if (needsMeetingFilter) q = q.eq("needs_meeting", true)
    q = applySocialFilter(q, socialFilter)
    q = applyDomainAgeFilter(q, domainAgeFilter)
    q = applyAdsPixelsFilter(q, adsFilter)
    if (myContactIds) {
      // No marks at all: "contacted" matches nothing, "not contacted" matches everything.
      if (contactFilter === "yes") q = q.in("id", myContactIds.length ? myContactIds : [NO_ROW_ID])
      else if (myContactIds.length) q = q.not("id", "in", `(${myContactIds.join(",")})`)
    }
    return applyContactFilters(q, contactF.filters)
  }

  /** Active = still being worked; Completed = one of the three closing statuses. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const applyTab = (query: any, which: "queue" | "done") =>
    which === "done"
      ? query.in("status", DONE_STATUSES)
      : query.not("status", "in", `(${DONE_STATUSES.map((s) => `"${s}"`).join(",")})`)

  const filtersKey = [
    debouncedSearch,
    statusFilter,
    countryFilter,
    typeFilter,
    qualityFilter,
    phoneFilter,
    needsMeetingFilter,
    socialFilter,
    domainAgeFilter,
    adsFilter,
    contactFilter,
    tab,
    contactF.key,
  ].join("|")

  // A changed filter means a different set of rows: start again from the first page.
  useEffect(() => { setPage(0) }, [filtersKey])

  useEffect(() => {
    async function loadQueue() {
      setLoading(true)

      setLoadError("")

      // The "تواصلت" marks (070) live in their own table, so the filter needs their ids first.
      const myContactIds = contactFilter
        ? [...(await loadAllMyContactIds(userId))]
        : null

      // `as any`: the filter helpers are generic over the query builder, and Supabase's own
      // row types go "excessively deep" if it keeps inferring through them (same as AdminLeads).
      const leadQuery = applyTab(
        applyQueueFilters(
          supabase
            .from("leads")
            .select(QUEUE_COLUMNS, { count: "exact" }) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
          myContactIds,
        ),
        tab,
      )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1)

      // The tab labels and the "Active Queue" card count the whole filtered queue, not the page.
      const tabCount = (which: "queue" | "done") =>
        applyTab(
          applyQueueFilters(
            supabase.from("leads").select("id", { count: "exact", head: true }) as any, // eslint-disable-line @typescript-eslint/no-explicit-any
            myContactIds,
          ),
          which,
        )

      const [userRes, leadRes, callCountRes, workedRes, activeRes, doneRes] = await Promise.all([
        supabase
          .from("users")
          .select(
            "id, username, full_name, role, status, email, manager_id, last_login",
          ),

        leadQuery,

        supabase
          .from("activity_logs")
          .select("id", { count: "exact", head: true })
          .eq("actor_id", userId)
          .eq("activity_type", "call"),

        supabase.rpc("get_worked_clients_count", {
          p_user_ids: [userId],
          p_activity_types: ["call"],
        }),

        tabCount("queue"),

        tabCount("done"),
      ])

      setActiveCount(activeRes.count ?? 0)
      setDoneCount(doneRes.count ?? 0)

      if (userRes.error || leadRes.error || callCountRes.error || workedRes.error) {
        setLoadError(
          userRes.error?.message ||
            leadRes.error?.message ||
            callCountRes.error?.message ||
            workedRes.error?.message ||
            "Could not load your queue.",
        )
      } else {
        setUsers(
          (userRes.data ?? []).map((row) => ({
            id: row.id,

            username: row.username,

            fullName: row.full_name,

            role: row.role,

            status: row.status,

            email: row.email,

            lastLogin: row.last_login,

            managerId: row.manager_id ?? undefined,
          })),
        )

        setLeads(
          (leadRes.data ?? []).map((row: QueueRow) => ({
            id: row.id,

            customerNumber: row.customer_number ?? undefined,

            website: row.website ?? undefined,
            adsPixels: row.ads_pixels ?? null,
            adsNetworks: Array.isArray(row.ads_networks) ? row.ads_networks : null,
            domainRegisteredAt: row.domain_registered_at ?? null,
            domainAgeSource: row.domain_age_source ?? null,
            domainNote: row.domain_note ?? null,

            social: socialMapOf(row),

            socialCount: row.social_count ?? 0,

            websiteStatus: row.website_status ?? undefined,

            websiteStatusSource: row.website_status_source ?? undefined,

            needsMeeting: row.needs_meeting ?? false,

            phoneSource: row.phone_source ?? undefined,

            quantity: row.quantity ?? 0,

            clientCode: row.client_code,

            name: row.name,

            phone: row.phone,

            company: row.company ?? undefined,

            region: row.region ?? undefined,

            source: row.source ?? undefined,

            isSallaStore: row.is_salla_store ?? false,

            dataQuality: row.data_quality ?? "normal",

            status: row.status,

            assignedTo: row.assigned_to ?? undefined,

            notes: row.notes ?? undefined,

            callbackDate: row.callback_date ?? undefined,

            freeTrialEndDate: row.free_trial_end_date ?? undefined,

            createdAt: row.created_at,

            updatedAt: row.updated_at,
          })),
        )

        setContactState(
          Object.fromEntries(
            (leadRes.data ?? []).map((row: QueueRow) => [row.id, contactStateFromRow(row)]),
          ),
        )

        setTotalLeads(leadRes.count ?? 0)

        setCallCount(callCountRes.count ?? 0)

        setWorkedClientCount(Number(workedRes.data ?? 0))

        const leadIds = (leadRes.data ?? []).map((row: QueueRow) => row.id)

        if (leadIds.length === 0) {
          setMeetingRequests([])
        } else {
          const { data: requestRows, error: requestError } = await supabase

            .from("meeting_requests")

            .select("id, lead_id, preferred_date")

            .eq("requested_by", userId)

            // new = waiting for the manager to assign a sales; pending = assigned, waiting for the sales
            .in("status", ["new", "pending"])

            .in("lead_id", leadIds)

          if (requestError) {
            setLoadError(requestError.message)
          } else {
            setMeetingRequests(
              (requestRows ?? []).map((row) => ({
                id: row.id,
                leadId: row.lead_id,
                preferredDate: row.preferred_date,
              })),
            )
          }
        }
      }

      setLoading(false)
    }

    loadQueue()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, page, refreshVersion, filtersKey])

  useRealtimeRefresh(["leads", "users", "meeting_requests"], () =>
    setRefreshVersion((version) => version + 1),
  )

  const [contactStatsKey, setContactStatsKey] = useState(0)

  // Modals

  const [callModal, setCallModal] = useState<Lead | null>(null)

  const [forwardModal, setForwardModal] = useState<Lead | null>(null)

  const [commentModal, setCommentModal] = useState<Lead | null>(null)

  const [detailModal, setDetailModal] = useState<Lead | null>(null)

  const [dealLeadId, setDealLeadId] = useState<string | null>(null)

  const [editingCustomerNumberId, setEditingCustomerNumberId] =
    useState<string | null>(null)

  const [editingCustomerNumber, setEditingCustomerNumber] = useState("")

  const [editingPhone, setEditingPhone] = useState("")

  // "" = no outcome picked yet; the lead's current status is never used as the default.
  const [callStatus, setCallStatus] = useState<LeadStatus | "">("")

  const [callNotice, setCallNotice] = useState("")

  useEffect(() => {
    if (!callNotice) return
    const timer = window.setTimeout(() => setCallNotice(""), 3000)
    return () => window.clearTimeout(timer)
  }, [callNotice])

  const [callNotes, setCallNotes] = useState("")

  const [callbackDate, setCallbackDate] = useState("")

  const [freeTrialEnd, setFreeTrialEnd] = useState("")

  const [meetingRequests, setMeetingRequests] = useState<
    PendingLeadMeetingRequest[]
  >([])

  const [newComment, setNewComment] = useState("")

  const saveCustomerNumber = async (leadId: string) => {
    const value = editingCustomerNumber.trim()

    const number = value ? Number(value) : null

    if (number !== null && (!Number.isSafeInteger(number) || number <= 0)) {
      setLoadError("Customer number must be a positive whole number.")

      setEditingCustomerNumberId(null)

      return
    }

    const { error } = await supabase.rpc("set_lead_customer_number", {
      target_lead_id: leadId,
      new_customer_number: number,
    })

    if (error) {
      setLoadError(error.message)
      return
    }

    setLeads((prev) =>
      prev.map((lead) =>
        lead.id === leadId
          ? { ...lead, customerNumber: number ?? undefined }
          : lead,
      ),
    )

    setEditingCustomerNumberId(null)
  }

  const savePhone = async (leadId: string) => {
    if (savingPhone) return

    const phone = editingPhone.trim()

    setSavingPhone(true)

    setLoadError("")

    const { error } = await supabase
      .from("leads")
      .update({
        phone: phone || null,
        phone_source: phone ? "manual" : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", leadId)

    setSavingPhone(false)

    if (error) {
      setLoadError(error.message)
      return
    }

    setLeads((prev) =>
      prev.map((lead) => (lead.id === leadId ? { ...lead, phone } : lead)),
    )

    setRefreshVersion((version) => version + 1)
  }

  const saveInlinePhone = async (lead: Lead, value: string) => {
    const phone = value.replace(/[^\d+]/g, "")

    const { error } = await supabase
      .from("leads")
      .update({
        phone: phone || null,
        phone_source: phone ? "manual" : null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id)

    if (error) {
      setLoadError(error.message)

      throw new Error(error.message)
    }

    setLeads((prev) =>
      prev.map((item) =>
        item.id === lead.id
          ? { ...item, phone, phoneSource: phone ? "manual" : undefined }
          : item,
      ),
    )
  }

  const toggleWebsiteStatus = async (
    lead: Lead,
    nextStatus: "working" | "not_working",
  ) => {
    const previousStatus = lead.websiteStatus

    setLeads((prev) =>
      prev.map((item) =>
        item.id === lead.id
          ? {
              ...item,
              websiteStatus: nextStatus,
              websiteStatusSource: "manual",
            }
          : item,
      ),
    )

    const { error } = await supabase
      .from("leads")
      .update({
        website_status: nextStatus,
        website_status_source: "manual",
        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id)

    if (error) {
      setLeads((prev) =>
        prev.map((item) =>
          item.id === lead.id
            ? {
                ...item,
                websiteStatus: previousStatus,
                websiteStatusSource: lead.websiteStatusSource,
              }
            : item,
        ),
      )

      setLoadError(error.message)

      throw new Error(error.message)
    }
  }

  useEffect(() => {
    if (!commentModal) return

    loadClientComments(commentModal.id).then(({ data, error }) => {
      if (error) {
        setLoadError(error)
        return
      }

      setLeads((prev) =>
        prev.map((lead) =>
          lead.id === commentModal.id ? { ...lead, comments: data } : lead,
        ),
      )

      setCommentModal((prev) => (prev ? { ...prev, comments: data } : null))
    })
  }, [commentModal?.id])

  const { contacted, toggle } = useMyContacts(userId, leads.map((l) => l.id))

  // Everything above already ran in the database over the whole queue: the rows we hold
  // are this page of the result. Filtering them again here would only hide rows twice.
  const filtered = leads

  // Header checkbox: the rows shown on this page only
  const allShownSelected =
    filtered.length > 0 && filtered.every((l) => selected.includes(l.id))

  const toggleSelect = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )

  const toggleAllShown = () => {
    const shown = new Set(filtered.map((l) => l.id))
    setSelected((prev) =>
      allShownSelected
        ? prev.filter((id) => !shown.has(id))
        : [...new Set([...prev, ...shown])],
    )
  }

  const updateLead = (id: string, patch: Partial<Lead>) => {
    setLeads((prev) =>
      prev.map((l) =>
        l.id === id
          ? { ...l, ...patch, updatedAt: new Date().toISOString().slice(0, 10) }
          : l,
      ),
    )
  }

  const EXPORT_COLUMNS =
    "id, customer_number, website, website_status, phone_source, quantity, client_code, name, phone, company, region, source, is_salla_store, data_quality, status, assigned_to, notes, callback_date, free_trial_end_date, needs_meeting, created_at, updated_at"

  /** All my leads that match the current tab + filters, newest first (same conditions as the table). */
  const loadFilteredRows = async (columns: string) => {
    const myContactIds = contactFilter ? [...(await loadAllMyContactIds(userId))] : null

    // The same conditions as the table, in the database — one builder, so the two can't drift.
    return fetchAllPages((from, to) =>
      applyTab(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        applyQueueFilters(supabase.from("leads").select(columns) as any, myContactIds),
        tab,
      )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to),
    )
  }

  /** "Select first N": n larger than the filter results = all of them. */
  const selectFirstN = async (n: number) => {
    setLoadError("")

    try {
      const rows = await loadFilteredRows(
        "id, created_at, name, phone, region, is_salla_store, data_quality, status, needs_meeting",
      )

      setSelected(rows.slice(0, n).map((row) => row.id as string))
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Could not select clients.",
      )
    }
  }

  const exportLeads = async () => {
    setExporting(true)

    setLoadError("")

    try {
      // Selected clients only (filters ignored); otherwise every filter result
      const rows =
        selected.length > 0
          ? await fetchLeadsByIds(selected, EXPORT_COLUMNS)
          : await loadFilteredRows(EXPORT_COLUMNS)

      exportRowsToExcel(
        rows.map((row) => ({
          "NO.": row.customer_number ?? "",

          CODE: row.client_code,

          LEAD: row.name,

          PHONE: row.phone ?? "",

          WEBSITE: row.website ?? "",

          "WEBSITE STATUS":
            row.website_status === "working"
              ? "Working"
              : row.website_status === "not_working"
                ? "Not Working"
                : "Not Checked",

          QUANTITY: row.quantity ?? 0,

          STATUS: row.status ?? "",

          NOTES: row.notes ?? "",

          DUE: row.callback_date ?? row.free_trial_end_date ?? "",
        })),
        "telesales-queue-export",
      )
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : "Could not export leads.",
      )
    } finally {
      setExporting(false)
    }
  }

  const logCall = async () => {
    if (!callModal || savingCall || !callStatus) return

    const lead = callModal

    setSavingCall(true)

    setLoadError("")

    const { error } = await supabase
      .from("leads")
      .update({
        status: callStatus,

        notes: callNotes || null,

        callback_date:
          callStatus === "Call Back Later" ? callbackDate || null : null,

        free_trial_end_date:
          callStatus === "Free Trial" ? freeTrialEnd || null : null,

        updated_at: new Date().toISOString(),
      })
      .eq("id", lead.id)

    if (error) {
      setLoadError(error.message)

      setSavingCall(false)

      return
    }

    const activityError = await recordActivity({
      leadId: lead.id,

      actorId: userId,

      actorName: me?.fullName || "Telesales",

      actorRole: role,

      activityType: "call",

      outcome: callStatus,

      notes: callNotes,
    })

    setSavingCall(false)

    if (activityError) {
      setLoadError(activityError)

      return
    }

    updateLead(lead.id, {
      status: callStatus,

      notes: callNotes,

      callbackDate: callStatus === "Call Back Later" ? callbackDate : undefined,

      freeTrialEndDate: callStatus === "Free Trial" ? freeTrialEnd : undefined,
    })

    setCallModal(null)

    setCallNotes("")

    setCallStatus("")

    setCallbackDate("")

    setFreeTrialEnd("")

    setCallNotice("Call saved")

    // Reload the queue and the call counts from the server.
    setRefreshVersion((version) => version + 1)
  }

  // The shared modal sends request_meeting(…, target_sales_id = null); here only the queue is updated.
  const onMeetingRequested = (request: { id: string; leadId: string; preferredDate: string }) => {
    setMeetingRequests((current) => [
      ...current.filter((item) => item.leadId !== request.leadId),
      request,
    ])
    setLeads((current) =>
      current.map((lead) =>
        lead.id === request.leadId ? { ...lead, needsMeeting: true } : lead,
      ),
    )
  }

  const cancelMeetingRequest = async (leadId: string) => {
    const request = meetingRequests.find((item) => item.leadId === leadId)
    if (!request || cancellingLeadId) return
    setLoadError("")
    setCancellingLeadId(leadId)
    const { error } = await supabase.rpc("cancel_meeting_request", {
      target_request_id: request.id,
    })
    setCancellingLeadId("")
    if (error) {
      setLoadError(error.message)
      return
    }
    setMeetingRequests((current) =>
      current.filter((item) => item.id !== request.id),
    )
    setLeads((current) =>
      current.map((lead) =>
        lead.id === leadId ? { ...lead, needsMeeting: false } : lead,
      ),
    )
    setRefreshVersion((version) => version + 1)
  }

  const addComment = async () => {
    if (!commentModal || !newComment.trim() || postingComment) return

    setPostingComment(true)

    const { data: comment, error } = await addClientComment({
      leadId: commentModal.id,

      authorId: userId,

      authorName: me?.fullName || "Telesales",

      actorRole: role,

      text: newComment.trim(),
    })

    setPostingComment(false)

    if (error || !comment) {
      setLoadError(
        error || t("Could not save the comment. Run supabase-setup.sql first."),
      )

      return
    }

    const updated = leads.map((l) =>
      l.id === commentModal.id
        ? { ...l, comments: [...(l.comments || []), comment] }
        : l,
    )

    setLeads(updated)

    setCommentModal(updated.find((l) => l.id === commentModal.id) || null)

    setNewComment("")
  }

  const totalConverted = leads.filter((l) =>
    ["Subscribed", "Converted"].includes(l.status),
  ).length

  const freeTrial = leads.filter((l) => l.status === "Free Trial").length

  const convRate =
    leads.length > 0 ? Math.round((totalConverted / leads.length) * 100) : 0

  // Kept after every hook: returning before a hook breaks React's rules of hooks.
  if (loading) {
    return <div className="p-6 text-[#a0a0a0] text-sm"><TableSkeleton /></div>
  }

  return (
    <div className="p-6 space-y-6">
      {loadError && (
        <div className="bg-red-500/10 border border-red-500/30 text-red-400 text-sm rounded-lg p-3 anim-banner">
          {t(loadError)}
        </div>
      )}
      {callNotice && (
        <div className="fixed bottom-4 end-4 z-50 bg-[#dfff03] text-black text-sm font-medium rounded-lg px-4 py-2 shadow-lg anim-banner" role="status">
          ✓ {t(callNotice)}
        </div>
      )}
      <div>
        <h1 className="text-white text-2xl font-bold">{t("My Queue")}</h1>
        <p className="text-[#6b6b6b] text-sm mt-0.5">
          {t("Welcome back, {name}", { name: me?.fullName || t("Telesales") })}
        </p>
      </div>

      <ContactStats mode="mine" userId={userId} refreshKey={contactStatsKey} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 anim-stagger">
        <KpiCard
          label="Clients Worked"
          value={workedClientCount}
          sub="Distinct clients contacted"
        />
        <KpiCard
          label="Active Queue"
          value={activeCount}
          sub="Leads to contact"
        />
        <KpiCard
          label="Subscribed"
          value={totalConverted}
          accent
          sub={t("{n}% rate", { n: convRate })}
        />
        <KpiCard label="Free Trial" value={freeTrial} sub="Awaiting decision" />
        <KpiCard label="Calls Logged" value={callCount} sub="All time" />
      </div>

      {/* Callback reminders */}
      {leads.filter((l) => l.status === "Call Back Later" && l.callbackDate)
        .length > 0 && (
        <div className="bg-[#ffc832]/8 border border-[#ffc832]/20 rounded-lg px-4 py-3">
          <div className="text-[#ffc832] text-xs font-medium mb-1">
            ⏰ {t("Callback Reminders")}
          </div>
          <div className="flex flex-wrap gap-2">
            {leads
              .filter((l) => l.status === "Call Back Later" && l.callbackDate)
              .map((l) => (
                <span
                  key={l.id}
                  className="text-xs text-[#a0a0a0] bg-[#1e1e1e] rounded px-2 py-1"
                >
                  {l.name} —{" "}
                  <span className="text-[#ffc832] font-mono">
                    {l.callbackDate}
                  </span>
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Free trial reminders */}
      {leads.filter((l) => l.status === "Free Trial" && l.freeTrialEndDate)
        .length > 0 && (
        <div className="bg-[#64c8ff]/8 border border-[#64c8ff]/20 rounded-lg px-4 py-3">
          <div className="text-[#64c8ff] text-xs font-medium mb-1">
            🔁 {t("Free Trial Ending")}
          </div>
          <div className="flex flex-wrap gap-2">
            {leads
              .filter((l) => l.status === "Free Trial" && l.freeTrialEndDate)
              .map((l) => (
                <span
                  key={l.id}
                  className="text-xs text-[#a0a0a0] bg-[#1e1e1e] rounded px-2 py-1"
                >
                  {l.name} — {t("ends")}{" "}
                  <span className="text-[#64c8ff] font-mono">
                    {l.freeTrialEndDate}
                  </span>
                </span>
              ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 bg-[#1a1a1a] rounded-lg p-1 w-fit">
        {([
          { key: "queue", label: t("Active ({n})", { n: activeCount }) },

          { key: "done", label: t("Completed ({n})", { n: doneCount }) },
        ] as const).map((tabItem) => (
          <button
            key={tabItem.key}
            onClick={() => setTab(tabItem.key)}
            className={`px-4 py-1.5 text-sm rounded-md transition-all ${
              tab === tabItem.key
                ? "bg-[#dfff03] text-black font-medium"
                : "text-[#6b6b6b] hover:text-white"
            }`}
          >
            {tabItem.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-start gap-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search name or phone..."
        />
        <Select
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: "", label: "All Status" },
            ...CALL_STATUS_OPTIONS.map((s) => ({
              value: s.value,
              label: s.label,
            })),
          ]}
          className="w-44"
        />
        <Select
          value={countryFilter}
          onChange={setCountryFilter}
          options={ROLE_REGION_OPTIONS}
          className="w-40"
        />
        <Select
          value={typeFilter}
          onChange={setTypeFilter}
          options={ROLE_TYPE_OPTIONS}
          className="w-36"
        />
        <Select
          value={qualityFilter}
          onChange={setQualityFilter}
          options={ROLE_QUALITY_OPTIONS}
          className="w-36"
        />
        <Select
          value={phoneFilter}
          onChange={setPhoneFilter}
          options={ROLE_PHONE_OPTIONS}
          className="w-36"
        />
        <Select
          value={needsMeetingFilter}
          onChange={setNeedsMeetingFilter}
          options={[
            { value: "", label: "All Meeting States" },
            { value: "needs", label: "Needs Meeting" },
          ]}
          className="w-44"
        />
        <Select
          value={domainAgeFilter}
          onChange={setDomainAgeFilter}
          options={DOMAIN_AGE_FILTER_OPTIONS}
          className="w-44"
        />
        <Select
          value={adsFilter}
          onChange={setAdsFilter}
          options={ADS_PIXELS_FILTER_OPTIONS}
          className="w-44"
        />
        <Select
          value={socialFilter}
          onChange={setSocialFilter}
          options={SOCIAL_FILTER_OPTIONS}
          className="w-48"
        />
        <Select
          value={contactFilter}
          onChange={setContactFilter}
          options={CONTACT_FILTER_OPTIONS}
          className="w-44"
        />
        <ContactFilterBar filters={contactF.filters} onChange={contactF.set} />
        {/* Excel export is admin-only (admins open this queue as "My queue") */}
        {role === "admin" && (
          <Button
            variant="secondary"
            size="sm"
            disabled={exporting}
            onClick={exportLeads}
          >
            {exporting
              ? t("Exporting...")
              : selected.length > 0
                ? t("Export selected ({n})", { n: selected.length })
                : t("Export Excel")}
          </Button>
        )}
        {role === "admin" && (
          <SelectFirstN
            selectedCount={selected.length}
            max={null}
            onSelect={selectFirstN}
            onClear={() => setSelected([])}
          />
        )}
      </div>

      <Card>
        <Table
          headers={[
            "",
            "No.",
            "Code",
            "Lead",
            "Contacted",
            "Contact",
            "Phone",
            "Social",
            "Website",
            "Website Status",
            "Quantity",
            "Status",
            "Notes",
            "Due",
            "Actions",
          ]}
        >
          {filtered.length > 0 && (
            <tr className="border-b border-[#262626]">
              <td className="py-3 px-4">
                <input
                  type="checkbox"
                  checked={allShownSelected}
                  onChange={toggleAllShown}
                  aria-label={t("Select all")}
                  className="accent-[#dfff03]"
                />
              </td>
              <td colSpan={13} />
            </tr>
          )}
          {filtered.map((lead) => (
            <Tr key={lead.id} onClick={() => setDetailModal(lead)}>
              <Td>
                <input
                  type="checkbox"
                  checked={selected.includes(lead.id)}
                  onChange={() => toggleSelect(lead.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="accent-[#dfff03]"
                />
              </Td>
              <Td>
                <div
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    setEditingCustomerNumberId(lead.id)
                    setEditingCustomerNumber(String(lead.customerNumber ?? ""))
                  }}
                >
                  {editingCustomerNumberId === lead.id ? (
                    <input
                      autoFocus
                      type="number"
                      min="1"
                      value={editingCustomerNumber}
                      onChange={(e) => setEditingCustomerNumber(e.target.value)}
                      onBlur={() => saveCustomerNumber(lead.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") saveCustomerNumber(lead.id)
                        if (e.key === "Escape") setEditingCustomerNumberId(null)
                      }}
                      onClick={(e) => e.stopPropagation()}
                      className="w-20 bg-[#1a1a1a] border border-[#dfff03] rounded px-2 py-1 text-xs text-white"
                    />
                  ) : (
                    <span className="font-mono text-xs text-[#a0a0a0] cursor-text">
                      {lead.customerNumber ?? "—"}
                    </span>
                  )}
                </div>
              </Td>
              <Td>
                <span className="font-mono text-xs text-[#dfff03]">
                  {lead.clientCode}
                </span>
              </Td>
              <Td>
                <ClientLink leadId={lead.id} className="font-medium text-white">{lead.name}</ClientLink>
              </Td>
              <Td>
                <ContactedToggle
                  on={Boolean(contacted[lead.id])}
                  onToggle={() => void toggle(lead.id).then((r) => { if (r !== null) setContactStatsKey((k) => k + 1) })}
                />
              </Td>
              <Td>
                <ContactCell
                  state={contactState[lead.id] ?? { id: lead.id }}
                  onChanged={(patch) =>
                    setContactState((cur) => ({
                      ...cur,
                      [lead.id]: { ...(cur[lead.id] ?? { id: lead.id }), ...patch },
                    }))
                  }
                />
              </Td>
              <Td>
                <EditablePhoneCell
                  phone={lead.phone}
                  onSave={(phone) => saveInlinePhone(lead, phone)}
                />
              </Td>
              <Td>
                <SocialCell
                  social={socialMapOf(lead)}
                  onEdit={() => setSocialLead(lead)}
                />
              </Td>
              <Td>
                <div className="flex flex-col gap-0.5 items-start">
                  <WebsiteLink
                    url={lead.website}
                    className="text-[#a0a0a0] text-xs truncate max-w-40 inline-block"
                  />
                  <DomainAgeBadge
                    row={{
                      domain_registered_at: lead.domainRegisteredAt,
                      domain_age_source: lead.domainAgeSource,
                      domain_note: lead.domainNote,
                    }}
                  />
                  <AdsPixelsBadge
                    row={{ ads_pixels: lead.adsPixels, ads_networks: lead.adsNetworks }}
                  />
                </div>
              </Td>
              <Td>
                <WebsiteStatusToggle
                  status={lead.websiteStatus}
                  onToggle={(nextStatus) =>
                    toggleWebsiteStatus(lead, nextStatus)
                  }
                />
              </Td>
              <Td>
                <span className="font-mono text-xs text-[#a0a0a0]">
                  {lead.quantity ?? 0}
                </span>
              </Td>
              <Td>
                <StatusBadge status={lead.status} />
              </Td>
              <Td>
                <span className="text-[#6b6b6b] text-xs">
                  {lead.notes
                    ? lead.notes.slice(0, 45) +
                      (lead.notes.length > 45 ? "…" : "")
                    : "—"}
                </span>
              </Td>
              <Td>
                {lead.callbackDate && (
                  <span className="font-mono text-xs text-[#ffc832]">
                    {lead.callbackDate}
                  </span>
                )}
                {lead.freeTrialEndDate && (
                  <span className="font-mono text-xs text-[#64c8ff]">
                    {lead.freeTrialEndDate}
                  </span>
                )}
                {!lead.callbackDate && !lead.freeTrialEndDate && (
                  <span className="text-[#4a4a4a] text-xs">—</span>
                )}
              </Td>
              <Td>
                <div
                  className="flex items-center gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  {lead.phone && (
                    <WhatsAppButton variant="icon" leadId={lead.id} leadStatus={lead.status} />
                  )}
                  <LeadReportButton
                    lead={{ id: lead.id, name: lead.name, clientCode: lead.clientCode,
                            phone: lead.phone, website: lead.website, company: lead.company,
                            region: lead.region }}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setCallModal(lead)
                      setCallStatus("")
                      setCallNotes(lead.notes || "")
                    }}
                  >
                    <svg
                      className="w-3.5 h-3.5"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"
                      />
                    </svg>
                    {t("Log")}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCommentModal(lead)
                    }}
                  >
                    <span title={t("Comments")} aria-label={t("Comments")}>💬</span>
                  </Button>
                  {lead.needsMeeting ? (
                    <>
                      <span className="rounded bg-[#ffc832]/10 px-2 py-1 text-xs text-[#ffc832]">
                        {t("Needs Meeting")}
                      </span>
                      {meetingRequests.some((item) => item.leadId === lead.id) && (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={cancellingLeadId === lead.id}
                          onClick={() => void cancelMeetingRequest(lead.id)}
                        >
                          {t("Cancel request")}
                        </Button>
                      )}
                    </>
                  ) : (
                    ["Interested", "Free Trial"].includes(lead.status) && (
                      <Button
                        variant="primary"
                        size="sm"
                        onClick={() => setForwardModal(lead)}
                      >
                        {t("Needs Meeting")}
                      </Button>
                    )
                  )}
                  {["Interested", "Free Trial"].includes(lead.status) && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setDealLeadId(lead.id)}
                    >
                      {t("Close deal myself")}
                    </Button>
                  )}
                </div>
              </Td>
            </Tr>
          ))}
        </Table>
        <Pagination
          page={page}
          pageSize={pageSize}
          total={totalLeads}
          onChange={setPage}
        />
      </Card>

      {/* Lead Detail Modal */}
      <Modal
        open={!!detailModal}
        onClose={() => setDetailModal(null)}
        title={t("Client — {name}", { name: detailModal?.name ?? "" })}
      >
        {detailModal && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              {[
                ["Code", detailModal.clientCode],

                ["Customer Number", detailModal.customerNumber ?? "—"],

                ["Company", detailModal.company || "—"],

                ["Website", detailModal.website || "—"],

                ["Quantity", detailModal.quantity ?? 0],

                ["Region", detailModal.region ? t(detailModal.region) : "—"],

                ["Source", detailModal.source || "—"],
              ].map(([k, v]) => (
                <div key={k} className="bg-[#1a1a1a] rounded p-3">
                  <div className="text-[#6b6b6b] text-xs mb-1">{t(String(k))}</div>
                  <div className="text-white text-sm font-medium">
                    {k === "Website" ? <WebsiteLink url={String(v)} /> : v}
                  </div>
                </div>
              ))}
              <div className="bg-[#1a1a1a] rounded p-3 col-span-2">
                <div className="text-[#6b6b6b] text-xs mb-1">{t("Phone Number")}</div>
                <div className="flex gap-2">
                  <input
                    value={editingPhone || detailModal.phone}
                    onChange={(e) => setEditingPhone(e.target.value)}
                    placeholder={t("Add phone number")}
                    dir="ltr"
                    className="flex-1 bg-[#0e0e0e] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white"
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={savingPhone}
                    onClick={() => savePhone(detailModal.id)}
                  >
                    {savingPhone ? t("Saving...") : t("Save Phone")}
                  </Button>
                </div>
              </div>
              <div className="bg-[#1a1a1a] rounded p-3">
                <div className="text-[#6b6b6b] text-xs mb-1">{t("Status")}</div>
                <StatusBadge status={detailModal.status} />
              </div>
            </div>
            {detailModal.notes && (
              <div className="bg-[#1a1a1a] rounded p-3">
                <div className="text-[#6b6b6b] text-xs mb-1">{t("Notes")}</div>
                <div className="text-[#d0d0d0] text-sm">
                  {detailModal.notes}
                </div>
              </div>
            )}
            <div>
              <div className="text-[#6b6b6b] text-xs mb-2">
                {t("Comments ({n})", { n: (detailModal.comments || []).length })}
              </div>
              <div className="space-y-2">
                {(detailModal.comments || []).map((c) => (
                  <div key={c.id} className="bg-[#1a1a1a] rounded p-3">
                    <div className="flex justify-between mb-1">
                      <span className="text-[#dfff03] text-xs font-medium">
                        {c.authorName}
                      </span>
                      <span className="text-[#4a4a4a] text-xs font-mono">
                        {c.createdAt}
                      </span>
                    </div>
                    <p className="text-[#d0d0d0] text-sm">{c.text}</p>
                  </div>
                ))}
                {(detailModal.comments || []).length === 0 && (
                  <p className="text-[#4a4a4a] text-xs">{t("No comments yet.")}</p>
                )}
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDetailModal(null)}
            >
              {t("Close")}
            </Button>
          </div>
        )}
      </Modal>

      {/* Log Call Modal */}
      <Modal
        open={!!callModal}
        onClose={() => setCallModal(null)}
        title={t("Log Call — {name}", { name: callModal?.name ?? "" })}
      >
        {callModal && (
          <div className="space-y-4">
            <div className="bg-[#1a1a1a] rounded p-3 flex gap-4">
              <div>
                <div className="text-[#6b6b6b] text-xs">{t("Phone")}</div>
                <div className="text-[#dfff03] font-mono text-sm" dir="ltr">
                  {callModal.phone}
                </div>
              </div>
              <div>
                <div className="text-[#6b6b6b] text-xs">{t("Code")}</div>
                <div className="text-white font-mono text-sm">
                  {callModal.clientCode}
                </div>
              </div>
            </div>
            <div>
              <label className="block text-xs text-[#a0a0a0] mb-1">
                {t("Call Outcome *")}
              </label>
              <select
                value={callStatus}
                onChange={(e) => setCallStatus(e.target.value as LeadStatus | "")}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-[#dfff03]/60"
              >
                <option value="" disabled>
                  {t("Choose the call outcome")}
                </option>
                {CALL_STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {t(s.label)}
                  </option>
                ))}
              </select>
              {!callStatus && (
                <p className="mt-1 text-xs text-[#a0a0a0]">
                  {t("Pick the call outcome to save.")}
                </p>
              )}
            </div>
            {callStatus === "Call Back Later" && (
              <div>
                <label className="block text-xs text-[#a0a0a0] mb-1">
                  {t("Callback Date")}
                </label>
                <input
                  type="date"
                  value={callbackDate}
                  onChange={(e) => setCallbackDate(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-[#dfff03]/60"
                />
              </div>
            )}
            {callStatus === "Free Trial" && (
              <div>
                <label className="block text-xs text-[#a0a0a0] mb-1">
                  {t("Free Trial End Date")}
                </label>
                <input
                  type="date"
                  value={freeTrialEnd}
                  onChange={(e) => setFreeTrialEnd(e.target.value)}
                  className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-[#dfff03]/60"
                />
              </div>
            )}
            <div>
              <label className="block text-xs text-[#a0a0a0] mb-1">{t("Notes")}</label>
              <textarea
                value={callNotes}
                onChange={(e) => setCallNotes(e.target.value)}
                rows={3}
                placeholder={t("What was discussed, objections, next steps...")}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white placeholder-[#4a4a4a] focus:outline-none focus:border-[#dfff03]/60 resize-none"
              />
            </div>
            <div className="flex gap-2">
              <Button variant="primary" disabled={savingCall || !callStatus} onClick={logCall}>
                {savingCall ? t("Saving...") : t("Save Call Log")}
              </Button>
              <Button variant="ghost" onClick={() => setCallModal(null)}>
                {t("Cancel")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Comment Modal */}
      <Modal
        open={!!commentModal}
        onClose={() => setCommentModal(null)}
        title={t("Comments — {name}", { name: commentModal?.name ?? "" })}
      >
        {commentModal && (
          <div className="space-y-4">
            <div className="max-h-48 overflow-y-auto space-y-2">
              {(commentModal.comments || []).map((c) => (
                <div key={c.id} className="bg-[#1a1a1a] rounded p-3">
                  <div className="flex justify-between mb-1">
                    <span className="text-[#dfff03] text-xs font-medium">
                      {c.authorName}
                    </span>
                    <span className="text-[#4a4a4a] text-xs font-mono">
                      {c.createdAt}
                    </span>
                  </div>
                  <p className="text-[#d0d0d0] text-sm">{c.text}</p>
                </div>
              ))}
              {(commentModal.comments || []).length === 0 && (
                <p className="text-[#4a4a4a] text-xs">{t("No comments yet.")}</p>
              )}
            </div>
            <div>
              <label className="block text-xs text-[#a0a0a0] mb-1">
                {t("Add Comment")}
              </label>
              <textarea
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                rows={3}
                placeholder={t("Add a note about this client...")}
                className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white placeholder-[#4a4a4a] focus:outline-none focus:border-[#dfff03]/60 resize-none"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant="primary"
                disabled={!newComment.trim() || postingComment}
                onClick={addComment}
              >
                {postingComment ? t("Saving...") : t("Post Comment")}
              </Button>
              <Button variant="ghost" onClick={() => setCommentModal(null)}>
                {t("Close")}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Meeting Request Modal: no sales choice, the request goes to the manager */}
      <RequestMeetingModal
        lead={forwardModal}
        onClose={() => setForwardModal(null)}
        onSent={onMeetingRequested}
      />
      <DealCreateModal
        open={Boolean(dealLeadId)}
        onClose={() => setDealLeadId(null)}
        onCreated={() => setRefreshVersion((version) => version + 1)}
        initialLeadId={dealLeadId ?? undefined}
        role={role === "admin" || role === "manager" ? role : undefined}
      />
      {/* 102: حسابات السوشيال — التيليسيلز يعدّلها على عملائه (can_edit_lead) */}
      {socialLead && (
        <SocialEditModal
          open
          onClose={() => setSocialLead(null)}
          leadId={socialLead.id}
          social={socialMapOf({ social: socialLead.social })}
          onSaved={(saved) => {
            setLeads((prev) =>
              prev.map((l) =>
                l.id === socialLead.id
                  ? { ...l, social: saved, socialCount: Object.keys(saved).length }
                  : l,
              ),
            )
            setSocialLead((prev) => (prev ? { ...prev, social: saved } : prev))
          }}
        />
      )}
    </div>
  )
}
