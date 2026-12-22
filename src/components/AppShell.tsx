import { useEffect, useState, ReactNode } from "react"

import { supabase } from "../supabaseClient"

import { Notification, Role } from "../data/mockData"

import { Avatar, Badge } from "./ui"

import { useRealtimeRefresh } from "../hooks/useRealtimeRefresh"

import { LanguageSwitch, useI18n } from "../i18n/I18nProvider"
import { PageTransition } from "./shared/motion"
import { useSmoothScroll } from "../lib/motion"
import { Toaster } from "./shared/toast"
import { onNavigate } from "../lib/navigation"
import { PermissionKey, usePermissions } from "../hooks/usePermissions"

type AdminPage = "dashboard" | "leads" | "users" | "meetings" | "reports"

type SalesPage = "meetings"

type TelesalesPage = "queue"

interface NavItem {
  key: string

  label: string

  icon: ReactNode
}

const adminNav: NavItem[] = [
  {
    key: "insights",
    label: "Insights",
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19V9m6 10V5m6 14v-7m4 7H2" />
      </svg>
    ),
  },

  {
    key: "dashboard",

    label: "Dashboard",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
        />
      </svg>
    ),
  },

  {
    key: "leads",

    label: "Leads",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
        />
      </svg>
    ),
  },

  {
    key: "activity",

    label: "Worked Clients",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 6h3m-3 4h3m-7-4h.01m-.01 4h.01"
        />
      </svg>
    ),
  },

  {
    key: "meetings",

    label: "Meetings",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
        />
      </svg>
    ),
  },

  {
    key: "users",

    label: "Users",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
        />
      </svg>
    ),
  },

  {
    key: "audit",
    label: "Activity log",
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
      </svg>
    ),
  },

  {
    key: "reports",

    label: "Reports",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
        />
      </svg>
    ),
  },

  {
    key: "contracts",

    label: "Contracts",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
  },
]

const salesNav: NavItem[] = [
  {
    key: "meetings",

    label: "My Meetings",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
        />
      </svg>
    ),
  },

  {
    key: "contracts",

    label: "Contracts",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
  },
]

const managerNav: NavItem[] = [
  {
    key: "insights",
    label: "Insights",
    icon: (
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 19V9m6 10V5m6 14v-7m4 7H2" />
      </svg>
    ),
  },

  {
    key: "dashboard",

    label: "Team Overview",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"
        />
      </svg>
    ),
  },

  {
    key: "meetings",

    label: "Meeting Requests",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
        />
      </svg>
    ),
  },

  {
    key: "contracts",

    label: "Contracts",

    icon: (
      <svg
        className="w-4 h-4"
        fill="none"
        stroke="currentColor"
        viewBox="0 0 24 24"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
        />
      </svg>
    ),
  },
]

const telesalesNav: NavItem[] = [
  {
    key: "queue",

    label: "My Queue",

    icon: (
      <svg
        className="w-4 h-4"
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
    ),
  },
]

/** Admin and manager also work leads and meetings themselves (061): same pages as telesales / sales. */
const myQueueNavItem: NavItem = { ...telesalesNav[0], key: "myqueue", label: "My Queue" }

const myMeetingsNavItem: NavItem = { ...salesNav[0], key: "mymeetings", label: "My Meetings" }

const packagesNavItem: NavItem = {
  key: "packages",

  label: "Packages",

  icon: (
    <svg
      className="w-4 h-4"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
      />
    </svg>
  ),
}

const followUpsNavItem: NavItem = {
  key: "followups",
  label: "Follow-ups",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
}

// 082: الحضور — مين دخل الساعة كام وقعد قد إيه. للأدمن والمدير؛ والمدير بيشوف فريقه
// بس، والحد ده متطبّق جوه get_attendance في الداتابيز مش في الواجهة.
const attendanceNavItem: NavItem = {
  key: "attendance",
  label: "Attendance",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
}

// 073: the client report, reachable on its own — no need to open a client first.
// No permission key: everybody who can see a client may read that client's report,
// and search_my_leads (078) already limits each role to the clients they may see.
const clientReportsNavItem: NavItem = {
  key: "clientreports",
  label: "Client reports",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  ),
}

// عرض السعر — لكل الموظفين (قرار أحمد: أي حد يقدر يعمل عرض ويشوف عروض الباقين).
const quotesNavItem: NavItem = {
  key: "quotes",
  label: "Quotes",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 14l2 2 4-4m1 9H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  ),
}

