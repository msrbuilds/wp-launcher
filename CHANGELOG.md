# Changelog

All notable changes to WP Launcher are documented here.

## [2.7.2] - 2026-12-27

### Site access for owners and admins

Panel owners and admins can now see and manage every site in **Sites**, including sites that other users created before they joined. The same sites appear in Sync and the project site picker.

**Before upgrading, review who has the Admin role.** All existing and future admins can sign in to WordPress, edit files when File Manager is enabled, and delete sites across the panel. Members still manage only their own sites. Site ownership and expiration schedules stay unchanged.

The dashboard now counts site list requests separately for each signed-in user, so teammates behind the same proxy no longer share a polling limit. If the list fails to load, the dashboard shows an error and retries automatically.

### Upgrading

Use the panel’s update button, `wpl update`, or `bash scripts/update.sh`. Refresh **Sites** after updating. No database migration or WordPress image rebuild is required.

## [2.7.1] - 2026-12-26

### User invitations

When a proxy returns an HTML error page while sending or resending an invitation, the dashboard now shows the HTTP status and a suggested next step. For HTTP 502, it points admins to the panel’s email settings and API logs. The dashboard preserves specific API errors and treats empty or unrecognized replies as unconfirmed delivery.

### Upgrading

Use the panel’s update button, `wpl update`, or `bash scripts/update.sh`. This patch leaves SMTP settings unchanged. No database migration or WordPress image rebuild is required.

## [2.7.0] - 2026-12-26

### File Manager

Open **Sites → Tools → File Manager** to work with files on a running WordPress site you own. No host mount is required.

- Browse WordPress folders, jump to plugins, themes or uploads, filter and sort files, and preview images.
- Create and rename files and folders, drag in uploads, download files, or select several items to copy, move or delete.
- Edit PHP, CSS, JavaScript, HTML and JSON with syntax highlighting, find and replace, line wrapping and **Ctrl/⌘+S**. The editor warns about unsaved changes and rejects a save if the file changed on disk.

File Manager is enabled by default for panel owners and admins. You can turn it off in **Settings → Features**. Members cannot access it. The editor accepts UTF-8 text up to 2 MB. Uploads and downloads support up to 8 MB per file.

### Upgrading

Use the panel’s update button, `wpl update`, or `bash scripts/update.sh`. For manual deployments, rebuild and restart the API, dashboard and provisioner together. Existing WordPress sites can keep running. No WordPress image rebuild or manual database migration is required.

## [2.6.3] - 2026-12-08

### Fixed
- **Claude (and other MCP clients that identify with a metadata URL) can connect again.** Connecting stopped at *"This app is not recognised, or its registration could not be verified."* The panel pins its download of a client's metadata to the address it has already checked, so DNS cannot be rebound to an internal host. On Node 20 and later, that pinning answered Node's address lookup in the wrong form, and every download failed. It now answers correctly, still only with the checked address.
- When a client's metadata cannot be loaded, the reason is now written to the API log (escaped, so a hostile client ID cannot forge log lines) instead of being discarded.

### Upgrading
- Update as usual. API-only change: no image rebuild and no migration.

## [2.6.2] - 2026-11-21

