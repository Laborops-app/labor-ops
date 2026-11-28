# LaborOps

Crew scheduling and time tracking for production and event companies. Multi-tenant SaaS.
This repository is a **monorepo**: the web app, the API and the server setup all live here and are versioned together.

```
apps/api      Node API (Fastify + PostgreSQL). Migrations in apps/api/migrations. Tests in apps/api/test.
apps/web      Web app (Next.js + React). Works on desktop and phones.
infra         Caddy (HTTPS) config and the Lightsail first-boot script.
docker-compose.yml   The whole stack on one server: Postgres, API, web, Caddy.
.github/workflows    CI (tests + build) and automatic deploy to the demo server.
```

## What it does

**Companies and people**
- Companies sign up and get a free trial; each company's data is isolated by PostgreSQL Row-Level Security (enforced by the database, not just app code).
- Roles: Admin, Labor Coordinator, HR, Crew, and Client (a customer's portal login). Only admins add admins and HR accounts. **HR** handles invoicing and payroll: pipeline, events (read-only) with their invoice, timesheets (view and export), payroll and reports; no scheduling. Field permissions: an *On-site Labor Coordinator* checks crew in and out and rates them for the whole event; *leads* (chosen per event, one lead role per department) do the same for their own team.
- Roles & rates (pay, day and bill rates), certificates with expiry, crew groups, trainings and an academy, crew reviews and star ratings.

**Scheduling**
- Events with one phase per day (pre-made from the event dates), shifts with headcount, minimum call (4 / 5 h), lead shifts linked to the crew shifts they lead. Moving an event moves its phases and shifts.
- **Auto-fill:** one button proposes the best available people for every open seat on an event (lists the position, stars, past work for the customer, fewest hours; never booked, on time off, missing a certificate, breaking rest rules or tagged Do not rehire), with the reasons. The coordinator unticks anyone and sends the offers; nothing goes out before that.
- **Event templates and quick start:** save a whole event (days, named groups, positions with times and people needed) as an event template, then start a new event from a template or a copy of a past event in the Add New Event window.
- **Fast position entry:** *Quick add* on each day takes a grid (Tab through, Enter adds a row) or typed text like "10 stagehands 8a-4p, 4 riggers 7a-3p". *Duplicate* repeats a position, *Copy day* copies a day's groups and positions to other days, and each role can carry default people needed and times (Roles & rates → Position defaults).
- **Honest staffing numbers:** events show confirmed, waiting, not sent and open seats separately; only people who said yes count as staffed. *Needs attention* on each event lists offers nobody has answered (with Remind, once an hour, by push and text), declines to replace and open seats starting within 3 days, with one-tap Replace and Fill that work on a phone.
- **Who's free?:** ask a crew group, everyone in a role or picked people which event days they can work; they answer per day on My shifts. *Book the free people* opens auto-fill with only them, on the days they said.
- **Build quietly:** pick crew (by hand, crew groups or auto-fill) without telling anyone; picks are kept as a plan and *Publish* sends every offer at once.
- Crew picker with type-ahead, star ratings, and people who are booked, unavailable or missing a certificate tucked away. Double-booking, rest and daily-hour rules need an override.
- Pipeline: when an event is moved to Completed, admins and HR get a "Ready to invoice" message (in-app and email). Once its invoice is sent (QuickBooks Online or the Desktop file), or when it is canceled, the event leaves the pipeline for the **Archive**, where it can be restored or booked again next year. Archived events are deleted automatically after 4 years (canceled ones after 2); admins can delete one sooner.
- Open shifts, swaps, availability, schedule and calendar views, customers, quotes (PDF) and a pipeline board, Rentman sync.
- **Rentman projects in the pipeline** (Integrations → Rentman → Pipeline, off by default): every 30 minutes and on each sync, new Rentman projects ending on or after a chosen date become events with their customer, venue and dates, in the column their Rentman status matches (read from the subprojects' status names: concept/inquiry → New, option → Quote, confirmed/prepped/returned → Confirmed; projects already canceled are skipped). Linked events follow each change of Rentman's status, forward or back (a project brought back from canceled returns to the board); a move made in LaborOps sticks until Rentman's status changes again, and the card is marked "out of step" with a link to the project in Rentman, since Rentman's API doesn't let other apps change a project's status. Opening the board checks Rentman (at most every few minutes); webhooks make it instant. Canceled in Rentman cancels the event only when nobody is booked, and new Rentman dates are copied only while the event has no days or shifts; otherwise admins and coordinators are told once. A deleted event is not created again. Pipeline cards show the Rentman project and status.
- **Crew & transport from Rentman** (event › Rentman panel): *Build* makes the event's days and shifts from the linked project's crew and transport functions: one phase per day named after that day's Rentman function groups, each Rentman group as a group inside the day, transport as "Driver (vehicle)" shifts in a Transport group, crew times from the planning period (a function over several days becomes one shift a day at the same times). Names match LaborOps roles automatically; others are listed under Integrations › Rentman › Role names to map once. After that the event stays in step every 30 minutes: new functions are added, and shifts nobody has staffed or edited are updated or removed (more seats on a staffed shift are fine); anything else is listed on the event to decide (use Rentman's version, which tells the crew, or keep ours), and coordinators are told once. Events pulled in from the pipeline are built automatically (an option on the pipeline setting).
- **Rentman quotes and quoted vs invoiced:** on an event linked to a Rentman project, the Invoice tab pulls the project's quotes in as read-only quotes (crew part only: one line per crew function on the financial documents, with Rentman's amount to the cent; fixed costs such as travel on their own line; equipment and transport totals kept for reference). Pull again after Rentman makes a new version. The Invoice tab compares the invoice with the event's quote (accepted, else newest; or one you pick), position by position: quoted and invoiced hours and dollars, difference and status (matches within $1 or 2%, over, under, not on the quote, not on the invoice). An invoice over the quote needs a second confirmation, for QuickBooks Online and the Desktop file alike, and each invoice records the quoted total it was checked against.
- **Rentman options** (Integrations › Rentman, each off until an admin turns it on):
  - *Webhooks*: a private per-company address to paste into Rentman (Configuration › Integrations › Webhooks) with Rentman's webhook token; every call is checked against Rentman's `Digest` signature, changes run a few seconds after the last call, and the 30-minute run stays on as a backup.
  - *Link crew*: Rentman's crew matched to LaborOps people by email, phone, then unique name; others linked by hand or added to LaborOps. LaborOps stays the master for profiles (Rentman's API can't create or edit crew).
  - *Rentman sets the rates*: Rentman's crew rates copied onto roles by name (price → bill rate, cost → pay rate; a flat first tier becomes the day rate) and locked on the Roles page while on. One way only: Rentman's API can't write rates. Overtime still follows LaborOps' labor rules.
  - *Quoted bill rates*: shifts built from Rentman bill at the function's quoted hourly rate.
  - *Send approved hours*: approved time on Rentman events becomes a time registration for the linked crew member within about two minutes, updated on edit and removed if unapproved or deleted. Rentman's API can't attach hours to the project or approve them, so they arrive pending with the event and role in the note.
  - *Send time off*: time off shows as "not available" in Rentman's planner and is removed there when deleted.
  - *On events*: Rentman invoices (Invoice tab and pipeline cards), project files for the crew on the event (never classified files; optionally one folder), site contacts for leads and on-site coordinators, vehicle and plate on driver shifts, and the equipment list for leads (matched to their department).

