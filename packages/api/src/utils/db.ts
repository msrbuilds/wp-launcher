import Database from 'better-sqlite3';
import { OAUTH_DDL } from '../oauth/schema';
import path from 'path';
import fs from 'fs';
import { config } from '../config';
import { runPanelMigration } from './migrations/panel-v3';
import { runRolesMigration } from './migrations/roles-v3';
import {
  mergeBlueprintDirectories,
  renameProductsTable,
  renameProductIdColumns,
  repointRenamedBlueprints,
} from './migrations/blueprints-v3';

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const dbPath = path.join(config.dataDir, 'wp-launcher.db');

    // Clean up any stale WAL/SHM left behind from a previous WAL-mode run.
    // Without this, SQLite refuses to open the DB with SQLITE_IOERR_CORRUPTFS
    // on Windows bind mounts where the WAL files were created by a process
    // that didn't shut down cleanly.
    for (const ext of ['-wal', '-shm']) {
      const stale = dbPath + ext;
      if (fs.existsSync(stale)) {
        try { fs.unlinkSync(stale); } catch { /* best effort */ }
      }
    }

    // One-time safety copy before the panel-v3 migration rewrites settings and
    // site columns. The marker is written only after the migration succeeds, so
    // a crashed upgrade retries the backup on next boot rather than skipping it.
    const migrationMarker = path.join(config.dataDir, '.panel-migration-v3');
    if (fs.existsSync(dbPath) && !fs.existsSync(migrationMarker)) {
      const backupDir = path.join(config.dataDir, 'backups');
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = path.join(backupDir, `pre-v3-${stamp}.db`);
      fs.copyFileSync(dbPath, backupPath);
      console.log(`[db] Pre-migration backup written to ${backupPath}`);
    }

    db = new Database(dbPath);
    // DELETE journal (default): slower writes than WAL but reliable on Windows
    // bind mounts. Hit SQLITE_IOERR_CORRUPTFS twice in two days with WAL there.
    db.pragma('journal_mode = DELETE');
    db.pragma('synchronous = NORMAL');
    initSchema(db);
  }
  return db;
}

/**
 * Test-only: replace the module singleton with a caller-supplied database.
 * Pass `null` to restore normal lazy initialisation.
 */
export function __setDbForTesting(instance: Database.Database | null): void {
  db = instance as Database.Database;
}

/**
 * Run the schema and migrations against an arbitrary database.
 *
 * Exported for tests only: the migration branch — where an existing install
 * gains a column — is otherwise unreachable without a real data directory, and
 * it is the branch that runs on every upgrade.
 */
export function __initSchemaForTesting(instance: Database.Database): void {
  initSchema(instance);
}

