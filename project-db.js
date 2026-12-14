// IndexedDB es la base activa. La carpeta elegida conserva una copia portable.
const projectDB=(()=>{
  let directory, queue=Promise.resolve()
  const options={mode:'readwrite'}
  const ID_RE=/^(?!data$|directory$)[A-Za-z0-9][\w-]{0,63}$/
  const COVER_RE=/^data:image\/(?:jpeg|png|webp);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
  const IMAGE_RE=/^data:image\/(?:png|jpeg|webp|gif);base64,(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/
  const COLOR_RE=/^(?:#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)|hsla?\(\s*\d{1,3}(?:\.\d+)?\s*,\s*\d{1,3}%\s*,\s*\d{1,3}%(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\))$/i
  const PAGES_KEYS=['marks','strokes','texts','objects']
  const PAPER_MODES=['light','dark','sepia','comfort']
  const OBJECT_TYPES=['image','arrow','rect','ellipse','label']
  const LIMITS={
    shelves:1000,books:5000,bookmark:100000,
    catalogBytes:128*1024*1024,noteBytes:64*1024*1024,
    pdfBytes:512*1024*1024,audioBytes:128*1024*1024,
    coverChars:12*1024*1024,imageChars:24*1024*1024
  }
  const isObject=value=>{
    if(!value||typeof value!=='object'||Array.isArray(value))return false
    const proto=Object.getPrototypeOf(value)
    return proto===Object.prototype||proto===null
  }
  const cleanText=(value,max,fallback='')=>{
    if(typeof value!=='string')return fallback
    let text=value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ').replace(/\s+/g,' ').trim()
    if(max&&text.length>max)text=text.slice(0,max).trim()
    return text||fallback
  }
  const cleanCover=value=>{
    if(typeof value!=='string')return ''
    let compact=value
    if(compact.length>LIMITS.coverChars||!COVER_RE.test(compact))compact=compact.replace(/\s+/g,'')
    if(compact.length>LIMITS.coverChars||!COVER_RE.test(compact))return ''
    return compact
  }
  const clampNumber=(value,min,max,fallback)=>{
    if(value===null||value===undefined||value==='')return fallback
    const n=Number(value)
    return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback
  }
  const label=text=>$('connectFolder').querySelector('span').textContent=text

  function normalizeCatalog(catalog){
    if(!isObject(catalog))throw Error('Catálogo no válido.')
    if(!Array.isArray(catalog.shelves)||catalog.shelves.length>LIMITS.shelves)throw Error('Estantes no válidos.')
    const shelves=[]
    for(const shelf of catalog.shelves){
      if(typeof shelf!=='string')throw Error('Estantes no válidos.')
      const clean=cleanText(shelf,45)
      if(!clean)throw Error('Estantes no válidos.')
      if(!shelves.includes(clean))shelves.push(clean)
    }
    if(!Array.isArray(catalog.books)||catalog.books.length>LIMITS.books)throw Error('Catálogo no válido.')
    const ids=new Set(),books=[]
    for(const book of catalog.books){
      if(!isObject(book)||typeof book.id!=='string'||!ID_RE.test(book.id)||ids.has(book.id))throw Error('Catálogo no válido.')
      ids.add(book.id)
      if(typeof book.title!=='string'||typeof book.category!=='string')throw Error('Catálogo no válido.')
      const title=cleanText(book.title,160)
      const shelf=cleanText(book.shelf,45)
      if(!title||!shelves.includes(shelf)||!['face','flat','spine'].includes(book.pose))throw Error('Catálogo no válido.')
      const cleanBook={
        id:book.id,
        title,
        author:cleanText(book.author,120),
        shelf,
        category:cleanText(book.category,50,'General'),
        pose:book.pose,
        height:clampNumber(book.height,65,100,95),
        hasPdf:true
      }
      const cover=cleanCover(book.cover)
      if(cover)cleanBook.cover=cover
      if(typeof book.custom==='boolean')cleanBook.custom=book.custom
      const pageCount=Number(book.pageCount)
      if(Number.isInteger(pageCount)&&pageCount>0&&pageCount<=1000000)cleanBook.pageCount=pageCount
      const ratio=Number(book.ratio)
      if(Number.isFinite(ratio)&&ratio>0)cleanBook.ratio=Math.min(1.12,Math.max(.56,Number(ratio.toFixed(3))))
      const progress=Number(book.progress)
      if(Number.isFinite(progress))cleanBook.progress=Math.min(100,Math.max(0,Math.round(progress)))
      books.push(cleanBook)
    }
    return {shelves,books}
  }

  function scrub(value,depth=0){
    if(depth>64)throw Error('Apuntes no válidos.')
    if(!value||typeof value!=='object')return value
    if(Array.isArray(value)){
      for(let i=0;i<value.length;i++)value[i]=scrub(value[i],depth+1)
      return value
    }
    for(const key of Object.keys(value)){
      if(key==='__proto__'||key==='constructor'||key==='prototype'){delete value[key];continue}
      value[key]=scrub(value[key],depth+1)
    }
    return value
  }

  const validColor=value=>typeof value==='string'&&COLOR_RE.test(value)
  const stripBadColor=(obj,key)=>{
    if(obj[key]!==undefined&&!validColor(obj[key]))delete obj[key]
  }

  function cleanObject(obj){
    if(!isObject(obj))return null
    if(typeof obj.type!=='string'||!OBJECT_TYPES.includes(obj.type))return null
    if(obj.type==='image'&&(typeof obj.src!=='string'||obj.src.length>LIMITS.imageChars||!IMAGE_RE.test(obj.src)))return null
    stripBadColor(obj,'color')
    if(obj.bg!==undefined&&(typeof obj.bg!=='string'||!(obj.bg===''||obj.bg==='none'||obj.bg==='transparent'||validColor(obj.bg))))delete obj.bg
    return obj
  }

  function cleanEntryList(list,kind,strict){
    const out=[]
    for(const item of list){
      if(!isObject(item)){
        if(strict)throw Error('Apuntes no válidos.')
        continue
      }
      if(kind==='stroke'){
        if(strict&&!Array.isArray(item.points))throw Error('Apuntes no válidos.')
        if(item.points!==undefined&&!Array.isArray(item.points))delete item.points
      }
      if(kind==='object'){
        const clean=cleanObject(item)
        if(clean)out.push(clean)
        continue
      }
      stripBadColor(item,'color')
      out.push(item)
    }
    return out
  }

  function cleanPageData(pData,page,strict){
    if(!/^[1-9]\d*$/.test(page)||!isObject(pData)){
      if(strict)throw Error('Apuntes no válidos.')
      return null
    }
    for(const key of PAGES_KEYS){
      if(pData[key]!==undefined&&!Array.isArray(pData[key])){
        if(strict)throw Error('Apuntes no válidos.')
        delete pData[key]
      }
    }
    if(Array.isArray(pData.marks))pData.marks=cleanEntryList(pData.marks,'mark',strict)
    if(Array.isArray(pData.strokes))pData.strokes=cleanEntryList(pData.strokes,'stroke',strict)
    if(Array.isArray(pData.texts))pData.texts=cleanEntryList(pData.texts,'text',strict)
    if(Array.isArray(pData.objects))pData.objects=cleanEntryList(pData.objects,'object',strict)
    return pData
  }

  function cleanRecording(rec,bookId,strict){
    const fail=message=>{
      if(strict)throw Error(message)
      return null
    }
    if(!isObject(rec)||typeof rec.key!=='string'||rec.key.length>200||
      (strict&&!rec.key.startsWith(`audio:${bookId}:`))||!/^audio:[\w:-]+$/.test(rec.key))return fail('Identificador de audio no válido.')
    if(typeof rec.lang!=='string'||!/^[a-z]{2,3}(?:-[a-z0-9]{2,8})?$/i.test(rec.lang))return fail('Apuntes no válidos.')
    if(!Number.isInteger(rec.part)||rec.part<1||!Number.isInteger(rec.page)||rec.page<1)return fail('Apuntes no válidos.')
    if(rec.pair!==undefined&&typeof rec.pair!=='string'){
      if(strict)throw Error('Apuntes no válidos.')
      delete rec.pair
    }
    if(rec.cues!==undefined){
      if(!Array.isArray(rec.cues)){
        if(strict)throw Error('Apuntes no válidos.')
        delete rec.cues
      }else{
        const cues=rec.cues.filter(cue=>
          isObject(cue)&&Number.isInteger(cue.page)&&cue.page>0&&
          Number.isFinite(Number(cue.start))&&Number.isFinite(Number(cue.end))&&
          (cue.until===undefined||Number.isFinite(Number(cue.until)))
        )
        if(strict&&cues.length!==rec.cues.length)throw Error('Apuntes no válidos.')
        rec.cues=cues
      }
    }
    return rec
  }

  function normalizeNote(note,bookId,strict=true){
    if(!isObject(note)){
      if(strict)throw Error('Apuntes no válidos.')
      return null
    }
    if(strict){
      if(!Array.isArray(note.bookmarks)||note.bookmarks.length>LIMITS.bookmark||!note.bookmarks.every(n=>Number.isInteger(n)&&n>0))throw Error('Marcadores no válidos.')
    }else if(note.bookmarks!==undefined){
      note.bookmarks=Array.isArray(note.bookmarks)
        ?note.bookmarks.filter(n=>Number.isInteger(n)&&n>0).slice(0,LIMITS.bookmark)
        :[]
    }
    if(note.pages!==undefined){
      if(!isObject(note.pages)){
        if(strict)throw Error('Apuntes no válidos.')
        delete note.pages
      }else{
        const entries=Object.entries(note.pages)
        if(entries.length>LIMITS.bookmark&&strict)throw Error('Apuntes no válidos.')
        if(strict){
          for(const [page,pData] of entries)cleanPageData(pData,page,true)
        }else{
          const pages={}
          let count=0
          for(const [page,pData] of entries){
            if(count>=LIMITS.bookmark)break
            const clean=cleanPageData(pData,page,false)
            if(clean){pages[page]=clean;count++}
          }
          note.pages=pages
        }
      }
    }
    if(note.sideNotes!==undefined&&typeof note.sideNotes!=='string'){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.sideNotes
    }
    if(note.lastPage!==undefined){
      if(strict){
        if(!Number.isInteger(note.lastPage)||note.lastPage<1)throw Error('Apuntes no válidos.')
      }else{
        const n=Number(note.lastPage)
        if(Number.isInteger(n)&&n>=1)note.lastPage=n
        else delete note.lastPage
      }
    }
    if(note.zoom!==undefined){
      if(strict){
        if(!Number.isFinite(Number(note.zoom)))throw Error('Apuntes no válidos.')
      }else{
        const n=Number(note.zoom)
        if(Number.isFinite(n))note.zoom=n
        else delete note.zoom
      }
    }
    if(note.dark!==undefined&&typeof note.dark!=='boolean'){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.dark
    }
    if(note.paper!==undefined&&!PAPER_MODES.includes(note.paper)){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.paper
    }
    if(note.bookId!==undefined&&typeof note.bookId!=='string'){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.bookId
    }
    if(note.ocr!==undefined&&!isObject(note.ocr)){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.ocr
    }
    if(note.translations!==undefined&&!isObject(note.translations)){
      if(strict)throw Error('Apuntes no válidos.')
      delete note.translations
    }
    if(note.narration!==undefined){
      if(!isObject(note.narration)){
        if(strict)throw Error('Apuntes no válidos.')
        delete note.narration
      }else{
        const recordings=note.narration.recordings
        if(recordings!==undefined){
          if(!Array.isArray(recordings)){
            if(strict)throw Error('Apuntes no válidos.')
            delete note.narration.recordings
          }else if(recordings.length>10000&&strict){
            throw Error('Apuntes no válidos.')
          }else{
            note.narration.recordings=recordings.slice(0,10000).map(rec=>cleanRecording(rec,bookId,strict)).filter(Boolean)
          }
        }
      }
    }
    return scrub(note)
  }

  async function write(folder,name,value){
    const handle=await folder.getFileHandle(name,{create:true})
    const stream=await handle.createWritable()
    try{
      await stream.write(value instanceof Blob?value:JSON.stringify(value))
      await stream.close()
    }catch(err){
      await stream.abort().catch(()=>{})
      throw err
    }
  }
  // Los PDF y WAV tienen identificadores inmutables. Evita reescribirlos en cada inicio.
  async function copyMedia(folder,name,blob){
    try{
      const handle=await folder.getFileHandle(name)
      if((await handle.getFile()).size===blob.size)return
    }catch(e){if(e.name!=='NotFoundError')throw e}
    await write(folder,name,blob)
  }
  function schedule(operation){
    if(!directory)return
    const destination=directory
    queue=queue.then(()=>operation(destination)).catch(()=>{
      directory=null
      label('Reconectar carpeta')
      notify('No se actualizó la copia de carpeta. Los datos siguen en el navegador.')
    })
  }
  async function restore(folder,rawCatalog){
    const catalog=normalizeCatalog(rawCatalog)
    const files=[],annotations=[],audio=[]
    const audioNames=new Set(),audioKeys=new Set()
    for(const book of catalog.books){
      let file
      try{file=await (await folder.getFileHandle(book.id+'.pdf')).getFile()}
      catch(err){
        if(err&&err.name==='NotFoundError')throw Error('Falta el PDF de uno de los libros de la copia.')
        throw err
      }
      if(!file.size||file.size>LIMITS.pdfBytes)throw Error('El archivo de respaldo no es un PDF válido.')
      if(!(await file.slice(0,1024).text()).includes('%PDF-'))throw Error('El archivo de respaldo no es un PDF.')
      // No conservar una referencia al archivo de respaldo que se reescribe al sincronizar.
      files.push([book.id,new Blob([await file.arrayBuffer()],{type:'application/pdf'})])
      let noteFile
      try{noteFile=await (await folder.getFileHandle(book.id+'.json')).getFile()}
      catch(err){
        if(err&&err.name==='NotFoundError')continue
        throw err
      }
      if(noteFile.size>LIMITS.noteBytes)throw Error('Los apuntes de respaldo no son válidos.')
      let note
      try{note=JSON.parse(await noteFile.text())}
      catch{throw Error('Los apuntes de respaldo no son válidos.')}
      note=normalizeNote(note,book.id)
      for(const rec of note.narration?.recordings||[]){
        const key=rec.key
        const name=key.replaceAll(':','-')+'.wav'
        if(audioKeys.has(key)||audioNames.has(name))throw Error('Identificador de audio no válido.')
        let wav
        try{wav=await (await folder.getFileHandle(name)).getFile()}
        catch(err){
          if(err&&err.name==='NotFoundError')throw Error('Falta un archivo de audio de la copia.')
          throw err
        }
        if(wav.size<44||wav.size>LIMITS.audioBytes)throw Error('El audio de respaldo no es un WAV válido.')
        const bytes=await wav.arrayBuffer()
        const header=String.fromCharCode(...new Uint8Array(bytes,0,12))
        if(header.slice(0,4)!=='RIFF'||header.slice(8,12)!=='WAVE')throw Error('El audio de respaldo no es un WAV válido.')
        audioKeys.add(key);audioNames.add(name)
        audio.push([key,new Blob([bytes],{type:'audio/wav'})])
      }
      annotations.push([book.id,note])
    }
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(['library','notes','files'],'readwrite')
      tx.oncomplete=resolve
      tx.onabort=tx.onerror=()=>reject(Error('No se pudo restaurar la colección.'))
      for(const [id,file] of files)tx.objectStore('files').put(file,id)
      for(const [id,note] of annotations)tx.objectStore('notes').put(note,id)
      for(const [id,blob] of audio)tx.objectStore('library').put(blob,id)
      tx.objectStore('library').put(catalog,'data')
    })
    books=catalog.books
    shelves=catalog.shelves
    reset();render()
  }
  async function connect(root){
    const folder=await root.getDirectoryHandle('datos-openbook',{create:true})
    let previous
    try{
      const handle=await folder.getFileHandle('biblioteca.json')
      const file=await handle.getFile()
      if(file.size>LIMITS.catalogBytes)throw Error('La copia biblioteca.json es demasiado grande.')
      try{previous=JSON.parse(await file.text())}
      catch{throw Error('La copia biblioteca.json no es válida.')}
    }catch(e){if(e.name!=='NotFoundError')throw e}
    if(previous!==undefined){
      const backup=normalizeCatalog(previous)
      if(!books.length&&backup.books.length){
        if(!confirm(`¿Restaurar los ${backup.books.length} libros y sus apuntes desde esta carpeta?`))return
        await restore(folder,backup)
      }else if(backup.books.some(old=>!books.some(b=>b.id===old.id))){
        throw Error('Esta carpeta contiene otra colección. Elige una carpeta diferente para conservar ambas.')
      }
    }
    label('Copiando…')
    directory=folder
    const snapshot=structuredClone({books,shelves})
    schedule(async dest=>{
      for(const b of snapshot.books){
        if(typeof b.id!=='string'||!ID_RE.test(b.id))throw Error('Identificador de libro no válido.')
        const pdf=await dbGet('files',b.id)||b.file
        if(b.hasPdf&&!pdf)throw Error('PDF ausente')
        if(pdf)await copyMedia(dest,b.id+'.pdf',pdf)
        const notes=await dbGet('notes',b.id)
        if(notes){
          const recordings=Array.isArray(notes.narration?.recordings)?notes.narration.recordings:[]
          for(const rec of recordings){
            const key=rec?.key
            if(typeof key!=='string'||!key.startsWith(`audio:${b.id}:`)||!/^[\w:-]+$/.test(key))continue
            const audio=await dbGet('library',key)
            if(audio)await copyMedia(dest,key.replaceAll(':','-')+'.wav',audio)
          }
          await write(dest,b.id+'.json',notes)
        }
      }
      await write(dest,'biblioteca.json',snapshot)
      await dbPut('library','directory',root)
      label('Carpeta vinculada')
    })
    await queue
  }
  return {
    async init(){
      const button=$('connectFolder')
      if(!window.showDirectoryPicker){
        button.disabled=true
        label('Base local')
        button.title='Para vincular una carpeta usa Chrome o Edge de escritorio.'
        return
      }
      let root=await dbGet('library','directory')
      button.onclick=async()=>{
        try{
          if(directory){
            if(!confirm('¿Desvincular la carpeta? Los archivos ya copiados se conservarán.'))return
            directory=root=null
            await dbDelete('library','directory')
            label('Vincular carpeta')
            return
          }
          if(root&&await root.requestPermission(options)!=='granted')root=null
          const chosen=root||await window.showDirectoryPicker(options)
          await connect(chosen)
          if(directory)notify('Copia local en datos-openbook.')
        }catch(e){
          root=null
          if(e.name!=='AbortError')notify(e.message)
        }
      }
      if(root){
        label('Reconectar carpeta')
        try{
          if(await root.queryPermission(options)==='granted')await connect(root)
        }catch(e){root=null;notify(e.message)}
      }
    },
    catalog(data,id,blob){
      if(!directory)return
      if(blob&&(typeof id!=='string'||!ID_RE.test(id)))return
      const snapshot=structuredClone(data)
      schedule(async folder=>{
        if(blob)await write(folder,id+'.pdf',blob)
        await write(folder,'biblioteca.json',snapshot)
      })
    },
    audio(key,blob){
      if(!directory||typeof key!=='string'||!/^audio:[\w:-]+$/.test(key))return
      schedule(folder=>write(folder,key.replaceAll(':','-')+'.wav',blob))
    },
    notes(id,data){
      if(!directory||typeof id!=='string'||!ID_RE.test(id))return
      const snapshot=structuredClone(data)
      schedule(folder=>write(folder,id+'.json',snapshot))
    },
    normalizeNotes(note,bookId){
      if(note===null||note===undefined)return null
      try{return normalizeNote(note,bookId,false)}
      catch{return null}
    }
  }
})()
