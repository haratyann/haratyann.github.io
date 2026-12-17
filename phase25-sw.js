/* Immutable manifest from the local static packager; never handles business data. */
const RELEASE="9ddd74c232cf49b6b93550f63b2e15b5", ASSETS=[{"path":"/assets/index-Bi68Sg6r.js","sha256":"e5777bc1d931f286056dd1dd5974e3c119a90516ad3d9fca077d7a41c133efb6","size":1071869,"startup":true},{"path":"/assets/index-mqiOIhpV.css","sha256":"1b0c5d11200e77c957c2af4d45544c15668c74cf5c7e10f490089c4060c8385c","size":33450,"startup":true},{"path":"/assets/qrcode-5IewWFXk.js","sha256":"2970b32cca017d3a139d8d57ce77710f95c68a448624447be30ef9ffe2664099","size":21140},{"path":"/assets/recovery-80d2f703d32d6c7b94d7.js","sha256":"80d2f703d32d6c7b94d732f86a55260f518d543a323a835f726daeb95b076273","size":1637,"startup":true},{"path":"/icon-192.png","sha256":"9d414cae06d0ad973e2016c562d217cbf74dce293fac9f887d1c992cfd228511","size":813},{"path":"/icon-512.png","sha256":"e8fffda01e2bb40111560516aba4ef48c7a914919662cf52ab1df5ae414ba247","size":3156},{"path":"/icon.svg","sha256":"5c9da263a67db34db0b246cb2aa9105cff2638d05288a4da2fad6dc2636d3ca2","size":439},{"path":"/index.html","sha256":"c831260ce2734a71b61a04b22c53af3e8aa851eee4c9a54760ece84665976b44","size":1498},{"path":"/manifest.webmanifest","sha256":"85bc5bb3dd4d34283e52090f97a5af630e83fcdd251115987618d79a240cb250","size":470},{"path":"/release/9ddd74c232cf49b6b93550f63b2e15b5/business.wasm","sha256":"0195cac925d69cecb8e717a97c744866a574a758b2b2acf465788eb9f36f4115","size":35137184},{"path":"/release/9ddd74c232cf49b6b93550f63b2e15b5/wasm_exec.js","sha256":"0c949f4996f9a89698e4b5c586de32249c3b69b7baadb64d220073cc04acba14","size":16992,"startup":true}], MANIFEST="965f9f54c6e7271c5017a220d192940f2362265772f71258105694d4825c3202";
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
const cachedAssetOkay=(asset,response)=>response?.status===200&&!!response.body&&
 ['basic','default'].includes(response.type)&&mimeOkay(asset,response);