**Truck pack** (Truck pack page, and *Truck pack* in an event's ⋯ menu; admins and labor coordinators)
- Load plans for any unit in the company's fleet, edited under Truck pack › Trucks: **box units** (53' and 48' dry vans, 26' box truck: inside size, payload and E-track), **flatbeds** (53' and 48': deck size and the legal freight height) and **drop decks** (53' and 48' step decks: an upper deck at the nose with its own length and freight height). *Add standard trucks* puts back any of the seven starting units. Each plan keeps the truck size and shape it was packed for. On a drop deck a stack must sit wholly on the upper or the lower deck, within that deck's height.
- Case library with the standard road cases (eighth to double), CaseLabs 24×48 heights, truck-pack footprints, mixer and utility cases, **L-Acoustics on their chariots** (KS28 ×4/×3, K1, K1-SB, K2, K3, KARA II, L2, L2D), **L-Acoustics LA-RAK racks** (LA-RAK II AVB, LA-RAK III, LA-RAK), **Tomcat truss on carts** (12×12 light duty, 16×16 middle duty, 20.5×20.5 medium duty and 20.5×30 heavy duty on casters, pre-rig 26×30 and Nemesis), **Tyler GT truss** on its wheeled legs (GT 10'/8'/5', GT-V 10') and **8×4 and 4×4 stage decks**. Case types can carry a *max stack* (racks 3 high, GT 2 high). Companies add custom cases (size, weight, stackable or on a cart) and edit any size or weight; placeholder weights are marked ~ and approximate sizes *.
- **Departments** (Audio, Lighting, Video, Staging, Other, plus any the company adds): every case type has one, each stack on a plan can be moved to another, the library filters by department, the plan colors by department, a summary shows each department's cases, weight and where it sits, and *Keep departments together* makes Auto-pack and Optimize load one department at a time. The library has a search (every word matched against name, code, size, category and department) and groups that open and close.
- **Drag and drop** cases from the library onto the plan (with a preview that snaps to walls and neighbors, and drops onto a matching stack), drag them around on the floor, arrow keys to nudge, R to rotate, Delete to remove; **+** places a case automatically and stacks matching cases up to the ceiling (carts never stack). **Auto-pack** repacks everything, big footprints first and heavy gear toward the nose; anything that doesn't fit is listed. Undo and redo.
- Plan view, side view and a **3D view**; color by case or by weight. Weights per case, total against the payload limit, center of gravity (from the nose and side to side), front/rear split and weight per 4 ft row. Overlaps and out-of-bounds stacks are flagged.
- **Rotate 90°** from the toolbar on a selected case, the R key, the 3D view or the Selected case panel: it turns about its center, slides to the nearest clear spot if needed (or the first free spot), and is flagged if it can't sit turned anywhere. *Place new cases turned 90°* sets how dropped and + cases go in. **Lock in place** (L) keeps a stack where it is through Auto-pack and Optimize.
- **Optimize** tries 12 layouts (five orders × both orientations, plus row-by-row packing like a crew loads), squeezes each toward the nose, adds straps and bars, and keeps the one that fits the most cases in the least floor with the best side-to-side balance; a summary shows floor used, cases that don't fit and balance before and after, with Keep or Undo.
- **Straps and load bars**: each takes a band of floor across the truck (2" per bar, 1" per strap by default). Drag them onto the plan or press +, move them along the truck, or have them placed between rows automatically (a bar every 8 ft and a strap every 4 ft by default; every setting is saved with the plan). The editor shows the floor they take (length, sq ft, cu ft, % of the truck) and the gaps left inside the load; they're on the plan, side view, 3D view, load order and PDF.
- **Open decks**: straps go over the load and take no floor; load bars are for box units only. *Place FMCSA minimum tiedowns* puts at least the 49 CFR 393.110 count over every stack (1 if 5 ft or shorter and 1,100 lb or less, 2 up to 10 ft, then 1 per extra 10 ft), and the editor checks that the straps together are rated for half the cargo weight (strap WLL is a plan setting, 3,333 lb to start) and flags a stack whose strap rides on a taller stack beside it. Optional headboard.
- **E-track** on box units: up to three rail heights, vertical track every N ft and surface-mount depth (which narrows the floor), set per truck and per plan; straps hook into the rail nearest two thirds of the row height, and a strap in a unit with no E-track is flagged.
- **Road test**: *Hard brake*, *Hard acceleration* and *Sharp right turn* slide every stack that isn't held until it meets something that is (a stack, the nose or headboard, the step face, a load bar or anchored strap, a wall); in the 3D view moved stacks turn red and slide, and anything that leaves the deck falls off. A list says what moved and how far. A rule-of-thumb check, not an engineering calculation.
- **3D view you can move around**: drag to orbit, Shift-drag or Pan to slide, zoom, preset views (corner, from the doors, driver side, curb side, from the nose, top); walls between you and the load hide themselves.
- Saves automatically; if someone else saved the plan in the meantime, the editor says so and lets you load theirs or keep yours.
- **PDF load sheet**: summary, numbered plan, side view and weight per row on page one (with the upper deck, E-track and tiedowns drawn), then the load order (nose first) with tick boxes, each stack's department and tiedown count, a securement line, notes and sign-off lines.

