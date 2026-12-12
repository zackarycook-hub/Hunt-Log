{
const CFG=window.HUNTLOG_CONFIG||{};
const APP_VERSION='2026-12-12.3';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const PAL=['#ff6a13','#2b59ff','#19b34a','#b832d8','#e3b505','#0aa3a3','#e0306f','#7a5c3a'];
const DEF_COL={bear:'#ff6a13',doc:'#2b59ff',moose:'#19b34a'};
const CLS_HEX={good:'#1d8a3c',bad:'#c3311b',neutral:'#6b7280'};
const COMPASS=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];
let uid=null,userEmail='',sb=null,db=null,dbState='connecting',needsAuth=false;
const K=k=>'hl_'+(uid||'anon')+'_'+k;
function LSget(k,d){try{const v=localStorage.getItem(K(k));return v?JSON.parse(v):d}catch(e){return d}}
function LSset(k,v){try{localStorage.setItem(K(k),JSON.stringify(v))}catch(e){}}
const st={settings:{...DEFAULT_SETTINGS},dogs:{},hunts:{},events:{},tracks:{},logDog:null,cur:null,view:null,anal:{},openPts:new Set(),base:'sat',cov:null};
let queue=[],delq=[];
function loadLocal(){st.settings={...DEFAULT_SETTINGS};st.dogs={};st.hunts={};st.events={};st.tracks={};st.anal={};
  const c=LSget('cache',null);if(c){Object.assign(st.settings,c.settings||{});st.dogs=c.dogs||{};st.hunts=c.hunts||{};st.events=c.events||{};}
  queue=LSget('queue',[]);delq=LSget('delq',[]);st.base=LSget('base','sat');}
const saveCache=()=>LSset('cache',{settings:st.settings,dogs:st.dogs,hunts:st.hunts,events:st.events});
const allEvents=()=>{const m={...st.events};for(const e of queue)m[e.id]=e;for(const id of delq)delete m[id];return Object.values(m).sort((a,b)=>a.t-b.t);};

// ---------- formatting ----------
const pad=n=>String(n).padStart(2,'0');
const fT=(ms,off,sec)=>{const d=new Date(ms+off*3600e3);return pad(d.getUTCHours())+':'+pad(d.getUTCMinutes())+(sec?':'+pad(d.getUTCSeconds()):'')};
const fD=(ms,off)=>new Date(ms+off*3600e3).toLocaleDateString(undefined,{timeZone:'UTC',weekday:'short',month:'short',day:'numeric',year:'numeric'});
const fH=h=>{const m=Math.round(h*60);return Math.floor(m/60)+':'+pad(m%60)};
const n0=v=>v==null||isNaN(v)?'–':Math.round(v).toLocaleString();
const n1=v=>v==null||isNaN(v)?'–':(+v).toFixed(1);
const pc=v=>v==null||isNaN(v)?'–':Math.round(v*100)+'%';
const dogCol=name=>(st.dogs[name]&&st.dogs[name].color)||DEF_COL[String(name).toLowerCase()]||PAL[Math.max(0,Object.keys(st.dogs).indexOf(name))%PAL.length];
let toastT;function toast(m){const t=$('#toast');t.textContent=m;t.classList.add('on');clearTimeout(toastT);toastT=setTimeout(()=>t.classList.remove('on'),2400);}
function dialog(title,bodyHtml,buttons){return new Promise(res=>{$('#dlgT').textContent=title;$('#dlgB').innerHTML=bodyHtml;const b=$('#dlgBtns');b.innerHTML='';
  buttons.forEach(([lbl,val,cls])=>{const x=document.createElement('button');x.textContent=lbl;if(cls)x.className=cls;x.onclick=()=>{$('#dlg').classList.remove('on');res(val)};b.appendChild(x)});$('#dlg').classList.add('on');});}
function setSync(){const s=$('#sync');const q=queue.length+delq.length;
  s.textContent=!uid?'Signed out':needsAuth?(q?'Sign in to sync · '+q+' on phone':'Sign in to sync'):dbState==='ok'?(q?q+' waiting to sync':'Synced'):dbState==='connecting'?'Connecting…':(q?'Offline · '+q+' saved on phone':'Offline');
  $('#queueInfo').textContent=q?q+' tap'+(q>1?'s':'')+' saved on this phone, not synced yet':'All taps synced';}

// ---------- storage (Supabase "docs" table, one row per document, private per user) ----------
const tmo=(p,ms=12000)=>Promise.race([p,new Promise((_,r)=>setTimeout(()=>r(new Error('timeout')),ms))]);
const chk=r=>{if(r.error)throw r.error;return r.data;};
function makeDb(){return {
  doc:p=>({get:async()=>{const row=chk(await sb.from('docs').select('data').eq('path',p).maybeSingle());return {exists:!!row,data:()=>row?row.data:undefined};},
    set:async v=>{chk(await sb.from('docs').upsert({user_id:uid,path:p,data:v,updated_at:new Date().toISOString()}));},
    delete:async()=>{chk(await sb.from('docs').delete().eq('path',p));}}),
  collection:c=>({get:async()=>{const rows=chk(await sb.from('docs').select('path,data').like('path',c+'/%'));const n=c.split('/').length+1;
    return {docs:rows.filter(r=>r.path.split('/').length===n).map(r=>({id:r.path.split('/').pop(),data:()=>r.data}))};}})};}
async function loadRemote(){
  const [s,d,h,e]=await tmo(Promise.all([db.doc('config/settings').get(),db.doc('config/dogs').get(),db.collection('hunts').get(),db.collection('events').get()]));
  st.settings={...DEFAULT_SETTINGS,...(s.exists?s.data():{})};
  if(d.exists)st.dogs=JSON.parse(JSON.stringify(d.data().dogs||{}));
  st.hunts={};h.docs.forEach(x=>{const v=x.data();st.hunts[v.id]=v;});
  st.events={};e.docs.forEach(x=>{const v=x.data();st.events[v.id]=v;});
  st.anal={};saveCache();
}
let flushing=false;
async function flush(){
  if(!db||flushing||!navigator.onLine){if(!navigator.onLine)dbState='offline';setSync();return;}flushing=true;let changed=false;
  try{
    for(const ev of queue.slice()){try{await tmo(db.doc('events/'+ev.id).set(ev),10000);st.events[ev.id]=ev;queue=queue.filter(x=>x!==ev);changed=true;dbState='ok';}catch(e){dbState='offline';break}}
    for(const id of delq.slice()){try{await tmo(db.doc('events/'+id).delete(),10000);delete st.events[id];delq=delq.filter(x=>x!==id);changed=true;dbState='ok';}catch(e){dbState='offline';break}}
  }finally{flushing=false;}
  if(changed){LSset('queue',queue);LSset('delq',delq);saveCache();}
  setSync();
}
function addEvent(ev){st.anal={};ev.id=ev.id||('e'+ev.t+Math.random().toString(36).slice(2,6));queue.push(ev);LSset('queue',queue);setSync();flush().then(rerender);rerender();return ev;}
function updateEvent(ev){const i=queue.findIndex(e=>e.id===ev.id);if(i>=0)queue[i]=ev;else queue.push(ev);LSset('queue',queue);flush().then(rerender);}
function delEvent(id){st.anal={};const i=queue.findIndex(e=>e.id===id);if(i>=0){queue.splice(i,1);LSset('queue',queue);if(st.events[id]){delq.push(id);LSset('delq',delq);}}else{delq.push(id);LSset('delq',delq);}setSync();flush().then(rerender);rerender();}
async function saveDoc(path,obj){if(!db||!navigator.onLine)throw new Error('No connection');await tmo(db.doc(path).set(obj),20000);}
async function saveHunt(h){delete st.anal[h.id];try{await saveDoc('hunts/'+h.id,h);saveCache();return true}catch(e){toast('Not saved: no connection');return false}}
const trackKey=(hid,name,k)=>hid+'_'+name.replace(/[^A-Za-z0-9]/g,'')+'_'+k;
async function getTracks(hid){
  if(st.tracks[hid])return st.tracks[hid];const h=st.hunts[hid];if(!db||!navigator.onLine)throw new Error('Tracks need a connection');
  const rows=chk(await tmo(sb.from('docs').select('path,data').like('path','tracks/'+hid+'%'),20000)).filter(r=>r.data&&r.data.hunt===hid);
  const out=h.trackMeta.map(m=>decodeTrack(m.name,rows.filter(r=>r.data.name===m.name).sort((a,b)=>a.data.k-b.data.k).map(r=>r.data.d)));
  st.tracks[hid]=out;return out;
}
function analysis(h,tracks){if(!st.anal[h.id])st.anal[h.id]=analyzeHunt(h,tracks,st.settings,st.dogs,huntEvents(h));return st.anal[h.id];}

