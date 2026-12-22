import type { Transcript } from "../workspaces/core/src/review/index.ts";
import type { Bar, Lane, Source, TraceSpan } from "./trace.ts";

export function recorded({ doc, started, sidecar }: Source) {
  const raw: TraceSpan[] = [...(doc.timings?.spans ?? []), ...(sidecar?.spans ?? [])];
  const index = new Map(raw.map((s) => [s.id, s]));
  return raw
    .sort((a, b) => a.startedMs - b.startedMs)
    .map((s) => {
      let p = s;
      const seen = new Set<string>();
      while (p.conversation == null && p.parent && !seen.has(p.id)) {
        seen.add(p.id);
        p = index.get(p.parent) ?? p;
      }
      const start = Math.max(0, s.startedMs - started);
      const end = Math.max(start, s.endedMs - started);
      const parent = s.parent ? "span/" + s.parent : null;
      const span = { ...s, id: "span/" + s.id, parent, label: s.label ?? s.name, start, end };
      if (p.conversation != null) span.conversation = p.conversation;
      return span;
    });
}
export type Span = ReturnType<typeof recorded>[number];

function kind(s: Span) {
  if (s.name === "tenet.review.delegate" || s.label === "delegate") return "wait";
  if (s.name === "pi.durable.submit" && s.label === "input") return "prep";
  if (/^(read|consult|report|finish|update|checklist|search|probe)$/.test(s.label)) return "tool";
  if (/\.(read|consult|report|submit|validate)$/.test(s.name) || s.detail?.includes("pi.tool"))
    return "tool";
  return "prep";
}
function segments(turns: Bar[], spans: Span[], transcript: Transcript) {
  const parts: Bar[] = spans
    .filter((s) => s.name !== "tenet.check.coordinate")
    .map((s) => ({ ...s, barKind: kind(s) }));
  const rank = { wait: 0, tool: 1, prep: 2, llm: 3 };
  parts.sort((a, b) => rank[a.barKind!] - rank[b.barKind!] || a.end - a.start - (b.end - b.start));
  // Tool calls can overlap. Use the longest duration only where no recorded interval exists.
  for (const [i, turn] of turns.entries()) {
    const tools = transcript.turns[turn.turnKey!]?.tools ?? [];
    const ms = Math.max(0, ...tools.map((t) => t.durationMs ?? 0));
    const start = turn.end;
    const next = turns[i + 1]?.start ?? Infinity;
    if (!ms || parts.some((s) => s.barKind !== "prep" && s.start < next && s.end > start)) continue;
    const end = Math.min(start + ms, next);
    const id = turn.id + "/tools";
    const wait = tools.some((t) => t.name === "delegate");
    const label = wait ? "Delegation" : "Tool execution";
    const barKind = wait ? "wait" : "tool";
    parts.unshift({ id, label, barKind, start, end, estimated: true });
  }
  return parts;
}

export function fill(
  lane: Lane,
  spans: Span[],
  transcript: Transcript,
  start: number,
  end: number,
  limit = end,
) {
  lane.spanIds = spans.map((s) => s.id);
  const parts = segments(lane.bars, spans, transcript);
  end = Math.max(end, ...parts.map((p) => Math.min(p.end, limit)));
  const bars: Bar[] = [];
  const fallback = { label: "Prep / commit", barKind: "prep", estimated: true } as const;
  function gap(a: number, b: number) {
    const cuts = parts.flatMap((s) => [s.start, s.end]).filter((t) => t > a && t < b);
    let previous;
    for (const stop of [...cuts.sort((x, y) => x - y), b]) {
      if (stop <= a) continue;
      const part = parts.find((p) => p.start <= a && p.end >= stop) ?? fallback;
      const { label, barKind = "prep", estimated = false } = part;
      const id = lane.id + "/gap/" + bars.length;
      if (previous === part) bars.at(-1)!.end = stop;
      else bars.push({ id, start: a, end: stop, label, barKind, estimated });
      previous = part;
      a = stop;
    }
  }
  for (const t of lane.bars) {
    gap(start, t.start);
    bars.push(t);
    start = Math.max(start, t.end);
  }
  gap(start, end);
  lane.bars = bars;
}

