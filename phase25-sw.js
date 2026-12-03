/* Immutable manifest from the local static packager; never handles business data. */
const RELEASE="01f7996693c7433f8e6656c167d371b5", ASSETS=[{"path":"/assets/index-CRSXppP3.js","sha256":"ab56fc8d9aa14c8c9f413420635dc858d26698483b5c7c877a06365b5f8de2e0","size":792905},{"path":"/assets/index-DDP50m0t.css","sha256":"512679769c9215c5bc1d502052906d6f5612e978f2150a6cff0210b7f745312f","size":32356},{"path":"/icon-192.png","sha256":"46327c2376604ee296675bee8750e57d6541779a28781f426d2a3210b6ddf0fe","size":809},{"path":"/icon-512.png","sha256":"ce865fcfffb9a18c8600f270662e23decfefeb99e48edfe6a72b8e543ee13f5c","size":3145},{"path":"/icon.svg","sha256":"088453667557ab869b3f06592ba5538c37fb7b3df6d569a565d9e5ea77fb8365","size":440},{"path":"/index.html","sha256":"91ddb8c22382352bae9b582e6925721dfe4a54e38416ef94982f2e83203e0436","size":1181},{"path":"/manifest.webmanifest","sha256":"85bc5bb3dd4d34283e52090f97a5af630e83fcdd251115987618d79a240cb250","size":470},{"path":"/release/01f7996693c7433f8e6656c167d371b5/business.wasm","sha256":"763dc492b050c2b80d261b5202793738bccee18127e865f8755a37043e900c30","size":35065257},{"path":"/release/01f7996693c7433f8e6656c167d371b5/wasm_exec.js","sha256":"0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14","size":16992}], MANIFEST="2d054da1a61fb39a71e9726a6f23e9ba411c8bca6f5a5057f5b06d363f42fa4c";
const PREFIX='comiket-phase25-static-',CACHE=PREFIX+RELEASE+'-'+MANIFEST;
const PREVIOUS='/__phase25_previous_release__',HISTORY='/__phase25_known_ancestors__',CACHE_LOCK='comiket-phase25-static-cache-v1';
const JOURNAL='comiket-phase25-update-journal-v1';
const RECOVER='/__phase25_recover__',RECOVER_JS=RECOVER+'/repair.js';
const mimeTypes={
 html:['text/html'], js:['text/javascript','application/javascript'],
 css:['text/css'], wasm:['application/wasm'], webmanifest:['application/manifest+json','application/json'],
 svg:['image/svg+xml'],png:['image/png'],jpeg:['image/jpeg'],jpg:['image/jpeg'],webp:['image/webp'],woff2:['font/woff2'],
};
const mimeOkay=(asset,response)=>mimeTypes[asset.path.split('.').pop()]?.includes(
 response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase());
