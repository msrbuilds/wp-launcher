<div align="center">

# WP Launcher

<img width="128" height="128" alt="logo-square" src="https://github.com/user-attachments/assets/e095da03-fa2e-4484-8f8b-6d4a984f4e5b" />

[![Version](https://img.shields.io/badge/version-2.7.2-blue)](https://github.com/msrbuilds/wp-launcher/releases)
[![License](https://img.shields.io/badge/license-MIT-green)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D20-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/Docker-required-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![WordPress](https://img.shields.io/badge/WordPress-6.9-21759B?logo=wordpress&logoColor=white)](https://wordpress.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen)](https://github.com/msrbuilds/wp-launcher/pulls)

[Website](https://wplauncher.msrbuilds.com) &middot; [Documentation](https://wplauncher.msrbuilds.com/docs/) &middot; [Get in Touch](https://msrbuilds.com/lets-talk/) &middot; [Report a Bug](https://github.com/msrbuilds/wp-launcher/issues)

</div>

Docker-based WordPress development and publishing platform for local development and hosted demos. The current application uses one authenticated panel: setup creates an owner, and panel settings, role-scoped features, quotas, and per-site restrictions determine behavior. `APP_MODE` is a legacy migration input, not a runtime authentication switch.

Deployment use cases:

- **Local Mode** — Full-featured local WordPress development tool (like Local by Flywheel / Laragon) with multi-PHP, multi-DB support, and a `wpl` CLI
- **Agency Mode** — Demo hosting platform that spins up temporary WordPress sites pre-loaded with your plugins/themes, auto-deleted after expiration

Each site runs in its own Docker container with a choice of SQLite, MySQL, or MariaDB, routed through Traefik with automatic subdomain assignment. MySQL and MariaDB sites each get their own database and user on one shared, tuned server per engine.

## How It Works

```
User clicks "Launch Demo"
  → API creates a Docker container with your product pre-installed
  → Traefik auto-routes a unique subdomain to the container
  → WordPress auto-installs via entrypoint script
  → User gets a working WordPress site in ~10 seconds
  → Site auto-deletes after expiration (default: 1 hour)
```

## Features

- **Instant provisioning** — Pre-built Docker images with plugins baked in (~10s launch time)
- **Container isolation** — Each site is a separate container. MySQL/MariaDB sites get their own database and user on a shared server that starts on demand, instead of a ~500 MB database container per site
- **3 database engines** — SQLite (fastest), MySQL 8.4, or MariaDB 11 per site
- **3 PHP versions** — PHP 8.1, 8.2, or 8.3 selectable per site
- **Per-site PHP config** — Tune memory_limit, upload size, execution time, and toggle extensions (Redis, Xdebug, etc.) per site — live, no restart needed
- **`wpl` CLI** — Global command to start/stop services, manage sites, run WP-CLI, and more
- **Persistent data** — Local mode sites survive container restarts via Docker volumes
- **Auto-cleanup** — Agency mode sites auto-expire and get removed
- **One-click admin login** — Auto-login URLs for instant WP admin access
- **Email testing** — Built-in Mailpit catches all outgoing emails locally
- **Multi-product** — Host demos for multiple products from a single installation
- **Wildcard subdomains** — Each site gets a unique URL like `coral-sunset-7x3k.localhost`
- **Site password protection** — Optional basic auth on frontend only, admin only, or entire site for private previews
- **Export site as ZIP** — Download wp-content + DB dump as tar.gz to migrate demo customizations
- **Webhook notifications** — HMAC-SHA256 signed HTTP POST on site.created/expired/deleted with admin UI for management
- **Site Health Monitoring** — Real-time container CPU, memory, network stats with color-coded dashboard
- **Scheduled Site Launch** — Schedule sites to launch automatically at a future time (up to 7 days)
- **Modern dashboard** — React SPA with real-time provisioning progress
- **Mini CRM** — Clients, projects with a Kanban board, invoices with per-invoice payment methods, payment-proof review, one conversation thread per client, and email notifications (immediate, daily digest, or off) with an in-app notification centre
- **Client portal** — Optional sign-in at `/portal` where clients see their projects, invoices and payment details, upload payment proofs, and message you ([guide](guides/mini-crm.md))
- **Snapshots & image builder** — Snapshot and restore sites, and build PHP × WordPress base images from the panel
- **Dokploy support** — Deploy as a Dokploy Compose service with its own TLS and sites isolated on a private network ([guide](guides/dokploy-deployment.md))

## Architecture

| Component | Technology |
|---|---|
| Management API | Node.js + Express + TypeScript |
| Management DB | SQLite (better-sqlite3) |
| WordPress DB | SQLite, MySQL 8.4, or MariaDB 11 (per product) |
| Reverse Proxy | Traefik v3 (auto-discovery via Docker labels) |
| Dashboard | React + Vite + TypeScript |
| Container Base | wordpress:6.9 (PHP 8.1 / 8.2 / 8.3) |

## Installation

### Local Mode (WordPress Development Environment)

![browser-screens-local](https://github.com/user-attachments/assets/de61627c-c169-4e27-b1c7-84d7974ef52e)

Use WP Launcher as a local WordPress development tool — like Local by Flywheel or Laragon, but Docker-based with multi-PHP support.

```bash
git clone https://github.com/msrbuilds/wp-launcher.git
cd wp-launcher
bash install-local.sh
```

That's it. The installer will:
1. Check for Docker & Docker Compose
2. Generate `.env` with local mode defaults
3. Build WordPress images for PHP 8.1, 8.2, and 8.3
4. Install the `wpl` CLI command globally
5. Start all services
6. Open **http://localhost** in your browser

**What you get:**
- First-run owner setup and authenticated access; quotas and WordPress restrictions are configurable in the panel
- Choose PHP version (8.1 / 8.2 / 8.3), database engine (MySQL / MariaDB / SQLite), and admin credentials per site
- Sites at `http://{subdomain}.localhost` (works in Chrome, Firefox, Edge — no hosts file needed)
- Persistent site data via Docker volumes (survives restarts)
- Built-in email testing via Mailpit at `http://localhost:8025`
- Global `wpl` CLI command (see [CLI Reference](#cli-reference) below)

### Agency Mode (Demo Hosting Platform)

![browser-screens-agencyl](https://github.com/user-attachments/assets/0f509623-7d02-47da-a059-dc6b899de168)


Host temporary WordPress demo sites for your products — with auth, site limits, auto-expiration, and admin restrictions.

#### Quick Setup (VPS)

Run the one-click installer on a fresh Ubuntu VPS:

```bash
curl -sSL https://scripts.msrbuilds.com/wplauncher/install.sh | bash
```

This will:
1. Install Docker & Docker Compose
2. Clone the repository
3. Prompt for your domain, email, and SMTP settings
4. Generate secure secrets
5. Configure Traefik with automatic Let's Encrypt SSL
6. Build all Docker images
7. Start all services

For a detailed step-by-step guide, see [guides/vps-deployment.md](guides/vps-deployment.md).

#### Manual Setup

**Prerequisites:** [Docker Desktop](https://www.docker.com/products/docker-desktop/), Node.js 22 (the supported major for the native SQLite dependency), Git Bash (Windows) or any Unix shell.

```bash
git clone https://github.com/msrbuilds/wp-launcher.git
cd wp-launcher
cp .env.example .env
# Edit .env with your settings (see Configuration section)
```

Build the WordPress images:

```bash
bash scripts/build-wp-image.sh
```

Add your first product — create `products/my-product.json`:

```json
{
  "id": "my-product",
  "name": "My Awesome Plugin",
  "plugins": {
    "preinstall": [
      { "source": "wordpress.org", "slug": "my-plugin", "activate": true }
    ],
    "remove": ["hello", "akismet"]
  },
  "demo": {
    "default_expiration": "1h",
    "max_concurrent_sites": 5,
    "admin_user": "demo",
    "landing_page": "/wp-admin/admin.php?page=my-plugin"
  },
  "restrictions": {
    "disable_file_mods": true,
    "blocked_capabilities": [
      "install_plugins", "install_themes",
      "edit_plugins", "edit_themes", "update_core"
    ]
  },
  "database": "sqlite",
  "docker": {
    "image": "wp-launcher/my-product:latest"
  },
  "branding": {
    "banner_text": "Demo site — expires in {time_remaining}.",
    "description": "Try My Awesome Plugin in a live WordPress environment."
  }
}
```

Build the product image and start:

```bash
bash scripts/build-wp-image.sh my-product
docker compose up -d
```

Visit **http://localhost** — the dashboard is ready.

## Configuration

### Environment Variables (`.env`)

| Variable | Description | Default |
|---|---|---|
| `APP_MODE` | Legacy input used once when migrating panel defaults; does not disable authentication | `agency` |
| `BASE_DOMAIN` | Your domain (subdomains will be `*.BASE_DOMAIN`) | `localhost` |
| `NODE_ENV` | `development` or `production` | `development` |
| `API_KEY` | Admin API key (bypasses rate limits, site limits, ownership checks) | (required) |
| `JWT_SECRET` | Secret for user JWT tokens | (required) |
| `PUBLIC_URL` | Public URL for email verification links | `http://localhost` |
| `SMTP_HOST` | SMTP server for verification emails | `mailpit` |
| `SMTP_PORT` | SMTP port | `1025` |
| `SMTP_USER` | SMTP username | — |
| `SMTP_PASS` | SMTP password | — |
| `SMTP_FROM` | Sender address for emails | — |
| `EMAIL_PROVIDER` | `smtp` or `brevo` (HTTP API, bypasses SMTP port blocks) | `smtp` |
| `BREVO_API_KEY` | Brevo API key (when `EMAIL_PROVIDER=brevo`) | — |
| `WP_IMAGE` | Default WordPress image | `wp-launcher/wordpress:latest` |
| `MAX_SITES_PER_USER` | Max active sites per user (0 = unlimited) | `3` |
| `MAX_TOTAL_SITES` | Max total active sites across all users (0 = unlimited) | `50` |
| `CONTAINER_MEMORY` | Per-container memory limit in bytes | `268435456` (256MB) |
| `CONTAINER_CPU` | Per-container CPU limit | `0.5` |
| `PRODUCT_ASSETS_PATH` | Absolute host path to `product-assets/` dir (required for local plugins) | — |
| `SITES_HOST_PATH` | Absolute host path to `sites/` dir — enables direct file access to wp-content | — |
| `PROVISIONER_INTERNAL_KEY` | Shared secret for API ↔ provisioner communication | (required) |
| `SHARED_DB_ROOT_PASSWORD` | Root password for the shared MySQL/MariaDB servers. Fixed in the engine's volume on first start — changing it later does not change the running server | (required; generated by the installers, added by `scripts/update.sh`) |
| `JWT_EXPIRES_IN` | JWT token expiry duration | `7d` |
| `CARD_LAYOUT` | Dashboard card layout: `full` or `compact` | `full` |
| `API_PORT` | Host port the API is exposed on (internal container port is always `3737`) | `3737` |
| `CUSTOM_DOMAIN_CERT_RESOLVER` | Cert resolver for custom domains. Leave empty when using Cloudflare proxy (Cloudflare handles SSL). Set to `httpchallenge` for direct DNS (no proxy) to get real Let's Encrypt certs | `` (empty) |
| `CORS_ALLOWED_ORIGINS` | Comma-separated allowed CORS origins | — |
| `SMTP_SECURE` | Use TLS for SMTP (`true` / `false`) | `false` |
| `ACME_EMAIL` | Email for Let's Encrypt certificate notifications | — |
| `CF_API_EMAIL` | Cloudflare API email (for DNS-01 wildcard certs) | — |
| `CF_DNS_API_TOKEN` | Cloudflare DNS API token (for DNS-01 wildcard certs) | — |

### Product Config Reference

Each JSON file in `products/` defines a demo product. The filename must match the `id` field (e.g., `my-product.json` → `"id": "my-product"`).

| Field | Description |
|---|---|
| `id` | Unique identifier (must match filename) |
| `name` | Display name on the dashboard |
| `plugins.preinstall` | Array of plugins to install (see Plugin Sources) |
| `plugins.remove` | Plugin slugs to remove from default WP install |
| `themes.install` | Array of themes to install |
| `demo.default_expiration` | How long demos last (`1h`, `2h`, `24h`) |
| `demo.max_concurrent_sites` | Max active demos for this product |
| `demo.admin_user` | Demo admin username (password is auto-generated) |
| `demo.landing_page` | Redirect path after WP login |
| `restrictions.disable_file_mods` | Block plugin/theme installs |
| `restrictions.blocked_capabilities` | WP capabilities to remove |
| `database` | `"sqlite"` (default), `"mysql"`, or `"mariadb"` — use MySQL/MariaDB for plugins that require it |
| `docker.image` | Docker image tag (set after building) |
| `branding.banner_text` | Banner shown in wp-admin (`{time_remaining}` placeholder) |
| `branding.description` | Card description on the dashboard |
| `branding.image_url` | Product card image URL |

### Plugin Sources

Three ways to include plugins:

```json
{
  "plugins": {
    "preinstall": [
      { "source": "wordpress.org", "slug": "contact-form-7", "activate": true },
      { "source": "url", "url": "https://example.com/pro-plugin.zip", "activate": true },
      { "source": "local", "path": "product-assets/my-product/plugins/my-plugin.zip", "activate": true }
    ]
  }
}
```

| Source | Description |
|---|---|
| `wordpress.org` | Downloaded from the WP plugin directory by slug |
| `url` | Downloaded from any URL (must be a .zip) |
| `local` | Copied from `product-assets/` directory (path relative to project root, must be a .zip) |

### PHP Configuration

Each site supports per-site PHP settings, configurable at creation time and live-updatable from the Sites dashboard (PHP button).

**Configurable settings:** `memory_limit`, `upload_max_filesize`, `post_max_size`, `max_execution_time`, `max_input_vars`, `display_errors`

**Optional extensions** (pre-installed in the Docker image, disabled by default):

| Extension | Description |
|---|---|
| `redis` | Redis object cache |
| `xdebug` | Step debugger (auto-configures for `host.docker.internal:9003`) |
| `sockets` | Socket functions |
| `calendar` | Calendar conversion functions |
| `pcntl` | Process control |
| `ldap` | LDAP directory access |
| `gettext` | GNU gettext internationalization |

PHP settings are written to `/usr/local/etc/php/conf.d/99-wp-launcher.ini` inside the container and applied via Apache graceful reload — no container restart required.

### Panel Policy and Deployment Presets

Local and agency are deployment presets, not separate authentication paths. Changing `APP_MODE` after migration does not change the saved policy.

| Behavior | Current control |
|---|---|
| Authentication | First-run owner setup, then authenticated panel access on every deployment |
| Registration and demos | Opt-in public registration and demo portal settings |
| Site limits | Per-role and global quotas in panel settings; zero means unlimited |
| Features | Separate owner/admin and member feature grants |
| WordPress restrictions | Blueprint restrictions, with the panel default used when unspecified |
| Site expiration | Per-launch choice or blueprint default; `never` creates a permanent site |
| Storage | Named wp-content volumes when resource limits are disabled; resource-limited sites retain the legacy container-storage behavior |

## Adding a Product (While Running)

```bash
# 1. Create/edit the product JSON in products/
# 2. Build the Docker image and restart the API:
bash scripts/build-wp-image.sh my-product && docker compose restart api
```

The new product appears on the dashboard immediately.

## Working with WordPress Files

### Dashboard File Manager

Open **Sites → Tools → File Manager** on any running site in the panel. This tool is enabled by default for panel owners and admins and can be switched off in **Settings → Features**. It works without a host mount.

Browse the WordPress root, filter and sort each folder, or jump to plugins, themes and uploads. Use the row menu to rename or download an item. Select multiple items to cut, copy or delete them. Navigate to a destination and choose **Paste here**. You can also drop files into the current folder.

Open a UTF-8 text file to edit it. Use **Ctrl/⌘+F** to search and **Ctrl/⌘+S** to save. Changes apply immediately. If another editor changed the file, download your draft before reopening it. Deletion is permanent, so consider taking a snapshot first.

The editor accepts text up to 2 MB. Uploads and downloads are limited to 8 MB per file, copies to 8 MB per tree, and listings and recursive operations to 5,000 items. Links and the live SQLite directory are protected. Changes outside persistent volumes can disappear when the container is replaced.

### Local file access

In **local mode**, each site's `wp-content` directory is bind-mounted to your host at `sites/{subdomain}/wp-content/`. Edit plugins, themes, and files directly — no Docker commands needed.

### Open in VS Code

```bash
# From the CLI
wpl code <subdomain>

# Or open manually
code sites/coral-sunset-7x3k/wp-content/plugins/my-plugin
```

The dashboard also has **VS Code** and **Copy Path** buttons on each site card.

### Open in the desktop file manager

```bash
wpl browse <subdomain>
```

### Setup

The `install-local.sh` installer configures this automatically. For existing installations, add to `.env`:

```
SITES_HOST_PATH=/absolute/path/to/wp-launcher/sites
```

Then rebuild: `docker compose up -d --build api provisioner`

### wp-cli & Shell Access

```bash
wpl wp <subdomain> plugin list      # Run WP-CLI
wpl shell <subdomain>               # Bash into container
```

For more methods and tips, see [Working with WordPress Files Guide](guides/working-with-wordpress-files.md).

## Development

Install the root dependencies with `npm ci`, then run `npm ci --prefix packages/provisioner` and `npm ci --prefix packages/cli`. `npm test` runs API, dashboard, provisioner, and CLI regressions using temporary data/configuration directories. `npm run build` builds all four application packages. CI runs both checks on pushes and pull requests.

The dashboard shows panel owners and admins all sites and lets them manage sites created by other users. Members can manage only their own sites. The authenticated REST endpoint `GET /api/sites` defaults to the caller’s sites. Owners, admins and API-key callers can request the panel-wide list with `?all=true`. The CLI reads `API_KEY` and `API_PORT` from the environment or installation `.env`, with `data/secrets.json` as the generated-key fallback.

Selective synchronization supports posts/pages only. Requests containing any file selection are rejected before creating a sync job or modifying content. Use full sync to transfer files.

### Run the dashboard with hot reload

```bash
# Stop the dashboard container
docker compose stop dashboard

# Start Vite dev server (proxies API calls to the Docker API)
cd packages/dashboard && npm run dev
```

Dashboard available at **http://localhost:4000** with instant hot reload.

> **Note:** The Vite dev proxy reads `API_PORT` from the shell environment. If you changed `API_PORT` in `.env`, export it before starting the dev server:
> ```bash
> export API_PORT=3800
> npm run dev
> ```

### API changes

The API runs inside Docker. After editing API source files:

```bash
docker compose build api && docker compose up -d api
```

## API Endpoints

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/register` | — | Send verification email |
| `POST` | `/api/auth/verify` | — | Verify email token |
| `GET` | `/api/products` | — | List all products |
| `GET` | `/api/products/:id` | — | Get product config |
| `POST` | `/api/sites` | User | Create a demo site |
| `GET` | `/api/sites` | Optional | List sites (user's or all) |
| `GET` | `/api/sites/:id` | — | Get site details |
| `GET` | `/api/sites/:id/ready` | — | Check if site setup is complete (plugins, themes, content) |
| `GET` | `/api/sites/:id/status` | — | Docker container status |
| `GET` | `/api/sites/:id/php-config` | — | Read current PHP configuration from running site |
| `PATCH` | `/api/sites/:id/php-config` | User | Update PHP settings (live, Apache graceful reload) |
| `DELETE` | `/api/sites/:id` | User | Delete a demo site |

## CLI Reference

The `wpl` command is installed globally by `install-local.sh` and works from any directory.

```bash
wpl start                            # Start all services
wpl stop                             # Stop all services
wpl restart                          # Restart all services
wpl rebuild                          # Rebuild and restart (after code changes)
wpl status                           # Show running containers
wpl logs [service]                   # Tail logs (all or specific service)
wpl sites                            # List active WordPress sites
wpl open                             # Open dashboard in browser
wpl open mail                        # Open Mailpit in browser
wpl open <subdomain>                 # Open a site in browser
wpl shell <subdomain>                # Bash into a site container
wpl wp <subdomain> plugin list       # Run WP-CLI in a site container
wpl code <subdomain>                 # Open site's wp-content in VS Code
wpl browse <subdomain>               # Open site's wp-content in file manager
wpl build:wp                         # Rebuild WordPress images (all PHP versions)
wpl dir                              # Print project directory path
wpl help                             # Show all commands
```

You can also use `npm` scripts from the project directory:

```bash
npm start          # Start services
npm stop           # Stop services
npm run rebuild    # Rebuild and restart
npm run status     # Show containers
npm run logs       # Tail logs
```

## Resource Requirements

Each demo container uses approximately:

- **RAM**: ~100MB (WordPress + PHP + Apache + SQLite)
- **Disk**: ~200MB per container
- **CPU**: Minimal when idle

A server with 4GB RAM can comfortably run 20-30 concurrent demo sites.

## License

MIT