**Time and pay**
- Crew clock in and out on their phone, with optional GPS geofence, or a coordinator checks them in on site.
- **Breaks and lunch:** while clocked in, *Break* asks "Break or lunch?". A break keeps the person on the clock (paid) until *End break*. Lunch clocks them out (unpaid); *Back from lunch* clocks them in again on the same shift, with the same location check, or *Done for the day* ends it. A push and text reminds them to clock back in after 45 minutes (Labor rules → Lunch reminder, 0 = off). Breaks need a signal.
- **Works offline:** with no signal, a clock-in/out is saved on the phone (with the time it was tapped, GPS accuracy and a random id) and sent automatically when there is signal again, by Background Sync on Android or when the app is next opened. The server accepts it once, keeps the phone's time (up to 12 hours old) and marks it *Offline* on the timesheet.
- Timesheets inside the scheduled hours are approved automatically; coordinators, admins and leads (during the shift + 2 h) can fix times, with the original kept.
- **Late and no-show alerts:** crew who haven't clocked in a few minutes after the start get a nudge, and coordinators and the event's leads are told; after a set time they are flagged as no-shows (cleared if they turn up). A clock-out forgotten for some hours is closed at the shift end and left for a manager to check. All three are set under Labor rules.
- Overtime (weekly, daily, per state), double time, night / Saturday / Sunday / holiday premiums, day rates and minimum calls, priced the same in estimates, payroll and reports.
- **Work-rule sets** (Labor rules page) for a union local or a client contract: overtime and double-time thresholds, premiums, a default minimum call, punch rounding, **meal penalties** (escalating dollar amounts), **turnaround** (hours inside the rest paid at a multiplier) and **cancellation pay** (a confirmed call cut at short notice is paid automatically; the coordinator can say not to). One set is the company default; a customer or an event can use another. Penalties and cancellation pay show on payroll and go to ADP (earnings code `PEN`), Gusto (Penalty Pay) and the detail CSV. Manual pay adjustments (bonus, reimbursement, correction) can be added and voided on the Payroll page.
- Payroll exports for ADP (RUN and Workforce Now, with rate codes per role), Gusto and QuickBooks, plus QuickBooks Online time activities.

