# WP Launcher on Dokploy · stable channel

This is a deployment branch for one existing secondary installation. Keep the
Dokploy Compose service, project name and persistent volumes unchanged. Do not
merge this branch into the application or use it for another installation on
the same Docker host. The reserved Docker namespace is `bwm`.

## Release process

Publish a stable GitHub release of msrbuilds/wp-launcher named `vX.Y.Z` and
mark it latest. Version files and all three package versions must agree.
The API checks GitHub after startup and every 15 minutes. A newer stable
version requests a deployment through this service's Compose webhook. The
owner's System → Update Now uses the same path. Ordinary upstream pushes,
drafts, prereleases and standalone tags are ignored. Changes to this dedicated
deployment branch can also trigger a rebuild through the GitHub integration.

The build revalidates GitHub's latest release metadata, fetches the matching tag,
applies Docker isolation and the Dokploy update routes, and builds three images.
The running API records completion in the persistent data volume when the
target version starts. Check the System page and Dokploy's Deployments tab for
progress. A timeout is recorded after 20 minutes. Automated attempts are spaced
at least 30 minutes apart and stop at three per failed release. Fix the cause
and have the owner retry, or publish a superseding release.

## Operations

- Dokploy source is GitHub, branch `deploy/dokploy-releases`, path
  `./compose.yaml`, Autodeploy on, no watch filters. Keep the service's own
  HTTPS Compose webhook in `DOKPLOY_DEPLOY_HOOK` only. Update it if regenerated.
- Keep existing secrets, the domain in `BASE_DOMAIN`, the anchored site host
  pattern in `SITE_REGEX`, the certificate address in `ACME_EMAIL`, and the
  persistent absolute files directory in `FILES_ROOT`. The existing initialized
  database is required. Password changes use Account settings.
- To pin an installation, set `RELEASE_CHANNEL=pinned`, set `RELEASE_TAG`
  to a compatible published version at or above v2.7.0 and deploy. Pinned builds
  do not follow GitHub. Restore `RELEASE_CHANNEL=stable` and deploy to resume.
  Setting `AUTO_RELEASES=false` pauses polling only after deployment. Stable
  builds always resolve latest on deployment. Disable Autodeploy in Dokploy
  to block webhook requests immediately.
- Keep volume backups, especially before a database migration. Check downgrade
  compatibility before pinning an older tag. Never remove the Compose volumes
  to roll back. An incompatible release layout should fail during the build.
- Tests run with `node --test updates.test.cjs`. Smoke-test each Dockerfile
  target before publishing changes to the adapter. Production credentials are
  only supplied at runtime. No host update watcher is used.