// ---------- sign in ----------
function showLogin(msg){uid=null;db=null;document.body.classList.add('out');document.querySelectorAll('section.view').forEach(s=>s.classList.toggle('on',s.id==='v-login'));
  $('#loginMsg').textContent=msg||'';setSync();}
async function onSignedIn(user){
  if(uid===user.id&&db)return;
  needsAuth=false;uid=user.id;userEmail=user.email||'';try{localStorage.setItem('hl_last_uid',uid);localStorage.setItem('hl_last_email',userEmail);}catch(e){}
  document.body.classList.remove('out');db=makeDb();loadLocal();dbState=navigator.onLine?'connecting':'offline';
  if(!location.hash||location.hash==='#login')location.hash='log';route();
  try{await loadRemote();dbState='ok';}catch(e){dbState='offline';}
  await flush();route();
}
function offlineMode(){const last=localStorage.getItem('hl_last_uid');if(!last)return false;uid=last;userEmail=localStorage.getItem('hl_last_email')||'';
  document.body.classList.remove('out');loadLocal();dbState='offline';route();return true;}
const base=()=>location.href.split('#')[0];
$('#loginForm').onsubmit=async e=>{e.preventDefault();const email=$('#lgEmail').value.trim(),password=$('#lgPass').value;$('#loginMsg').textContent='Signing in…';
  const r=await sb.auth.signInWithPassword({email,password});if(r.error){$('#loginMsg').textContent=r.error.message;return;}onSignedIn(r.data.user);};
$('#lgUp').onclick=async()=>{const email=$('#lgEmail').value.trim(),password=$('#lgPass').value;if(!email||password.length<8){$('#loginMsg').textContent='Enter your email and a password of at least 8 characters.';return;}
  $('#loginMsg').textContent='Creating account…';const r=await sb.auth.signUp({email,password,options:{emailRedirectTo:base()}});
  if(r.error){$('#loginMsg').textContent=r.error.message;return;}
  if(r.data.session)onSignedIn(r.data.user);else $('#loginMsg').textContent='Check your email and tap the confirmation link, then come back here and sign in.';};
$('#lgForgot').onclick=async()=>{const email=$('#lgEmail').value.trim();if(!email){$('#loginMsg').textContent='Enter your email first.';return;}
  const r=await sb.auth.resetPasswordForEmail(email,{redirectTo:base()});$('#loginMsg').textContent=r.error?r.error.message:'Check your email for a reset link.';};
$('#signOut').onclick=async()=>{const q=queue.length;if(q){const ok=await dialog('Sign out?',`<p>${q} tap${q>1?'s haven\'t':' hasn\'t'} synced yet. They stay saved on this phone and sync next time you sign in here.</p>`,[['Cancel',0],['Sign out',1,'primary']]);if(!ok)return;}
  try{await sb.auth.signOut();}catch(e){}try{localStorage.removeItem('hl_last_uid');}catch(e){}st.hunts={};st.events={};st.tracks={};showLogin('Signed out.');};
async function newPassword(){const v=await dialog('Set a new password','<input id="npw" type="password" minlength="8" autocomplete="new-password" style="width:100%" placeholder="At least 8 characters">',[['Cancel',0],['Save','ok','primary']]);
  if(!v)return;const r=await sb.auth.updateUser({password:$('#npw').value});toast(r.error?r.error.message:'Password updated');}

// ---------- import ----------
$('#gpxIn').onchange=async ev=>{
  const f=ev.target.files[0];ev.target.value='';if(!f)return;
  if(!db||!navigator.onLine){await dialog('No connection','<p>Importing saves the hunt to your library, so it needs a signal. Try again once you\'re connected.</p>',[['OK',1]]);return;}
  let parsed;try{parsed=parseGpxDoc(new DOMParser().parseFromString(await f.text(),'application/xml'));}catch(e){parsed={tracks:[]};}
  if(!parsed.tracks.length){await dialog('Nothing to import','<p>No timestamped tracks found in that file. Make sure it\'s the GPX export, not the KML.</p>',[['OK',1]]);return;}
  const names=parsed.tracks.map(t=>t.name);let hName=names.find(n=>n.toLowerCase()===st.settings.handlerName.toLowerCase());
  const opts=names.map(n=>`<option ${n===hName?'selected':''}>${esc(n)}</option>`).join('');
  const [a]=huntWindow(parsed.tracks);const id='h'+a;const exists=!!st.hunts[id];
  const ok=await dialog(exists?'Replace this hunt?':'Import hunt',`<p>${esc(fD(a*1000,guessOffset(parsed.tracks[0].lo[0],a*1000)))} · ${parsed.tracks.length} tracks: ${names.map(esc).join(', ')}</p>
    <label class="small mute">Which track is you?</label><select id="impH" style="width:100%">${opts}<option value="">None</option></select>
    <label class="small mute" style="display:block;margin-top:10px">Name</label><input id="impN" style="width:100%" value="${esc(exists?st.hunts[id].name:'')}" placeholder="e.g. Atlantic City sage grouse">
    <label class="small mute" style="display:block;margin-top:10px">Cover</label><select id="impC" style="width:100%">${COVERS.map(c=>`<option value="${c.id}" ${c.id===(exists?st.hunts[id].cover:'mixed')?'selected':''}>${c.label}</option>`).join('')}</select>
    ${exists?'<p class="small" style="color:var(--bad)">You already imported a hunt that starts at this time. Importing again replaces its tracks; logged events stay.</p>':''}`,[['Cancel',0],['Import',1,'primary']]);
  if(!ok)return;const handler=$('#impH').value;const nm=$('#impN').value.trim();const cover=$('#impC').value;
  toast('Saving tracks…');
  try{
    const tracks=parsed.tracks.map(t=>t.name===handler?thin(t,2):t);
    const [t0,t1]=huntWindow(tracks);const lon=tracks[0].lo[0],lat=tracks[0].la[0];const off=guessOffset(lon,t0*1000);
    const trackMeta=[],rows=[];
    for(const t of tracks){const ch=encodeTrack(t);ch.forEach((d,k)=>rows.push({user_id:uid,path:'tracks/'+trackKey(id,t.name,k),data:{hunt:id,name:t.name,k,d},updated_at:new Date().toISOString()}));trackMeta.push({name:t.name,chunks:ch.length,n:t.t.length});}
    if(exists)chk(await tmo(sb.from('docs').delete().like('path','tracks/'+id+'%'),20000));
    for(let i=0;i<rows.length;i+=4)chk(await tmo(sb.from('docs').upsert(rows.slice(i,i+4)),30000));
    if(handler&&handler!==st.settings.handlerName){st.settings.handlerName=handler;await saveDoc('config/settings',st.settings);}
    let newDogs=false;for(const t of tracks){if(t.name!==handler&&!st.dogs[t.name]){st.dogs[t.name]={name:t.name,role:'pointer',gunRangeYd:20,active:true,color:DEF_COL[t.name.toLowerCase()]||PAL[Object.keys(st.dogs).length%PAL.length]};newDogs=true;}}
    if(newDogs)await saveDoc('config/dogs',{dogs:st.dogs});
    const prev=exists?st.hunts[id]:{};
    const h={id,name:nm||(fD(t0*1000,off)+' hunt'),startMs:t0*1000,endMs:t1*1000,utcOffset:prev.utcOffset??off,lat,lon,trackMeta,excluded:prev.excluded||[],cover,wind:prev.wind||null,file:f.name,importedAt:Date.now()};
    await saveDoc('hunts/'+id,h);st.hunts[id]=h;st.tracks[id]=tracks;delete st.anal[id];saveCache();
    location.hash='hunt-'+id;toast('Hunt saved');
  }catch(e){await dialog('Import failed','<p>'+esc(e.message||String(e))+'. Nothing was lost; try again with a signal.</p>',[['OK',1]]);}
};

// ---------- field log ----------
let gpsOn=true;
function activeDogs(){return Object.values(st.dogs).filter(d=>d.active!==false);}
function setGps(msg){$('#gpsInfo').innerHTML=`${esc(msg)} <button id="gpsTgl" style="min-height:32px;padding:0 10px;margin-left:6px">${gpsOn?'Turn location off':'Turn location on'}</button>`;}
function attachGps(ev){if(!gpsOn||!navigator.geolocation)return;
  navigator.geolocation.getCurrentPosition(p=>{ev.la=+p.coords.latitude.toFixed(6);ev.lo=+p.coords.longitude.toFixed(6);ev.acc=Math.round(p.coords.accuracy);updateEvent(ev);setGps('Your location is saved with each tap (last fix ±'+ev.acc+' m).');},
    err=>{setGps(err.code===1?'Location is blocked, so taps save without it. Allow location for Hunt Log in your phone\'s settings to add it.':'No location fix that time; the tap was saved without one.');},
    {enableHighAccuracy:true,timeout:15000,maximumAge:30000});}
