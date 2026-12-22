import type { Trace } from "./trace-model.ts";
import { controls, inspect } from "./trace-ui.ts";

const style = `
*{box-sizing:border-box}
html{color-scheme:light dark;--background:#fff;--card:#fbfcfd;--sidebar:#edf2f8;--border:#e3e8ee;
 --foreground:#192635;--muted-foreground:#536679;--primary:#21568e;--success:#207557;--error:#b23e31;--warning:#955900;
 --chart-1:#286f9e;--chart-2:#6956a6;--chart-3:#177c78;--chart-4:#996620;--chart-5:#61758a;--chart-6:#547965}
@media(prefers-color-scheme:dark){
 html{--background:#15181d;--card:#1b2027;--sidebar:#29323e;--border:#323d49;--foreground:#e5ebf2;
 --muted-foreground:#adbbca;--primary:#99cafa;--error:#ff988c;--warning:#f4c470;--success:#55c5a4;
 --chart-1:#75b8e3;--chart-2:#ac9aec;--chart-3:#63c4bd;--chart-4:#edb666;--chart-5:#99aec2;--chart-6:#8bc0a1}}
body{margin:0;color:var(--foreground);background:var(--background);font:12px/1.5 system-ui,sans-serif;
 font-variant-numeric:tabular-nums;--gutter:clamp(164px,18vw,232px)}
header,nav,#ribbon{display:flex;align-items:center;gap:8px}
header{height:44px;border-bottom:1px solid var(--border);padding:0 14px;background:var(--card);font-size:13px}
button{font:inherit;cursor:pointer;color:inherit;border:0;background:none;border-radius:5px;padding:4px 8px}
button:hover,button[aria-pressed=true],#run{background:var(--sidebar);color:var(--foreground)}
#run{padding:2px 7px;border-radius:5px;font:600 12px ui-monospace,monospace}
#headline,#labels button{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
nav,#axis{color:var(--muted-foreground)}
#insights{display:flex;align-items:center;gap:6px;overflow:auto;white-space:nowrap;padding:8px 14px 0;color:var(--muted-foreground)}
#insights button{border:1px solid var(--border);border-radius:14px;padding:2px 10px;color:var(--primary)}
nav{margin-left:auto;gap:3px;font-size:12px;flex:none}
nav button[aria-pressed=true]::before{content:'✓ ';color:var(--chart-1)}
#top{position:sticky;top:0;z-index:2;background:var(--background)}
#ribbon,#axis,#plot{margin-left:var(--gutter);margin-right:14px}
#ribbon{height:10px;gap:0;margin-top:12px;border-radius:3px;overflow:hidden}
#ribbon button{height:100%;padding:0;border-radius:0;opacity:.72}
#ribbon button:hover{opacity:1}
#axis{height:30px;position:relative;overflow:hidden}
#axis span{position:absolute;top:6px;padding-left:5px;border-left:1px solid var(--border)}
main{position:relative;user-select:none;-webkit-user-select:none}
#labels{position:absolute;width:var(--gutter);background:var(--card);border-right:1px solid var(--border)}
#labels button{display:block;width:100%;text-align:left;border-radius:0;height:36px;line-height:35px;
 border-bottom:1px solid var(--border);padding:0 12px;scroll-margin-block:128px 48vh}
#labels .child{padding-left:24px;color:var(--muted-foreground)}
#labels .legacy{white-space:normal;font-size:11px;line-height:14px}
#labels .critical{box-shadow:inset 3px 0 var(--error);font-weight:600}
#plot{position:relative;cursor:grab;overflow:hidden;touch-action:pan-y}
canvas{display:block}
svg,#brush{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#brush{background:var(--primary);opacity:.15}
#tip,aside{position:fixed;z-index:3;border:1px solid var(--border);background:var(--card);box-shadow:0 3px 16px color-mix(in srgb,var(--foreground) 9%,transparent)}
#tip{padding:6px 10px;border-radius:6px;pointer-events:none;max-width:95vw;overflow-wrap:anywhere;white-space:pre-line}
aside{bottom:0;left:0;right:0;max-height:48vh;overflow-wrap:anywhere;font-size:13px}
aside:not([hidden]){display:flex;flex-direction:column}
#heading,#details,#links{padding:10px 18px}
#heading{border-bottom:1px solid var(--border)}
#details{overflow:auto;line-height:1.65;overscroll-behavior:contain}
#details:empty,#links:empty{display:none}
#links{display:flex;gap:6px;overflow:auto;flex:none;border-top:1px solid var(--border);white-space:nowrap}
aside button{color:var(--primary);background:var(--sidebar);font-size:12px}
button:disabled{opacity:.45;cursor:default}
#close{float:right;font-size:16px;background:none;color:inherit;padding:0 8px}
#meta,small{color:var(--muted-foreground);font-size:12px}
summary{cursor:pointer;font-weight:550;padding:4px 0}
article{border-left:2px solid var(--border);padding:0 0 0 14px;margin:5px 0 10px 4px}
article summary{font-weight:400;color:var(--primary);padding:2px 0}
.call{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.call b{font:600 13px ui-monospace,monospace}
.pill{border-radius:12px;font-size:11px;background:var(--sidebar);padding:1px 7px}
.claim{max-width:15ch;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.decision{color:var(--primary)}
.error{color:var(--error)}.warning{color:var(--warning)}
.interval{display:block;text-align:left;margin-top:3px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--sidebar);padding:10px;border-radius:5px;
 font:12px/1.6 ui-monospace,monospace;margin:4px 0}
@media(max-width:760px){header{padding:0 6px;gap:4px}}
@media(max-width:520px){body{--gutter:125px}nav button{padding:4px}#headline{font-size:11px}}
`;

