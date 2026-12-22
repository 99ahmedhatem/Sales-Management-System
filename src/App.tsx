import { useState, useEffect } from "react"

import { supabase } from "./supabaseClient"

import { lazy, Suspense } from "react"

import { Role } from "./data/mockData"

import Login from "./components/Login"

import CompleteAdminSetup from "./components/CompleteAdminSetup"

import AppShell from "./components/AppShell"

import ErrorBoundary from "./components/shared/ErrorBoundary"
import { TableSkeleton } from "./components/shared/motion"
import { AppOverlaysProvider } from "./components/shared/AppOverlays"
import { registerServiceWorker } from "./lib/push"
import { PermissionsProvider } from "./hooks/usePermissions"
import { useHeartbeat } from "./hooks/usePresence"
import ImpersonationBanner from "./components/shared/ImpersonationBanner"

const AdminDashboard = lazy(() => import("./components/admin/AdminDashboard"))

const InsightsDashboard = lazy(() => import("./components/shared/InsightsDashboard"))
const FollowUps = lazy(() => import("./components/shared/FollowUps"))
const ClientReports = lazy(() => import("./components/shared/ClientReports"))
const Quotes = lazy(() => import("./components/shared/Quotes"))
const AdminQuoteServices = lazy(() => import("./components/admin/AdminQuoteServices"))
const AdminFxRates = lazy(() => import("./components/admin/AdminFxRates"))
const Attendance = lazy(() => import("./components/shared/Attendance"))

const AdminLeads = lazy(() => import("./components/admin/AdminLeads"))

const AdminActivity = lazy(() => import("./components/admin/AdminActivity"))

const AdminUsers = lazy(() => import("./components/admin/AdminUsers"))

const AdminMeetings = lazy(() => import("./components/admin/AdminMeetings"))

const AdminReports = lazy(() => import("./components/admin/AdminReports"))

const AdminAuditLog = lazy(() => import("./components/admin/AdminAuditLog"))

const TeamPerformance = lazy(() => import("./components/shared/TeamPerformance"))

const ManagerDashboard = lazy(
  () => import("./components/manager/ManagerDashboard"),
)

const ManagerMyList = lazy(() => import("./components/manager/ManagerMyList"))

const TelesalesDashboard = lazy(
  () => import("./components/telesales/TelesalesDashboard"),
)

const SalesDashboard = lazy(() => import("./components/sales/SalesDashboard"))

const ContractsModule = lazy(
  () => import("./components/shared/ContractsModule"),
)

const AdminPackages = lazy(() => import("./components/admin/AdminPackages"))

const PackagesList = lazy(() => import("./components/shared/PackagesList"))

const ProfileView = lazy(() => import("./components/shared/ProfileView"))

const WhatsAppTemplates = lazy(() => import("./components/admin/WhatsAppTemplates"))

const AdminPermissions = lazy(() => import("./components/admin/AdminPermissions"))

const AdminDiscovery = lazy(() => import("./components/admin/AdminDiscovery"))

const AdminCompetitors = lazy(() => import("./components/admin/AdminCompetitors"))

const MeetingRequestsManagement = lazy(
  () => import("./components/shared/MeetingRequestsManagement"),
)

interface AppSession {
  // ⚠ For a workspace admin this is "admin" so the admin screens render, while
  // users.role in the database stays "manager". The database is the security
  // layer: every global admin function checks my_role() and refuses him by
  // itself. Read dbRole below when you need the real one.
  role: Role

  // The effective user: the person an admin is browsing as (View as), otherwise the signed-in user
  userId: string

  impersonating: boolean
  effectiveName: string
  realName: string
  realRole: Role | null

  // Workspaces (118–120): the real database role, plus which workspace this user
  // belongs to. workspaceAdmin = admin inside his own workspace only.
  dbRole: Role
  workspaceAdmin: boolean
  superAdmin: boolean
  workspaceId: string | null
  workspaceName: string | null
  baseCurrency: string
}

interface EffectiveProfile {
  id: string
  full_name: string
  role: Role
  real_name: string | null
  real_role: Role | null
  impersonating: boolean
  is_workspace_admin?: boolean | null
  is_super_admin?: boolean | null
  workspace_id?: string | null
  workspace_name?: string | null
  base_currency?: string | null
}

