import type { AppRole } from "@/types/database";

/**
 * "What's new" — newest first. ADD AN ENTRY AT THE TOP whenever a feature ships.
 * `id` must be unique (YYYY-MM-DD-name). The red dot shows when the entry at the
 * top isn't the one the person last saw.
 * `minRole` hides entries from people who can't use that feature.
 */
export type WhatsNewEntry = {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  body: string;
  help?: string; // link to the matching Help guide
  minRole?: AppRole;
};

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2026-12-18-remote-support",
    date: "2026-12-18",
    title: "Log remote support on tickets",
    body: "Aftersales: helped a customer by phone or remote desktop? On the ticket tap New visit → Remote support. Choose how it was done, time it with the timer or add the time afterwards, write the work done and tap Confirm & finish — no signature needed. The Remote support report is saved with the ticket and emailed to the customer (you can untick it).",
    help: "/help#aftersales",
  },
  {
    id: "2026-12-14-maint-date-to-confirm",
    date: "2026-12-14",
    title: "Maintenance plans without a date",
    body: "Aftersales → Maintenance: the client hasn't confirmed a date yet? Leave the date empty and save the plan. It goes under a new “Date to confirm” group — no reminders or jobs until you tap Set date. If it's still without a date after 14 days, the person in charge is reminded to chase the client (then weekly). Home and the monthly report show how many plans need a date.",
    help: "/help#aftersales",
  },
  {
    id: "2026-12-14-comment-reactions",
    date: "2026-12-14",
    title: "React to task comments with an emoji",
    body: "Under any comment on a task, tap 🙂 and pick 👍 ❤️ 😂 😮 🎉 ✅ 🙏 or 👀 — the person who wrote it is told. A reaction counts as a reply, so a quick 👍 also stops a nudge or reminder.",
    help: "/help#tasks",
  },
  {
    id: "2026-12-13-comment-nudges",
    date: "2026-12-13",
    title: "Nudge people who haven't replied",
    body: "Asked something in a task comment and heard nothing? Tap Nudge under your comment — the people you tagged (or the task's people) get “… is waiting for your reply”. When you post, you can also choose “Remind them if no reply in 1 day / 2 days / 1 week” and the app nudges them for you. Home has a new “Waiting for a reply” card with everything you're still waiting on.",
    help: "/help#tasks",
  },
  {
    id: "2026-12-12-ticket-closed-email",
    date: "2026-12-12",
    title: "Customers are told when their ticket is closed",
    body: "Aftersales: when you set a ticket to Resolved, the customer gets an email from support@ — “Your ticket OGT-1234 has been resolved and closed” — in the same email conversation. You see it before it goes and can untick it for that ticket. If they reply, the ticket opens again. Managers change the wording or switch it off in Aftersales → Settings.",
    help: "/help#aftersales",
  },
  {
    id: "2026-12-12-leave-admin",
    date: "2026-12-12",
    title: "Add and change leave for your team",
    body: "Managers and administrators: add leave for someone and tick Approve now — it's approved straight away and they're told (also from the person's page in Employees → Add leave). Tap Change on any request to cancel some days (came back early) or change the dates or type (e.g. annual → sick). Administrators and HR can set everyone's opening balances at once in Employees → Leave balances.",
    help: "/help#attendance",
    minRole: "manager",
  },
  {
    id: "2026-12-11-maintenance-reminders",
    date: "2026-12-11",
    title: "Maintenance reminders, automatic jobs and a monthly report",
    body: "Maintenance plans now remind the technician (or the managers) when they're coming up, and again when overdue; renewals warn you before the last day to cancel. Switch on Make the job by itself and the job is created on the first reminder day — signing its visit marks the plan done. There's a Maintenance due card on Home and a monthly report (Maintenance → Report) with Excel download.",
    help: "/help#aftersales",
  },
  {
    id: "2026-12-11-maintenance",
    date: "2026-12-11",
    title: "Maintenance plans in Aftersales",
    body: "Aftersales → Maintenance keeps track of service visits (e.g. six-monthly AC), equipment (e.g. each fire extinguisher) and renewals (e.g. PBX subscription) for any customer — even old jobs that were never in the app. See what's overdue and due this month, or view it as a calendar. Managers create the job for the technician with one tap; Mark done keeps the history and works out the next date. Marking a project Completed offers to set it up.",
    help: "/help#aftersales",
  },
  {
    id: "2026-12-10-managers-only-tasks",
    date: "2026-12-10",
    title: "Tasks for managers only",
    body: "Open a task and choose Who sees it → 🔒 Managers only (e.g. a payment claim). Only the project's managers and the administrators see it, with its comments and files — technicians, basic users and the client don't.",
    help: "/help#tasks",
    minRole: "manager",
  },
  {
    id: "2026-12-10-auto-move-by-status",
    date: "2026-12-10",
    title: "Tasks move to In progress and Done by themselves",
    body: "Change a task to Working on it and it moves to the In progress group; mark it Done and it moves to Done. Reopen it and it goes back to In progress. With a To do group, Not started tasks go there. Works only in projects that have groups with those names; Stuck tasks stay put.",
    help: "/help#tasks",
    minRole: "manager",
  },
  {
    id: "2026-12-09-edit-comments",
    date: "2026-12-09",
    title: "Edit your task comments — and their files",
    body: "Tap the ✏️ pencil on your own comment to fix the text, tag someone else, remove a photo or file (✕) or add new ones — without deleting the comment. Edited comments show “· edited”, and only newly tagged people are notified. General tasks now take photos, videos and files in comments too (📎).",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-12-09-gantt-export-timeline",
    date: "2026-12-09",
    title: "Gantt export: days, weeks or months",
    body: "When you export or print the Gantt chart, choose Days, Weeks or Months at the top. It starts the same as the Gantt on your screen, so zoom to Days and the PDF comes out in days.",
    help: "/help#gantt",
  },
  {
    id: "2026-12-08-task-comment-tags",
    date: "2026-12-08",
    title: "Tag people in task comments",
    body: "In a task's comments, type @ and pick a name to tag someone. They get a notification with a link straight to the task — even if it isn't given to them. Works on project tasks and General tasks.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-12-07-material-deliveries",
    date: "2026-12-07",
    title: "Material requests: split between our stores and suppliers",
    body: "Managers can now tap Split by source on a request, so some items come from our stores and others from one or more suppliers. Each delivery is tracked on its own — ordered or picked, expected date, received on site, delivery notes — and the worker is told about each one. Workers can suggest where each item should come from, and Materials has a new filter: From our stores – still to pick.",
    help: "/help#materials",
    minRole: "technician",
  },
  {
    id: "2026-12-07-comment-videos",
    date: "2026-12-07",
    title: "Videos on task comments",
    body: "The 📎 on a task's comments now takes videos too — up to 200 MB, about 2–4 minutes from a phone — and they play right under the comment.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-12-07-comment-files",
    date: "2026-12-07",
    title: "Photos and files on task comments",
    body: "Tap the 📎 next to a task's comment box to attach site photos or files to your comment — technicians too. Deleting the comment deletes its files (you're asked first).",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-12-03-job-visits",
    date: "2026-12-03",
    title: "Aftersales: job visits with a signed service report",
    body: "On a ticket, tap New visit: time the travel and the job, write the work done, list the materials, take before/after photos, and get the customer to sign on the phone. A PDF service report is made, kept with the ticket and emailed to the customer.",
    help: "/help#aftersales",
    minRole: "technician",
  },
  {
    id: "2026-12-02-technicians-view-tasks",
    date: "2026-12-02",
    title: "Project tasks: technicians view and comment",
    body: "Technicians now see their projects' tasks and comment on them; the project's managers and administrators make the changes (status, dates, checklists, files, who's on it). Daily updates, photos, chat and material requests work as before.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-11-30-attendance-reports",
    date: "2026-11-30",
    title: "Time & Attendance: Overview and monthly reports",
    body: "New Overview tab (who's in, what's waiting, this month's hours per project against budget) and Reports: hours and overtime per project and per person, leave, absences and missing punches — with costs for administrators and HR — as Excel or PDF.",
    help: "/help#attendance",
    minRole: "manager",
  },
  {
    id: "2026-11-30-daily-hours",
    date: "2026-11-30",
    title: "Daily hours per project, approved by managers",
    body: "Time & Attendance → Daily hours drafts each person's day from their punches. Managers split it across projects, Aftersales tickets or other jobs and approve it — or approve all complete days at once. Forgot to punch? Ask for a correction from the Punch page.",
    help: "/help#attendance",
  },
  {
    id: "2026-11-30-leave",
    date: "2026-11-30",
    title: "Leave: apply, approve and see who's off",
    body: "In Time & Attendance → Leave, apply for annual, sick or other leave — full days, half days or hours, with weekends and Malta public holidays skipped and your balance shown. Managers approve all or some of the days, and the Leave calendar shows who's off.",
    help: "/help#attendance",
  },
  {
    id: "2026-11-30-attendance-employees",
    date: "2026-11-30",
    title: "Time & Attendance: employee details and settings",
    body: "New Employees and Settings tabs. Administrators and HR keep each person's employee number, position, working hours, leave allowance, overtime rate — and, privately, ID card number and hourly cost. Settings has the overtime rules and leave types. Projects get Budget hours in their Settings.",
    help: "/help#attendance",
    minRole: "manager",
  },
  {
    id: "2026-11-30-attendance-project-site",
    date: "2026-11-30",
    title: "Punches checked against the project's site",
    body: "When someone chooses a project as they punch in, Time & Attendance now checks they're at that project's site — not just at any work location — and shows how far away they were if not. Set each project's site in the project's Settings → Site location.",
    help: "/help#attendance",
    minRole: "manager",
  },
  {
    id: "2026-11-30-private-chats",
    date: "2026-11-30",
    title: "Private one-to-one chats",
    body: "In Chats, tap New message and choose a person to chat privately — only the two of you can read it, with photos, files and replies like any chat. You'll get a phone notification when someone writes to you.",
    help: "/help#chats",
  },
  {
    id: "2026-11-28-attendance-maps-link",
    date: "2026-11-28",
    title: "Work locations from a Google Maps link",
    body: "Adding a work location in Time & Attendance? Paste a Google Maps link (Share → Copy link) into Location — the app reads the place from it, so nobody needs to go to the site.",
    help: "/help#attendance",
    minRole: "admin",
  },
  {
    id: "2026-11-28-attendance-hr",
    date: "2026-11-28",
    title: "Time & Attendance: HR view & export only",
    body: "A new level in Admin → Modules → Time & Attendance: “HR — view & export only”. HR sees Who's in and everyone's Timesheets and downloads the Excel, but can't correct punches or change work locations.",
    help: "/help#attendance",
    minRole: "admin",
  },
  {
    id: "2026-11-28-profile-top-right",
    date: "2026-11-28",
    title: "Profile moved to your picture at the top",
    body: "On phones, Profile is no longer a tab at the bottom — tap your picture at the top right for your details, notifications and the menu (My Tasks, Materials, Help…). People with Time & Attendance get an Attendance tab in its place, with a green dot while they're punched in.",
    help: "/help#getting-started",
  },
  {
    id: "2026-11-28-time-attendance",
    date: "2026-11-28",
    title: "Time & Attendance (punch in / out)",
    body: "A new module for punching in and out from the phone, with where it was done. Administrators only for now — give people access in Admin → Modules (Employee or Manager). Managers get Who's in, Timesheets with corrections, Work locations and an Excel export.",
    help: "/help#attendance",
    minRole: "admin",
  },
  {
    id: "2026-11-28-daily-other-job",
    date: "2026-11-28",
    title: "Daily updates for jobs that aren't a project",
    body: "Went on a call-out or a small job that isn't in the app? In Daily Update choose “Other job (not a project)”, write the job and location (and the OGT ticket if there is one). Managers see it with everyone's updates and can move it into a project later.",
    help: "/help#daily-update",
    minRole: "technician",
  },
  {
    id: "2026-11-28-arrange-home",
    date: "2026-11-28",
    title: "Arrange your Home",
    body: "Tap Arrange on Home to put the cards in your own order — drag them or use the arrows — and hide the ones you don't need. It's saved to your account, on all your devices.",
    help: "/help#home",
  },
  {
    id: "2026-11-28-my-tickets",
    date: "2026-11-28",
    title: "Your Aftersales tickets in My Tasks",
    body: "If you use Aftersales, the tickets assigned to you now show as “My tickets” at the top of My Tasks and on Home — overdue ones first, with when a reply or fix is due.",
    help: "/help#aftersales",
  },
  {
    id: "2026-11-27-gantt-column",
    date: "2026-11-27",
    title: "Gantt: drag to widen the task names",
    body: "On the Gantt, drag the grip on the line between the task names and the timeline to see full names — or double-tap it to fit the longest name. Your width is remembered on your device.",
    help: "/help#gantt",
  },
  {
    id: "2026-11-27-gantt-export",
    date: "2026-11-27",
    title: "Gantt export: fit to page, live preview and print",
    body: "Export now lets you fit the whole chart on 1 page, fit the width over more pages, or make a poster of sheets across × down — on A4 to A1 or Letter, landscape or portrait. Pick the dates and groups, text size and what to show, see a live preview, then download or print.",
    help: "/help#gantt",
    minRole: "manager",
  },
  {
    id: "2026-11-27-projects-list",
    date: "2026-11-27",
    title: "Projects as a list, search, and jumping between projects",
    body: "On Projects, switch between Cards and a compact List (remembered on your device) and find projects by name, code or client. Inside a project, tap ⇅ next to its name to jump to another project on the same tab.",
    help: "/help#projects",
  },
  {
    id: "2026-11-27-daily-comments",
    date: "2026-11-27",
    title: "Comments on daily updates",
    body: "Tap Comment under a daily update to ask a question or reply — type @ to mention someone. Whoever posted the update, and everyone else in the conversation, gets a notification.",
    help: "/help#daily-update",
  },
  {
    id: "2026-11-27-aftersales-portal",
    date: "2026-11-27",
    title: "Aftersales: customer portal",
    body: "Customers can now sign in at /portal with a link emailed to them (no password) to see their requests, reply, add photos and open new requests. Only saved contacts can sign in; they never see internal notes. Share a company's requests with all its contacts from the customer's page.",
    help: "/help#aftersales",
    minRole: "admin",
  },
  {
    id: "2026-11-27-aftersales-targets",
    date: "2026-11-27",
    title: "Aftersales: response targets, alerts and a report",
    body: "Tickets now show when the first reply and the fix are due (working hours, Malta holidays excluded; the clock stops while waiting for the customer). Whoever has the ticket is warned before it's late, and managers are told when it's missed. New Overdue tab, a monthly Report with Excel, and resolved tickets close after 7 quiet days.",
    help: "/help#aftersales",
    minRole: "admin",
  },
  {
    id: "2026-11-27-aftersales-email",
    date: "2026-11-27",
    title: "Aftersales: emails to support@ open tickets",
    body: "Once support@ is connected (Aftersales → Settings), new emails open tickets by themselves and the customer gets an automatic reply with the OGT number. Replies — with the OGT number, in the same conversation, or the same subject — go onto the same ticket. Your replies in the app are emailed from support@ in the same conversation.",
    help: "/help#aftersales",
    minRole: "admin",
  },
  {
    id: "2026-11-27-aftersales",
    date: "2026-11-27",
    title: "Aftersales module: support tickets (OGT-1001…)",
    body: "A new module for aftersales and maintenance requests: tickets with status, priority, category and who's on it; customers with their contacts and sites (with warranty end dates — they don't need to be projects in the app); replies, internal notes and files on each ticket. Administrators choose who can use it in Admin → Modules. Next: emails to support@ will open tickets by themselves.",
    help: "/help#aftersales",
    minRole: "admin",
  },
  {
    id: "2026-11-26-banner",
    date: "2026-11-26",
    title: "Banner for announcements and reminders",
    body: "Admin → Banner: put short announcements or reminders in a strip at the top of every screen. Pick Info, Reminder or Urgent, add a link — or make it a one-tap “Turn on notifications” button that only shows for people who haven't turned them on — choose who sees it and how long it shows (today, 3 days, 1 or 2 weeks, until a date, from–to, or until removed). Several messages take turns every 7 seconds.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-26-daily-summary-for-all",
    date: "2026-11-26",
    title: "Daily email summary is now on for everyone",
    body: "Each morning you get one email with your tasks due soon and what happened since yesterday — only on days there's something to tell you. Don't want it? Switch it off in Profile → Notifications.",
    help: "/help#notifications",
  },
  {
    id: "2026-11-26-variations",
    date: "2026-11-26",
    title: "Variations (VO-001) for client changes",
    body: "When a client changes work that's already done, open the task and tap “Client change → Variation”. The original stays Done and the extra work becomes VO-001 in a Variations group, with what changed, who asked and the client's approval. The project's Variations tab lists them all, with Excel export.",
    help: "/help#tasks",
    minRole: "manager",
  },
  {
    id: "2026-11-26-material-documents",
    date: "2026-11-26",
    title: "Delivery notes and “Received on site” for material requests",
    body: "When materials arrive, open the request and tap “Received on site”: confirm the quantities and take a photo of the delivery note. Invoices and other documents can be added any time under “Delivery documents”. Managers are notified.",
    help: "/help#materials",
    minRole: "technician",
  },
  {
    id: "2026-11-26-refresh",
    date: "2026-11-26",
    title: "Refresh without closing the app",
    body: "Tap ⟳ at the top (or pull the page down on your phone) to see the latest. When there's a new version of the app, a bar offers “Update” — no more closing and reopening.",
  },
  {
    id: "2026-11-26-duplicate-task",
    date: "2026-11-26",
    title: "Duplicate a task",
    body: "Open a task and tap “Duplicate” to copy it within the same project — right below the original or into another group — with its description, checklist, people and priority.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-11-25-confirm-deletes",
    date: "2026-11-25",
    title: "No more deleting by mistake",
    body: "Everything that deletes or removes something now asks “Are you sure?” first — including to-dos and checklist steps. Deleting a whole project needs its name typed in.",
  },
  {
    id: "2026-11-25-audit-log",
    date: "2026-11-25",
    title: "Audit log and recycle bin",
    body: "Admin → Audit log shows who created, changed or deleted what, and when — search by task name, project or person. Deleted tasks go to the Recycle bin for 30 days and can be restored with their checklist, comments, files and people. Each task also shows its History.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-25-materials-by-project",
    date: "2026-11-25",
    title: "Material requests grouped by project",
    body: "Material requests (and the card on Home / Overview) are now grouped under each project with how many are open, urgent and late — projects needing attention first. Tap a project to fold it; switch “Group by project” off for the plain list.",
    help: "/help#materials",
    minRole: "manager",
  },
  {
    id: "2026-11-25-message-window",
    date: "2026-11-25",
    title: "Choose when important messages are sent again",
    body: "Unread important messages are now sent again only between 7am and 5pm by default. Change the default in Admin → Settings (times, weekdays only, how many days), or change it for a single message when you send it.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-25-quick-project-task",
    date: "2026-11-25",
    title: "Add project tasks straight from My Tasks",
    body: "My Tasks → New task now has a Project choice: pick a project and group to add a normal project task (with people, due date and priority) without opening the project — or leave it on “No project” for a general task.",
    help: "/help#my-tasks",
    minRole: "manager",
  },
  {
    id: "2026-11-25-general-tasks",
    date: "2026-11-25",
    title: "General tasks — not linked to a project",
    body: "Managers and administrators can give a colleague a task that isn't part of a project — e.g. chase a client about a tender. Tap “New task” in My Tasks, choose who, a due date and (optionally) the client. It shows in their My Tasks with reminders; follow it under “Tasks I gave”.",
    help: "/help#my-tasks",
    minRole: "technician",
  },
  {
    id: "2026-11-25-export-updates",
    date: "2026-11-25",
    title: "Export daily updates to Excel or PDF",
    body: "On Team daily updates (and Overview), tap “Export updates”: pick today, this week, last month or any dates, all projects or one, everyone or one person — and download Excel (with hours per person) or a PDF.",
    help: "/help#daily-update",
    minRole: "manager",
  },
  {
    id: "2026-11-25-important-messages",
    date: "2026-11-25",
    title: "Important messages people can't miss",
    body: "Admin → Important messages: send a message to a level, projects or chosen people. They get a phone notification that stays on screen, the message covers the app until they tap “I've read this”, and it's sent again until they do. You see who has read it.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-25-activity",
    date: "2026-11-25",
    title: "Activity: see who is using the app",
    body: "Admin → Activity lists everyone with when they last opened the app, their last daily update and whether phone notifications are on — least active first, so you can follow up.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-24-daily-reminder",
    date: "2026-11-24",
    title: "Reminder to post your daily update",
    body: "On working days at 4:30pm, technicians who haven't posted that day's daily update get a phone reminder — tap it to post. Administrators can change the time (or switch it off) in Admin → Settings.",
    help: "/help#daily-update",
    minRole: "technician",
  },
  {
    id: "2026-11-24-admin-names",
    date: "2026-11-24",
    title: "Administrators can fill in people's names",
    body: "In Admin, tap the pencil next to anyone to type their first name and surname — handy for people who only show as an email. A “No name yet” tag shows who still needs one.",
    help: "/help#admin",
    minRole: "admin",
  },
  {
    id: "2026-11-24-overview",
    date: "2026-11-24",
    title: "Overview: daily updates and material requests at a glance",
    body: "Home now starts with two cards: who has (and hasn't) posted today's daily update, and open material requests — urgent and late first. On phones, Overview replaces Daily Update in the bottom bar, with a red number when new material requests come in. Post your own update from the button on Overview.",
    help: "/help#home",
    minRole: "manager",
  },
  {
    id: "2026-11-24-products-excel",
    date: "2026-11-24",
    title: "Product list to and from Excel",
    body: "In Products, tap “Export to Excel” to download the full list. Add new products at the bottom of the spreadsheet and upload it with “Import from Excel” — only the new ones are added; existing products are left as they are.",
    help: "/help#materials",
    minRole: "manager",
  },
  {
    id: "2026-11-23-task-order",
    date: "2026-11-23",
    title: "Insert tasks in between, and reorder",
    body: "Open a task and tap “Insert task above/below” to add one exactly where it belongs — linked tasks stay in a chain (A → new → B). Drag tasks by their handle on the Board (or use Move up/down) to change the order. Managers can also move whole groups from the group's ⋯ menu. The Gantt follows.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-11-23-products-report",
    date: "2026-11-23",
    title: "Product list and materials report",
    body: "When requesting materials, pick products from a list instead of typing them (the unit fills in). Managers keep the list under Products, and each project's Materials tab now has a materials report — what was delivered, per product, for any dates — as PDF or Excel.",
    help: "/help#materials",
  },
  {
    id: "2026-11-22-board-percent",
    date: "2026-11-22",
    title: "% complete on the Board and Kanban",
    body: "Each group on the Board shows how complete it is (e.g. “6 tasks · 85% complete”), and task cards on phones and on Kanban show their %.",
    help: "/help#tasks",
  },
  {
    id: "2026-11-22-gantt-percent",
    date: "2026-11-22",
    title: "% complete on the Gantt",
    body: "The Gantt chart (and its PDF export) now shows each task's % complete next to its name and beside its bar, and an average for each group — like a programme of works. PDF exports also print every page properly now.",
    help: "/help#gantt",
  },
  {
    id: "2026-11-22-material-requests",
    date: "2026-11-22",
    title: "Material requests 📦",
    body: "Ask for materials to be delivered to site from a project's new Materials tab — items, quantities, needed-by date and photos, even without signal. Managers mark them ordered and delivered, and you're told at each step. Includes a PDF for suppliers, Reorder, and a running list of what's been delivered.",
    help: "/help#materials",
  },
  {
    id: "2026-11-22-stay-signed-in",
    date: "2026-11-22",
    title: "Fewer unexpected sign-outs",
    body: "With “Keep me signed in” ticked, the app now keeps you signed in on iPhone too — a weak signal on site no longer sends you back to the sign-in page.",
  },
  {
    id: "2026-11-22-chat-media",
    date: "2026-11-22",
    title: "Photos & files in chats",
    body: "See every photo and file ever shared in a chat in one place — open the chat's ⋯ menu and tap “Photos & files”. Tap “Go to message” to jump to where it was posted.",
    help: "/help#chats",
  },
  {
    id: "2026-11-22-copy-task",
    date: "2026-11-22",
    title: "Copy a task to other projects",
    body: "Set up a task once — like a monthly bill — and copy it to other projects, each with its own date. Open the task and tap “Copy to other projects”.",
    help: "/help#tasks",
    minRole: "technician",
  },
  {
    id: "2026-11-21-project-access",
    date: "2026-11-21",
    title: "You only see your own projects",
    body: "Projects (and their tasks, chats, photos and updates) are now only visible to the people added to them. Managers see the projects they're on or created; administrators still see everything. Missing a project? Ask to be added in its Settings → People.",
    help: "/help#levels",
  },
  {
    id: "2026-11-21-whats-new",
    date: "2026-11-21",
    title: "What's new",
    body: "This list! Tap “What's new” on Home to see every improvement as it's added. A red dot means there's something you haven't seen yet.",
  },
  {
    id: "2026-11-21-internal-tasks",
    date: "2026-11-21",
    title: "Internal tasks 🔒",
    body: "Mark a task as Internal (e.g. “Issue monthly invoice”) to keep it off the client's programme of works. It's left out of client links, Gantt exports and % complete, but your team still sees it on the Board and My Tasks.",
    help: "/help#tasks",
  },
  {
    id: "2026-11-21-repeating-tasks",
    date: "2026-11-21",
    title: "Repeating tasks 🔁",
    body: "Tasks can repeat every day, weekday, week, 2 weeks, month, 3 months or year. When you mark one Done, the next one appears automatically with the same owners and checklist.",
    help: "/help#tasks",
  },
  {
    id: "2026-11-21-chat-notifications",
    date: "2026-11-21",
    title: "Chat messages on your phone",
    body: "Every new chat message now pops up on your phone, like WhatsApp — grouped per chat, with the unread count on the app icon. Tap “Turn on notifications” at the top of Chats. Mute a busy chat if it's too much.",
    help: "/help#chats",
  },
  {
    id: "2026-11-20-speed-check",
    date: "2026-11-20",
    title: "Speed check for administrators",
    body: "Admin → Speed check shows where the app's server runs and how quickly it reaches the database.",
    minRole: "admin",
  },
  {
    id: "2026-11-20-faster",
    date: "2026-11-20",
    title: "Faster app",
    body: "Pages load noticeably quicker, and when you tap something the new screen appears straight away while its details load.",
  },
  {
    id: "2026-11-20-bullet-lists",
    date: "2026-11-20",
    title: "Bullet lists in notes",
    body: "Personal notes have a Bullet list button. Press Enter for the next bullet, twice to end the list — or start a line with “- ”.",
    help: "/help#personal",
  },
  {
    id: "2026-11-20-help",
    date: "2026-11-20",
    title: "Help & how-to guides",
    body: "Step-by-step guides for every part of the app, with search. Find them under Help in the menu, or the ? at the top on phones.",
    help: "/help",
  },
  {
    id: "2026-11-20-personal",
    date: "2026-11-20",
    title: "Personal notes & to-dos",
    body: "Your own private to-do list (with reminders) and notes. Only you can see them — not your manager, not the administrators.",
    help: "/help#personal",
  },
  {
    id: "2026-11-20-remember-me",
    date: "2026-11-20",
    title: "Stay signed in",
    body: "“Keep me signed in on this device” on the sign-in page, and Home now greets you by name.",
    help: "/help#getting-started",
  },
  {
    id: "2026-11-20-launch",
    date: "2026-11-20",
    title: "Orion Projects is live 🚀",
    body: "Projects with Board, Kanban, Gantt and Calendar views; daily updates with site photos (even without signal); company, management and project chats; notifications and delay warnings; client share links and PDF exports; and an app you can install on your phone.",
    help: "/help#getting-started",
  },
];

/** Entries this person can use. */
export function whatsNewFor(role: AppRole, rank: (role: AppRole, min: AppRole) => boolean) {
  return WHATS_NEW.filter((e) => !e.minRole || rank(role, e.minRole));
}

/** Position of the last-seen entry (-1 if never seen / unknown). Lower = newer. */
export const seenIndex = (entries: WhatsNewEntry[], seen: string | null | undefined) => (seen ? entries.findIndex((e) => e.id === seen) : -1);

/** True if there's an entry newer than the one last seen. */
export function hasUnseen(entries: WhatsNewEntry[], seen: string | null | undefined) {
  return entries.length > 0 && seenIndex(entries, seen) !== 0;
}

/** Whether entry number `i` (0 = newest) is new for this person. */
export function isNewEntry(entries: WhatsNewEntry[], seen: string | null | undefined, i: number) {
  const s = seenIndex(entries, seen);
  return s === -1 || i < s;
}

/** The newer of two "last seen" markers. */
export function newerSeen(entries: WhatsNewEntry[], a: string | null, b: string | null) {
  const ia = seenIndex(entries, a);
  const ib = seenIndex(entries, b);
  if (ia === -1) return b;
  if (ib === -1) return a;
  return ia <= ib ? a : b;
}
