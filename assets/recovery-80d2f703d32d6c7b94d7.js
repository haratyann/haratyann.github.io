// This is independent of React. Never read the invitation fragment or app
// storage. Only the matching active worker can serve this virtual route.
setTimeout(()=>{
 const link=document.getElementById('recovery-entry');
 if(!link)return; // main UI already mounted
 try{
  const api=navigator.serviceWorker,controller=api?.controller;
  if(!controller||location.protocol!=='https:'||location.pathname!=='/'||
     controller.scriptURL!==location.origin+'/phase25-sw.js')return;
  const loader=document.querySelector('script[src$="/wasm_exec.js"]')?.src;
  const channel=new MessageChannel();
  let ended=false;
  const finish=()=>{ended=true;channel.port1.close();clearTimeout(timer);};
  const timer=setTimeout(finish,5000);
  const hide=()=>{link.hidden=true;link.removeAttribute('href');finish();};
  api.addEventListener('controllerchange',hide,{once:true});
  api.getRegistrations().then(list=>{
   const current=()=>!ended&&link.isConnected&&controller===api.controller&&controller.state==='activated'&&
    list.length===1&&list[0].scope===location.origin+'/'&&list[0].active===controller;
   if(!current()){finish();return;}
   channel.port1.onmessage=({data})=>{
    if(current()&&data?.protocol==='comiket-phase25-v1'&&/^[a-f0-9]{32}$/.test(data.release)&&
       /^[a-f0-9]{64}$/.test(data.manifest)&&loader===location.origin+'/release/'+data.release+'/wasm_exec.js'){
     link.href='/__phase25_recover__';link.hidden=false;
    }
    finish();
   };
   controller.postMessage({type:'PHASE25_IDENTIFY'},[channel.port2]);
  }).catch(finish);
 }catch{/* unsupported browser/storage: keep the static retry message */}
},1500);
