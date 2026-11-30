import { TableSkeleton } from "./motion"
import { useEffect, useMemo, useState } from "react"
import { loadManagedMeetingRequests, ManagedMeetingRequest } from "../../data/meetings"
import { supabase } from "../../supabaseClient"
import { useRealtimeRefresh } from "../../hooks/useRealtimeRefresh"
import { Avatar, Button, Card, Pagination, Select } from "../ui"
import { useI18n } from "../../i18n/I18nProvider"
import { dateLocale } from "../../i18n/locale"
import { ClientLink } from "./AppOverlays"
import ClientContact from "./ClientContact"
import { useScopeFilter } from "./ScopeFilter"
import { toast } from "./toast"

const PAGE_SIZE = 20

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  manager: "Manager",
  sales: "Sales",
  telesales: "Telesales",
  sales_telesales: "Telesales + Sales",
}

type Group = "new" | "pending"

interface SalesUser {
  id: string
  fullName: string
}

interface Props {
  role: "admin" | "manager"
  userId: string
  /** Scope chosen by the parent page (AdminMeetings); without it this card shows its own filter. */
  participantIds?: string[] | null
}

/**
 * Meeting requests inbox for a manager / admin (get_meeting_requests_manage):
 * "Needs assigning" = status new → assign_meeting_request to a sales of the team;
 * "Assigned" = status pending (waiting for the sales to accept) → reassign_meeting_request.
 */
