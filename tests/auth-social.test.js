import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.js';
import {loadConfig} from '../lib/config.js';

async function fixture(provider,fetchImpl,extra={}){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pongy-social-'));
 const env={DATA_DIR:dir,JWT_SECRET:'social-jwt-secret-'.repeat(3),SESSION_SECRET:'social-session-secret-'.repeat(3),[provider.toUpperCase()+'_CLIENT_ID']:'client-id',[provider.toUpperCase()+'_CLIENT_SECRET']:'client-secret',...extra};
 const config=loadConfig(env,dir),runtime=createApp({config,fetchImpl}),server=await new Promise(resolve=>{const value=runtime.app.listen(0,'127.0.0.1',()=>resolve(value));});
 config[provider+'Callback']='http://127.0.0.1:'+server.address().port+'/auth/'+provider+'/callback';
 const base='http://127.0.0.1:'+server.address().port;
 return {base,config,runtime,server,async close(){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));runtime.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
function cookie(response,name){const value=response.headers.getSetCookie().find(item=>item.startsWith(name+'='));assert(value,'missing '+name+' cookie');return value.split(';',1)[0];}
async function callback(f,provider){
 const start=await fetch(f.base+'/auth/'+provider,{redirect:'manual'});assert.equal(start.status,302);
 const authorize=new URL(start.headers.get('location'));assert.equal(authorize.searchParams.get('redirect_uri'),f.config.githubCallback,'authorization and token exchange must use the exact same callback URL');const state=authorize.searchParams.get('state');
 assert(state&&state.length>=32,'OAuth state missing or too short');
 const session=cookie(start,'pongy_oauth_state'),result=await fetch(f.base+'/auth/'+provider+'/callback?code=fixture-code&state='+encodeURIComponent(state),{headers:{Cookie:session},redirect:'manual'});
 assert.equal(result.status,302);assert.match(result.headers.get('location'),new RegExp('oauth_login='+provider));
 const sessionCookie=cookie(result,'pongy_session');
 const me=await fetch(f.base+'/api/me',{headers:{Cookie:sessionCookie}});
 assert.equal(me.status,200);return me.json();
}

test('GitHub OAuth verifies a primary email, links the account and signs in',async()=>{
 const f=await fixture('github',async(url)=>{
  if(String(url).includes('github.com/login/oauth/access_token'))return Response.json({access_token:'test-fixture-github-access-token'});
  if(String(url).includes('api.github.com/user/emails'))return Response.json([{email:'linked@example.test',primary:true,verified:true},{email:'unverified@example.test',primary:false,verified:false}]);
  if(String(url).includes('api.github.com/user'))return Response.json({id:98765,name:'Pongy User',avatar_url:'https://avatars.example.test/user.png'});
  throw new Error('Unexpected OAuth URL: '+url);
 });
 try{
  const existing=f.runtime.db.prepare('INSERT INTO users(email,password,email_verified) VALUES(?,?,1)').run('linked@example.test','unused').lastInsertRowid;
  const user=await callback(f,'github');
  assert.equal(user.email,'linked@example.test');assert.equal(f.runtime.db.prepare('SELECT github_id FROM users WHERE id=?').get(existing).github_id,'98765');
  assert.equal(f.runtime.db.prepare('SELECT COUNT(*) AS count FROM users').get().count,1);
 }finally{await f.close();}
});

test('GitHub OAuth starts on the registered callback host so its state cookie survives the round trip',async()=>{
 const f=await fixture('github',async()=>Response.json({}));
 try{f.config.githubCallback='https://auth.example.test/auth/github/callback';const r=await fetch(f.base+'/auth/github',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://auth.example.test/auth/github');assert.equal(r.headers.get('set-cookie'),null);}finally{await f.close();}
});

test('Yandex login is removed while Google and GitHub remain configurable',async()=>{
 const f=await fixture('github',async()=>Response.json({}));
 try{const config=await(await fetch(f.base+'/api/config')).json();assert.equal(config.yandexEnabled,undefined);assert.equal(config.googleEnabled,false);assert.equal(config.githubEnabled,true);assert.equal((await fetch(f.base+'/auth/yandex')).status,404);}finally{await f.close();}
});

test('GitHub OAuth rejects a callback whose state does not match the browser cookie',async()=>{
 const f=await fixture('github',async()=>{throw new Error('Provider must not be called for invalid OAuth state');});
 try{
  const start=await fetch(f.base+'/auth/github',{redirect:'manual'});
  const authorize=new URL(start.headers.get('location')),state=authorize.searchParams.get('state'),session=cookie(start,'pongy_oauth_state');
  const invalid=state.slice(0,-1)+(state.endsWith('A')?'B':'A');
  const rejected=await fetch(f.base+'/auth/github/callback?code=fixture-code&state='+encodeURIComponent(invalid),{headers:{Cookie:session},redirect:'manual'});
  assert.equal(rejected.status,302);
  assert.match(rejected.headers.get('location'),/oauth_error=OAUTH_STATE_INVALID/);
  assert.equal(rejected.headers.get('set-cookie')?.includes('pongy_session='),false);
  // A mismatched browser round-trip must not consume the valid server-side nonce.
  const valid=await fetch(f.base+'/auth/github/callback?code=fixture-code&state='+encodeURIComponent(state),{headers:{Cookie:session},redirect:'manual'});
  assert.equal(valid.status,302);
  assert.match(valid.headers.get('location'),/oauth_error=GITHUB_PROVIDER_ERROR/);
 }finally{await f.close();}
});

test('GitHub OAuth state is single-use and a replay is rejected before contacting GitHub',async()=>{
 let providerCalls=0;
 const f=await fixture('github',async(url)=>{
  providerCalls++;
  if(String(url).includes('github.com/login/oauth/access_token'))return Response.json({access_token:'test-fixture-github-access-token'});
  if(String(url).includes('api.github.com/user/emails'))return Response.json([{email:'replay@example.test',primary:true,verified:true}]);
  if(String(url).includes('api.github.com/user'))return Response.json({id:98766,login:'replay-user'});
  throw new Error('Unexpected OAuth URL: '+url);
 });
 try{
  const start=await fetch(f.base+'/auth/github',{redirect:'manual'});
  const authorize=new URL(start.headers.get('location')),state=authorize.searchParams.get('state'),session=cookie(start,'pongy_oauth_state');
  const first=await fetch(f.base+'/auth/github/callback?code=fixture-code&state='+encodeURIComponent(state),{headers:{Cookie:session},redirect:'manual'});
  assert.equal(first.status,302);
  assert.match(first.headers.get('location'),/oauth_login=github/);
  const callsAfterSuccess=providerCalls;
  const replay=await fetch(f.base+'/auth/github/callback?code=fixture-code&state='+encodeURIComponent(state),{headers:{Cookie:session},redirect:'manual'});
  assert.equal(replay.status,302);
  assert.match(replay.headers.get('location'),/oauth_error=OAUTH_STATE_INVALID/);
  assert.equal(providerCalls,callsAfterSuccess,'a replay must be rejected before external token exchange');
 }finally{await f.close();}
});