function renderLog(){
  gpsOn=LSget('gps',true);
  const dogs=activeDogs();if(st.logDog==null||(st.logDog&&!st.dogs[st.logDog]))st.logDog=dogs[0]?dogs[0].name:'';
  $('#logDogs').innerHTML=(dogs.length?dogs.map(d=>`<button class="chip ${d.name===st.logDog?'on':''}" data-dog="${esc(d.name)}"><i style="background:${esc(dogCol(d.name))}"></i>${esc(d.name)}</button>`).join(''):'<span class="mute">Import a hunt or add dogs in Settings.</span>')+`<button class="chip ${st.logDog===''?'on':''}" data-dog="">No dog</button>`;
  const role=st.dogs[st.logDog]?.role||'pointer';
  const types=EVENT_TYPES.filter(t=>!t.hidden&&!(role==='flusher'&&t.point)&&!(role==='pointer'&&t.id==='flush'&&st.logDog));
  $('#logBtns').innerHTML=types.map(t=>`<button class="evbtn ${t.cls}" data-t="${t.id}">${esc(t.label)}</button>`).join('');
  const start=new Date();start.setHours(0,0,0,0);
  const today=allEvents().filter(e=>e.t>=start.getTime()).reverse();
  $('#feed').innerHTML=today.length?today.map(e=>feedRow(e,null)).join(''):'<div class="mute">Nothing logged today.</div>';
  if(!$('#gpsInfo').innerHTML)setGps(gpsOn?'Your location is saved with each tap.':'Location is off; taps save the time only.');
  const ios=/iP(hone|ad|od)/.test(navigator.userAgent),standalone=window.matchMedia('(display-mode: standalone)').matches||navigator.standalone;
  $('#installTip').style.display=ios&&!standalone?'':'none';
  setSync();
}
function feedRow(e,off){const t=EVT[e.type]||EVT.note;const pend=queue.some(q=>q.id===e.id);
  const time=off==null?new Date(e.t).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'}):fT(e.t,off,true);
  return `<div><b style="min-width:84px">${esc(time)}</b><span class="tag ${t.cls}">${esc(t.short)}</span><span class="grow">${esc(e.dog||'—')}${e.note?' · '+esc(e.note):''}${e.src==='review'?' <span class="mute small">(labeled point)</span>':''}${pend?' <span class="mute small">(on phone)</span>':''}</span><button data-del="${esc(e.id)}" aria-label="Delete" style="min-height:36px;padding:0 10px">✕</button></div>`;}
$('#logDogs').onclick=e=>{const b=e.target.closest('[data-dog]');if(!b)return;st.logDog=b.dataset.dog;renderLog();};
$('#logBtns').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;const type=b.dataset.t;
  if(type==='note'){$('#noteBox').style.display='flex';$('#noteBox').dataset.t=Date.now();$('#noteTxt').focus();return;}
  const ev=addEvent({t:Date.now(),type,dog:st.logDog||'',src:'live'});attachGps(ev);try{navigator.vibrate&&navigator.vibrate(40)}catch(_){}
  toast((EVT[type].label)+(st.logDog?' · '+st.logDog:'')+' logged');};
$('#noteSave').onclick=()=>{const t=+$('#noteBox').dataset.t||Date.now();const ev=addEvent({t,type:'note',dog:st.logDog||'',note:$('#noteTxt').value.trim(),src:'live'});attachGps(ev);$('#noteTxt').value='';$('#noteBox').style.display='none';toast('Note logged');};
$('#undoBtn').onclick=()=>{const last=allEvents().filter(e=>e.src==='live').pop();if(last){delEvent(last.id);toast('Removed '+(EVT[last.type]?.label||'event'));}};
document.addEventListener('click',e=>{const b=e.target.closest('[data-del]');if(b)delEvent(b.dataset.del);
  if(e.target.closest('#gpsTgl')){gpsOn=!gpsOn;LSset('gps',gpsOn);setGps(gpsOn?'Your location is saved with each tap.':'Location is off; taps save the time only.');}});
