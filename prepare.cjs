'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { stableVersion, compare } = require('./release.cjs');

function patch(root, version, commit) {
  const files = ['package.json', 'version.json', 'packages/api/package.json',
    'packages/dashboard/package.json', 'packages/provisioner/package.json'];
  for (const file of files) {
    if (JSON.parse(fs.readFileSync(path.join(root, file))).version !== version)
      throw Error('Release version mismatch in ' + file);
  }
  const metadata = path.join(root, 'version.json');
  const info = JSON.parse(fs.readFileSync(metadata));
  Object.assign(info, { commit:commit.slice(0,7), commitFull:commit, branch:'v'+version });
  fs.writeFileSync(metadata, JSON.stringify(info, null, 2));
  function change(file, transform) {
    const filename = path.join(root, 'packages', file);
    const before = fs.readFileSync(filename,'utf8');
    const after = transform(before);
    if (after !== before) fs.writeFileSync(filename, after);
    return after;
  }

  // Only instance-specific Docker names and selectors change. Leave the on-disk
  // database filename, WordPress markers and upstream URLs alone.
  for (const pkg of ['api','provisioner','dashboard']) {
    const base = pkg + '/src';
    for (const name of fs.readdirSync(path.join(root,'packages',base), {recursive:true})) {
      if (!/\.tsx?$/.test(name)) continue;
      change(path.join(base,name), text => text
        .replaceAll('wp-site-', 'bwm-site-').replaceAll('wp-share-', 'bwm-share-')
        .replaceAll('wpl-db-', 'bwm-db-')
        .replace(/wp-launcher\.(managed|routable|share)/g, 'bwm.$1')
        .replaceAll('wp-launcher/wordpress','bwm/wordpress')
        .replaceAll('wp-launcher\\/wordpress','bwm\\/wordpress')
        .replaceAll("'wp-launcher/'","'bwm/'"));
    }
  }
  function required(text, marker, replacement) {
    if (text.split(marker).length !== 2) throw Error('Unexpected release layout: '+marker);
    return text.replace(marker, () => replacement);
  }
  const provisioner = change('provisioner/src/index.ts', text => required(text,
    'app.use(internalAuth);', "app.use(internalAuth);\n" +
    "app.use((req, res, next) => { if (/prune/i.test(req.path) && req.path !== '/databases/prune') { res.sendStatus(403); return; } next(); });"));
  const guards = [
    [provisioner, ['bwm.managed=true','bwm-site-',"'bwm/'"]],
    [change('provisioner/src/site-labels.ts', x=>x), ['bwm.managed','bwm.routable']],
    [change('provisioner/src/shared-db.ts', x=>x), ['bwm-db-']],
    [change('provisioner/src/db-engine.ts', x=>x), ['bwm.managed=true']],
    [change('api/src/services/imageBuild.service.ts', x=>x), ["'bwm/'"]],
    [change('api/src/services/site.service.ts', x=>x), ['bwm-site-', 'bwm/wordpress']]
  ];
  for (const [text, terms] of guards) {
    if (!terms.every(term => text.includes(term))) throw Error('Missing isolation guard: '+terms.join(','));
  }

  // Replace only this deployment's standalone watcher routes at build time.
  change('api/src/index.ts', text => {
    const start = text.indexOf('// Check for updates (admin only)');
    const end = text.indexOf('// Feature flags management', start);
    if (start < 0 || end < 0 || !text.slice(start,end).includes('update-trigger'))
      throw Error('Unexpected update route layout');
    return text.slice(0,start) +
      "require('../updates.cjs').install(app, adminAuth, config.dataDir, readVersionInfo().version);\n\n" +
      text.slice(end);
  });
  change('dashboard/src/pages/admin/SystemTab.tsx', text => {
    text = required(text, '  currentVersion: string;', '  managed?: boolean;\n  automatic?: boolean;\n  currentVersion: string;');
    text = required(text, '{/* Update Notification */}', [
      '{update?.managed && <p className="text-sm text-muted-foreground">',
      '  {update.automatic ? "Dokploy checks GitHub every 15 minutes and deploys new stable releases automatically." : "Automatic releases are paused for this deployment."}',
      '</p>}',
      '{update?.error && <p role="alert">{update.error}</p>}'
    ].join('\n'));
    return text.replace('Waiting for watcher...', 'Waiting for Dokploy...')
      .replace('This pulls the latest code, rebuilds containers, and restarts services. Existing sites stay accessible.',
        'Dokploy will rebuild this installation from the latest stable release. The dashboard may be briefly unavailable.')
      .replace('if (status.status === \'in_progress\') {',
        "if (status.status === 'failed') setShowLog(true);\n        if (status.status === 'in_progress') {");
  });
}
if (require.main === module) {
  const version = stableVersion(require('./latest.json'));
  if (compare(version,'2.7.0') < 0) throw Error('Unsupported release');
  const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim();
  git('init','-q','/src');
  git('-C','/src','fetch','--depth=1','--no-tags','https://github.com/msrbuilds/wp-launcher.git','refs/tags/v'+version);
  git('-C','/src','checkout','--detach','FETCH_HEAD');
  const commit = git('-C','/src','rev-parse','HEAD');
  console.log('WP Launcher stable release',version,commit);
  patch('/src',version,commit);
}
module.exports = { patch };
