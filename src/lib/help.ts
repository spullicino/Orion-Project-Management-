import type { AppRole } from "@/types/database";

/**
 * In-app help: step-by-step guides for every part of the app.
 * Text in **double stars** is shown in bold (button and menu names).
 * `minRole` hides a guide from people who can't use that feature.
 */
export type HelpGuide = { title: string; steps: string[]; tip?: string; minRole?: AppRole };
export type HelpTopic = {
  id: string;
  title: string;
  icon: string; // lucide icon name, see help-view.tsx
  summary: string;
  where?: string; // where to find it
  minRole?: AppRole;
  guides: HelpGuide[];
};

/** The only guides a tender-only / external account sees. */
export const LIMITED_HELP_TOPICS = ["tender-account"];

export const HELP_TOPICS: HelpTopic[] = [
  {
    id: "tender-account",
    title: "Your tender account",
    icon: "ShieldCheck",
    summary: "For tender-only and external (JV) accounts: what you can open and how your access works.",
    where: "The menu: Tenders, Notifications, Profile, Help",
    guides: [
      {
        title: "What you can open",
        steps: [
          "Your account is for **tenders only**. You see **Tenders**, **Notifications**, your **Profile** and **Help** — nothing else of Orion (projects, chats, staff, clients).",
          "An Orion administrator gives you each tender you work on. If you need something else, ask the Orion person you work with.",
          "Your access always has an **end date**. You get a notification 7 days before it ends, and again when it ends.",
          "For your privacy and Orion's, tender pages are **never saved on your phone** for offline use — you need signal to open them.",
        ],
      },
      {
        title: "Working on a tender",
        steps: [
          "Open **Tenders** and tap the tender. You see its details and deadlines, the people on it, its tasks, contacts, files and messages.",
          "Tick **your tasks** when they're done, write in **Messages** (type @ to tag someone), attach files to your message, and press **Watch** to hear about any change or cancellation.",
          "If you're an **external / JV partner**, you see only what Orion **shared with partners**: shared messages, shared files and shared clarifications. Orion's internal messages, checklist, sign-off, submission and pricing stay with Orion. Everything you write is seen by Orion and the other partners on the tender.",
          "Download files if Orion gave you the Download right — every download is recorded. Pricing is only shown if Orion gave you a pricing right.",
          "You get a notification when you're added to a tender, when its deadlines are close, and the day before one of your tasks is due.",
        ],
      },
    ],
  },
  {
    id: "tenders",
    title: "Tender Inbox: accept, reject or watch tenders",
    icon: "FileText",
    summary: "Bring in the tenders Scott found on e-PPS, decide on them, and run the bid: tasks, messages, clarifications, the submission checklist, sign-off, receipt, outcome and exports — each seen only by the people allowed.",
    where: "Menu → CRM → Tenders (tender-only and external accounts: Tenders)",
    guides: [
      {
        title: "Bring tenders in",
        steps: [
          "Scott watches **Malta e-PPS** himself. Orion never reads e-PPS, registers, bids or contacts anyone for you.",
          "Press **Import list**, paste the rows from a spreadsheet (with its header row) or JSON, or choose a .csv / .json file, then press **Check**. Nothing is saved yet: each row says **New**, **Updated** (and what changed), **No change**, **Cancelled** or what's wrong.",
          "Press **Import**. The same source and reference is never added twice: a known tender is updated, and an empty cell never wipes what's there. If the authority cancelled it (status \"Cancelled\" or a \"Cancelled\" column saying yes), it's marked cancelled.",
          "Dates are Malta time (10/03/2027 12:00 or 2027-03-10 12:00; a date alone counts as 09:00). The **published estimate** is the public figure from the notice, euro excluding VAT — never Orion's price.",
          "One tender by hand: **Add tender**.",
        ],
        tip: "An administrator can make a write-only **feed token** on the Import page, for a script or sheet that sends the list automatically. It can only add and update tenders, and can be revoked any time.",
      },
      {
        title: "Who gets it",
        steps: [
          "A tender in a **work category** goes to that category's owner, backup, approver and team (set by an administrator in CRM → Categories). They're told — but only if their **access rights** cover it (Admin → Access rights).",
          "Managers with the **Assign tenders** right can add people, but only people whose own access already covers the tender. Nobody's access is widened by being assigned.",
          "Tender-only and external people see **only** the tenders they're on: no other Orion work, clients or contacts. Tender pages are never saved on phones for offline use.",
        ],
      },
      {
        title: "Decide: Accept, Reject or Watch",
        steps: [
          "**Accept** (needs the Accept / reject right and CRM) first shows what it will make: exactly **one** opportunity in the Pipeline (its owner comes from the work category's routing), the submission checklist and six tasks — download documents, clarifications, site visit, pricing, internal approval and submission — with their dates worked back from the deadlines. Press **Accept and create** to go ahead. Pressing it twice never makes two.",
          "**Reject** asks why (not our work, too small, no capacity…) — you must pick a reason — and an optional note. **Back to New** undoes it.",
          "**Watch…** (on a New tender) asks when to look at it again: it becomes **Watching** and you get a task for that day. **Follow updates** just tells you when an import changes it or the authority cancels it.",
          "In the list, tenders waiting for your decision have **Accept… / Reject… / Watch…** on the card, with the owner, team, fit and clarification deadline.",
          "After Accept: tick the **submission checklist**, the approver **signs off**, then **Record the submission** with its e-PPS receipt — and finally **Won**, **Lost** or **No bid** with the reason. Its opportunity follows.",
        ],
      },
      {
        title: "Deadlines and reminders",
        steps: [
          "The people on a tender are told when clarifications close within 2 days, the submission is within 3 days, or a decision is still needed a week before the deadline — once a day — and the day before a task is due.",
          "**Today** shows your tender tasks due today and tenders you own that close today; **My Work** your open tender tasks; **Inbox** tenders waiting for your decision; **Needs attention** tenders due soon with tasks open, and cancelled ones.",
        ],
      },
      {
        title: "Files, contacts, notes and pricing",
        steps: [
          "**Files** are private to the tender. Downloading needs the Download right, and every download is in the audit log.",
          "**Tender contacts** and **notes** are only for the people on the tender.",
          "**Our bid** (bid price, cost and margin, euro excluding VAT) is only shown to people with a pricing grant for that tender. Search, notifications and lists never show it.",
          "The internal approval task can only be ticked by someone with the Approve right; the submission task by someone with the Submit right.",
        ],
      },
      {
        title: "Messages: internal or shared with partners",
        steps: [
          "**Messages** is the tender's thread. Choose **Internal — Orion only** (the default) or **Shared with partners** — shared ones are also seen by the JV / external people on the tender.",
          "Type **@** and pick a name to tag someone: they're told. You can only tag people who can read that message.",
          "**Attach** files to a message: they get the message's visibility and, like every tender file, each download is recorded.",
          "In **Files**, the globe button shares a file with partners (the lock makes it internal again). New files are internal.",
        ],
      },
      {
        title: "Clarifications",
        steps: [
          "Press **Question** to log a clarification: the question, who owns it, and the date to ask by (it starts at the tender's clarification deadline).",
          "Move it from **To ask** to **Asked** when it's sent on e-PPS, then add the **answer** — the dates are kept. The owner can add the answer too.",
          "Questions still **to ask** within two days of their date show in **Needs attention**, and the owner and the tender's people are told once. Your open questions are in **My Work**.",
        ],
      },
      {
        title: "Submission checklist, sign-off and receipt",
        steps: [
          "Accepting a tender adds the **checklist** for its category (or the general one): ESPD, tender form, bill of quantities, technical offer, compliance, bid bond, JV declarations and a final review. Editors can add or remove items; a document can be ticked with the file it's in.",
          "When every **required** item is ticked, the tender's **approver** (or an administrator) presses **Sign off the bid** — it shows in their Inbox.",
          "After submitting on e-PPS, press **Record the submission** and type the **receipt reference** and the date and time. A late submission is flagged. This closes the checklist and marks the tender Submitted.",
          "Administrators change the checklists in **Tenders → Checklists**. Changes apply to tenders accepted from then on.",
        ],
      },
      {
        title: "Outcome: Won, Lost or No bid",
        steps: [
          "**No bid** (after Accept, before submitting) or **Won** / **Lost** (after) asks why, and — if known — the competitor and the winning price, plus **lessons learned**. Partners never see it.",
          "A **won** tender can make its **client**, **site**, **project**, **aftersales ticket** and **maintenance plan** in one go, from its opportunity — all linked back to the tender. It never makes a second project or plan.",
        ],
      },
      {
        title: "Exports",
        steps: [
          "With the **Export** right, the Inbox has **CSV** and **PDF** buttons (they export the tenders as filtered) and each tender a **PDF** button.",
          "An export only has what you may see: pricing columns only with a pricing grant, and never Orion's internal work for partners. Every export is in the audit log.",
        ],
      },
    ],
  },
  {
    id: "pipeline",
    title: "Pipeline: opportunities from lead to won",
    icon: "ChartNoAxesColumn",
    summary: "Add an opportunity, move it through the stages, price it, mark it won or lost, and turn a won one into a client, site, project and ticket.",
    where: "Menu → CRM → Pipeline",
    minRole: "manager",
    guides: [
      {
        title: "Add an opportunity",
        steps: [
          "Press **New opportunity** on the Pipeline (or **+ Create → Opportunity**, or **Opportunity** on a client's page). Write what the work is, then choose **A client** — or **New prospect** and type the company, contact, phone and email. Site and contact are optional at the start.",
          "Choose the **category**, where it **came from**, the **owner** (you, unless you choose someone else — they're told) and, if you like, a **team**: the team's members see and work on it.",
          "**Published estimate** is the public figure in a tender notice. It is not Orion's price — that goes in Pricing.",
        ],
      },
      {
        title: "Move it through the stages",
        steps: [
          "The stages are **Lead → Enquiry → Survey → Quote → Negotiation**, then **Won** or **Lost**. On a card, press the next stage's button; on its page, tap any stage.",
          "The probability follows the stage (10% for a Lead … 80% in Negotiation) unless you change it.",
          "**Won** and **Lost** ask **why** (price, lost to a competitor, no decision…) and an optional note. Changed your mind? **Reopen** it at any stage — unless it has been converted.",
          "Every change is in the opportunity's **History** and the audit log.",
        ],
      },
      {
        title: "Next action",
        steps: [
          "Set the **next action** and when (Malta time). It shows on **Today** when due, in **My Work**, and in **Needs attention** when late — or when the expected close date has passed.",
          "Press **Done** when it's done, then set the next one.",
        ],
      },
      {
        title: "Pricing and the forecast",
        steps: [
          "Value (euro, **excluding VAT**), cost, margin and discount are only shown to people with a **pricing grant** (Admin → Access rights: See pricing / Change pricing, for all opportunities, a category or a client — optionally up to a value). Without one you see **Value hidden**.",
          "A discount can be sent for approval: the category's approver is told, and someone with **Approve discounts** approves or rejects it. It shows in their **Inbox** and **My Work**. Changing the discount asks again.",
          "The forecast at the top adds up **only the values you may see**: Open pipeline, Weighted (value × probability) and Won. It says how many have no value you can see.",
        ],
      },
      {
        title: "Who sees an opportunity",
        steps: [
          "Administrators see all. Otherwise you see the ones you own or added, your team's, your categories' (owner, backup, approver or the category's team), and any an administrator gave you in Access rights (**See opportunities** for all, a category, a client or a team).",
          "Tender-only and external accounts never see opportunities.",
          "**Export** (CSV) needs an **Export opportunities** grant; it only has what you may see, and every download is in the audit log.",
        ],
      },
      {
        title: "Won: make the client, site, project and ticket",
        steps: [
          "On a won opportunity, **Won — make the work** fills everything in from it: a prospect becomes a client (with its contact), and you can tick **A site**, **A project** (managers) and **A ticket** (Aftersales).",
          "Each is made **once** and linked on the opportunity. Pressing Convert again only makes what's still missing; a second project or ticket is refused.",
        ],
      },
      {
        title: "Filters and the list",
        steps: [
          "Filter by owner (**Mine**), team, category, stage (or **Open** / **Won or lost**), expected close date, or search the title, client or **OPP-12**. The filters stay in the address, so you can bookmark or share a view.",
          "On a phone the board shows one stage at a time — tap a stage chip. **List** shows everything in rows.",
        ],
      },
    ],
  },
  {
    id: "quotes",
    title: "Quotes: build, approve, send and get an answer",
    icon: "FileText",
    summary: "Start a quote for an opportunity, build its sections and lines, add options, VAT and payment milestones, get approval where needed, send the client a PDF and a secure link, and see when they accept, decline or ask for changes.",
    where: "Menu → CRM → Quotes (CRM setup: Quote terms; Admin → Company & PDF)",
    minRole: "manager",
    guides: [
      {
        title: "Start a quote",
        steps: [
          "Press **New quote** on Quotes (or **+ Create → Quote**, **New quote** on an opportunity or a client, or **Price as a quote** on an accepted tender).",
          "Choose **An opportunity** already in the Pipeline — or **A client**: then the opportunity is made for you at stage **Quoted**, so the pipeline stays complete.",
          "The quote starts as **QUO-1001 rev A**, with a **Base** option and one section, **Works**. It is valid for 30 days unless you change the date.",
        ],
      },
      {
        title: "Add lines (computer)",
        steps: [
          "Each section is a grid: **Type**, **Description**, **Qty**, **Unit**, **Unit price** (excl. VAT), **Disc %**, **VAT**, the line **Total** and, if you may see costs, **Unit cost**.",
          "**Enter** moves to the same column on the next line (a new line after the last); **Shift+Enter** moves up. **Alt+↑ / Alt+↓** moves the line you are on (or **⋯ → Move up / down**); the arrows by a section's title move the section.",
          "**Paste from Excel**: copy rows with the columns Description, Qty, Unit, Price, Cost and paste them into a description cell — one line per row.",
          "**⋯** opens the line's details: supplier, duplicate, and **Show this line on the customer's quote** (off: counted in the total but not listed).",
        ],
      },
      {
        title: "Add lines (phone)",
        steps: [
          "Each line is a card — tap it to edit everything. **+ Line** adds one and opens it; **Note** adds a line of text without a price.",
          "The option's total including VAT stays at the bottom of the screen.",
        ],
      },
      {
        title: "Options, VAT and totals",
        steps: [
          "The tabs above the sections are the **options**: the **Base**, **alternatives** (instead of the Base) and **optional add-ons** (on top of it). **+ Option** adds one; change its name and kind above its sections.",
          "VAT is **18% by default**. Change the quote's default under **Details & terms**, or a line's VAT in its VAT column: 7%, 5%, 0%, exempt or reverse charge. VAT is worked out per rate on the total at that rate, to the cent. The rates and rounding are provisional until the accountant signs them off.",
          "The totals panel shows excl. VAT, VAT by rate and incl. VAT, and — with cost access — cost and margin. It warns about a discount over 10%, a margin under 20% and a value over €50,000 excl. VAT (provisional limits) — those need approval before sending.",
        ],
      },
      {
        title: "Details, terms and payment",
        steps: [
          "**Details & terms** holds the title, owner, site, contact, valid-until date, how prices appear on the quote, the introduction, scope, exclusions, assumptions and terms.",
          "Add **payment milestones** as percentages (deposit, on delivery, on completion…); it shows when they add up to 100%.",
          "**Insert from library…** under a text box adds standard wording from **CRM → Quote terms** on a new paragraph — it never replaces what you wrote. CRM managers and administrators keep the library.",
        ],
      },
      {
        title: "Approval",
        steps: [
          "The panel above the tabs says whether the revision needs approval: **a discount over the limit**, **a margin under it** (or lines without a cost, so it can't be checked) or **a value over the limit**. The limits are provisional.",
          "Press **Ask for approval** (with a note if you like). The revision is locked while it waits. People with **Approve quotes** and **See pricing** are told in their notifications, **Inbox** and **My Work** — never with amounts.",
          "The approver checks the lines and **Preview PDF**, then **Approve**, **Ask for changes** or **Reject** — the last two need a reason, which the person who asked sees. Nobody can approve a quote they asked for or edited.",
          "**Take back** / **Back to draft** unlocks it again; an approval then has to be asked for again.",
        ],
      },
      {
        title: "The PDF",
        steps: [
          "**Preview PDF** makes the customer's version now, marked **DRAFT — NOT SENT**: your company details and logo, QUO-n rev, client and site, the options with their sections and lines (as set under *How prices appear*), totals excl. VAT, VAT by rate and incl. VAT, payment milestones, exclusions and terms, the documents the client can see and the bank details.",
          "It never holds a cost, margin or supplier. Lines switched off with *Show this line on the customer's quote* aren't listed.",
          "Company or bank details not entered yet print as a red **[… — to be supplied]** — nothing is made up.",
          "Once sent, **PDF as sent** gives exactly the stored file (its SHA-256 is kept with it).",
        ],
      },
      {
        title: "Send it to the client",
        steps: [
          "**Send to client** (with the **Send quotes** right and See pricing, when no approval is needed or it is approved): choose **Email** (the PDF attached with the link), **WhatsApp** (opens WhatsApp with the message and link), **Copy link** or **Download PDF**; pick the contact, edit the message (**{link}** is replaced by the link) and the **follow-up date** (3 working days by default).",
          "Sending stores the PDF and locks the revision for good; the opportunity moves to **Quoted** with its value from the Base option (if you may change pricing) and a next action to chase the client.",
          "**Share again**, **Copy link** and **Turn off link** are on the panel afterwards; **Sent and shared** lists every time. To change a sent quote, make a **New revision** and send that — once it is sent, the client's old link says a newer version exists.",
          "The client's link needs no sign-in, isn't indexed, and shows only the sent version with its PDF and the files marked *Customer can see*. You see when they first open it (and the owner is told).",
          "Sending stays **off** until an administrator enters the real company details in **Admin → Company & PDF**, confirms them, and records the accountant's sign-off of the VAT rates. The app does not check VAT law.",
        ],
      },
      {
        title: "Reminders, expiry and withdrawing",
        steps: [
          "A sent quote that expires within 7 days, or has expired, shows in **Today** and **My Work**. Remind the client yourself, then press **I reminded the client** (phone, email, WhatsApp…) — it goes quiet for 3 days.",
          "The Quotes list has **Open**, **Waiting for approval**, **Sent**, **Client answered**, **Expired** and **Withdrawn**.",
          "**Withdraw** cancels any approval, tells the client on their link that the quotation was withdrawn (without prices) and sets the opportunity's next action to decide the next step.",
        ],
      },
      {
        title: "When the client answers",
        steps: [
          "On their link the client picks the options they want — the base price or an alternative, and any add-ons — and sees the total change as they go. Then they press **Accept**, **Ask for changes** or **Decline**.",
          "To make sure it's them, they type their name and we email a **6-digit code** to an address the quote was emailed to (or the quote's contact). The code works for 15 minutes, with 5 tries; a link can ask for 5 codes an hour. If the quote was only shared by WhatsApp or a copied link, with no contact email, the client is asked to reply instead.",
          "What they answered is kept for good and can't be changed or deleted: the options and totals as sent (matching the PDF), the PDF's fingerprint (SHA-256), the time, and the IP address and browser. People who may change the quote see **How it was confirmed**; amounts show only for people who may see prices.",
          "You're told (owner, sender and the opportunity's owner) without amounts, and it shows in **Inbox**, **My Work** and **Today**. The quote shows **Accepted**, **Declined** or **Changes requested**, and the opportunity gets a next action due now.",
          "**Accepted**: the opportunity moves to Negotiation and its value becomes the accepted total (excl. VAT). Confirm with the client, then press **Confirm win & convert** on the quote — a person decides, not the link. An accepted quote can't get a new revision: extra work goes in a **variation**.",
          "**Asked for changes**: make a **New revision** and send it. Until then the client can still accept or decline the one they have. **Declined**: ask why, revise it, or **mark the opportunity lost** (the link on the answer opens it) — a lost opportunity's quote links say the quotation is no longer open, and waiting approvals are cancelled.",
          "Accepted and Declined are final for that revision. A link for an older revision, an expired one or a withdrawn quote can't be answered.",
          "This records the client's agreement with their name and a code to their email; it is not a qualified electronic signature. Check with Shawn whether a signed order or deposit is also needed before work starts.",
        ],
      },
      {
        title: "Win, convert, milestones and variations",
        steps: [
          "On a quote the client accepted, **Confirm win & convert** (if you may change the quote and its opportunity). Choose **why we won** and, in the same step, make or link what the work needs: the client (made from the prospect if there isn't one), a **site**, a **new project** (managers) or **link an existing project**, an **Aftersales ticket** and a **maintenance plan**. Things already linked to the opportunity are kept — nothing is made twice.",
          "The opportunity becomes **Won** and its value is the accepted options' total (excl. VAT). The **contract** keeps what the client agreed — the revision, options and totals as accepted — and can't be changed or deleted.",
          "Tick the **material and equipment lines** to put in a **draft material request** on the project: names, quantities and units only, no prices. Someone on the project opens **Materials → Review and request**, changes what's needed and sends it — or discards the draft.",
          "**Payment milestones** come from the quote's milestones (a 100% **Full amount** if it had none; the last one takes the rounding). **Due** shows when its trigger is reached (on acceptance, a date, the project starting or being completed). Mark one **Ready to invoice**, then **Invoiced** with the invoice number from the accounts system — the app never makes invoices or posts to the accounts.",
          "**Milestones CSV** downloads the contract's milestones with amounts for the accounts team (with See pricing, and the right to change or export the quote). Every download is in the History and the audit log.",
          "**New variation** (after the win) starts quote **VO-1, VO-2 …** linked to the original and the project. Build, approve and send it like any quote; when the client accepts it online it's added to the contract — its milestones are added and the opportunity's value becomes the new contract value. Declined or changes requested sets the opportunity's next action.",
          "Only an answer the client gave online converts a quote. A quote accepted by phone or on paper: ask the client to accept the link, or close the opportunity as won yourself.",
        ],
      },
      {
        title: "Files",
        steps: [
          "The **Files** tab holds drawings, specifications and datasheets for a draft revision (up to 25 MB each). **Customer can see** lists the file on the PDF and lets the client download it from their link; switch it off for internal files.",
          "Every download — yours or the client's — is recorded in the quote's History.",
        ],
      },
      {
        title: "Saving, revisions and withdrawing",
        steps: [
          "The quote **saves by itself** a moment after each change (**Saved** at the top). If someone else saved it first, it stops and asks you to **Reload** — nothing is overwritten.",
          "**New revision** locks the current revision for good (rev A → rev B) and copies everything into the new one, which you then edit. Locked revisions are under **History → Revisions** and can be opened but never changed.",
          "**Withdraw** moves a quote to the Withdrawn list; **Reopen** brings it back.",
        ],
      },
      {
        title: "Who sees what",
        steps: [
          "You see a quote if you see its opportunity. Tender-only and external accounts never see quotes.",
          "Customer prices and totals need **See pricing** (and **Change pricing** to change them); **cost, margin and supplier** need **See costs & margin** — Admin → Access rights, for all quotes, all opportunities, a category, a client or a team. Without them the columns aren't there at all.",
          "Changing a quote is for CRM agents and managers who may change its opportunity, the quote's owner, or people with **Change quotes**. History and the audit log never hold amounts.",
          "Approving needs **Approve quotes** and **See pricing**; sending, sharing and the link need **Send quotes** and See pricing; the PDF needs See pricing and the right to change, export or send the quote.",
          "The contract's amounts, milestone amounts and the CSV need **See pricing**; without it you see the contract, options and milestone names and percentages only. Material drafts never carry prices or suppliers.",
        ],
      },
    ],
  },
  {
    id: "crm",
    title: "CRM: clients, notes and follow-ups",
    icon: "Handshake",
    summary: "Account details, the client timeline, follow-ups, contact roles and consent, data quality and merging duplicates.",
    where: "Menu → CRM (Clients & sites, Pipeline, Tenders, Follow-ups; CRM setup: Data quality, Work categories)",
    minRole: "manager",
    guides: [
      {
        title: "Who has CRM",
        steps: [
          "**Administrators** are CRM managers and **managers** are CRM agents automatically. Anyone else only if an administrator gives it in **Admin → Modules → CRM** (View only, Agent or Manager).",
          "CRM is separate from Aftersales: with CRM you see and keep Clients & sites (accounts, contacts, sites, notes) without seeing tickets. With both you see everything on one page.",
          "Tender-only and external accounts never have CRM, and can't be made owners or given follow-ups.",
        ],
      },
      {
        title: "A client's page (Client 360)",
        steps: [
          "Open **CRM → Clients & sites** and tap a client. **Account** shows its type (client, prospect, public authority, developer…), status, **owner**, where it came from, tags, VAT number and parent company — tap **Edit** to change them.",
          "**Next action** is the earliest open follow-up. Tap **Done** when it's done.",
          "The **Timeline** has everything in one list, newest first: notes, calls, emails, meetings and site visits you log, follow-ups, tickets, customer emails and portal messages, visits, bookings, maintenance, projects and documents. Use the chips to show only one kind. You only see what you could open anyway — without Aftersales, no tickets.",
          "Press **Note**, **Call**, **Email**, **Meeting** or **Site visit** to log one (with the contact and site if you like). Only the author or a CRM manager can delete an entry, and it stays in the audit log.",
        ],
      },
      {
        title: "Follow-ups",
        steps: [
          "On a client's page press **Follow-up** (or **+ Create → Follow-up**, or **CRM → Follow-ups → New follow-up**): what to do, when (Malta time) and who it's for. Giving it to someone else sends them a notification.",
          "Follow-ups due today are on **Today**; all of them are in **My Work**; overdue ones are in **Needs attention** (High after 3 days).",
          "**CRM → Follow-ups** groups them Overdue · Today · This week · Later. **Mine**, **Assigned by me** or **Everyone's** (CRM managers open on Everyone's; the app remembers your last choice). Tap **Overdue**, **Today** or **This week** to see just those, and search by client or subject.",
        ],
      },
      {
        title: "Contacts and site contacts",
        steps: [
          "Each contact has **Role & consent**: job title, their role for Orion (decision maker, technical, finance…), mobile, **primary** (one per client) and **billing** contact, how they prefer to be reached, and whether they **agreed to marketing** — with how and when. Service messages about their work are always allowed.",
          "A contact's email is still unique across Orion (it's how they sign in to the portal): someone who works for two companies needs a different email for the second, or none.",
          "Under each site, **Site contact** links one of the client's contacts to it as caretaker, facility manager, tenant… If the site is sold to another client, its site contacts are taken off.",
        ],
      },
      {
        title: "Data quality and merging duplicates (CRM managers)",
        steps: [
          "**CRM setup → Data quality** lists each client that needs fixing once, with what's wrong — possible duplicates first, then no contact, no owner, no type — and the evidence (which name, phone, VAT number or email domain matched). A client that looks like another client's **site** (same name or address) is flagged too. Tickets and projects with no client are listed below.",
          "Tick clients and use **Set owner** or **Set type** to fix many at once. **Hide** puts a client aside on this device (the count says how many are hidden, and **show** brings them back).",
          "Tap a duplicate to compare them side by side. Choose the one to keep and press **Merge** with a reason: contacts, sites, tickets, maintenance, notes and projects move to it, and its empty details are filled in from the other. Nothing is deleted — the merged client is kept, hidden, and its old links open the kept one.",
          "Not the same? Press **Not the same** and they won't be suggested again.",
          "**Merges** lists every merge with **Undo**: the merged client comes back with what it had (anything added to the kept one since stays there). Every merge and undo is in the audit log.",
        ],
        minRole: "manager",
      },
      {
        title: "Work categories",
        steps: [
          "**CRM → Pipeline → Work categories**: ELV / security, CCTV, intruder alarm, fire alarm, fire suppression, access control / intercom, data networks, electrical, mechanical / HVAC, plumbing, packaged MEP, maintenance / renewals.",
          "Administrators set each one's **owner**, **backup**, **approver** and **team** — tenders and opportunities will be routed by them. Access rights can be given for one category.",
        ],
      },
    ],
  },
  {
    id: "access-rights",
    title: "Access rights",
    icon: "ShieldCheck",
    summary: "Who can see which tenders and pricing: teams, grants with an end date, requests, and the audit log.",
    where: "Admin → Access rights (administrators) · Profile menu → Access requests (managers)",
    minRole: "manager",
    guides: [
      {
        title: "Ask for access (managers)",
        steps: [
          "Open **Access requests** (in the menu, or Ctrl K), tap **Ask for access**.",
          "Choose **who** it's for (a person or a team), **what** (for example *See tenders*, *See pricing*), **where** (all tenders, one client, one project, one team or one tender), an optional **value limit** (in euro, excluding VAT) and an **end date**, and write **why**.",
          "An administrator approves or rejects it — you get a notification either way. You can **withdraw** it while it's waiting.",
          "Managers can't give access themselves, and can't put tender-only or external people on projects, tasks, visits or chats.",
        ],
      },
      {
        title: "Give, change or take away access (administrators)",
        steps: [
          "**Admin → Access rights → People**: everyone with their account type (**Staff**, **Tender-only**, **External / JV**), level, teams and the next end date. Tap a person to open their **permission grid**.",
          "**Give access**: tick the permissions, choose the scope (all tenders, a client, project, team or one tender), an optional value limit (€ excl. VAT) and an end date, and write why. Tender-only and external access always ends — **90 days** unless you choose.",
          "**Revoke** asks why and takes effect immediately. Nothing is ever deleted: the grid and the **Audit log** keep the history.",
          "**Teams**: put people in a team and give the team access once. **Requests**: approve (the access is made) or reject, with a note.",
          "**Ending soon** lists access ending in the next 14 days; the people and administrators are told 7 days before and on the day.",
          "Changing someone's **account type** is also in the person page. A tender-only or external person is always **Basic**, and is taken off everything else in Orion by the database, not just the screens.",
        ],
        minRole: "admin",
      },
    ],
  },
  {
    id: "getting-started",
    title: "Getting started",
    icon: "Rocket",
    summary: "Signing in, installing the app on your phone and finding your way around.",
    guides: [
      {
        title: "Search everything",
        steps: [
          "Tap **🔍** in the top bar (on a computer: **Search** at the top of the menu, or press **Ctrl K** or **/**).",
          "Type a ticket number (**1010** or **OGT-1010**) to jump straight to it, or part of a name: a customer, site, contact, phone number, project or project code, task, or a material request (**#12**, supplier or PO number).",
          "Results come in groups — **Tickets** and **Clients & sites** first, unless another group has a much closer match (*vallet* puts the Valletta project above a site that only has Valletta in its address) — and Help guides too. Capitals and accents don't matter (zammit finds Żammit), and small typos are fine.",
          "You only find what you can already open: projects you're on, and tickets and customers if you use Aftersales.",
          "Tap the box with nothing typed to see **Create** shortcuts, what's **assigned to you**, your **recent** results and every page (**Go to**).",
          "Type a command too — **ticket**, **daily update**, **schedule** — and press **Enter**. On a computer: **↑ ↓** to move, **Enter** to open, **Esc** to close.",
          "On a computer, red counts in the menu show unread **Notifications** and **Chats**, **Aftersales** tickets for you and new material requests (**Material requests**); a green dot on **Time & Attendance** means you're punched in. They update as you move between pages; the Notifications count is the number of unread (bold) items on the Notifications page.",
        ],
      },
      {
        title: "Sign in",
        steps: [
          "Open the app address in your browser. The front page shows what Orion Projects does, with the sign-in box on the right (on a phone, just under the headline — or tap **Sign in** at the top).",
          "Type your email and password and tap **Sign in** — or tap **Continue with Google**. Already signed in? You go straight to **Today**.",
          "Leave **Keep me signed in on this device** ticked on your own phone. Untick it on a shared computer.",
        ],
        tip: "Forgot your password? Tap **Forgot password?** on the sign-in page and we'll email you a link.",
      },
      {
        title: "Create an account",
        steps: [
          "On the front page (or the sign-in page) tap **Create an account** under the sign-in box.",
          "Fill in your name, email and a password, then tap **Create account**.",
          "Open the email we send you and tap the confirmation link.",
          "Wait for an administrator to approve you — you'll see an “Almost there!” page until then.",
        ],
        tip: "No email after a few minutes? Check your spam folder, then tap **Send the confirmation email again** (once a minute). Told there's already an account for your email? Tap **Sign in**, or **Reset password** if you've forgotten it. If something goes wrong, what you typed stays in the form.",
      },
      {
        title: "Install the app on your phone",
        steps: [
          "**iPhone:** open the app in Safari → tap **Share** (square with an arrow) → **Add to Home Screen** → **Add**.",
          "**Android:** open the app in Chrome → tap **Install** when asked, or **⋮ → Install app**.",
          "From now on, open Orion Projects from the new icon on your home screen.",
        ],
        tip: "You can always find these steps again in **Profile → Install the app**.",
      },
      {
        title: "Find your way around",
        steps: [
          "**On a phone:** use the bar at the bottom — **Today**, **Projects**, **+ Create**, **Aftersales** (or **Schedule** if you don't use Aftersales) and **More**.",
          "**+ Create** starts a task, ticket, daily update, material request or visit — only the ones you can do are listed. On a computer it's the blue **+ Create** at the top of the menu (with **Project** and **Customer** too). Inside a project, the task, daily update and material request are for that project.",
          "**More** has everything else: My Tasks, Schedule, Material requests, Daily Update, Chats, Personal, Help and Profile (and Time & Attendance, Products, Customers and Admin if you have them).",
          "**Profile** (your account, notifications, appearance and sign out) is in **More**, or tap your **picture at the top right**. On a computer: your **name at the bottom of the menu**.",
          "**On a computer:** use the menu on the left. It's in groups — **Today** (Home, Notifications, My Tasks, Daily Update), **Work**, **Operations**, **CRM** (with the CRM module), **People & clients**, **Review** and **Admin** — and you only see what you can open. Red numbers show what's waiting; a green dot on Time & Attendance means you're punched in.",
          "**Too wide?** Click **⇤** next to the logo to shrink the menu to icons (hover an icon to see its name). This computer remembers your choice.",
          "The 🔔 bell at the top shows your notifications (on a computer, **Notifications** in the menu).",
          "**Colours mean the same everywhere:** grey = new or not started, blue = under way, amber = waiting or needs attention, green = done. **Red is kept for what's late** — overdue, a missed reply time — so it stands out. The word is always shown too.",
          "The **📅** at the top (next to the bell) opens the **Schedule**: who is off on which day — and, if you use Aftersales, the booked visits and maintenance due.",
          "To see the latest, tap **⟳** at the top (on a computer, next to **Search**), or **pull the page down** from the top on a phone.",
          "When a new version of the app is out, a bar says **A new version of the app is ready** — tap **Update**.",
        ],
      },
    ],
  },
  {
    id: "schedule",
    title: "Schedule (the board: visits, tasks, who is off)",
    icon: "CalendarDays",
    summary: "See who is off on which day, and — with Aftersales — the booked visits and maintenance due.",
    guides: [
      {
        title: "See who is off, and who is where",
        steps: [
          "Tap **📅** at the top of the screen (on a computer, **Schedule** in the left menu; on a phone it's also in the bottom bar or under **More**).",
          "Everyone sees **who is off** (🌴): the whole day, the morning, the afternoon or some hours. Only approved leave shows — never the type of leave or the note.",
          "If you use **Aftersales**, the **booked visits** and **maintenance due** (🔧) show too. See **Schedule: book visits** in Help to book one.",
          "Your **tasks with a date** (✓) show on their day too, so the Schedule is one list of what's on — in time order: who is off, then what's due that day, then visits by time.",
          "Views: **Today & tomorrow** (where phones open), **Day**, **Week** (where computers open — seven columns, Monday to Sunday) and **Month**. Use ‹ **Today** › to move. On a phone, days with nothing on fold into one line.",
          "**Day**, for everyone, on a computer: a column per technician, busiest first, with **Not given to anyone** first. Tap a day's name in the Week to open it.",
          "Choose whose schedule to see: **My schedule**, **Everyone**, or one person. Narrow it by **Type** (visits, maintenance due, tasks, leave) and, if you have tasks in projects, by **Project**. Your choice is kept as you switch views and remembered next time.",
          "**Clashes** (someone booked twice at once, or booked while off) show in red at the top and on the visit.",
          "**Needs a slot** (beside the board on a computer, below it on a phone) has two parts. **On the board** counts, for the period you're looking at, the visits nobody is on, maintenance due with no visit and tasks nobody has — tap one to pick them out on the board (tap again to stop). **Not on the board** lists open tickets with no visit at all, with **Book**.",
          "Tap anything to see it over the board — a visit's **Change / move** moves it (with a warning if it clashes); a task or maintenance opens in a side panel with **Open task** or **Book visit**. No travel time is added: visits show the times they were booked for.",
        ],
        tip: "Leave is asked for and approved in **Time & Attendance** → **Leave**; it shows on the Schedule once it's approved.",
      },
      {
        title: "Drag to move, Move / Assign and Undo",
        steps: [
          "**Drag to move** (on a computer, with a mouse): in **Day** (a column per technician) drag a booked visit to another person or time; in **Week** drag it to another day or time. Times snap to 15 minutes and the visit keeps its length — change the length in **Change / move**.",
          "Cards you can drag have a small **grip** (⋮⋮); point at one (or tab to it) to see **Drag to move · M for Move / Assign**. A card you can't move says why instead.",
          "While you drag, a box shows exactly where it will go and a note shows **who, the date, start–end and how long**, with any warning. Press **Esc** to put it back.",
          "**Needs a slot**: drag an open ticket from the list, or maintenance due, onto a person, day or time — **Book a visit** opens with that filled in for you to check; nothing is booked until you press **Book visit**. Managers can also drag a task nobody has onto a person (to give it to them) or another day.",
          "**Clashes**: if the person is already booked then, or off, it says so before you drop, and asks **Move anyway?** after — nothing is saved until you confirm. A visit that's been done or cancelled, leave, and anything you can't change can't be picked up (it says why when you point at it).",
          "**Undo**: after a move, **Undo** shows for 10 seconds and puts the person, date and time back. If someone changed the visit in the meantime it says so instead of undoing.",
          "**Move / Assign** (phones, tablets and keyboards): open the visit or task and tap **Move / Assign** — choose who, the date and the start time, see the same warnings, then **Move** (it stays greyed out, with “Nothing changed yet.”, until you change something).",
          "**Keyboard**: tab to a card, press **Space** to pick it up, the **arrow keys** to choose the person or day (← →) and time (↑ ↓), **Enter** to drop or **Esc** to cancel. **M** opens **Move / Assign**.",
          "Moving works the same as the forms: the same people can do it (technicians, managers and administrators with Aftersales for visits; managers for tasks), the technicians are told, links to the ticket or plan are kept, and a failed move goes back where it was and says why. The customer isn't emailed about a drag — use **Change / move** to email them the new time.",
        ],
      },
    ],
  },
  {
    id: "forms",
    title: "Creating things: forms and pickers",
    icon: "SquarePen",
    summary: "New project, task, ticket and material request all work the same way — the essentials first, the button always on screen.",
    where: "+ Create, New project, New task, New ticket, Request materials, Book a visit, New maintenance plan, Daily Update",
    guides: [
      {
        title: "Fill in a form",
        steps: [
          "Fields marked with a red * are needed; everything else can wait. Extras (template, code, priority, category…) are under **More options**.",
          "The **Create** button (or Send / Open ticket) stays at the bottom of the form — no scrolling to find it. **Cancel** is beside it.",
          "If something's missing, the field turns red and says what to fix right beside it — when you tap Create, or as soon as you leave a box you typed in. Nothing you typed is lost.",
          "Tapping outside the form, or closing it (✕, Cancel or Esc), after typing something asks **Discard what you've entered?** — tap **Keep editing** to go back. With nothing typed, a tap outside does nothing.",
          "Dates are one tap: **Today**, **Tomorrow** or **No date** — or pick another day. A new project starts today unless you change it.",
        ],
      },
      {
        title: "Pick a person, customer or project",
        steps: [
          "Tap the field and start typing a name — the list narrows as you type. Arrow keys and Enter work on a computer.",
          "Type any words, in any order — part of a word is enough: **twin cable** finds “Cable, Twin & Earth 2.5mm 100m roll” (commas and & don't matter).",
          "The ones you picked lately are listed first, under **Recent** (remembered on this device only). On a phone the search box is always at the top and the list stops above the keyboard.",
          "Esc or ✕ closes just the list — the form underneath stays as it was.",
          "For a project's team, tick everyone you need and tap **Done**; remove someone with the × on their name.",
          "Customer not there? Tap **New customer** at the bottom of the list.",
        ],
      },
      {
        title: "Material requests",
        steps: [
          "Search the product list (products you asked for lately come first), or type something that isn't in it.",
          "**Send & add another** sends this request and starts the next one for the same project, keeping Needed by and Deliver to.",
        ],
      },
      {
        title: "Drafts",
        steps: ["There's no Save draft. A material request or daily update made without signal waits on your phone and sends itself later; other forms need a connection to save."],
      },
    ],
  },
  {
    id: "details",
    title: "Ticket, task and project pages",
    icon: "PanelTop",
    summary: "Every ticket, task and project opens the same way: what it is and its status at the top, then where, who and when — and the next thing to do.",
    where: "A ticket, a project task, a general task, a project",
    guides: [
      {
        title: "Find the next action",
        steps: [
          "At the top: the reference (e.g. OGT-1042), the title and the status, then the customer / site and address, who it's assigned to (photo and name) and when it's due.",
          "On a phone, the next actions stay at the bottom of the screen: a ticket has **Reply**, **Status** and **Assign** (or **Take it**); a task has **Start** / **Done**, **Comment** and **Reassign**; a daily update has **Post update**. They step aside while you type.",
          "On a computer, the same actions stay at the top while you scroll, with **⋯ More** for the rest.",
          "Tap the small links under the header (Conversation, Visits, Files, Comments, History) to jump there.",
        ],
      },
      {
        title: "Deleting",
        steps: ["Delete is in **⋯ More**, at the bottom in red — never next to the everyday buttons — and it always asks first."],
      },
    ],
  },
  {
    id: "lists",
    title: "Saved views, sorting and changing many at once",
    icon: "Table2",
    summary: "Tabs for the usual lists, filters you can see and remove, sorting, and (on a computer) ticking tickets to change together.",
    where: "Tickets, My Tasks, Material requests, Projects, Maintenance, Clients & sites",
    guides: [
      {
        title: "Saved views and filters",
        steps: [
          "The tabs at the top are saved views — e.g. Tickets: **New, Unassigned, Today, Overdue, Waiting, Mine, All**. The number on a tab is the list it opens (with the filters you have on).",
          "Every filter that's on shows as a chip under the search, with how many rows there are. Tap **×** on a chip to remove it, or **Clear all**.",
          "On a phone, tap **Filters** for sort and filters (the number on it says how many are on). Swipe the tabs sideways for more — an arrow at the edge means there's more that way (tap it to scroll).",
          "The address keeps the view, filters and sort, so you can bookmark a list or send the link to a colleague. **Back** steps through the views and filters you chose.",
          "A sort other than the usual one shows as a chip too (e.g. “Sorted: Oldest first”) — the number on **Filters** is the number of chips.",
          "**Blocked** (My Tasks) = a project task set to “Stuck”, or a general task set to “Waiting”. **Today** (Tickets) = a visit booked today, or a response / fix due today (Malta time).",
        ],
      },
      {
        title: "Change several tickets at once (computer)",
        steps: [
          "Tick the tickets (or the box at the top for all of them). A bar appears at the bottom: **Assign to**, **Change status**, **Priority** or **Export**.",
          "Right after, tap **Undo** on the message to put them back. Changing 10 or more asks first.",
          "Each ticket keeps its history, and the person you assign gets the usual notification — the same as changing it on the ticket.",
          "Resolve and close are done on each ticket, because the customer is emailed. Resolved and closed tickets you tick are left as they are (the bar and the question say how many), and their rows can't be changed. Nothing can be deleted from the list.",
          "You can also change one ticket's status, priority or assignee right in its row.",
        ],
      },
      {
        title: "Loading, empty or a problem — how to tell",
        steps: [
          "**Loading:** grey shapes in the layout of the page, with a **Loading…** label at the top. Switching tabs or filters keeps the list you had (a little faded) until the new one is ready.",
          "**Empty:** a dashed box that says what's missing, why, and a button for the next step — e.g. **New ticket**, **Add visit**, **Request material** or **View assigned**.",
          "**Nothing matches your filters:** the box says so and has **Clear filters** — the records are still there.",
          "**Nothing matches your search:** the box repeats what you typed and says how many there are without it (e.g. “0 of 131 products”). Press **Clear search**, the **×** in the box, or the **×** on the chip.",
          "**Numbers on the tabs:** with a search or filter on, they count only what matches — a line under the tabs says so.",
          "**A problem:** a red-edged card, “Sorry, this page couldn't load”, with **Try again**. It never means there are no records.",
        ],
      },
      {
        title: "Easier to see and to hit",
        steps: [
          "Dates, addresses, owners and other small details are darker and at least 12px, so they read in bright sunlight.",
          "On phones, buttons, tabs, chips, tick boxes and switches are at least 44px — big enough for gloves.",
          "Using a keyboard? **Tab** moves between controls and the one you're on has a thick blue outline — different from the page you're on in the menu (tinted, with a bar).",
          "Status is never shown by colour alone: there's always a word or a symbol (e.g. ✓, 🔧, ⚠).",
        ],
      },
    ],
  },
  {
    id: "queues",
    title: "Inbox, My Work and Needs attention",
    icon: "Inbox",
    summary: "Three lists: what needs your decision, everything you own, and what is blocked.",
    where: "Menu → Inbox / My Work / Needs attention (phones: More)",
    guides: [
      {
        title: "Inbox — what needs your decision",
        steps: [
          "**Action required** lists the decisions waiting for you — leave and punch corrections to approve, new users, material requests to order, tickets assigned to you that you haven't started. Each opens the screen where you decide.",
          "These rows **clear when it's done** (approved, ordered, started) — reading them doesn't tick them off. The red number on Inbox counts them.",
          "**Mentions** and **Updates** are your notifications, newest day first (**Today**, **Yesterday**, …). Each row says what it is (Ticket, Task, Visit…), then the title, the project, the time and what tapping does (**Open ticket**). Open one or tap ✓ to mark it read.",
          "**Mark … as read** at the top marks the mentions and updates you're looking at — never Action required, which stays until it's done.",
          "Two rows of chips: **Show** (Everything, Action required, Mentions, Updates) and **Type** (Tickets & visits, Tasks, Materials, Punching & leave, Chats…). Use both together, e.g. Mentions in Chats. Each number is what tapping it shows, with the other row's choice applied; chips with nothing are hidden.",
          "The Inbox covers decisions still open, and mentions and updates from the **last 7 days** plus anything still unread. **Notifications** keeps everything for 90 days, one per event — so it has more. **Why Notifications shows more** at the bottom of the Inbox gives the numbers.",
          "The line at the top uses the menu's numbers: decisions waiting (the Inbox badge), unread in the bell 🔔, and unread in **Chats**.",
        ],
      },
      {
        title: "My Work — everything you own",
        steps: [
          "One list of your open tasks, tickets, visits, maintenance, material requests, approvals and to-dos, grouped **Overdue**, **Today**, **Next 7 days**, **No date** (and **Later**).",
          "Each row shows what it is, where (project, customer · site), when it's due, its status and one next step — tap it to open the record.",
          "Managers can switch to **My crew** (people on your projects and in the modules you manage) or **All I can see**.",
          "The red number on My Work is how many of yours are overdue. **Overdue** always means past its own due date (a ticket: past its response or resolve time).",
          "Tasks are still edited in **My Tasks** (button at the top).",
        ],
      },
      {
        title: "Needs attention — what is blocked or slipping",
        steps: [
          "Unassigned and overdue tickets, overdue tasks, materials waiting for parts or to be ordered, missed punch-outs, missing Daily Updates and anything not sent from this phone.",
          "Worst first, then the oldest; every row says how long it has been waiting or overdue.",
          "An overdue ticket is **High**. It's **Critical** (solid red) only when the ticket is **Urgent** or more than 3 days overdue — so red stands out.",
          "Two or more overdue tasks in one project are grouped under the project's name; press the name to open its board.",
          "Managers see the work they look after; everyone else sees their own. Tap a chip to see one kind only — its number is the list it opens.",
          "A missing Daily Update only shows from 16:00 (Malta time), Monday to Saturday — before that the day isn't over.",
        ],
      },
      {
        title: "What the red numbers mean",
        steps: [
          "Red numbers only count things that need you: **Inbox** = decisions waiting for you (Action required only — not unread updates), **My Work** = your overdue items, plus Aftersales, Material requests, Chats and the 🔔 as before.",
          "**Needs attention** has no red number: it's a list to review. Your own overdue work is already on My Work, and your decisions on Inbox.",
          "On a phone, **More** shows the total of the red numbers inside it. The blue dot on **What's new** is news about the app, not work.",
          "Numbers refresh as you move between pages. If one can't be checked, the last known number stays rather than dropping to 0.",
        ],
      },
    ],
  },
  {
    id: "home",
    title: "Today",
    icon: "House",
    summary: "Your starting page: your day, and for managers what needs a decision.",
    where: "Today",
    guides: [
      {
        title: "Use Today (technicians)",
        steps: [
          "Open **Today** (first tab on a phone, top of the menu on a computer).",
          "**Punch** is at the top — one tap to punch in or out. If you picked a project, it shows which one.",
          "**Up next** is your next booked visit: the time, customer, site and address, with **Navigate**, **Call** and **Open job**.",
          "**Today** lists your visits by time, then anything overdue, then the rest due today. Tap a row to open it.",
          "**Assigned, not scheduled** shows your tickets with no visit booked, and tasks with no due date.",
          "**Daily update** says whether today's update is posted — tap **+ Update** (or **Photo** to start with a photo).",
        ],
        tip: "If you see “Add your name”, tap it so colleagues know who you are.",
      },
      {
        title: "Use Today (managers and administrators)",
        minRole: "manager",
        steps: [
          "Managers open on **Crew**: **Dispatch** (unassigned or unbooked tickets, clashing visits, visits with nobody booked), **Crew** (who forgot to punch out, who is away from their project, who isn't in), **Blockers** and **Today's board**.",
          "Administrators open on **Company**: **Needs decision**, **At risk**, **Today's operation** and **Recently changed**.",
          "Only things that need someone are listed, worst first. Every number opens the list already filtered — e.g. **Unassigned tickets** opens Aftersales on Unassigned.",
          "People who haven't posted today's update are one row — tap it to see who.",
          "Tap **My day** at the top to see your own punch, jobs and tasks. Your punch button is also on the Crew and Company views.",
        ],
        tip: "Team overview is now part of Today — old links to it open the Crew or Company view.",
      },
      {
        title: "See what's new",
        steps: ["Tap **What's new** (next to the greeting) to see recent improvements. A red dot means there's something you haven't seen yet."],
      },
    ],
  },
  {
    id: "projects",
    title: "Projects",
    icon: "FolderKanban",
    summary: "Finding, creating and organising projects.",
    where: "Projects",
    guides: [
      {
        title: "Open a project",
        steps: [
          "Tap **Projects**.",
          "Type in **Find a project** (name, code or client), or use the **Active / All incl. archived** filters.",
          "Choose how they're shown with the buttons next to the search: **Cards** (big tiles) or **List** (one line per project — more fit on the screen). Your choice is remembered on this phone or computer.",
          "Tap the project. The tabs along the top (Dashboard, Board, Kanban, Gantt, Calendar, Diary, Photos, Chat) show different views of the same project.",
          "To jump to another project, tap the **⇅** button next to the project's name and pick one — you stay on the same tab (e.g. Gantt).",
        ],
        tip: "You only see projects you've been added to (and ones you created). Administrators see every project. Can't find one? Ask a manager or administrator to add you.",
      },
      {
        title: "Create a new project",
        minRole: "manager",
        steps: [
          "Tap **Projects → New project**.",
          "Under **Start from**, choose **A blank project**, a template, or **Copy an existing project**.",
          "Enter the **Project name** (e.g. Sliema Apartment Refurbishment), and optionally a project code, client, start and end dates and a colour.",
          "Tap **Create**.",
          "Open **Settings → People on this project** to add the team.",
        ],
      },
      {
        title: "Add or remove people on a project",
        minRole: "manager",
        steps: [
          "Open the project and tap the **Settings** tab.",
          "Under **People on this project**, choose someone in **Choose a person to add…** and tap **Add**.",
          "To remove someone, tap **Remove** next to their name.",
        ],
      },
      {
        title: "Change statuses, columns or save as a template",
        minRole: "manager",
        steps: [
          "Open the project's **Settings** tab.",
          "**Statuses:** rename them, change their colour or add new ones.",
          "**Extra columns:** add your own column (text, number, date…), e.g. Room, Qty or PO number.",
          "**Save as template:** reuse this project's groups, tasks and columns for future projects.",
          "Change **Project status** to On hold, Completed or Archived when the job is finished.",
        ],
      },
    ],
  },
  {
    id: "tasks",
    title: "Tasks & the Board",
    icon: "Table2",
    summary: "Adding tasks, updating their status and working with the task details.",
    where: "Projects → a project → Board",
    guides: [
      {
        title: "Technicians: see tasks and comment",
        steps: [
          "On projects you're added to, open a task to see its details, checklist, files and history.",
          "Write in **Comments** and tap send — e.g. to say it's done or what's holding it up. The project's managers change the task itself.",
          "Need someone in particular to see it? Type **@** and pick their name — they get a notification.",
          "To send site photos, a video or a file, tap the **📎** next to the comment box, choose them (or take a photo or video), and send. They show under your comment, and videos play there.",
          "Videos can be up to 200 MB (about 2–4 minutes from a phone); other files up to 25 MB. A long video on weak signal takes a while — the send button shows how far it's got.",
          "Your daily updates, photos, chat and material requests work as before.",
        ],
      },
      {
        title: "Add a task",
        minRole: "manager",
        steps: [
          "Open the project's **Board** tab.",
          "Under the right group, tap **Add a task**, type the name and press Enter.",
          "Tap the new task to fill in the details.",
        ],
      },
      {
        title: "Update a task",
        minRole: "manager",
        steps: [
          "Tap the task to open it. It opens as a **view**, so you can read it without changing anything by accident.",
          "To change the **Status** (e.g. Working on it, Stuck, Done), just tap it — no need to edit. You can also tick checklist items and write comments straight away.",
          "To change anything else, tap **✏️ Edit** at the top: the name, description, **Owners**, **Priority**, **Start** and **Due** dates, **Progress** (in steps of 5%), repeat, who sees it, files, checklist items and links to other tasks. Move, duplicate and delete are there too.",
          "Changes save straight away — there's no save button. Tap **Done** when you've finished editing.",
        ],
        tip: "Marking a task **Done** sets it to 100% and removes it from everyone's “due” lists.",
      },
      {
        title: "Add a description, checklist, files or comments",
        steps: [
          "Open the task.",
          "**Description:** measurements, instructions, anything useful.",
          "**Checklist:** tap **Add item** for each small step and tick them off as you go.",
          "**Files:** tap **Choose files to attach** to add photos, drawings or PDFs.",
          "**Comments:** write in **Write a comment** and send. To tag someone, type **@** and the start of their name, then pick them from the list — they're notified with a link to the task, even if it isn't given to them. Only people on the project (and administrators) can be tagged.",
          "**Edit a comment:** tap the ✏️ pencil on your own comment, change the text and tap **Save** (or **Cancel**). It then shows **· edited**. Anyone you newly tag is notified; people already tagged aren't told again. Only you can edit your comments; an administrator can delete any comment.",
          "**Change files on a comment:** in edit mode, tap **✕** on a photo or file to remove it (the comment stays), and **Add files** to add more. To replace a file, remove it and add the new one.",
          "**Activity** shows the full history of who changed what.",
        ],
      },
      {
        title: "React to a comment with an emoji",
        steps: [
          "Under any comment on a task, tap the 🙂 button and pick 👍 ❤️ 😂 😮 🎉 ✅ 🙏 or 👀.",
          "It shows as a chip, e.g. **👍 2**. Tap your chip again to take your reaction back. Who reacted is shown underneath (on a computer, hover on a chip to see who chose that emoji).",
          "The person who wrote the comment is told (“Mark reacted 👍 to your comment on …”). Switch this off in Notifications → Settings.",
          "A reaction counts as a reply: a quick 👍 or ✅ is enough to stop a nudge or reminder.",
        ],
        tip: "Works on project tasks and General tasks, for everyone who can open the task.",
      },
      {
        title: "Chase a comment nobody answered (Nudge and reminders)",
        steps: [
          "Asked something in a comment and nobody replied? Under your latest comment, tap **Nudge**. The people you **@tagged** get “… is waiting for your reply on <task>” — or, if you tagged nobody, the people the task is given to.",
          "You can nudge once a day. Under the comment everyone sees **Nudged · 1 day ago**.",
          "**Remind them for you:** when you write a comment, choose **Remind them if no reply in 1 day / 2 days / 1 week** under the comment box. If nobody has answered by then, they're nudged automatically (once). Tap **✕** next to **Reminder …** to cancel it.",
          "As soon as someone else comments on the task — or reacts to your comment with an emoji — it counts as the reply: the Nudge button goes away and the reminder isn't sent.",
          "**Home → Waiting for a reply** lists your comments nobody has answered yet (ones that tag someone, or that you nudged or set a reminder on) from the last 30 days, oldest first. Tap one to open the task, **Nudge** to chase it, or **✕** to take it off the list.",
        ],
        tip: "Works on project tasks and General tasks. Turn nudges off for yourself in Notifications → Settings.",
      },
      {
        title: "Make a task repeat",
        minRole: "manager",
        steps: [
          "Open the task and give it a **Due** date.",
          "Under **Repeat**, choose how often: every day, every weekday, every week, every 2 weeks, every month, every 3 months or every year.",
          "Optionally tap **No end date** to choose when the repeats should stop.",
          "When the task is marked **Done**, the next one appears automatically with the next date, the same owners and an unticked checklist. Owners get a notification.",
        ],
        tip: "Repeating tasks show a 🔁 symbol on the board. Finished late? The next one is still set in the future, not already overdue.",
      },
      {
        title: "Add a task in between others, or change the order",
        minRole: "manager",
        steps: [
          "Open the task next to where the new one should go (tap it on the Board or the Gantt).",
          "At the bottom, tap **Insert task above** or **Insert task below**. Dates are suggested (just before or after it) — change them if needed.",
          "If the tasks are linked, keep **Keep the chain in order** ticked: the links become A → new → B. Later dates aren't moved.",
          "To change the order, drag a task by its handle (⋮⋮) on the Board — on phones, press and hold the handle. Or open the task and tap **Move up** / **Move down**. The Gantt follows the same order.",
        ],
      },
      {
        title: "Client changed finished work: create a variation (VO)",
        minRole: "manager",
        steps: [
          "Open the task the client wants changed (it can already be Done) and tap **Client change → Variation**.",
          "Write **what the client wants changed**, who asked and when, then tap **Create variation**.",
          "The original task **stays as it is**. A new task **VO-001 · …** is added to the project's **Variations** group (made automatically), with the same people, starting as **Awaiting client approval**.",
          "When the client agrees, open the variation and tap **Approved** (or **Rejected**). Then work on it like any task.",
          "See them all in the project's **Variations** tab — filter by approval and **Export to Excel** for billing. **New variation** there adds extra work that isn't linked to an existing task.",
        ],
        tip: "The original task shows “Variations of this task”, and its History says when a variation was created.",
      },
      {
        title: "Duplicate a task in the same project",
        minRole: "manager",
        steps: [
          "Open the task and tap **Duplicate** at the bottom.",
          "Choose where the copy goes — the same group puts it **right below** the original — and whether to **keep the same dates**.",
          "Tap **Duplicate**. The copy opens straight away, called “… (copy)”, so you can rename it and change what's different.",
        ],
        tip: "The copy has the description, checklist (unticked), people, priority and internal setting. Status and progress start fresh; comments and files aren't copied.",
      },
      {
        title: "Copy a task to other projects",
        minRole: "manager",
        steps: [
          "Open the task, e.g. an internal “Monthly bill”.",
          "At the bottom of the task, tap **Copy to other projects**.",
          "Tick the projects to copy it to. For each one, choose the **Group** and the **Due date**.",
          "Tap **Copy**. Each copy starts as Not started, with the same details, checklist (unticked), Internal and Repeat settings.",
        ],
        tip: "Owners are kept only if they're on that project. Comments, files and history stay with the original.",
      },
      {
        title: "Keep a task internal (team only)",
        minRole: "manager",
        steps: [
          "Open the task, e.g. “Issue monthly invoice to client”.",
          "Under **Who sees it**, choose **Team only (internal)**. The task gets a 🔒 on the board.",
          "Internal tasks never appear on client links or Gantt exports, and don't count towards % complete or the project's health.",
          "The team still sees them on the Board, My Tasks and the Calendar, and gets the usual reminders.",
          "On the **Gantt** and **Kanban** they're hidden; switch on **Show internal tasks** to see them there.",
        ],
      },
      {
        title: "Make a task for managers only (e.g. a payment claim)",
        minRole: "manager",
        steps: [
          "Open the task and, under **Who sees it**, choose **🔒 Managers only**.",
          "Only the project's managers and the administrators see it — on the Board, Gantt, Calendar and My Tasks, with its comments, files, checklist and history. Technicians and basic users on the project don't see it at all, and the client never does.",
          "Only managers and administrators can be given the task or tagged in its comments, and only they get its notifications.",
          "If a technician is already on the task, take them off first (the app tells you who).",
          "It shows a **🔒 Managers only** label on the Board. Repeats and copies stay managers only.",
        ],
      },
      {
        title: "Make a task wait for another",
        minRole: "manager",
        steps: [
          "Open the task.",
          "Under **Waiting for**, tap **Add a task this one waits for** and pick the task that has to finish first.",
          "If that task runs late, this one gets a warning automatically.",
        ],
      },
      {
        title: "Find and filter tasks",
        steps: [
          "On the Board tap **Filters** (on a phone) or use the filter bar.",
          "Filter by person, status or due date, or type in **Search tasks**.",
          "Tap **Clear filters** to see everything again.",
        ],
      },
      {
        title: "Organise groups",
        minRole: "manager",
        steps: [
          "Tap **Add group** at the bottom of the Board to add a phase (e.g. Phase 2).",
          "Use the group's **⋯** menu to **Rename**, **Move up / down / to top / to bottom**, or **Delete group**.",
          "Or drag a group by the handle (⋮⋮) next to its name and drop it on another group (on phones, press and hold the handle). The Gantt follows the same order.",
        ],
      },
      {
        title: "Tasks move by themselves when the status changes",
        minRole: "manager",
        steps: [
          "If the project has groups called **In progress** and **Done**, a task moves on its own when you change its status — no need to drag it.",
          "**Working on it** → **In progress**. **Done** → **Done**. Reopen a done task (set it back to **Working on it**) and it returns to **In progress**.",
          "With a **To do** group, **Not started** tasks go there. **Stuck** leaves the task where it is.",
          "The task goes to the top of its new group, and the move shows in the task's History.",
          "Names are matched without caring about capitals or emoji. These work too: **Working**, **Ongoing** (for In progress); **Completed**, **Finished** (for Done); **Todo**, **Not started**, **Backlog** (for To do).",
          "Projects split by phase (e.g. Fit-out, Snagging) have no such groups, so their tasks stay where they are.",
        ],
      },
      {
        title: "Use the Kanban view",
        minRole: "manager",
        steps: [
          "Open the project's **Kanban** tab — one column per status.",
          "Drag a card to another column to change its status. On a phone, press and hold the card first.",
        ],
      },
    ],
  },
  {
    id: "my-tasks",
    title: "My Tasks",
    icon: "ListChecks",
    summary: "Everything assigned to you across all projects, in one list.",
    where: "My Tasks (left menu, or More on a phone)",
    guides: [
      {
        title: "Give a colleague a general task (not linked to a project)",
        minRole: "manager",
        steps: [
          "Open **My Tasks** and tap **New task**.",
          "Write **What needs doing?** — e.g. “Chase ABC Ltd for an update on the tender”.",
          "Leave **Project** on **No project — general task**. (Or pick a project to add a normal task to it — see the next guide.)",
          "Tick who should do it under **Assigned to**, and add a **Due date**, **Priority**, **Client** and details if useful.",
          "Tap **Create and assign**. They get a notification and see it in their My Tasks, with reminders when it's due.",
          "Follow progress under **Tasks I gave**: status, checklist and comments. You get a notification when they change the status or comment.",
        ],
        tip: "Only you, the people you gave it to, and administrators can see a general task.",
      },
      {
        title: "Change a general task you gave",
        minRole: "manager",
        steps: [
          "Open the task from **My Tasks → Tasks I gave**. It opens as a view.",
          "Tap **✏️ Edit** to change what needs doing, who it's assigned to, the due date, priority, client, details or the checklist steps.",
          "Tap **Save changes** to keep them, or **Cancel changes** to put everything back. With nothing changed, tap **Done** to go back to the view.",
        ],
        tip: "The status, ticking checklist steps and comments work without tapping Edit.",
      },
      {
        title: "Add a task to a project from My Tasks",
        minRole: "manager",
        steps: [
          "In **My Tasks** tap **New task** and write what needs doing.",
          "Choose the **Project** and the **Group** it belongs in (e.g. Fit-out).",
          "Tick who should do it — only people on that project are listed — and set a due date and priority if you like.",
          "Tap **Add to project**. It appears on the project's Board and Gantt like any other task; tap **Open** in the message to go to it.",
        ],
      },
      {
        title: "Work on a general task you were given",
        steps: [
          "General tasks show in **My Tasks** with a 💼 **General** label (and the client, if there is one).",
          "Tap the circle to mark it done, or tap the task to set **Working on it** / **Waiting**, tick the checklist and write a comment (e.g. “Called — they'll reply Monday”). Type **@** in a comment to tag the person who gave it, someone else it's given to, or an administrator.",
          "Tap 📎 next to the comment box to add photos, videos or files to your comment. Tap the ✏️ pencil on your own comment to change the text or remove and add files.",
        ],
      },
      {
        title: "Work through your tasks",
        steps: [
          "Open **My Tasks**.",
          "Tasks are grouped: Overdue, Due today, Next 7 days, Later, No due date and Done recently.",
          "Tap a task to open it. Managers tick the circle to mark project tasks done; technicians comment on them instead (general tasks you were given can be ticked by anyone).",
          "Tap a project name to open that project.",
        ],
      },
    ],
  },
  {
    id: "gantt",
    title: "Gantt, calendar & milestones",
    icon: "GanttChartSquare",
    summary: "The project timeline, key dates and exporting it for clients.",
    where: "Projects → a project → Gantt / Calendar",
    guides: [
      {
        title: "Read the Gantt chart",
        steps: [
          "Open the project's **Gantt** tab.",
          "Each bar is a task from its start to its due date. Diamonds are milestones. Arrows show which task waits for which.",
          "Use **Zoom** (Days, Weeks, Months) and **Today** to move around.",
          "Task names cut off? Drag the grip (⋮⋮) on the line between the names and the timeline to widen or narrow the names column. Double-tap it to fit the longest name (again to go back). Your width is remembered on this device.",
          "Red bars are overdue or blocked; amber ones are at risk.",
          "**Rows:** projects grouped by status (To do, In progress, Done) show the tasks **In date order** — when a task's status or % changes it keeps its row, and only its colour and % change. Projects grouped by phase show their groups. Switch with **Rows: In date order / By group**; exports and the client link follow the same order.",
        ],
      },
      {
        title: "Change dates on the Gantt",
        minRole: "manager",
        steps: [
          "**Computer:** drag a bar to move it, or drag either end to change the start or due date.",
          "**Phone:** tap a bar and pick the new dates.",
        ],
      },
      {
        title: "Add a milestone",
        minRole: "manager",
        steps: [
          "On the Gantt tap **Milestone**.",
          "Give it a **Name** (e.g. Client walkthrough) and a **Date**, then save.",
          "It appears as a diamond on the Gantt and on the Calendar.",
        ],
      },
      {
        title: "Export or print the Gantt (fit to page)",
        minRole: "manager",
        steps: [
          "On the Gantt tap **Export**. The **preview** shows exactly how the first page will look and how many pages there are — it updates as you change anything.",
          "**File:** PDF (to print or email) or a PNG picture.",
          "**Paper and fit:** A4, A3, A2, A1 or Letter, landscape or portrait, then: **Whole chart on 1 page**, **Fit the width, more pages down**, or **Custom: sheets across × down** — a poster over several sheets (dashed lines in the preview show where they join).",
          "**Timeline:** tap **Days**, **Weeks** or **Months** (or **Best fit**). It starts the same as the Gantt on your screen.",
          "**Dates:** the whole project, the next 1, 3 or 6 months, or your own **From – to**. For a timeline in days, choose fewer dates so it fits the paper.",
          "**Tasks:** tick only the groups you want, leave out finished tasks, and choose whether to show who is working on each task.",
          "**Look:** text size, task name column width, colour by status or group, and switch the title & logos, legend, % column, milestones, today line and \u201cwaits for\u201d arrows on or off.",
          "Tap **Download PDF** (or image), or **Print** to open it straight in the print screen.",
        ],
        tip: "Your choices are remembered on this device for next time. Internal tasks are never included.",
      },
      {
        title: "Use the Calendar",
        steps: [
          "Open the project's **Calendar** tab.",
          "Due dates and milestones are shown by month. Use the arrows or **This month** to move around.",
          "Tap a task to open it.",
        ],
      },
    ],
  },
  {
    id: "client-links",
    title: "Sharing with clients",
    icon: "Share2",
    summary: "A read-only link so a client can see progress without an account.",
    minRole: "manager",
    where: "Projects → a project → Gantt → Share with client",
    guides: [
      {
        title: "Create a client link",
        steps: [
          "On the project's Gantt tap **Share with client**.",
          "Optionally write **Who is it for?** (e.g. Claire at Harbour Holdings) and choose **Link works for**.",
          "Tap **Create**, then copy the link and send it to the client.",
          "The client sees the timeline and progress only — no internal notes, chats or costs.",
        ],
      },
      {
        title: "Stop a link working",
        steps: [
          "Open **Share with client** again.",
          "Under **Links for this project**, tap **Turn off** next to the link.",
        ],
      },
      {
        title: "A project's customer",
        steps: [
          "There's **one customer list** for projects and Aftersales. When you create a project, pick its **Customer**, or choose **+ New customer…** to add one.",
          "Aftersales and CRM users manage clients in **Clients & sites** (in the menu, under People & clients — or CRM, with the CRM module): their projects, contacts, sites and tickets on one page. Managers can add the **logo** there — it appears on client links and Gantt exports.",
          "Managers who don't use Aftersales see the customers of projects under **Project customers** (left menu, or More on a phone) — names and logos only.",
        ],
      },
    ],
  },
  {
    id: "daily-update",
    title: "Daily Update",
    icon: "ClipboardPenLine",
    summary: "Daily Update is where you post today's work; the Diary (a project tab) is where everyone's past updates are read.",
    where: "Daily Update",
    guides: [
      {
        title: "Mark up a photo (arrows, circles, labels)",
        steps: [
          "Anywhere you add a photo — Daily Update, material requests, tickets, visits, task files and comments, chats and the customer portal — tap **Mark up** (the highlighter) on the photo before you send it.",
          "Pick a tool: **Pen** to draw, **Arrow**, **Circle**, or **Text** (tap where the label goes, type it, tap **Add**). Choose a colour and a line width (thin, medium, thick).",
          "Made a mistake? **Undo** / **Redo**, or **Clear** to start again (Undo brings the marks back). Pinch or use **+ / −** to zoom in; with two fingers (or the **Move** tool) you move around the photo.",
          "Tap **Save marked copy**. The photo stays as it was and a second photo labelled **Marked** is added next to it — both are sent. Changed your mind? Tap **Use original** on the marked copy to remove it. **Cancel** closes without changing anything — if you've drawn something it asks first (**Keep editing** or **Discard marks**), then takes you back to the photo or screen you were on.",
          "Already sent? Open the photo (in the Diary, a ticket's Files, a visit, a material request, a task's files or a chat) and tap **Mark up**: a new marked copy is added to the same update, ticket, request, task or chat. The original is never changed.",
        ],
        tip: "No signal? A marked photo waits on your phone with the update or request and sends with it — trying again never sends it twice. Marked copies can be seen by exactly the same people as the original. Keyboard: P pen, A arrow, O circle, T text, M move, Enter adds a mark in the middle and the arrow keys move it, Ctrl+Z undo.",
      },
      {
        title: "Comment on a daily update",
        steps: [
          "Under any daily update you can see, tap **Comment** (or **Comments (2)** when there are some).",
          "Write your comment and tap **Post**. Type **@** and choose a name to mention someone on the project.",
          "The person who posted the update is told, and so is everyone who commented before — so you can have a back-and-forth. Mentioned people are told too.",
          "Edit or delete your own comments with the pencil and bin. Managers can delete any comment (it's kept in the audit log).",
        ],
        tip: "Tap the notification to jump straight to the update with its comments open. Switch these off in Profile → Notifications → Comments on my daily updates.",
      },
      {
        title: "Post your daily update",
        minRole: "technician",
        steps: [
          "Tap **+ Update** on Today or at the top of a project (or **Daily Update** in the menu). From a project, the project is already chosen; the date is today.",
          "Starting with photos? Tap **Photo** instead: the form opens with **Photos** first — tap **Take photo**.",
          "**Work done:** write what you did, and pick the hours (optional).",
          "**Issues & delays:** anything that held you up (optional).",
          "**Materials needed:** choose or type each item, the quantity and unit, and when it's needed (optional). **Add another material** for more.",
          "**Photos:** **Take photo** or **From gallery**; **Add files** for PDFs or drawings (up to 50 MB each).",
          "Tap **Post update** — it stays at the bottom of the screen while you fill the form in, and says what's still needed or **Ready to post**.",
          "Not posting after all? Tap **Discard** (the bin beside Post update) to clear it from your phone.",
        ],
        tip: "An unsent update is kept on your phone for its project — come back later and it's still there. Switching project keeps each project's own draft (photos while the page stays open). No signal on site? Post anyway. The update is saved on your phone and sends by itself when you're back online — a yellow bar shows what's waiting.",
      },
      {
        title: "Attach drawings, PDFs and documents",
        steps: [
          "Got a drawing or PDF on WhatsApp or by email? Save it on your phone, then open **Daily Update** and tap **Add files** under the photos.",
          "Pick one or more files — PDFs, drawings (DWG/DXF), Word, Excel and more, up to **50 MB** each and 10 per update. They're sent exactly as they are, so drawings stay sharp.",
          "Forgot it, or got it later? On your posted update tap **⋯ → Add files** (you can for 24 hours; managers any time).",
          "Everyone who can see the update sees the files. Tap a file's name to open it (a PDF opens in the phone's viewer, so you can zoom in), or ⬇ to save it.",
          "To find it again later, open the project and tap the **Files** tab: every file from its daily updates, newest first, with who added it and the day. Tap **update of …** to jump to the update.",
          "Remove a file with the 🗑 bin: whoever added it can, and so can the update's writer (24 hours) and managers.",
        ],
        tip: "No signal? Post anyway — the files wait on your phone with the update and send when you're back online. The 🔔 notification shows e.g. **📎 3 photos · 1 file**.",
      },
      {
        title: "A job that isn't a project (call-out or visit)",
        minRole: "technician",
        steps: [
          "Open **Daily Update** and, in **Project**, choose **Other job (not a project)**.",
          "Write the **Job / customer** (e.g. *Call-out – Mr Borg, leaking pipe*) and, if you like, the **Location**.",
          "If it was for an Aftersales ticket, pick the **OGT ticket** (only shown if you use Aftersales).",
          "Write what you did, add hours and photos as usual, and tap **Post update**.",
          "It counts as your update for the day, so you won't get the reminder.",
        ],
        tip: "Only you, managers and administrators see other-job updates. If it turns out to belong to a project, a manager can open the update's **⋯** menu and choose **Move to a project** — photos and comments move with it.",
      },
      {
        title: "Daily reminder to post",
        minRole: "technician",
        steps: [
          "On working days, if you haven't posted your daily update yet, your phone gets a reminder in the afternoon (4:30pm unless your administrator changed it).",
          "Tap the reminder to go straight to **Daily Update** and post.",
          "Already posted that day? You won't get it.",
          "To stop these reminders, open **🔔 → Settings** and switch off **Reminder to post my daily update**.",
        ],
        tip: "Pop-ups must be turned on first on that phone or computer: **🔔 → Settings → Turn on pop-ups**.",
      },
      {
        title: "Edit or delete an update",
        minRole: "technician",
        steps: [
          "Find it under **Your recent updates**.",
          "Tap **⋯ → Edit** or **Delete**. You can change your own updates for 24 hours.",
        ],
      },
      {
        title: "Materials needed in a daily update",
        minRole: "technician",
        steps: [
          "In **Materials needed**, add each item with its quantity, unit and (optionally) the date it's needed by.",
          "When the update is posted, the items are sent as a normal **material request** for that project — one request for each needed-by date. The office sees it in **Materials**, with \"From …'s daily update of …\".",
          "The update in the Diary shows **Material request #N** with its status. Tap it to open the request.",
        ],
        tip: "Only for a project — an other job (call-out) can't have a material request. No signal? It's sent with the update when you're back online.",
      },
      {
        title: "See the project diary and photos",
        steps: [
          "Open a project and tap **Diary** to read everyone's past daily updates, newest first, with who wrote each one and the day.",
          "Filter by person, by date, or with **Show**: updates with photos, with material requests, or with issues / delays.",
          "Tap **Photos** to see every site photo. Tap one to see it full size.",
        ],
      },
      {
        title: "Check who has posted today",
        minRole: "manager",
        steps: [
          "Open **Daily Update → Team daily updates & reports**.",
          "Use **Previous day / Next day** to check any date.",
          "You can see who has posted and who hasn't yet.",
        ],
      },
      {
        title: "Export updates to Excel or PDF",
        minRole: "manager",
        steps: [
          "Open **Daily Update → Team daily updates & reports** and tap **Export updates**.",
          "Choose the period: **Today**, **Yesterday**, **This week**, **Last week**, **This month**, **Last month**, or **Choose dates**.",
          "Leave **All my projects** and **Everyone**, or pick one project or one person.",
          "Choose **Excel** — one row per update plus a **Hours per person** sheet — or **PDF**, grouped by day, to print or email. For PDF you can include photos.",
          "Tap **Download**.",
        ],
        tip: "Managers only see their own projects; administrators see all of them.",
      },
      {
        title: "Make a PDF report for a client",
        minRole: "manager",
        steps: [
          "In **Team daily updates & reports** tap **PDF report**.",
          "Choose the project and dates (e.g. **Last 7 days**), and the photo quality.",
          "Tap the export button. Internal notes are never included.",
        ],
      },
    ],
  },
  {
    id: "materials",
    title: "Material requests",
    icon: "Package",
    summary: "Asking for materials to be delivered to site, and tracking them until they arrive.",
    where: "Projects → a project → Materials, or Materials in the menu",
    guides: [
      {
        title: "Request materials",
        minRole: "technician",
        steps: [
          "Tap **Request materials** on Home (or open the project and tap the **Material requests** tab).",
          "Tap **New request**.",
          "For each item, start typing and pick the product from the list — its unit is filled in. Not in the list? Just type it. Then enter the quantity. Tap **Add another item** for more.",
          "Know where it should come from? Under **Get it from**, choose **Our stores** or **A supplier…** and type the supplier's name. It's only a suggestion — the manager decides.",
          "Set **Needed by**, switch on **Urgent** if it is, and add **Delivery notes** (e.g. which gate to use).",
          "Add photos if they help (e.g. the label of what's needed), then tap **Send request**.",
        ],
        tip: "No signal? Send it anyway — it's saved on your phone and sent automatically when you're back online. You'll be notified when it's ordered and delivered.",
      },
      {
        title: "Change or cancel your request",
        minRole: "technician",
        steps: [
          "Open the request. While it still says **Requested**, tap **Edit** to change it, or **Cancel request**.",
          "Once a manager has ordered it, ask questions in **Comments** instead.",
        ],
      },
      {
        title: "Materials arrived on site: mark received and add the delivery note",
        minRole: "technician",
        steps: [
          "Open the material request (**Material requests**, or the project's **Material requests** tab) and tap **Received on site**.",
          "Check the quantities — change any item that came short — and add a note if something is wrong (e.g. damaged).",
          "Under **Delivery note**, tap **Take photo** and photograph the paper the driver gave you (or **Choose file** for a PDF).",
          "Tap **Confirm received**. It's marked **Delivered** (or **Partly delivered** if something is short) and the manager is told.",
          "Got the invoice later? Open the request and tap **Add** under **Delivery documents**.",
        ],
        tip: "Requests with documents show a 📎 in the list. Tap a document to open it, or ⬇ to download it.",
      },
      {
        title: "A request split into deliveries (stores and suppliers)",
        steps: [
          "A manager can split your request so some items come from **our stores** and others from one or more **suppliers**. The request then shows a **Deliveries** section, one card for each.",
          "Each card shows its items and where it's up to: **Waiting** → **Ordered** (supplier) or **Picked** (our stores) → **Delivered**. Next to each item you can see where it's coming from and when it's expected.",
          "You're notified for each delivery: when it's ordered or picked, and when it arrives.",
          "When one arrives, tap **Received on site** on that delivery's card — only its items are listed. Add the delivery note there too.",
          "The request is **Delivered** once every delivery has arrived, and **Partly delivered** while some are still to come.",
        ],
      },
      {
        title: "Order and receive materials",
        minRole: "manager",
        steps: [
          "You're notified of every new request on your projects. Open it from the bell or from **Material requests**.",
          "In **Material requests** requests are grouped by project, with how many are open, urgent and late — projects needing attention come first. Tap a project's name to fold it away; switch **Group by project** off for one plain list.",
          "Tap **Mark ordered** and add the supplier, PO number and expected delivery date. The worker is told it's on its way.",
          "Tap **PDF for supplier** for a clean list to email to the supplier.",
          "When it arrives, tap **Record delivery**. Change any quantity that came short — it's then marked **Partly delivered** until the rest arrives.",
          "If it isn't needed, tap **Reject** and say why.",
        ],
        tip: "Requests whose needed-by date has passed are marked **Late**. You also get a morning reminder for materials needed today or tomorrow that haven't been ordered.",
      },
      {
        title: "Split a request: some from our stores, some from suppliers",
        minRole: "manager",
        steps: [
          "Open the request and tap **Split by source**.",
          "For each item choose **Our stores** or **Supplier** and type the supplier's name (names used before are suggested). The worker's suggestion is already filled in. **All from our stores** sets every item at once.",
          "Tap **Save**. Items from the same place become one delivery, each with its own card under **Deliveries**.",
          "Supplier deliveries: tap **Mark ordered** and add the PO number and expected date; tap **PDF** for a list of just that supplier's items to send them.",
          "Our stores: when you've collected the items, tap **Mark picked** and, if you like, the day it reaches site.",
          "When a delivery arrives, you or the worker tap **Received on site** on its card. Add the delivery note or invoice under **Delivery documents** and choose which delivery it's for.",
          "Changed your mind? Tap **Change sources** to move items, or **Cancel** on a delivery. The request's status follows its deliveries.",
        ],
        tip: "In **Material requests**, choose **From our stores – still to pick** to see everything you still need to collect from the store, across all projects.",
      },
      {
        title: "Order the same again",
        steps: ["Open an earlier request and tap **Reorder** to start a new one with the same items."],
      },
      {
        title: "Materials report for a project",
        steps: [
          "Open the project, tap **Material requests**, then **Materials report**.",
          "Choose the dates (**From** / **To**) and, if you like, a category.",
          "You'll see how much of each product was delivered (and how much was requested), and where it came from (our stores or the supplier).",
          "Tap **PDF** or **Excel (CSV)** to download it.",
        ],
      },
      {
        title: "Keep the product list",
        minRole: "manager",
        steps: [
          "Open **Products** in the menu (on phones: **More → Products**).",
          "Tap **Add product**: name, unit, and optionally a category (e.g. Electrical) and product code.",
          "Tap **Export to Excel** to download the whole list as a spreadsheet (columns Name, Unit, Category, Code).",
          "To add many products at once, add new rows at the bottom of that spreadsheet, save it, then tap **Import from Excel → Choose Excel or CSV file** and pick it. You can also copy the cells in Excel and paste them in.",
          "Check the preview and tap **Import**. Only new products are added — ones already in the list (same name and unit) are skipped and left as they are.",
          "Products you no longer use can be **retired** — they disappear from new requests but stay in old ones and in reports.",
          "If a worker types something that isn't in the list, open the request and tap **Add to products** next to it.",
        ],
      },
    ],
  },
  {
    id: "chats",
    title: "Chats",
    icon: "MessagesSquare",
    summary: "Private one-to-one chats, and company, management and project conversations.",
    where: "Chats",
    guides: [
      {
        title: "Message someone privately (one-to-one)",
        steps: [
          "Open **Chats** and tap **New message** (top of the list, under **Private**).",
          "Find the person and tap their name. Your private chat opens — if you've written to them before, you carry on in the same chat.",
          "Write, send photos and files, reply and react just like in other chats.",
          "Shortcut: in any chat, tap the **people** button at the top and tap someone to message them privately.",
        ],
        tip: "Only the two of you can read a private chat — not managers, and not administrators. If someone leaves the company and their account is switched off, you can still read your chat but can't reply.",
      },
      {
        title: "Send a message",
        steps: [
          "Tap **Chats** and choose a conversation: Private, Company, Management (managers only) or a project.",
          "Type at the bottom and tap **Send**.",
          "Type @ followed by a name to mention someone — they get notified.",
          "Tap the paperclip to attach photos or files, or the link button to attach a task.",
        ],
      },
      {
        title: "Reply, react, edit or delete",
        steps: [
          "Press and hold a message (or hover on a computer).",
          "Choose a reaction, reply in a thread, **Copy text**, or **Edit** / **Delete** your own messages.",
        ],
      },
      {
        title: "Get a notification for every message (like WhatsApp)",
        steps: [
          "Open **Chats** and tap **Turn on notifications** at the top (or **Profile → Notifications → Turn on notifications**). Allow notifications when your phone asks.",
          "**iPhone:** this only works in the installed app — add it to your Home Screen first (Share → Add to Home Screen) and open it from the icon.",
          "Every new message now shows on your phone, grouped per chat. The app icon shows how many are unread.",
          "Opening a chat clears its notifications.",
        ],
        tip: "Too many? **Mute** a busy chat, or switch off **New chat messages** in Profile → Notifications. Quiet hours keep your phone silent at night.",
      },
      {
        title: "See all photos and files in a chat",
        steps: [
          "Open the chat and tap **Chat options** (⋯) at the top.",
          "Tap **Photos & files**. Switch between **Photos** and **Files**; newest are first, grouped by month.",
          "Tap a photo to see it full screen, or a file to open or download it.",
          "Tap **Go to message** (or the speech-bubble next to a file) to jump to where it was posted.",
        ],
      },
      {
        title: "Mute a chat",
        steps: [
          "Open the chat and tap **Chat options** (⋯) at the top.",
          "Choose **Mute** — you'll still see unread counts but won't get phone notifications. **Unmute** turns them back on.",
        ],
      },
      {
        title: "Start a new chat",
        minRole: "manager",
        steps: [
          "In Chats tap **+ New**.",
          "Give it a **Name** (e.g. Tenders, Health & Safety) and choose **Who can see it**: managers only, or everyone (announcements).",
          "Tap **Create**.",
        ],
      },
    ],
  },
  {
    id: "personal",
    title: "Personal notes & to-dos",
    icon: "NotebookTabs",
    summary: "Your own private list and notes. Nobody else can see them — not even administrators.",
    where: "Personal (left menu, Home, or More on a phone)",
    guides: [
      {
        title: "Add a personal to-do",
        steps: [
          "Open **Personal** → **To-do**.",
          "Type the to-do, choose a due date if you like, and tap **Add**.",
          "Tap the circle to tick it off. Tap the text to change it.",
          "Done items move to **Done** — tap **Clear done** to tidy up.",
        ],
        tip: "If you set a due date you'll get a reminder the day before and on the day.",
      },
      {
        title: "Write a note",
        steps: [
          "Open **Personal** → **Notes** → **New note**.",
          "Type a title and your note — it saves by itself as you type.",
          "For a list, tap **Bullet list** (or start a line with - and a space). Press Enter for the next bullet, and Enter twice to end the list.",
          "Pick a colour or tap **Pin to top** to keep it first.",
          "Tap **Done** to close it. Use **Search notes** to find it later.",
        ],
      },
    ],
  },
  {
    id: "notifications",
    title: "Notifications",
    icon: "Bell",
    summary: "The bell, phone notifications and the daily email summary.",
    where: "🔔 bell, and Profile → Notifications",
    guides: [
      {
        title: "Turn on pop-ups on this phone or computer",
        steps: [
          "Open **Profile** (on a phone: **More → Profile**, or your picture at the top right).",
          "Under **Notifications**, **Pop-ups on this phone** (or **this computer**) says where you stand: **Not set up**, **Blocked** or **On**, and what the browser allows (**Allowed**, **Blocked**, **Not asked yet**).",
          "**Not set up**: tap **Turn on pop-ups** and allow them when asked. **Blocked**: follow the steps shown — on a computer, the padlock left of the address → Notifications → Allow.",
          "Tap **Send a test** (or **Show a test pop-up here**) to check it works.",
        ],
        tip: "On iPhone this only works when the app is installed on your Home Screen (iOS 16.4 or newer).",
      },
      {
        title: "Choose what pops up (under a minute)",
        steps: [
          "Open **Profile → Notifications** (or **Settings** on the Inbox or Notifications page).",
          "Under **What pops up**, tap **Only urgent** (work given to you, urgent and new tickets, visits you're booked on, a forgotten punch-out), **Standard** (also mentions, chats, client replies and things due) or **Everything**. Nothing is switched off: the rest waits in the bell 🔔.",
          "To change one group — **Tickets & visits**, **Tasks**, **Materials**, **Punching & leave**, **Mentions**, **Chats**, **Daily updates** (the same words as the Inbox and Notifications filters) — use its switch, or open it and set each kind to **Pop up**, **Bell only** or **Off**. Work given to you is first in Tickets & visits and Tasks.",
          "**Find a setting** at the top searches the whole card — e.g. *leave*, *quiet*, *email*, *test* — and highlights what matches.",
          "**Off** means you don't get it at all, not even in the bell. **Bell only** still shows in the bell, and in the morning email if you haven't read it.",
          "**Quiet hours**: switch on (22:00–07:00 to start; change the times). The same times every day, weekends included. Nothing pops up then; it stays in the bell and isn't sent again later. Messages from an administrator always come through. Switch off to clear them.",
          "**Daily email summary**: sent at about 6:30 (7:30 in summer), Malta time, to the email on your profile — only when there's something to tell you.",
        ],
        tip: "There's no hourly or weekly round-up of pop-ups — the daily email summary each morning is the round-up.",
      },
      {
        title: "Which project is it about?",
        steps: [
          "In the 🔔 list, the project's name and colour show above each notification about a project (unless the title already names it).",
          "On your phone, the notification starts with the project, e.g. **OG5376 - Solair · Data cabling**.",
          "Open a task from a notification and its project shows at the top of the task, above the group and name.",
        ],
      },
      {
        title: "Mark one notification as read",
        steps: [
          "Tap the 🔔 bell. When you can already see the **whole** message, a round **✓** shows on the right — tap it to mark just that one as read, without opening it.",
          "No ✓ (just the blue dot)? There's more to see: the text is cut off with “…”, it's a long message, or it has files (📎). Tap the notification to open it — that marks it as read.",
          "**Mark all as read** still clears everything at once. With a filter chosen (e.g. **Unread** · **Materials**), **Mark N as read (this filter)** marks only those.",
          "Notifications filters: **Unread**, **Action required**, **Mentions**, and the same types as the Inbox. They stay in the address, so Back and shared links keep them. **Showing X of Y** — **Load more** for the rest.",
        ],
        tip: "On a wider screen more text fits, so a message may get the ✓ on a tablet but not on a phone.",
      },
      {
        title: "📎 Notifications with files",
        steps: [
          "Tap the 🔔 bell. A notification shows a 📎 paperclip with a count when what it's about came with files — e.g. **📎 2 attachments** on a task comment, **📎 4 photos** on a daily update, or attachments on a customer's email to an Aftersales ticket.",
          "Tap the notification to open it and see the files.",
        ],
        tip: "Only notifications from now on show the 📎 — older ones don't.",
      },
      {
        title: "Notifications won't turn on (Android)",
        steps: [
          "After tapping **Turn on notifications**, a yellow note explains what went wrong if it doesn't work within about 30 seconds.",
          "**No permission box appeared?** Look for a small bell 🔔 in Chrome's address bar and tap **Allow** — or open the phone's **Settings → Apps → Chrome → Notifications** and switch them on.",
          "**Couldn't reach the notification service?** Turn off any VPN or data saver, update **Chrome** and **Google Play services** (Play Store), then try again. Phones without Google services (some Huawei models) can't get notifications.",
          "**Background helper didn't start?** Swipe the app away to close it completely, open it again and try again.",
          "Still stuck? Screenshot the yellow note (it includes a line for your administrator) and send it to them.",
        ],
      },
      {
        title: "Choose what you're told about",
        steps: [
          "In **Profile → Notifications**, under **Tell me when…**, switch each type on or off.",
          "Set **Quiet hours** so your phone stays silent at night.",
          "The **Daily email summary** (one email each morning with your tasks due soon and what happened since yesterday) is on for everyone. Switch it off here if you don't want it.",
        ],
      },
      {
        title: "Read your notifications",
        steps: [
          "Tap the 🔔 bell at the top. A number shows how many are unread.",
          "Tap a notification to go straight to the task, message or update.",
        ],
      },
    ],
  },
  {
    id: "dashboards",
    title: "Dashboards & delay warnings",
    icon: "LayoutDashboard",
    summary: "Progress at a glance, and what the red and amber warnings mean.",
    where: "Projects → a project → Dashboard",
    guides: [
      {
        title: "Read a project dashboard",
        steps: [
          "Open a project — the **Dashboard** tab opens first.",
          "See % complete, overdue and due-soon tasks, **Tasks by status**, **Open tasks per person** and **Upcoming milestones**.",
          "The badge at the top says **On track**, **Needs attention** or **At risk**.",
        ],
      },
      {
        title: "What the warnings mean",
        steps: [
          "⛔ **Red:** the task is overdue, or it's waiting for a task that is late.",
          "⚠ **Amber:** due within 2 days and less than half done, behind schedule, or waiting for a task that isn't finished yet.",
          "Fix it by updating the progress or dates, or by talking to the owner.",
        ],
      },
    ],
  },
  {
    id: "profile",
    title: "Your profile",
    icon: "UserRound",
    summary: "Your name, photo, password, dark mode and signing out.",
    where: "Profile",
    guides: [
      {
        title: "Update your details",
        steps: [
          "Open **Profile** (on a phone: **More → Profile**, or your picture at the top right).",
          "Change your name or phone number and tap **Save changes**.",
          "Tap your picture to upload a new photo.",
        ],
      },
      {
        title: "Dark mode",
        steps: ["In **Profile → Appearance**, choose Light, Dark or System."],
      },
      {
        title: "Sign out",
        steps: [
          "Open **Profile** and tap **Sign out** at the bottom.",
          "Saved pages are wiped from the device, so a shared phone stays private.",
        ],
      },
    ],
  },
  {
    id: "attendance",
    title: "Time & Attendance (punch in / out)",
    icon: "Clock",
    summary: "Punching in and out from your phone, your hours, and timesheets for managers — only if an administrator gave you access.",
    guides: [
      {
        title: "Who can use Time & Attendance",
        steps: [
          "It's a separate module. You only see it if an administrator gave you access in **Admin → Modules**.",
          "**Employees** punch in and out and see their own hours.",
          "**HR — view & export only** also see **Who's in** and **Timesheets** for everyone and can download the Excel, but can't correct punches or change work locations.",
          "**Managers** can do all of that, plus correct punches and set the work locations. Administrators are always managers.",
          "On phones it's the **Attendance** tab at the bottom right (with a green dot while you're punched in) and the **Punch in / out** card at the top of Home. On computers it's in the menu.",
        ],
      },
      {
        title: "Punch in and out",
        steps: [
          "Tap **Punch in** when you start — on Home, or in the **Attendance** tab.",
          "If you're working on a project, choose it first (optional — on the Time & Attendance page).",
          "Tap **Punch out** when you finish. For a break, punch out and punch in again when you're back.",
          "If you chose a project, the app checks you're **at that project's site** when you punch in and out. Being somewhere else is still allowed — your manager just sees it.",
          "The first time, the app explains how your location is used. Press **I understand** — the punch is recorded straight away (no need to press Punch in again) — and your phone asks to allow location. Press **Allow**.",
          "After each punch you see where it was recorded: **On site**, **Away** (and how far from the nearest work location), or **No location**.",
        ],
        tip: "No signal? Punch anyway — it's saved on your phone with the time you tapped and sends by itself when you're back online.",
      },
      {
        title: "How your location is used",
        steps: [
          "Your location is taken **only when you tap** Punch in or Punch out — never in the background or between punches.",
          "It's compared with the work locations (the office, sites) to mark the punch on site or away.",
          "Only you, Time & Attendance managers and administrators can see it.",
          "If you don't allow location, the punch is still saved, marked **No location**. To allow it later: iPhone **Settings → Privacy → Location Services → Safari Websites** (or the app); Android **Settings → Location → App permissions**.",
        ],
      },
      {
        title: "Your hours, and if you forgot to punch",
        steps: [
          "Open **Time & Attendance** to see this week and last week: when you came in and left, breaks and total hours.",
          "Tap a day to see each punch.",
          "Still punched in after 12 hours? You get a reminder: **Still punched in?**",
          "Forgot to punch, or the time is wrong? Tell your manager — they can correct it.",
        ],
      },
      {
        title: "Managers: who's in, timesheets and corrections",
        steps: [
          "**Who's in** shows who is punched in now, since when and where — and anyone who probably forgot to punch out.",
          "**Timesheets**: choose the period (This week, Last month…) and a person or everyone. Each day shows first in, last out, breaks and hours, with warnings like **Away from site**, **No location** or **No punch-out**.",
          "Tap a day, then the pencil next to a punch to correct its time or in/out — or **Add a missed punch**. A reason is required, and it's kept in the audit log.",
          "Tap **Excel** for a file with totals per person, one line per person per day, and every punch (with a map link).",
        ],
        tip: "Hours count from each punch-in to the next punch-out, so breaks taken by punching out and in again aren't counted.",
      },
      {
        title: "Apply for leave",
        steps: [
          "Open **Time & Attendance → Leave** and tap **Apply for leave**.",
          "Choose the **type** (Annual, Sick, Unpaid…), then **full days**, a **half day** (morning or afternoon) or **some hours**, and the dates.",
          "The app shows how many working days and hours it is — weekends and Malta public holidays are skipped — and, for annual leave, how much you'll have left.",
          "Tap **Send for approval**. A manager approves it and you get a notification.",
          "For sick leave and other types that need one, tap **Add certificate** on the request (a PDF or a photo).",
        ],
        tip: "Changed your mind? **Cancel leave** on the request — any time while it's waiting, or before it starts once approved. After that, ask your manager.",
      },
      {
        title: "Approve leave (managers and administrators)",
        steps: [
          "You get a notification when someone asks for leave. Open **Time & Attendance → Leave**: requests are under **Waiting for approval**.",
          "All the days are ticked. Untick any you can't give, add a comment if you like, and tap **Approve** — or **Don't approve**.",
          "The person is told straight away.",
          "**Leave calendar** shows who's off each day (solid = approved, striped = waiting) and the public holidays.",
        ],
        tip: "HR (view only) sees everyone's leave and balances but doesn't approve.",
      },
      {
        title: "Add or change leave for someone (managers and administrators)",
        steps: [
          "**Add leave:** in **Leave** tap **Apply for leave** and choose the person in **For** — or open the person in **Employees** and tap **Add leave**. Keep **Approve now** ticked and it's approved straight away; the person is told.",
          "**Change leave:** tap **Change** on any waiting or approved request (in **Leave**, or on the person's page in **Employees**).",
          "**Cancel some days** — tap the days to drop, e.g. they came back early. Cancelling every day cancels the whole leave.",
          "**Change dates or type** — e.g. turn annual leave into sick leave, move the dates or make it a half day. The days are worked out again (weekends and holidays skipped) and checked against their other leave. Approved leave stays approved.",
          "Add a reason if you like — the person sees it in their notification. Every change is in the audit log, and the balance updates by itself.",
        ],
        tip: "Administrators can also tick **Approve now** for their own leave. Managers' own leave still needs another manager or an administrator.",
      },
      {
        title: "Leave balances (administrators and HR)",
        steps: [
          "Each person's annual leave is their allowance (in **Employees**, 192 hours by default) minus approved annual leave in the year.",
          "Starting to use the app part-way through the year? Open the person in **Employees** and, under **Adjust the balance**, **take off** the hours already taken this year, with a reason.",
          "You can also **add** hours, e.g. leave carried over from last year. Every change is in the audit log.",
          "**Everyone at once:** in **Employees** tap **Leave balances**. Choose the year, write the reason (e.g. Carried over from 2026), switch to **Days** if easier, and type the hours or days next to each person (− to take off). You see what they'll have left; tap **Save all**.",
        ],
      },
      {
        title: "Daily hours per project, and approving them (managers)",
        steps: [
          "Open **Time & Attendance → Daily hours**. Each person's day is drafted from their punches: one line per project they punched for (or **Office / general work**), with the gaps as the break.",
          "Tap a person to check it: split the day across **projects**, **Aftersales tickets** or **other jobs** (e.g. a service call), with start, finish and break for each, or mark the day **Absent** / **Public holiday**. Then tap **Approve day**.",
          "Days with complete punches can all be approved at once: **Approve all as punched**.",
          "Approved days are locked. To change one, write why — it's kept in the audit log. **Un-approve** puts it back to draft.",
          "Use the arrows to go back to earlier days. HR can see everything here but doesn't approve.",
        ],
        tip: "The allocated hours turn orange when they're more than 15 minutes away from the punched hours — worth a second look.",
      },
      {
        title: "Forgot to punch? Ask for a correction",
        steps: [
          "On **Time & Attendance → Punch**, tap **Forgot to punch? Ask for a correction**.",
          "Choose **punch in** or **punch out**, the date and time, write what happened and tap **Send**.",
          "Managers see it at the top of **Daily hours** and tap **Add the punch** or **Don't approve**. You get a notification either way.",
        ],
      },
      {
        title: "Attendance overview, overtime, costs and monthly reports",
        steps: [
          "**Attendance overview** (managers and HR): who's in, on leave, leave and corrections waiting, yesterday's days to approve, forgotten punch-outs — and this month's hours per project against its budget.",
          "**Reports**: choose the month. **Projects** (normal and overtime hours, cost, budget used to date), **Employees** (days, hours, overtime, leave by type, absences, missing punches) and **Missing punches** (past working days with no complete punches, no approved day and no leave).",
          "Tap **Excel** for a file with all of it plus every day, or **Print / Save as PDF**.",
          "Hours come from approved days (Daily hours); days not approved yet use the punches.",
          "**Overtime** follows Settings: over 8 hours on a working day, and all hours on Saturdays, Sundays and public holidays, unless changed.",
          "**Cost** = hours × the person's hourly cost, and overtime × their overtime rate. Only administrators and HR see costs.",
        ],
        tip: "Budget used compares a project's **approved** hours to date with its **Budget hours** (project Settings).",
      },
      {
        title: "Employee details (administrators and HR)",
        steps: [
          "Open **Time & Attendance → Employees** and tap a person (or, for administrators, the card icon next to them in **Admin → Users**).",
          "Fill in their **employee number**, **position**, **start date**, **normal hours per day** and **working days**, **annual leave allowance** (hours a year — 192 = 24 days of 8 hours) and **overtime rate**.",
          "In the locked box: their **ID card number** and **hourly cost** — only administrators and HR ever see these.",
          "Tap **Save details**. Every change is kept in the audit log (the hourly cost itself isn't written there, only that it changed).",
        ],
        tip: "Employees see their own details (not their hourly cost) in **Profile → Employment**. Managers see positions and hours, not costs or ID numbers.",
      },
      {
        title: "Overtime rules and leave types (administrators and HR)",
        steps: [
          "Open **Time & Attendance → Settings**.",
          "**Overtime:** after how many hours on a working day it counts as overtime, and whether all hours on Saturdays, Sundays and Malta public holidays are overtime.",
          "**Leave types:** Annual, Sick, Unpaid, Bereavement, Marriage, Birth, Injury and Time off in lieu to start with. Tap the pencil to change one (paid, comes off annual leave, certificate needed, colour) or **Add** a new one. Switch one off instead of deleting it.",
        ],
      },
      {
        title: "Project budget hours",
        steps: [
          "Open the project, then **Settings → Budget hours**, enter the labour hours planned and tap **Save**.",
          "Time & Attendance reports will compare it with the hours actually worked.",
        ],
      },
      {
        title: "HR: download the timesheet report",
        steps: [
          "An administrator gives you **HR — view & export only** (or Manager) in **Admin → Modules → Time & Attendance**.",
          "Open **Time & Attendance** (phone: the **Attendance** tab; computer: the left menu) and tap **Timesheets**.",
          "Choose the period — **This week**, **Last week**, **This month**, **Last month**, or your own dates — and **Everyone** or one person.",
          "Tap **Excel**. The file has **Totals** per person, **Days** (one line per person per day, with a **Check** column) and every **Punch** with a map link.",
        ],
        tip: "Before sending it to payroll, look for “no punch-out” in the Check column and ask a Time & Attendance manager to correct those days.",
      },
      {
        title: "Managers: set a project's site location",
        steps: [
          "Open the project, then **Settings → Site location**.",
          "Paste a Google Maps link (Share → Copy link) or the numbers — or stand on site and tap **Use my current location**.",
          "Choose how far counts as at the site (150 m suits most sites) and tap **Save site location**.",
          "From then on, punches for this project show **At the project site** or **Not at the project site · 3.2 km from …** in Who's in, Timesheets and the Excel.",
        ],
        tip: "A project without a site shows “The project has no site location set” on its punches — a reminder to add one.",
      },
      {
        title: "Managers: work locations",
        steps: [
          "Open **Time & Attendance → Work locations** and tap **Add a work location**.",
          "Give it a name (e.g. Head office).",
          "Set where it is — no need to go there: in Google Maps find the site, tap **Share → Copy link** and paste the link into **Location**. The app reads the place from it.",
          "Or paste the numbers (in Google Maps press and hold the spot; on a computer right-click it), or stand there and tap **Use my current location**.",
          "Tap **Check it on the map** to make sure it's the right spot.",
          "Choose how far counts as on site (150 m suits most places; GPS indoors can be 50–100 m out).",
          "Optionally link it to a project. Switch it off when the site is finished.",
        ],
      },
    ],
  },
  {
    id: "aftersales",
    title: "Aftersales (tickets and maintenance)",
    icon: "Headset",
    summary: "Customers' aftersales and maintenance requests — only if an administrator gave you access.",
    guides: [
      {
        title: "Schedule: book visits and see who is where",
        steps: [
          "**A ticket is the problem** (client, site, asset, priority, SLA, owner, outcome). **A visit is one trip to work on it** (date and time, technician, travel and arrival, work done, photos, materials, sign-off). A ticket can have several visits.",
          "**Aftersales → Visits** lists them: **Today**, **Coming up**, **Booked but not started** and **Done** in the last two weeks — tap **Mine** for your own. The **Schedule** (📅) is the calendar of everyone's visits and who is off.",
          "Tap **📅** at the top of the screen (or **Calendar** on Aftersales → Visits). With Aftersales you see **booked visits** and **maintenance falling due** (🔧), together with **who is off** (🌴). Switch between **Day**, **Week** and **Month**, and use ‹ **Today** › to move.",
          "Choose whose schedule to see: **My schedule**, **Everyone**, or one person. Technicians open on their own; managers on everyone's.",
          "**Book a visit**: on a ticket, tap **Schedule visit** (at the top, and in its **Visits** section) — or **Book visit** on a maintenance plan or in the Maintenance table, or **Add visit** on the Schedule (then search for the ticket or plan). Choose the date, time, how long, **who is going**, **On site** or **Remote**, and a note for the technician (e.g. ask for Mario at reception).",
          "If the customer has an email address, **Email the customer to confirm** is ticked: they get the date and time from support@, in the ticket's conversation. Untick it if you'd rather not.",
          "The technicians are told straight away (in the app and on their phone), and **reminded the day before**. If someone is already booked at that time or on leave, you get a warning — you can still keep the booking.",
          "Tap a booking to see it. **Change / move** changes the time or people (tick **Email the customer the new time** if it moved) — everyone on it is told. **Cancel visit** tells the technicians too.",
          "On the day, tap **Start visit** on the booking: the job visit opens, ready for **On my way**. For maintenance with no job yet, the job is made there and then — no need to wait for a manager.",
          "Maintenance falling due shows a **Book** button (or **Booked** once it has a visit). Plans with the **date to confirm** are listed at the bottom.",
        ],
        tip: "Booked visits show to everyone with Aftersales; technicians, managers and administrators book them. Leave only shows the day (or morning / afternoon), never the type of leave. Turn the reminders off in **Profile** → **Notifications** (Schedule).",
      },
      {
        title: "Maintenance: service visits, equipment and renewals",
        steps: [
          "Open **Aftersales** → **Maintenance**. Plans are grouped into **Date to confirm**, **Overdue**, **Due this month** (or within their reminder days), **Coming up** and **Later**. Tap **Calendar** to see them by month — repeating plans show on every date they fall. On a computer the list is a **table**: click **Plan**, **Client & site**, **Frequency** or **Due** to sort (again to reverse), and **Book visit** on a row opens the Schedule's booking form on the plan's due date (today if it's overdue) — **Cancel** brings you back to Maintenance. The sort list and chip say the direction (e.g. **Client Z–A**).",
          "Administrators and managers tap **New plan**. Choose the type: **Visit** (e.g. six-monthly AC service), **Equipment** (e.g. fire extinguishers) or **Renewal** (e.g. PBX yearly subscription — add the supplier, licence number and notice to cancel).",
          "Choose the customer and site — any customer, even an old job that was never in the app (tap **New customer** in the picker). Set **How often**, the **Next due** date, the technician and how many days before to remind.",
          "**No date from the client yet?** Leave the date empty and save — the plan goes under **Date to confirm**, with no reminders, jobs or calendar dates. When the client confirms, tap **Set date** (on the list or on the plan). You can also tap **Clear date (to confirm)** in **Edit** to put a plan back on hold for a date.",
          "Equipment plans: open the plan and tap **Add item** for each unit (what it is, size, location, serial, made, last service). Give an item its own **Test / refill due** date if it needs one sooner — the plan then shows as due on that date.",
          "When it's time, a manager taps **Create job**: a ticket with a visit is made for the technician. Or switch on **Make the job by itself** in the plan, and the job is made on the first reminder day. The technician does the visit as usual (timer, work done, signatures).",
          "**Signing the visit (or finishing a remote support visit) marks the plan done** by itself (the work done becomes the note). You can also tap **Mark done** — the technician or a manager — to tick what was serviced and add notes. It's kept in the **History**, and the next date is worked out: visits and equipment from the day done, renewals from the renewal date. A **Once only** plan ends.",
          "Marking a project **Completed** (project ⚙ Settings → Project status) offers **Set up maintenance**, with the customer and site filled in.",
        ],
        tip: "**Pause** a plan if the client stops for a while, and **Restart** it later. Technicians see all plans (useful on site), but only administrators and managers change them.",
      },
      {
        title: "Maintenance reminders, Home card and report",
        steps: [
          "Every morning the app sends reminders (in the app and to your phone): when a plan comes into its reminder days, the person it's given to is told — or the managers, if nobody has it.",
          "Overdue plans remind the person and the managers the day after, then once a week until done.",
          "Plans with **Date to confirm**: if a plan is still without a date after 14 days, the person it's given to (or the managers, if nobody has it) gets “Still needs a date” — then once a week until a date is set.",
          "Renewals with a **notice to cancel**: a reminder a week before the last day to cancel, and on the day.",
          "The **Maintenance due** card on Home shows what's due for you (managers also see everything overdue, and plans nobody has), plus how many plans **need a date**. Move or hide it with **Arrange** on Home.",
          "**Report** and **Settings** (tabs at the top of Aftersales) are for Aftersales managers, managers and administrators. Technicians see Tickets, Visits and Maintenance.",
          "**Maintenance** → **Report**: pick a month to see what was done, how much was on time, what's still open, how many plans are waiting for a date, and a count per person. Download it for Excel or print it.",
        ],
        tip: "Turn the reminders off in **Profile** → **Notifications** (Maintenance). Reminders go to Orion staff only — not to clients.",
      },
      {
        title: "Job visits: time it, write it up, get it signed",
        steps: [
          "Going to the customer? Open the ticket, tap **New visit** and choose **On site** (technicians, managers and administrators with Aftersales). Helping remotely instead? See **Remote support** below.",
          "Tap **On my way** when you leave and **Start job** when you arrive. **Pause** / **Resume** for a break or a supplier run, and **Finish** when you're done. The ticket goes to In progress (and to you, if nobody had it).",
          "Write the **Work done**, add the **Materials used** (type them: e.g. 25 m 2-core fire cable), and take **Before** and **After** photos.",
          "Tap **Finish and sign**. Show the summary to the customer: they type their name and sign with a finger, then you sign. If nobody can sign, tap **The customer isn't available to sign** and say why.",
          "**Sign and lock**: the visit can't be changed any more, the PDF **service report** is saved with the ticket (and in the client portal), and it's **emailed to the customer** from support@.",
        ],
        tip: "No signal on site? The timer, work done and materials are saved on the phone and sent when you're back online. Photos and signing need signal. A manager can **Reopen** a signed visit with a reason — signing again makes a new version.",
      },
      {
        title: "Remote support: log a phone call or remote session",
        steps: [
          "Open the ticket, tap **New visit** and choose **Remote support**.",
          "Under **How was it done?** pick **Phone call**, **Remote desktop**, **Email or WhatsApp** or **Other**, and add a reference if useful (e.g. the AnyDesk ID).",
          "Time it live: **Start timer** when the call or session begins, **Pause** / **Resume**, and **Stop timer** at the end. Or, if it's already done, tap **Add time afterwards** — choose the day, when it started, and how long it took (or the end time). You can **Remove** time you added by mistake.",
          "Write the **Work done**. Add materials if any (e.g. a licence), and screenshots if they help.",
          "Tap **Confirm & finish**. No signature is needed — type who confirmed it if you like (e.g. Ms Camilleri, on the phone). The **Remote support report** (PDF) is saved with the ticket and **emailed to the customer** — untick **Email the report** if you don't want to send it.",
        ],
        tip: "Remote time shows as **Remote** on the ticket, the report and in daily hours, separate from travel and on-site time. If the ticket is a maintenance job, finishing it marks the plan done — just like signing an on-site visit.",
      },
      {
        title: "Who can use Aftersales",
        steps: [
          "Aftersales is a separate module. You only see it if an administrator gave you access — then it's in the bottom bar on phones (after **+ Create**) and in the menu on computers.",
          "The red number on it counts open tickets **assigned to you**, plus open tickets **nobody has taken** yet.",
          "Your open tickets also show as **My tickets** at the top of **My Tasks** (and on Home) — overdue ones first.",
          "**Agents** handle tickets, customers and sites. **Managers** can also delete, and change the categories. Administrators are always managers.",
        ],
      },
      {
        title: "Give someone access",
        minRole: "admin",
        steps: [
          "Open **Admin** and tap **Modules**.",
          "Next to the person, choose **Agent** or **Manager** under Aftersales — or **No access** to take it away. It saves straight away.",
        ],
      },
      {
        title: "Open a ticket",
        steps: [
          "Open **Aftersales** and tap **New ticket** (or open a customer and tap New ticket there).",
          "Write a short **Subject**, choose or add the **Customer**, then the **Contact** and **Site** if you know them.",
          "Choose the **Category** and **Priority**, and who it's **Assigned to** (or leave it — the Aftersales managers are told about new tickets nobody has).",
          "Write what the customer reported and tap **Open ticket**. It gets a number like **OGT-1001**.",
        ],
        tip: "Emails to support@oriongroup.com.mt open tickets by themselves once Gmail is connected (Aftersales → Settings).",
      },
      {
        title: "How emails become tickets",
        steps: [
          "Every minute the app reads new emails in support@. A new subject opens a new ticket (OGT-…), and the customer gets an automatic reply with the ticket number.",
          "A new sender becomes a new customer with that email as a contact. If they belong to a company you already have, open the customer and add the email to the right company instead.",
          "Replies go onto the same ticket when the subject has the OGT number, when they're in the same email conversation, or when the same person writes again with the same subject on an open ticket.",
          "Only the new part of a reply is kept (not the old emails quoted underneath). Attachments are saved on the ticket. Out-of-office replies, bounces and newsletters are ignored.",
          "Each imported email gets the **Orion-Projects** label in Gmail. Nothing is deleted or moved there.",
        ],
      },
      {
        title: "Reply by email",
        steps: [
          "On the ticket, choose **Reply to customer**, write your answer and tap **Send**. It's emailed from support@ to the ticket's contact, in the same conversation, with your signature and any files you attach.",
          "Untick **Email it to…** to only save the reply on the ticket.",
          "If an email couldn't be sent, the reply turns red with the reason — tap **Try again**.",
        ],
        tip: "Change the automatic reply and the signature in Aftersales → Settings (managers).",
      },
      {
        title: "Tell the customer the ticket is closed",
        steps: [
          "When the job is done, set the ticket's **Status** to **Resolved**.",
          "The app asks **Email … that the ticket is closed** — it's ticked, and you see the email as the customer will get it. **You can change it** before sending — e.g. write “Dear Mr Borg” instead of the name from their email address. Tap **Resolve and email**.",
          "Tip: give the ticket's contact a proper name (e.g. **Mr Borg**) and it's used in every email. A name that's just their email address (e.g. mickman1980) isn't used — the email says **Dear customer** instead.",
          "The customer gets “Your ticket OGT-1234 … has been resolved and closed” from support@, in the same email conversation. The ticket's history shows **Closing email sent to …**.",
          "Untick it for tickets that don't need an email (e.g. ones you opened yourself) and tap **Resolve**.",
          "Replying with **Then: Resolved**? Tick **Also email … that the ticket is closed** — it's sent straight after your reply. The closing email shows underneath, and you can change it there too.",
          "If the customer replies, the ticket opens again. Resolve it again and they get a new closing email. When the ticket closes by itself after 7 days, no second email is sent.",
        ],
        tip: "Managers switch it off or change the wording in Aftersales → Settings → Email the customer when a ticket is resolved. It needs Gmail connected and a customer email on the ticket.",
      },
      {
        title: "The customer portal",
        steps: [
          "Customers open **orion-projects.vercel.app/portal**, enter their email address and get a sign-in link by email — no password. Only email addresses saved as **contacts** in Aftersales can sign in.",
          "They see their requests and the status (Received, Being handled, Waiting for you, Resolved), our replies and the photos and files — never internal notes.",
          "They can **reply**, **take or add photos and files**, and open a **New request** (choosing one of their sites). It arrives like an email: the ticket goes back to In progress and whoever has it is told.",
          "By default each contact sees only their own requests. On the customer's page, switch on **Everyone at … sees all its requests** to share them across the company.",
          "The automatic reply to new emails includes the portal's address ({portal}).",
        ],
        tip: "Customer portal accounts can never open the staff app. Messages from the portal are marked “via the portal” on the ticket.",
      },
      {
        title: "Connect the support@ Gmail (once)",
        minRole: "admin",
        steps: [
          "In **Google Cloud Console** (console.cloud.google.com), signed in with your Google Workspace administrator account, create a project called **Orion Projects**.",
          "Search for **Gmail API** and tap **Enable**.",
          "Open **Google Auth Platform** (OAuth consent screen) → **Get started**: app name **Orion Projects**, your support email, audience **Internal**, then **Create**.",
          "Go to **Clients** → **Create client** → **Web application**. Under **Authorized redirect URIs** add the address shown in Aftersales → Settings (it ends in /api/aftersales/gmail/callback). Tap **Create** and copy the **Client ID** and **Client secret**.",
          "In **Vercel** → the project → **Settings → Environment Variables**, add **GOOGLE_CLIENT_ID** and **GOOGLE_CLIENT_SECRET**, then redeploy.",
          "In the app, open **Aftersales → Settings**, tap **Connect Gmail**, sign in as **support@oriongroup.com.mt** and tap **Allow**.",
          "Run the every-minute snippet shown there in Supabase → SQL Editor (once).",
        ],
        tip: "The app can read, label and send emails in that mailbox — it never deletes anything. Disconnect any time in Aftersales → Settings.",
      },
      {
        title: "Work on a ticket",
        steps: [
          "The top shows the status, priority and — if the site has a warranty date — whether it's still under warranty.",
          "Change **Status**, **Priority**, **Assigned to**, **Category**, **Customer**, **Contact** or **Site** — each saves straight away. **Take it** gives the ticket to you.",
          "Below, write a **Reply to customer** (emailed from support@ when Gmail is connected), an **Internal note** (never shown to the customer) or **Customer said…** (e.g. what they told you on the phone). Attach photos or files, and choose **Then: Waiting for customer** or **Then: Resolved** to change the status at the same time.",
          "Everything that happens is listed in order, with small grey lines for changes like status and assignment.",
        ],
        tip: "Replying moves a New ticket to In progress. When the customer writes on a Waiting or Resolved ticket, it goes back to In progress.",
      },
      {
        title: "Find tickets",
        steps: [
          "Use the tabs: **Open**, **Mine**, **Unassigned**, **Waiting for customer**, **Resolved & closed** or **All**.",
          "Search by ticket number (e.g. 1024 or OGT-1024), subject, customer or site, and filter by category or priority.",
        ],
      },
      {
        title: "Response targets and alerts",
        steps: [
          "Every ticket has a time for the **first reply** and a time by which it should be **fixed**, from its priority — counted in working hours (Mon–Fri 08:00–17:00 Malta, not on public holidays).",
          "Defaults: **Urgent** reply within 1 h, fixed within 1 working day · **High** 4 h / 3 days · **Normal** 8 h / 5 days · **Low** 2 days / 10 days.",
          "The list and the ticket show **Reply due in 3 h** (amber when it's close) or **Overdue** in red. The **Overdue** tab lists them all.",
          "The clock stops while a ticket is **Waiting for customer** (or Resolved), and goes on when it comes back.",
          "**Visit booked?** When you agree a time with the customer, tap **Book a visit** on the ticket. The clock stops until the visit, and the list shows **📅 Visit Tue 29 Dec, 09:00** instead of a countdown — so a planned job isn't shown as overdue.",
          "After the visit the clock goes on, with at least **2 working days** to resolve the ticket. The morning after, if it's still open, the technicians on the visit and the person it's given to get “Visit on 29 Dec — is OGT-1010 done?”: resolve it, or book the next visit.",
          "At 75% of the time, whoever has the ticket gets a notification (the Aftersales managers, if nobody has it). When a target is missed, they and the managers are told.",
          "Saving a reply on the ticket counts as the first reply — even if it isn't emailed.",
          "Resolved tickets close by themselves after 7 days if the customer doesn't write back.",
        ],
        tip: "Managers change the targets, working hours, public holidays and when tickets close in Aftersales → Settings.",
      },
      {
        title: "See how quickly tickets are handled (Report)",
        steps: [
          "Open **Aftersales → Report** and choose the month.",
          "See how many tickets came in, and the share answered and fixed on time — overall, **by person** and **by category**.",
          "Tap **Excel** to download every ticket of that month with on time / late.",
        ],
      },
      {
        title: "Customers, contacts and sites",
        steps: [
          "Open **Clients & sites** (menu → People & clients, or CRM) — the one client list, also used for projects. A client doesn't need a project. Each row shows its **open tickets** (tap to see them in Tickets) and its **next visit**.",
          "Open a customer to see their **Projects**, and add **Contacts** (their email addresses are how emails will find them) and **Sites** — the buildings or installations you look after, with the handover date and **warranty end date**.",
          "**Original project:** on a site, pick the project we built or installed it in. Tickets for that site show it, so technicians can open its drawings, daily updates and photos. Only your team sees it.",
        ],
      },
      {
        title: "A flat or building is sold",
        steps: [
          "Open the customer who has it now (e.g. the developer), and on the site tap **Sold — new owner**.",
          "Add the new owner (name, and email or phone) or pick an existing customer, and the date. The site moves to them, keeping its original project and warranty dates.",
          "Tickets stay with whoever raised them: the developer doesn't see the new owner's tickets, and the new owner doesn't see earlier ones. With an email, the new owner can sign in to the customer portal.",
          "Most projects don't need this — a villa or office stays with the same customer from the project to aftersales.",
        ],
      },
    ],
  },
  {
    id: "offline",
    title: "Working without signal",
    icon: "WifiOff",
    summary: "What works on site when there's no connection, and the Sync Centre.",
    where: "Sync Centre (the cloud at the top, Profile, or the dark offline bar)",
    guides: [
      {
        title: "What works offline",
        steps: [
          "Pages you've opened before still open, showing what they had last time — including **Today**, your **Schedule** (today and tomorrow), **My Work** and **Time & Attendance**. A dark bar tells you you're offline.",
          "These can be done with no signal and send by themselves when it returns: **punches**, **visit** timer, work done and materials, **Daily updates** (with photos and files) and **material requests** (with photos).",
          "Changing tasks and sending chat messages need a connection. You'll see a clear message if it fails — just try again.",
        ],
      },
      {
        title: "Use the Sync Centre",
        steps: [
          "Tap the **cloud** at the top (it shows how many are waiting), the dark **offline bar**, or **Profile → Open Sync Centre**.",
          "Each item shows what it is, the project or ticket, when you saved it, how many tries, and when it tries again. Photos show their own progress (**Photos 2 of 5 sent**) — a big photo never holds up a punch.",
          "**Waiting** — it sends by itself. **Syncing** — sending now. **Failed — retry** — the server said no; read why, then tap **Retry**. **Needs attention** — the server already has something different (for example you're already punched in); nothing is changed for you.",
          "Tap **Sync now** to send straight away, **Retry all** after fixing a problem, or **Open** to see the record.",
          "**Remove** takes an unsent item off this device after you confirm. A punch can only be removed once it needs attention, and you type **remove** first — ask your manager to add it if it was real.",
        ],
        tip: "Sending again is always safe — nothing is ever saved twice. Items stay on the device if you close the app or sign out, and send the next time you're signed in here.",
      },
    ],
  },
  {
    id: "templates",
    title: "Templates",
    icon: "LayoutTemplate",
    summary: "Reusable starting points so you stop retyping the same projects, tasks, tickets, daily updates and material requests.",
    where: "Use template in each Create form · Search → Templates · Profile → Open Templates",
    guides: [
      {
        title: "Use a template",
        steps: [
          "In a Create form — **New task**, **New ticket**, **Daily update**, **Material request** or **New project** — tap **Use template**. On a project's board, the same button is next to **Add a task**.",
          "Pick one (search by name). You see exactly what it **fills in**, and what you **still choose** — the client and site, the project, the date, photos and people are never copied.",
          "Tap **Fill the form**. Nothing is created yet: check it, change anything, then press the normal **Create / Post / Send** button.",
          "Dates in templates are relative — “+3 days” or “next Monday” — and show as real dates in the form, worked out in Malta time. “Next Monday” on a Monday means a week later.",
          "If a template names someone you can't choose there (for example they aren't on that project), that field is left blank and the form tells you — choose someone yourself.",
        ],
        tip: "Daily update and Material request templates also work with no signal: the list saved on this device is used, and the update or request goes through the Sync Centre as usual.",
      },
      {
        title: "Make and look after templates",
        steps: [
          "Open **Templates** (Search, or Profile → Open Templates) and tap **New template**, or use **Save as template** on a task, ticket, your daily update, a material request or a project's Settings. You check what's kept before it's saved.",
          "**Just me** templates are private. **Everyone (company)** templates can be made and changed by managers and administrators (Aftersales managers for ticket templates); everyone who can create that kind of record can use them.",
          "Use **Preview** to see what a template fills, **Duplicate** to copy it (for example a company template into your own), **Rename**, **Edit**, and **Archive** when it's no longer wanted — it stops being offered, and things already made from it aren't changed. **Bring back** undoes it.",
          "Templates never hold customers, sites, contacts, projects, real dates, photos, files, comments, signatures or conversations.",
        ],
      },
    ],
  },
  {
    id: "admin",
    title: "Administration",
    icon: "ShieldCheck",
    summary: "Approving people, roles, invitations and settings.",
    minRole: "admin",
    where: "Admin",
    guides: [
      {
        title: "Approve a new person",
        steps: [
          "Open **Admin**. People who signed up are under **Waiting for approval**.",
          "Choose their **Role** (Administrator, Manager, Technician or Basic).",
          "Tap **Approve** — or **Decline**.",
        ],
      },
      {
        title: "Invite someone",
        steps: [
          "In **Admin** tap **Invite someone**.",
          "Enter their email and level, then tap **Send invite**.",
          "They get an email with a link to set their password — no approval needed.",
        ],
      },
      {
        title: "Change someone's role or deactivate them",
        steps: [
          "In **Admin**, find the person (use **Search people**).",
          "Change their **Role**, or tap **Deactivate** to block access straight away. **Reactivate** undoes it.",
        ],
      },
      {
        title: "Fill in or correct someone's name",
        steps: [
          "In **Admin**, find the person (use **Search people**). People without a name show their email and a **No name yet** tag.",
          "Tap the **pencil** next to their name.",
          "Type their **First name** and, if you like, their **Surname**, then tap **Save**.",
          "The name shows straight away everywhere — Home, Daily updates, tasks, chats and material requests.",
        ],
        tip: "They can still change their own name later in **Profile**.",
      },
      {
        title: "Send an important message people can't miss",
        minRole: "admin",
        steps: [
          "Open **Admin** and tap **Important messages**.",
          "Write a short **Title** and the **Message**.",
          "Choose who gets it: **By role** (e.g. Technician), **By project**, **Chosen people** or **Everyone**.",
          "Choose **If not read, send again** (e.g. every 2 hours). It's sent again only inside the default window (7am–5pm, for 3 days) — tap **Change for this message** to pick other times, weekdays only, or more days.",
          "Tap **Send important message**.",
          "They get a phone notification straight away (on Android and computers it stays on screen until tapped), and when they open the app the message covers the screen until they tap **I've read this**.",
          "Under **Sent messages**, see **3 of 8 read** — tap **Show who has read it** for names and times. Delete a message to stop it.",
        ],
        tip: "Repeat sends need the Supabase snippet from **Admin → Setup** (the same one as the daily reminder). People with notifications switched off still see the message when they next open the app.",
      },
      {
        title: "Put an announcement or reminder in the banner",
        minRole: "admin",
        steps: [
          "Open **Admin** and tap **Banner**.",
          "Write a short **Message** (up to 200 characters) and pick the **Type**: **Info** (blue), **Reminder** (amber) or **Urgent** (red).",
          "Choose **When tapped**: **Nothing** (information only), **Open a link** (a web address or a page in the app, e.g. /projects) or **Turn on notifications**. With **Turn on notifications**, tapping the banner switches them on for that phone (it asks **Allow**) and saves it — and people who already have notifications on don't see the message.",
          "Choose **How long it shows**: **Today only**, **3 days**, **1 week**, **2 weeks**, **Until a date and time**, **From – to** (to schedule it for later) or **Until I remove it**.",
          "Choose **Who sees it**: everyone, by level, people on chosen projects, or chosen people. Check the **Preview** and tap **Add to banner**.",
          "It shows at the top of every screen. With more than one message they take turns every 7 seconds — people can also swipe or tap the arrows. They can't close it.",
          "In the list you can change the order (arrows), **Edit**, **Pause**, **End now** or **Delete**. It disappears by itself when its time is up.",
        ],
        tip: "For something people must confirm they've read, use **Important messages** instead.",
      },
      {
        title: "Change when important messages are sent again",
        minRole: "admin",
        steps: [
          "Open **Admin → Settings** and find **Important messages: when to send again**.",
          "Choose **From** and **Until** (Malta time), **Keep sending for** (1–14 days) and whether it's **Weekdays only**. It saves straight away.",
          "This is the default for new messages. You can still change it for one message when you send it.",
          "The first notification always goes out the moment you send — only the repeats wait for this window.",
        ],
      },
      {
        title: "Find out who changed or deleted something (Audit log)",
        minRole: "admin",
        steps: [
          "Open **Admin** and tap **Audit log**.",
          "Every change is listed newest first, e.g. “Mark Borg deleted task ‘Partition walls’ · 14:32”.",
          "Type part of a **task name**, project or person in the search box, or filter by **project**, **person**, **what** (tasks, groups, material requests…) and **dates**.",
          "It records tasks (created, changed, people added/removed, deleted, restored), groups, projects, people on projects, general tasks, material requests, edited or deleted daily updates, deleted comments and changes to people's levels.",
        ],
        tip: "Each task also has a **History** section at the bottom of the task panel that anyone on the project can read.",
      },
      {
        title: "Bring back a deleted task (Recycle bin)",
        minRole: "admin",
        steps: [
          "Open **Admin → Audit log** and tap **Recycle bin**.",
          "Find the task — it shows who deleted it and when — and tap **Restore**.",
          "It goes back where it was with its checklist, comments, files and people (into the first group if its group was deleted too).",
        ],
        tip: "Deleted tasks stay in the recycle bin for 30 days. Tasks of a deleted project can't be restored this way.",
      },
      {
        title: "See who is (and isn't) using the app",
        minRole: "admin",
        steps: [
          "Open **Admin** and tap **Activity — who's using the app**.",
          "Everyone is listed with the least active first. **Last active** is when they last opened the app (only the time is kept, not what they looked at).",
          "Dots: 🟢 today · ⚪ in the last 2 days · 🟠 3–6 days ago · 🔴 a week or more, or never.",
          "Technicians also show their **Last daily update**. A bell with a line through it means phone notifications are off — they won't get reminders.",
          "Tap the boxes at the top, or use **Show**, to list only people not active this week, who never opened the app, or who have notifications off.",
        ],
        tip: "“Last active” starts counting from when this feature went live, so at first some people show “Never” until they next open the app.",
      },
      {
        title: "Set the daily update reminder time",
        minRole: "admin",
        steps: [
          "Open **Admin → Settings**.",
          "**Daily update reminder** is on by default. Pick the **Reminder time** (Malta time) — e.g. 16:30 (4:30 pm).",
          "On working days at that time, technicians on active projects who haven't posted yet get a phone notification. It arrives within 15 minutes of the time.",
          "**First time only:** in **Admin → Setup**, tap **Show the Supabase snippet**, copy it and run it once in Supabase → SQL Editor. A green tick shows when it's working.",
        ],
      },
      {
        title: "Settings and setup",
        steps: [
          "**Settings:** choose whether Basic users may write in chats.",
          "**Setup: notifications & daily job:** shows green ticks when phone notifications, emails and daily reminders are working. Tap **Generate keys for Vercel** the first time.",
        ],
      },
    ],
  },
  {
    id: "levels",
    title: "Who can do what",
    icon: "Users",
    summary: "The four roles. (Aftersales and Time & Attendance have their own module access, set in Admin → Modules.)",
    guides: [
      {
        title: "Roles",
        steps: [
          "**Administrator:** everything — people, settings, all projects, deleting anything.",
          "**Manager:** create projects and run the ones they're on — people, Gantt, exports, client links, daily reports — plus the management chat.",
          "**Technician:** projects they're added to — create and update tasks, daily updates and photos, project chats.",
          "**Basic:** read-only on the projects they're added to.",
        ],
        tip: "Your own role is shown in **Profile → Your role**. Ask an administrator if you need more access.",
      },
    ],
  },
];
