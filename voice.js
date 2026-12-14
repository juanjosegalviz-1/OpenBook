// Una sesión por libro. Solo extraemos el texto necesario para el bloque en curso.
window.createNarrator = function(doc, data, title, save, persist, reveal, study) {
  const synth = window.speechSynthesis
  const toggle = document.getElementById('snListen')
  const panel = document.createElement('div')
  panel.className = 'narrator'
  panel.hidden = true
  panel.innerHTML = `
    <div class="voice-heading"><strong>Lectura en voz alta</strong><button aria-label="Ocultar lector" id="voiceClose">×</button></div>
    <label>Leer<select id="scope"><option value="all">Todo el PDF</option><option value="resume">Continuar escuchando</option><option value="rest">Desde la página actual</option><option value="page">Solo esta página</option></select></label>
    <div class="voice-pair">
      <label>Idioma del PDF<select id="source"></select></label>
      <label>Escuchar en<select id="target"></select></label>
    </div>
    <small id="translation"></small>
    <label>Motor de voz<select id="engine"><option value="system">Voces del dispositivo</option><option value="local">Local sin conexión · WAV</option></select></label>
    <label id="voiceChoice">Voz<select id="speaker"></select></label>
    <small id="engineInfo"></small>
    <label>Velocidad <output id="speed"></output><input id="rate" type="range" min="0.6" max="2" step="0.05"></label>
    <fieldset class="guide-options">
      <legend>Seguimiento del texto</legend>
      <label>Estilo<select id="readStyle"><option value="box">Recuadro</option><option value="fill">Resaltado</option><option value="line">Subrayado</option><option value="off">Oculto</option></select></label>
      <label>Color<input id="readColor" type="color" value="#2876f8"></label>
      <label>Intensidad<input id="readOpacity" type="range" min="5" max="65" value="20"></label>
      <label class="read-tap"><input id="readTap" type="checkbox">Saltar al tocar una palabra durante la lectura</label>
    </fieldset>
    <small>Selecciona texto y elige «Escuchar desde aquí» para empezar a leer. Seleccionar o subrayar no activa la voz.</small>
    <div class="voice-time"><span id="estimate"></span><button id="measure">Calcular duración</button></div>
    <small id="generationTime"></small><progress value="0" max="1"></progress>
    <div id="voiceStatus" role="status">Listo para leer.</div>
    <div class="voice-actions"><button id="playVoice">▶ Reproducir</button><button id="stopVoice" disabled>Detener</button></div>
    <div id="recordings"></div>`
  document.getElementById('studio').append(panel)
  const $ = id => panel.querySelector('#'+id)
  const meter = panel.querySelector('progress')
  const pref = data.narration ||= {source:'es',target:'es',rate:1}
  const languages = {es:'Español',en:'Inglés',fr:'Francés',de:'Alemán',it:'Italiano',pt:'Portugués'}
  let currentURL, generation=0
  const audioKey=`audio:${data.bookId || crypto.randomUUID()}`
  let controller, utterance, voices=[], paused=false, estimateWords=0
  let position, recording, liveAudio, intent=0, lastPage
  const activePair=()=>study?.activePair||''
  function bookmark(){
    const pair=activePair()
    if(!pair)return pref
    pref.translatedPositions||={}
    return pref.translatedPositions[pair]||={}
  }
  const language=()=>activePair().split('>')[1]||pref.target
  const bar=window.readingBar(panel,pref,save,{
    listenAt, Prev:()=>move(-1),Next:()=>move(1),Back:()=>move(-10),Forward:()=>move(10),
    Stop:stop,Settings:()=>show(panel.hidden),seek:f=>{
      if(!position)return
      const at=Math.floor(f*position.map.text.length)
      if(recording){
        const part=pref.recordings.find(r=>r.cues?.some(c=>c.page===position.page&&c.end>at))
        if(part){
          const i=part.cues.findIndex(c=>c.page===position.page&&c.end>at)
          const time=part.cues[i-1]?.until||0
          if(part===recording.info)recording.player.currentTime=time
          else playRecording(part,null,time,recording.player.playbackRate)
          return
        }
      }
      restart(position.page,at)
    },
    Pause:()=>{
      if(recording){
        const a=recording.player
        if(a.paused)a.play().catch(()=>show(true))
        else a.pause()
      }else $('playVoice').click()
    },
    Rate:()=>{
      const rate=recording?recording.player.playbackRate:pref.rate
      const next=[0.75,1,1.25,1.5,1.75,2].find(x=>x>rate)||0.75
      if(recording){
        recording.player.playbackRate=next
        bar.open(next)
        bar.paused(recording.player.paused)
      }else if(position){
        $('rate').value=String(next)
        pref.rate=next
        restart(position.page,position.at)
      }
    }
  })
  async function pageMap(page,pair=activePair(),signal=controller?.signal){
    if(pair){
      const text=await study.spokenPage(page,pair,signal)
      return {...window.readingMap({items:[{str:text}]}),pair}
    }
    const ocr=data.ocr?.[page]
    if(lastPage?.page!==page||lastPage.ocr!==ocr){
      const pending=(ocr?Promise.resolve(ocr):doc.getPage(page).then(p=>p.getTextContent())).then(window.readingMap)
      lastPage={page,pending,ocr}
    }
    return lastPage.pending
  }
  function wordStart(text,index){
    index=Math.max(0,Math.min(index,text.length-1))
    while(index>0&&!/\s/.test(text[index-1]))index--
    return index
  }
  async function listenAt(range){
    const node=range.startContainer
    const layer=(node.nodeType===Node.ELEMENT_NODE?node:node.parentElement)?.closest('.sn-text-layer,.sn-translated-copy')
    if(!layer||controller&&!position)return
    const page=Number(layer.closest('.sn-page').dataset.page)
    const turn=++intent
    try{
      const map=await pageMap(page)
      if(turn!==intent)return
      const at=map.offset(range,layer)
      if(at==null)return window.notify('Selecciona una palabra del texto del PDF.')
      getSelection().removeAllRanges()
      restart(page,at,true)
    }catch{
      if(turn===intent)window.notify('No se pudo leer esta selección.')
    }
  }
  function restart(page,at,seed){
    stop()
    if($('playVoice').disabled){show(true);status('Elige una voz disponible o el motor local.');return}
    run(false,{page,at,seed:!!seed})
  }
  async function move(delta){
    if(!position)return
    if(recording){
      const {player,index,info}=recording
      const cues=info.cues
      const target=Math.abs(delta)===10?player.currentTime+delta:
        delta<0?(index>0?cues[index-2]?.until||0:-1):(cues[index+1]?cues[index].until:player.duration)
      if(target>=0&&target<player.duration){player.currentTime=target;return}
      const next=pref.recordings[info.part-1+Math.sign(delta)]
      if(next?.cues){
        const end=next.cues.at(-1).until
        const time=delta===-1?next.cues.at(-2)?.until||0:delta<0?end+target:target-player.duration
        playRecording(next,null,Math.max(0,time),player.playbackRate)
      }else player.currentTime=target<0?0:player.duration
      return
    }
    const turn=++intent
    let {page,map,at,start,end}=position
    let remaining=Math.abs(delta)===10?Math.round(25*pref.rate):0
    const dir=Math.sign(delta)
    if(!remaining)at=dir===1?end:start-1
    while(turn===intent){
      if(remaining){
        const words=[...map.text.matchAll(/\S+/g)].map(m=>m.index)
        const candidates=dir>0?words.filter(x=>x>at):words.filter(x=>x<at).reverse()
        if(candidates.length>=remaining)return restart(page,candidates[remaining-1])
        remaining-=candidates.length
      }else if(dir>0&&at<map.text.length){
        return restart(page,at+map.text.slice(at).search(/\S/))
      }else if(dir<0&&at>=0){
        const parts=fragment(map.text.slice(0,at).trim())
        if(parts.length)return restart(page,map.text.lastIndexOf(parts.at(-1),at))
      }
      if(page+dir<1||page+dir>doc.numPages)return restart(page,dir<0?0:wordStart(map.text,map.text.length))
      page+=dir
      try{map=await pageMap(page)}catch(error){
        if(turn===intent)window.notify(error.message)
        return
      }
      at=dir>0?(remaining?-1:0):map.text.length
    }
  }
  const status = msg => $('voiceStatus').textContent=msg
  for(const key of ['source','target']){
    for(const [code,name] of Object.entries(languages))$(key).add(new Option(name,code))
    $(key).value=pref[key]
  }
  $('rate').value=pref.rate
  $('engine').value=pref.engine || (synth?'system':'local')
  $('engine').options[0].disabled=!synth
  $('scope').value=pref.page?'resume':'all'
  $('scope').options[1].disabled=!pref.page
  function refresh(){
    const local=$('engine').value==='local'
    const different=$('source').value!==$('target').value
    const included=window.bookTranslator&&$('source').value==='en'&&$('target').value==='es'
    $('translation').textContent=activePair()?'Se leerá la traducción que ves en la hoja.':!different?'Se leerá el texto original.':included?
      'Inglés → español incluido. Funciona sin conexión.':window.Translator?
      'Traducción en el dispositivo. La primera vez puede descargar un modelo.':
      'Este navegador no ofrece traducción local. Usa el idioma original o Chrome de escritorio compatible.'
    $('voiceChoice').hidden=local
    $('engineInfo').textContent=local?'Voz sintética ligera. Genera archivos descargables por partes, sin enviar el texto.':
      'Reproducción inmediata. Una voz en línea puede enviar texto al proveedor.'
    $('speed').value=Number($('rate').value)+'×'
    const seconds=60*estimateWords/(150*Number($('rate').value))
    $('estimate').textContent=seconds?`≈ ${seconds>=60?Math.ceil(seconds/60)+' min':Math.ceil(seconds)+' s'} de audio`:'Base: 150 palabras/min'
    const secondsPerWord=Number(localStorage.getItem(`wav:${$('target').value}`))
    $('generationTime').textContent=local?(secondsPerWord&&estimateWords?
      `Generación estimada en este equipo: ${Math.ceil(estimateWords*secondsPerWord)} s, sin traducción.`:
      'El tiempo de generación se estima durante la síntesis.'):''
    $('playVoice').disabled=!activePair()&&different&&!window.Translator&&!included||(!local&&!voices.length)
    $('playVoice').textContent=local&&$('scope').value!=='resume'?'Generar WAV':'▶ Reproducir'
  }
  function updateVoices(){
    if(controller)return
    const pair=activePair()
    const [source,target]=pair?pair.split('>'):[pref.source,pref.target]
    for(const [key,code] of [['source',source],['target',target]]){
      if(![...$(key).options].some(o=>o.value===code))$(key).add(new Option(code,code))
      $(key).value=code
      $(key).disabled=!!pair
    }
    $('scope').options[1].disabled=!bookmark().page
    if($('scope').value==='resume'&&!bookmark().page)$('scope').value=pair?'rest':'all'
    voices=(synth?.getVoices()||[]).filter(v=>v.lang.split(/[-_]/)[0] === $('target').value)
      .sort((a,b)=>Number(b.localService)-Number(a.localService))
    $('speaker').replaceChildren(...voices.map(v=>new Option(`${v.name} · ${v.localService?'local':'en línea'}`,v.voiceURI)))
    if(!voices.length)$('speaker').add(new Option('Sin voces · usa el motor WAV',''))
    if(voices.some(v=>v.voiceURI===pref.voice))$('speaker').value=pref.voice
    refresh()
  }
  synth?.addEventListener('voiceschanged',updateVoices)
  updateVoices()
  function show(open){
    panel.hidden=!open
    toggle.setAttribute('aria-expanded',open)
    toggle.classList.toggle('active',open)
    if(open){updateVoices();resumeWav()}
  }
  function listenTranslated(page){
    if(!activePair())return
    if(controller||recording)stop()
    updateVoices()
    if(!voices.length&&languages[language()])$('engine').value='local'
    refresh()
    const saved=bookmark()
    const resume=saved.page===page
    restart(page,resume?saved.char||0:0,resume)
  }
  toggle.onclick=()=>{
    if(!activePair()||controller||recording||!panel.hidden)return show(panel.hidden)
    listenTranslated(data.lastPage||1)
  }
  $('voiceClose').onclick=()=>show(false)
  $('rate').oninput=refresh
  panel.onchange=e=>{
    if(e.target===$('scope'))estimateWords=0
    if(e.target===$('source'))$('target').value=$('source').value
    if(e.target===$('speaker'))pref.voice=$('speaker').value
    if(!activePair())Object.assign(pref,{source:$('source').value,target:$('target').value})
    Object.assign(pref,{rate:+$('rate').value,engine:$('engine').value})
    updateVoices()
    save()
    status('Listo para leer.')
  }
  function busy(value,stream=false){
    panel.querySelectorAll('select,input,#measure').forEach(x=>x.disabled=value&&!x.closest('.guide-options'))
    $('stopVoice').disabled=!value
    if(value){
      $('playVoice').disabled=!stream
      $('playVoice').textContent=stream?'Pausar':'Preparando…'
    }else updateVoices()
  }
  function stop(){
    intent++
    generation++
    const audio=panel.querySelector('audio')
    if(recording)pref.wav={key:recording.info.key,time:recording.player.currentTime}
    audio?.pause()
    audio?.remove()
    if(position){
      save()
      if(!recording&&bookmark().page){$('scope').value='resume';estimateWords=0}
    }
    recording=null
    position=null
    bar.clear()
    controller?.abort()
    if(utterance){synth.cancel();if(synth.paused)synth.resume()}
    utterance=null
    controller=null
    paused=false
    busy(false)
    status('Detenido.')
  }
  $('stopVoice').onclick=stop
  function speak(text,signal,cue,translated,seed){
    return new Promise((resolve,reject)=>{
      const u=new SpeechSynthesisUtterance(text)
      utterance=u
      u.voice=voices[$('speaker').selectedIndex]
      u.lang=u.voice.lang
      u.rate=pref.rate
      u.onstart=()=>{if(!signal.aborted&&utterance===u)bar.highlight(cue,!!seed&&!translated)}
      if(!translated)u.onboundary=e=>{
        if(signal.aborted||utterance!==u||e.name==='sentence')return
        const at=bar.boundary(e.charIndex)
        if(at!=null)bookmark().char=cue.at=at
      }
      const cancel=()=>reject(signal.reason)
      signal.addEventListener('abort',cancel,{once:true})
      u.onend=()=>{signal.removeEventListener('abort',cancel);resolve()}
      u.onerror=()=>reject(new Error('Esa voz no respondió. Prueba otra voz o genera WAV local.'))
      synth.speak(u)
    })
  }
  async function localSpeak(text,signal,cue){
    const blob=await window.exportSpeech({chunks:[text],lang:language(),rate:pref.rate,signal})
    signal.throwIfAborted()
    const url=URL.createObjectURL(blob)
    const audio=liveAudio=new Audio(url)
    let cancel
    try{
      await new Promise((resolve,reject)=>{
        cancel=()=>{audio.pause();reject(signal.reason)}
        signal.addEventListener('abort',cancel,{once:true})
        audio.onended=resolve
        audio.onerror=()=>reject(Error('No se pudo reproducir el fragmento.'))
        audio.onplaying=()=>{if(!signal.aborted)bar.highlight(cue)}
        if(!paused)audio.play().catch(reject)
      })
    }finally{
      signal.removeEventListener('abort',cancel)
      if(liveAudio===audio)liveAudio=null
      URL.revokeObjectURL(url)
    }
  }
  function fragment(text){
    const pieces=[]
    while(text.length>180){
      const cut=Math.max(text.lastIndexOf('. ',179),text.lastIndexOf('? ',179),text.lastIndexOf('! ',179))
      const end=cut>50?cut+1:text.lastIndexOf(' ',180)>0?text.lastIndexOf(' ',180):180
      pieces.push(text.slice(0,end))
      text=text.slice(end).trim()
    }
    if(text)pieces.push(text)
    return pieces
  }
  function clearAudio(){
    generation++
    panel.querySelector('audio')?.pause()
    $('recordings').replaceChildren()
    if(currentURL)URL.revokeObjectURL(currentURL)
    currentURL=null
  }
  function addRecording(info,blobFallback){
    const entry=document.createElement('div')
    const play=document.createElement('button')
    const link=document.createElement('a')
    play.textContent=`▶ ${info.lang.toUpperCase()} · Parte ${info.part} · hasta pág. ${info.page}`
    link.textContent='Descargar WAV'
    link.download=`${title.slice(0,75)}-${info.lang}-${info.part}.wav`
    play.onclick=()=>playRecording(info,blobFallback)
    link.hidden=true
    entry.append(play,link)
    entry.dataset.key=info.key
    $('recordings').append(entry)
  }
  async function playRecording(info,blobFallback,time=0,rate=1){
      if(controller&&!position)return
      if((info.pair||'')!==activePair())return status(info.pair?
        'Abre la traducción correspondiente para escuchar esta grabación.':'Vuelve a Original para escuchar esta grabación.')
      stop()
      const turn=generation
      const entry=[...$('recordings').children].find(e=>e.dataset.key===info.key)
      const link=entry.querySelector('a')
      const blob=blobFallback||await dbGet('library',info.key)
      if(turn!==generation)return
      if(!blob)return status('Audio no disponible. Genera una nueva copia.')
      if(currentURL)URL.revokeObjectURL(currentURL)
      panel.querySelectorAll('#recordings a').forEach(a=>a.hidden=true)
      const player=document.createElement('audio')
      player.controls=true
      link.href=player.src=currentURL=URL.createObjectURL(blob)
      link.hidden=false
      entry.append(player)
      player.playbackRate=rate
      player.currentTime=time
      const sync=async()=>{
        if(turn!==generation||!info.cues)return
        const index=info.cues.findIndex(c=>c.until>player.currentTime)
        if(index<0||recording?.index===index)return
        const cue=info.cues[index]
        recording={player,index,info}
        const map=await pageMap(cue.page,info.pair||'').catch(()=>null)
        if(!map){if(turn===generation){stop();show(true);status('Falta la traducción de esta página.')}return}
        if(turn!==generation||recording.index!==index)return
        await reveal(cue.page)
        if(turn!==generation||recording.index!==index)return
        position={...cue,map,at:cue.start}
        bar.highlight(position)
        status(`Parte ${info.part} · Página ${cue.page}`)
        pref.wav={key:info.key,time:player.currentTime}
        save()
      }
      player.ontimeupdate=sync
      player.onseeked=sync
      player.onplay=()=>{
        if(turn!==generation){player.pause();return}
        if(!info.cues){status('Genera el WAV de nuevo para activar el seguimiento.');return}
        show(false)
        bar.open(player.playbackRate)
        sync()
      }
      player.onpause=()=>{
        if(turn!==generation||!info.cues)return
        bar.paused(true)
        pref.wav={key:info.key,time:player.currentTime}
        save()
      }
      player.onended=()=>{
        if(turn!==generation)return
        const next=pref.recordings?.[info.part]
        if(next)playRecording(next,null,0,player.playbackRate)
        else{stop();delete pref.wav;save();status('Lectura terminada.')}
      }
      player.play().catch(()=>{if(turn===generation){show(true);status('Pulsa reproducir en el control de audio.')}})
  }
  for(const info of pref.recordings||[])addRecording(info)
  function resumeWav(){
    $('resumeWav')?.remove()
    const info=pref.recordings?.find(r=>r.key===pref.wav?.key)
    if(!info||recording)return
    const btn=document.createElement('button')
    btn.id='resumeWav'
    btn.textContent=`Continuar WAV · Parte ${info.part}`
    btn.onclick=()=>playRecording(info,null,pref.wav?.time||0)
    $('recordings').before(btn)
  }
  resumeWav()
  async function run(measure,from){
    if(controller)return
    const signal=(controller=new AbortController()).signal
    const offline=$('engine').value==='local'
    const pair=activePair()
    const progress=bookmark()
    const lang=language()
    const local=offline&&!from
    const scope=from?'rest':$('scope').value
    const first=from?.page??(scope==='all'?1:scope==='resume'?progress.page:data.lastPage)
    const last=scope==='page'?first:doc.numPages
    const seedStart=!!from?.seed||(!from&&scope==='resume')
    const total=last-first+1
    let translator, words=0, skipped=0, part=0, chunks=[], cues=[], chars=0
    let generated=0, elapsed=0, synthesizedWords=0
    const pending=[]
    busy(true)
    meter.value=0
    if(panel.querySelector('audio')) {
      panel.querySelector('audio').pause()
      panel.querySelector('audio').remove()
      generation++
      recording=position=null
      bar.clear()
    }
    const writeBlock=async page=>{
      if(!chunks.length)return
      const start=performance.now()
      const blob=await window.exportSpeech({chunks,lang,rate:pref.rate,signal,
        onProgress:(done,count,secondsElapsed)=>{
          if(signal.aborted)return
          cues[done-1].until=secondsElapsed
          const seconds=(performance.now()-start)/1000
          const remaining=done?Math.ceil(seconds*(count-done)/done):null
          status(`Parte ${part+1} · ${done}/${count} fragmentos${remaining!==null?` · ≈ ${remaining} s restantes en esta parte`:''}`)
        }})
      signal.throwIfAborted()
      elapsed+=(performance.now()-start)/1000
      synthesizedWords+=chunks.join(' ').split(/\s+/).length
      const secondsPerWord=elapsed/synthesizedWords
      localStorage.setItem(`wav:${lang}`,String(secondsPerWord))
      const pendingWords=estimateWords?estimateWords-words:synthesizedWords*(1-meter.value)/Math.max(.01,meter.value)
      $('generationTime').textContent=`≈ ${Math.max(0,Math.ceil(pendingWords*secondsPerWord))} s restantes, sin traducción.`
      generated+=blob.size
      const info={key:`${audioKey}:${crypto.randomUUID()}`,lang,pair,part:++part,page,cues}
      const stored=await dbPut('library',info.key,blob)
      if(signal.aborted){if(stored)dbDelete('library',info.key);signal.throwIfAborted()}
      if(!stored){
        addRecording(info,blob)
        throw Error('Sin espacio para guardar audio. Descarga la última parte antes de salir.')
      }
      pending.push(info)
      projectDB.audio(info.key,blob)
      chunks=[];cues=[];chars=0
    }
    try{
      status('Preparando el texto…')
      if(!measure&&!pair&&pref.source!==pref.target){
        const opts={sourceLanguage:pref.source,targetLanguage:pref.target}
        const engine=window.bookTranslator||window.Translator
        if(await engine.availability(opts)==='unavailable')throw Error('Este par de idiomas no está disponible en el dispositivo.')
        status('Preparando el modelo de traducción…')
        translator=await engine.create({...opts,signal})
      }
      const startChar=from?.at??(scope==='resume'?progress.char:null)
      const startOffset=scope==='resume'&&startChar==null?progress.offset||0:0
      for(let n=first;n<=last;n++){
        signal.throwIfAborted()
        const map=await pageMap(n,pair,signal)
        signal.throwIfAborted()
        const text=map.text
        if(!text){skipped++;continue}
        let cursor=n===first&&startChar!=null?wordStart(text,startChar):0
        const parts=fragment(text.slice(cursor))
        for(let i=0;i<parts.length;i++){
          signal.throwIfAborted()
          const start=text.indexOf(parts[i],cursor)
          cursor=start+parts[i].length
          if(n===first&&i<startOffset)continue
          words+=parts[i].split(/\s+/).length
          meter.value=(n-first+i/parts.length)/total
          status(`Página ${n} de ${doc.numPages} · ${Math.round(meter.value*100)} %`)
          if(measure)continue
          const spoken=translator?await translator.translate(parts[i],{signal}):parts[i]
          signal.throwIfAborted()
          if(local){
            chunks.push(spoken)
            cues.push({page:n,start,end:cursor})
            chars+=spoken.length
            if(chars>=3200)await writeBlock(n)
          }else{
            if(!position){
              busy(true,true)
              show(false)
              bar.open(pref.rate)
            }
            progress.page=n
            progress.char=start
            delete progress.offset
            $('scope').options[1].disabled=false
            const cue=position={page:n,map,start,end:cursor,at:start}
            await reveal(n)
            signal.throwIfAborted()
            save()
            const seedWord=seedStart&&n===first&&i===0&&!offline&&!translator
            if(offline)await localSpeak(spoken,signal,cue)
            else await speak(spoken,signal,cue,!!translator,seedWord)
          }
        }
      }
      if(!words)throw Error('No hay texto seleccionable en estas páginas. Un escaneo necesita OCR.')
      if(!measure&&local)await writeBlock(last)
      signal.throwIfAborted()
      if(pending.length){
        const previous=pref.recordings||[]
        pref.recordings=pending
        if(!await persist()){
          pref.recordings=previous
          throw Error('No se pudo guardar la narración.')
        }
        for(const old of previous)dbDelete('library',old.key)
        signal.throwIfAborted()
        clearAudio()
        $('resumeWav')?.remove()
        delete pref.wav
        for(const info of pending)addRecording(info)
      }
      meter.value=1
      estimateWords=words
      const result=measure?`${words} palabras · duración estimada${pair?' de la traducción':' sin traducir'}.`:local?
        `${part} parte(s) · ${(generated/1e6).toFixed(1)} MB · ${elapsed.toFixed(1)} s de síntesis. Pulsa una parte para escuchar o descargar.`:'Lectura terminada.'
      status(result+(skipped?` ${skipped} página(s) sin texto.`:''))
      if(!measure&&!local){delete progress.page;delete progress.offset;delete progress.char;$('scope').options[1].disabled=true;$('scope').value='all';save()}
    }catch(err){
      if(!signal.aborted){show(true);status(err.message||'No se pudo preparar el audio.')}
    }finally{
      if(pref.recordings!==pending)for(const info of pending)dbDelete('library',info.key)
      translator?.destroy()
      if(controller?.signal===signal){
        if(!measure){position=null;bar.clear()}
        controller=null;utterance=null;paused=false;busy(false)
      }
    }
  }
  $('measure').onclick=()=>run(true)
  $('playVoice').onclick=()=>{
    if(!controller){
      if($('engine').value==='local'&&$('scope').value==='resume'&&bookmark().page)
        return restart(bookmark().page,bookmark().char||0)
      if($('engine').value==='local'&&pref.recordings?.length&&!confirm('¿Reemplazar el audio generado de este PDF?'))return
      return run(false)
    }
    if($('engine').value==='local'){
      if(paused)liveAudio?.play().catch(()=>stop())
      else liveAudio?.pause()
    }else if(paused)synth.resume()
    else synth.pause()
    paused=!paused
    bar.paused(paused)
    $('playVoice').textContent=paused?'Continuar':'Pausar'
  }
  return {listenAt,listenTranslated,close(){if(controller||recording||panel.querySelector('audio'))stop();show(false)},destroy(){
    synth?.removeEventListener('voiceschanged',updateVoices)
    stop();show(false);clearAudio()
    bar.destroy()
    toggle.onclick=null
    panel.remove()
  }}
}
