'use strict';
const endpoint = 'https://api.github.com/repos/msrbuilds/wp-launcher/releases/latest';
function stableVersion(release) {
  if (release?.draft !== false || release.prerelease !== false ||
      !/^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/.test(release.tag_name))
    throw Error('Expected a published stable vX.Y.Z release');
  return release.tag_name.slice(1);
}
function compare(a, b) {
  const parts = b.split('.').map(Number);
  for (const [index, value] of a.split('.').entries()) {
    const delta = Number(value) - parts[index];
    if (delta) return delta;
  }
  return 0;
}
module.exports = { endpoint, stableVersion, compare };