**Reports**
- **Client portal** (`/client`, **not public yet**: off unless `CLIENT_PORTAL=true`; while off, client logins are refused, the portal settings are hidden and invoices never wait for a client sign-off): a customer's people sign in to see their events, the schedule, who's confirmed and who's on site (refreshing), approved timesheets and invoices; they **approve or question timesheets** and **request crew** (a pending event with open positions, and staff are told). They never see pay, phone numbers or anything outside their customer and its divisions. Logins are added on the customer's page, where a switch makes invoicing wait for the client's sign-off (a change to the time after sign-off needs a new one).
- Per event for any period: fill rate, scheduled vs worked hours, overtime and double time, labor cost (approved time, as paid), billed (accepted quote, or hours × billing rates), margin, labor budget vs actual, no-shows and late arrivals. CSV download.

**Messages and the app**
- In-app notifications, email (Amazon SES), text messages (Zernio or Podium) and browser push. Chat with files, groups and event channels.
- Installable web app (no native apps to maintain): an iPhone guide for *Add to Home Screen* (required there for notifications), an install button on Android, then a prompt to turn on alerts.
- Push messages use **Declarative Web Push** (shown by Safari even if the service worker isn't running) and set the app badge. For people with push on, the text message for the same alert is held back 10 minutes and only sent if the push wasn't opened (`SMS_ESCALATE_MIN`).
- Password-free sign-in for crew: a **one-time sign-in link** by email (and text, for people who agreed to texts), and **passkeys** (Face ID / fingerprint) added on the Profile page.

**Billing (Stripe)**
- Plans by active crew (labor coordinators and admins are free), each with a monthly text allowance; extra text packs are bought once and used after the allowance. Checkout, the Stripe customer portal and webhooks keep the plan in step.
- The Stripe secret key, webhook secret, plan limits, prices and Stripe price ids are entered on the Platform console → Billing (saved encrypted). **Never put Stripe keys in code, `.env` or a chat.** Until a key is saved, billing is off and no limits apply.
- Webhook endpoint: `https://<your domain>/api/billing/webhook` with the events `checkout.session.completed`, `customer.subscription.created/updated/deleted` and `invoice.payment_failed`.
- Companies that existed before billing were moved to the *Internal* plan (no limits); change a company's plan on the Platform console when it should start paying.

Not built yet: native mobile apps (not planned), MFA, refresh-token rotation, time-off requests.

## Run it on your own computer

Needs Node 22 and PostgreSQL 16.

```bash
createdb laborops
npm install
# API on :4000 (creates tables, adds demo data)
SEED_DEMO=true DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/laborops \
  npm run dev:api
# web on :3000 (in a second terminal)
npm run dev:web
```

Open http://localhost:3000. Demo sign-ins appear on the login page.

Tests (they need the same local Postgres): `npm test`

## How tenant isolation works

Every tenant-owned table has a `tenant_id`. The API connects as `laborops_app`, a database role that cannot bypass security policies.
Each request runs in a transaction that sets `app.tenant_id`; policies then only allow rows for that tenant.
Tests in `apps/api/test/api.test.ts` try to read and write across tenants and must fail.
Migrations run as the database owner; the API never does.

## Deploying (Lightsail)

See `infra/lightsail-launch.sh` and the workflow in `.github/workflows/ci.yml`.
On every push to `main`: tests run, then the code is copied to the server and `docker compose up -d --build` runs there.
Server secrets live only in `/opt/laborops/.env` on the server (generated on first boot, never committed).

Required GitHub repository secrets: `DEPLOY_HOST` (server IP), `DEPLOY_USER` (`ubuntu`), `DEPLOY_SSH_KEY` (private key).

Useful commands on the server (`cd /opt/laborops`):

```bash
docker compose ps                     # what is running
docker compose logs -f api            # API logs
docker compose exec api node dist/seed.js --reset   # rebuild the sample company (fresh dates)
```

## Known limits

- Session = one 12-hour login cookie. Short tokens with refresh rotation, MFA and lockout come next.
- `SEED_DEMO=true` keeps a sample company with demo sign-in buttons on the login page. Signup is always open (new companies start on a trial). Turn `SEED_DEMO` off on a server real customers use, once nobody relies on the demo accounts.
- Times are shown in the viewer's time zone; payroll and reports use the company's time zone.
- Offline clock-in needs the app to have been opened once with signal on that phone (to save the app and the shift list).

## File storage and backups (RustFS / S3)

Uploads go to S3-compatible object storage, one private bucket per kind of file (the API checks access and streams files):

| Bucket (default name) | Holds |
|---|---|
| `laborops-chat` | photos and files sent in chat |
| `laborops-documents` | certificate scans and academy certificate PDFs |
| `laborops-backups` | nightly `pg_dump` of the database (`postgres/…`) and a copy of every upload (`files/…`) |

Nothing to configure: `docker compose up` starts RustFS next to the app, generates its keys into a private volume the api can
read, creates the buckets and moves any files still in Postgres. Storage, bucket names, a separate backup server and the backup
schedule are changed on the **Platform** page (settings are saved encrypted in the database). `S3_*` / `BACKUP_S3_*` in `.env`
still work as a fallback when nothing is saved on the page.

## Website and public demo

- **laborops.app** is the public website: static pages in `infra/site` (home, `/subscribe` pricing, `/signup`), served by Caddy. New companies can't sign up yet (`SIGNUP_OPEN` is off in production; the app's sign-up page and API say so), so every "Try the demo" button opens a window with the demo sign-ins and a link to the demo.
- **demoapp.laborops.app** is the public demo. Caddy sends it to the **demo gate** (`infra/demo-gate`), a small always-on service that:
  - starts the demo stack (`demo-db`, `demo-api`, `demo-web`, compose profile `demo`) when someone opens it, showing a spinning logo and an estimated percentage while it boots (about 10–40 s);
  - seeds a big sample company (`DEMO_BIG`): 45 crew, a dozen customers, ~40 events with phases, shifts, approved time, ratings, quotes, invoices and an archive, plus Admin, HR, Labor Coordinator and Crew sign-ins (password `LaborOps-Demo-1`);
  - shows a countdown banner in the app and wipes and restarts the demo every 2 hours (the demo database lives in memory);
  - shuts the demo down after an hour with nobody using it.
  The demo never sends email or texts and has its own database and secrets. The gate controls Docker through the Docker socket, so it only runs those fixed commands for the three demo services.
- DNS: `laborops.app`, `www.laborops.app` and `demoapp.laborops.app` point at the server (DNS only, so Caddy can get certificates). Change the names with `SITE_DOMAIN` and `DEMO_DOMAIN` in `.env`.

## Platform console

The platform console runs on its own address (`PLATFORM_DOMAIN`, default `sysadmin.laborops.app`; point its DNS at the same
server). It is for the people who run LaborOps itself and has its own accounts, separate from every company: a SaaS dashboard
(growth, usage, health), every company (plan, notes, suspend / lift), storage, backups, platform admins and an activity log.
The company app does not serve it, and `/platform` on the main address redirects there.

Create the first platform admin on the server; it prints a one-time link (valid 72 hours) to choose a name and password:

```
docker compose exec api node dist/platformCli.js invite you@example.com
```

Add more admins from the console. The same command (or "New link" in the console) resets a forgotten password.

Restore (on the server):

```
docker compose exec api node dist/restore.js list
docker compose exec api node dist/restore.js database latest   # replaces the current data
docker compose exec api node dist/restore.js files             # copies uploads back into their buckets
docker compose restart api
```