setInterval(()=>{$('#clock').textContent=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit'});},1000);

// ---------- hunts list ----------
function huntEvents(h){return allEvents().filter(e=>e.t>=h.startMs-300e3&&e.t<=h.endMs+300e3);}
function renderHunts(){
  const hs=Object.values(st.hunts).sort((a,b)=>b.startMs-a.startMs);
  $('#huntCount').textContent=hs.length?hs.length+' hunt'+(hs.length>1?'s':''):'';
  $('#hlist').innerHTML=hs.length?hs.map(h=>{const ev=huntEvents(h);const finds=ev.filter(e=>EVT[e.type]?.find).length;const down=ev.filter(e=>e.type==='down').length;
    const dogs=h.trackMeta.map(m=>m.name).filter(n=>n.toLowerCase()!==st.settings.handlerName.toLowerCase());
    return `<a class="hcard" href="#hunt-${esc(h.id)}"><div><h3>${esc(h.name)}</h3><div class="mute small">${esc(fD(h.startMs,h.utcOffset))} · ${esc(fT(h.startMs,h.utcOffset))} · ${fH((h.endMs-h.startMs)/3600e3)} · ${dogs.map(esc).join(', ')}</div></div><div class="k">${finds}<div class="small mute" style="font:500 13px Barlow">finds · ${down} down</div></div></a>`}).join('')
    :`<div class="drop"><p><b>No hunts yet.</b></p><p class="mute">Export a hunt from the Dogtra app as GPX and import it here.</p></div>`;
}

// ---------- map (Mapbox GL) ----------
let map=null,mapLib=null,lastGeo=null,mapHunt=null;
const BLANK={version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#dfe4d3'}}]};
let mbToken=CFG.mapboxToken||'';
async function loadMbToken(){if(mbToken)return mbToken;try{mbToken=localStorage.getItem('hl_mbt')||'';}catch(e){}
  if(!mbToken&&sb&&db&&navigator.onLine){try{const r=await tmo(sb.from('app_config').select('value').eq('key','mapbox_token').maybeSingle(),8000);
    if(r.data&&r.data.value){mbToken=r.data.value;try{localStorage.setItem('hl_mbt',mbToken);}catch(e){}}}catch(e){}}
  return mbToken;}
// Satellite comes from the Static Tiles API (styles/v1/mapbox/satellite-v9): Mapbox accounts without a payment method
// get HTTP 429 from the classic /v4/mapbox.satellite raster tiles that the built-in satellite styles use.
function satStyle(){return {version:8,sources:{sat:{type:'raster',tileSize:512,maxzoom:22,
    tiles:['https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/{z}/{x}/{y}@2x?access_token='+encodeURIComponent(mbToken)],
    attribution:'© <a href="https://www.mapbox.com/about/maps/">Mapbox</a> © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © Maxar'}},
  layers:[{id:'bg',type:'background',paint:{'background-color':'#2a2f22'}},{id:'sat',type:'raster',source:'sat'}]};}
function styleFor(b){if(!mbToken||!navigator.onLine)return BLANK;return b==='topo'?'mapbox://styles/mapbox/outdoors-v12':satStyle();}
function loadMapLib(){if(window.mapboxgl)return Promise.resolve();if(!mapLib)mapLib=new Promise((res,rej)=>{const s=document.createElement('script');s.src='vendor/mapbox-gl.js';s.onload=res;s.onerror=()=>{mapLib=null;rej(new Error('Map library failed to load'));};document.head.appendChild(s);});return mapLib;}
async function ensureMap(){
  await loadMapLib();if(map)return map;
  await loadMbToken();if(!mbToken)throw new Error('no map key');
  mapboxgl.accessToken=mbToken;
  map=new mapboxgl.Map({container:'map',style:styleFor(st.base),center:[-108.5,42.5],zoom:12,dragRotate:false,pitchWithRotate:false,touchPitch:false});
  map.touchZoomRotate.disableRotation();map.addControl(new mapboxgl.NavigationControl({showCompass:false}),'top-right');
  map.on('style.load',()=>{if(lastGeo)applyGeo(lastGeo,false);});
  map.on('error',e=>{const m=String((e&&e.error&&(e.error.message||e.error.status))||'');
    if(e&&e.sourceId){const st=e.error&&e.error.status;map._srcErr=(map._srcErr||0)+1;if(map._srcErr===1||map._srcErr%20===0)$('#mapMsg').textContent='Some map imagery didn\'t load ('+(st?'error '+st:m.slice(0,80))+', source '+e.sourceId+', app '+APP_VERSION+'). Your tracks are unaffected.';}if(/\b401\b|Unauthorized/i.test(m)){try{localStorage.removeItem('hl_mbt');}catch(_){}}if(!map._blank&&!(e&&e.sourceId)&&/style|token|401|403|Unauthorized|Forbidden|Failed to fetch/i.test(m)){map._blank=true;map.setStyle(BLANK);$('#mapMsg').textContent='Map imagery isn\'t loading right now, so only the tracks are shown.';}});
  return map;
}
function applyGeo(g,fit){
  lastGeo=g;if(!map)return;
  if(!map.isStyleLoaded()){if(fit)map._wantFit=true;clearTimeout(map._retry);map._retry=setTimeout(()=>applyGeo(lastGeo,map._wantFit),250);return;}
  if(map._wantFit){fit=true;map._wantFit=false;}
  const src=(id,data)=>{const s=map.getSource(id);if(s)s.setData(data);else map.addSource(id,{type:'geojson',data});};
  for(const k of ['cells','trk','start','evs','cands','dots','hl'])src(k,g[k]);
  const lay=d=>{if(!map.getLayer(d.id))map.addLayer(d);};
  lay({id:'cells',type:'fill',source:'cells',paint:{'fill-color':['get','color'],'fill-opacity':['get','op']}});
  lay({id:'trk-case',type:'line',source:'trk',filter:['==',['get','h'],1],layout:{'line-join':'round'},paint:{'line-color':'#000','line-width':4.5,'line-opacity':0.45}});
  lay({id:'trk-dog',type:'line',source:'trk',filter:['==',['get','h'],0],layout:{'line-join':'round','line-cap':'round'},paint:{'line-color':['get','color'],'line-width':2.6}});
  lay({id:'trk-hdl',type:'line',source:'trk',filter:['==',['get','h'],1],layout:{'line-join':'round'},paint:{'line-color':'#fff','line-width':2.5,'line-dasharray':[2,1.5]}});
  lay({id:'start',type:'circle',source:'start',paint:{'circle-radius':6,'circle-color':'#111','circle-stroke-color':'#fff','circle-stroke-width':2}});
  lay({id:'evs',type:'circle',source:'evs',paint:{'circle-radius':6,'circle-color':['get','color'],'circle-stroke-color':'#fff','circle-stroke-width':2.5}});
  lay({id:'cands',type:'circle',source:'cands',paint:{'circle-radius':['interpolate',['linear'],['zoom'],12,4.5,17,9],'circle-color':['get','fill'],'circle-stroke-color':['get','stroke'],'circle-stroke-width':2.5}});
  lay({id:'dots',type:'circle',source:'dots',paint:{'circle-radius':7,'circle-color':['get','color'],'circle-stroke-color':'#fff','circle-stroke-width':2}});
  lay({id:'hl',type:'circle',source:'hl',paint:{'circle-radius':18,'circle-opacity':0,'circle-stroke-color':'#ff6a13','circle-stroke-width':3}});
  if(!map._ev){map._ev=true;
    map.on('click','cands',e=>{const p=e.features&&e.features[0]&&e.features[0].properties;if(p)onCandClick(p.dog,+p.t0);});
    map.on('mouseenter','cands',()=>{map.getCanvas().style.cursor='pointer';});map.on('mouseleave','cands',()=>{map.getCanvas().style.cursor='';});}
  if(fit&&g.bounds)map.fitBounds(g.bounds,{padding:30,animate:false});
}
const FC=f=>({type:'FeatureCollection',features:f});
const PT=(lo,la,p)=>({type:'Feature',properties:p||{},geometry:{type:'Point',coordinates:[lo,la]}});
let geoCtx=null;
async function drawMap(h,tracks,A){
  const hName=A.handler?A.handler.name:null;
  const trk=FC(tracks.map(t=>({type:'Feature',properties:{h:t.name===hName?1:0,color:dogCol(t.name)},geometry:{type:'LineString',coordinates:t.lo.map((lo,i)=>[lo,t.la[i]])}})));
  let cells=FC([]);const cd=st.cov&&A.dogs.find(d=>d.name===st.cov);
  if(cd){const cs=st.settings.cellM,U=makeUnproj(h.lat,h.lon),col=dogCol(cd.name);
    cells=FC(cd.cellList.map(([i,j,w])=>{const c=[[i,j],[i+1,j],[i+1,j+1],[i,j+1],[i,j]].map(([a,b])=>{const [la,lo]=U(a*cs,b*cs);return [lo,la];});
      return {type:'Feature',properties:{color:w?'#e0262a':col,op:w?0.65:0.32},geometry:{type:'Polygon',coordinates:[c]}};}));}
  const cands=[];for(const d of A.dogs){if(d.excluded)continue;const c=dogCol(d.name);for(const p of d.cands)cands.push(PT(p.lo,p.la,{dog:d.name,t0:p.t0,fill:p.match?c:p.rejected?'#9aa0a6':'#ffffff',stroke:p.rejected?'#9aa0a6':c}));}
  const evs=[];for(const e of huntEvents(h)){if(e.cand!=null||e.type==='not_point')continue;const tr=tracks.find(t=>t.name===e.dog&&e.t/1000>=t.t[0]&&e.t/1000<=t.t[t.t.length-1]);
    let la,lo;if(tr)[la,lo]=posAt(tr,e.t/1000);else if(e.la!=null){la=e.la;lo=e.lo;}else if(A.handler)[la,lo]=posAt(A.handler,e.t/1000);else continue;
    evs.push(PT(lo,la,{color:CLS_HEX[(EVT[e.type]||EVT.note).cls]}));}
  const bb=bbox(tracks);
  geoCtx={h,tracks,hName};
  const g={trk,cells,cands:FC(cands),evs:FC(evs),start:FC([PT(tracks[0].lo[0],tracks[0].la[0])]),dots:FC([]),hl:FC([]),bounds:[[bb.w,bb.s],[bb.e,bb.n]]};
  $('#legend').innerHTML=tracks.map(t=>`<span><i style="background:${t.name===hName?'repeating-linear-gradient(90deg,#fff 0 5px,#111 5px 8px)':esc(dogCol(t.name))}"></i>${esc(t.name===hName?'You':t.name)}</span>`).join('');
  const fresh=mapHunt!==h.id;mapHunt=h.id;
  try{await ensureMap();}catch(e){$('#mapMsg').textContent=e.message==='no map key'?'The map needs a connection the first time it opens. Reopen this hunt once you have signal.':'The map couldn\'t load. Check your connection and reopen this hunt.';return;}
  map.resize();
  if(fresh&&map.getSource('dots'))map.getSource('dots').setData(FC([]));
  applyGeo(g,fresh);
  const [a,b]=huntWindow(tracks);const sc=$('#scrub');sc.min=a;sc.max=b;sc.step=2;if(fresh)sc.value=a;scrubTo(+sc.value);
}
function scrubTo(t){if(!geoCtx)return;const {tracks,hName,h}=geoCtx;
  const f=tracks.filter(tr=>t>=tr.t[0]&&t<=tr.t[tr.t.length-1]).map(tr=>{const [la,lo]=posAt(tr,t);return PT(lo,la,{color:tr.name===hName?'#111111':dogCol(tr.name)});});
  if(lastGeo)lastGeo.dots=FC(f);if(map&&map.getSource('dots'))map.getSource('dots').setData(FC(f));
  $('#scrubT').textContent=fT(t*1000,h.utcOffset,true);}
$('#scrub').oninput=e=>scrubTo(+e.target.value);
function focusPoint(t0,la,lo){$('#scrub').value=t0;scrubTo(t0);const hl=FC([PT(lo,la)]);if(lastGeo)lastGeo.hl=hl;
  if(map){if(map.getSource('hl'))map.getSource('hl').setData(hl);map.easeTo({center:[lo,la],zoom:Math.max(map.getZoom(),16.5),duration:600});}
  $('#mapWrap').scrollIntoView({behavior:'smooth',block:'center'});}
function onCandClick(dog,t){$('#scrub').value=t;scrubTo(t);
  const det=document.querySelector(`[data-pts="${CSS.escape(dog)}"]`);if(det){det.open=true;st.openPts.add(dog);}
  const row=document.querySelector(`[data-row="${CSS.escape(dog+'|'+t)}"]`);if(row){row.classList.add('flash');row.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>row.classList.remove('flash'),1600);}}
$('#baseSeg').onclick=e=>{const b=e.target.closest('[data-base]');if(!b)return;st.base=b.dataset.base;LSset('base',st.base);
  document.querySelectorAll('#baseSeg button').forEach(x=>x.classList.toggle('on',x.dataset.base===st.base));
  if(map){map._blank=false;$('#mapMsg').textContent='';map.setStyle(styleFor(st.base));}};
$('#covChips').onclick=e=>{const b=e.target.closest('[data-cov]');if(!b)return;st.cov=b.dataset.cov||null;if(st.cur)renderHunt(st.cur);};

// ---------- hunt detail ----------
$('#cCover').innerHTML=COVERS.map(c=>`<option value="${c.id}">${c.label}</option>`).join('');
$('#cWind').innerHTML='<option value="">Not set</option>'+COMPASS.map((c,i)=>`<option value="${i*22.5}">${c}</option>`).join('');
async function renderHunt(id){
  const h=st.hunts[id];if(!h){location.hash='hunts';return;}
  if(st.cur!==id){st.cur=id;st.cov=null;}
  $('#titleIn').value=h.name;$('#hMeta').textContent=fD(h.startMs,h.utcOffset)+' · '+fT(h.startMs,h.utcOffset)+'–'+fT(h.endMs,h.utcOffset);
  $('#tzInfo').textContent='Times shown at UTC'+(h.utcOffset>=0?'+':'')+h.utcOffset+' (guessed from where the hunt was).';
  $('#cCover').value=h.cover||'mixed';$('#cWind').value=h.wind&&h.wind.from!=null?String(h.wind.from):'';$('#cMph').value=h.wind&&h.wind.mph!=null?h.wind.mph:'';
  document.querySelectorAll('#baseSeg button').forEach(b=>b.classList.toggle('on',b.dataset.base===st.base));
  let tracks;if(!st.tracks[id])$('#dogCards').innerHTML='<div class="mute">Loading tracks…</div>';
  try{tracks=await getTracks(id);}catch(e){$('#dogCards').innerHTML='<div class="mute">Tracks need a connection to load.</div>';return;}
  if(st.cur!==id||st.view!=='hunt')return;
  const A=analysis(h,tracks);const ev=huntEvents(h);
  $('#hTiles').innerHTML=[[fH((h.endMs-h.startMs)/3600e3),'hunt time'],[n1(A.handlerMi),'miles you walked'],[ev.filter(e=>EVT[e.type]?.find).length,'finds'],[ev.filter(e=>e.type==='down').length,'birds down'],[pc(A.teamCoverage),'ground covered by all dogs']].map(([b,s])=>`<div><b>${b}</b><span>${s}</span></div>`).join('');
  const dogsIn=A.dogs.filter(d=>!d.excluded);
  $('#covChips').innerHTML=`<button class="chip ${!st.cov?'on':''}" data-cov="">Off</button>`+dogsIn.map(d=>`<button class="chip ${st.cov===d.name?'on':''}" data-cov="${esc(d.name)}"><i style="background:${esc(dogCol(d.name))}"></i>${esc(d.name)}</button>`).join('');
  renderDogCards(h,A);renderHuntEvents(h);
  const dogNames=tracks.map(t=>t.name).filter(n=>!A.handler||n!==A.handler.name);
  $('#aeDog').innerHTML=dogNames.map(n=>`<option>${esc(n)}</option>`).join('')+'<option value="">No dog</option>';
  $('#aeType').innerHTML=EVENT_TYPES.map(t=>`<option value="${t.id}">${esc(t.label)}</option>`).join('');
  drawMap(h,tracks,A);
}
$('#cCover').onchange=async()=>{const h=st.hunts[st.cur];h.cover=$('#cCover').value;await saveHunt(h);renderHunt(h.id);};
const windChange=async()=>{const h=st.hunts[st.cur];const f=$('#cWind').value,m=$('#cMph').value;h.wind=f===''?null:{from:+f,mph:m===''?null:+m};await saveHunt(h);renderHunt(h.id);};
$('#cWind').onchange=windChange;$('#cMph').onchange=windChange;

const paceLabel=c=>c==null?'':c>=0.1?'Strong finish':c<=-0.15?'Faded':'Steady';
const rangeLabel=s=>s==null?'':s>=75?'In band':s>=50?'Mostly in band':s>=25?'Inconsistent':'Off band';
function renderDogCards(h,A){
  const coverName=(COVERS.find(c=>c.id===(h.cover||'mixed'))||COVERS[1]).label;const S=st.settings;
  $('#dogCards').innerHTML=A.dogs.map(d=>{const c=dogCol(d.name);const ex=d.excluded;
    const roleTxt=d.role==='flusher'?'Flusher · gun range '+d.gunYd+' yd':'Pointer';
    const top=d.role==='flusher'
      ?`<div><b>${pc(d.gunPct)}</b><span>in gun range</span></div><div><b>${pc(d.gun2Pct)}</b><span>within ${d.gunYd*2} yd</span></div><div><b>${d.counts.flush}</b><span>flushes logged</span></div>`
      :`<div><b>${d.cands.length}</b><span>likely points (${n1(d.candPerHr)}/hr)</span></div><div><b>${d.finds}</b><span>finds logged</span></div><div><b>${pc(d.pointSuccess)}</b><span>points with birds</span></div>`;
    const part=(l,v,w)=>`<div><span>${l} <span class="mute small">${w}%</span></span><span class="bar"><i style="width:${v==null?0:Math.max(0,Math.min(100,v))}%"></i></span><b>${v==null?'–':Math.round(v)}</b></div>`;
    const score=`<div class="score"><b>${d.searchScore==null?'–':d.searchScore.toFixed(0)}</b><span class="mute">/100 search score</span><i>${esc(d.grade)}</i></div>
      <div class="parts">${part('Coverage',d.coverage==null?null:d.coverage*100,S.wCov)}${part('Range',d.rangeScore,S.wRange)}${part('Wind',d.windScore,S.wWind)}</div>
      ${d.windScore==null?'<div class="small mute">Set the wind above to include wind work.</div>':''}`;
    const pmax=Math.max(...d.pace,0.1);
    const pace=`<h4>Pace <span>${esc(paceLabel(d.paceChange))}</span></h4><div class="pace">${d.pace.map((v,i)=>`<div><b>${n1(v)}</b><i style="height:${(v/pmax*72).toFixed(0)}px"></i><span class="mute">Q${i+1}</span></div>`).join('')}</div>
      <div class="small">${d.paceChange==null?'':`Last quarter was ${Math.abs(Math.round(d.paceChange*100))}% ${d.paceChange>=0?'faster':'slower'} than the first.`}</div>`;
    const z=d.zones,zc=['var(--good)','#e3b505','var(--bad)','var(--neutral)'],zn=['In band','Soft miss','Hard miss','You stopped'],zv=[z.inBand,z.soft,z.hard,z.neutral];
    const range=`<h4>Range <span>${esc(rangeLabel(d.rangeScore))} · ${n0(d.rangeScore)}</span></h4>
      <div class="zones">${zv.map((v,i)=>`<div style="width:${(v*100).toFixed(1)}%;background:${zc[i]}"></div>`).join('')}</div>
      <div class="zl">${zv.map((v,i)=>`<span><i style="background:${zc[i]}"></i>${zn[i]} ${pc(v)}</span>`).join('')}</div>
      <div class="kv"><div><b>${n0(d.rangeMed)}</b><span>typical yd</span></div><div><b>${n0(d.rangeP90)}</b><span>far casts (90%)</span></div><div><b>${n0(d.rangeMax)}</b><span>max yd</span></div></div>
      <div class="small mute">Target for ${d.role==='flusher'?'a flusher: inside gun range':esc(coverName)+': '+d.band[0]+'–'+d.band[1]+' yd'}. Change targets in Settings.</div>`;
    const cov=`<h4>Coverage</h4><div class="kv"><div><b>${pc(d.coverage)}</b><span>ground covered</span></div><div><b>${n0(d.cellCount)}</b><span>${S.cellM} m cells</span></div><div><b>${pc(d.recrossPct)}</b><span>cells re-crossed</span></div></div>
      <div class="small">${d.worked} cells of worked cover (${S.workedSec}+ s spent in one cell). Measured against a ${S.corridorYd}-yd strip each side of your path, so ground you never walked toward doesn't count against the dog.</div>
      <div class="small" style="margin-top:6px">${d.casts?`<b>${d.casts}</b> casts averaging <b>${n0(d.castAvg)} yd</b> wide${d.castCV!=null?(d.castCV<0.45?', fairly even widths':', uneven widths'):''}.`:'Not enough side-to-side movement to count casts.'}</div>`;
    const wind=`<h4>Wind work ${d.wind?`<span>${n0(d.wind.score)}</span>`:''}</h4>${d.wind?`<div class="zones"><div style="width:${d.wind.into*100}%;background:var(--good)"></div><div style="width:${d.wind.cross*100}%;background:#e3b505"></div><div style="width:${d.wind.down*100}%;background:var(--bad)"></div></div>
      <div class="zl"><span><i style="background:var(--good)"></i>Into wind ${pc(d.wind.into)}</span><span><i style="background:#e3b505"></i>Across ${pc(d.wind.cross)}</span><span><i style="background:var(--bad)"></i>Downwind ${pc(d.wind.down)}</span></div>
      <div class="small mute">Share of running time by direction relative to the wind you entered. Random running scores about 75.</div>`:'<div class="small mute">Set the wind above to see this.</div>'}`;
    const move=`<h4>Movement</h4><div class="kv"><div><b>${n1(d.smMi)}</b><span>miles (raw ${n1(d.rawMi)})</span></div><div><b>${n1(d.mph)}</b><span>avg mph</span></div><div><b>${fH(d.hours)}</b><span>tracked</span></div></div>
      <div class="kv"><div><b>${d.counts.down}</b><span>birds down</span></div><div><b>${d.counts.bump}</b><span>bumps</span></div><div><b>${d.counts.retrieve}</b><span>retrieves</span></div></div>`;
    const det=d.role==='pointer'&&d.cands.length?`<p class="small mute">${d.reviewed?`Reviewed ${d.reviewed} of ${d.cands.length}: ${d.realCount} real point${d.realCount===1?'':'s'}, ${d.reviewed-d.realCount} not (${pc(d.detPrecision)} of reviewed stops were points).`:'Label the likely points below to check how well the point setting works.'}${d.detRecall!=null?` ${pc(d.detRecall)} of points you logged live were flagged.`:''}</p>`:'';
    const plist=d.role==='pointer'&&d.cands.length?`<details data-pts="${esc(d.name)}" ${st.openPts.has(d.name)?'open':''}><summary>Likely points (${d.cands.length})${d.cands.length-d.reviewed?` · ${d.cands.length-d.reviewed} to label`:''}</summary><div class="plist">${d.cands.map(p=>{const cur=p.label?p.label.type:null;
      return `<div class="prow" data-row="${esc(d.name)}|${p.t0}"><button data-fp="${p.t0}" data-la="${p.la}" data-lo="${p.lo}"><b>${fT(p.t0*1000,h.utcOffset,true)}</b><span>${p.dur}s · ${n0(p.distYd)} yd out</span><span class="grow"></span>${p.label&&!p.review?`<span class="ok">${esc(EVT[p.label.type].short)} (logged)</span>`:''}</button>
      <div class="lbls">${REVIEW_TYPES.map(([id,l])=>`<button class="lb ${cur===id&&p.review?'on '+EVT[id].cls:''}" data-lab="${id}" data-dog="${esc(d.name)}" data-t0="${p.t0}">${l}</button>`).join('')}</div></div>`;}).join('')}</div></details>`:'';
    return `<div class="dog ${ex?'ex':''}" style="--c:${esc(c)}"><h3>${esc(d.name)} <small>${roleTxt}</small></h3>
      ${ex?'<p class="small">Left out of trends for this hunt.</p>':''}${score}<div class="kv">${top}</div>${det}${plist}${cov}${pace}${range}${wind}${move}
      <label class="row small" style="margin-top:12px"><input type="checkbox" data-ex="${esc(d.name)}" ${ex?'':'checked'} style="min-height:0;width:20px;height:20px"> Count this dog in trends for this hunt</label></div>`;}).join('');
}
$('#dogCards').onclick=e=>{const l=e.target.closest('[data-lab]');if(l){labelPoint(l.dataset.dog,+l.dataset.t0,l.dataset.lab);return;}
  const b=e.target.closest('[data-fp]');if(b)focusPoint(+b.dataset.fp,+b.dataset.la,+b.dataset.lo);};
$('#dogCards').addEventListener('toggle',e=>{const d=e.target.closest&&e.target.closest('[data-pts]');if(!d)return;d.open?st.openPts.add(d.dataset.pts):st.openPts.delete(d.dataset.pts);},true);
function labelPoint(dog,t0,type){const A=st.anal[st.cur];const dd=A&&A.dogs.find(x=>x.name===dog);const c=dd&&dd.cands.find(x=>x.t0===t0);
  const old=c&&c.review;st.openPts.add(dog);
  if(old)delEvent(old.id);
  if(!old||old.type!==type){addEvent({t:t0*1000,type,dog,cand:t0,src:'review'});toast(EVT[type].label+' · '+dog);}else toast('Label removed');}
$('#dogCards').onchange=async e=>{const c=e.target.closest('[data-ex]');if(!c)return;const h=st.hunts[st.cur];const s=new Set(h.excluded||[]);c.checked?s.delete(c.dataset.ex):s.add(c.dataset.ex);h.excluded=[...s];await saveHunt(h);renderHunt(h.id);};
function renderHuntEvents(h){const ev=huntEvents(h);$('#hEvents').innerHTML=ev.length?ev.map(e=>feedRow(e,h.utcOffset)).join(''):'<div class="mute">No events logged during this hunt.</div>';}
$('#titleIn').onchange=async()=>{const h=st.hunts[st.cur];h.name=$('#titleIn').value.trim()||h.name;if(await saveHunt(h))toast('Renamed');};
function localToMs(h,hms){const d=new Date(h.startMs+h.utcOffset*3600e3);const [H,M,S]=hms.split(':').map(Number);let ms=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),H,M||0,S||0)-h.utcOffset*3600e3;
  if(ms<h.startMs-12*3600e3)ms+=864e5;return ms;}