const setup = `
const $=id=>document.getElementById(id)
const data=JSON.parse($('data').textContent), {lanes,edges,duration:D}=data
const plot=$('plot'),canvas=$('canvas'),ctx=canvas.getContext('2d'),tip=$('tip'),brush=$('brush')
const H=36, bars=new Map(), owner=new Map(), chain=[...edges]
const spans=new Map(data.spans.map(s=>[s.id,s]))
const short=name=>name.startsWith('tenet.')?name.split('.').at(-1):name
const seconds=(n,d=2)=>(n/1000).toFixed(d)+'s', length=b=>b.end-b.start
const time=ms=>ms<1000 ? ms+'ms' : seconds(ms)
const range=l=>({start:l.bars[0].start,end:l.bars.at(-1).end})
const palette={startup:'chart-5',coord:'chart-2',worker:'chart-1',confirm:'chart-3',probes:'chart-4',probe:'chart-4',warm:'chart-5',seal:'success'}
const variable=k=>'var(--'+(palette[k]||'chart-6')+')'
let rows=[],width=1,left=0,span=D,selected,hover,drag,frame,gesture,colors={}
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)), x=t=>(t-left)*width/span
const local=e=>clamp(e.clientX-plot.getBoundingClientRect().left,0,width)
function add(parent,tag,text){
  const el=document.createElement(tag); el.textContent=text; parent.append(el); return el
}
$('run').textContent=data.run
$('headline').textContent='· '+seconds(D,1)+' · '+data.calls+' calls · $'+data.usd.toFixed(3)+' · '+data.gaps+' gaps'
for(const lane of lanes){
  lane.turns=lane.bars.filter(b=>b.barKind==='llm')
  lane.spans=lane.spanIds.map(id=>spans.get(id))
  lane.bars.forEach((b,i)=>{
    bars.set(b.id,b); owner.set(b.id,lane)
    if(i) chain.push({fromId:lane.bars[i-1].id,toId:b.id})
  })
}
$('background').disabled=!lanes.some(l=>l.background)
function criticalWorkers(){
  const path=new Set(lanes.filter(l=>l.id===data.straggler))
  for(const e of edges)if(e.kind==='settle')path.add(owner.get(e.fromId))
  for(const lane of path){
    const confirmation=edges.find(e=>e.kind==='confirm'&&owner.get(e.toId)===lane)
    if(confirmation)path.add(owner.get(confirmation.fromId))
  }
  return [...path].sort((a,b)=>a.bars[0].start-b.bars[0].start)
}
function ribbon(){
  const end=lanes.at(-1).bars[0].start
  let t=lanes[0].bars[0].end
  function segment(kind,label,a,b){
    if(b<=a)return
    const el=add($('ribbon'),'button','')
    el.style.flex=(b-a)+' 0 0'; el.style.background=variable(kind)
    el.title=label+' · '+time(b-a); el.setAttribute('aria-label',el.title); el.onclick=()=>zoomTo(a,b)
  }
  segment('startup','Startup',0,t)
  for(const lane of criticalWorkers()){
    const w=range(lane), start=clamp(w.start,t,end), stop=clamp(w.end,start,end)
    segment('coord','Coordinator',t,start)
    segment(lane.kind,lane.label,start,stop)
    t=stop
  }
  segment('coord','Coordinator',t,end);segment('seal',lanes.at(-1).label,end,D)
}
const directions=['fromId','toId'].map(key=>Map.groupBy(chain,e=>e[key]))
function related(id){
  const all=new Set()
  for(const [i,links] of directions.entries()){
    const seen=new Set([id]), b=i?'fromId':'toId'
    for(const key of seen)for(const edge of links.get(key)||[])seen.add(edge[b])
    for(const key of seen)all.add(key)
  }
  return all
}
`;