### Fixed
- **The setup page explains itself** ([#15](https://github.com/msrbuilds/wp-launcher/issues/15)). *Create owner account* could look as if it did nothing:
  - **The button was disabled with no reason.** A list under it now names every unmet requirement: email, password length (counting down the characters still needed), strength, and the confirmation.
  - **Errors were unhelpful.** Each failure now says what to do: open the panel at the exact `PUBLIC_URL` when the request came from another address, sign in when setup has already run, wait out the rate limit, or check the `api` container. A non-JSON reply no longer shows a raw parse error.
  - **Plain HTTP gave no warning.** On a server install the sign-in cookie only works over HTTPS, so opening the page over plain HTTP now shows a warning before you submit.

### Upgrading
- Update as usual. Panel-only change: no image rebuild and no migration.

## [2.6.1] - 2026-11-21

### Security
- **Each site now gets its own heartbeat token instead of the install-wide secret** ([#13](https://github.com/msrbuilds/wp-launcher/issues/13)). The WordPress Productivity plugin posts heartbeats from the visitor's browser, so whatever credential a site holds can be read by its owner. A site token can only submit heartbeats, only for its own site, and only while that site is running. The server overwrites every field that says whose heartbeat it is, so a site can no longer file time under another site or project, pose as an editor, or get another machine's heartbeats dropped as duplicates. The install secret is now for your editor extensions only. No WordPress image rebuild is needed.

### Upgrading
- Update as usual. No WordPress image rebuild and no migration step: the new table is created on start.
- **Sites launched before this update still hold the install secret.** To cut them off, rotate the heartbeat secret (**Productivity → Cloud**) and paste the new one into your editor extensions. Older sites then stop reporting until relaunched; sites launched after this update are unaffected.

## [2.6.0] - 2026-11-21

### Security
- **The Productivity Monitor heartbeat secret no longer works as an admin credential** ([#13](https://github.com/msrbuilds/wp-launcher/issues/13)). The secret is install-wide and every site receives it, so any user who could launch a site could read it from their own wp-admin. Before this fix, sending it in `x-wpl-secret` was treated as admin across the whole `/api/productivity` API. That let a site owner read every user's stats and the cloud API key, point cloud sync at their own server, delete all productivity data, and rotate the secret to lock everyone out. Now the secret is accepted only for heartbeat ingestion and for the today's-total view that editor status bars read (`totalSeconds`, `heartbeatCount` and `goal`, with no breakdowns). Every other productivity route requires a signed-in owner or admin. Editor extensions need no change.
  - **If Productivity Monitor was enabled and anyone other than you could launch sites,** treat the cloud API key as exposed. Rotate it in your cloud account, check that **Productivity → Cloud** still points at your own URL, then rotate the heartbeat secret. Running sites keep the old secret until they are relaunched.
  - **Still open:** sites still receive the shared secret, so a site owner can submit heartbeats in your name. Replacing it with per-site tokens is planned.
- **Members could list every user's sites.** `GET /api/sites?all=true` returned every user's sites to any signed-in user. Only owners and admins now see other people's sites, and the blueprint filter applies within a member's own sites.
- **Site quotas could be exceeded by launching several sites at once.** The per-user, total and per-blueprint limits counted only running sites, not ones still being created. Limits now count both, and are checked again after the image check, just before the site is recorded.

### Added
- **AI agents (MCP).** Claude, ChatGPT and other MCP clients can now manage your sites and Mini CRM. Paste the URL from **Settings → AI agents** into the agent, sign in to your panel and tick what it may do. WP Launcher runs its own OAuth 2.1 server (PKCE, Client ID Metadata Documents and dynamic registration, rotating refresh tokens), so there is nothing else to set up. Off by default; owners and admins only. See [guides/mcp.md](guides/mcp.md).
- An agent works as the person who approved it: only their own sites and clients, and never more than the panel would allow them. It can send a draft invoice or cancel an unpaid one, but never mark one paid or review a payment proof.
- **Account → Connected AI agents** lists every authorised app with one-click revoke, and **Agent activity** shows every tool call for 90 days. The owner can see and revoke every staff member's agents.

### Changed
- The SSRF guard used by site sync now blocks every special-purpose address range (CGNAT, documentation, benchmarking, multicast, NAT64, 6to4, Teredo) and treats anything that is not an IP address as private.

### Fixed
- `wpl` ignored `docker-compose.override.yml`, because naming compose files with `-f` turns off Compose's automatic loading of it. All three versions of the CLI (`wpl.cmd`, bash `wpl` and the Node CLI) now include it.
- Cloud sync sends each heartbeat with a stable ID, so a retried batch is no longer counted twice.

### Upgrading
- **Update as usual:** `wpl update`, the panel's update button, or `bash scripts/update.sh`. New tables are created on start.
- **If Productivity Monitor was enabled and anyone other than you could launch sites,** follow the steps under Security above: rotate the cloud API key, check the cloud URL, then rotate the heartbeat secret.
- Nothing changes until you turn on **AI agents (MCP)** in **Settings → Features**. Optional: `MCP_ALLOWED_ORIGINS` in `.env` for browser-based MCP clients.

## [2.5.2] - 2026-10-30

### Fixed
- **Dokploy: the wildcard certificate is now actually issued.** Setting `ACME_DNS_PROVIDER` configured `*.BASE_DOMAIN` on Traefik's entrypoint, but each site's router carries its own TLS settings, and those override the entrypoint's. No router ever asked for the wildcard, so every launch still requested a certificate of its own, counting against Let's Encrypt's limit of 50 per domain per week. Sites now name the wildcard themselves whenever a DNS provider is set (`SITE_CERT_WILDCARD`, derived automatically). The first new launch issues it, and later launches reuse it.

### Changed
- [guides/dokploy-deployment.md](guides/dokploy-deployment.md) no longer claims the wildcard replaces existing per-site certificates. It also gains a section for hosts that accept only Cloudflare on ports 80/443. On such a host, DNS-only sites time out and TLS-ALPN-01 cannot issue certificates, so the `*` record must be Proxied and certificates must use DNS-01.

### Upgrading
- **Dokploy installs with `ACME_DNS_PROVIDER` set:** redeploy. Sites launched afterwards use the wildcard. Existing sites keep their own certificates, which keep renewing over DNS-01, so nothing needs relaunching.
- **Everything else:** no change, and nothing to do.

## [2.5.1] - 2026-10-10

### Security
- **New sites no longer default to `admin` / `admin`.** The site creation form now fills in a random 20-character password with a mix of letters, digits and symbols. Buttons beside the field generate a new one or copy it, and *Create Another* draws a fresh password, so sites launched back to back never share one. The username is still `admin` unless you change it.

### Fixed
- The VPS installer's *All versions* option builds PHP 7.4 as well as 8.3, 8.2 and 8.1, but its prompt and summary only listed the latter three. Both now list 7.4, and they point to **Settings → Images** for other versions, including 8.4 and 8.5.

### Upgrading
- Dashboard-only change: update as usual. There is nothing to migrate and no image to rebuild. Existing sites keep their current passwords.

## [2.5.0] - 2026-10-07

### Added
- **Mini CRM** — *Projects & Invoices* is renamed and grown into a small CRM for running client work from the panel. The feature flag and API prefix stay `projects`, so existing installs keep their setting. Records are scoped to the staff user who created them. See [guides/mini-crm.md](guides/mini-crm.md).
  - **Payment methods** — keep your bank details and payment instructions in one install-wide list, and choose which ones each invoice shows. An invoice only shows the methods attached to it, so adding a method later never changes an invoice already sent. Deactivate a method rather than delete it while invoices still use it.
  - **Project board** — a Kanban board on every project, shown beside its details. Drag cards between and within columns, and drag a column by its header grip to reorder it. Cards carry a description, due date, labels, and staff-only notes and file attachments. Each column has a *client-visible* toggle, off by default, so a forgotten toggle hides work instead of leaking an internal column.
  - **Client portal** (off by default; enable under Features) — invite a client's people from the client page. They sign in at `/portal` to see their projects (visible columns only), their invoices (never drafts or cancelled ones) and the payment details attached to each invoice. Portal sessions use their own token and cookie, and the panel refuses them outright.
  - **Payment proofs** — clients upload a receipt (PNG, JPEG, WebP or PDF, up to 5 MB) against an invoice. The invoice moves to *Awaiting verification*, never straight to *Paid*. Staff accept the proof, which records the payment, or reject it with a reason the client reads. Files are checked by their content, not their extension, and are only ever served to signed-in users.
  - **Client conversations** — one message thread per client, written from both the panel and the portal. A message can reference a project or an invoice.
  - **Notifications** — an in-app notification centre (the bell in the panel and portal headers), plus email that each person sets to *immediate*, *daily digest* (sent at 08:00) or *off*. Choosing *off* stops the email but still records the notification in the bell.
- **Shared database servers** — MySQL and MariaDB sites now get their own database and user on one shared, tuned server per engine. The server starts on demand and stops when its last site goes. Previously each site ran its own database container at about 500 MB; on a four-site host, memory use fell from about 1.2 GB to about 0.45 GB. Sites created before this keep their own database container until relaunched. Orphaned databases are reclaimed automatically.
- **Dokploy: self-contained TLS and site isolation** — WP Launcher's own Traefik now terminates TLS and owns certificate issuance. Dokploy's Traefik forwards `*.BASE_DOMAIN` to it untouched. Certificates are issued per site over TLS-ALPN-01, or as a wildcard when `ACME_DNS_PROVIDER` is set. Sites run on a private network and can no longer reach other apps on the Dokploy instance. See [guides/dokploy-deployment.md](guides/dokploy-deployment.md).
- **Rebuild a missing image from the launch error** — a launch whose WordPress image isn't built now fails immediately with a clear message, and offers a one-click rebuild for base images.
- **Snapshots** — restoring now asks for confirmation, and the snapshot most recently restored is badged.
- **Clear finished sites** — a *Clear* action on the Sites page removes failed and expired rows. The site log keeps its history.

### Security
- **Site database passwords are random.** They were derived from the public subdomain plus a timestamp, which was weak enough to brute-force from any container that could reach the database port. Existing sites keep their current credentials until relaunched.
- **Dokploy: Adminer now requires a login** (`ADMINER_AUTH_USERS`) and is off the shared Dokploy network. Before, it was publicly routed with no authentication, and its login form accepts any server address.
- **Dokploy: sites can no longer reach other apps on the instance** (see *Site isolation* above).

### Fixed
- Panel pages flashed "Sign in required" on every reload for signed-in users.
- Unrestricted sites on a production domain were labelled "Local Dev" in the admin bar.
- Deleting a blueprint that ships with WP Launcher didn't survive a redeploy that re-clones the code (as Dokploy does).
- Creating a blueprint failed when the code checkout was read-only.
- An image build with an empty build context now reports the real cause.
- Invoice numbers are now allocated across the whole install. They were counted separately for each user, so two users could produce the same number.
- The orphan watchdog can no longer remove a shared database server.
- `install-local.sh` and `scripts/local-setup.sh` now generate `SHARED_DB_ROOT_PASSWORD`, and `scripts/update.sh` adds it to existing installs that lack it.

### Upgrading
- **Update as usual** — `wpl update`, the panel's update button, or `bash scripts/update.sh`. `docker-compose.yml` now requires `SHARED_DB_ROOT_PASSWORD`, and the update script adds it to `.env` if missing. If you update by hand with `git pull` + `docker compose up`, add it to `.env` yourself first, or Compose will refuse to start.
- **Rebuild the WordPress base image** (Settings → Images, or `bash scripts/build-wp-image.sh`) to pick up the admin-bar badge fix. Existing sites keep their current behaviour until relaunched.
- **Dokploy** installs must set `ACME_EMAIL`, `BASE_DOMAIN_REGEX`, `ADMINER_AUTH_USERS` and `SHARED_DB_ROOT_PASSWORD`, and must relaunch sites created before this release. See *Upgrading from a release before self-contained TLS* in the Dokploy guide.
- New database tables are created automatically on first start. No manual migration is needed.

## [2.4.0] - 2026-08-13

### Added
- **Blueprint editing** — every blueprint now has an **Edit** action. The ID is locked while editing, and the card image and icon survive a save. Changes apply to sites launched afterwards.

### Security
- `GET /api/blueprints/:id?full=true` returned the unsanitized blueprint (Docker config, plugin lists, demo admin email) without authentication. It now requires an admin.

## [2.3.3] - 2026-08-13

### Fixed
- **Blueprint restriction toggles now govern the launched site.** *Disable File Modifications*, *Blocked Capabilities* and *Hidden Admin Menu Items* were saved but never applied. The blueprint is now authoritative. Its 7 toggles expand to 12 capabilities in coherent groups, and an absent setting fails closed to the full legacy lockdown. Rebuild the WordPress base image to apply.
- The blueprint editor's defaults omitted `export` and `import`.

## [2.3.2] - 2026-08-13

### Added
- **Dokploy deployment support** via `docker-compose.dokploy.yml`.
- Optional per-site certificate resolver (`CERT_RESOLVER`) and `TRAEFIK_NETWORK`.

### Fixed
- The setup page's password strength meter contradicted the 12-character submit rule.

## [2.3.1] - 2026-03-29

### Fixed
- **Push sync: connector plugin deactivated after sync** — WordPress object cache is stale after a raw SQL import; `active_plugins` was read from the in-memory cache (which still showed the connector as active) and never written back to the newly imported database. Fix: flush `alloptions`/`notoptions` cache groups immediately after import, then read and write `active_plugins` directly via `$wpdb` (bypassing cache entirely).
- **Push sync: API key reset after sync** — the connector's `wpl_connector_api_key` option was wiped by the DB import (local sites don't have it). Fix: save the key before import and restore it via direct SQL (`INSERT … ON DUPLICATE KEY UPDATE`) after import, with explicit cache invalidation.
- **WP Launcher Connector settings page** — redesigned with a branded header, clean labeled input fields (selectable text instead of `<code>` blocks), icon copy buttons with visual feedback, color-coded server requirements badges, and consistent card layout.

## [2.3.0] - 2026-03-28

### Security
- **SBP-001** — Fixed command injection in selective sync: `contentIds` now validated as positive integers at route boundary with defense-in-depth coercion at the interpolation point
- **SBP-002** — Fixed path traversal in product/template lookup: strict slug validation (`isSafeSlug`) rejects encoded `../` sequences in all read and delete paths
- **SBP-003** — Productivity Monitor now enforces local-mode-only access server-side via `requireLocalMode` middleware, preventing cross-user data exposure in agency mode
- **SBP-004** — Heartbeat ingestion now requires a per-install secret (generated on cloud link, passed to containers via `WP_HEARTBEAT_SECRET` env var). CORS restricted to known local origins, rate limited at 60 req/min
- **SBP-005** — Cloud sync now uses existing SSRF guards (`validateRemoteUrl` + `safeFetch`) for all outbound requests, blocking private IPs, DNS rebinding, and open redirects

### Changed
- Removed `localStorage` usage for cloud API key in Productivity page — form fields use React state only

## [2.2.0] - 2026-03-25

### Added
- **Direct File Access** — Site plugins and themes are now bind-mounted to a configurable host directory (`SITES_HOST_PATH`), allowing direct editing from VS Code, file managers, or any editor without Docker commands
  - Dashboard "Files" button copies the site's host path to clipboard
  - `wpl code <subdomain>` opens the site in VS Code
  - `wpl browse <subdomain>` opens in the system file manager
  - Hybrid storage: named Docker volumes for wp-content (fast runtime), host bind mounts only for `plugins/` and `themes/` (direct access without performance penalty)
  - Auto-configured by `install-local.sh` and `scripts/setup.sh`
- **Working with WordPress Files** guide (`guides/working-with-wordpress-files.md`)
- PHP config dropdowns now include 1 GB, 2 GB, and Unlimited options for memory, upload, and post max size
- Google Fonts (Poppins, Open Sans) now allowed in Content Security Policy

### Changed
- Container naming: `wp-demo-{subdomain}` renamed to `wp-site-{subdomain}` across all services, CLI, and docs
- Dashboard nginx now uses Docker DNS resolver (`127.0.0.11`) to re-resolve the API hostname dynamically — eliminates stale IP issues after API container recreation
- Subdomain reuse: deleted/expired/error site subdomains are freed immediately for reuse (renamed with `--deleted-{timestamp}` suffix)
- Auto-generated subdomains now retry on collision (up to 10 attempts)

### Performance
- **PHP OPcache tuning** — increased memory to 256 MB, max files to 20,000, enabled file override
- **JIT compilation** — allocated 128 MB JIT buffer (was 0/disabled), mode set to 1255 (function+tracing)
- **Realpath cache** — increased to 8 MB with 600s TTL, reducing filesystem stat calls
- Bind mount optimization: only `plugins/` and `themes/` are host-mounted (not full wp-content), avoiding Docker Desktop's slow file sharing for database, uploads, and cache files

### Fixed
- Sites failing to create due to UNIQUE constraint on subdomain colliding with expired/error records
- PHP config validation now accepts `0` (unlimited) and `-1` (unlimited memory) values
- Volume cleanup on site deletion now works correctly with hybrid bind mount + named volume setup

## [2.1.0] - 2026-03-24

### Added
- **Productivity Monitor** — WakaTime-like productivity tracking system for local mode
  - **WordPress MU-Plugin** — Auto-installed on every launched site, tracks all wp-admin activity (editing, customizer, media, plugins, themes, settings, WooCommerce) via `navigator.sendBeacon()`
  - **VS Code Extension** — Published to marketplace as `msrbuilds.wpl-productivity`, tracks coding time per language, project, and git branch with status bar display
  - **Dashboard Page** — WakaTime-style stats with 5 stat cards (today, goal, daily avg, best day, streak), daily activity chart, hourly activity, weekday averages, and 4 breakdown panels (projects, categories, editors, WP screens)
  - **Cloud Sync** — Heartbeats stored locally in SQLite, synced to cloud every 6 hours (or manual trigger). API key verification on connect. Reduces cloud load from real-time writes to batch syncs
  - **Integrations Panel** — Grid of 30 editor/tool cards with icons, showing available extensions (VS Code), built-in (WordPress), and coming soon integrations
  - **Feature Flag** — `productivityMonitor` (local mode only), toggleable in Features tab
- **Local Mode Update System** — Update check and one-click update UI now available in local mode (previously agency-only). System tab shows version check, update notification, log viewer, and manual SSH instructions
- New API endpoints: `/api/productivity/*` — heartbeat ingestion, stats (today, daily, hourly, weekday, screens, summary), goals, cloud config, sync
- New env vars injected into WordPress containers: `WP_LAUNCHER_API_URL`, `WP_SUBDOMAIN`

### Changed
- CSRF middleware now exempts `/api/productivity/heartbeats` (cross-origin from WP sites)
- Heartbeat endpoint sets `Cross-Origin-Resource-Policy: cross-origin` to override Helmet defaults
- Heartbeat endpoint accepts `text/plain` content type (for `sendBeacon` CORS compatibility)
- API port documented correctly as `3737` in CLAUDE.md

### Security
- Heartbeat ingestion requires cloud account to be linked (no anonymous tracking)
- Cloud API key verified against sync endpoint before saving connection config

## [2.0.0] - 2026-03-23

### Security
- **CSRF protection** — New middleware (`csrf.ts`) enforces Origin validation + `X-Requested-With: XMLHttpRequest` custom header on all state-changing requests. Blocks same-site CSRF from demo sites on sibling subdomains. All dashboard fetch calls migrated to `apiFetch()` wrapper.
- **Sync tenant isolation** — `remote_connections` and `sync_history` tables now include `user_id` column. All sync operations (connections, push/pull, history, previews, status) are scoped to the authenticated user. Admins retain global access.
- **SSRF protection** — New utility (`ssrf.ts`) validates remote sync URLs: protocol allowlist (HTTPS-only in production), DNS resolution with private IP blocking (loopback, RFC1918, link-local, cloud metadata), hostname blocklist, DNS rebinding defense, and redirect blocking. Applied to all outbound sync fetches via `safeFetch()`.
- **JWT removed from auth responses** — Login, verify, and set-password endpoints no longer return JWT tokens in JSON response bodies. Auth relies solely on `HttpOnly` cookies, eliminating JS-accessible token exposure.
- **SVG upload rejection** — Branding logo uploads no longer accept SVG files (XSS risk via embedded scripts). Allowed formats: PNG, JPEG, WebP, GIF only.
- **Upload file serving hardened** — `/api/uploads` and `/api/assets` now serve files with restrictive `Content-Security-Policy: default-src 'none'` header, neutralizing script execution in any uploaded content.
- **Upload filename sanitization** — Product/template image extensions validated against allowlist instead of trusting `file.originalname`. Plugin/theme filenames sanitized (non-alphanumeric stripped, extension validated).
- **Content Security Policy** — CSP headers added via Helmet (API), Traefik middleware, and nginx (dashboard): `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `frame-ancestors 'none'`, `form-action 'self'`.

### Added
- `packages/api/src/middleware/csrf.ts` — CSRF protection middleware
- `packages/api/src/utils/ssrf.ts` — SSRF validation and safe fetch utilities
- `packages/dashboard/src/utils/api.ts` — Frontend fetch wrapper with automatic CSRF headers
- `tests/test_security_fixes.py` — Runtime security test suite (22 tests covering all 6 fixes)
- `reports/security_fixes_implementation_report.md` — Detailed implementation report

### Changed
- **Database migration** — `remote_connections` and `sync_history` tables gain `user_id` column with index (auto-migrated, existing rows backfilled as admin-owned)
- **Sync service API** — All sync functions now require `userId` and `isAdmin` parameters for tenant isolation
- **`addConnection()` is now async** — performs SSRF validation with DNS resolution before storing

### Breaking Changes
- **Auth responses no longer include `token` field** — Frontend code relying on `data.token` from login/verify/set-password must use cookie-based auth instead. The `HttpOnly` cookie (`wpl_token`) is still set.
- **All state-changing API requests require CSRF headers** — Requests must include both `Origin` header (matching the dashboard origin) and `X-Requested-With: XMLHttpRequest`. API key auth (`X-Api-Key` header) is exempt. This affects custom scripts making cookie-authenticated requests.
- **SVG logo uploads no longer accepted** — Use PNG, JPEG, WebP, or GIF instead.

## [1.9.0] - 2026-03-22

### Added
- **Projects & Client Management** — Minimal CRM system for managing clients, projects, and invoices
  - **Clients** — CRUD with search, linked to projects and invoices
  - **Projects** — CRUD with status tracking (active/completed/on-hold/archived), link sites to projects
  - **Invoices** — Full invoice generation with auto-numbered invoices (INV-0001), line items, tax calculation, status workflow (draft→sent→paid), and print-friendly view via browser print
  - Print/PDF invoice layout with business branding, client details, line items table, and totals
  - Dashboard stats cards for Clients, Projects, and Invoices counts
  - Feature flag `projects` to enable/disable the entire feature
- **Database tables** — `clients`, `projects`, `project_sites`, `invoices` with proper indexes and foreign keys

### Changed
- **Sidebar navigation** — Reorganized into logical groups:
  - Dashboard / Sites / Templates
  - Bulk Launch / Logs / Sync
  - Clients / Projects / Invoices (when enabled)
  - Features / Branding / System
- Removed "New Site" and "New Template" from sidebar; added action buttons to Sites and Templates pages instead
- Added `+ New Site` button on Sites page header, `+ New Template/Product` button on Templates/Products page header

### Fixed
- **Form inputs** — Added standalone `.form-input` CSS class so inputs work consistently both inside and outside `.form-group` wrappers
- **Modal backgrounds** — Added white background, border-radius, and shadow to `.lp-modal-card` (was transparent)

## [1.8.0] - 2026-03-21

### Added
- **Site Sync (Push/Pull)** — Sync WordPress content between local WP Launcher sites and any remote WordPress site
  - **Push** — Upload local site's database and wp-content to a remote WordPress site
  - **Pull** — Download remote site's database and wp-content to a local site
  - **WP Launcher Connector plugin** — WordPress plugin for remote sites that exposes REST API endpoints for sync operations
  - Plugin downloadable directly from the Sync page in the dashboard
  - Remote connection management with API key authentication and connection testing
  - Pre-import URL search-replace to prevent broken URLs when syncing between different domains
  - Connector plugin self-preservation during push (skips overwriting itself and mu-plugins)
  - Sync history tracking with timestamps and error details
- **Feature toggle** — `siteSync` feature flag in admin Features tab (agency-only)

### Changed
- **CSS refactor** — Extracted all inline styles across 30+ dashboard components into proper CSS classes in `index.css`
  - All admin tabs (Overview, Analytics, Features, Branding, Bulk, System, Logs, Products, Sites, Users, Pagination)
  - All pages (LaunchPage, LocalLaunchPage, SitesListPage, LoginPage, VerifyPage, AccountPage, CreateProductPage, CreateTemplatePage, LocalDashboard)
  - All components (ErrorBoundary, ImageUpload, PluginRepeater, ThemeRepeater, AdminLayout, App)
  - Dynamic/conditional styles kept as inline where necessary
- **Features tab** — 2-column grid layout on desktop for feature modules
- **Site Extend** — Marked as agency-only feature

### Fixed
- Sync timestamp display using UTC-aware parsing (appends Z suffix for correct timezone handling)
- Docker dangling image cleanup integrated into cleanup service

## [1.7.1] - 2026-03-19

### Added
- **Public Sharing** — Share local WordPress sites publicly via three methods:
  - **Cloudflare Quick Tunnel** — Free public HTTPS URL (`*.trycloudflare.com`), no account needed
  - **ngrok** — Public URL via ngrok (requires free auth token)
  - **LAN** — Share on local network via IP address and auto-assigned port
- **Share Publicly** button in Tools dropdown with inline tunnel panel
- Tunnel status polling with auto-retry until URL is established
- Feature toggle for public sharing in admin Features tab
- Auto-cleanup of tunnel containers when sites are deleted or expire

### Security
- Tunnel containers are ephemeral, discovered via Docker labels (no DB state)
- Share endpoints require JWT auth with site ownership check
- Tunnel containers isolated on internal Docker network

## [1.7.0] - 2026-03-19

### Added
- **Database Manager (Adminer)** — Built-in Adminer container for managing MySQL/MariaDB databases directly from the dashboard
- **DB credentials modal** — Secure modal showing server, username, password, database with copy buttons and "Open Adminer" link
- **Adminer custom theme** — Styled to match WP Launcher admin panel (dark navy sidebar, orange accents, flat design)
- **Adminer feature toggle** — Enable/disable via admin Features tab; works in both local and agency modes
- **Local mode dashboard** — New dashboard home page with shortcut cards (Sites, New Site, New Template, Mailpit, Admin)
- **Local mode unified layout** — All pages wrapped in AdminLayout; sites list replaces admin Sites tab

### Changed
- **Local mode UI restructure** — Dashboard index shows shortcut cards instead of launch page; everything wrapped in admin sidebar layout
- **Admin sidebar** — Hidden logo/version section in agency mode (already in header); wider content area for sites table

### Security
- DB credentials only accessible via authenticated API endpoint with ownership check
- Adminer requires MySQL login — no auto-login; passwords never in URL
- DB containers isolated on internal Docker network, not exposed on host ports

## [1.6.1] - 2026-03-18

### Added
- **Local mode admin panel** — Full admin panel (Overview, Sites, Logs, Templates, Features, Branding, System) accessible in local mode with automatic admin auth
- **Tools dropdown** — Site action buttons (Clone, Template, Snapshots, PHP, Stats, Password, Export) consolidated into a dropdown menu in local mode table view
- **Site readiness indicator** — New sites show "Setting up..." spinner until WordPress is fully initialized, preventing premature access errors
- **Clone URL rewriting** — Cloned sites automatically get `wp search-replace` to update URLs from source to clone domain (supports both MySQL and SQLite)

### Fixed
- **Version display showing stale version** — Fixed Docker layer cache serving old `version.json`; added proper generation pipeline via `generate-version.sh` → `packages/api/version.json`
- **Admin panel inaccessible in local mode** — Admin routes were only mounted in agency mode; now available in both modes with JWT-based auth for local-user
- **Clone producing empty sites (MySQL)** — `mysqldump` failed silently due to MySQL 8.4 TLS enforcement; fixed with `--skip-ssl --no-tablespaces` flags
- **Clone wrong database engine** — Clone now inherits the source site's actual DB engine from the snapshot instead of the product config default
- **Clone race condition** — Restore now waits for the WordPress entrypoint to complete before overwriting wp-content
- **Features showing when disabled** — Changed `DEFAULT_FEATURES` to all `false` so features only appear when explicitly enabled
- **Password modal missing in local mode** — Modal was only rendered in agency mode return block; now included in local mode
- **Rate limiting in local mode** — All rate limiters bypassed in local mode for unrestricted development

### Changed
- **Admin panel adapted for local mode** — Hidden Users/Analytics tabs; filtered sites/logs/stats by local-user; renamed Product→Template throughout; agency-only features greyed out with "Agency only" badge; hidden update/SSH sections
- **Dockerfile** — Updated API Dockerfile to include `version.json` and expose port 3737

## [1.6.0] - 2026-03-18

### Added
- **Custom domain SSL fix** — Custom domains now use a dedicated HTTP challenge cert resolver, fixing SSL for domains not managed by Cloudflare
- **DNS recheck button** — Recheck DNS verification status for custom domains from the dashboard
- **Configurable API port** — `API_PORT` env variable to change the host port the API is exposed on (default: 3737)

### Fixed
- DNS verification showing "Pending" even when domain is correctly pointed (Cloudflare proxy masking base domain IPs)
- Traefik cert resolver mismatch for custom domains on VPS installations
- Detached HEAD state after failed update rollback

## [1.5.0] - 2026-03-16

### Added
- **Collaborative sites** — Share sites with other users via email, with role-based access (viewer/editor)
- Site sharing management UI on the Sites page

## [1.4.0] - 2026-03-14

### Added
- **Site health monitoring** — Real-time container CPU, memory, and network stats with color-coded dashboard
- **Scheduled site launch** — Schedule sites to launch automatically at a future date/time (up to 7 days)

## [1.3.0] - 2026-03-12

### Added
- **Site password protection** — Optional basic auth on frontend only, admin only, or entire site for private previews
- **Export site as ZIP** — Download wp-content + DB dump as tar.gz to migrate demo customizations
- **Webhook notifications** — HMAC-SHA256 signed HTTP POST on site.created/expired/deleted with admin UI for management

## [1.2.0] - 2026-03-10

### Added
- **Site extend** — Extend expiration time on running sites
- **Product categories** — Organize products into categories on the launch page
- **Activity logs** — Track site creation, deletion, and expiration events
- **Self-update** — One-click update from the admin dashboard with rollback support
- Custom domain support for sites (CNAME or A record)
- Site cloning and snapshot/restore
- Template export from existing sites

### Fixed
- Gitignore cleanup for generated files

## [1.1.0] - 2026-03-06

### Added
- **Role-based admin** — Admin/user roles with promote/demote CLI commands
- **Admin dashboard** — System stats, user management, site management, feature toggles
- **Version system** — `version.json` generation, version display in dashboard and CLI
- **Security hardening** — Constant-time API key comparison, rate limiting, input validation

### Fixed
- Executable permissions on shell scripts
- Product deletion checks

## [1.0.0] - 2026-02-28

### Added
- Initial release
- Docker-based WordPress site provisioning
- Two modes: Local (development) and Agency (demo hosting)
- SQLite, MySQL, and MariaDB database engine support
- PHP 8.1, 8.2, 8.3 version selection
- Per-site PHP configuration (live-updatable)
- Traefik reverse proxy with auto-discovery
- Product system with wordpress.org, URL, and local plugin sources
- JWT authentication with email verification
- Auto-cleanup of expired sites
- `wpl` CLI for managing services
- Mailpit integration for email testing
- One-click VPS installer with Let's Encrypt SSL