const repairFlights=new Map();
// A repair can spend up to 20s checking static files plus one bounded
// business.wasm download. Rollback verification has its own 20s budget.
const STATIC_CHECK_MS=20000,WASM_TOTAL_MS=55000,IDLE_MS=15000,LOCK_WAIT_MS=10000;
const REPAIR_MS=STATIC_CHECK_MS+WASM_TOTAL_MS;
const isBusinessWasm=asset=>asset.path==='/release/'+RELEASE+'/business.wasm';
function assetDeadline(asset,abort){
 const wasm=isBusinessWasm(asset),timer=setTimeout(()=>abort.abort(),wasm?WASM_TOTAL_MS:IDLE_MS);
 let idle;
 const progress=()=>{clearTimeout(idle);idle=setTimeout(()=>abort.abort(),IDLE_MS);};
 if(wasm)progress();
 return {onProgress:wasm?progress:undefined,stop(){clearTimeout(timer);clearTimeout(idle);}};
}
const validAttempt=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const infoValid=v=>v?.protocol==='comiket-phase25-v1'&&/^[a-f0-9]{32}$/.test(v.release)&&/^[a-f0-9]{64}$/.test(v.manifest);
const infoSame=(a,b)=>a?.protocol===b?.protocol&&a?.release===b?.release&&a?.manifest===b?.manifest;
const attemptBinding=(a,b)=>[a.release,a.manifest,b.release,b.manifest].join(':');
const attemptKey=id=>new URL('/__phase25_update_attempt__/'+id,self.location.origin).href;
const hasLocks=()=>typeof self.navigator?.locks?.request==='function';
const withCacheLock=fn=>hasLocks()?self.navigator.locks.request(CACHE_LOCK,{mode:'exclusive'},fn):fn();
// Do not leave an activation queued behind another tab's install after the
// page has timed out. This aborts lock acquisition, never an accepted update.
async function withReviewLock(fn){
 if(!hasLocks())return fn();
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),LOCK_WAIT_MS);
 try{
  return await self.navigator.locks.request(CACHE_LOCK,{mode:'exclusive',signal:abort.signal},()=>{
   clearTimeout(timer);
   if(abort.signal.aborted)throw Error('Static review lock timed out');
   return fn();
  });
 }finally{clearTimeout(timer);}
}
const ownCache=n=>/^comiket-phase25-static-[a-f0-9]{32}-[a-f0-9]{64}$/.test(n);
const urls=new Map(ASSETS.map(a=>[new URL(a.path,self.location.origin).href,a]));
// Keep the startup flags (including the standalone recovery script) byte-
// compatible with prior rollback manifests. Only its exact content-addressed
// Vite path may be absent during navigation. Installation, update checks,
// readiness and explicit repair still verify every asset, including this one.
const startupAssets=ASSETS.filter(asset=>asset.startup===true&&
 asset.path!=='/assets/recovery-'+asset.sha256.slice(0,20)+'.js');
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),v=>v.toString(16).padStart(2,'0')).join('');
// SHA-256 is one-shot in Web Crypto. Read the decoded stream into one bounded
// buffer rather than cloning/teeing a Response before reading the entire body.
async function checkedBytes(response,asset,signal,fromNetwork=false,onProgress){
 if(!cachedAssetOkay(asset,response)||(fromNetwork&&response.type!=='basic'))return null;
 if(!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>64*1024*1024||signal?.aborted)return null;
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
   if(part.value.byteLength>0&&!signal?.aborted)onProgress?.();
  }
  if(!done||signal?.aborted||offset!==bytes.length)return null;
  return await digest(bytes)===asset.sha256&&!signal?.aborted?bytes:null;
 }finally{
  signal?.removeEventListener('abort',stopReading);
  if(!done)stopReading();
  reader.releaseLock();
 }
}
async function verified(asset,signal,onProgress){
 const response=await fetch(asset.path,{cache:'no-store',credentials:'omit',redirect:'error',signal});
 const bytes=await checkedBytes(response,asset,signal,true,onProgress);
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
async function checkAssets(cache,{repair=false,stillAllowed=async()=>true,review=false}={}){
 // Keep the initial installation budget. For explicit repairs keep the short
 // cache-read limit, extending the overall window only for a missing WASM.
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),review?REPAIR_MS:100000);
 let staticTimer=review?setTimeout(()=>abort.abort(),STATIC_CHECK_MS):undefined;
 const allowed=async()=>!abort.signal.aborted&&await stillAllowed()&&!abort.signal.aborted;
 try{
  for(const asset of ASSETS){
   if(abort.signal.aborted)return false;
   let unreadable=false;
   try{
    if(await checkedBytes(await cache.match(asset.path),asset,abort.signal))continue;
   }catch{
    // An I/O error reading an existing cache body is repairable, not proof
    // that the entry is absent, intact or safe to use without verification.
    unreadable=true;
   }
   if(!repair||!await allowed())return false;
   let repaired;
   if(review&&isBusinessWasm(asset)){
    clearTimeout(staticTimer);
    const deadline=assetDeadline(asset,abort);
    try{repaired=await verified(asset,abort.signal,deadline.onProgress);}
    finally{deadline.stop();}
    staticTimer=setTimeout(()=>abort.abort(),STATIC_CHECK_MS);
   }else repaired=await verified(asset,abort.signal);
   if(!await allowed())return false;
   await cache.put(asset.path,repaired);
   // On an actual read fault, even a successful put need not mean that
   // storage is readable again. Recheck this entry once, never loop.
   if(unreadable&&(!await allowed()||!await checkedBytes(await cache.match(asset.path),asset,abort.signal)))return false;
  }
  return await allowed();
 }catch{return false;}
 finally{clearTimeout(timer);clearTimeout(staticTimer);}
}
// Reconstruct the prior manifest from its *actual* offline bytes, not a
// cache name or a promise from the page. Also accept the older manifest
// encoding without startup flags so an installed older version can update.
async function rollbackAvailable(previous,cacheName){
 const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),STATIC_CHECK_MS),signal=abort.signal;
 const reserved=new Set([PREVIOUS,HISTORY]);
 try{
  if(!await caches.has(cacheName))return false;
  const cache=await caches.open(cacheName),keys=await cache.keys();
  if(keys.length<7||keys.length>258)return false;
  const assets=[],names=new Set();
  let remaining=64*1024*1024,html='';
  for(const key of keys){
   const u=new URL(key.url);
   if(u.origin!==self.location.origin||u.search||u.hash)return false;
   const path=u.pathname;
   if(reserved.has(path))continue;
   const runtime='/release/'+previous.release+'/';
   if(names.has(path)||!(/^\/(?:index\.html|manifest\.webmanifest|icon(?:-(?:192|512)\.png|\.svg))$/.test(path)||
      /^\/assets\/[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|svg|png|jpg|jpeg|webp|woff2)$/.test(path)||
      path===runtime+'wasm_exec.js'||path===runtime+'business.wasm'))return false;
   names.add(path);
   const cached=await cache.match(key);
   if(signal.aborted||!cachedAssetOkay({path},cached))return false;
   const reader=cached.body.getReader(),chunks=[];
   const cancel=()=>void reader.cancel(signal.reason).catch(()=>{});
   signal.addEventListener('abort',cancel,{once:true});
   let size=0,finished=false;
   try{
    while(!signal.aborted){
     const part=await reader.read();
     if(part.done){finished=true;break;}
     if(part.value.byteLength>remaining-size||
        (path==='/index.html'&&size+part.value.byteLength>128*1024))return false;
     chunks.push(part.value);size+=part.value.byteLength;
    }
   }finally{
    signal.removeEventListener('abort',cancel);
    if(!finished)cancel();
    reader.releaseLock();
   }
   if(!finished||signal.aborted||size===0)return false;
   remaining-=size;
   const body=new Uint8Array(size);
   let at=0;
   for(const chunk of chunks){body.set(chunk,at);at+=chunk.byteLength;}
   chunks.length=0;
   assets.push({path,sha256:await digest(body),size});
   if(path==='/index.html')html=new TextDecoder('utf-8',{fatal:true}).decode(body);
  }
  const base='/release/'+previous.release+'/';
  if(signal.aborted||assets.length>256||!['/index.html','/manifest.webmanifest','/icon.svg','/icon-192.png','/icon-512.png',base+'wasm_exec.js',base+'business.wasm'].every(path=>names.has(path))||
     !assets.some(a=>a.path.startsWith('/assets/')&&a.path.endsWith('.js')))return false;
  assets.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const hash=entries=>digest(new TextEncoder().encode(JSON.stringify(entries)));
  if(await hash(assets)===previous.manifest)return !signal.aborted;
  // The static packager emits ordinary script/link tags and absolute paths.
  // Guessing flags cannot accept different bytes: the result must match the
  // fingerprint embedded in the old controlling worker's identity.
  const startup=new Set();
  for(const tag of html.matchAll(/<(script|link)\b([^>]*)>/gi)){
   const attrs=new Map([...tag[2].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\`]+))/g)]
    .map(row=>[row[1].toLowerCase(),row[2]??row[3]??row[4]]));
   const rel=(attrs.get('rel')??'').toLowerCase().split(/\s+/);
   if(tag[1].toLowerCase()==='script')startup.add(attrs.get('src'));
   else if(rel.includes('stylesheet')||rel.includes('modulepreload')||(rel.includes('preload')&&attrs.get('as')==='script'))startup.add(attrs.get('href'));
  }
  const withStartup=rows=>rows.map(a=>startup.has(a.path)?{...a,startup:true}:a);
  if(await hash(withStartup(assets))===previous.manifest)return !signal.aborted;
  // Historical WindowsPath ordering folded ASCII case. Only vary the
  // enumeration order, never the paths, bytes or trusted fingerprint.
  const windows=[...assets].sort((a,b)=>{
   const left=a.path.toLowerCase(),right=b.path.toLowerCase();
   return left<right?-1:left>right?1:0;
  });
  if(signal.aborted||windows.every((entry,i)=>entry===assets[i]))return false;
  return (await hash(windows)===previous.manifest||await hash(withStartup(windows))===previous.manifest)&&!signal.aborted;
 }catch{return false;}
 finally{clearTimeout(timer);}
}
// Both explicit activation and a browser-promoted worker use the same
// bounded lineage. Never infer an ancestor from caches.keys() or release order.
const previousName=previous=>PREFIX+previous.release+'-'+previous.manifest;
const validHistory=rows=>Array.isArray(rows)&&rows.length<=32&&rows.every(n=>typeof n==='string'&&ownCache(n));
async function saveLineage(cache,old,natural=false){
 const prior=await caches.open(old),marker=await prior.match(PREVIOUS),history=await prior.match(HISTORY);
 const parent=marker?await marker.text():'';
 const rows=history?await history.json().catch(()=>null):null;
 // A half-written or malformed legacy record cannot attest to older
 // releases. Never promote those names to cleanup candidates.
 if(history&&!validHistory(rows)&&!natural)throw Error('Invalid rollback history');
 const chain=ownCache(parent)&&validHistory(rows)?[parent,...rows]:[];
 const known=[...new Set(chain)].filter(n=>n!==old&&n!==CACHE).slice(0,32);
 // Reusing a cache on rollback must never pair a stale predecessor with a
 // partially written new history. PREVIOUS is the commit marker.
 const existing=await cache.match(PREVIOUS);
 if(existing&&await existing.text()!==old)await cache.put(PREVIOUS,new Response(''));
 await cache.put(HISTORY,new Response(JSON.stringify(known)));
 await cache.put(PREVIOUS,new Response(old));
}
self.addEventListener('install',event=>{
 event.waitUntil(withCacheLock(async()=>{
  const names=await caches.keys();
  if(names.some(n=>n.startsWith(PREFIX+RELEASE)&&n!==CACHE))throw Error('Release ID reused with different manifest');
  const existing=names.includes(CACHE),cache=await caches.open(CACHE);
  if(!await checkAssets(cache,{repair:true})){
   // Only remove a cache created by this locked install. Never remove a
   // pre-existing cache or guess whether unknown releases are still in use.
   if(!existing&&hasLocks())await caches.delete(CACHE);
   throw Error('Incomplete static release');
  }
 }));
});
self.addEventListener('activate',event=>event.waitUntil(Promise.resolve()));
self.addEventListener('message',event=>{
 const port=event.ports[0],type=event.data?.type;
 if(!port||!event.source||!['PHASE25_IDENTIFY','PHASE25_CHECK_CACHE','PHASE25_CHECK_PROMOTED','PHASE25_RECOVER_SHELL','PHASE25_CLEAN_CACHE','ACTIVATE_REVIEWED_UPDATE','PHASE25_CANCEL_UNACCEPTED','PHASE25_ARM_UPDATE','PHASE25_REARM_UPDATE'].includes(type))return;
 event.waitUntil((async()=>{
  const info={protocol:'comiket-phase25-v1',release:RELEASE,manifest:MANIFEST,journal:hasLocks(),receiptRecovery:hasLocks(),completeReview:true,cancelWaiting:true};
  if(type==='PHASE25_IDENTIFY'){port.postMessage(info);return;}
  if(['PHASE25_CHECK_CACHE','PHASE25_CHECK_PROMOTED','PHASE25_RECOVER_SHELL'].includes(type)){
   // A waiting worker has finished writing its own versioned cache.
   // An installing worker, unlike a waiter, may be blocked on this lock.
   const repairAllowed=async()=>{
    if(self.registration.installing)return false;
    const live=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    return !self.registration.installing&&live.length===1&&live[0].id===event.source.id&&new URL(live[0].url).origin===self.location.origin;
   };
   const promoted=type==='PHASE25_CHECK_PROMOTED'||type==='PHASE25_RECOVER_SHELL';
   const verify=async()=>{
    if(promoted&&(!hasLocks()||!infoSame(event.data.expected,info)||!await repairAllowed())){
     port.postMessage({...info,ready:false});return;
    }
    const cache=await caches.open(CACHE);
    let ready=await checkAssets(cache,promoted?{repair:true,stillAllowed:repairAllowed,review:true}:undefined);
    const previous=event.data.previous;
    if(ready&&previous!==undefined&&type!=='PHASE25_RECOVER_SHELL'){
     if(!infoValid(previous)||previous.release===RELEASE||!infoSame(event.data.expected,info)){
      port.postMessage({...info,ready:false});return;
     }
     const old=previousName(previous);
     if(!promoted){
      // A page can close after persisting the pending marker but before
      // explicit activation saved its rollback link. Require manual review
      // in that case; the read-only startup check never writes metadata.
      const marker=await cache.match(PREVIOUS),history=await cache.match(HISTORY);
      ready=await marker?.text()===old&&validHistory(await history?.json());
     }else{
      // The browser may have promoted several versions while the app was
      // closed. Link only the page's reviewed release, after checking its
      // actual bytes. Eviction is not proof of ancestry and must not strand
      // a fully verified new app. A failed write leaves the page gated.
      const available=await rollbackAvailable(previous,old);
      if(!await repairAllowed()){port.postMessage({...info,ready:false});return;}
      if(available)await saveLineage(cache,old,true);
      else if(await cache.match(PREVIOUS))await cache.put(PREVIOUS,new Response(''));
      ready=await repairAllowed();
     }
    }
    port.postMessage({...info,ready:ready&&(!promoted||!self.registration.installing)});
   };
   if(promoted)await withReviewLock(verify);else await verify();
   return;
  }
  if(type==='PHASE25_CLEAN_CACHE'){
   if(!hasLocks()){port.postMessage({ok:false});return;}
   await withReviewLock(async()=>{
    const allowed=async()=>{
     const live=await self.clients.matchAll({type:'window',includeUncontrolled:true});
     return live.length===1&&live[0].id===event.source.id&&new URL(live[0].url).origin===self.location.origin&&
      !self.registration.waiting&&!self.registration.installing;
    };
    if(!await allowed()){port.postMessage({ok:false});return;}
    const cache=await caches.open(CACHE),marker=await cache.match(PREVIOUS),history=await cache.match(HISTORY);
    const previous=marker?await marker.text():'';
    if(!ownCache(previous)||previous===CACHE||!await caches.has(previous)||!history){port.postMessage({ok:false});return;}
    const ancestors=await history.json();
    if(!validHistory(ancestors)){port.postMessage({ok:false});return;}
    // Only known, explicitly superseded ancestors. Never enumerate all
    // caches and classify unknown installs as old.
    // The history list is not part of the asset fingerprint. Require a
    // matching chain of predecessor records too, stopping at any gap or
    // cycle. Remove oldest first so interrupted cleanup can resume.
    const old=[],seen=new Set([CACHE,previous]);
    let cursor=previous;
    for(const name of ancestors){
     if(seen.has(name)||!await caches.has(cursor)||!await caches.has(name))break;
     const marker=await (await caches.open(cursor)).match(PREVIOUS);
     if(!marker||await marker.text()!==name)break;
     old.unshift(name);seen.add(name);cursor=name;
    }
    // The named predecessor may have lost assets since promotion. Never
    // discard an older fallback unless its replacement is still recoverable.
    if(old.length){
     const [release,manifest]=previous.slice(PREFIX.length).split('-');
     if(!await rollbackAvailable({release,manifest},previous)||!await allowed()){
      port.postMessage({ok:false});return;
     }
    }
    let removed=0;
    for(const name of old){
     if(self.registration.waiting||self.registration.installing||!await caches.has(previous))break;
     if(await caches.delete(name))removed++;
    }
    port.postMessage({ok:true,removed});
   });return;
  }
  if(['PHASE25_ARM_UPDATE','PHASE25_REARM_UPDATE','PHASE25_CANCEL_UNACCEPTED'].includes(type)){
   const r=event.data.record,arming=type==='PHASE25_ARM_UPDATE',rearming=type==='PHASE25_REARM_UPDATE';
   if(!hasLocks()||r?.journal!==true||!validAttempt(r.id)||!infoSame(r.previous,info)||!infoValid(r.target)||infoSame(r.target,info)){port.postMessage({ok:false});return;}
   await withCacheLock(async()=>{
    const waiting=self.registration.waiting;
    const cancellationAllowed=()=>!self.registration.installing&&self.registration.waiting===waiting&&
     (!waiting||event.data.allowWaiting===true);
    const onlySource=async()=>{
     const live=await self.clients.matchAll({type:'window',includeUncontrolled:true});
     return live.length===1&&live[0].id===event.source.id&&new URL(live[0].url).origin===self.location.origin;
    };
    if(!await onlySource()||(arming||rearming?!waiting:!cancellationAllowed())){port.postMessage({ok:false});return;}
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
    // The waiter can still be present. The same cache lock serializes
    // cancellation with activation: once cancelled this attempt can never
    // be accepted, and accepted or missing receipts cannot be cancelled.
    if(!arming&&(!await onlySource()||!cancellationAllowed())){port.postMessage({ok:false});return;}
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
   const old=previousName(previous);
   if(old===CACHE||!await caches.has(old)){port.postMessage({ok:false,reason:'rollback-unavailable'});return;}
   const candidate=await caches.open(CACHE);
   // A waiting worker may have lost cached assets since installation.
   if(!await checkAssets(candidate,{repair:true,stillAllowed:onlySource,review:true})){
    port.postMessage({ok:false});return;
   }
   if(!await rollbackAvailable(previous,old)){port.postMessage({ok:false,reason:'rollback-unavailable'});return;}
   await saveLineage(candidate,old);
   if(!await onlySource()){port.postMessage({ok:false});return;}
   if(journal)await journal.put(key,new Response('accepted:'+binding));
   port.postMessage({ok:true,...info});
   // Once accepted, failure/late activation is uncertain, not rejection.
   try{await self.skipWaiting();}catch{/* caller stays sealed until reload */}
  };
  if(event.data.attemptId!==undefined&&(!validAttempt(event.data.attemptId)||!hasLocks())){port.postMessage({ok:false});return;}
  await withReviewLock(activate);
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
  const timer=setTimeout(()=>end(false),${LOCK_WAIT_MS+REPAIR_MS+5000});
  const changed=()=>end(false);
  navigator.serviceWorker.addEventListener('controllerchange',changed);
  channel.port1.onmessage=({data})=>end(controller===navigator.serviceWorker.controller&&data?.ready===true&&data.protocol===expected.protocol&&data.release===expected.release&&data.manifest===expected.manifest);
  try{controller.postMessage({type:'PHASE25_RECOVER_SHELL',expected},[channel.port2]);}catch{end(false);}
 });`,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
const unreadableStorage=Symbol('unreadable static cache');
async function readStored(read){
 try{return await read();}catch{throw unreadableStorage;}
}
async function recoverMiss(cache,asset){
 let flight=repairFlights.get(asset.path);
 if(!flight){
  flight=(async()=>{
   // A large business WASM may still be making progress at 15s. Bound
   // both silence and total time, leaving headroom for the 60s runtime gate.
   const abort=new AbortController(),deadline=assetDeadline(asset,abort);
   try{
    const cached=await readStored(()=>cache.match(asset.path));
    if(cachedAssetOkay(asset,cached))return;
    const response=await verified(asset,abort.signal,deadline.onProgress);
    if(abort.signal.aborted)throw Error('Static release fetch timed out');
    await cache.put(asset.path,response);
   }finally{deadline.stop();repairFlights.delete(asset.path);}
  })();
  repairFlights.set(asset.path,flight);
 }
 await flight;
 const hit=await readStored(()=>cache.match(asset.path));
 if(!cachedAssetOkay(asset,hit))throw Error('Static release unavailable');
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
   const cache=await readStored(()=>caches.open(CACHE)),hit=await readStored(()=>cache.match(asset.path));
   if(q.mode==='navigate'&&asset.path==='/index.html'){
    // An intact document alone cannot start the app. Inspect only the entry
    // references selected during packaging, not all lazy chunks or WASM.
    // Reuse bounded same-version repair for one missing entry, so normal
    // online recovery still works. Multiple losses use the standalone UI.
    let missing=null;
    for(const bootstrap of startupAssets){
     const stored=await cache.match(bootstrap.path);
     if(!cachedAssetOkay(bootstrap,stored)){
      if(missing)return recoveryPage();
      missing=bootstrap;
     }
    }
    if(missing)await recoverMiss(cache,missing);
   }
   if(cachedAssetOkay(asset,hit)){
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
  }catch(error){
   // A storage exception is distinguishable from a cache miss followed
   // by network failure. Only the former directs the WASM loader to repair.
   if(error===unreadableStorage&&isBusinessWasm(asset))
    return new Response(null,{status:503,headers:{'Cache-Control':'no-store'}});
   if(q.mode==='navigate'&&asset.path.endsWith('.html'))return recoveryPage();
   return Response.error();
  }
 })());
});