const paint = `
function view(a,s){
  span=clamp(s,Math.min(10,D),D);left=clamp(a,0,D-span);hover=null;tip.hidden=true;draw()
}
function zoomTo(a,b,pad=0){
  cancelAnimationFrame(frame)
  const start=performance.now(),from=left,old=span,w=Math.max(10,b-a),goal=Math.min(D,w*(1+2*pad))
  const dest=clamp(a-w*pad,0,D-goal)
  function animate(now){
    const t=1-(1-clamp((now-start)/200,0,1))**3
    view(from+(dest-from)*t,old+(goal-old)*t)
    if(t<1)frame=requestAnimationFrame(animate)
  }
  frame=requestAnimationFrame(animate)
}
function zoom(f,p=width/2){
  cancelAnimationFrame(frame)
  const s=clamp(span*f,Math.min(D,10),D);view(left+(span-s)*p/width,s)
}
function pan(dx){cancelAnimationFrame(frame);view(left+span*dx/width,span)}
plot.addEventListener('wheel',e=>{
  if(!e.ctrlKey&&!e.shiftKey&&Math.abs(e.deltaY)>=Math.abs(e.deltaX))return
  e.preventDefault()
  if(e.ctrlKey){if(!gesture)zoom(Math.exp(e.deltaY*.012),local(e))}
  else pan(e.shiftKey&&e.deltaY?e.deltaY:e.deltaX)
},{passive:false})
plot.addEventListener('gesturestart',e=>{e.preventDefault();gesture=1})
plot.addEventListener('gesturechange',e=>{
  e.preventDefault()
  if(gesture&&e.scale>0){zoom(gesture/e.scale,Number.isFinite(e.clientX)?local(e):width/2);gesture=e.scale}
})
plot.addEventListener('gestureend',e=>{e.preventDefault();gesture=0})

function layout(){
  rows=lanes.filter(l=>!l.background||pressed('background'))
  $('labels').replaceChildren()
  rows.forEach((l,i)=>{
    const el=add($('labels'),'button',short(l.label)); el.title=l.label; l.y=i*H+H/2; l.el=el
    if(data.insights.some(i=>i.kind==='straggler'&&i.laneId===l.id))el.className='critical'
    if(l.kind==='probe')el.className='child'
    if(l.id==='seal'&&l.label.includes('unmeasured'))el.className='legacy'
    el.disabled=!l.bars.length
    el.onclick=()=>jump(l.turns[0]||l.bars[0])
  })
  width=Math.max(1,plot.clientWidth)
  const height=rows.length*H, scale=Math.min(devicePixelRatio,16384/height,Math.sqrt(16000000/(width*height)))
  canvas.width=width*scale; canvas.height=height*scale
  canvas.style.width=width+'px';canvas.style.height=height+'px'
  ctx.scale(scale,scale);ctx.font='12px system-ui';ctx.textBaseline='middle'
  for(const k of [...Object.values(palette),'chart-6','background','foreground','border','muted-foreground']){
    const sample=add(document.body,'i','');sample.style.color='var(--'+k+')'
    colors[k]=getComputedStyle(sample).color;sample.remove()
  }
  draw()
}
function ticks(){
  $('axis').replaceChildren()
  const min=span*85/width, base=10**Math.floor(Math.log10(min))
  const step=base*[1,2,5,10].find(n=>n*base>=min)
  ctx.fillStyle=colors.border;ctx.globalAlpha=.55
  for(let t=Math.ceil(left/step)*step;t<left+span;t+=step){
    const pos=Math.round(x(t))
    ctx.fillRect(pos,0,1,rows.length*H)
    if(pos<width-58)add($('axis'),'span',seconds(t,Math.max(0,3-Math.floor(Math.log10(step))))).style.left=pos+'px'
  }
}
function outline(wait,active,color,fade){
  ctx.setLineDash(wait?[4,3]:[]);ctx.lineWidth=active?1.8:1
  ctx.strokeStyle=active?colors.foreground:color;ctx.globalAlpha=fade;ctx.stroke();ctx.setLineDash([])
}
function barText(b,a,y,w,fade){
  const solid=b.barKind==='llm'
  let prefix=''
  if(b.barKind==='wait')prefix='Delegating · '
  if(solid)prefix=b.label+' · '
  const text=(w>134?prefix:'')+time(length(b))
  ctx.fillStyle=solid?colors.background:colors.foreground;ctx.globalAlpha=fade
  ctx.fillText(text,a+7,y,w-14)
}
function block(b,y,color,fade,active){
  const a=Math.max(-4,x(b.start)), w=Math.max(2,Math.min(width+4,x(b.end))-a-1)
  if(x(b.end)<0||a>width)return
  const wait=b.barKind==='wait'
  const h=({prep:6,tool:11,wait:16,llm:21})[b.barKind]||18
  const alpha=({prep:.27,tool:.57,wait:.045,llm:1})[b.barKind]||.38
  ctx.beginPath();ctx.roundRect(a,y-h/2,w,h,Math.min(4,w/2))
  ctx.fillStyle=color;ctx.globalAlpha=alpha*fade;ctx.fill()
  if(wait||active)outline(wait,active,color,fade)
  if(h>=16&&w>54)barText(b,a,y,w,fade)
}
function subspans(l,color,fade){
  ctx.fillStyle=color;ctx.globalAlpha=.78*fade
  for(const s of l.spans){
    const w=Math.max(1,x(s.end)-x(s.start)-1)
    ctx.fillRect(x(s.start),l.y+(s.parent?10:6),w,3)
  }
}
function drawRow(l,active,lit){
  const color=colors[palette[l.kind]||'chart-6']
  const fade=active && !l.bars.some(b=>lit.has(b.id)) ? .28 : 1
  l.el.style.opacity=fade
  ctx.globalAlpha=1;ctx.fillStyle=colors.border;ctx.fillRect(0,l.y+17,width,1)
  if(!l.bars.length){ctx.fillStyle=colors['muted-foreground'];ctx.fillText('Individual timing unavailable',10,l.y)}
  for(const b of l.bars)block(b,l.y,color,fade,b===active)
  if(['startup','seal','warm','probes'].includes(l.id))subspans(l,color,fade)
}
function draw(){
  const active=hover||selected, lit=active?related(active.id):new Set()
  ctx.clearRect(0,0,width,rows.length*H); ticks()
  for(const l of rows)drawRow(l,active,lit)
  $('flows').replaceChildren()
  if(pressed('arrows'))for(const edge of edges)arrow(edge,active,lit)
  $('reset').hidden=span>=D
}
function arrow({fromId:a,toId:b},active,lit){
  if(!owner.get(a).el?.isConnected||!owner.get(b).el?.isConnected)return
  const u=x(bars.get(a).end),v=x(bars.get(b).start),y=owner.get(a).y,z=owner.get(b).y
  if(Math.max(u,v)<0||Math.min(u,v)>width)return
  const path=document.createElementNS('http://www.w3.org/2000/svg','path')
  const bend=clamp((v-u)*.48,9,75)
  path.setAttribute('d','M'+u+' '+y+' C'+(u+bend)+' '+y+' '+(v-bend)+' '+z+' '+v+' '+z)
  path.setAttribute('marker-end','url(#head)')
  path.style.opacity=active?(lit.has(a)&&lit.has(b)?1:.06):.28
  $('flows').append(path)
}
`;

