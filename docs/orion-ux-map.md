# Orion — UX implementation map (Prompt 0, read-only)

All paths are under `src/`. No code was changed in this step.

---

## 1. Route map

All signed-in screens live under `app/(app)/` and share `app/(app)/layout.tsx`, which holds the sidebar, phone top bar, bottom tabs, search and banners.

| Area | Route(s) | Main component(s) | Who can open it |
|---|---|---|---|
| Home | `/home` | `app/(app)/home/page.tsx` (481 lines), `components/home/home-cards.tsx` (cards you can rearrange) | everyone (active) |
| Overview | `/overview` | `app/(app)/overview/page.tsx` → `components/overview/team-overview.tsx` | manager+ (`requireRole("manager")`) |
| Projects list | `/projects`, `/projects/new` | `components/projects/projects-browser.tsx`, `project-form.tsx` | everyone; new = manager+ |
| Project (tabs) | `/projects/[id]/dashboard · board · kanban · gantt · calendar · diary · photos · files · materials · variations · chat · settings` | tabs: `components/board/project-tabs.tsx`; shell: `projects/[projectId]/layout.tsx`; Board `board-view.tsx` + `task-drawer.tsx`; Kanban `kanban-view.tsx`; Variations `variations-view.tsx`; Diary `components/diary/*`; Dashboard `components/dashboard/project-dashboard.tsx` | project members (RLS); Settings = managers |
| Aftersales | `/aftersales` (tickets), `/aftersales/tickets/[number]`, `…/visits/[visitId]`, `/aftersales/maintenance`, `…/[id]`, `…/report`, `/aftersales/customers`, `…/[id]`, `/aftersales/report`, `/aftersales/settings` | tabs `components/aftersales/aftersales-tabs.tsx`; `ticket-list.tsx`, `ticket-view.tsx`, `new-ticket-dialog.tsx`, `maintenance-view.tsx`, `customers-view.tsx` | Aftersales module (agent / manager) |
| Aftersales schedule | `/aftersales/schedule` → **redirects to `/schedule`** | — | — |
| Time & Attendance | `/attendance` (Punch), `/attendance/leave`, `leave/calendar`, `overview`, `team`, `days`, `days/[user]/[day]`, `timesheets`, `reports`, `employees`, `employees/[user]`, `employees/balances`, `locations`, `settings` | tabs `components/attendance/attendance-tabs.tsx`; `punch-panel.tsx` | Attendance module (agent / viewer = HR / manager) |
| Daily Update | `/daily-update` (post), `/daily-update/team` (managers' team view and reports) | `components/diary/*` | posting: `can.postDailyUpdate`; team view: manager+ |
| My Tasks | `/my-tasks` | `components/my-tasks/*` | everyone |
| Schedule | `/schedule` | `components/aftersales/schedule-view.tsx` (lives in the aftersales folder) | everyone (the content shown depends on access) |
| Materials | `/materials` (all requests), `/projects/[id]/materials` (one project), `/products` (catalogue) | `components/materials/*`, `components/products/*` | everyone / manager+ for Products |
| Chats | `/chats`, `/chats/[channelId]`, `/projects/[id]/chat` | `components/chat/*` | members of each channel |
| Notifications | `/notifications` + the bell in the top bar | `components/notifications/*` | everyone |
| Profile | `/profile` (account and, on phones, the "more" menu) | `app/(app)/profile/page.tsx` | everyone |
| Personal | `/personal` (private notes and to-dos) | `components/personal/*` | everyone |
| Customers (old) | `/clients` (managers without Aftersales: names list; people with Aftersales are redirected), `/clients/combine` → redirect | `components/clients/*` | manager+ |
| Admin | `/admin` (users, settings), `/admin/modules`, `/admin/banner`, `/admin/messages`, `/admin/activity`, `/admin/audit` | `components/admin/*` | admin |
| Help | `/help` | `components/help/*`, content in `lib/help.ts` (≈100 KB) | everyone (guides filtered by role) |
| Outside the app | `/login`, `/signup`, `/portal/*` (customer portal), `/share/[token]`, `/pending`, `/offline` | — | — |

Loading skeletons exist only for `(app)/loading.tsx`, `projects/[projectId]/loading.tsx` and `chats/[channelId]/loading.tsx`.

---

## 2. Where navigation is defined

| Piece | File | Notes |
|---|---|---|
| **Single source for the menu items** | `components/layout/nav-items.ts` | `PRIMARY_NAV`, `SECONDARY_NAV`, `OVERVIEW_ITEM`, `AFTERSALES_ITEM`, `ATTENDANCE_ITEM`/`ATTENDANCE_TAB`; `phoneNav()` and `sidebarNav()` decide the order; `isActive()` |
| Desktop sidebar | `components/layout/sidebar.tsx` | primary items + bell + refresh + Search, then `SECONDARY_NAV` filtered by `minRole` |
| Phone bottom tabs | `components/layout/bottom-tabs.tsx` | `phoneNav(isManager, aftersales, attendance)` → 4 to 6 tabs |
| Phone top bar | `components/layout/mobile-header.tsx` | Activity (admin), 🔍, refresh, Help, 📅 Schedule, bell, avatar → Profile |
| Phone "more" menu | `app/(app)/profile/page.tsx` (≈line 100–140) | a **second, hand-written list** of My Tasks, Schedule, Material requests, Personal, Products, Customers, Help… |
| Section tabs | `board/project-tabs.tsx`, `aftersales/aftersales-tabs.tsx`, `attendance/attendance-tabs.tsx` | three separate tab components with the same look |

**What the phone tab bar contains**

| Person | Tabs |
|---|---|
| Technician | Home · Projects · (Aftersales) · Daily Update · Chats · (Attendance) |
| Manager / admin | Home · Projects · (Aftersales) · **Overview** · Chats · (Attendance) |

Managers swap Daily Update for Overview.

⚠ The labels on the Profile menu differ from the sidebar ("Material requests" vs "Materials", "Personal notes & to-dos" vs "Personal", "Schedule (visits and who is off)").

---

## 3. Status labels and colours

| Thing | Where defined | Duplicated? |
|---|---|---|
| **Ticket status** (New, Assigned, In progress, Waiting for customer, Resolved, Closed) | `lib/aftersales.ts` `TICKET_STATUS` (label + Tailwind tone); pill `components/aftersales/pills.tsx` `StatusPill` | **Yes, 3×:** SQL `app.as_status_label()` (migration 0033, used in ticket history text and in search subtitles); `lib/portal-labels.ts` `PORTAL_STATUS` (customer wording — on purpose); and `lib/audit.ts` has its own copies |
| Ticket priority | `lib/aftersales.ts` `TICKET_PRIORITY` | single |
| **Project status** (active, on hold, completed, archived) | **No central definition.** `projects/[projectId]/layout.tsx` `STATUS_LABEL`; `project-form.tsx` hard-codes `<option>`s; `lib/audit.ts` again; SQL search uses `initcap()` | **Yes, 3–4×**, and there are no colours at all |
| Project health (green, amber, red) | `lib/health.ts` `HEALTH_LABEL` + `components/health-badge.tsx` | single |
| **Task status (project tasks)** | **Data, not code:** each project has its own `status_labels` rows (name + hex colour), seeded by SQL (`Not started` grey, `Working on it` amber, `Stuck` red, `Done` green — migration 0002). Grouping logic `lib/board.ts` (`STAGE_GROUPS`, `isStatusGroup`); auto-move rules in migration 0054 | Every project can rename or recolour its statuses, so the vocabulary is **not controlled** across projects |
| General (non-project) task status | `types/general-tasks.ts` `GENERAL_STATUSES` (same 4 names, hex colours) + the SQL copy in migration 0026 | 2× (TS + SQL); the colours match the project defaults by hand |
| Material request status | `types/materials.ts` `MATERIAL_STATUS` | single, but a different colour style (`bg-sky-100` vs tickets' `bg-sky-600/15`) |
| Leave status | `lib/leave.ts` `STATUS_LABEL` | single |
| Maintenance kind | `lib/maintenance.ts` `MAINT_KIND` | single |
| Gantt fallback colour | `lib/gantt/layout.ts` `NO_STATUS_COLOR` | — |

**Summary:** there is no single "status vocabulary + colour" file.
- **Two colour systems:** Tailwind tone classes for tickets, materials and leave; hex colours for tasks.
- **"In progress":**
  - for tickets, amber;
  - for project tasks, "Working on it" (amber);
  - "In progress" is also a Kanban *group* name.
- **"Waiting":**
  - for tickets, "Waiting for customer" (violet);
  - for general tasks, "Waiting" (violet).
- **"Done", "Resolved", "Delivered", "Completed":** all green, but defined separately.

---

## 4. Shared components (`components/ui/`)

| Need | What exists | Gaps |
|---|---|---|
| Cards | `card.tsx` (Card, Header, Title, Description, Content, Footer) | used everywhere, good |
| Primary buttons | `button.tsx` (default = blue, outline, secondary, ghost, destructive, link; default height `h-11`) + `submit-button.tsx` | good; there's no shared "sticky bottom action bar" (only ad hoc in `leave-balances-view.tsx`) |
| Forms | `form-field.tsx`, `input.tsx`, `textarea.tsx`, `native-select.tsx`, `date-input.tsx`, `switch.tsx`, `password-input.tsx`, `mention-box.tsx` | good |
| Modals | `dialog.tsx` (centred), `confirm.tsx` (`useConfirm`) | good |
| Drawers | `sheet.tsx` (task drawer, filters) | good |
| Menus / popovers | `dropdown-menu.tsx`, `popover.tsx` | good |
| Badges | `badge.tsx`; status pills are per module (`aftersales/pills.tsx`, `health-badge.tsx`, materials inline) | **no shared `StatusBadge`** |
| Page header | `layout/page-header.tsx` | good |
| Section tabs | three separate components (project, aftersales, attendance) | could share one `SectionTabs` |
| **Tables** | **none shared.** Plain `<table>` only in reports: attendance timesheets/reports, materials report, aftersales and maintenance reports, products. Lists (tickets, customers, materials, my tasks) are cards. The Board is a custom grid | no sortable/filterable table component |
| **Filter chips** | **none shared.** Board `filter-bar.tsx`; `Chip` in `admin/messages-view.tsx` and `attendance/day-rows.tsx`; `Segmented` in `gantt-view.tsx`; `Chips` in `gantt/export-dialog.tsx`; ticket views list. About 33 hand-styled chip/pill toggles | candidate for one `FilterChips` |
| **Empty states** | **none shared.** About 54 hand-made dashed-border boxes with different wording ("Nothing assigned to you right now", "No sites yet"…) | candidate for one `EmptyState` |
| Loading skeletons | `skeleton.tsx` (`Skeleton`, `LoadingArea`) + 3 route `loading.tsx` files | most sections have no skeleton |
| Progress | `progress.tsx` | good |
| Avatars | `avatar.tsx` | good |

---

## 5. How roles and permissions shape navigation and Home

There are two separate permission ideas.

**1. Role** (`profiles.role`): admin, manager, technician, basic.
- Labels in `lib/auth/roles.ts`: "Administrator, Manager, Technician, Basic".
- Checks: `hasRole()`, `requireRole()`, and the `can.*` helpers (`can.postDailyUpdate`, `can.seeAllProjects`…).

**2. Module level** (`module_access`), per module:
- **Aftersales:** agent or manager.
- **Attendance:** agent, viewer (HR) or manager.
- Admins always count as manager.
- Code: `lib/modules.ts` (`getModuleLevel`, `levelAtLeast`, `requireModule`).

**What they control**

| What | Controlled by |
|---|---|
| Overview tab or sidebar item | role ≥ manager (`OVERVIEW_ITEM.minRole`) |
| Aftersales tab | module level (any) |
| Attendance tab | module level (any) |
| Products, Customers | role ≥ manager (`SECONDARY_NAV`) |
| Admin, Activity, Audit log | admin |
| **Home cards** (`home/page.tsx` line ≈124) | `attendance` if the module; `daily` + `materials` (team overview) if manager; `tasks` and `waiting` always; `tickets` if Aftersales; `maintenance` if allowed; `attention` (project health) if `can.seeAllProjects`; `shortcuts` always. Each person can reorder them (saved in `user_metadata.home_layout`) |
| Shortcuts | "Post a daily update" and "Request materials" only if `can.postDailyUpdate` |
| Real data | RLS in Postgres. The UI hiding things is convenience; the database is the guard |

---

## 6. Duplicated concepts

| Pair | What's actually there | Risk to users |
|---|---|---|
| **Home vs Overview** | Home shows *my* work plus, for managers, a compact copy of the Overview cards (`TeamOverviewCards`). Overview (`/overview`) is the same team view at full size, plus Post/Request/Export buttons. Managers get Overview instead of Daily Update in the phone tabs | Two places for the same team information; managers have no Daily Update tab |
| **Diary vs Daily Update** | The same data (`daily_updates`). *Daily Update* = the posting form (`/daily-update`) and the managers' team view (`/daily-update/team`, titled "Team daily updates"). *Diary* = the project tab showing that project's updates. The Overview also links to "Team overview & reports" | Three names for one thing (Daily update / Diary / Team overview) |
| **Schedule vs Aftersales schedule** | Already one page: `/aftersales/schedule` redirects to `/schedule`. But the Aftersales tabs include "Schedule", which **leaves** Aftersales; `schedule-view.tsx` lives in `components/aftersales/`; Schedule also appears in the top bar 📅, the sidebar and the Profile menu | Mostly solved; the tab leaving the section is confusing |
| **Customers in two places** | `/aftersales/customers` is the real list ("Customers & sites"). `/clients` (sidebar "Customers", manager+) redirects Aftersales users there and otherwise shows a read-only names list. The database table is still `clients` (hidden mirror) | Only the label/route differ now; the sidebar entry duplicates the Aftersales tab for Aftersales users |
| **Materials vs Material requests** | Sidebar "Materials" = `/materials` = material **requests**; the project tab "Materials" = the same requests for one project; "Products" = the catalogue. The Profile menu says "Material requests"; Home says "Request materials" | Inconsistent names for one thing |
| **Personal vs Profile** | `/profile` = your account **and** (on phones) the menu for everything not in the tab bar. `/personal` = private to-dos and notes | Similar words, different jobs; Profile doubling as "More" is hidden |
| **Level vs Role** | Code calls it *role*; the UI says "**Your level** can view daily updates…" (3 places). Modules also have *levels* (Agent, HR, Manager). Admin → Users picks a role; Admin → Modules picks a level | Users see "level" for two different things |
| Also: two "Overview"s | `/overview` (projects team) and `/attendance/overview` (attendance tab) | same word, different screens |
| Also: home counts | Home's "overdue / due today" counts link to `/my-tasks` **unfiltered** (My Tasks has no filter in its URL) | breaks the "every count drills into a filtered list" rule |

---

## 7. Proposed order: small, safe commits

Each step is one commit, uses the UI only (no database changes) and keeps routes working.

**A. Foundations (no visible change, or tiny)**
1. One status file: `lib/status.ts` with label + colour for ticket, material, leave, **project** and general-task statuses, all in one tone style. The existing exports keep working (re-exported) so nothing breaks.
2. Shared `StatusBadge`, `EmptyState`, `FilterChips` and `SectionTabs` components. They are **added only**, with no screens switched yet.

**B. Names (wording only)**
3. One name per concept across the sidebar, Profile menu, tabs, page titles and Help:
   - "Materials" (requests) vs "Products";
   - "Daily updates" everywhere (the project tab can stay "Diary" or become "Daily updates", your choice);
   - "Role" instead of "level" for roles;
   - the two "Overview"s told apart.
4. Profile menu built from `nav-items.ts` instead of its own list, so labels can't drift.

**C. Adopt the shared pieces, one area per commit**
5. Ticket, material and project status badges use `StatusBadge` (same colours as today where they already exist; projects gain colours).
6. Empty states → `EmptyState`, one module per commit.
7. Filter chips → `FilterChips` (tickets list, materials, My Tasks first).

**D. "What is my work today?"**
8. Home counts become links to filtered lists: My Tasks gets `?due=overdue|today`, tickets get their existing `?view=`.
9. Home "Today" strip at the top: punch status, today's visits, overdue tasks and tickets due, each a link. It reuses data Home already loads.
10. Sticky primary action on phones for long forms (Daily Update submit, New Ticket submit, visit sign-off). The forms themselves don't change.

**E. Desktop density**
11. A shared table (sortable columns, column filters, row selection) used first on read-only lists: customers, materials requests, then tickets.
12. Bulk actions on those tables (e.g. assign or close tickets), one list at a time.

**F. Navigation (last, after names have settled)**
13. Decide on Home vs Overview for managers (e.g. Overview becomes a section of Home, keeping the `/overview` route), and the Aftersales "Schedule" tab.
14. Loading skeletons for the slowest screens (Home, tickets, materials).

---

## The five safest first changes

1. **Add `lib/status.ts`** (one vocabulary + colours) and re-export the current names from it. Nothing visible changes and every import keeps working.
2. **Add shared `EmptyState` / `StatusBadge` / `FilterChips`** without using them yet. These are new files only.
3. **Wording fixes:** "role" instead of "level"; identical labels in the sidebar, Profile menu and page titles. Only text changes.
4. **Profile phone menu generated from `nav-items.ts`.** Same items, one source.
5. **Home counts link to filtered lists.** This adds an optional `?due=` filter to My Tasks; without the parameter the page behaves as today.

## Riskiest changes — don't do these together

- **Navigation restructuring** (Home vs Overview merge, tab bar changes) **together with** renaming. People lose both where things are and what they're called at once. Rename first, move later.
- **Touching Punch In, the Daily Update form or the New Ticket form while also adding sticky actions or shared components.** These are the strongest flows. Change one thing at a time and test them on a real phone.
- **A controlled task-status vocabulary.** Project statuses are per-project data (renamable, recolourable) and drive Kanban groups and the auto-move rules (migration 0054). Locking them down needs a database change and data clean-up, so I'd ask for your approval first. A UI-only step can map them to the shared colours, though.
- **The shared table plus bulk actions on Tickets in the same commit as status-badge changes.** Tickets drive SLA, emails and the customer portal; keep the visual changes and the new actions apart.
- **Moving the Board grid onto the shared table.** The Board is a custom grid with inline editing, drag-and-drop and offline queueing. Leave it out of the table work.