export default function MeetingRequestsManagement({ role, userId, participantIds }: Props) {
  const { t, lang } = useI18n()
  const ownScope = useScopeFilter(role, userId)
  const scopeIds = participantIds === undefined ? ownScope.userIds : participantIds
  const scopeKey = scopeIds ? scopeIds.join(",") : ""
  const [requests, setRequests] = useState<ManagedMeetingRequest[]>([])
  const [salesUsers, setSalesUsers] = useState<SalesUser[]>([])
  const [targetSalesByRequest, setTargetSalesByRequest] = useState<Record<string, string>>({})
  const [group, setGroup] = useState<Group>("new")
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState("")
  const [error, setError] = useState("")
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => setPage(0), [scopeKey, group])

  useEffect(() => {
    let active = true

    async function load() {
      setLoading(true)
      setError("")
      // Manager: sales of his own team only; admin: every active sales.
      let usersQuery = supabase
        .from("users")
        .select("id, full_name")
        .in("role", ["sales", "sales_telesales"])
        .eq("status", "active")
        .order("full_name")
      if (role === "manager") usersQuery = usersQuery.eq("manager_id", userId)
      const [requestsResult, usersResult] = await Promise.all([
        loadManagedMeetingRequests(["new", "pending"]),
        usersQuery,
      ])
      if (!active) return

      if (requestsResult.error !== null || usersResult.error) {
        setError(requestsResult.error ?? usersResult.error?.message ?? "Could not load meeting requests.")
        setRequests([])
      } else {
        setRequests(requestsResult.data)
        setSalesUsers((usersResult.data ?? []).map((row) => ({ id: row.id, fullName: row.full_name })))
      }
      setLoading(false)
    }

    void load()
    return () => {
      active = false
    }
  }, [refreshVersion, role, userId])

  useRealtimeRefresh(["meeting_requests"], () => setRefreshVersion((version) => version + 1))

  // Scope filter (admin page / manager's own filter): requests sent by, assigned to or routed to these people.
  const scoped = useMemo(() => {
    if (!scopeIds?.length) return requests
    const ids = new Set(scopeIds)
    return requests.filter(
      (r) =>
        ids.has(r.requestedBy) ||
        (r.assignedSalesId !== null && ids.has(r.assignedSalesId)) ||
        (r.routeManagerId !== null && ids.has(r.routeManagerId)),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requests, scopeKey])

  const newCount = scoped.filter((r) => r.status === "new").length
  const pendingCount = scoped.filter((r) => r.status === "pending").length
  const shown = scoped.filter((r) => r.status === group)
  const pageRows = shown.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  async function assign(request: ManagedMeetingRequest) {
    const targetSalesId = targetSalesByRequest[request.id]
    if (!targetSalesId || targetSalesId === request.assignedSalesId) return

    setUpdatingId(request.id)
    setError("")
    const { error: rpcError } =
      request.status === "new"
        ? await supabase.rpc("assign_meeting_request", {
            target_request_id: request.id,
            target_sales_id: targetSalesId,
          })
        : await supabase.rpc("reassign_meeting_request", {
            target_request_id: request.id,
            target_sales_id: targetSalesId,
          })
    setUpdatingId("")
    if (rpcError) {
      setError(rpcError.message)
      return
    }
    toast(request.status === "new" ? t("Meeting assigned") : t("Meeting reassigned"))
    setTargetSalesByRequest((current) => {
      const next = { ...current }
      delete next[request.id]
      return next
    })
    setRefreshVersion((version) => version + 1)
  }

  const salesOptions = [
    { value: "", label: t("Choose sales…") },
    ...salesUsers.map((user) => ({ value: user.id, label: user.fullName })),
  ]

  const tabClass = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-sm transition-all ${
      active ? "bg-[#dfff03] font-medium text-black" : "text-[#6b6b6b] hover:text-white"
    }`

  return (
    <Card className="p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-white">{t("Meeting Requests")}</h2>
          <p className="mt-1 text-xs text-[#6b6b6b]">
            {role === "admin" ? t("All teams") : t("Your team")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {participantIds === undefined && ownScope.element}
          <span className="rounded bg-[#ffc832]/10 px-2 py-1 text-xs text-[#ffc832]">
            {t("{n} need assigning", { n: newCount })}
          </span>
        </div>
      </div>

      <div className="mb-4 flex w-fit gap-1 rounded-lg bg-[#1a1a1a] p-1" role="tablist">
        <button role="tab" aria-selected={group === "new"} className={tabClass(group === "new")} onClick={() => setGroup("new")}>
          {t("Needs assigning")} ({newCount})
        </button>
        <button role="tab" aria-selected={group === "pending"} className={tabClass(group === "pending")} onClick={() => setGroup("pending")}>
          {t("Assigned — waiting to accept")} ({pendingCount})
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-3 rounded border border-[#ff6464]/30 bg-[#ff6464]/10 p-3 text-sm text-[#ff8888] anim-banner"
        >
          {t(error)}
        </div>
      )}
      {role === "manager" && !loading && salesUsers.length === 0 && (
        <div className="mb-3 text-sm text-[#ffc832]">{t("There are no active sales in your team to assign meetings to.")}</div>
      )}
      {loading ? (
        <div className="py-6 text-center text-sm text-[#6b6b6b]">
          <TableSkeleton />
        </div>
      ) : shown.length === 0 ? (
        <div className="py-6 text-center text-sm text-[#6b6b6b]">
          {group === "new" ? t("No requests waiting to be assigned.") : t("No assigned requests waiting to be accepted.")}
        </div>
      ) : (
        <div className="divide-y divide-[#242424]">
          {pageRows.map((request) => {
            const targetSalesId = targetSalesByRequest[request.id] ?? ""
            const busy = updatingId === request.id
            return (
              <div
                key={request.id}
                className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="min-w-0">
                  <div className="font-medium text-white">
                    <ClientLink leadId={request.leadId}>{request.leadName}</ClientLink>
                  </div>
                  <ClientContact
                    leadId={request.leadId}
                    phone={request.leadPhone}
                    code={request.clientCode}
                    website={request.leadWebsite}
                    phoneClassName="text-[#a0a0a0]"
                  />
                  <div className="mt-2 text-xs text-[#a0a0a0]">
                    {t("Requested by")}:{" "}
                    <span className="text-white">{request.requestedByName || "—"}</span>
                    {request.requestedByRole && (
                      <span className="text-[#6b6b6b]"> · {t(ROLE_LABELS[request.requestedByRole] ?? request.requestedByRole)}</span>
                    )}
                    <span className="text-[#6b6b6b]"> · {new Date(request.createdAt).toLocaleString(dateLocale(lang))}</span>
                  </div>
                  {request.preferredDate && (
                    <div className="mt-1 text-xs text-[#ffc832]">
                      {t("Preferred:")} {new Date(request.preferredDate).toLocaleString(dateLocale(lang))}
                    </div>
                  )}
                  <div className="mt-1 whitespace-pre-wrap text-sm text-[#a0a0a0]" dir="auto">
                    {request.notes || t("No additional notes.")}
                  </div>
                </div>
                <div className="flex min-w-64 flex-col gap-2">
                  {request.status === "pending" && (
                    <div className="flex items-center gap-2 text-xs text-[#a0a0a0]">
                      <Avatar name={request.assignedSalesName || "?"} size="sm" />
                      <span>
                        {t("Assigned to")}: <span className="text-white">{request.assignedSalesName || "—"}</span>
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <Select
                      value={targetSalesId}
                      onChange={(value) =>
                        setTargetSalesByRequest((current) => ({ ...current, [request.id]: value }))
                      }
                      options={salesOptions.filter((o) => o.value !== request.assignedSalesId)}
                      className="min-w-0 flex-1"
                    />
                    <Button
                      variant={request.status === "new" ? "primary" : "secondary"}
                      size="sm"
                      disabled={busy || !targetSalesId}
                      onClick={() => void assign(request)}
                    >
                      {busy ? t("Saving...") : request.status === "new" ? t("Assign") : t("Reassign")}
                    </Button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
      {!loading && (
        <Pagination page={page} pageSize={PAGE_SIZE} total={shown.length} onChange={setPage} />
      )}
    </Card>
  )
}
