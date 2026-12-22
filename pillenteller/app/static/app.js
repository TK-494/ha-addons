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
// Fasen: eerst de opbouwstappen, daarna de vaste dosering. Geeft innames op dag i na de teldatum.
function schedule(m,s){
  const ph=[];let from=0,off=0;
  if(m.build){
    off=between(parse(m.bstart),s);
    for(const x of m.steps){const len=num(x.days);ph.push({from,len,per:num(x.per),gap:gapOf(num(x.num),x.unit),x});from+=len}
  }
  ph.push({from,len:Infinity,per:num(m.per),gap:gapOf(num(m.num),m.unit)});
  const phase=i=>i+off<0?null:ph.find(p=>i+off<p.from+p.len);
  const at=i=>{const p=phase(i);if(!p)return{c:0,per:0};const k=i+off-p.from;return{c:upto(k+1,p.gap)-upto(k,p.gap),per:p.per}};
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
const often=x=>{const n=num(x.num),t=nf(n);return x.unit==='day'?t+' keer per dag':x.unit==='week'?t+' keer per week':x.unit==='edays'?(n===1?'elke dag':'elke '+t+' dagen'):'elke '+t+' uur'};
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
const units=[['day','keer per dag'],['week','keer per week'],['edays','dagen per inname'],['ehours','uur per inname']];
const often2=(id,a,al)=>`<div class="row"><input id="${id}-num" ${a}="num" inputmode="numeric" autocomplete="off"><select ${a}="unit" id="${id}-unit" aria-label="Soort frequentie${al}">${units.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>`;
const TIMES=[['ochtend','Ochtend'],['middag','Middag'],['avond','Avond'],['slapen','Voor het slapen']];
const MEALS=[['','Maakt niet uit'],['voor','Voor het eten'],['tijdens','Tijdens het eten'],['na','Na het eten']];
const timesOf=m=>TIMES.map(t=>t[0]).filter(t=>m.times.split(',').includes(t));
function whenText(m){
  const t=timesOf(m),day=t.filter(x=>x!=='slapen'),mins=v=>num(v)>0?nf(num(v))+(num(v)===1?' minuut ':' minuten '):'';
  const a=[day.length>1?day.slice(0,-1).join(', ')+' en '+day.at(-1):day[0]||'',m.meal&&(m.meal==='tijdens'?'':mins(m.mealmin))+m.meal+' het eten'].filter(Boolean).join(', ');
  const x=[a,t.includes('slapen')?mins(m.sleepmin)+'voor het slapen':''].filter(Boolean).join('; ');
  return x&&x[0].toUpperCase()+x.slice(1);
}
const stepHtml=(id,i,n)=>`<fieldset class="step full" data-i="${i}"><legend>Opbouwstap ${i+1}</legend>
<div><label for="${id}-days">Aantal dagen</label><input id="${id}-days" data-s="days" inputmode="numeric" autocomplete="off"></div>
<div><label for="${id}-per">Pillen per keer</label><input id="${id}-per" data-s="per" inputmode="decimal" autocomplete="off"></div>
<div class="w"><label for="${id}-num">Hoe vaak?</label>${often2(id,'data-s',' stap '+(i+1))}</div>
${n>1?`<div class="full"><button type="button" class="delstep" aria-label="Opbouwstap ${i+1} verwijderen">Stap verwijderen</button></div>`:''}</fieldset>`;
function build(){
  if(meds.length<2)sorting=false;
  $('list').innerHTML=meds.map(({id,build,steps,mode,open,times,meal},i)=>`<article data-id="${id}"><details${open&&!sorting?' open':''}><summary><span class="who"><span class="nm"></span><span class="sub s"></span><span class="when"></span></span><span class="out"><span class="days"></span><span class="until"></span></span></summary><div class="in"><p class="rest full" aria-live="polite"></p>
<div class="w"><label for="${id}-name">Naam</label><input id="${id}-name" data-f="name" autocomplete="off"></div>
<div class="w"><label for="${id}-mode">Wat wil je weten?</label><select id="${id}-mode" data-f="mode"><option value="last">Hoe lang kom ik ermee uit?</option><option value="start">Wanneer moet ik starten?</option></select></div>
<div><label for="${id}-stock">Aantal pillen</label><input id="${id}-stock" data-f="stock" inputmode="decimal" autocomplete="off"></div>
${mode==='start'?`<div><label for="${id}-end">Moet op zijn op</label><input id="${id}-end" data-f="end" type="date"></div>`:`<div><label for="${id}-start">Geteld op</label><input id="${id}-start" data-f="start" type="date"></div>`}
<label class="check w" for="${id}-build"><input type="checkbox" id="${id}-build" class="bld"${build?' checked':''}>Eerst opbouwen</label>
${build?`${mode==='start'?'':`<div class="w"><label for="${id}-bstart">Opbouw begint op</label><input id="${id}-bstart" data-f="bstart" type="date"><p class="s">Laat deze datum staan als je later opnieuw telt.</p></div>`}
${steps.map((_,i)=>stepHtml(id+'-s'+i,i,steps.length)).join('')}
<div class="full"><button type="button" class="addstep">Stap toevoegen</button></div><h3 class="full">Daarna, vaste dosering</h3>`:''}
<div><label for="${id}-per">Pillen per keer</label><input id="${id}-per" data-f="per" inputmode="decimal" autocomplete="off"></div>
<div class="w"><label for="${id}-num">Hoe vaak?</label>${often2(id,'data-f','')}<p class="s hint"></p></div>
<fieldset class="moments full"><legend>Wanneer innemen?</legend>${TIMES.map(([v,t])=>`<label class="check" for="${id}-t-${v}"><input type="checkbox" id="${id}-t-${v}" data-t="${v}"${times.split(',').includes(v)?' checked':''}>${t}</label>`).join('')}</fieldset>
<div class="w"><label for="${id}-meal">Eten</label><select id="${id}-meal" data-f="meal">${MEALS.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>
${meal==='voor'||meal==='na'?`<div><label for="${id}-mealmin">Minuten ${meal} eten</label><input id="${id}-mealmin" data-f="mealmin" inputmode="numeric" autocomplete="off"></div>`:''}
${times.split(',').includes('slapen')?`<div><label for="${id}-sleepmin">Minuten voor slapen</label><input id="${id}-sleepmin" data-f="sleepmin" inputmode="numeric" autocomplete="off"></div>`:''}
<p class="warn s full"></p>
<div class="full"><button type="button" class="del">Verwijderen</button></div>
</div></details>${sorting?`<div class="move"><button type="button" data-move="-1"${i?'':' disabled'}>↑</button><button type="button" data-move="1"${i<meds.length-1?'':' disabled'}>↓</button></div>`:''}</article>`).join('');
  $('list').classList.toggle('sorting',sorting);
  $('sort').hidden=meds.length<2;$('sort').textContent=sorting?'Klaar met ordenen':'Volgorde wijzigen';
  for(const m of meds){
    for(const f of FIELDS){const e=$(m.id+'-'+f);if(e)e.value=m[f]}
    if(m.build)m.steps.forEach((x,i)=>SF.forEach(f=>$(m.id+'-s'+i+'-'+f).value=x[f]));
  }
  $('goal').value=goal;$('undo').hidden=!removed;draw();
}
function draw(){
  const rs=meds.map(calc),g=num(goal),gok=g>0&&g<=36500;
  meds.forEach((m,i)=>{
    const r=rs[i],a=document.querySelector(`[data-id="${m.id}"]`),t=(c,x)=>a.querySelector(c).textContent=x;
    a.querySelector('.del').setAttribute('aria-label',title(m,i)+' verwijderen');
    a.querySelectorAll('[data-move]').forEach(b=>b.setAttribute('aria-label',title(m,i)+(b.dataset.move<0?' omhoog':' omlaag')));
    t('.hint',m.unit==='edays'?'1 = elke dag, 2 = om de dag, 7 = elke week.':m.unit==='ehours'?'Bijvoorbeeld 8 = elke 8 uur.':'');
    t('.nm',title(m,i));t('.when',whenText(m));
    const tn=timesOf(m).length,dn=num(m.num);
    t('.warn',tn&&m.unit==='day'&&dn>0&&dn!==tn?'Je neemt dit '+often(m)+', maar koos '+pl(tn,'moment','momenten')+'.':'');
    t('.sub',r.bad?'':pl(r.now,'pil','pillen')+(r.gone?' over':'')+'; '+(m.build?'opbouw, daarna ':'')+pl(num(m.per),'pil','pillen')+', '+often(m));
    if(r.bad){t('.days','–');t('.until',r.bad);t('.rest','');return}
    if(r.back){
      t('.days',pl(r.last,'dag','dagen'));
      t('.until',r.last?'van tevoren starten: op '+fmt(r.go):'Start op de dag zelf: '+fmt(r.go));
      const b=[r.wait>0?'Dat is over '+pl(r.wait,'dag','dagen')+'.':r.wait===0?'Dat is vandaag.':'Dat was '+pl(-r.wait,'dag','dagen')+' geleden. Begin je vandaag, dan is alles op op '+fmt(add(today(),r.last))+'.'];
      if(r.wait>=0)b.push('Je neemt de laatste op '+fmt(r.end)+'.');
      if(r.extra)b.push('Op die laatste dag heb je '+pl(r.extra,'inname','innames')+' in plaats van '+r.due+'.');
      if(r.left>E)b.push('Het komt niet precies uit: '+pl(r.left,'pil','pillen')+' blijft over.');
      t('.rest',b.join(' '));return;
    }
    t('.days',pl(r.days,'dag','dagen'));
    const end=r.total?fmt(add(r.s,r.total-1)):'';
    t('.until',r.days?'Genoeg tot en met '+end:!r.doses?'Niet genoeg voor één inname':r.total?'Was genoeg tot en met '+end:'Niet genoeg voor een hele dag');
    const b=[];
    if(m.build){
      const p=r.sch.phase(r.gone),bs=parse(m.bstart),k=r.sch.ph.indexOf(p);
      if(!p)b.push('De opbouw begint op '+fmt(bs)+'.');
      else if(p.x)b.push((r.s>today()?'Op de teldatum':'Nu')+' opbouwstap '+(k+1)+' van '+m.steps.length+': '+pl(p.per,'pil','pillen')+', '+often(p.x)+'. Vanaf '+fmt(add(bs,p.from+p.len))+(r.sch.ph[k+1].x?' stap '+(k+2):' de vaste dosering')+'.');
      else b.push('De opbouw is klaar.');
    }
    if(r.gone)b.push('Het aantal pillen is geschat vanaf je teldatum.');
    if(r.extra&&r.gone<=r.total)b.push('Op '+fmt(add(r.s,r.total))+' heb je nog '+pl(r.extra,'inname','innames')+'.');
    if(r.left>E)b.push(pl(r.left,'pil','pillen')+' over, te weinig voor een inname.');
    t('.rest',b.join(' '));
  });
  const all=meds.map((m,i)=>({n:title(m,i),r:rs[i]})).filter(x=>!x.r.bad),ok=all.filter(x=>!x.r.back),plan=all.filter(x=>x.r.back);
  const low=(l,f)=>{const v=Math.min(...l.map(f));return[new Date(v),l.filter(x=>f(x)===v).map(x=>x.n).join(' en ')]};
  const out=ok.filter(x=>!x.r.days),late=plan.filter(x=>x.r.wait<0),next=plan.filter(x=>x.r.wait>=0),txt=[];
  if(out.length)txt.push('Niet genoeg voor vandaag: '+out.map(x=>x.n).join(', ')+'.');
  else if(ok.length>1){const[d,n]=low(ok,x=>+add(x.r.s,x.r.total));txt.push('Als eerste op: '+n+'. Zorg voor nieuwe vóór '+fmt(d)+'.')}
  if(next.length){const[d,n]=low(next,x=>+x.r.go);txt.push('Als eerste starten: '+n+', op '+fmt(d)+'.')}
  if(late.length)txt.push('Startdatum al voorbij: '+late.map(x=>x.n).join(', ')+'.');
  $('first').textContent=!meds.length?'Nog geen medicijnen. Voeg er een toe, of importeer je lijst.':txt.join(' ')||'Vul per medicijn in wat je hebt en hoe vaak je het neemt.';
  $('needout').replaceChildren(...(gok?meds.map((m,i)=>{
    const r=rs[i],li=document.createElement('li'),b=document.createElement('b');b.textContent=title(m,i)+': ';
    let x='vul eerst de gegevens in.';
    if(!r.bad){const t=needed(r,g),d=t-r.now;x=pl(t,'pil','pillen')+(r.back?' vanaf de startdag':'')+'. '+(d>E?'Je komt er '+nf(d)+' tekort.':'Je hebt genoeg.')}
    li.append(b,x);return li}):[]));
}
$('list').addEventListener('input',e=>{
  const{f,s:sf}=e.target.dataset,m=meds.find(m=>m.id===e.target.closest('article')?.dataset.id);if(!m)return;
  if(e.target.matches('.bld')){
    m.build=e.target.checked;
    if(m.build&&!m.steps.length){m.bstart=m.start;m.steps=[{days:'7',per:m.per,num:'1',unit:'day'}]}
    build();save();$(m.id+'-build').focus();return;
  }
  const tv=e.target.dataset.t;
  if(tv){
    const l=new Set(timesOf(m));e.target.checked?l.add(tv):l.delete(tv);m.times=[...l].join(',');
    if(tv==='slapen'){build();$(m.id+'-t-slapen').focus()}else draw();
    save();return;
  }
  if(sf){m.steps[+e.target.closest('.step').dataset.i][sf]=e.target.value;draw();save();return}
  if(!f)return;
  m[f]=e.target.value;
  if(f==='mode'||f==='meal'){build();save();$(m.id+'-'+f).focus();return}
  // nieuw aantal = opnieuw geteld, dus vanaf vandaag aftellen
  if(f==='stock'&&m.start<iso(today())){m.start=iso(today());const d=$(m.id+'-start');if(d)d.value=m.start}
  draw();save();
});
$('list').addEventListener('click',e=>{
  const m=meds.find(m=>m.id===e.target.closest('article')?.dataset.id);
  const mv=e.target.closest('[data-move]');
  if(mv){
    const i=meds.indexOf(m),j=i+ +mv.dataset.move;if(j<0||j>=meds.length)return;
    meds.splice(j,0,meds.splice(i,1)[0]);build();save();
    // focus blijft bij het verplaatste medicijn, ook als het de rand bereikt
    const b=d=>document.querySelector(`[data-id="${m.id}"] [data-move="${d}"]`),same=b(mv.dataset.move);
    (same.disabled?b(-mv.dataset.move):same).focus();return;
  }
  if(sorting&&e.target.closest('summary')){e.preventDefault();return}
  if(e.target.closest('.addstep')){m.steps.push({...m.steps.at(-1)});build();save();$(m.id+'-s'+(m.steps.length-1)+'-days').focus();return}
  if(e.target.closest('.delstep')){m.steps.splice(+e.target.closest('.step').dataset.i,1);build();save();$(m.id+'-build').focus();return}
  if(!e.target.closest('.del'))return;
  const i=meds.findIndex(m=>m.id===e.target.closest('article').dataset.id);
  removed={i,m:meds.splice(i,1)[0]};build();save();$('undo').focus();
});
$('undo').addEventListener('click',()=>{if(!removed)return;const{i,m}=removed;sorting=false;m.open=true;meds.splice(i,0,m);removed=null;build();save();$(m.id+'-name').focus()});
$('sort').addEventListener('click',()=>{sorting=!sorting;build()});
$('add').addEventListener('click',()=>{sorting=false;const m=fresh({open:true});meds.push(m);build();save();$(m.id+'-name').focus()});
$('goal').addEventListener('input',e=>{goal=e.target.value;draw();save()});
$('list').addEventListener('toggle',e=>{const m=meds.find(m=>m.id===e.target.closest('article')?.dataset.id);if(m)m.open=e.target.open},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush(true);else{draw();refresh()}});
addEventListener('pagehide',()=>flush(true));
const pick=(x,fs)=>Object.fromEntries(fs.filter(f=>typeof x[f]==='string').map(f=>[f,x[f]]));
const toMed=x=>fresh({...pick(x,FIELDS),steps:x.steps.map(y=>pick(y,SF)),build:x.build});
function apply(d){
  const was=new Set(meds.filter(m=>m.open).map(m=>m.name));
  rev=d.rev;meds=d.meds.map(toMed);goal=d.goal;removed=null;
  for(const m of meds)m.open=was.has(m.name);
  build();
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
  build();save();
  $('iotext').textContent=msg;$('iogo').hidden=true;$('paste').value='';$('file').value='';
}
$('ioopen').addEventListener('click',()=>{const h=$('io').hidden=!$('io').hidden;$('ioopen').setAttribute('aria-expanded',String(!h))});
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
refresh();
}
