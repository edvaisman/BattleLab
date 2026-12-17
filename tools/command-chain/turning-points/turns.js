'use strict';
const $=id=>document.getElementById(id);
const put=(id,t)=>{$(id).textContent=t};
const data=JSON.parse($('payload').textContent);
const own='#69e1c0',foe='#ff9581',gold='#f4c15e';
const labels={continue:'Continue',press:'Press',protect:'Protect',regroup:'Regroup',reinforce:'Reinforce',deploy:'Deploy',near:'Hold near edge',spread:'Spread',combine:'Combine',sweep:'Sweep',rotate:'Rotate',drive:'Drive',search:'Search'};
const methods={screen:'Screen',anchor:'Anchor',paired:'Alternate in pairs',cover:'Cover',sweep:'Sweep',push:'Push',rest:'Rest',brace:'Brace'};
const roles={block:'spears',guard:'guard',cohort:'swords',outrider:'mounted archers',warden:'riders',relay:'ranged',team:'fireteam',support:'support'};
const boards={v3_court:'Courtyard',neon_league_games:'League Games',v3_district:'Market District'};
const letter=i=>String.fromCharCode(65+i);
const clock=t=>Math.floor(t/1200)+':'+String(Math.floor(t/20)%60).padStart(2,'0');
const N=x=>x.toLocaleString('en-US');
const title=x=>x.charAt(0).toUpperCase()+x.slice(1);
const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const number=n=>Number(n.toFixed(6)).toString();
let view, d,serial=0,unit=0,time=0,end=0,chosen,affected,box,playing=false,last=0,handle,chosenTick,loading=false;
const actions=['start','before','order','first','gap','fire','battle','lead','finish'];
const points=[[],[]];
const drawColor=side=>side===d.seat?own:foe;
function action(name){
 const [k,s]=name.split('/');
 const focus=Number(s);
 const post=d.zones.length>1?'square '+letter(focus):d.id==='v3_court'?'command '+letter(focus):'center';
 return (labels[k]||title(k))+(focus>=0?' · '+post:'');
}
function changes(a,b){
 const issued=new Set([...a.orders,...b.orders].map(o=>o.i));
 return Array.from(issued).filter(i=>{
  const signature=q=>{const o=q.orders.find(z=>z.i===i);return o?[o.task,o.post,o.partner,o.x,o.z,o.method,o.slot].join('|'):null};
  return signature(a)!==signature(b);
 });
}
function receiver(a){return a.transfers.find(t=>t.from>=0)?.unit}
function timeline(f,t){
 let lo=0,hi=f.length;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(f[mid].tick<=t)lo=mid;else hi=mid}
 return f[lo];
}
function bounds(){
 let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity;
 const add=(x,z,p=0)=>{l=Math.min(l,x-p);r=Math.max(r,x+p);t=Math.min(t,z-p);b=Math.max(b,z+p)};
 d.zones.forEach(v=>add(v.x,v.z,v.radius+6));
 d.board.boundaries.forEach(v=>{add(v.x0,v.z0);add(v.x1,v.z1)});
 d.board.streets.forEach(v=>add(v.x,v.z,Math.max(v.halfX,v.halfZ)));
 for(const a of d.arms)for(const f of a.frames){
  const bytes=Uint8Array.from(atob(f.people),c=>c.charCodeAt(0));delete f.people;
  const v=new DataView(bytes.buffer);
  const dots=new Float32Array(bytes.length/2);
  for(let i=0;i<bytes.length;i+=4){
   const x=v.getInt16(i,true)/10,z=v.getInt16(i+2,true)/10;
   add(x,z);dots[i/2]=x;dots[i/2+1]=z;
  }
  f.dots=dots;
  if(d.id==='neon_league_games'){
   let extent=42;
   for(let k=0;k<dots.length;k++)extent=Math.max(extent,Math.abs(dots[k])+7);
   f.extent=extent;
  }
 }
 const pad=Math.max(r-l,b-t)*.045+5;
 return {x:(l+r)/2,z:(b+t)/2,w:r-l+2*pad,h:b-t+2*pad}
}
function render(i,f){
 const c=$('a'+i),ctx=c.getContext('2d'),width=c.clientWidth,height=c.clientHeight;
 if(!width||!height)return;
 const dpi=Math.min(2.5,devicePixelRatio||1),tau=2*Math.PI;
 if(c.width!==Math.round(width*dpi)||c.height!==Math.round(height*dpi)){c.width=Math.round(width*dpi);c.height=Math.round(height*dpi)}
 ctx.setTransform(dpi,0,0,dpi,0,0);
 const u=f.units[unit], zoom=$('zoom').checked;
 const region=zoom?{x:u[0],z:u[1],w:d.id==='v3_district'?104:78,h:d.id==='v3_district'?98:74}:view;
 const scale=Math.min(width/region.w,height/region.h);
 const x=a=>(a-region.x)*scale+width/2,y=b=>(b-region.z)*scale+height/2;
 const line=(a,b,c,e,color,w=1)=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,e);ctx.strokeStyle=color;ctx.lineWidth=w;ctx.stroke()};
 const ring=(a,b,r,fill,stroke,w=1)=>{ctx.beginPath();ctx.arc(a,b,r,0,tau);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.lineWidth=w;ctx.strokeStyle=stroke;ctx.stroke()}};
 ctx.fillStyle='#0b1c22';ctx.fillRect(0,0,width,height);
 const step=scale<1.3?50:20;
 for(let g=-600;g<=600;g+=step){line(x(g),0,x(g),height,'#1b3037',.8);line(0,y(g),width,y(g),'#1b3037',.8)}
 for(const h of d.board.streets){
   const dims=[x(h.x-h.halfX),y(h.z-h.halfZ),h.halfX*2*scale,h.halfZ*2*scale];
   ctx.fillStyle='#23373e';ctx.fillRect(...dims);ctx.strokeStyle='#3d5157';ctx.lineWidth=1;ctx.strokeRect(...dims);
 }
 for(const h of d.board.boundaries)if(!h.open)line(x(h.x0),y(h.z0),x(h.x1),y(h.z1),'#829292',Math.max(2,scale*.85));
 d.zones.forEach((s,j)=>{
  const lead=f.leaders[j];
  const color=lead===0||lead===1?drawColor(lead):'#90a4ac';
  ctx.setLineDash([3,3]);ring(x(s.x),y(s.z),s.radius*scale,color+'15',color+'a0',1.4);ctx.setLineDash([]);
  if(d.zones.length>1){
    ctx.textAlign='center';ctx.fillStyle=color;ctx.font='bold '+(width<260?10:12)+'px Arial';
    ctx.fillText(letter(j),x(s.x),y(s.z)-(s.radius*scale+4));
  }
 });
 const radius=Math.max(width<230?.65:1.1,Math.min(3.25,scale*(d.id==='v3_district'?.56:.95)));
 let off=0;
 points[i]=[];
 for(let j=0;j<f.units.length;j++){
  const m=f.units[j], count=m[3], color=drawColor(d.units[j].side),focused=unit===j;
  if(m[2]&&count>0)points[i].push([x(m[0]),y(m[1]),j]);
  ctx.fillStyle=focused?gold:color;
  ctx.globalAlpha=focused?1:affected.includes(j)?.99:.82;
  ctx.beginPath();
  for(let p=0;p<count;p++){
   const px=x(f.dots[off++]),pz=y(f.dots[off++]);
   if(px<0||pz<0||px>width||pz>height)continue;
   const radius2=focused?Math.max(radius,1.75):radius;
   ctx.moveTo(px+radius2,pz);ctx.arc(px,pz,radius2,0,tau);
  }
  ctx.fill();ctx.globalAlpha=1;
 }
 if(u[2]&&u[3]){
  const cx=x(u[0]),cz=y(u[1]);
  if($('target').checked){
   const tx=x(u[6]),tz=y(u[7]);
   if(Math.hypot(tx-cx,tz-cz)>6){
    ctx.setLineDash([4,4]);line(cx,cz,tx,tz,gold,1.6);ctx.setLineDash([]);
    ring(tx,tz,4.5,'#1f2c2e',gold,1.5);line(tx-3,tz,tx+3,tz,gold);line(tx,tz-3,tx,tz+3,gold);
   }
  }
  ring(cx,cz,Math.max(6,Math.min(17,2+scale*4.5)),null,gold,1.5);
  ring(cx,cz,2.25,gold,'#202e31',1);
 }
 const seg=scale>3?10:scale<.7?50:20;
 const l=width-13-seg*scale;
 line(l,height-14,width-13,height-14,'#c3d6d1',1);
 for(const xx of [l,width-13])line(xx,height-17,xx,height-12,'#c3d6d1');
 ctx.fillStyle='#c3d6d1';ctx.textAlign='center';ctx.font='10px Arial';ctx.fillText(seg+' m',l+seg*scale/2,height-20);
}
function renderTick(){
 if(!d||loading)return;
 const selected=d.units[unit];
 view=box;
 if(d.id==='neon_league_games'){
   const span=2*Math.max(...d.arms.map(a=>timeline(a.frames,time).extent));
   view={x:0,z:0,w:span,h:span};
 }
 for(const [i,a] of d.arms.entries()){
  const f=timeline(a.frames,time),u=f.units[unit];
  render(i,f);
  put('clock'+i,(time>=a.result.ticks?'Final · ':'')+clock(f.tick)+' · '+f.tick);
  const value=m=>m[d.seat]+' – '+m[1-d.seat];
  $('score'+i).innerHTML='<b>'+ (f.points?'Points '+value(f.points):'Present '+value(f.present))+'</b><span>'+(f.points?'Present '+value(f.present):'Courtyard · '+(f.leaders[0]===d.seat?'leading':f.leaders[0]===1-d.seat?'opponent leads':'open'))+'</span>';
  const assigned=u[8]>=0?' · '+letter(u[8]):'';
  $('unit'+i).innerHTML='<strong>'+safe(selected.name)+assigned+'</strong>'+safe(methods[u[9]]||title(u[9]))+' · '+u[2]+' alive · '+u[4]+' inside'+(u[5]?' · '+u[5]+' shots':'');
 }
 $('time').value=String(time);
 $('time').setAttribute('aria-valuetext',clock(time)+' · tick '+time);
 put('now',clock(time)+' · '+time);
 for(const key of actions) $(key).setAttribute('aria-pressed',String(chosenTick[key]===time));
}
function stop(){
 playing=false;cancelAnimationFrame(handle);put('play',time===end?'Replay':'Play');
}
function setTick(t){
 time=Math.min(end,Math.max(0,Math.round(t)));stop();renderTick();
}
function run(timestamp){
 if(!playing)return;
 const passed=Math.min(150,timestamp-last);
 last=timestamp;
 chosen+=passed*.020*Number($('speed').value);
 const t=Math.min(Math.floor(chosen),end);
 if(t!==time){time=t;renderTick()}
 if(time===end)stop();else handle=requestAnimationFrame(run);
}
const explanations={
 37:'Carthage holds its orders in the reference game. Pressing instead sends the Punic Sacred Line and Libyan Skirmishers forward. The reference army wins 69–17. With the advance it loses 35–41.',
 38:'Athens also prefers to continue. The alternative sends the Attic Hoplite Phalanx and Piraeus Wing forward. This time pressing reverses a 21–62 loss into a 79–10 win.',
 61:'The Keepers move their Outriders from command A to B. Both commands defend one physical objective. With the transfer the Keepers deny capture through the time limit. With the alternate advance they lose the courtyard.',
 188:'The Visitors move their Outriders from A to B. Protecting A instead keeps them in place under the original commander and changes their job to screening. The Visitors capture the courtyard in that version.',
 101:'Commander C calls up Cobalt 17 to relieve Cobalt 3. The rotation ends in a loss. Continuing instead wins 480–448. The other commanders still issue their own orders in both games.',
 123:'Commander C again sends Cobalt 17 to relieve Cobalt 3. This time the rotation wins 480–312. Continuing ends with no effective opposition for Lumen. In this pair both armies first use the same reserve release.'
};
function table(head,rows,selected=[]){
 return '<div class="table"><table><thead><tr>'+head.map(h=>'<th scope="col">'+safe(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr'+(selected.includes(i)?' class="active"':'')+'>'+row.map(v=>'<td>'+safe(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function evidence(){
 const source=d.units[d.changes.motion.unit];
 const lead=d.changes.lead?.tick;
 put('explanation',explanations[d.index]);
 put('fact','The first formation center to move differently is '+source.name+' at tick '+d.changes.motion.tick+', '+((d.changes.motion.tick-d.tick)/20).toFixed(2)+' s after the choice.'+(lead?' The first difference in objective leadership occurs at tick '+lead+'.':''));
 put('scope','Both versions match through tick '+(d.tick-1)+'. They have identical observations, choice scores and next memory for this decision. '+(d.slot<0?'Changing the General’s directive can also change formations and orders in that review.':'The General and the other commanders make the same choices in that review.')+' All later choices follow the policies in the resulting worlds.');
 put('stamp','The two examples of each situation use different seeds. Each dot is a recorded person. Gold marks the selected formation and its assigned target. Frames show the latest sample, every '+(d.id==='v3_district'?'two seconds':'second')+' with extra samples at each marked event. Finished games stay on their final frame.');
 let html='<p>Gold rows identify the two choices being compared. These are the actor’s raw scores, before any change to the selected option.</p>';
 html+=table(['Legal option','Score','Used in'],d.choices.map((opt,i)=>[action(opt),number(d.logits[i]),i===d.selected?'Policy':i===d.alternative?'Alternate':'—']),[d.selected,d.alternative]);
 html+='<p>All accepted orders from the tested army at tick '+d.tick+'. Gold rows differ between games. A dash means no new order for that formation.</p>';
 const receivers=Array.from(new Set(d.arms.flatMap(a=>a.decision.orders.map(o=>o.i))));
 if(receivers.length)html+=table(['Formation','Policy','Alternate'],receivers.map(i=>[d.units[i].name,...d.arms.map(a=>{
  const o=a.decision.orders.find(r=>r.i===i);if(!o)return '—';
  return [letter(o.slot),title(o.task),o.method&&methods[o.method],o.partner>=0?'with '+d.units[o.partner].name:''].filter(Boolean).join(' · ');
 })]),receivers.flatMap((j,k)=>affected.includes(j)?[k]:[]));
 html+='<p>State before the decision <code>'+safe(d.prefix)+'</code>. Final states <code>'+safe(d.arms[0].result.digest)+'</code> and <code>'+safe(d.arms[1].result.digest)+'</code>. All three match the recorded training comparison. Model SHA-256 <code>'+safe(d.hash)+'</code>.</p>';
 if(d.common)html+='<p>Both armies use the Neural v1 reserve release through tick 20. Shared opening digest <code>'+safe(d.common)+'</code>.</p>';
 $('decisions').innerHTML=html;
}
function summary(){
 const L=data.table, same=L.filter(r=>r[14]===r[13]).length,changed=L.filter(r=>r[10]).length;
 put('populationHeading',N(L.length)+' single-choice comparisons');
 put('summary','The guided model faced Fair in 512 reference games on 32 seeds. We changed one legal choice at a time and replayed each game to completion. '+N(changed)+' comparisons changed the immediate order list. '+N(L.length-same)+' changed the final result.');
 $('counts').innerHTML=table(['Choice changed','Pairs','Better','Same','Worse'],['general','commander','total'].map(k=>{
  const rows=L.filter(x=>k==='total'||x[5]===k);
  return [title(k),rows.length,rows.filter(x=>x[14]>x[13]).length,rows.filter(x=>x[14]===x[13]).length,rows.filter(x=>x[14]<x[13]).length];
 }));
}
function save(){
 const raw=[data.columns,...data.table].map(l=>l.map(s=>'"'+String(s).replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n';
 const url=URL.createObjectURL(new Blob([raw],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');
 a.download='BattleLab-975-choices.csv';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
async function loadCase(){
 const n=++serial;stop();loading=true;$('viewer').setAttribute('aria-busy','true');put('problem','');
 try{
  const bytes=Uint8Array.from(atob(data.cases[$('case').value]),c=>c.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const obj=await new Response(stream).json();
  if(n!==serial)return;
  d=obj;box=bounds();
  const [a,b]=d.arms.map(a=>a.decision);
  affected=changes(a,b);
  unit=receiver(a)??(affected.includes(d.changes.motion.unit)?d.changes.motion.unit:affected[0]);
  const names=[d.selected,d.alternative].map(i=>action(d.choices[i]));
  const role=d.slot<0?'General':'Commander '+letter(d.slot);
  put('context',boards[d.id]+' · Seed '+d.seed+' · '+(d.opening==='release'?'Shared opening':'Ordinary opening'));
  put('title',role+' at '+clock(d.tick)+' · Tick '+d.tick);
  put('own',d.armies[d.seat]+' · tested');
  put('fair',d.armies[1-d.seat]+' · Fair');
  for(const [i,arm] of d.arms.entries()){
    const {result:r,decision:m}=arm;
    put('heading'+i,names[i]);
    put('result'+i,'Final '+(r.score===1?'win':'loss'));
    $('result'+i).classList.toggle('loss',r.score===0);
    const moved=m.transfers.filter(t=>t.from>=0).map(t=>d.units[t.unit].name+' '+letter(t.from)+' → '+letter(t.to));
    const changed=m.orders.filter(o=>affected.includes(o.i));
    put('orders'+i,moved.length?moved.join(', '):changed.length?'Orders to '+changed.map(o=>d.units[o.i].name).join(' and '):'Keep prior orders for the highlighted units');
  }
  const list=$('formation');list.replaceChildren();
  for(const side of [d.seat,1-d.seat]){
   const group=document.createElement('optgroup');group.label=d.armies[side];
   d.units.forEach((u,i)=>{if(u.side===side)group.append(new Option((affected.includes(i)?'★ ':'')+u.name+' · '+(roles[u.role]||u.role),i))});list.append(group);
  }
  list.value=unit;
  end=Math.max(...d.arms.map(r=>r.result.ticks));$('time').max=end;
  $('mark').style.left=(d.tick/end*100)+'%';
  chosenTick={start:0,before:d.tick-1,order:d.tick,first:d.changes.motion.tick,gap:d.changes.metre?.tick,fire:d.changes.fire?.tick,battle:d.changes.casualties?.tick,lead:d.changes.lead?.tick,finish:end};
  for(const id of actions){
   const tick=chosenTick[id];$(id).disabled=tick===undefined;$(id).hidden=tick===undefined;
   $(id).title=tick===undefined?'No recorded change':'Jump to tick '+tick;
  }
  evidence();loading=false;
  $('viewer').setAttribute('aria-busy','false');
  setTick(d.tick);
 }catch(err){if(n===serial){put('problem','Could not open this replay. Use a recent browser with local JavaScript enabled. '+err.message);console.error(err)}}
}
$('play').onclick=()=>{if(playing)stop();else{if(time===end)setTick(0);chosen=time;playing=true;put('play','Pause');last=performance.now();handle=requestAnimationFrame(run)}};
$('case').onchange=loadCase;$('time').oninput=e=>setTick(Number(e.target.value));
$('formation').onchange=e=>{unit=Number(e.target.value);renderTick()};
for(const key of actions) $(key).onclick=()=>setTick(chosenTick[key]);
for(const name of ['zoom','target'])$(name).onchange=renderTick;
for(const i of [0,1])$('a'+i).onclick=e=>{
 const ranked=points[i].map(([x,y,j])=>[Math.hypot(e.offsetX-x,e.offsetY-y),j]).sort((a,b)=>a[0]-b[0]);
 if(!ranked.length||ranked[0][0]>36)return;
 unit=ranked[0][1];$('formation').value=unit;renderTick();
};
$('csv').onclick=save;
window.addEventListener('resize',renderTick);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
summary();loadCase();