$('#aeAdd').onclick=()=>{const h=st.hunts[st.cur];const v=$('#aeTime').value;if(!v){toast('Pick a time');return;}addEvent({t:localToMs(h,v),type:$('#aeType').value,dog:$('#aeDog').value,src:'manual'});toast('Event added');};
const WORDS={point:'point_birds',birds:'point_birds',empty:'point_empty',flush:'flush',find:'flush',bump:'bump',wild:'wild',down:'down',retrieve:'retrieve',note:'note'};
$('#pasteGo').onclick=()=>{const h=st.hunts[st.cur];let n=0,bad=0;const dogNames=Object.keys(st.dogs);
  for(const line of $('#pasteTxt').value.split('\n')){const m=line.trim().match(/^(\d{1,2}:\d{2}(?::\d{2})?)\s+(\w+)\s*(.*)$/);if(!m){if(line.trim())bad++;continue;}
    const type=WORDS[m[2].toLowerCase()];if(!type){bad++;continue;}const rest=m[3].trim();const dog=dogNames.find(d=>rest.toLowerCase().startsWith(d.toLowerCase()))||'';
    addEvent({t:localToMs(h,m[1]),type,dog,note:dog?rest.slice(dog.length).trim():rest,src:'paste'});n++;}
  $('#pasteTxt').value='';toast(n+' added'+(bad?', '+bad+' lines skipped':''));};
