// ===== Hunt Log analysis core =====
const EARTH=6371000, YD=0.9144, MI=1609.344;
const EVENT_TYPES=[
  {id:'point_birds',label:'Point – birds',short:'Point ✓',cls:'good',point:true,find:true},
  {id:'point_empty',label:'Point – no birds',short:'Point ✗',cls:'bad',point:true},
  {id:'flush',label:'Flush / find',short:'Flush',cls:'good',find:true},
  {id:'bump',label:'Bumped birds',short:'Bump',cls:'bad'},
  {id:'wild',label:'Wild flush',short:'Wild',cls:'neutral'},
  {id:'down',label:'Bird down',short:'Down',cls:'good'},
  {id:'retrieve',label:'Retrieve',short:'Retrieve',cls:'good'},
  {id:'note',label:'Note',short:'Note',cls:'neutral'},
  {id:'not_point',label:'Not a point',short:'Not a point',cls:'neutral',hidden:true}
];
const REVIEW_TYPES=[['point_birds','Birds'],['point_empty','No birds'],['wild','Wild flush'],['bump','Bump'],['not_point','Not a point']];
const REAL_POINT=new Set(['point_birds','point_empty','wild']);
const EVT=Object.fromEntries(EVENT_TYPES.map(e=>[e.id,e]));
const COVERS=[{id:'open',label:'Open'},{id:'mixed',label:'Mixed'},{id:'timber',label:'Timber'}];
const DEFAULT_SETTINGS={handlerName:'Me',smoothSec:10,pointMinSec:15,pointRadiusYd:7,pointMinDistYd:35,
  requireHandlerMoving:true,handlerMinMph:0.8,matchWindowSec:60,dtCapSec:10,
  cellM:20,corridorYd:100,workedSec:20,castHystYd:15,
  bandOpenLo:75,bandOpenHi:250,bandMixedLo:40,bandMixedHi:150,bandTimberLo:20,bandTimberHi:80,
  wCov:50,wRange:25,wWind:25};

function hav(la1,lo1,la2,lo2){
  const r=Math.PI/180,a=Math.sin((la2-la1)*r/2)**2+Math.cos(la1*r)*Math.cos(la2*r)*Math.sin((lo2-lo1)*r/2)**2;
  return 2*EARTH*Math.asin(Math.sqrt(a));
}
function bearing(la1,lo1,la2,lo2){const r=Math.PI/180,y=Math.sin((lo2-lo1)*r)*Math.cos(la2*r),x=Math.cos(la1*r)*Math.sin(la2*r)-Math.sin(la1*r)*Math.cos(la2*r)*Math.cos((lo2-lo1)*r);return (Math.atan2(y,x)/r+360)%360;}
function angDiff(a,b){const d=Math.abs(a-b)%360;return d>180?360-d:d;}
// local Web Mercator in ground meters (matches satellite imagery exactly)
function makeProj(lat0,lon0){const d=Math.PI/180,k=Math.cos(lat0*d),R=6378137,m=la=>Math.log(Math.tan(Math.PI/4+la*d/2)),m0=m(lat0);
  return (la,lo)=>[R*(lo-lon0)*d*k,R*(m0-m(la))*k];}

function makeUnproj(lat0,lon0){const d=Math.PI/180,k=Math.cos(lat0*d),R=6378137,m0=Math.log(Math.tan(Math.PI/4+lat0*d/2));
  return (x,y)=>{const lo=lon0+x/(R*k)/d,mm=m0-y/(R*k);return [(2*Math.atan(Math.exp(mm))-Math.PI/2)/d,lo];};}