export function renderTrace(trace: Trace) {
  const json = JSON.stringify(trace).replaceAll("<", "\\u003c");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Tenet trace</title><style>${style}</style></head><body>
<div id="top"><header><b id="run"></b><span id="headline"></span>
<nav><button id="arrows" aria-pressed="true">Arrows</button><button id="background" aria-pressed="false">Background</button>
<button id="reset" hidden>Reset</button></nav></header>
${trace.insights.length ? '<div id="insights">Bottlenecks</div>' : ""}
<div id="ribbon"></div><div id="axis"></div></div>
<main><div id="labels"></div><div id="plot"><canvas id="canvas" aria-label="Run timeline"></canvas>
<svg id="arrows-layer" aria-hidden="true"><defs><marker id="head" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto">
<path d="M0 0L6 3L0 6Z" fill="var(--foreground)"/></marker></defs>
<g id="flows" fill="none" stroke="var(--foreground)" stroke-width="1.2"></g></svg><div id="brush" hidden></div></div></main>
<div id="tip" hidden></div><aside id="panel" hidden aria-labelledby="title">
<div id="heading"><button id="close" aria-label="Dismiss">×</button>
<strong id="title" aria-live="polite"></strong><div id="meta"></div></div>
<div id="details"></div><footer id="links"></footer></aside>
<script id="data" type="application/json">${json}</script>
<script>"use strict";{
${setup}${paint}${inspect}${controls}
}</script>
</body></html>`;
}