$('#tzBtn').onclick=async()=>{const h=st.hunts[st.cur];const v=await dialog('Time zone','<p>Hours from UTC where you hunted. Mountain daylight time is −6, Pacific daylight −7, Central daylight −5.</p><input id="tzIn" type="number" step="1" min="-12" max="14" value="'+h.utcOffset+'" style="width:100%">',[['Cancel',null],['Save','ok','primary']]);
  if(v){h.utcOffset=+$('#tzIn').value;await saveHunt(h);renderHunt(h.id);}};
$('#delHunt').onclick=async()=>{const h=st.hunts[st.cur];const ok=await dialog('Delete this hunt?','<p>Removes '+esc(h.name)+' and its tracks from your library. Logged events stay. You can import the GPX again later.</p>',[['Cancel',0],['Delete',1,'primary']]);
  if(!ok)return;try{chk(await tmo(sb.from('docs').delete().like('path','tracks/'+h.id+'%'),20000));await tmo(db.doc('hunts/'+h.id).delete());delete st.hunts[h.id];delete st.tracks[h.id];saveCache();location.hash='hunts';}
  catch(e){toast('Delete failed: no connection');}};

// ---------- trends ----------
const METRICS=[
  {id:'searchScore',label:'Search score',f:n0},{id:'findsPerHr',label:'Finds per hour',f:v=>(+v).toFixed(2)},{id:'pointSuccess',label:'Points with birds',f:pc,pct:true},
  {id:'coverage',label:'Ground covered',f:pc,pct:true},{id:'rangeScore',label:'Range score',f:n0,max:100},{id:'windScore',label:'Wind work score',f:n0,max:100},
  {id:'candPerHr',label:'Likely points per hour',f:v=>(+v).toFixed(1)},{id:'bumpsPerHr',label:'Bumps per hour',f:v=>(+v).toFixed(2)},{id:'downPerHr',label:'Birds down per hour',f:v=>(+v).toFixed(2)},
  {id:'castsPerHr',label:'Casts per hour',f:n0},{id:'castAvg',label:'Average cast width (yd)',f:n0},{id:'paceChange',label:'Pace change, first to last quarter',f:v=>(v>0?'+':'')+Math.round(v*100)+'%',signed:true},
  {id:'rangeMed',label:'Typical range (yd)',f:n0},{id:'rangeP90',label:'Far casts, 90% (yd)',f:n0},
  {id:'mph',label:'Average speed (mph)',f:n1},{id:'smMi',label:'Distance (mi)',f:n1},{id:'gunPct',label:'Time in gun range (flushers)',f:pc,pct:true}];