// أسعار الصرف (121، 122) — الأدمن وأدمن المساحة.
// ⚠ من غير سعر مسجّل، أي صفقة بعملة غير العملة الأساسية بتترفض من create_deal.
const fxRatesNavItem: NavItem = {
  key: "fxrates",
  label: "Exchange rates",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
    </svg>
  ),
}

// كتالوج خدمات عرض السعر — الأدمن بس، عشان النصوص تتعدّل من غير نشرة.
const quoteServicesNavItem: NavItem = {
  key: "quoteservices",
  label: "Quote services",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h7" />
    </svg>
  ),
}

const teamNavItem: NavItem = {
  key: "team",
  label: "Team performance",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M9 20H4v-2a3 3 0 015.356-1.857M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0zm2.356 6.143A5 5 0 0117 18v2H7v-2a5 5 0 012.356-1.857z" />
    </svg>
  ),
}

const earningsNavItem: NavItem = {
  key: "earnings",
  label: "My earnings",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
}

const profileNavItem: NavItem = {
  key: "profile",
  label: "My profile",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
    </svg>
  ),
}

const whatsappNavItem: NavItem = {
  key: "whatsapp",
  label: "WhatsApp templates",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
    </svg>
  ),
}

const permissionsNavItem: NavItem = {
  key: "permissions",
  label: "Permissions",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
    </svg>
  ),
}

const discoveryNavItem: NavItem = {
  key: "discovery",
  label: "Discovery",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14zm0-10v6m-3-3h6" />
    </svg>
  ),
}

const competitorsNavItem: NavItem = {
  key: "competitors",
  label: "Removed competitors",
  icon: (
    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
    </svg>
  ),
}

/** Pages that need a permission (037). "My earnings" and My profile show the user's own data, so they stay. */
const PAGE_PERMISSIONS: Record<string, PermissionKey> = {
  users: "users.manage",
  packages: "packages.manage",
  team: "salaries.view",
  reports: "reports.view",
  insights: "reports.view",
  audit: "audit.view",
}

interface Props {
  role: Role

  userId: string

  // مساحات العمل (118–122): أدمن المساحة بيوصله role = "admin" عشان شاشات
  // الأدمن تظهر، بس دوره في الداتابيز لسه manager. فالشاشات اللي بتنده دوال
  // عامة (الاكتشاف، المنافسين، الصلاحيات، سجل النشاط، التقارير العامة) هترفضه
  // وهو يشوف رسالة خطأ. فبنشيلها من قايمته بدل ما يلاقي شاشات بايظة.
  // ⚠ ده إخفاء من القايمة، مش حماية — الحماية في الداتابيز.
  workspaceAdmin?: boolean

  onLogout: () => void

  children: (page: string) => ReactNode
}

// الشاشات اللي أدمن المساحة ما يشوفهاش: دوالها لسه مش متفلترة بالمساحة،
// فبترفضه أصلاً. لما تتفلتر، شيل المفتاح من هنا.
const NOT_FOR_WORKSPACE_ADMIN = new Set([
  "insights", "activity", "audit", "reports", "discovery", "competitors", "permissions",
  // إدارة المستخدمين للأدمن الأساسي بس — أحمد: «أنا اللي بضيف بس، ولو في حد
  // تبعه أنا اللي أحطه تحته».
  "users",
])

