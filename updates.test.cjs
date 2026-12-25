'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {controller}=require('./updates.cjs');
const {stableVersion,endpoint}=require('./release.cjs');

test('skip drafts, prereleases and invalid tag names',()=>{
  const release={tag_name:'v2.7.0',draft:false,prerelease:false};
  assert.equal(stableVersion(release),'2.7.0');
  for (const patch of [{draft:true},{prerelease:true},{tag_name:'v2.8.0-rc1'},{tag_name:'main'},{tag_name:'v2.8.0/other'}])
    assert.throws(()=>stableVersion({...release,...patch}));
});

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wpl-deploy-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const f={now:0,tag:'v2.7.0',posts:[],hook:'https://example.org/api/deploy/compose/isolated'};
  f.start=(version='2.6.3',automatic=true)=>controller({version,dir,hook:f.hook,automatic,clock:()=>f.now,
    request:async(url,opts)=>{
      if(url===endpoint) return Response.json({draft:false,prerelease:false,tag_name:f.tag});
      f.posts.push([String(url),opts]);
      if(f.reject) throw Error(f.hook);
      return Response.json({message:'Compose deployed successfully'});
    }});
  return f;
}

test('2.6.3 to 2.7.0 queues one isolated webhook and confirms only on new startup',async t=>{
  const f=fixture(t), c=f.start();
  const [a,b]=await Promise.all([c.trigger(),c.trigger(true)]);
  assert.equal(a.status,'in_progress');
  assert.equal(a.triggerId,b.triggerId);
  await f.start().trigger();
  assert.equal(f.posts.length,1);
  const [url,opts]=f.posts[0];
  assert.equal(url,f.hook);
  assert.equal(opts.method,'POST');
  assert.equal(opts.redirect,'error');
  assert.equal(opts.headers['X-GitHub-Event'],'push');
  assert.equal(JSON.parse(opts.body).ref,'refs/heads/deploy/dokploy-releases');
  assert.equal(f.start('2.7.0').status().status,'completed');
  await f.start('2.7.0').trigger();
  assert.equal(f.posts.length,1);
});
test('no downgrade, no current-release rebuild, paused deployment stays paused',async t=>{
  const f=fixture(t);
  for(const c of [f.start('2.7.0'),f.start('2.10.0'),f.start('2.6.3',false)]) await c.trigger();
  assert.equal(f.posts.length,0);
});
test('manual trigger, deployment timeout, redacted errors, retry limit, next release',async t=>{
  const f=fixture(t), c=f.start();
  assert.equal((await c.trigger(true)).manual,true);
  f.now+=21*60000;
  assert.equal(c.status().status,'failed');
  f.reject=true;
  for(let i=0;i<5;i++){
    f.now+=31*60000;
    assert.equal((await c.trigger()).status,'failed');
  }
  assert.equal(f.posts.length,3);
  assert.ok(!JSON.stringify(c.status()).includes(f.hook));
  f.reject=false;
  f.now+=3*60000; f.tag='v2.10.0';
  assert.equal((await c.trigger()).newVersion,'2.10.0');
  assert.equal(f.posts.length,4);
});