$('#tMetric').innerHTML=METRICS.map(m=>`<option value="${m.id}">${esc(m.label)}</option>`).join('');
let tSel=null;
async function renderTrends(){
  if(!tSel)tSel=new Set(LSget('tdogs',[]));
  const range=$('#tRange').value;const now=Date.now();
  const inRange=h=>{if(range==='all')return true;if(range==='365')return h.startMs>=now-365*864e5;const d=new Date();const y=d.getMonth()>=7?d.getFullYear():d.getFullYear()-1;return h.startMs>=Date.UTC(y,7,1)&&h.startMs<Date.UTC(y+1,1,1);};
  const hs=Object.values(st.hunts).filter(inRange).sort((a,b)=>a.startMs-b.startMs);
  const dogs=Object.keys(st.dogs);if(!tSel.size)dogs.forEach(d=>tSel.add(d));
  $('#tDogs').innerHTML=dogs.map(d=>`<button class="chip ${tSel.has(d)?'on':''}" data-td="${esc(d)}"><i style="background:${esc(dogCol(d))}"></i>${esc(d)}</button>`).join('');
  if(!hs.length){$('#tChart').innerHTML='';$('#tNote').textContent='No hunts in this range yet.';$('#tTable').innerHTML='';return;}
  $('#tNote').textContent='Loading tracks…';
  const rows=[];
  for(let i=0;i<hs.length;i++){const h=hs[i];try{analysis(h,await getTracks(h.id));}catch(e){continue;}
    $('#tNote').textContent='Loading tracks… '+(i+1)+' of '+hs.length;
    for(const d of st.anal[h.id].dogs)if(!d.excluded)rows.push({h,d});}
  if(st.view!=='trends')return;
  const M=METRICS.find(m=>m.id===$('#tMetric').value);$('#tTitle').textContent=M.label;
  drawTrend(hs,rows,M);
  const agg=dogs.filter(n=>tSel.has(n)).map(n=>{const r=rows.filter(x=>x.d.name===n);const hrs=r.reduce((a,x)=>a+x.d.hours,0);const sum=k=>r.reduce((a,x)=>a+(x.d.counts[k]||0),0);
    const wavg=k=>{let s=0,w=0;for(const x of r)if(x.d[k]!=null){s+=x.d[k]*x.d.hours;w+=x.d.hours;}return w?s/w:null;};
    const pb=sum('point_birds'),pe=sum('point_empty');
    return {n,hunts:r.length,hrs,mi:r.reduce((a,x)=>a+x.d.smMi,0),score:wavg('searchScore'),cov:wavg('coverage'),fph:hrs?(pb+sum('flush'))/hrs:null,ps:(pb+pe)?pb/(pb+pe):null,down:sum('down'),bph:hrs?sum('bump')/hrs:null,rng:wavg('rangeMed'),cast:wavg('castAvg'),role:st.dogs[n]?.role,gun:wavg('gunPct')};});
  $('#tTable').innerHTML=`<thead><tr><th>Dog</th><th>Hunts</th><th>Hours</th><th>Miles</th><th>Search score</th><th>Covered</th><th>Finds/hr</th><th>Points w/ birds</th><th>Birds down</th><th>Bumps/hr</th><th>Typical range</th><th>Cast width</th><th>In gun range</th></tr></thead><tbody>`+
    agg.map(a=>`<tr><td><b style="color:${esc(dogCol(a.n))}">●</b> ${esc(a.n)}</td><td>${a.hunts}</td><td>${n1(a.hrs)}</td><td>${n1(a.mi)}</td><td>${n0(a.score)}</td><td>${pc(a.cov)}</td><td>${a.fph==null?'–':a.fph.toFixed(2)}</td><td>${pc(a.ps)}</td><td>${a.down}</td><td>${a.bph==null?'–':a.bph.toFixed(2)}</td><td>${n0(a.rng)}</td><td>${n0(a.cast)}</td><td>${a.role==='flusher'?pc(a.gun):'–'}</td></tr>`).join('')+'</tbody>';
  $('#tNote').textContent=hs.length<8?'Only '+hs.length+' hunt'+(hs.length>1?'s':'')+' so far. Expect these numbers to swing a lot until each dog has 8–10. Watch whether search score tracks finds per hour; if it doesn\'t, change its weights.':'Each dot is one hunt. Averages are weighted by hours.';
}
let lastTrend=null;
function drawTrend(hs,rows,M){lastTrend=[hs,rows,M];const svg=$('#tChart');const W=svg.clientWidth||600,H=280,L=52,Rm=12,T=14,B=34;
  const sel=rows.filter(r=>tSel.has(r.d.name)&&r.d[M.id]!=null&&!(M.id==='gunPct'&&r.d.role!=='flusher'));
  const vals=sel.map(r=>r.d[M.id]);let mx=Math.max(...vals,M.pct?1:M.max||0.0001),mn=M.signed?Math.min(...vals,0):0;if(!M.pct&&!M.max){mx=mx>0?mx*1.1:0.1;}if(M.signed)mn=mn*1.1;
  const X=i=>hs.length===1?L+(W-L-Rm)/2:L+i*(W-L-Rm)/(hs.length-1),Y=v=>T+(H-T-B)*(1-(v-mn)/((mx-mn)||1));
  let g='';for(let k=0;k<=4;k++){const v=mn+(mx-mn)*k/4,y=Y(v);g+=`<line x1="${L}" x2="${W-Rm}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${L-6}" y="${y+4}" text-anchor="end" font-size="12" fill="var(--mute)">${esc(M.f(v))}</text>`;}
  const every=Math.ceil(hs.length/Math.max(1,Math.floor((W-L)/70)));
  hs.forEach((h,i)=>{if(i%every===0)g+=`<text x="${X(i)}" y="${H-10}" text-anchor="middle" font-size="12" fill="var(--mute)">${esc(new Date(h.startMs+h.utcOffset*3600e3).toLocaleDateString(undefined,{timeZone:'UTC',month:'short',day:'numeric'}))}</text>`;});
  for(const n of [...tSel]){const pts=sel.filter(r=>r.d.name===n).map(r=>[X(hs.indexOf(r.h)),Y(r.d[M.id])]);if(!pts.length)continue;const c=esc(dogCol(n));
    if(pts.length>1)g+=`<polyline points="${pts.map(p=>p.join(',')).join(' ')}" fill="none" stroke="${c}" stroke-width="2.5"/>`;
    g+=pts.map(p=>`<circle cx="${p[0]}" cy="${p[1]}" r="5" fill="${c}" stroke="var(--panel)" stroke-width="2"/>`).join('');}
  if(!sel.length)g+=`<text x="${W/2}" y="${H/2}" text-anchor="middle" fill="var(--mute)">${['findsPerHr','pointSuccess','bumpsPerHr','downPerHr'].includes(M.id)?'Needs logged events':M.id==='windScore'?'Set the wind on your hunts':'No data for these dogs'}</text>`;
  svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.innerHTML=g;}