function initSchema(db: Database.Database): void {
  // Must run before the DDL below: that block creates indexes on blueprint_id,
  // which on an upgraded database does not exist until these renames happen.
  // Both are no-ops on a fresh database, where the tables aren't there yet.
  renameProductsTable(db);
  renameProductIdColumns(db);

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      verified INTEGER NOT NULL DEFAULT 0,
      verification_token TEXT,
      verification_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_users_verification_token ON users(verification_token);

    CREATE TABLE IF NOT EXISTS sites (
      id TEXT PRIMARY KEY,
      subdomain TEXT UNIQUE NOT NULL,
      blueprint_id TEXT NOT NULL,
      user_id TEXT,
      container_id TEXT,
      status TEXT NOT NULL DEFAULT 'creating',
      site_url TEXT,
      admin_url TEXT,
      admin_user TEXT,
      admin_password TEXT,
      auto_login_token TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_sites_status ON sites(status);
    CREATE INDEX IF NOT EXISTS idx_sites_expires ON sites(expires_at);
    CREATE INDEX IF NOT EXISTS idx_sites_user_id ON sites(user_id);

    CREATE TABLE IF NOT EXISTS site_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      site_id TEXT NOT NULL,
      user_id TEXT,
      user_email TEXT,
      blueprint_id TEXT NOT NULL,
      subdomain TEXT NOT NULL,
      site_url TEXT,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_site_logs_user_id ON site_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_site_logs_blueprint_id ON site_logs(blueprint_id);
    CREATE INDEX IF NOT EXISTS idx_site_logs_created_at ON site_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at);

    CREATE TABLE IF NOT EXISTS blueprints (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      config TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Blueprints shipped as JSON files live in the repo checkout, which some
    -- platforms (Dokploy) re-clone on every redeploy. Deleting the file is
    -- therefore not durable; recording the deletion here is, because the
    -- database is a persistent volume.
    CREATE TABLE IF NOT EXISTS blueprint_deletions (
      id TEXT PRIMARY KEY,
      deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      name TEXT NOT NULL,
      db_engine TEXT NOT NULL DEFAULT 'sqlite',
      storage_path TEXT NOT NULL,
      size_bytes INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      -- When this snapshot was last restored onto its site. Null means never.
      -- The panel badges the most recent one as "Last restored".
      restored_at TEXT,
      FOREIGN KEY (site_id) REFERENCES sites(id)
    );

    CREATE TABLE IF NOT EXISTS bulk_jobs (
      id TEXT PRIMARY KEY,
      blueprint_id TEXT NOT NULL,
      total INTEGER NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      failed INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      config TEXT NOT NULL,
      results TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      user_id TEXT
    );

    CREATE TABLE IF NOT EXISTS scheduled_launches (
      id TEXT PRIMARY KEY,
      blueprint_id TEXT NOT NULL,
      user_id TEXT,
      user_email TEXT,
      scheduled_at TEXT NOT NULL,
      config TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'pending',
      site_id TEXT,
      error TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_scheduled_status ON scheduled_launches(status);
    CREATE INDEX IF NOT EXISTS idx_scheduled_at ON scheduled_launches(scheduled_at);

    CREATE TABLE IF NOT EXISTS site_shares (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      shared_with_email TEXT NOT NULL,
      shared_with_id TEXT,
      role TEXT NOT NULL DEFAULT 'viewer',
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (site_id) REFERENCES sites(id),
      FOREIGN KEY (owner_id) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_site_shares_site ON site_shares(site_id);
    CREATE INDEX IF NOT EXISTS idx_site_shares_email ON site_shares(shared_with_email);
    CREATE INDEX IF NOT EXISTS idx_site_shares_user ON site_shares(shared_with_id);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS webhooks (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      events TEXT NOT NULL DEFAULT 'site.created,site.expired,site.deleted',
      secret TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS remote_connections (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      url TEXT NOT NULL,
      api_key TEXT NOT NULL,
      instance_mode TEXT,
      last_tested_at TEXT,
      status TEXT NOT NULL DEFAULT 'untested',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sync_history (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      remote_connection_id TEXT NOT NULL,
      direction TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      remote_site_id TEXT,
      remote_site_url TEXT,
      snapshot_id TEXT,
      db_engine TEXT,
      size_bytes INTEGER,
      error TEXT,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_sync_history_site ON sync_history(site_id);

    CREATE TABLE IF NOT EXISTS sync_state (
      id TEXT PRIMARY KEY,
      site_id TEXT NOT NULL,
      remote_connection_id TEXT NOT NULL,
      last_synced_at TEXT,
      last_local_manifest TEXT,
      last_remote_manifest TEXT,
      UNIQUE(site_id, remote_connection_id)
    );

    CREATE TABLE IF NOT EXISTS clients (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      company TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_clients_user_id ON clients(user_id);

    -- Portal logins. Deliberately NOT a role on the users table:
    -- features.service resolves any non-privileged role through the member
    -- namespace, which permits launching demo sites, so a client role would
    -- inherit permissions by default on an app that provisions containers.
    CREATE TABLE IF NOT EXISTS client_users (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL DEFAULT '',
      verified INTEGER NOT NULL DEFAULT 0,
      invite_token TEXT,
      invite_expires_at TEXT,
      token_version INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (client_id) REFERENCES clients(id)
    );

    CREATE INDEX IF NOT EXISTS idx_client_users_client ON client_users(client_id);
    CREATE INDEX IF NOT EXISTS idx_client_users_invite ON client_users(invite_token);

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      client_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (client_id) REFERENCES clients(id)
    );
    CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);
    CREATE INDEX IF NOT EXISTS idx_projects_client_id ON projects(client_id);

    CREATE TABLE IF NOT EXISTS project_sites (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      site_id TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(project_id, site_id),
      FOREIGN KEY (project_id) REFERENCES projects(id),
      FOREIGN KEY (site_id) REFERENCES sites(id)
    );

    CREATE TABLE IF NOT EXISTS board_columns (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      -- Deny by default: forgetting the toggle hides work from the client
      -- rather than exposing an internal column to them.
      client_visible INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id)
    );

    CREATE INDEX IF NOT EXISTS idx_board_columns_project ON board_columns(project_id);

    CREATE TABLE IF NOT EXISTS board_cards (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      column_id TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      position INTEGER NOT NULL DEFAULT 0,
      due_date TEXT,
      labels TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id),
      FOREIGN KEY (column_id) REFERENCES board_columns(id)
    );

    CREATE INDEX IF NOT EXISTS idx_board_cards_column ON board_cards(column_id);

    -- Staff-only. Clients see cards in visible columns but raise things in
    -- their own thread instead, so this stays a frank internal record and no
    -- client input is stranded on a card nobody rechecks.
    CREATE TABLE IF NOT EXISTS card_comments (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL,
      author_id TEXT,
      author_label TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (card_id) REFERENCES board_cards(id)
    );
    CREATE INDEX IF NOT EXISTS idx_card_comments_card ON card_comments(card_id, created_at);

    CREATE TABLE IF NOT EXISTS card_attachments (
      id TEXT PRIMARY KEY,
      card_id TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      original_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      uploaded_by TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (card_id) REFERENCES board_cards(id)
    );
    CREATE INDEX IF NOT EXISTS idx_card_attachments_card ON card_attachments(card_id);

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      user_id TEXT NOT NULL,
      client_id TEXT NOT NULL,
      project_id TEXT,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL NOT NULL DEFAULT 0,
      tax_rate REAL NOT NULL DEFAULT 0,
      tax_amount REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      status TEXT NOT NULL DEFAULT 'draft',
      issue_date TEXT NOT NULL DEFAULT (datetime('now')),
      due_date TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (client_id) REFERENCES clients(id),
      FOREIGN KEY (project_id) REFERENCES projects(id)
    );
    CREATE INDEX IF NOT EXISTS idx_invoices_user_id ON invoices(user_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_client_id ON invoices(client_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);

    -- Reusable payment instructions, defined once by the operator. Install-wide
    -- rather than per-user: these are the business's bank details, not a
    -- personal setting.
    CREATE TABLE IF NOT EXISTS payment_methods (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      instructions TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- Which methods appear on which invoice. Absence means hidden, so adding a
    -- method later never retroactively changes an invoice already sent.
    CREATE TABLE IF NOT EXISTS invoice_payment_methods (
      invoice_id TEXT NOT NULL,
      payment_method_id TEXT NOT NULL,
      PRIMARY KEY (invoice_id, payment_method_id),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id),
      FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id)
    );

    -- A client's evidence that they paid. Uploading one moves the invoice to
    -- awaiting_verification; it is never marked paid on upload, or anyone
    -- could clear their own balance with any file.
    CREATE TABLE IF NOT EXISTS payment_proofs (
      id TEXT PRIMARY KEY,
      invoice_id TEXT NOT NULL,
      -- No foreign key: revoking a portal login deletes that row, and the
      -- proof they uploaded must survive as a record of what was submitted.
      client_user_id TEXT,
      storage_path TEXT NOT NULL,
      original_name TEXT NOT NULL DEFAULT '',
      mime TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      amount REAL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT,
      reviewed_at TEXT,
      reject_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    );
    CREATE INDEX IF NOT EXISTS idx_payment_proofs_invoice ON payment_proofs(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_payment_proofs_status ON payment_proofs(status);

    -- One chronological conversation per client. Any message may point at a
    -- project or invoice, rendered as a chip; per-project and per-invoice
    -- threads were rejected because they force the client to choose where to
    -- write and need per-thread unread state.
    CREATE TABLE IF NOT EXISTS client_messages (
      id TEXT PRIMARY KEY,
      client_id TEXT NOT NULL,
      author_type TEXT NOT NULL,
      -- No foreign key: the author may be a staff user or a portal login, and
      -- a revoked login must not take their side of the conversation with it.
      author_id TEXT,
      author_label TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      project_id TEXT,
      invoice_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (client_id) REFERENCES clients(id)
    );
    CREATE INDEX IF NOT EXISTS idx_client_messages_client ON client_messages(client_id, created_at);

    -- What we told someone: the in-app record, and separately whether an email
    -- for it has gone out. Every notification is recorded whatever the email
    -- preference says, so the notification centre is never missing something
    -- that happened.
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_type TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      link TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      -- Email only. A null sent_at with email_suppressed = 0 is a line waiting
      -- for that recipient's next daily digest.
      sent_at TEXT,
      -- The recipient asked for no email. Distinct from "not sent yet", or the
      -- digest would mail people who turned email off.
      email_suppressed INTEGER NOT NULL DEFAULT 0,
      -- In-app read state, unrelated to whether an email went out.
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_pending
      ON notifications(recipient_type, recipient_id, sent_at);
    CREATE INDEX IF NOT EXISTS idx_notifications_inbox
      ON notifications(recipient_type, recipient_id, created_at);

    -- immediate | daily | off. A missing row means immediate: nobody is
    -- silently opted out of hearing about their own invoices.
    CREATE TABLE IF NOT EXISTS notification_prefs (
      recipient_type TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'immediate',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (recipient_type, recipient_id)
    );

    -- Productivity Monitor tables
    CREATE TABLE IF NOT EXISTS productivity_heartbeats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'file',
      project TEXT,
      language TEXT,
      category TEXT,
      editor TEXT,
      site_id TEXT,
      machine_id TEXT,
      branch TEXT,
      is_write INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      synced INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_ph_created_at ON productivity_heartbeats(created_at);
    CREATE INDEX IF NOT EXISTS idx_ph_synced ON productivity_heartbeats(synced);
    CREATE INDEX IF NOT EXISTS idx_ph_source ON productivity_heartbeats(source);
    CREATE INDEX IF NOT EXISTS idx_ph_project ON productivity_heartbeats(project);

    CREATE TABLE IF NOT EXISTS productivity_goals (
      id TEXT PRIMARY KEY DEFAULT 'default',
      daily_goal_seconds INTEGER NOT NULL DEFAULT 21600,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS productivity_cloud_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- One heartbeat token per site, as a SHA-256 hash. A side table rather than
    -- a sites column, because many queries return whole site rows to callers.
    CREATE TABLE IF NOT EXISTS site_heartbeat_tokens (
      token_hash TEXT PRIMARY KEY,
      site_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS productivity_sync_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      heartbeats_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error TEXT,
      started_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS image_builds (
      id TEXT PRIMARY KEY,
      tag TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      log TEXT NOT NULL DEFAULT '',
      error TEXT,
      spec TEXT,
      created_by TEXT,
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  for (const ddl of OAUTH_DDL) db.exec(ddl);

  // Seed default feature flags and branding
  const defaultSettings: Record<string, string> = {
    'feature.clientPortal': 'false',
    'feature.mcp': 'false',
    'feature.cloning': 'false',
    'feature.snapshots': 'false',
    'feature.templates': 'false',
    'feature.customDomains': 'false',
    'feature.phpConfig': 'false',
    'feature.fileManager': 'true',
    'feature.siteExtend': 'false',
    'feature.sitePassword': 'false',
    'feature.exportZip': 'false',
    'feature.webhooks': 'false',
    'feature.healthMonitoring': 'false',
    'feature.scheduledLaunch': 'false',
    'feature.collaborativeSites': 'false',
    'feature.adminer': 'false',
    'feature.publicSharing': 'true',
    'feature.siteSync': 'false',
    'feature.projects': 'false',
    'feature.productivityMonitor': 'false',
    'branding.siteTitle': 'WP Launcher',
    'branding.logoUrl': '',
    'branding.cardLayout': '',
    'color.primaryDark': '#14213d',
    'color.accent': '#fb8500',
    'color.grey': '#e5e5e5',
    'color.textMuted': '#6b7280',
    'color.textLight': '#9ca3af',
    'color.border': '#e5e5e5',
    'color.bgSurface': '#f5f5f5',
  };
  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value);
  }

  // Migrations for existing databases
  try {
    db.exec(`ALTER TABLE sites ADD COLUMN auto_login_token TEXT`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE notifications ADD COLUMN email_suppressed INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE notifications ADD COLUMN read_at TEXT`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE snapshots ADD COLUMN restored_at TEXT`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE sites ADD COLUMN cloned_from TEXT`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE sites ADD COLUMN custom_domain TEXT`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`ALTER TABLE sites ADD COLUMN direct_file_access INTEGER NOT NULL DEFAULT 0`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sites_custom_domain ON sites(custom_domain)`);
  } catch {
    // Index already exists
  }

  // Migration: add role column to users
  try {
    db.exec(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user'`);
  } catch {
    // Column already exists
  }

  // Migration: account profile fields (display name, avatar, pending email
  // change) plus token_version — bumped on password/email change to invalidate
  // JWTs issued before it (see userAuth).
  for (const col of [
    `name TEXT`,
    `avatar_url TEXT`,
    `pending_email TEXT`,
    `email_change_token TEXT`,
    `email_change_expires_at TEXT`,
    `token_version INTEGER NOT NULL DEFAULT 0`,
  ]) {
    try {
      db.exec(`ALTER TABLE users ADD COLUMN ${col}`);
    } catch {
      // Column already exists
    }
  }

  // Panel settings + per-site columns. This is the only remaining reader of
  // APP_MODE, and only on the first run after upgrading.
  runPanelMigration(db, {
    APP_MODE: process.env.APP_MODE,
    MAX_SITES_PER_USER: process.env.MAX_SITES_PER_USER,
    MAX_TOTAL_SITES: process.env.MAX_TOTAL_SITES,
  });

  // Normalise roles and elect an owner from any pre-existing admin.
  runRolesMigration(db);

  // Blueprints: the table and column renames already ran at the top of this
  // function; the legacy config files merge here — but only once. Without the
  // marker this ran on every boot and re-copied any blueprint missing from
  // blueprints/ back from the still-present products/ and templates/ dirs, so a
  // blueprint deleted through the UI reappeared on the next restart. It also
  // only seeds on a genuinely first-run install: an established panel (setup
  // already complete) keeps exactly the blueprints its owner chose.
  const blueprintsMerged = db
    .prepare("SELECT 1 FROM settings WHERE key = 'panel.blueprintsMerged'")
    .get();
  if (!blueprintsMerged) {
    const setupDone = db
      .prepare("SELECT value FROM settings WHERE key = 'panel.setupComplete'")
      .get() as { value: string } | undefined;
    if (setupDone?.value !== 'true') {
      const merge = mergeBlueprintDirectories({
        products: config.legacyProductConfigsDir,
        templates: config.legacyTemplateConfigsDir,
        blueprints: config.blueprintConfigsDir,
      });
      // Any product displaced by a name collision takes its sites with it.
      repointRenamedBlueprints(db, merge.renamed);
    }
    db.prepare(
      "INSERT INTO settings (key, value) VALUES ('panel.blueprintsMerged', 'true') ON CONFLICT(key) DO UPDATE SET value = 'true'",
    ).run();
  }

  const migrationMarker = path.join(config.dataDir, '.panel-migration-v3');
  if (!fs.existsSync(migrationMarker)) {
    fs.writeFileSync(migrationMarker, new Date().toISOString());
  }

  // Migration: add user_id to remote_connections for tenant isolation
  try {
    db.exec(`ALTER TABLE remote_connections ADD COLUMN user_id TEXT`);
    // Backfill existing connections as admin-owned
    db.exec(`UPDATE remote_connections SET user_id = 'admin' WHERE user_id IS NULL`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_remote_connections_user_id ON remote_connections(user_id)`);
  } catch {
    // Index already exists
  }

  // Migration: add user_id to sync_history for tenant isolation
  try {
    db.exec(`ALTER TABLE sync_history ADD COLUMN user_id TEXT`);
    db.exec(`UPDATE sync_history SET user_id = 'admin' WHERE user_id IS NULL`);
  } catch {
    // Column already exists
  }
  try {
    db.exec(`CREATE INDEX IF NOT EXISTS idx_sync_history_user_id ON sync_history(user_id)`);
  } catch {
    // Index already exists
  }

  // Auto-create admin user for API key auth (needed for FK constraint on sites)
  db.prepare(`
    INSERT OR IGNORE INTO users (id, email, password_hash, verified, role)
    VALUES ('admin', 'admin@localhost', '', 1, 'admin')
  `).run();
  db.prepare(`UPDATE users SET role = 'admin' WHERE id = 'admin'`).run();

  // Bootstrap: promote ADMIN_EMAIL user to admin if set and no admin users exist yet
  if (config.adminEmail) {
    const adminCount = (db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin' AND id NOT IN ('admin', 'local-user')").get() as { count: number }).count;
    if (adminCount === 0) {
      db.prepare("UPDATE users SET role = 'admin' WHERE email = ? AND verified = 1").run(config.adminEmail);
    }
  }

}

export function closeDb(): void {
  if (db) {
    db.close();
  }
}
