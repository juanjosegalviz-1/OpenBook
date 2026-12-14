// La guía vive sobre la página, independiente de las anotaciones y del texto seleccionable.
window.readingBar = function(panel, pref, save, actions) {
  const studio=document.getElementById('studio')
  const stage=document.getElementById('snStage')
  const bar=document.createElement('div')
  bar.className='reading-bar'
  bar.hidden=true
  bar.setAttribute('role','group')
  bar.setAttribute('aria-label','Control de lectura')
  const button=(id,name,path)=>`<button id="read${id}" title="${name}" aria-label="${name}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`
  const pause='M8 5v14M16 5v14'
  bar.innerHTML=`
    <div class="read-info"><span></span><input type="range" min="0" max="1000" aria-label="Posición en la página"></div>
    ${button('Prev','Fragmento anterior','M5 5v14M19 5L9 12l10 7Z')}
    <button id="readBack" title="Retroceder 10 segundos (aproximado en voz directa)">−10<span>s</span></button>
    ${button('Pause','Pausar',pause)}
    <button id="readForward" title="Avanzar 10 segundos (aproximado en voz directa)">+10<span>s</span></button>
    ${button('Next','Fragmento siguiente','M19 5v14M5 5l10 7-10 7Z')}
    <button id="readRate" title="Cambiar velocidad"></button>
    ${button('Settings','Ajustes de lectura','M4 7h5m4 0h7M4 17h10m4 0h2M9 4h4v6H9zM14 14h4v6h-4z')}
    ${button('Stop','Detener lectura','M6 6h12v12H6Z')}`
  studio.append(bar)
  const $=id=>document.getElementById('read'+id)
  const slider=bar.querySelector('input')
  const info=bar.querySelector('.read-info span')
  const overlay=document.createElement('div')
  overlay.className='read-overlay'
  overlay.setAttribute('aria-hidden','true')
  let current, word, dragging=false, originalCopy=null
  for(const key of ['Prev','Back','Pause','Forward','Next','Rate','Settings','Stop'])
    $(key).onclick=()=>actions[key]()
  slider.oninput=()=>{dragging=true}
  slider.onchange=()=>{dragging=false;actions.seek(slider.value/1000)}
  slider.onblur=()=>{dragging=false}
  function settings(){
    overlay.dataset.style=$('Style').value
    overlay.style.setProperty('--guide',$('Color').value)
    overlay.style.setProperty('--strength',$('Opacity').value+'%')
  }
  for(const key of ['Style','Color','Opacity','Tap']){
    const input=$(key)
    const prop=key==='Tap'?'checked':'value'
    input[prop]=pref['guide'+key]??input[prop]
    input.oninput=settings
    input.onchange=e=>{
      e.stopPropagation()
      pref['guide'+key]=input[prop]
      settings()
      save()
    }
  }
  settings()
  function watchOriginal(host){
    const next=host?.querySelector?.('.sn-original-copy')||null
    if(next===originalCopy)return
    if(originalCopy)resize.unobserve(originalCopy)
    originalCopy=next
    if(next)resize.observe(next)
  }
  function draw(scroll=true){
    if(!current)return
    const {page,map,start,end}=current
    const wrap=stage.querySelector(`[data-page="${page}"]`)
    if(!wrap)return
    const layer=wrap.querySelector(map.pair?'.sn-translated-copy':'.sn-text-layer')
    if(!layer)return
    const host=map.pair?layer.parentElement:wrap
    watchOriginal(map.pair?host:null)
    const bounds=host.getBoundingClientRect()
    const group=document.createDocumentFragment()
    function mark(a,b,active){
      const rects=map.rects(a,b,layer)
      for(const r of rects){
        const el=document.createElement('i')
        el.className=active?'read-word':'read-box'
        el.style.cssText=`left:${r.left-bounds.left+host.scrollLeft-1}px;top:${r.top-bounds.top+host.scrollTop-1}px;width:${r.width+2}px;height:${r.height+2}px`
        group.append(el)
      }
      return rects
    }
    const rects=mark(start,end,false)
    const focus=word?mark(word[0],word[1],true):rects
    overlay.replaceChildren(group)
    if(overlay.parentNode!==host)host.append(overlay)
    if(!scroll||!focus.length||!getSelection().isCollapsed)return
    const box=stage.getBoundingClientRect()
    const first=focus[0],last=focus.at(-1)
    const bottom=Math.min(box.bottom,bar.getBoundingClientRect().top)-18
    const top=box.top+Math.min(100,box.height/4)
    if(map.pair&&(first.top<bounds.top+8||last.bottom>bounds.bottom-8)){
      const before=host.scrollTop
      host.scrollTop+=first.top-bounds.top-host.clientHeight/4
      if(host.scrollTop!==before)return draw()
    }
    if(first.top<top||last.bottom>bottom)
      stage.scrollTop+=first.top-top-Math.max(0,(bottom-top-(last.bottom-first.top))/3)
    if(first.left<box.left||first.right>box.right)
      stage.scrollLeft+=first.left-box.left-box.width/4
  }
  const observer=new MutationObserver(()=>draw(!!current?.map.pair))
  const resize=new ResizeObserver(entries=>{
    if(!current)return
    const originalChanged=entries.some(entry=>entry.target===originalCopy)
    draw(originalChanged?!!current.map.pair:false)
  })
  function highlight(cue,options){
    current=cue
    word=null
    // Solo la voz del dispositivo con boundaries (al reanudar o desde selección)
    // puede adelantar la palabra de inicio; WAV, voz local y fragmentos traducidos
    // mantienen únicamente el recuadro del fragmento.
    if(options===true&&cue.at!=null&&cue.at>=cue.start&&cue.at<cue.end){
      const match=/[\p{L}\p{N}\p{M}’'-]+/u.exec(cue.map.text.slice(cue.at,cue.end))
      if(match)word=[cue.at+match.index,cue.at+match.index+match[0].length]
    }
    observer.disconnect()
    resize.disconnect()
    originalCopy=null
    const wrap=stage.querySelector(`[data-page="${cue.page}"]`)
    const layer=cue.map.pair?wrap:wrap?.querySelector('.sn-text-layer')
    if(layer)observer.observe(layer,{childList:true})
    if(cue.map.pair&&wrap)resize.observe(wrap)
    info.textContent=`Pág. ${cue.page}`
    if(!dragging)slider.value=1000*cue.start/cue.map.text.length
    draw()
  }
  function boundary(index){
    if(!current)return
    const {map,start,end}=current
    const match=/[\p{L}\p{N}\p{M}’'-]+/u.exec(map.text.slice(start+index,end))
    if(!match)return
    const a=start+index+match.index
    word=[a,a+match[0].length]
    if(!dragging)slider.value=1000*a/map.text.length
    draw()
    return a
  }
  function paused(value){
    const btn=$('Pause')
    btn.title=value?'Continuar':'Pausar'
    btn.setAttribute('aria-label',btn.title)
    btn.querySelector('path').setAttribute('d',value?'M6 4l13 8-13 8Z':pause)
  }
  function open(rate){
    bar.hidden=false
    $('Rate').textContent=Number(rate.toFixed(2))+'×'
    paused(false)
  }
  function clear(){
    current=word=null
    observer.disconnect()
    resize.disconnect()
    originalCopy=null
    overlay.remove()
    bar.hidden=true
  }
  function click(e){
    if(bar.hidden||!$('Tap').checked||e.detail>1||!e.target.closest('.tool-hand .sn-text-layer span,.sn-translated-copy')||!getSelection().isCollapsed)return
    const range=document.caretRangeFromPoint?.(e.clientX,e.clientY)
    if(range)actions.listenAt(range)
  }
  stage.addEventListener('click',click)
  return {open,paused,highlight,boundary,clear,destroy(){
    clear()
    stage.removeEventListener('click',click)
    bar.remove()
  }}
}