// ---- GPX parsing (browser: DOMParser) ----
function parseGpxDoc(doc){
  const trks=[...doc.getElementsByTagName('trk')];
  const tracks=trks.map(trk=>{
    const name=(trk.getElementsByTagName('name')[0]?.textContent||'Track').trim();
    const t=[],la=[],lo=[],el=[];
    for(const p of trk.getElementsByTagName('trkpt')){
      const tm=p.getElementsByTagName('time')[0]; if(!tm) continue;
      const e=p.getElementsByTagName('ele')[0];
      t.push(Math.round(Date.parse(tm.textContent)/1000)); la.push(+p.getAttribute('lat')); lo.push(+p.getAttribute('lon'));
      el.push(e?Math.round(+e.textContent):0);
    }
    return {name,t,la,lo,el};
  }).filter(x=>x.t.length>1);
  return {tracks};
}
function thin(tr,minDt){
  const o={name:tr.name,t:[],la:[],lo:[],el:[]};let last=-1e12;
  for(let i=0;i<tr.t.length;i++){ if(tr.t[i]-last>=minDt||i===tr.t.length-1){o.t.push(tr.t[i]);o.la.push(tr.la[i]);o.lo.push(tr.lo[i]);o.el.push(tr.el[i]);last=tr.t[i];} }
  return o;
}
function encodeTrack(tr,chunk=3000){
  const out=[];
  for(let s=0;s<tr.t.length;s+=chunk){
    const d=[];let pt=0,pa=0,po=0,pe=0;
    for(let i=s;i<Math.min(s+chunk,tr.t.length);i++){
      const T=tr.t[i],A=Math.round(tr.la[i]*1e6),O=Math.round(tr.lo[i]*1e6),E=tr.el[i];
      d.push(T-pt,A-pa,O-po,E-pe);pt=T;pa=A;po=O;pe=E;
    }
    out.push(d);
  }
  return out;
}
function decodeTrack(name,chunks){
  const tr={name,t:[],la:[],lo:[],el:[]};
  for(const d of chunks){let pt=0,pa=0,po=0,pe=0;
    for(let i=0;i<d.length;i+=4){pt+=d[i];pa+=d[i+1];po+=d[i+2];pe+=d[i+3];tr.t.push(pt);tr.la.push(pa/1e6);tr.lo.push(po/1e6);tr.el.push(pe);}}
  return tr;
}
function idxAt(tr,t){let lo=0,hi=tr.t.length-1;if(t<=tr.t[0])return 0;if(t>=tr.t[hi])return hi;
  while(hi-lo>1){const m=(lo+hi)>>1;if(tr.t[m]<=t)lo=m;else hi=m;}return lo;}
function posAt(tr,t){
  const n=tr.t.length;if(t<=tr.t[0])return [tr.la[0],tr.lo[0]];if(t>=tr.t[n-1])return [tr.la[n-1],tr.lo[n-1]];
  const i=idxAt(tr,t),f=(t-tr.t[i])/((tr.t[i+1]-tr.t[i])||1);
  return [tr.la[i]+f*(tr.la[i+1]-tr.la[i]),tr.lo[i]+f*(tr.lo[i+1]-tr.lo[i])];
}
function wq(pairs,q){if(!pairs.length)return null;const s=pairs.slice().sort((a,b)=>a[0]-b[0]);const tot=s.reduce((a,p)=>a+p[1],0);let c=0;
  for(const p of s){c+=p[1];if(c>=q*tot)return p[0];}return s[s.length-1][0];}
function stillEpisodes(tr,radiusM,minSec){
  const eps=[];let i=0;const n=tr.t.length;
  while(i<n){let j=i;
    while(j+1<n&&hav(tr.la[i],tr.lo[i],tr.la[j+1],tr.lo[j+1])<radiusM)j++;
    const dur=tr.t[j]-tr.t[i];if(dur>=minSec)eps.push({i,j,t0:tr.t[i],t1:tr.t[j],dur});i=j+1;}
  return eps;
}
function huntWindow(tracks){let a=Infinity,b=-Infinity;for(const tr of tracks){a=Math.min(a,tr.t[0]);b=Math.max(b,tr.t[tr.t.length-1]);}return [a,b];}
function bbox(tracks){let s=90,n=-90,w=180,e=-180;for(const t of tracks)for(let i=0;i<t.t.length;i++){s=Math.min(s,t.la[i]);n=Math.max(n,t.la[i]);w=Math.min(w,t.lo[i]);e=Math.max(e,t.lo[i]);}return {s,n,w,e};}
function handlerMoving(handler,t){if(!handler)return true;const a=posAt(handler,t-20),b=posAt(handler,t+20);return hav(a[0],a[1],b[0],b[1])>15;}
function corridorCells(handler,proj,cs,rM){const set=new Set();if(!handler)return set;const rc=Math.ceil(rM/cs);let lx=null,ly=null;
  for(let i=0;i<handler.t.length;i++){const [x,y]=proj(handler.la[i],handler.lo[i]);if(lx!==null&&Math.hypot(x-lx,y-ly)<cs/2)continue;lx=x;ly=y;
    const ci=Math.floor(x/cs),cj=Math.floor(y/cs);
    for(let di=-rc;di<=rc;di++)for(let dj=-rc;dj<=rc;dj++){if(Math.hypot((ci+di+0.5)*cs-x,(cj+dj+0.5)*cs-y)<=rM)set.add((ci+di)+','+(cj+dj));}}
  return set;}