const tro=new ResizeObserver(()=>{if(lastTrend&&st.view==='trends')drawTrend(...lastTrend);});tro.observe($('#tChart'));
$('#tRange').onchange=renderTrends;$('#tMetric').onchange=renderTrends;
$('#tDogs').onclick=e=>{const b=e.target.closest('[data-td]');if(!b)return;const n=b.dataset.td;tSel.has(n)?tSel.delete(n):tSel.add(n);if(!tSel.size)tSel.add(n);LSset('tdogs',[...tSel]);renderTrends();};

// ---------- settings ----------
const PF=[['pointMinSec','Stopped at least','seconds'],['pointRadiusYd','Moving no more than','yards while stopped (GPS drift allowance)'],['pointMinDistYd','At least','yards from you'],['handlerMinMph','You moving at least','mph in the 30 s before (if required)']];
const CF=[['cellM','Grid cell size','meters per square'],['corridorYd','Ground available','yards each side of your path counted as huntable'],['workedSec','Worked cover','seconds in one cell before it counts as worked'],['castHystYd','Cast threshold','yards past your line before a swing counts as a cast']];
const BF=[['Open','bandOpenLo','bandOpenHi'],['Mixed','bandMixedLo','bandMixedHi'],['Timber','bandTimberLo','bandTimberHi']];
const WF=[['wCov','Coverage weight','%'],['wRange','Range weight','%'],['wWind','Wind weight','%']];
const OF=[['smoothSec','Distance smoothing','seconds between samples; higher trims GPS jitter'],['matchWindowSec','Event match window','seconds a logged point can be from a flagged stop'],['handlerName','Your track name','as it appears in the GPX']];
const numIn=(k,v)=>`<input id="s_${k}" type="number" inputmode="decimal" step="any" value="${esc(v)}">`;
function renderSettings(){const S=st.settings;const rows=a=>a.map(([k,l,s])=>`<label for="s_${k}">${esc(l)}<span>${esc(s)}</span></label>${k==='handlerName'?`<input id="s_${k}" value="${esc(S[k])}">`:numIn(k,S[k])}`).join('');
  $('#acctEmail').textContent=(userEmail?'Signed in as '+userEmail+' · ':'')+'App version '+APP_VERSION;
  $('#setPoint').innerHTML=rows(PF)+`<label for="s_req">Only when you're still moving<span>A dog standing still while you've stopped is usually waiting, not pointing</span></label><select id="s_req"><option value="1" ${S.requireHandlerMoving?'selected':''}>Yes</option><option value="0" ${S.requireHandlerMoving?'':'selected'}>No</option></select>`;
  $('#setCov').innerHTML=rows(CF);
  $('#setBands').innerHTML=BF.map(([l,a,b])=>`<label>${l}<span>yards from you</span></label><div class="row" style="flex-wrap:nowrap;gap:6px">${numIn(a,S[a])}<span>–</span>${numIn(b,S[b])}</div>`).join('');
  $('#setW').innerHTML=rows(WF);
  $('#setOther').innerHTML=rows(OF);
  const ds=Object.values(st.dogs);
  $('#roster').innerHTML=ds.length?ds.map(d=>`<div class="drow" data-dn="${esc(d.name)}"><input type="color" value="${esc(dogCol(d.name))}" aria-label="Color" data-f="color"><b>${esc(d.name)}</b>
    <select data-f="role" aria-label="Role"><option value="pointer" ${d.role==='pointer'&&d.active!==false?'selected':''}>Pointer</option><option value="flusher" ${d.role==='flusher'&&d.active!==false?'selected':''}>Flusher</option><option value="retired" ${d.active===false?'selected':''}>Not active</option></select>
    <label class="gr small row" style="gap:6px"><input type="number" data-f="gun" value="${esc(d.gunRangeYd||20)}" style="width:64px" aria-label="Gun range"> yd gun</label></div>`).join(''):'<span class="mute">Dogs appear here after your first import.</span>';
}
$('#saveSet').onclick=async()=>{const S=st.settings;
  for(const [k] of [...PF,...CF,...WF])S[k]=$('#s_'+k).value===''?DEFAULT_SETTINGS[k]:+$('#s_'+k).value;
  for(const [,a,b] of BF){S[a]=+$('#s_'+a).value||DEFAULT_SETTINGS[a];S[b]=+$('#s_'+b).value||DEFAULT_SETTINGS[b];}
  for(const [k] of OF)S[k]=k==='handlerName'?($('#s_'+k).value.trim()||'Me'):(+$('#s_'+k).value||DEFAULT_SETTINGS[k]);
  if(S.cellM<5)S.cellM=5;S.requireHandlerMoving=$('#s_req').value==='1';
  for(const row of document.querySelectorAll('.drow')){const d=st.dogs[row.dataset.dn];const r=row.querySelector('[data-f=role]').value;d.active=r!=='retired';if(r!=='retired')d.role=r;d.gunRangeYd=+row.querySelector('[data-f=gun]').value||20;d.color=row.querySelector('[data-f=color]').value;}
  st.anal={};saveCache();
  try{await saveDoc('config/settings',S);await saveDoc('config/dogs',{dogs:st.dogs});toast('Saved. Hunts will recalculate.');}catch(e){toast('Saved on this phone only (no connection)');}};
$('#resetSet').onclick=()=>{const h=st.settings.handlerName;st.settings={...DEFAULT_SETTINGS,handlerName:h};renderSettings();toast('Defaults restored. Tap Save to keep them.');};
$('#copyCsv').onclick=async()=>{const rows=[['time_utc','dog','event','note','lat','lon','source']].concat(allEvents().map(e=>[new Date(e.t).toISOString(),e.dog||'',e.type,e.note||'',e.la??'',e.lo??'',e.src||'']));
  const csv=rows.map(r=>r.map(v=>{v=String(v);return /[",\n]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v;}).join(',')).join('\n');
  try{await navigator.clipboard.writeText(csv);toast(rows.length-1+' events copied');}catch(e){toast('Copy was blocked');}};

// ---------- routing ----------
function route(){if(!uid){showLogin();return;}
  const h=location.hash.slice(1)||'log';let v=h.startsWith('hunt-')?'hunt':h;if(!['log','hunts','hunt','trends','settings'].includes(v))v='log';
  const was=st.view;st.view=v;
  document.querySelectorAll('section.view').forEach(s=>s.classList.toggle('on',s.id==='v-'+v));
  document.querySelectorAll('#nav a').forEach(a=>a.classList.toggle('on',a.dataset.v===(v==='hunt'?'hunts':v)));
  if(v==='log')renderLog();else if(v==='hunts')renderHunts();else if(v==='hunt')renderHunt(h.slice(5));else if(v==='trends')renderTrends();else renderSettings();
  if(was!==v||v!=='hunt')window.scrollTo(0,0);setSync();}
function rerender(){if(!uid)return;if(st.view==='log')renderLog();else if(st.view==='hunt'&&st.cur&&st.hunts[st.cur]){renderHunt(st.cur);}else if(st.view==='hunts')renderHunts();setSync();}
window.addEventListener('hashchange',route);
async function reconnect(){if(!sb||!uid)return;if(!db){try{const r=await tmo(sb.auth.getSession(),8000);const s=r.data&&r.data.session;if(s){onSignedIn(s.user);return;}needsAuth=true;setSync();}catch(e){}return;}flush().then(rerender);}
window.addEventListener('online',reconnect);
$('#sync').addEventListener('click',()=>{if(needsAuth&&navigator.onLine)showLogin('Sign in to sync the taps saved on this phone.');});
window.addEventListener('offline',()=>{dbState='offline';setSync();});
setInterval(()=>{if(queue.length||delq.length){if(db)flush().then(rerender);else reconnect();}},20000);

// ---------- start ----------
(async()=>{
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
  try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist();}catch(e){}
  if(!CFG.supabaseUrl||!window.supabase){showLogin('This copy of Hunt Log isn\'t connected to a database yet (config.js is missing its Supabase settings).');return;}
  sb=window.supabase.createClient(CFG.supabaseUrl,CFG.supabaseAnonKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'hl-auth'}});
  sb.auth.onAuthStateChange((ev,s)=>{if(ev==='PASSWORD_RECOVERY')setTimeout(newPassword,300);if((ev==='SIGNED_IN'||ev==='TOKEN_REFRESHED'||ev==='INITIAL_SESSION')&&s&&s.user)onSignedIn(s.user);});
  let session=null;try{const r=await tmo(sb.auth.getSession(),6000);session=r.data&&r.data.session;}catch(e){}
  if(session)onSignedIn(session.user);else if(offlineMode()){needsAuth=navigator.onLine;setSync();}else if(!uid)showLogin();
})();
}
