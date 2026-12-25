import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Docker from 'dockerode';
import { describe, expect, it, vi } from 'vitest';
import { siteFiles } from './site-files';

describe('File Manager container selection', () => {
  it.each([
    [false, 'true', 'test'],
    [true, 'false', 'test'],
    [true, 'true', 'another-site'],
  ])('rejects a stopped, unmanaged or mismatched container', async (running, managed, subdomain) => {
    const exec = vi.fn();
    const docker = { getContainer: () => ({
      inspect: async () => ({
        State: { Running: running },
        Config: { Labels: { 'wp-launcher.managed': managed, 'wp-launcher.site-id': subdomain } },
      }),
      exec,
    }) } as unknown as Docker;
    expect(await siteFiles(docker, '123456789abc', 'test', { action: 'list', path: '' })).toMatchObject({ status: 409 });
    expect(exec).not.toHaveBeenCalled();
  });
});

// Set WPL_FILE_TEST_IMAGE to a local WordPress image to exercise the real
// worker. No project volumes, ports, labels or running sites are used.
describe.skipIf(!process.env.WPL_FILE_TEST_IMAGE)('WordPress file worker', () => {
  const program = readFileSync(join(__dirname, 'site-files.php'), 'utf8').replace(/^<\?php/, '');
  function run(action: string, path: string, options = {}) {
    const setup = [
      "mkdir('wp-content/database', 0755, true);",
      "mkdir('folder');",
      "file_put_contents('folder/test', 'original');",
      "symlink('/etc', 'outside');",
      "symlink('folder', 'inside');",
    ].join('\n');
    const out = execFileSync('docker', [
      'run', '--rm', '-i', '--network', 'none', '--pull', 'never',
      '--user', 'www-data', '--workdir', '/var/www/html', '--entrypoint', 'php',
      process.env.WPL_FILE_TEST_IMAGE!, '-n', '-d', 'display_errors=0', '-r',
      setup + "\nini_set('open_basedir', '/var/www/html');\n" + program,
    ], { input: JSON.stringify({ action, path, ...options }) + '\n', encoding: 'utf8' });
    return JSON.parse(out);
  }

  it('lists the root without following links', () => {
    expect(run('list', '').entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'outside', type: 'blocked' }),
      expect.objectContaining({ name: 'inside', type: 'blocked' }),
      expect.objectContaining({ name: 'folder', type: 'folder' }),
    ]));
  }, 15000);

  it.each(['../test', '/etc', 'folder/../test', 'inside/test', 'outside/passwd', 'wp-content/database'])(
    'rejects restricted path %s', path => {
      expect(run('read', path).status).toBeGreaterThanOrEqual(400);
    }, 15000);

  it('requires an unchanged revision for replacement and rejects overwrites', () => {
    const path = 'folder/test';
    const { data, revision } = run('read', path);
    expect(data).toBe(Buffer.from('original').toString('base64'));
    expect(run('create', path, { data }).status).toBe(409);
    expect(run('save', path, { data: '', revision: 'stale' }).status).toBe(409);
    expect(run('save', path, { data: '', revision }).revision).toMatch(/^[a-f0-9]{64}$/);
  }, 30000);
});
