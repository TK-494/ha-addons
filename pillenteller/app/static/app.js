{
const $=i=>document.getElementById(i),E=1e-9;
const num=s=>{s=String(s).trim().replace(',','.');return /^\d*\.?\d+$/.test(s)?+s:NaN};
const r2=x=>Math.round(x*100)/100,nf=x=>r2(x).toLocaleString('nl-NL',{maximumFractionDigits:2});
const pl=(x,a,b)=>nf(x)+' '+(r2(x)>0&&r2(x)<=1?a:b);
const add=(d,i)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+i);
const fmt=d=>d.toLocaleDateString('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
const iso=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const today=()=>add(new Date(),0);
const parse=s=>{const[y,m,d]=String(s).split('-').map(Number);return new Date(y,m-1,d)};
// gap = aantal dagen dat één inname dekt
const gapOf=(n,u)=>u==='day'?1/n:u==='week'?7/n:u==='edays'?n:n/24;
const upto=(days,gap)=>Math.ceil(days/gap-E); // innames in de eerste zoveel dagen
const DAY=864e5,between=(a,b)=>Math.round((b-a)/DAY);
// 'Om de dag' met ochtend en avond gekozen = twee innames op die dag.
const perDay=m=>m.unit==='edays'?Math.max(1,timesOf(m).length):1;
// Fasen: eerst de opbouwstappen, daarna de vaste dosering. Geeft innames op dag i na de teldatum.
function schedule(m,s){
  const ph=[];let from=0,off=0;
  if(m.build){
    off=between(parse(m.bstart),s);
    for(const x of m.steps){const len=num(x.days);ph.push({from,len,per:num(x.per),gap:gapOf(num(x.num),x.unit),x});from+=len}
  }
  ph.push({from,len:Infinity,per:num(m.per),gap:gapOf(num(m.num),m.unit),n:perDay(m)});
  const phase=i=>i+off<0?null:ph.find(p=>i+off<p.from+p.len);
  const at=i=>{const p=phase(i);if(!p)return{c:0,per:0};const k=i+off-p.from;return{c:(upto(k+1,p.gap)-upto(k,p.gap))*(p.n||1),per:p.per}};
  return{at,phase,off,ph};
}
function calc(m){
  const back=m.mode==='start',t0=iso(today());
  // terugrekenen: doe alsof je vandaag start, en schuif daarna naar de einddatum
  if(back)m={...m,start:t0,bstart:t0};
  const stock=num(m.stock),s=parse(m.start);
  let bad=!(stock>=0)?'Vul in hoeveel pillen je hebt.':!(num(m.per)>0)?'Vul in hoeveel pillen je per keer neemt.':!(num(m.num)>0)?'Vul in hoe vaak je ze neemt.':isNaN(s)?'Kies een teldatum.':'';
  if(!bad&&m.build){
    if(isNaN(parse(m.bstart)))bad='Kies wanneer de opbouw begint.';
    const i=m.steps.findIndex(x=>!(num(x.days)>0&&Number.isInteger(num(x.days))&&num(x.per)>0&&num(x.num)>0));
    if(!bad&&i>=0)bad='Vul opbouwstap '+(i+1)+' helemaal in, met hele dagen.';
  }
  if(!bad&&back&&isNaN(parse(m.end)))bad='Kies wanneer alles op moet zijn.';
  if(bad)return{bad};
  const sch=schedule(m,s),gone=Math.max(0,between(s,today()));
  let left=stock,now=stock,doses=0,extra=0,total=-1,last=0;
  for(let i=0;i<=36500;i++){
    if(i===gone)now=left;
    const{c,per}=sch.at(i);if(!c)continue;
    const k=Math.min(c,Math.floor(left/per+1e-6));
    if(k)last=i;doses+=k;left=Math.max(0,left-k*per);
    if(k<c){total=i;extra=k;break}
  }
  if(total<0)return{bad:'Dat is meer dan 100 jaar. Klopt de invoer?'};
  if(gone>total)now=left;
  if(!doses)total=0;
  if(back){
    if(!doses)return{bad:'Niet genoeg voor één inname.'};
    const end=parse(m.end),go=add(end,-last);
    return{back,sch,gone:0,now:stock,left,last,end,go,wait:between(today(),go),extra,due:sch.at(total).c};
  }
  return{sch,doses,total,gone,s,days:Math.max(0,total-gone),now,extra,left};
}
const needed=(r,g)=>{let t=0;for(let i=r.gone;i<r.gone+g;i++){const{c,per}=r.sch.at(i);t+=c*per}return t};
const often=x=>{const n=num(x.num),t=nf(n),k=x.times?perDay(x):1;return x.unit==='day'?t+' keer per dag':x.unit==='week'?t+' keer per week':x.unit==='edays'?(n===1?'elke dag':n===2?'om de dag':n===7?'elke week':'elke '+t+' dagen')+(k>1?', '+k+' keer':''):'elke '+t+' uur'};
let seq=0;
const fresh=o=>({name:'',stock:'',per:'1',num:'1',unit:'day',start:iso(today()),mode:'last',end:'',times:'',meal:'',mealmin:'',sleepmin:'',build:false,bstart:iso(today()),steps:[],...o,id:'m'+ ++seq});
const FIELDS=['name','stock','per','num','unit','start','bstart','mode','end','times','meal','mealmin','sleepmin'],SF=['days','per','num','unit'];
let meds=[],goal='21',removed=null,sorting=false;
const title=(m,i)=>m.name.trim()||'Medicijn '+(i+1);
const state=()=>({meds:meds.map(m=>({...Object.fromEntries(FIELDS.map(f=>[f,m[f]])),build:m.build,steps:m.steps.map(x=>({...x}))})),goal});
// Opslaan op de server. rev voorkomt dat twee apparaten elkaars lijst ongemerkt overschrijven.
let rev=null,dirty=false,busy=false,timer=0;
const say=(t,err)=>{$('status').textContent=t;$('status').className=err?'err':''};
const api=async(o)=>{const r=await fetch('api/state',o);let d;try{d=await r.json()}catch{throw Error('Home Assistant gaf geen bruikbaar antwoord ('+r.status+').')}return{r,d}};
function save(){if(rev===null)return;dirty=true;say('Opslaan…');clearTimeout(timer);timer=setTimeout(flush,400)}
async function flush(leaving){
  if(!dirty||busy||rev===null)return;
  clearTimeout(timer);busy=true;dirty=false;let retry=false;
  try{
    const{r,d}=await api({method:'PUT',keepalive:leaving===true,headers:{'Content-Type':'application/json'},body:JSON.stringify({...state(),rev})});
    if(r.ok){rev=d.rev;if(!dirty)say('Opgeslagen')}
    else if(r.status===409){dirty=false;apply(d.state);say('De lijst was intussen op een ander apparaat gewijzigd. Je ziet nu die versie; je laatste wijziging is niet bewaard.',true)}
    else{dirty=true;say('Niet opgeslagen: '+(d.error||r.status),true)}
  }catch(e){dirty=true;retry=true;say('Niet opgeslagen. Geen verbinding met Home Assistant; ik probeer het opnieuw.',true)}
  busy=false;
  if(retry)timer=setTimeout(flush,5000);else if(dirty&&!$('status').className)flush();
}
async function refresh(){
  if(dirty||busy)return;
  try{
    const{r,d}=await api({cache:'no-store'});
    if(!r.ok)throw Error(d.error||'Fout '+r.status);
    if(dirty||busy)return;
    if(d.rev!==rev)apply(d);
    say('');
  }catch(e){say('Laden mislukt: '+e.message+(rev===null?' Wijzigingen worden niet bewaard. Open de app opnieuw.':''),true)}
}
const units=[['day','keer per dag'],['week','keer per week'],['edays','dagen per keer'],['ehours','uur per inname']];
const TIMES=[['ochtend','Ochtend'],['middag','Middag'],['avond','Avond'],['slapen','Slapen']];
const MEALS=[['voor','Ervoor'],['tijdens','Tijdens'],['na','Erna'],['','Maakt niet uit']];
const timesOf=m=>TIMES.map(t=>t[0]).filter(t=>m.times.split(',').includes(t));

// ---- Tekenen. Elk scherm is een HTML-string; morph() werkt alleen bij wat veranderd is,
// zodat focus, toetsenbord en getypte tekst blijven staan.
const ICON={
  ochtend:'M3 18h18M7 18a5 5 0 0 1 10 0M12 4v5M9.5 6.5 12 4l2.5 2.5M4.5 11.5l1.6 1.2M19.5 11.5l-1.6 1.2',
  middag:'M12 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8',
  avond:'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
  slapen:'M3 19V6M3 16h18M21 19v-5a3 3 0 0 0-3-3h-7v5M7 9.500a1.800 1.800 0 1 0 0 3.600 1.800 1.800 0 0 0 0-3.600',
  eten:'M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21v-7M17 14c-2 0-3-2-3-5.500S15.500 3 17 3Z',
  cal:'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',plus:'M12 5v14M5 12h14',min:'M5 12h14',terug:'M15 5l-7 7 7 7',verder:'M9 5l7 7-7 7',
  sort:'M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4',meer:'M5 12h.01M12 12h.01M19 12h.01',weg:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  trap:'M3 20h5v-5h6v-5h7',vlag:'M6 21V4h12l-3 4 3 4H6',doos:'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  klok:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',op:'M12 19V5M6 11l6-6 6 6',neer:'M12 5v14M6 13l6 6 6-6',klaar:'M5 12.500l5 5 9-11'};
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const ic=(n,s=22,l)=>`<svg ${l?`role="img" aria-label="${l}"`:'aria-hidden="true"'} width="${s}" height="${s}" viewBox="0 0 24 24"><path d="${ICON[n]}"></path></svg>`;
const bid=a=>'b-'+a.replace(/[^\w-]/g,'_');
const btn=(a,icon,label,cls='')=>`<button type="button" class="ib ${cls}" id="${bid(a)}" data-a="${a}" aria-label="${esc(label)}">${ic(icon)}</button>`;
const pick1=(a,on,html,cls='chip')=>`<button type="button" class="${cls}" id="${bid(a)}" data-a="${a}" aria-pressed="${on}">${html}</button>`;
const field=(k,v,label,attrs='inputmode="decimal"')=>`<input id="i-${k.replace(/\./g,'-')}" data-k="${k}" value="${esc(v)}" aria-label="${esc(label)}" autocomplete="off" ${attrs}>`;
const stepper=(k,v,label,mode='numeric')=>`<div class="stepper">${btn('add/'+k+'/-1','min',label+': minder')}${field(k,v,label,`inputmode="${mode}"`)}${btn('add/'+k+'/1','plus',label+': meer')}</div>`;
const line=(label,ctl,sub='')=>`<div class="line"><span class="lb">${label}${sub?`<small>${sub}</small>`:''}</span>${ctl}</div>`;
const freq=(p,x,name)=>`<div class="freq">${line('Hoe vaak?',stepper(p+'num',x.num,name+', aantal'))}<select id="i-${p.replace(/\./g,'-')}unit" data-k="${p}unit" data-v="${x.unit}" aria-label="${name}, soort">${units.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>`;
const sh=(d,wd)=>d.toLocaleDateString('nl-NL',{...(wd?{weekday:'short'}:{}),day:'numeric',month:'short',...(Math.abs(between(today(),d))>300?{year:'numeric'}:{})});
const half=x=>r2(x)%1===.5?(x>=1?nf(Math.floor(x)):'')+'½':nf(x);
const word=(n,a,b)=>n===1?a:b;

function info(r,wd){
  if(r.back){
    if(r.wait>0)return{big:nf(r.wait),unit:word(r.wait,'dag','dagen'),icon:'vlag',txt:'tot de start'+(wd?', '+sh(r.go,1):''),low:false};
    if(!r.wait)return{big:'Vandaag',unit:'',icon:'vlag',txt:'starten',low:false};
    return{big:nf(-r.wait),unit:word(-r.wait,'dag','dagen'),icon:'vlag',txt:'te laat, start was '+sh(r.go),low:true};
  }
  const low=r.days<7,end=r.total?add(r.s,r.total-1):null;
  return{big:nf(r.days),unit:word(r.days,'dag','dagen'),low,icon:low?'doos':'cal',
    txt:r.days?(low&&!wd?'nieuwe vóór '+sh(add(r.s,r.total)):'t/m '+sh(end,wd)):!r.doses?'te weinig voor één keer':r.total?'was genoeg t/m '+sh(end):'te weinig voor vandaag'};
}
function vis(r){
  if(!r.back)return`<div class="dots" role="img" aria-label="${Math.min(28,r.days)} van de komende 28 dagen gedekt">${Array.from({length:28},(_,i)=>`<i${i<r.days?' class="on"':''}></i>`).join('')}</div>`;
  const late=r.wait<0,len=r.last+1;
  return`<div class="tl" role="img" aria-label="Vandaag ${sh(today())}, starten ${sh(r.go)}, alles op ${sh(r.end)}">${r.wait>0?`<div data-css="flex-grow:${r.wait}"><span class="way"><i></i></span><b>vandaag</b></div>`:''}<div class="run" data-css="flex-grow:${len}"><span class="bar"></span><b><span>${r.wait?'start '+sh(r.go):'vandaag'}</span><span>op ${sh(r.end)}</span></b></div></div>`;
}
const big=(i,wd)=>`<div class="top"><div class="big${i.unit?'':' word'}">${i.big}${i.unit?`<span> ${i.unit}</span>`:''}</div><div class="til">${wd?'':ic(i.icon,20)}<span>${i.txt}</span></div></div>`;
function moments(m){
  const mins=v=>num(v)>0?nf(num(v))+' min':'',t=timesOf(m),day=t.filter(x=>x!=='slapen');
  const a=day.map(x=>ic(x,22,TIMES.find(y=>y[0]===x)[1]));
  if(m.meal)a.push(`<span>${m.meal==='tijdens'?'':(mins(m.mealmin)+' '+m.meal).trim()}${ic('eten',22,m.meal==='tijdens'?'tijdens het eten':'het eten')}</span>`);
  if(t.includes('slapen'))a.push(`<span>${mins(m.sleepmin)}${ic('slapen',22,'voor het slapen')}</span>`);
  return a.join('');
}
function detail(m,r){
  const b=[];
  if(r.back){
    b.push(r.last?'Start '+pl(r.last,'dag','dagen')+' van tevoren, op '+fmt(r.go)+'.':'Start op de dag zelf: '+fmt(r.go)+'.');
    b.push(r.wait>=0?'Je neemt de laatste op '+fmt(r.end)+'.':'Begin je vandaag, dan is alles op op '+fmt(add(today(),r.last))+'.');
    if(r.extra)b.push('Op die laatste dag heb je '+pl(r.extra,'inname','innames')+' in plaats van '+r.due+'.');
    if(r.left>E)b.push('Het komt niet precies uit: '+pl(r.left,'pil','pillen')+' blijft over.');
    return b.join(' ');
  }
  if(m.build){
    const p=r.sch.phase(r.gone),bs=parse(m.bstart),k=r.sch.ph.indexOf(p);
    if(!p)b.push('De opbouw begint op '+fmt(bs)+'.');
    else if(p.x)b.push((r.s>today()?'Op de teldatum':'Nu')+' stap '+(k+1)+' van '+m.steps.length+': '+pl(p.per,'pil','pillen')+', '+often(p.x)+'. Vanaf '+fmt(add(bs,p.from+p.len))+(r.sch.ph[k+1].x?' stap '+(k+2):' de vaste dosering')+'.');
    else b.push('De opbouw is klaar.');
  }
  if(r.days&&r.days<7)b.push('Zorg voor nieuwe vóór '+fmt(add(r.s,r.total))+'.');
  if(r.extra&&r.gone<=r.total)b.push('Op '+fmt(add(r.s,r.total))+' heb je nog '+pl(r.extra,'inname','innames')+'.');
  if(r.left>E)b.push(pl(r.left,'pil','pillen')+' over, te weinig voor een inname.');
  return b.join(' ');
}
const result=(m,r)=>r.bad?`<section class="res none"><p>${r.bad}</p></section>`:(i=>`<section class="res${i.low?' low':''}">${big(i,1)}${vis(r)}</section>`)(info(r,1))+`<p class="note">${esc(detail(m,r))}</p>`;

let view={p:'list'},sel=0,openFreq=false,shown='',listY=0;
const cur=()=>meds.find(m=>m.id===view.id);

function listHtml(){
  const rs=meds.map(calc),g=num(goal),gok=g>0&&g<=36500,two=meds.length>1;
  const cards=meds.map((m,i)=>{
    const r=rs[i],n=esc(title(m,i)),x=r.bad?null:info(r);
    if(sorting)return`<article class="card mv" id="${m.id}"><h2>${n}</h2><div class="move"><button type="button" class="ib" data-a="move/${m.id}/-1" id="b-up-${m.id}" aria-label="${n} omhoog"${i?'':' disabled'}>${ic('op')}</button><button type="button" class="ib" data-a="move/${m.id}/1" id="b-dn-${m.id}" aria-label="${n} omlaag"${i<meds.length-1?'':' disabled'}>${ic('neer')}</button></div></article>`;
    return`<article class="card${x?.low?' low':''}" id="${m.id}"><div class="hd"><h2><button type="button" class="open" id="b-open-${m.id}" data-a="open/${m.id}">${n}</button></h2><div class="mom">${moments(m)}</div></div>${x?big(x)+vis(r):`<p>${r.bad}</p>`}</article>`;
  }).join('');
  const needs=gok?meds.map((m,i)=>{
    const r=rs[i],n=esc(title(m,i));
    if(r.bad)return`<li><span class="nn">${n}</span><span class="track"></span><b>?</b></li>`;
    const t=needed(r,g),d=t-r.now,ok=d<=E,p=t>0?Math.min(100,Math.max(0,r.now/t*100)):100;
    return`<li><span class="nn">${n}${r.back?'<small>vanaf de start</small>':''}</span><span class="track" role="img" aria-label="${nf(r.now)} van ${pl(t,'pil','pillen')}"><i class="${ok?'':'few'}" data-css="width:${p}%"></i></span><b>${ok?'genoeg':nf(d)+' tekort'}</b></li>`;
  }).join(''):'';
  return`<header><h1>Pillenteller</h1>${two?btn('sort',sorting?'klaar':'sort',sorting?'Klaar met ordenen':'Volgorde wijzigen',sorting?'dark':''):''}${btn('menu','meer','Importeren, exporteren en uitleg')}${btn('new','plus','Medicijn toevoegen',sorting?'':'dark')}</header>
${removed?`<div class="undo" id="undo"><span>${esc(title(removed.m,removed.i))} verwijderd</span><button type="button" class="chip" id="b-undo" data-a="undo">Ongedaan maken</button></div>`:''}
<div class="cards" id="cards">${cards}</div>
${meds.length?'':`<div class="empty" id="empty">${ic('doos',48)}<p>Nog geen medicijnen</p><button type="button" class="wide" id="b-first" data-a="new">${ic('plus',20)}Medicijn toevoegen</button><button type="button" class="wide soft" id="b-imp" data-a="menu">Lijst importeren</button></div>`}
${meds.length&&!sorting?`<section class="need" id="need"><div class="line"><h2>Genoeg voor</h2><div class="goal">${stepper('goal',goal,'Aantal dagen')}<span>dagen</span></div></div><ul>${needs}</ul></section>`:''}`;
}
function editHtml(m){
  const i=meds.indexOf(m),r=calc(m),per=num(m.per),t=timesOf(m),k=num(m.num),n=esc(title(m,i));
  const daily=m.unit==='day'||m.unit==='edays'&&k===1,two=m.unit==='edays'&&k===2,week=m.unit==='edays'&&k===7||m.unit==='week'&&k===1;
  const other=openFreq||!(daily||two||week)||m.unit==='day'&&k!==Math.max(1,t.length),back=m.mode==='start';
  const stale=!r.bad&&!back&&r.gone>0;
  const warn=t.length&&m.unit==='day'&&k>0&&k!==t.length?'Je neemt dit '+often(m)+', maar koos '+pl(t.length,'moment','momenten')+'.':'';
  const pil='<i class="pil"></i>',P=[['0,5','½','<i class="pil hf"></i>'],['1','1',pil],['2','2',pil+pil]],own=!P.some(p=>num(p[0])===per);
  return`<header>${btn('back','terug','Terug naar de lijst')}<h1 class="vh">${n} bewerken</h1>${field('name',m.name,'Naam','class="name" placeholder="Naam" maxlength="200" enterkeyhint="done"')}${btn('del','weg',title(m,i)+' verwijderen')}</header>
${result(m,r)}
<section>${line('Hoeveel heb je?',stepper('stock',stale?String(r2(r.now)).replace('.',','):m.stock,'Aantal pillen','decimal'),stale?'nu, naar schatting':'')}
${back?'':line(stale?'Geteld: '+esc(m.stock)+', op':'Geteld op',field('start',m.start,'Geteld op','type="date"'))}</section>
<section><h2>Per keer${m.build?'<small>na de opbouw</small>':''}</h2><div class="pers">${P.map(([v,l,h])=>pick1('set/per/'+v,num(v)===per,l+h,'tile pt')).join('')}${field('per',own?m.per:'','Ander aantal pillen per keer',`inputmode="decimal" placeholder="anders" class="own${own&&per>0?' on':''}"`)}</div></section>
<section><h2>Wanneer?<small>${k>0?often(m):''}</small></h2><div class="tiles">${TIMES.map(([v,l])=>pick1('time/'+v,t.includes(v),ic(v,26)+l,'tile')).join('')}</div>
<div class="chips c3">${pick1('freq/day',daily,'Elke dag')}${pick1('freq/2',two,'Om de dag')}${pick1('freq/7',week,'Elke week')}</div>
${t.includes('slapen')?line('Minuten voor het slapen',field('sleepmin',m.sleepmin,'Minuten voor het slapen','inputmode="numeric" class="sm"')):''}
<p class="warn" id="warn">${warn}</p></section>
<section><h2>${ic('eten',20)}Eten</h2><div class="chips c4">${MEALS.map(([v,l])=>pick1('meal/'+v,m.meal===v,l)).join('')}</div>
${m.meal==='voor'||m.meal==='na'?line('Minuten '+m.meal+' het eten',field('mealmin',m.mealmin,'Minuten '+m.meal+' het eten','inputmode="numeric" class="sm"')):''}</section>
<section class="rows"><button type="button" class="rw" id="b-build" data-a="build">${ic('trap')}<span>Opbouwen</span><em>${m.build?m.steps.length+word(m.steps.length,' stap',' stappen'):'uit'}</em>${ic('verder',18)}</button>
<button type="button" class="rw" id="b-mode" data-a="mode" role="switch" aria-checked="${back}">${ic('vlag')}<span>Klaar op een datum</span><i class="sw"></i></button>
${back?line('Alles op op',field('end',m.end,'Alles op op','type="date"')):''}
<button type="button" class="rw" id="b-other" data-a="other" aria-expanded="${other}">${ic('klok')}<span>Andere frequentie</span><i class="ch">${ic('verder',18)}</i></button>
${other?freq('',m,'Frequentie')+(m.unit==='edays'?'<p class="s">1 = elke dag, 2 = om de dag, 7 = elke week.</p>':m.unit==='ehours'?'<p class="s">Bijvoorbeeld 8 = elke 8 uur.</p>':''):''}</section>`;
}
function buildHtml(m){
  const r=calc(m),hd=`<header>${btn('back','terug','Terug naar '+title(m,meds.indexOf(m)))}<h1>Opbouwen</h1></header>
<section class="rows"><button type="button" class="rw" id="b-bld" data-a="bld" role="switch" aria-checked="${m.build}">${ic('trap')}<span>Eerst opbouwen</span><i class="sw"></i></button></section>`;
  if(!m.build)return hd+'<p class="s">Zet dit aan als je met minder pillen begint en in stappen omhoog gaat.</p>';
  const N=m.steps.length,all=[...m.steps,m],mult=x=>x===m?perDay(m):1;
  sel=Math.min(sel,N);
  const rate=x=>num(x.per)*mult(x)/gapOf(num(x.num),x.unit),rs=all.map(rate),max=Math.max(...rs.filter(x=>x>0&&x<Infinity),.01);
  const lens=m.steps.map(x=>num(x.days)>0?num(x.days):1),avg=lens.reduce((a,b)=>a+b,0)/N;
  let from=0;const s0=m.mode==='start'?(r.bad?null:r.go):isNaN(parse(m.bstart))?null:parse(m.bstart);
  const stairs=all.map((x,i)=>{
    const last=i===N,ok=rs[i]>0&&rs[i]<Infinity,day=x.unit==='day',v=!ok?'?':half(day?rs[i]:num(x.per)),len=last?'daarna':pl(lens[i],'dag','dagen'),d=s0?sh(add(s0,from)):'';
    if(!last)from+=lens[i];
    return`<button type="button" class="st" id="b-sel-${i}" data-a="sel/${i}" aria-pressed="${sel===i}" aria-label="${last?'Vaste dosering':'Stap '+(i+1)}: ${ok?esc(pl(num(x.per),'pil','pillen')+', '+often(x)):'nog niet ingevuld'}, ${len}${d?', vanaf '+d:''}" data-css="flex-grow:${last?avg:lens[i]}"><span class="blk" data-css="height:${ok?62+Math.round(118*rs[i]/max):62}px"><b>${v}</b><small>${len}</small>${day||!ok?'':`<small>${often(x)}</small>`}</span><span class="dt">${d}</span></button>`;
  }).join('');
  const x=all[sel],p=sel<N?'s.'+sel+'.':'',nm=sel<N?'Stap '+(sel+1):'Daarna';
  return hd+result(m,r)+`<div class="stairs" id="stairs">${stairs}</div>
<section class="card" id="stepcard"><div class="hd"><h2>${nm}${sel<N?'':'<small>vaste dosering</small>'}</h2>${sel<N&&N>1?btn('delstep','weg',nm+' verwijderen'):''}</div>
${sel<N?line('Dagen',stepper(p+'days',x.days,nm+', dagen')):''}${line('Pillen per keer',stepper(p+'per',x.per,nm+', pillen per keer','decimal'))}
${freq(p,x,nm+', frequentie')}</section>
<button type="button" class="wide" id="b-addstep" data-a="addstep">${ic('plus',20)}Stap erbij</button>
${m.mode==='start'?'':`<section>${line('Opbouw begint op',field('bstart',m.bstart,'Opbouw begint op','type="date"'),'laat staan als je opnieuw telt')}</section>`}
<p class="s">Neem het schema over van je arts of apotheek.</p>`;
}
function morph(a,b,typing){
  if(a.nodeType!==1){if(a.data!==b.data)a.data=b.data;return}
  for(const{name}of[...a.attributes])if(name!=='style'&&!b.hasAttribute(name))a.removeAttribute(name);
  for(const{name,value}of b.attributes)if(a.getAttribute(name)!==value)a.setAttribute(name,value);
  if(a.nodeName==='INPUT'){const v=b.getAttribute('value')||'';if(!(typing&&a===document.activeElement)&&a.value!==v)a.value=v;return}
  const x=[...a.childNodes],y=[...b.childNodes];
  y.forEach((n,i)=>{const o=x[i];if(!o)a.append(n);else if(o.nodeName===n.nodeName&&(o.id||'')===(n.id||''))morph(o,n,typing);else o.replaceWith(n)});
  x.slice(y.length).forEach(n=>n.remove());
}
function render(typing){
  if(meds.length<2)sorting=false;
  let m=cur();if(view.p!=='list'&&view.p!=='menu'&&!m)view={p:'list'};
  const box=$('view'),key=view.p+(view.id||''),fid=document.activeElement?.id;
  $('menu').hidden=view.p!=='menu';box.hidden=view.p==='menu';
  if(view.p!=='menu'){
    const t=document.createElement('main');t.id='view';t.className=view.p;t.innerHTML=view.p==='list'?listHtml():view.p==='edit'?editHtml(m):buildHtml(m);
    if(key!==shown)box.replaceChildren();
    morph(box,t,typing);
    // via het style-object, want de CSP staat geen style-attributen in HTML toe
    box.querySelectorAll('[data-css]').forEach(e=>{e.style.cssText=e.dataset.css});
    box.querySelectorAll('select[data-v]').forEach(e=>{if(e.value!==e.dataset.v)e.value=e.dataset.v});
    if(fid&&document.activeElement?.id!==fid)$(fid)?.focus({preventScroll:true});
  }
  let live='';
  if(m&&key===shown){const r=calc(m);live=r.bad||(i=>i.big+' '+i.unit+', '+i.txt)(info(r,1))}
  if($('live').textContent!==live)$('live').textContent=live;
  shown=key;
}
function go(v,focus){
  if(view.p==='list')listY=scrollY;
  view=v;openFreq=false;render();
  scrollTo(0,v.p==='list'?listY:0);
  $(focus)?.focus({preventScroll:true});
}
const back=()=>{if(view.p==='build')go({p:'edit',id:view.id},'b-build');else go({p:'list'},view.id?'b-open-'+view.id:'b-menu')};

// ---- Bediening
const SIZE={per:.5,goal:7},LOW={stock:0,per:.5};
const last=k=>k.split('.').at(-1);
const get=(m,k)=>{if(k==='goal')return goal;const p=k.split('.');return p.length>1?m.steps[+p[1]][p[2]]:m[k]};
function put(m,k,v){
  if(k==='goal'){goal=v;return}
  const p=k.split('.');if(p.length>1){m.steps[+p[1]][p[2]]=v;return}
  m[k]=v;
  // nieuw aantal = opnieuw geteld, dus vanaf vandaag aftellen
  if(k==='stock'&&m.start<iso(today()))m.start=iso(today());
}
// Bij "elke dag" volgt het aantal keer per dag uit de gekozen momenten.
const follow=m=>{if(m.unit==='day')m.num=String(Math.max(1,timesOf(m).length))};
const ACT={
  menu(){sorting=false;go({p:'menu'},'b-back2')},back,
  new(){sorting=false;const m=fresh();meds.push(m);save();go({p:'edit',id:m.id},'i-name')},
  open(_,id){go({p:'edit',id},'b-back')},
  sort(){sorting=!sorting},
  move(_,id,d){
    const i=meds.findIndex(m=>m.id===id),j=i+ +d;if(i<0||j<0||j>=meds.length)return;
    meds.splice(j,0,meds.splice(i,1)[0]);save();render();
    // focus blijft bij het verplaatste medicijn, ook als het de rand bereikt
    const u=$('b-up-'+id),n=$('b-dn-'+id),b=d<0?u:n;(b.disabled?(b===u?n:u):b).focus();
  },
  del(m){const i=meds.indexOf(m);removed={i,m:meds.splice(i,1)[0]};save();listY=0;go({p:'list'},'b-undo')},
  undo(){if(!removed)return;const{i,m}=removed;sorting=false;meds.splice(i,0,m);removed=null;save();render();$('b-open-'+m.id).focus()},
  add(m,k,d){
    const f=last(k);let v=num(get(m,k));
    if(k==='stock'){const r=calc(m);if(!r.bad&&!r.back)v=r.now}
    put(m,k,String(Math.max(LOW[f]??1,r2((v>=0?v:0)+d*(SIZE[f]||1)))).replace('.',','));save();
  },
  set(m,k,v){put(m,k,v);save()},
  time(m,v){const l=new Set(timesOf(m));l.has(v)?l.delete(v):l.add(v);m.times=[...l].join(',');follow(m);save()},
  freq(m,v){
    if(v==='day'){if(m.unit==='day')return;m.unit='day';follow(m)}else{m.unit='edays';m.num=v}
    openFreq=false;save();
  },
  meal(m,v){m.meal=v;save()},
  mode(m){m.mode=m.mode==='start'?'last':'start';save()},
  other(){openFreq=!openFreq},
  build(m){sel=0;go({p:'build',id:m.id},'b-back')},
  bld(m){m.build=!m.build;if(m.build&&!m.steps.length){m.bstart=m.start;m.steps=[{days:'7',per:m.per,num:'1',unit:'day'}]}save()},
  sel(_,i){sel=+i},
  addstep(m){m.steps.push({...m.steps.at(-1)});sel=m.steps.length-1;save();render();$('b-sel-'+sel).focus()},
  delstep(m){m.steps.splice(sel,1);sel=Math.max(0,sel-1);save();render();$('b-sel-'+sel).focus()},
};
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-a]');if(!b)return;
  const[a,...x]=b.dataset.a.split('/');ACT[a](cur(),...x);render();
});
$('view').addEventListener('input',e=>{const k=e.target.dataset.k;if(!k)return;put(cur(),k,e.target.value);save();render(e.target.nodeName==='INPUT')});
$('view').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.nodeName==='INPUT')e.target.blur()});
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush(true);else{render(true);refresh()}});
addEventListener('pagehide',()=>flush(true));
const pick=(x,fs)=>Object.fromEntries(fs.filter(f=>typeof x[f]==='string').map(f=>[f,x[f]]));
const toMed=x=>fresh({...pick(x,FIELDS),steps:x.steps.map(y=>pick(y,SF)),build:x.build});
function apply(d){
  // de lijst krijgt nieuwe id's; blijf op het medicijn dat openstaat, als dat er nog is
  const at=meds.indexOf(cur()),name=cur()?.name;
  rev=d.rev;meds=d.meds.map(toMed);goal=d.goal;removed=null;
  if(at>=0){const m=meds[at]?.name===name?meds[at]:meds.find(m=>m.name===name);view=m?{...view,id:m.id}:{p:'list'}}
  render();
}