export default function AppShell({ role, userId, workspaceAdmin = false, onLogout, children }: Props) {
  const { t, lang } = useI18n()

  // سكرول ناعم للصفحة كلها — بيتقفل لوحده على الموبايل ومع prefers-reduced-motion
  useSmoothScroll()

  const roleNav =
    role === "admin"
      ? adminNav
      : role === "sales"
        ? salesNav
        : role === "manager"
          ? managerNav
          : telesalesNav

  const { can, loading: permissionsLoading } = usePermissions()

  const allNav =
    role === "manager"
      ? [...roleNav, myQueueNavItem, myMeetingsNavItem, followUpsNavItem, clientReportsNavItem, quotesNavItem, teamNavItem, attendanceNavItem, packagesNavItem, profileNavItem]
      : role === "admin"
        ? [...roleNav, myQueueNavItem, myMeetingsNavItem, followUpsNavItem, clientReportsNavItem, quotesNavItem, teamNavItem, attendanceNavItem, packagesNavItem, whatsappNavItem, discoveryNavItem, competitorsNavItem, permissionsNavItem, quoteServicesNavItem, fxRatesNavItem, profileNavItem]
        : role === "telesales"
          ? [...roleNav, myMeetingsNavItem, followUpsNavItem, clientReportsNavItem, quotesNavItem, earningsNavItem, packagesNavItem, profileNavItem]
          : role === "sales_telesales"
            ? // Sales + telesales (065): the telesales queue + the sales meetings and contracts
              [...telesalesNav, ...salesNav, followUpsNavItem, clientReportsNavItem, quotesNavItem, earningsNavItem, packagesNavItem, profileNavItem]
            : [...roleNav, followUpsNavItem, clientReportsNavItem, quotesNavItem, earningsNavItem, packagesNavItem, profileNavItem]

  const visibleNav = workspaceAdmin
    ? allNav.filter((item) => !NOT_FOR_WORKSPACE_ADMIN.has(item.key))
    : allNav

  // Packages: admin manages them (packages.manage); other roles get a read-only list (packages.view, 047).
  const nav = visibleNav.filter((item) => {
    const needed = item.key === "packages" && role !== "admin" ? "packages.view" : PAGE_PERMISSIONS[item.key]
    if (!needed) return true
    return permissionsLoading || can(needed)
  })

  const defaultPage = nav[0].key

  const [page, setPage] = useState(defaultPage)

  // A page the user lost permission for (after permissions load) falls back to the first allowed one
  useEffect(() => {
    if (!nav.some((item) => item.key === page) && page !== "profile") setPage(nav[0].key)
  }, [nav, page])

  // Other screens can switch the page (e.g. "Open deal" from the client card)
  useEffect(
    () =>
      onNavigate((next) => {
        if (nav.some((item) => item.key === next)) setPage(next)
      }),
    [nav],
  )

  // The page scrolls on the window now: start each page at the top
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [page])

  const [notifOpen, setNotifOpen] = useState(false)

  const [sidebarOpen, setSidebarOpen] = useState(false)

  const [myNotifs, setMyNotifs] = useState<Notification[]>([])

  const [notifError, setNotifError] = useState("")

  const loadNotifications = async () => {
    const { data, error } = await supabase
      .from("notifications")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(30)

    setNotifError(error ? error.message : "")

    setMyNotifs(
      (data ?? []).map((row) => ({
        id: row.id,

        userId: row.user_id,

        type: row.type,

        title: row.title,

        message: row.message,

        read: row.read,

        createdAt: row.created_at,
      })),
    )
  }

  useEffect(() => {
    loadNotifications()
  }, [userId])

  useRealtimeRefresh(["notifications"], loadNotifications, 800)

  const unreadCount = myNotifs.filter((n) => !n.read).length

  const roleLabel = {
    admin: "Administrator",
    manager: "Manager",
    sales: "Sales",
    telesales: "Telesales",
    sales_telesales: "Telesales + Sales",
  }[role]

  const roleBadgeColor = {
    admin: "bg-purple-500/10 text-purple-300",
    manager: "bg-orange-500/10 text-orange-300",
    sales: "bg-blue-500/10 text-blue-300",
    telesales: "bg-[#dfff03]/10 text-[#dfff03]",
    sales_telesales: "bg-teal-500/10 text-teal-300",
  }[role]

  return (
    // The page scrolls on <body>; the sidebar is fixed (desktop) or a drawer (mobile).
    // No overflow / transform on this wrapper: it would break `fixed` and `sticky` below.
    <div className="min-h-screen bg-[#0c0c0c]">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden anim-backdrop"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar: fixed full height; only the nav list scrolls when it is taller than the screen */}
      <aside
        className={`fixed top-[var(--imp-h,0px)] bottom-0 start-0 z-40 h-[calc(100vh-var(--imp-h,0px))] w-64 bg-[#0e0e0e] border-e border-[#1e1e1e] flex flex-col transition-transform ${
          sidebarOpen ? "translate-x-0 anim-drawer lg:animate-none" : "-translate-x-full rtl:translate-x-full"
        } lg:translate-x-0 lg:rtl:translate-x-0`}
      >
        {/* Brand */}
        <div className="sticky top-0 shrink-0 p-4 border-b border-[#1e1e1e] bg-[#0e0e0e]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-[#dfff03] rounded-md flex items-center justify-center flex-shrink-0 overflow-hidden">
              <span className="text-black font-black text-lg leading-none tracking-[-0.15em]">
                N
              </span>
            </div>
            <span className="text-white font-bold text-base tracking-tight lowercase">
              intillaq
            </span>
          </div>
        </div>

        {/* User info
        <div className="p-4 border-b border-[#1e1e1e]">
          <div className="flex items-center gap-2.5">
            <Avatar name={me?.fullName || 'User'} size="md" />
            <div className="min-w-0">
              <div className="text-white text-sm font-medium truncate">{me?.fullName}</div>
              <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${roleBadgeColor}`}>{roleLabel}</span>
            </div>
          </div>
        </div> */}

        {/* Nav */}
        <nav data-lenis-prevent className="flex-1 min-h-0 overflow-y-auto p-3 space-y-0.5">
          {nav.map((item) => (
            <button
              key={item.key}
              onClick={() => {
                setPage(item.key)
                setSidebarOpen(false)
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-all ${
                page === item.key
                  ? "bg-[#dfff03]/10 text-[#dfff03] font-medium"
                  : "text-[#6b6b6b] hover:text-white hover:bg-[#1a1a1a]"
              }`}
            >
              {item.icon}
              {t(item.label)}
            </button>
          ))}
        </nav>

        {/* Logout */}
        <div className="shrink-0 p-3 border-t border-[#1e1e1e]">
          <button
            onClick={onLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-[#6b6b6b] hover:text-white hover:bg-[#1a1a1a] transition-all"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            {t("Sign Out")}
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="lg:ms-64 flex min-h-screen min-w-0 flex-col">
        {/* Top bar: stays on top while the page scrolls */}
        <header className="sticky top-[var(--imp-h,0px)] z-20 h-14 bg-[#0e0e0e] border-b border-[#1e1e1e] flex items-center justify-between px-4">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label={t("Menu")}
            className="lg:hidden text-[#6b6b6b] hover:text-white p-1"
          >
            <svg
              className="w-5 h-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 6h16M4 12h16M4 18h16"
              />
            </svg>
          </button>
          <div className="text-[#6b6b6b] text-sm hidden lg:block">
            {new Date().toLocaleDateString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-US", {
              weekday: "long",
              year: "numeric",
              month: "long",
              day: "numeric",
            })}
          </div>
          <div className="flex items-center gap-3 ms-auto">
            <LanguageSwitch />
            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen(!notifOpen)}
                className="relative text-[#6b6b6b] hover:text-white p-2 rounded-lg hover:bg-[#1a1a1a] transition-colors"
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"
                  />
                </svg>
                {unreadCount > 0 && (
                  <span className="absolute top-1 end-1 w-4 h-4 bg-[#dfff03] text-black text-[10px] font-bold rounded-full flex items-center justify-center anim-pulse-dot">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div
                    className="fixed inset-0 z-10"
                    onClick={() => setNotifOpen(false)}
                  />
                  <div className="absolute end-0 top-full mt-1 w-80 bg-[#161616] border border-[#262626] rounded-xl shadow-2xl z-20 overflow-hidden anim-banner">
                    <div className="px-4 py-3 border-b border-[#262626] flex items-center justify-between">
                      <span className="text-white font-medium text-sm">
                        {t("Notifications")}
                      </span>
                      {unreadCount > 0 && (
                        <span className="text-[#dfff03] text-xs">
                          {t("{n} unread", { n: unreadCount })}
                        </span>
                      )}
                    </div>
                    <div data-lenis-prevent className="max-h-72 overflow-y-auto">
                      {notifError && (
                        <div className="px-4 py-3 text-xs text-[#ff8888] break-words">
                          {notifError}
                        </div>
                      )}
                      {!notifError && myNotifs.length === 0 && (
                        <div className="p-6 text-center text-[#4a4a4a] text-sm">
                          {t("No notifications")}
                        </div>
                      )}
                      {myNotifs.map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 border-b border-[#1e1e1e] last:border-0 ${
                            !n.read ? "bg-[#dfff03]/5" : ""
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <div
                              className={`w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0 ${
                                n.read ? "bg-[#3a3a3a]" : "bg-[#dfff03]"
                              }`}
                            />
                            <div>
                              <div className="text-white text-xs font-medium">
                                {n.title}
                              </div>
                              <div className="text-[#6b6b6b] text-xs mt-0.5 leading-relaxed">
                                {n.message}
                              </div>
                              <div className="text-[#4a4a4a] text-xs font-mono mt-1">
                                {n.createdAt}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        {/* overflow-x-clip (not hidden) so <main> is not a scroll box and sticky elements follow the page */}
        <main className="flex-1 min-w-0 overflow-x-clip">
          <PageTransition pageKey={page}>{children(page)}</PageTransition>
        </main>
        <Toaster />
      </div>
    </div>
  )
}