export const controls = `
const pressed=id=>$(id).getAttribute('aria-pressed')==='true'
plot.onpointerdown=e=>{
  if(e.button!==0)return
  cancelAnimationFrame(frame);plot.setPointerCapture(e.pointerId);plot.style.cursor='grabbing'
  drag={x:local(e),left,brush:e.shiftKey,bar:hit(e)};hoverAt(null)
}
plot.onpointermove=e=>{
  if(!drag)return hoverAt(hit(e),e)
  const p=local(e),diff=p-drag.x
  if(!drag.brush)return view(drag.left-diff*span/width,span)
  brush.hidden=false;brush.style.left=Math.min(p,drag.x)+'px';brush.style.width=Math.abs(diff)+'px'
}
plot.onpointerup=plot.onpointercancel=e=>{
  if(!drag)return
  const p=local(e),d=drag;drag=null;brush.hidden=true;plot.style.cursor='grab'
  if(e.type==='pointercancel')return
  if(Math.abs(p-d.x)<4)inspect(d.bar)
  else if(d.brush)zoomTo(left+span*Math.min(p,d.x)/width,left+span*Math.max(p,d.x)/width)
}
plot.onpointerleave=()=>hoverAt(null)
plot.ondblclick=e=>{const b=hit(e);if(b)zoomTo(b.start,b.end,.1)}
for(const id of ['arrows','background'])$(id).onclick=()=>{
  $(id).setAttribute('aria-pressed',!pressed(id))
  if(!pressed('background')&&selected&&owner.get(selected.id).background)inspect(null)
  layout()
}
$('reset').onclick=()=>zoomTo(0,D);$('close').onclick=()=>inspect(null)
window.onkeydown=e=>{
  if(e.metaKey||e.ctrlKey||e.altKey)return
  const action={'+':()=>zoom(.7),'=':()=>zoom(.7),'-':()=>zoom(1.4),'0':$('reset').onclick,
    ArrowLeft:()=>pan(-width/5),ArrowRight:()=>pan(width/5),Escape:()=>{hoverAt(null);inspect(null)}}[e.key]
  if(typeof action==='function'){e.preventDefault();action()}
}
for(const item of data.insights){
  const lane=lanes.find(l=>l.id===item.laneId)
  const chip=add($('insights'),'button',item.label)
  chip.title=item.detail
  chip.setAttribute('aria-label',item.detail)
  const match=lane.turns.find(b=>{
    const t=turns[b.turnKey]
    if(item.kind==='length')return t?.stopReason==='length'
    if(item.kind==='rejections')return t?.tools.some(tool=>tool.name==='report'&&tool.isError)
  })
  chip.onclick=()=>jump(match||lane.turns[0]||lane.bars[0])
}
ribbon();layout();window.onresize=layout;window.addEventListener('themechange',layout)
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',layout)
`;

