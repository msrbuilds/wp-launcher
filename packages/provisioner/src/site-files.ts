import Docker from 'dockerode';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Writable } from 'node:stream';

// The provisioner image ships src alongside dist. Pass a fixed program to
// php -r so no script or uploaded request is staged in a publicly served path.
const program = readFileSync(join(__dirname, '../src/site-files.php'), 'utf8').replace(/^<\?php/, '');
const active = new Set<string>();

export async function siteFiles(docker: Docker, id: string, subdomain: string, operation: unknown) {
  const container = docker.getContainer(id);
  const info = await container.inspect();
  const labels = info.Config.Labels;
  if (!info.State.Running || labels['wp-launcher.managed'] !== 'true'
    || labels['wp-launcher.site-id'] !== subdomain || !subdomain) {
    return { status: 409, error: 'This site is no longer available.' };
  }

  // Serialize edits for a site, including the revision check and rename.
  if (active.has(info.Id)) return { status: 409, error: 'Another file operation is in progress. Try again.' };
  active.add(info.Id);
  try {
    const exec = await container.exec({
      User: 'www-data',
      Cmd: ['php', '-n', '-d', 'open_basedir=/var/www/html', '-d', 'display_errors=0',
        '-d', 'memory_limit=96M', '-d', 'max_execution_time=25', '-r', program],
      AttachStdin: true, AttachStdout: true, AttachStderr: true,
    });
    const stream = await exec.start({ hijack: true, stdin: true, Tty: false, Detach: false });
    const chunks: Buffer[] = [];
    let length = 0;
    const output = new Writable({
      write(chunk, _, done) {
        length += chunk.length;
        if (length > 12 * 1024 * 1024) stream.destroy(new Error('File response too large'));
        else chunks.push(chunk);
        done();
      },
    });
    const discard = new Writable({ write(_chunk, _, done) { done(); } });
    const timer = setTimeout(() => stream.destroy(new Error('File operation timed out')), 30_000);
    try {
      await new Promise<void>((resolve, reject) => {
        stream.once('error', reject);
        stream.once('end', resolve);
        stream.once('close', () => reject(new Error('File operation interrupted')));
        docker.modem.demuxStream(stream, output, discard);
        stream.write(JSON.stringify(operation) + '\n');
      });
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } finally {
      clearTimeout(timer);
      stream.destroy();
    }
  } finally {
    active.delete(info.Id);
  }
}
