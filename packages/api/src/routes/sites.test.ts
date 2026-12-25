import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as docker from '../services/docker.service';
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

  it('rejects anonymous, demo member, cross-site and disabled requests before file access', async () => {
    expect((await files('mine')).status).toBe(401);
    expect((await files('mine', 'alice')).status).toBe(403);
    expect((await files('foreign', 'owner')).status).toBe(403);
    db.exec("UPDATE settings SET value = 'false' WHERE key = 'feature.fileManager'");
    expect((await files('owned', 'owner')).status).toBe(403);
    expect(docker.manageSiteFiles).not.toHaveBeenCalled();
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
