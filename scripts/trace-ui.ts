export const controls = `
const pressed=id=>$(id).getAttribute('aria-pressed')==='true'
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
$('slow').onclick=()=>lanes.find(l=>l.id===data.straggler)?.el.scrollIntoView({block:'center',behavior:'smooth'})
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