function windSplit(tr,S,fromDeg){ // share of moving time into / across / down wind
  let into=0,cross=0,down=0;const t0=tr.t[0],t1=tr.t[tr.t.length-1];let p=posAt(tr,t0);
  for(let t=t0+S.smoothSec;t<=t1;t+=S.smoothSec){const q=posAt(tr,t);const d=hav(p[0],p[1],q[0],q[1]);
    if(d/S.smoothSec>0.8){const a=angDiff(bearing(p[0],p[1],q[0],q[1]),fromDeg);if(a<=45)into+=1;else if(a<=135)cross+=1;else down+=1;}p=q;}
  const tot=into+cross+down;return tot?{into:into/tot,cross:cross/tot,down:down/tot,score:100*(into+cross)/tot}:null;}
function bandFor(S,role,gun,cover){if(role==='flusher')return [0,gun];const c=cover||'mixed';
  return c==='open'?[S.bandOpenLo,S.bandOpenHi]:c==='timber'?[S.bandTimberLo,S.bandTimberHi]:[S.bandMixedLo,S.bandMixedHi];}
function grade(s){return s==null?'':s>=80?'A':s>=65?'B':s>=50?'C':s>=35?'D':'F';}

// ---- main analysis for one dog ----
function analyzeDog(dog,handler,S,profile,events,ctx){
  const role=(profile&&profile.role)||'pointer', gunYd=(profile&&profile.gunRangeYd)||20;
  const n=dog.t.length,cap=S.dtCapSec;
  let raw=0,dur=0;
  for(let i=1;i<n;i++){raw+=hav(dog.la[i-1],dog.lo[i-1],dog.la[i],dog.lo[i]);dur+=Math.min(cap,dog.t[i]-dog.t[i-1]);}
  // smoothed path + pace quarters
  const t0=dog.t[0],t1=dog.t[n-1];let sm=0,prev=posAt(dog,t0);const sp=[];const qd=[0,0,0,0],qt=[0,0,0,0];
  for(let t=t0+S.smoothSec;t<=t1;t+=S.smoothSec){const p=posAt(dog,t);const d=hav(prev[0],prev[1],p[0],p[1]);sm+=d;sp.push(d/S.smoothSec);
    const qi=Math.min(3,Math.floor((t-S.smoothSec/2-t0)/((t1-t0)/4)));qd[qi]+=d;qt[qi]+=S.smoothSec;prev=p;}
  const spS=sp.slice().sort((a,b)=>a-b);const maxSp=spS.length?spS[Math.min(spS.length-1,Math.floor(0.995*(spS.length-1)))]:0;
  const pace=qd.map((d,i)=>qt[i]?d/MI/(qt[i]/3600):0);
  const paceChange=pace[0]?(pace[3]-pace[0])/pace[0]:null;
  // range, cast, range score
  const band=bandFor(S,role,gunYd,ctx.cover);const softLo=band[0]*0.75,softHi=role==='flusher'?band[1]*1.5:band[1]*1.25;
  const rng=[],lat=[];let inGun=0,in2Gun=0,wsum=0,zIn=0,zSoft=0,zHard=0,zNeu=0;
  const H=S.castHystYd;let side=0,ext=null,lastT=null;const extremes=[];
  for(let i=0;i<n;i++){
    const w=i<n-1?Math.min(cap,dog.t[i+1]-dog.t[i]):2,t=dog.t[i];
    if(!handler)continue;
    const h=posAt(handler,t);const dy=hav(dog.la[i],dog.lo[i],h[0],h[1])/YD;
    rng.push([dy,w]);wsum+=w;if(dy<=gunYd)inGun+=w;if(dy<=2*gunYd)in2Gun+=w;
    const a=posAt(handler,t-20),b=posAt(handler,t+20);const moving=hav(a[0],a[1],b[0],b[1])>15;
    if(!moving){zNeu+=w;}else if(dy>=band[0]&&dy<=band[1])zIn+=w;else if(dy>=softLo&&dy<=softHi)zSoft+=w;else zHard+=w;
    if(moving){
      const k=Math.cos(h[0]*Math.PI/180),hx=(b[1]-a[1])*k,hy=b[0]-a[0],hl=Math.hypot(hx,hy);
      const dx=(dog.lo[i]-h[1])*k,dyy=dog.la[i]-h[0];
      const v=(hx*dyy-hy*dx)/hl*111320/YD; // signed lateral offset, yards
      lat.push([Math.abs(v),w]);
      if(lastT!==null&&t-lastT>30){side=0;ext=null;}
      lastT=t;
      if(side>=0&&v<=-H){if(side===1)extremes.push(ext);side=-1;ext=v;}
      else if(side<=0&&v>=H){if(side===-1)extremes.push(ext);side=1;ext=v;}
      else if(side===1)ext=Math.max(ext,v);else if(side===-1)ext=Math.min(ext,v);
    }
  }
  const castW=[];for(let k=1;k<extremes.length;k++)castW.push(Math.abs(extremes[k]-extremes[k-1]));
  const castAvg=castW.length?castW.reduce((a,b)=>a+b,0)/castW.length:null;
  const castCV=castW.length>2?Math.sqrt(castW.reduce((a,b)=>a+(b-castAvg)**2,0)/castW.length)/castAvg:null;
  const zt=zIn+zSoft+zHard;const rangeScore=zt?100*(zIn+0.5*zSoft)/zt:null;const zAll=zt+zNeu||1;
  // coverage grid
  const cs=S.cellM,P=ctx.proj,cells=new Map();
  const mark=(x,y,t,dt)=>{const i=Math.floor(x/cs),j=Math.floor(y/cs),key=i+','+j;let c=cells.get(key);
    if(!c){c={i,j,dwell:0,visits:1,last:t};cells.set(key,c);}else{if(t-c.last>30)c.visits++;c.last=t;}c.dwell+=dt;};
  let pxy=null;
  for(let i=0;i<n;i++){const xy=P(dog.la[i],dog.lo[i]);const dt=i<n-1?Math.min(cap,dog.t[i+1]-dog.t[i]):0;
    if(pxy){const L=Math.hypot(xy[0]-pxy[0],xy[1]-pxy[1]),st=Math.floor(L/(cs/2));
      for(let s=1;s<st;s++){const f=s/st;mark(pxy[0]+f*(xy[0]-pxy[0]),pxy[1]+f*(xy[1]-pxy[1]),dog.t[i-1]+f*(dog.t[i]-dog.t[i-1]),0);}}
    mark(xy[0],xy[1],dog.t[i],dt);pxy=xy;}
  let inCor=0,recross=0,worked=0;const cellList=[];
  for(const [key,c] of cells){if(ctx.corridor.has(key))inCor++;if(c.visits>=2)recross++;const wk=c.dwell>=S.workedSec;if(wk)worked++;cellList.push([c.i,c.j,wk?1:0]);}
  const coverage=ctx.corridor.size?inCor/ctx.corridor.size:null;
  // wind
  const wind=ctx.wind!=null?windSplit(dog,S,ctx.wind):null;
  // likely points
  const cands=[];
  if(role==='pointer'){
    for(const e of stillEpisodes(dog,S.pointRadiusYd*YD,S.pointMinSec)){
      let far=Infinity;
      if(handler){const h=posAt(handler,e.t0);far=hav(dog.la[e.i],dog.lo[e.i],h[0],h[1])/YD;}
      if(far<S.pointMinDistYd)continue;
      let hmph=null;
      if(handler){const a=posAt(handler,e.t0-30),b=posAt(handler,e.t0);hmph=hav(a[0],a[1],b[0],b[1])/30/0.44704;}
      if(S.requireHandlerMoving&&hmph!==null&&hmph<S.handlerMinMph)continue;
      cands.push({t0:e.t0,t1:e.t1,dur:e.dur,distYd:far,la:dog.la[e.i],lo:dog.lo[e.i]});
    }
  }
  const evs=(events||[]).filter(e=>e.dog===dog.name&&e.t/1000>=t0-300&&e.t/1000<=t1+300).sort((a,b)=>a.t-b.t);
  const pointEvs=evs.filter(e=>EVT[e.type]&&EVT[e.type].point&&e.cand==null);
  const revs=evs.filter(e=>e.cand!=null);
  for(const c of cands){
    let best=null;for(const e of revs){const d=Math.abs(e.cand-c.t0);if(d<=S.matchWindowSec&&(!best||d<Math.abs(best.cand-c.t0)))best=e;}
    c.review=best;c.label=best||pointEvs.find(e=>Math.abs(e.t/1000-c.t0)<=S.matchWindowSec)||null;
    c.match=c.label&&REAL_POINT.has(c.label.type)?c.label:null;c.rejected=!!(c.label&&!REAL_POINT.has(c.label.type));}
  const matchedEv=pointEvs.filter(e=>cands.some(c=>Math.abs(e.t/1000-c.t0)<=S.matchWindowSec)).length;
  const reviewed=cands.filter(c=>c.label).length,realCount=cands.filter(c=>c.match).length;
  const cnt=id=>evs.filter(e=>e.type===id).length;
  const hours=dur/3600;const pb=cnt('point_birds'),pe=cnt('point_empty'),fl=cnt('flush');
  // composite search score: weights renormalized over the parts we have
  const parts=[[coverage!=null?coverage*100:null,S.wCov],[rangeScore,S.wRange],[wind?wind.score:null,S.wWind]].filter(p=>p[0]!=null&&p[1]>0);
  const wt=parts.reduce((a,p)=>a+p[1],0);const searchScore=wt?parts.reduce((a,p)=>a+p[0]*p[1],0)/wt:null;
  return {name:dog.name,role,gunYd,hours,rawMi:raw/MI,smMi:sm/MI,mph:hours?sm/MI/hours:0,maxMph:maxSp/0.44704,
    pace,paceChange,
    rangeMed:wq(rng,0.5),rangeP90:wq(rng,0.9),rangeMax:rng.length?Math.max(...rng.map(r=>r[0])):null,rangeAvg:wsum?rng.reduce((a,r)=>a+r[0]*r[1],0)/wsum:null,
    band,rangeScore,zones:{inBand:zIn/zAll,soft:zSoft/zAll,hard:zHard/zAll,neutral:zNeu/zAll},
    castP90:wq(lat,0.9),casts:castW.length,castsPerHr:hours?castW.length/hours:0,castAvg,castCV,
    coverage,cellCount:cells.size,recrossPct:cells.size?recross/cells.size:null,worked,cellList,
    wind,windScore:wind?wind.score:null,searchScore,grade:grade(searchScore),
    gunPct:wsum?inGun/wsum:null,gun2Pct:wsum?in2Gun/wsum:null,
    cands,candPerHr:hours?cands.length/hours:0,events:evs,
    counts:Object.fromEntries(EVENT_TYPES.map(x=>[x.id,cnt(x.id)])),
    finds:pb+fl,findsPerHr:hours?(pb+fl)/hours:0,bumpsPerHr:hours?cnt('bump')/hours:0,downPerHr:hours?cnt('down')/hours:0,
    pointSuccess:(pb+pe)?pb/(pb+pe):null,
    reviewed,realCount,detPrecision:reviewed?realCount/reviewed:null,
    detRecall:pointEvs.length?matchedEv/pointEvs.length:null};
}

