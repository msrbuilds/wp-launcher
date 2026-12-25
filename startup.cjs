'use strict';
const fs = require('node:fs');
const path = require('node:path');
async function start() {
  const file = path.join(process.env.DATA_DIR, 'wp-launcher.db');
  if (!fs.existsSync(file)) throw Error('Expected the existing WP Launcher data volume');
  const setup = require('./dist/services/setup.service');
  if (!setup.isSetupComplete()) throw Error('Missing owner. Check the data volume before deploying.');
  const hash = await require('bcryptjs').hash(process.env.ADMINER_PASSWORD,12);
  fs.writeFileSync('/etc/bwm/users','admin:'+hash+'\n',{mode:0o600});
  delete process.env.ADMINER_PASSWORD;
  require('./dist/index.js');
}
start().catch(err => { console.error(err.message); process.exit(1); });