const repairFlights=new Map();
const validAttempt=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const infoValid=v=>v?.protocol==='comiket-phase25-v1'&&/^[a-f0-9]{32}$/.test(v.release)&&/^[a-f0-9]{64}$/.test(v.manifest);
const infoSame=(a,b)=>a?.protocol===b?.protocol&&a?.release===b?.release&&a?.manifest===b?.manifest;
const attemptBinding=(a,b)=>[a.release,a.manifest,b.release,b.manifest].join(':');
const attemptKey=id=>new URL('/__phase25_update_attempt__/'+id,self.location.origin).href;
const hasLocks=()=>typeof self.navigator?.locks?.request==='function';
const withCacheLock=fn=>hasLocks()?self.navigator.locks.request(CACHE_LOCK,{mode:'exclusive'},fn):fn();
const ownCache=n=>/^comiket-phase25-static-[a-f0-9]{32}-[a-f0-9]{64}$/.test(n);
const urls=new Map(ASSETS.map(a=>[new URL(a.path,self.location.origin).href,a]));
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
// SHA-256 is one-shot in Web Crypto. Read the decoded stream into one bounded
// buffer rather than cloning/teeing a Response before reading the entire body.
async function checkedBytes(response,asset,signal,fromNetwork=false){
 if(!response?.ok||!response.body||(fromNetwork?response.type!=='basic':!['basic','default'].includes(response.type)))return null;
 if(!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>64*1024*1024||signal?.aborted)return null;
 if(!mimeOkay(asset,response))return null;
 const length=response.headers.get('Content-Length');
 if(length!==null&&(!/^\d+$/.test(length)||Number(length)>64*1024*1024||
    (!response.headers.get('Content-Encoding')&&Number(length)!==asset.size)))return null;
 const bytes=new Uint8Array(asset.size),reader=response.body.getReader();
 let offset=0,done=false;
 // CacheStorage bodies are not bound to a fetch signal. Cancel the
 // pending read explicitly so a timed-out repair releases its lock.
 const stopReading=()=>void reader.cancel(signal?.reason).catch(()=>{});
 signal?.addEventListener('abort',stopReading,{once:true});
 try{
  while(!signal?.aborted){
   const part=await reader.read();
   if(part.done){done=true;break;}
   if(part.value.byteLength>bytes.length-offset)return null;
   bytes.set(part.value,offset);offset+=part.value.byteLength;
  }
  if(!done||signal?.aborted||offset!==bytes.length)return null;
  return await digest(bytes)===asset.sha256&&!signal?.aborted?bytes:null;
 }finally{
  signal?.removeEventListener('abort',stopReading);
  if(!done)stopReading();
  reader.releaseLock();
 }
}
async function verified(asset,signal){
 const response=await fetch(asset.path,{cache:'no-store',credentials:'omit',redirect:'error',signal});
 const bytes=await checkedBytes(response,asset,signal,true);
 if(!bytes){
  if(response.body&&!response.body.locked)void response.body.cancel().catch(()=>{});
  throw Error('Static release integrity mismatch');
 }
 // Keep security policy and MIME headers, but not the old wire framing of
 // the decoded and verified bytes.
 const headers=new Headers(response.headers);
 for(const name of ['Content-Encoding','Content-Length','Transfer-Encoding','Content-Range'])headers.delete(name);
 return new Response(bytes,{status:response.status,statusText:response.statusText,headers});
}
async function checkAssets(cache,{repair=false,stillAllowed=async()=>true,timeout=100000}={}){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),timeout);
 const allowed=async()=>!abort.signal.aborted&&await stillAllowed()&&!abort.signal.aborted;
 try{
  for(const asset of ASSETS){
   if(abort.signal.aborted)return false;
   if(await checkedBytes(await cache.match(asset.path),asset,abort.signal))continue;
   if(!repair||!await allowed())return false;
   const repaired=await verified(asset,abort.signal);
   if(!await allowed())return false;
   await cache.put(asset.path,repaired);
  }
  return await allowed();
 }catch{return false;}
 finally{clearTimeout(timer);}
}
self.addEventListener('install',event=>{
 event.waitUntil(withCacheLock(async()=>{
  if((await caches.keys()).some(n=>n.startsWith(PREFIX+RELEASE)&&n!==CACHE))throw Error('Release ID reused with different manifest');
  const cache=await caches.open(CACHE);
  // Same release AND manifest: valid existing bytes can be reused. Never
  // delete a potentially active cache on a failed reinstallation.
  if(!await checkAssets(cache,{repair:true}))throw Error('Incomplete static release');
 }));
});
self.addEventListener('activate',event=>event.waitUntil(Promise.resolve()));
self.addEventListener('message',event=>{
 const port=event.ports[0],type=event.data?.type;
 if(!port||!event.source||!['PHASE25_IDENTIFY','PHASE25_CHECK_CACHE','PHASE25_CHECK_PROMOTED','PHASE25_RECOVER_SHELL','PHASE25_CLEAN_CACHE','ACTIVATE_REVIEWED_UPDATE','PHASE25_CANCEL_UNACCEPTED','PHASE25_ARM_UPDATE','PHASE25_REARM_UPDATE'].includes(type))return;
 event.waitUntil((async()=>{
  const info={protocol:'comiket-phase25-v1',release:RELEASE,manifest:MANIFEST,journal:hasLocks(),receiptRecovery:hasLocks(),completeReview:true};
  if(type==='PHASE25_IDENTIFY'){port.postMessage(info);return;}
  if(['PHASE25_CHECK_CACHE','PHASE25_CHECK_PROMOTED','PHASE25_RECOVER_SHELL'].includes(type)){
   // A waiting worker has finished writing its own versioned cache.
   // An installing worker, unlike a waiter, may be blocked on this lock.
   const repairAllowed=async()=>{
    if(self.registration.installing)return false;
    const live=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    return !self.registration.installing&&live.length===1&&live[0].id===event.source.id&&new URL(live[0].url).origin===self.location.origin;
   };
   const shell=type==='PHASE25_RECOVER_SHELL',promoted=type==='PHASE25_CHECK_PROMOTED'||shell;
   const verify=async()=>{
    if(promoted&&(!hasLocks()||!infoSame(event.data.expected,info)||!await repairAllowed())){
     port.postMessage({...info,ready:false});return;
    }
    const cache=await caches.open(CACHE);
    const ready=await checkAssets(cache,promoted?{repair:true,stillAllowed:repairAllowed,...(shell?{timeout:20000}:{})}:undefined);
    port.postMessage({...info,ready:ready&&(!promoted||!self.registration.installing)});
   };
   if(promoted)await withCacheLock(verify);else await verify();
   return;
  }
  if(type==='PHASE25_CLEAN_CACHE'){
   if(!hasLocks()){port.postMessage({ok:false});return;}
   await withCacheLock(async()=>{
    const currentClients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    if(currentClients.length!==1||currentClients[0].id!==event.source.id||self.registration.waiting||self.registration.installing){port.postMessage({ok:false});return;}
    const cache=await caches.open(CACHE),marker=await cache.match(PREVIOUS),history=await cache.match(HISTORY);
    const previous=marker?await marker.text():'';
    if(!ownCache(previous)||previous===CACHE||!await caches.has(previous)||!history){port.postMessage({ok:false});return;}
    const ancestors=await history.json();
    if(!Array.isArray(ancestors)||ancestors.length>32||!ancestors.every(n=>typeof n==='string'&&ownCache(n))){port.postMessage({ok:false});return;}
    // Only known, explicitly superseded ancestors. Never enumerate all
    // caches and classify unknown installs as old.
    const old=[...new Set(ancestors)].filter(n=>n!==CACHE&&n!==previous);
    let removed=0;
    for(const name of old){
     if(self.registration.waiting||self.registration.installing)break;
     if(await caches.delete(name))removed++;
    }
    port.postMessage({ok:true,removed});
   });return;
  }
  if(['PHASE25_ARM_UPDATE','PHASE25_REARM_UPDATE','PHASE25_CANCEL_UNACCEPTED'].includes(type)){
   const r=event.data.record,arming=type==='PHASE25_ARM_UPDATE',rearming=type==='PHASE25_REARM_UPDATE';
   if(!hasLocks()||r?.journal!==true||!validAttempt(r.id)||!infoSame(r.previous,info)||!infoValid(r.target)||infoSame(r.target,info)){port.postMessage({ok:false});return;}
   await withCacheLock(async()=>{
    const live=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    if(live.length!==1||live[0].id!==event.source.id||
       (arming||rearming?!self.registration.waiting:!!self.registration.waiting||!!self.registration.installing)){port.postMessage({ok:false});return;}
    const journal=await caches.open(JOURNAL),key=attemptKey(r.id),prior=await journal.match(key);
    const binding=attemptBinding(r.previous,r.target),old=prior?await prior.text():null;
    // Missing records (including storage eviction) never prove that a
    // previous request was unaccepted. Only a durable armed receipt does.
    if(rearming){
     if(old!==null&&old!=='armed:'+binding&&old!=='accepted:'+binding){port.postMessage({ok:false});return;}
     // A missing receipt cannot prove that the request was unsent. Only
     // forward recovery to the same release is permitted.
     if(old===null)await journal.put(key,new Response('accepted:'+binding));
     port.postMessage({ok:true,attemptId:r.id});return;
    }
    if(arming?old!==null:old!=='armed:'+binding&&old!=='cancelled:'+binding){port.postMessage({ok:false});return;}
    await journal.put(key,new Response((arming?'armed:':'cancelled:')+binding));
    port.postMessage({ok:true,attemptId:r.id});
   });return;
  }
  const activate=async()=>{
   const attempt=event.data.attemptId;
   const journal=attempt===undefined?null:await caches.open(JOURNAL);
   const key=journal?attemptKey(attempt):null;
   const previous=event.data.previous;
   if(!infoValid(previous)){port.postMessage({ok:false});return;}
   const binding=attemptBinding(previous,info);
   if(journal){
    const prior=await journal.match(key),old=prior?await prior.text():null;
    if(old!=='armed:'+binding&&old!=='accepted:'+binding){port.postMessage({ok:false});return;}
   }
   const onlySource=async()=>{
    const currentClients=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    return currentClients.length===1&&currentClients[0].id===event.source.id&&new URL(currentClients[0].url).origin===self.location.origin;
   };
   if(event.data.release!==RELEASE||event.data.manifest!==MANIFEST||!await onlySource()){port.postMessage({ok:false});return;}
   const old=PREFIX+previous.release+'-'+previous.manifest;
   if(old===CACHE||!await caches.has(old)){port.postMessage({ok:false});return;}
   // Record ancestry before activation. Missing legacy ancestry means
   // preserve unknown caches, not infer age from a release identifier.
   const prior=await caches.open(old),parentMarker=await prior.match(PREVIOUS),history=await prior.match(HISTORY);
   const parent=parentMarker?await parentMarker.text():'';
   let ancestors=[];
   if(history){
    const rows=await history.json();
    if(!Array.isArray(rows)||rows.length>32||!rows.every(n=>typeof n==='string'&&ownCache(n))){port.postMessage({ok:false});return;}
    ancestors=rows;
   }
   const known=[...new Set([...(ownCache(parent)?[parent]:[]),...ancestors])].filter(n=>n!==old&&n!==CACHE).slice(0,32);
   const candidate=await caches.open(CACHE);
   // A waiting worker may have lost cached assets since installation.
   if(!await checkAssets(candidate,{repair:true,stillAllowed:onlySource,timeout:20000})){
    port.postMessage({ok:false});return;
   }
   await candidate.put(HISTORY,new Response(JSON.stringify(known)));
   await candidate.put(PREVIOUS,new Response(old));
   if(!await onlySource()){port.postMessage({ok:false});return;}
   if(journal)await journal.put(key,new Response('accepted:'+binding));
   port.postMessage({ok:true,...info});
   // Once accepted, failure/late activation is uncertain, not rejection.
   try{await self.skipWaiting();}catch{/* caller stays sealed until reload */}
  };
  if(event.data.attemptId!==undefined&&(!validAttempt(event.data.attemptId)||!hasLocks())){port.postMessage({ok:false});return;}
  await withCacheLock(activate);
 })().catch(()=>port.postMessage({ok:false})));
});
// Served directly by the currently controlling worker, even if its cached
// HTML or JS is unreadable. It never loads the app or touches its local data.
function recoveryPage(){
 return new Response('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>アプリの保存資産を修復</title><h1>アプリの保存資産を修復</h1><p>ネットに接続し、他のタブを閉じてください。購入の下書きや未送信の操作、端末登録は削除しません。</p><button type="button" id="repair">この版の保存資産を修復</button><p id="result" role="status"></p><p><a href="/">アプリを開き直す</a></p><script src="'+RECOVER_JS+'" defer></script>',{
  headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"default-src 'none'; script-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"}
 });
}
function recoveryScript(){
 // Identifiers are hexadecimal, generated by the immutable packager.
 const expected=JSON.stringify({protocol:'comiket-phase25-v1',release:RELEASE,manifest:MANIFEST});
 return new Response(`const button=document.getElementById('repair'),result=document.getElementById('result');
 button.addEventListener('click',()=>{
  const controller=navigator.serviceWorker?.controller;
  if(!controller){result.textContent='この画面を制御するアプリの版を確認できません。';return;}
  const expected=${expected},channel=new MessageChannel();
  button.disabled=true;result.textContent='確認中…';
  let finished=false;
  const end=(ok)=>{if(finished)return;finished=true;clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',changed);channel.port1.close();button.disabled=false;result.textContent=ok?'保存資産を確認しました。アプリを開き直してください。':'修復できませんでした。通信と他のタブを確認してください。';};
  const timer=setTimeout(()=>end(false),24000);
  const changed=()=>end(false);
  navigator.serviceWorker.addEventListener('controllerchange',changed);
  channel.port1.onmessage=({data})=>end(controller===navigator.serviceWorker.controller&&data?.ready===true&&data.protocol===expected.protocol&&data.release===expected.release&&data.manifest===expected.manifest);
  try{controller.postMessage({type:'PHASE25_RECOVER_SHELL',expected},[channel.port2]);}catch{end(false);}
 });`,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
async function recoverMiss(cache,asset){
 let flight=repairFlights.get(asset.path);
 if(!flight){
  flight=(async()=>{
   const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),15000);
   try{
    const cached=await cache.match(asset.path);
    if(cached&&mimeOkay(asset,cached))return;
    const response=await verified(asset,abort.signal);
    if(abort.signal.aborted)throw Error('Static release fetch timed out');
    await cache.put(asset.path,response);
   }finally{clearTimeout(timer);repairFlights.delete(asset.path);}
  })();
  repairFlights.set(asset.path,flight);
 }
 await flight;
 const hit=await cache.match(asset.path);
 if(!hit||!mimeOkay(asset,hit))throw Error('Static release unavailable');
 return hit;
}
self.addEventListener('fetch',event=>{
 const q=event.request,u=new URL(q.url);
 if(q.method!=='GET'||u.origin!==self.location.origin)return;
 if(q.mode==='navigate'&&u.pathname===RECOVER){event.respondWith(recoveryPage());return;}
 if(q.destination==='script'&&u.pathname===RECOVER_JS&&!u.search){event.respondWith(recoveryScript());return;}
 // Root navigations can contain an ordinary query; never store it.
 const asset=q.mode==='navigate'&&u.pathname==='/'?urls.get(self.location.origin+'/index.html'):!u.search?urls.get(u.href):undefined;
 if(!asset)return;
 event.respondWith((async()=>{
  try{
   const cache=await caches.open(CACHE),hit=await cache.match(asset.path);
   if(hit&&mimeOkay(asset,hit)){
    // Check just the small entry HTML on navigation. Usual JS/CSS/WASM
    // hits do not rehash; the recovery view can verify every static asset.
    if(q.mode!=='navigate'||!asset.path.endsWith('.html'))return hit;
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),8000);
    try{if(await checkedBytes(hit.clone(),asset,abort.signal))return hit;}
    finally{clearTimeout(timer);}
    // Do not treat its still-present, corrupt bytes as a cache miss.
    return recoveryPage();
   }
   return await recoverMiss(cache,asset);
  }catch{
   if(q.mode==='navigate'&&asset.path.endsWith('.html'))return recoveryPage();
   return Response.error();
  }
 })());
});