function analyzeHunt(hunt,tracks,S,dogs,events){
  const hName=(S.handlerName||'Me').toLowerCase();
  const handler=tracks.find(t=>t.name.toLowerCase()===hName)||null;
  const ex=new Set(hunt.excluded||[]);
  const proj=makeProj(hunt.lat,hunt.lon);
  const corridor=corridorCells(handler,proj,S.cellM,S.corridorYd*YD);
  const wind=hunt.wind&&hunt.wind.from!=null&&hunt.wind.from!==''?+hunt.wind.from:null;
  const ctx={proj,corridor,cover:hunt.cover||'mixed',wind};
  const res=tracks.filter(t=>t!==handler).map(t=>{const r=analyzeDog(t,handler,S,dogs[t.name],events,ctx);r.excluded=ex.has(t.name);return r;});
  let hRaw=0;if(handler)for(let i=1;i<handler.t.length;i++)hRaw+=hav(handler.la[i-1],handler.lo[i-1],handler.la[i],handler.lo[i]);
  const team=new Set();for(const d of res)if(!d.excluded)for(const c of d.cellList){const k=c[0]+','+c[1];if(corridor.has(k))team.add(k);}
  return {handler,handlerMi:hRaw/MI,dogs:res,corridorCells:corridor.size,teamCoverage:corridor.size?team.size/corridor.size:null,
    handlerWind:handler&&wind!=null?windSplit(handler,S,wind):null};
}
function guessOffset(lon,ms){const d=new Date(ms),m=d.getUTCMonth();let o=Math.round(lon/15);if(o<-12)o=-12;if(lon<-30&&lon>-170&&m>=2&&m<=10)o+=1;return o;}
if(typeof module!=='undefined')module.exports={parseGpxDoc,thin,encodeTrack,decodeTrack,analyzeHunt,huntWindow,guessOffset,DEFAULT_SETTINGS,EVENT_TYPES,stillEpisodes,hav,YD,makeProj,makeUnproj,bbox};
