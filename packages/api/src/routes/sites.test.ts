import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as docker from '../services/docker.service';
import * as siteService from '../services/site.service';
import * as emailService from '../services/email.service';
import { linkSiteToProject } from '../services/project.service';
import { startPreview } from '../services/sync-incremental.service';
import { pushToRemote } from '../services/sync.service';
import { AppError } from '../utils/errors';
import express from 'express';
import cookieParser from 'cookie-parser';
import type { Server } from 'node:http';
import { createSiteTestDb } from '../test-helpers/sites';
import { __setDbForTesting } from '../utils/db';
import { generateToken } from '../middleware/userAuth';
import { config } from '../config';
import sitesRouter from './sites';

let db: ReturnType<typeof createSiteTestDb>;
let server: Server;
let url: string;
beforeAll(async () => {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/api/sites', sitesRouter);
  app.use((error: AppError, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    res.status(error.statusCode || 500).json({ error: error.message });
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/sites`;
});
beforeEach(() => {
  db = createSiteTestDb();
  __setDbForTesting(db);
  // Real invitations create a unique account ID, never the API key's 'admin' ID.
  db.exec("INSERT INTO users (id, email, verified, role) VALUES ('staff-42', 'staff-42@example.com', 1, 'admin')");
  for (const [id, user, blueprint] of [['mine', 'alice', 'demo'], ['mine-two', 'alice', 'other'], ['foreign', 'bob', 'demo'], ['owned', 'owner', 'demo']]) {
    db.prepare(`INSERT INTO sites (id, subdomain, user_id, blueprint_id, expires_at) VALUES (?, ?, ?, ?, '2099-01-01')`)
      .run(id, id, user, blueprint);
  }
});
afterEach(() => { __setDbForTesting(null); db.close(); });
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
});

function headers(user = 'alice', claimedRole = 'member') {
  return { Authorization: `Bearer ${generateToken(user, `${user}@example.com`, claimedRole)}` };
}
async function ids(query: string, auth = headers()) {
  const response = await fetch(url + query, { headers: auth });
  expect(response.status).toBe(200);
  const body = await response.json() as { sites: { id: string }[] };
  return body.sites.map((site: { id: string }) => site.id).sort();
}

describe('site listing ownership through the HTTP/auth boundary', () => {
  it('counts dashboard polling separately for users behind the same proxy', async () => {
    db.exec("INSERT INTO users (id, email, verified, role) VALUES ('staff-43', 'staff-43@example.com', 1, 'admin')");
    async function remaining(user: string) {
      const response = await fetch(url + '?all=true', { headers: headers(user) });
      expect(response.status).toBe(200);
      return Number(response.headers.get('ratelimit-remaining'));
    }
    const first = await remaining('staff-42');
    expect(await remaining('staff-42')).toBe(first - 1);
    expect(await remaining('staff-43')).toBe(first);
  });
  it.each(['', '?all=true', '?all=false', '?all=0', '?all[]=false', '?all[x]=false', '?all=&all='])
    ('keeps members scoped for %s', async (query) => {
      expect(await ids(query)).toEqual(['mine', 'mine-two']);
    });
  it.each(['blueprintId', 'productId'])('applies %s filtering within member ownership', async (key) => {
    expect(await ids(`?all=true&${key}=demo`)).toEqual(['mine']);
  });
  it('uses the database role even when the JWT claims admin', async () => {
    expect(await ids('?all=true', headers('alice', 'admin'))).toEqual(['mine', 'mine-two']);
  });
  it.each(['owner', 'admin'])('preserves explicit global listing for %s', async (role) => {
    expect(await ids('?all=true&blueprintId=demo', headers(role, role))).toEqual(['foreign', 'mine', 'owned']);
  });
  it('preserves the privileged default of listing their own sites', async () => {
    expect(await ids('', headers('owner', 'owner'))).toEqual(['owned']);
  });
  it('permits global listing with the install API key', async () => {
    const res = await fetch(url + '?all=true', { headers: { 'X-API-Key': config.apiKey } });
    expect(res.status).toBe(200);
    expect((await res.json() as { sites: unknown[] }).sites).toHaveLength(4);
  });
  it.each([undefined, 'Bearer invalid'])('rejects missing or invalid authentication (%s)', async (authorization) => {
    const res = await fetch(url + '?all=true', { headers: authorization ? { authorization } : {} });
    expect(res.status).toBe(401);
  });
});

describe('panel-wide site management', () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it.each(['owner', 'staff-42'])('lets %s open and manage sites created by other users', async (user) => {
    const auth = headers(user);
    const id = user === 'owner' ? 'foreign' : 'owned';
    db.prepare('UPDATE sites SET container_id = ? WHERE id = ?').run('test-container', id);
    expect(await ids('?all=true', auth)).toEqual(['foreign', 'mine', 'mine-two', 'owned']);
    for (const action of ['', '/snapshots', '/domain']) {
      expect((await fetch(url + '/' + id + action, { headers: auth })).status).toBe(200);
    }
    const login = vi.spyOn(docker, 'updateAutoLoginToken').mockResolvedValue();
    const response = await fetch(url + '/' + id + '/autologin', { method: 'POST', headers: auth });
    expect(response.status).toBe(200);
    expect(login).toHaveBeenCalledWith('test-container', expect.any(String));
  });

  it('removes access immediately on demotion even with an existing admin token', async () => {
    const auth = headers('staff-42', 'admin');
    expect((await fetch(url + '/owned', { headers: auth })).status).toBe(200);
    db.exec("UPDATE users SET role = 'member' WHERE id = 'staff-42'");
    expect(await ids('?all=true', auth)).toEqual([]);
    for (const action of ['', '/snapshots', '/domain', '/php-config']) {
      expect((await fetch(url + '/owned' + action, { headers: auth })).status).toBe(403);
    }
    expect((await fetch(url + '/owned/autologin', { method: 'POST', headers: auth })).status).toBe(403);
    expect((await fetch(url + '/owned', { method: 'DELETE', headers: auth })).status).toBe(403);
    expect(siteService.getSite('owned')?.status).toBe('running');
  });

  it('uses the real admin as the creator of a clone and leaves the source owner intact', async () => {
    db.exec("ALTER TABLE sites ADD COLUMN cloned_from TEXT; UPDATE sites SET container_id = 'source' WHERE id = 'owned'");
    vi.spyOn(docker, 'createSnapshot').mockResolvedValue({ snapshotId: 'snap', dbEngine: 'sqlite', sizeBytes: 123 });
    const create = vi.spyOn(siteService, 'createSite').mockResolvedValue({
      ...siteService.getSite('mine')!, oneTimePassword: 'test-only',
    });
    const response = await fetch(url + '/owned/clone', {
      method: 'POST', headers: { ...headers('staff-42'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ subdomain: 'copy', userId: 'owner' }),
    });
    expect(response.status, await response.text()).toBe(201);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ userId: 'staff-42', userRole: 'admin' }));
    expect(siteService.getSite('owned')?.user_id).toBe('owner');
  });

  it('allows an invited admin to delete a site and records the acting email', async () => {
    const response = await fetch(url + '/owned', { method: 'DELETE', headers: headers('staff-42') });
    expect(response.status).toBe(200);
    expect(siteService.getSite('owned')?.status).toBe('expired');
    expect(db.prepare("SELECT user_email FROM site_logs WHERE action = 'deleted'").get())
      .toEqual({ user_email: 'staff-42@example.com' });
  });

  it('keeps project ownership and the default site scope for non-panel callers', () => {
    db.exec("INSERT INTO projects (id,user_id,name) VALUES ('p','staff-42','Example')");
    expect(() => linkSiteToProject('p', 'owned', 'staff-42')).toThrow('Site not found');
    expect(() => linkSiteToProject('p', 'owned', 'alice', true)).toThrow('Project not found');
    expect(() => linkSiteToProject('p', 'owned', 'staff-42', true)).not.toThrow();
  });

  it('manages shares on another user’s site without changing ownership or granting members sharing rights', async () => {
    db.exec(`INSERT INTO settings VALUES ('feature.collaborativeSites', 'true');
      CREATE TABLE site_shares (id TEXT, site_id TEXT, owner_id TEXT, shared_with_email TEXT,
        shared_with_id TEXT, role TEXT, status TEXT, created_at TEXT)`);
    const notify = vi.spyOn(emailService, 'sendShareNotificationEmail').mockResolvedValue();
    const share = (user: string) => fetch(url + '/owned/share', {
      method: 'POST', headers: { ...headers(user), 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'bob@example.com' }),
    });
    expect((await share('alice')).status).toBe(403);
    expect(notify).not.toHaveBeenCalled();
    const response = await share('staff-42');
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ owner_id: 'owner', site_id: 'owned' });
    const list = await fetch(url + '/owned/shares', { headers: headers('staff-42') });
    expect(await list.json()).toMatchObject({ shares: [{ shared_with_id: 'bob' }] });
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('checks the caller’s site scope before starting a sync or preview', async () => {
    db.exec("CREATE TABLE remote_connections (id TEXT, user_id TEXT); INSERT INTO remote_connections VALUES ('conn','staff-42')");
    for (const operation of [pushToRemote, startPreview]) {
      await expect(operation('owned', 'conn', 'staff-42', false)).rejects.toMatchObject({ statusCode: 403 });
      // No container in the fixture. Privileged users reach the site readiness check.
      await expect(operation('owned', 'conn', 'staff-42', true)).rejects.toThrow(/container/i);
    }
  });
});

describe('site file access', () => {
  beforeEach(() => {
    db.exec(`INSERT INTO settings VALUES ('feature.fileManager', 'true'), ('feature.demo.fileManager', 'true');
      UPDATE sites SET container_id = '123456789abc'`);
    vi.spyOn(docker, 'manageSiteFiles').mockResolvedValue({});
  });
  afterEach(() => { vi.restoreAllMocks(); });

  function files(site: string, user?: string, action = 'list') {
    return fetch(url + '/' + site + '/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.wpl.files+json', ...(user ? headers(user, 'owner') : {}) },
      body: JSON.stringify({ action, path: '' }),
    });
  }

  it('rejects anonymous, member and disabled requests before file access', async () => {
    expect((await files('mine')).status).toBe(401);
    expect((await files('mine', 'alice')).status).toBe(403);
    expect((await files('owned', 'alice')).status).toBe(403);
    db.exec("UPDATE settings SET value = 'false' WHERE key = 'feature.fileManager'");
    expect((await files('owned', 'owner')).status).toBe(403);
    expect((await files('owned', 'staff-42')).status).toBe(403);
    expect(docker.manageSiteFiles).not.toHaveBeenCalled();
  });

  it('lets owners and invited admins manage files across sites', async () => {
    expect((await files('foreign', 'owner')).status).toBe(200);
    expect((await files('owned', 'staff-42', 'save')).status).toBe(200);
    expect(docker.manageSiteFiles).toHaveBeenCalledWith('123456789abc', 'owned', { action: 'save', path: '' });
  });

  it('rejects missing sites, invalid operations and stopped sites', async () => {
    expect((await files('missing', 'owner')).status).toBe(404);
    expect((await files('owned', 'owner', 'invalid')).status).toBe(400);
    db.exec("UPDATE sites SET status = 'expired'");
    expect((await files('owned', 'owner')).status).toBe(400);
    expect(docker.manageSiteFiles).not.toHaveBeenCalled();
  });

  it('pins the container to the site record and preserves edit conflicts', async () => {
    vi.mocked(docker.manageSiteFiles).mockResolvedValueOnce({ error: 'Changed', status: 409 });
    const response = await files('owned', 'owner', 'save');
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(docker.manageSiteFiles).toHaveBeenCalledWith('123456789abc', 'owned', { action: 'save', path: '' });
  });
});
