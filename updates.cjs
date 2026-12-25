'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { stableVersion, endpoint, compare } = require('./release.cjs');
const minute = 60_000;
const interval = 15*minute;
const branch = 'deploy/dokploy-releases';

function controller({dir, version, hook, automatic, request=fetch, clock=Date.now}) {
  const stateFile = path.join(dir, 'dokploy-release.json');
  let cached = null, fetching, running;
  const url = new URL(hook);
  if (url.protocol !== 'https:' || url.search || url.hash || url.username || url.password ||
      !/^\/api\/deploy\/compose\/[a-zA-Z0-9_-]+$/.test(url.pathname))
    throw Error('Invalid Compose deploy webhook');
  function save(state) {
    fs.writeFileSync(stateFile+'.tmp', JSON.stringify(state), {mode:0o600});
    fs.renameSync(stateFile+'.tmp', stateFile);
    return state;
  }
  function status() {
    if (!fs.existsSync(stateFile)) return {status:'idle'};
    const s = JSON.parse(fs.readFileSync(stateFile,'utf8'));
    if (s.status !== 'in_progress') return s;
    if (compare(version,s.newVersion) >= 0)
      return save({...s,status:'completed',completedAt:new Date(clock()).toISOString()});
    if (clock()-Date.parse(s.startedAt) >= 20*minute)
      return fail(s, 'Deployment did not reach the requested version within 20 minutes. Check Dokploy deployments.');
    return s;
  }
  function fail(state, error) {
    return save({...state,status:'failed',error,completedAt:new Date(clock()).toISOString()});
  }
  async function check() {
    if (cached && clock()-cached.at < 2*minute) return cached.value;
    if (fetching) return fetching;
    fetching = (async()=>{
      const res=await request(endpoint,{headers:{Accept:'application/vnd.github+json','User-Agent':'WP-Launcher-Dokploy'},signal:AbortSignal.timeout(15000),redirect:'error'});
      if (!res.ok) throw Error('GitHub release check failed');
      const latestVersion=stableVersion(await res.json());
      const value={currentVersion:version,latestVersion,updateAvailable:automatic && compare(latestVersion,version)>0,
        managed:true,automatic,source:'release',releaseUrl:'https://github.com/msrbuilds/wp-launcher/releases/tag/v'+latestVersion};
      cached={at:clock(),value};
      return value;
    })();
    try { return await fetching; } finally { fetching=null; }
  }
  async function run(manual) {
    const prev=status();
    if (prev.status==='in_progress') return prev;
    const release=await check();
    if (!release.updateAvailable) return {status:'idle',error:'No newer stable release is available for deployment.'};
    const target=release.latestVersion;
    const repeated=prev.newVersion===target && prev.status==='failed';
    if (repeated && !manual && (prev.attempt>=3 || clock()-Date.parse(prev.startedAt)<30*minute)) return prev;
    const state=save({status:'in_progress',triggerId:randomUUID(),previousVersion:version,newVersion:target,
      startedAt:new Date(clock()).toISOString(),attempt:repeated?prev.attempt+1:1,manual});
    // Dokploy filters Git-backed Compose webhooks by branch. Never take the
    // destination or the branch from a request or release description.
    const message='WP Launcher stable release v'+target;
    try {
      const res=await request(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{'Content-Type':'application/json','X-GitHub-Event':'push'},
        body:JSON.stringify({ref:'refs/heads/'+branch,head_commit:{message},commits:[{message,modified:['compose.yaml']}]})});
      if (res.status!==200 || !/compose deployed successfully/i.test((await res.json()).message || ''))
        return fail(state,'Dokploy did not accept the deployment. Check the service webhook and Autodeploy setting.');
      return state;
    } catch {
      return fail(state,'Could not confirm the Dokploy webhook. Check the deployment history before retrying.');
    }
  }
  function trigger(manual=false) {
    if (!running) running=run(manual).finally(()=>{running=null;});
    return running;
  }
  return {check,status,trigger};
}

function install(app, auth, dir, version) {
  const automatic=process.env.RELEASE_CHANNEL==='stable' && process.env.AUTO_RELEASES==='true';
  const updater=controller({dir,version,hook:process.env.DOKPLOY_DEPLOY_HOOK,automatic});
  const prefix='/api/admin/system/update';
  const safe=handler=>async (req,res)=>{
    res.set('Cache-Control','no-store');
    try { await handler(req,res); }
    catch { res.status(503).json({managed:true,automatic,error:'Release check unavailable. Check GitHub connectivity and the persistent data volume.'}); }
  };
  app.get(prefix+'-check',auth,safe(async (_,res)=>res.json(await updater.check())));
  app.get(prefix+'-status',auth,safe((_,res)=>res.json(updater.status())));
  app.get(prefix+'-log',auth,safe((_,res)=>{
    const s=updater.status();
    res.type('text/plain').send(s.status==='idle'?'No deployment requested.':
      [s.startedAt+'  '+(s.manual?'Manual':'Automatic')+' update to v'+s.newVersion,
       s.error || (s.status==='completed'?'Release is running.':'Waiting for Dokploy to rebuild the application.')].join('\n'));
  }));
  app.post(prefix,auth,safe(async (req,res)=>{
    if (req.userRole!=='owner') return res.status(403).json({error:'Only the owner can request a deployment.'});
    const state=await updater.trigger(true);
    return res.status(state.error?409:202).json(state);
  }));
  const state=updater.status();
  if (state.status==='completed') console.log('[releases] confirmed v'+state.newVersion);
  if (automatic) {
    const poll=async()=>{
      try {
        const s=await updater.trigger();
        console.log('[releases] v'+version+' stable release check: '+s.status);
      } catch { console.warn('[releases] stable release check failed. Will retry in 15 minutes.'); }
    };
    setTimeout(poll, 30_000).unref();
    setInterval(poll, interval).unref();
  }
}
module.exports={controller,install};