export const inspect = String.raw`
const {chunks,turns,conversations}=data.transcript
const details=$('details'), links=$('links'), panel=$('panel')
function hit(e){
  const row=rows[Math.floor((e.clientY-canvas.getBoundingClientRect().top)/H)],p=local(e)
  if(!row)return
  const near=row.bars.filter(b=>x(b.start)<=p+1&&x(b.end)>=p-1)
  return near.find(b=>b.barKind==='llm')||near.find(b=>p>=x(b.start)&&p<x(b.end))||near[0]
}
function describe(b){
  const lane=owner.get(b.id),name=b.barKind?lane.id+' · '+short(b.label):b.label
  const precision=length(b)<100?3:2
  return name+' · '+time(length(b))+' ('+seconds(b.start,precision)+' → '+seconds(b.end,precision)+')'
}
function overlaps(b){
  const lane=owner.get(b.id)
  if(!b.barKind)return lane.spans
  return lane.spans.filter(s=>s.start<=b.end&&s.end>=b.start)
}
function underPointer(b,e){
  const t=left+local(e)*span/width
  return overlaps(b).filter(s=>s.start<=t&&s.end>=t).sort((a,b)=>length(a)-length(b))[0]
}
function hoverAt(b,e){
  if(b!==hover){hover=b;draw()}
  tip.hidden=!b
  if(!b)return
  const s=underPointer(b,e)
  const hint=s&&s.id!==b.id?[short(s.name),s.detail,s.outcome,time(length(s))].filter(Boolean).join(' · '):''
  tip.textContent=describe(b)+(b.estimated?' · Estimated':'')+(hint?'\n'+hint:'')
  tip.style.left=Math.max(0,Math.min(innerWidth-tip.offsetWidth-8,e.clientX+14))+'px'
  tip.style.top=(e.clientY+tip.offsetHeight+18>innerHeight?e.clientY-tip.offsetHeight-12:e.clientY+14)+'px'
}
function section(parent,label,open=false){
  const group=add(parent,'details','')
  add(group,'summary',label)
  group.open=open
  return group
}
function lazy(parent,label,render){
  const group=section(parent,label)
  group.ontoggle=()=>{
    if(!group.open)return
    group.ontoggle=null
    render(group)
  }
}
function preview(parent,ref){
  if(ref==null){add(parent,'p','No recorded result');return}
  const value=chunks[ref]
  const pre=add(parent,'pre',value.length>600?value.slice(0,600)+'…':value)
  if(value.length<=600)return
  const more=add(parent,'button','Show full ('+value.length+' chars)')
  more.onclick=()=>{pre.textContent=chunks[ref];more.remove()}
}
function pill(parent,label,kind='',title=''){
  const badge=add(parent,'span',label)
  badge.className='pill '+kind
  badge.title=title
}
function toolCall(group,tool){
  const item=add(group,'article',''), line=add(item,'div','')
  line.className='call'
  add(line,'b',tool.name)
  if(tool.durationMs!=null)add(line,'small',time(tool.durationMs))
  if(tool.isError)pill(line,'Error','error')
  if(tool.truncated)pill(line,'Truncated','warning')
  for(const claim of tool.claims)pill(line,claim,'claim',claim)
  for(const d of tool.decisions)pill(line,'→ '+d.id+' '+d.outcome,'decision',d.claim)
  lazy(item,'Arguments',box=>preview(box,tool.argsRef))
  lazy(item,'Result',box=>preview(box,tool.resultRef))
}
function metadata(b,turn){
  const items=[turn?.model,turn?.stopReason,b.status!=='settled'&&b.status]
  const u=turn?.usage
  if(u){
    items.push(u.input+' in',u.output+' out',u.cacheRead+' cache read',u.cacheWrite+' cache write')
    if(u.reasoning!=null)items.push(u.reasoning+' reasoning')
    if(u.cost!=null)items.push('$'+u.cost.toFixed(6))
  }
  if(!turn)items.push(b.tools+' tool calls','Transcript unavailable')
  return items.filter(Boolean).join(' · ')
}
function showTurn(b,lane){
  const turn=turns[b.turnKey]
  $('meta').textContent=metadata(b,turn)
  if(turn?.tools.length){
    const group=section(details,'Tool calls · '+turn.tools.length,true)
    for(const tool of turn.tools)toolCall(group,tool)
  }
  const prose=turn?.textRefs.filter(i=>chunks[i].trim())||[]
  if(prose.length){
    const group=section(details,'Assistant text',true)
    for(const ref of prose)preview(group,ref)
  }
  const conversation=conversations[b.conversation]
  if(conversation||lane.claims)lazy(details,'Assignment & instructions',box=>{
    for(const claim of lane.claims||[])add(box,'div',claim)
    if(lane.reads!=null)add(box,'small',lane.reads+' batch consultations')
    if(!conversation)return
    for(const ref of conversation.promptRefs)preview(box,ref)
    if(conversation.systemRefs.length)add(box,'b','System instructions')
    for(const ref of conversation.systemRefs)preview(box,ref)
  })
}
function breakdown(b){
  const matching=overlaps(b)
  if(!matching.length)return
  const group=section(details,'Span breakdown · '+matching.length,b.barKind!=='llm')
  for(const s of matching){
    const fields=[short(s.name),s.name!==s.label&&s.label,s.detail,s.outcome,time(length(s))]
    const btn=add(group,'button',fields.filter(Boolean).join(' · '))
    btn.className='interval'
    btn.title=s.name+' · '+seconds(s.start,3)+' → '+seconds(s.end,3)+' · Zoom'
    btn.onclick=()=>zoomTo(s.start,s.end,.12)
  }
}
function jump(target){
  const lane=owner.get(target.id)
  if(lane.background&&!pressed('background'))$('background').click()
  inspect(target)
  if(target.start<left||target.end>left+span)zoomTo(target.start,target.end,.25)
  lane.el.scrollIntoView({block:'center'})
}
function link(label,target){
  const btn=add(links,'button',label)
  if(!target){btn.disabled=true;return}
  btn.title=describe(target)
  btn.onclick=()=>jump(target)
}
function showLinks(b,lane){
  const i=lane.turns.indexOf(b)
  if(i>=0){
    link('← Prev turn',lane.turns[i-1])
    link('Next turn →',lane.turns[i+1])
  }
  for(const e of edges){
    if(e.fromId===b.id)link('→ '+e.label,bars.get(e.toId))
    if(e.toId===b.id)link('← '+e.label,bars.get(e.fromId))
  }
}
function inspect(b){
  selected=b;hover=null;tip.hidden=true
  panel.hidden=!b;document.body.style.paddingBottom=b?'48vh':'0'
  details.replaceChildren();links.replaceChildren();draw()
  if(!b)return
  const lane=owner.get(b.id)
  $('title').textContent=describe(b)
  $('meta').textContent=b.estimated?'Estimated from archived timings':''
  if(b.barKind==='llm')showTurn(b,lane)
  breakdown(b)
  showLinks(b,lane)
  details.scrollTop=0
  if(lane.el.getBoundingClientRect().bottom>panel.getBoundingClientRect().top)
    lane.el.scrollIntoView({block:'center'})
}
`;