export default function App() {
  const [session, setSession] = useState<AppSession | null>(null)

  const [needsProfile, setNeedsProfile] = useState<{
    authId: string
    email: string
  } | null>(null)

  const [authChecked, setAuthChecked] = useState(false)

  async function loadProfile(authId: string, email: string) {
    // The database decides who we are: during View as it returns the target user, and RLS follows it.
    const { data: eff, error: effError } = await supabase.rpc("get_effective_profile")
    const effective = eff as EffectiveProfile | null
    if (effError) console.warn("Effective profile lookup failed:", effError.message)

    if (effective?.id) {
      const workspaceAdmin = !!effective.is_workspace_admin
      setSession({
        // A workspace admin gets the admin screens; his database role does not change.
        role: workspaceAdmin ? "admin" : effective.role,
        dbRole: effective.role,
        workspaceAdmin,
        superAdmin: !!effective.is_super_admin,
        workspaceId: effective.workspace_id ?? null,
        workspaceName: effective.workspace_name ?? null,
        baseCurrency: effective.base_currency ?? "SAR",
        userId: effective.id,
        impersonating: !!effective.impersonating,
        effectiveName: effective.full_name,
        realName: effective.real_name ?? effective.full_name,
        realRole: effective.real_role ?? effective.role,
      })
      void registerServiceWorker()
      setNeedsProfile(null)
      setAuthChecked(true)
      return
    }

    // Fallback (no row for this auth id, or the function failed): the old lookup, incl. match by email
    const { data, error } = await supabase
      .from("users")
      .select("*")
      .eq("id", authId)
      .maybeSingle()

    let profile = data

    if (!profile && email) {
      const { data: byEmail } = await supabase
        .from("users")
        .select("*")
        .ilike("email", email)
        .maybeSingle()

      profile = byEmail ?? null
    }

    if (error && error.code !== "PGRST116") {
      console.warn("Profile lookup failed:", error.message)
    }

    if (profile) {
      const workspaceAdmin = !!profile.is_workspace_admin
      setSession({
        role: workspaceAdmin ? "admin" : profile.role,
        dbRole: profile.role,
        workspaceAdmin,
        superAdmin: !!profile.is_super_admin,
        workspaceId: profile.workspace_id ?? null,
        workspaceName: null, // this fallback path reads users only, with no workspaces join
        baseCurrency: "SAR",
        userId: profile.id,
        impersonating: false,
        effectiveName: profile.full_name ?? "",
        realName: profile.full_name ?? "",
        realRole: profile.role,
      })

      // Needed for push notifications (enabled per device from My profile)
      void registerServiceWorker()

      setNeedsProfile(null)
    } else {
      setSession(null)

      setNeedsProfile({ authId, email })
    }

    setAuthChecked(true)
  }

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session)
        loadProfile(data.session.user.id, data.session.user.email ?? "")
      else setAuthChecked(true)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        if (newSession) {
          loadProfile(newSession.user.id, newSession.user.email ?? "")
        } else {
          setSession(null)

          setNeedsProfile(null)

          setAuthChecked(true)
        }
      },
    )

    return () => listener.subscription.unsubscribe()
  }, [])

  // 065: when the admin changes this user's job, switch the dashboard right away, no re-login.
  // Realtime for instant updates; re-checking when the tab gets focus covers a dropped realtime connection.
  const myId = session?.userId
  useEffect(() => {
    if (!myId) return
    const apply = (row: { role?: Role } | null) => {
      if (row?.role) setSession((s) => (s && s.userId === myId && s.role !== row.role ? { ...s, role: row.role as Role } : s))
    }
    const recheck = () => {
      void supabase.from("users").select("role").eq("id", myId).maybeSingle().then(({ data }) => apply(data))
    }
    const channel = supabase
      .channel(`my-role-${myId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "users", filter: `id=eq.${myId}` }, (payload) =>
        apply(payload.new as { role?: Role }),
      )
      .subscribe()
    window.addEventListener("focus", recheck)
    return () => {
      window.removeEventListener("focus", recheck)
      void supabase.removeChannel(channel)
    }
  }, [myId])

  // Before the early returns: hooks must run on every render.
  useHeartbeat(!!session)

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-[#0c0c0c] flex items-center justify-center text-[#a0a0a0] text-sm">
        <span role="status" aria-label="Loading" className="w-6 h-6 rounded-full border-2 border-[#262626] border-t-[#dfff03] anim-spin" />
      </div>
    )
  }

  if (needsProfile) {
    return (
      <CompleteAdminSetup
        authId={needsProfile.authId}
        email={needsProfile.email}
        onDone={() => loadProfile(needsProfile.authId, needsProfile.email)}
      />
    )
  }

  if (!session) {
    return <Login />
  }

  return (
    <>
    {session.impersonating && (
      <ImpersonationBanner name={session.effectiveName} role={session.role} />
    )}
    <PermissionsProvider role={session.role} userId={session.userId}>
    <AppOverlaysProvider role={session.role}>
    <AppShell
      key={`${session.role}:${session.workspaceAdmin}`}
      role={session.role}
      userId={session.userId}
      workspaceAdmin={session.workspaceAdmin}
      onLogout={async () => { await supabase.rpc('go_offline'); await supabase.auth.signOut(); }}
    >
      {(page) => (
        <ErrorBoundary resetKey={page}>
        <Suspense
          fallback={
            <div className="p-6"><TableSkeleton rows={6} /></div>
          }
        >
          {session.role === "admin" && page === "dashboard" && (
            <AdminDashboard />
          )}
          {session.role === "admin" && page === "insights" && <InsightsDashboard role="admin" />}
          {session.role === "manager" && page === "insights" && <InsightsDashboard role="manager" />}
          {page === "followups" && <FollowUps />}
          {page === "clientreports" && <ClientReports />}
          {page === "quotes" && <Quotes />}
          {page === "quoteservices" && session.role === "admin" && <AdminQuoteServices />}
          {page === "fxrates" && session.role === "admin" && <AdminFxRates />}
          {page === "attendance" && <Attendance />}
          {(session.role === "admin" || session.role === "manager") && page === "team" && (
            <TeamPerformance mode="team" userId={session.userId} role={session.role} />
          )}
          {(session.role === "sales" || session.role === "telesales" || session.role === "sales_telesales") && page === "earnings" && (
            <TeamPerformance mode="mine" userId={session.userId} role={session.role} />
          )}
          {session.role === "admin" && page === "leads" && <AdminLeads userId={session.userId} />}
          {session.role === "admin" && page === "activity" && <AdminActivity />}
          {session.role === "admin" && page === "users" && <AdminUsers userId={session.userId} workspaceAdmin={session.workspaceAdmin} />}
          {session.role === "admin" && page === "meetings" && (
            <AdminMeetings userId={session.userId} />
          )}
          {session.role === "admin" && page === "reports" && <AdminReports />}
          {session.role === "admin" && page === "audit" && <AdminAuditLog />}
          {session.role === "admin" && page === "contracts" && (
            <ContractsModule userId={session.userId} role="admin" />
          )}
          {session.role === "admin" && page === "packages" && <AdminPackages />}
          {session.role === "manager" && page === "dashboard" && (
            <ManagerDashboard userId={session.userId} />
          )}
          {session.role === "manager" && page === "meetings" && (
            <MeetingRequestsManagement role="manager" userId={session.userId} />
          )}
          {session.role === "manager" && page === "packages" && <PackagesList />}
          {session.role === "manager" && page === "contracts" && (
            <ContractsModule userId={session.userId} role="manager" />
          )}
          {session.role === "telesales" && page === "queue" && (
            <TelesalesDashboard userId={session.userId} />
          )}
          {/* Sales + telesales (065): the telesales queue, plus meetings both booked by and assigned to them */}
          {session.role === "sales_telesales" && page === "queue" && (
            <TelesalesDashboard userId={session.userId} role="sales_telesales" />
          )}
          {session.role === "sales_telesales" && page === "meetings" && (
            <SalesDashboard userId={session.userId} role="sales_telesales" />
          )}
          {session.role === "sales_telesales" && page === "contracts" && (
            <ContractsModule userId={session.userId} role="sales_telesales" />
          )}
          {session.role === "sales_telesales" && page === "packages" && <PackagesList />}
          {session.role === "telesales" && page === "packages" && (
            <PackagesList />
          )}
          {session.role === "sales" && page === "meetings" && (
            <SalesDashboard userId={session.userId} />
          )}
          {session.role === "sales" && page === "contracts" && (
            <ContractsModule userId={session.userId} role="sales" />
          )}
          {session.role === "sales" && page === "packages" && <PackagesList />}
          {session.role === "admin" && page === "myqueue" && (
            <TelesalesDashboard userId={session.userId} role="admin" />
          )}
          {/* Manager "My Queue": clients he distributed (with the member's name) + his own working queue */}
          {session.role === "manager" && (page === "myqueue" || page === "queue") && (
            <ManagerMyList userId={session.userId} />
          )}
          {(session.role === "admin" || session.role === "manager" || session.role === "telesales") && page === "mymeetings" && (
            <SalesDashboard userId={session.userId} role={session.role} />
          )}
          {page === "profile" && <ProfileView />}
          {session.role === "admin" && page === "whatsapp" && <WhatsAppTemplates />}
          {session.role === "admin" && page === "permissions" && <AdminPermissions />}
          {session.role === "admin" && page === "discovery" && <AdminDiscovery />}
          {session.role === "admin" && page === "competitors" && <AdminCompetitors />}
        </Suspense>
        </ErrorBoundary>
      )}
    </AppShell>
    </AppOverlaysProvider>
    </PermissionsProvider>
    </>
  )
}