// Import: eerst tonen wat erin staat, dan pas toepassen.
const plain=m=>JSON.stringify({...Object.fromEntries(FIELDS.map(f=>[f,m[f]])),build:m.build,steps:m.steps.map(x=>Object.fromEntries(SF.map(f=>[f,x[f]])))});
function parseExport(t){
  let d;try{d=JSON.parse(t)}catch{throw Error('Dit is geen geldig exportbestand. Is de tekst compleet?')}
  if(d?.app!=='pillenteller')throw Error('Dit bestand komt niet uit de Pillenteller.');
  if(d.format!==1)throw Error('Onbekende versie van het exportbestand: '+d.format+'.');
  if(!Array.isArray(d.meds)||typeof d.goal!=='string')throw Error('Het bestand is onvolledig: de medicijnlijst of het aantal dagen ontbreekt.');
  if(d.meds.length>200)throw Error('Het bestand bevat meer dan 200 medicijnen.');
  d.meds.forEach((m,i)=>{
    const bad=FIELDS.filter(f=>typeof m?.[f]!=='string'||m[f].length>200);
    if(typeof m?.build!=='boolean')bad.push('build');
    if(!Array.isArray(m?.steps)||m.steps.length>50||m.steps.some(x=>SF.some(f=>typeof x?.[f]!=='string'||x[f].length>200)))bad.push('steps');
    if(!bad.length){
      if([m,...m.steps].some(x=>!units.some(u=>u[0]===x.unit)))bad.push('unit');
      if(!['last','start'].includes(m.mode))bad.push('mode');
      if(!MEALS.some(x=>x[0]===m.meal))bad.push('meal');
    }
    if(bad.length)throw Error('Medicijn '+(i+1)+' is onvolledig of ongeldig: '+bad.join(', ')+'.');
  });
  return d;
}
let incoming=null;
function preview(text){
  $('ioprev').hidden=false;incoming=null;
  try{
    const d=parseExport(text),have=new Set(meds.map(plain)),add=d.meds.filter(m=>!have.has(plain(m)));
    incoming={d,add};
    const same=d.meds.length-add.length;
    $('iotext').textContent=d.meds.length?'In het bestand: '+d.meds.map(title).join(', ')+'.'+(same?' Daarvan staat '+same+' al precies zo in je lijst.':''):'Dit bestand bevat geen medicijnen.';
    $('merge').textContent='Voeg '+add.length+' toe aan mijn lijst';$('merge').hidden=!add.length;
    $('replace').textContent='Vervang mijn '+meds.length+' door deze '+d.meds.length;$('replace').hidden=!meds.length||!d.meds.length;
  }catch(e){$('iotext').textContent=e.message}
  $('iogo').hidden=!incoming;
}
function finish(list,g,msg){
  meds=list.map(m=>m.id?m:toMed(m));goal=g;removed=null;incoming=null;
  render();save();
  $('iotext').textContent=msg;$('iogo').hidden=true;$('paste').value='';$('file').value='';
}
$('file').addEventListener('change',async e=>{
  const f=e.target.files[0];if(!f)return;
  if(f.size>524288){$('ioprev').hidden=false;$('iogo').hidden=true;$('iotext').textContent='Dit bestand is te groot voor een export van de Pillenteller.';return}
  preview(await f.text());
});
$('check').addEventListener('click',()=>preview($('paste').value));
$('merge').addEventListener('click',()=>{if(incoming)finish([...meds,...incoming.add],meds.length?goal:incoming.d.goal,'Toegevoegd: '+incoming.add.length+'.')});
$('replace').addEventListener('click',()=>{if(incoming)finish(incoming.d.meds,incoming.d.goal,'Je lijst is vervangen.')});
$('copy').addEventListener('click',async()=>{
  const t=JSON.stringify({app:'pillenteller',format:1,exported:iso(today()),...state()},null,2);
  // Clipboard werkt alleen via https; anders staat de tekst klaar om zelf te kopiëren.
  try{await navigator.clipboard.writeText(t);$('copy').textContent='Gekopieerd'}
  catch{$('paste').value=t;$('paste').focus();$('paste').select();$('copy').textContent='Tekst staat hieronder, kopieer die'}
});
// De server exporteert wat is opgeslagen, dus eerst de laatste wijziging wegschrijven.
$('exp').addEventListener('click',async e=>{if(!dirty&&!busy)return;e.preventDefault();await flush();if(dirty||busy)say('Nog niet alles is opgeslagen. Probeer het zo opnieuw.',true);else $('exp').click()});
render();refresh();
}
