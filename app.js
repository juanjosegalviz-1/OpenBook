const $ = id => document.getElementById(id)
const icons = {
  book:'M12 6Q7 2 2 4v15q5-2 10 2 5-4 10-2V4q-5-2-10 2v15',
  search:'M17 17l5 5 M19 11a8 8 0 1 0-16 0 8 8 0 1 0 16 0',
  palette:'M12 2C0 2-2 20 11 22c5 0-1-7 5-7 9 0 7-13-4-13 M7 11v1m3-6v1m5 0v1m3 2v1',
  plus:'M12 5v14M5 12h14',all:'M4 4v16M8 4v16M12 6v14M15 4l5 16',
  shelf:'M3 19h18M5 15V5h4v10zm7 0V4l4-1 3 11z',
  drive:'M2 14l3-10h14l3 10v6H2zm0 0h20m-5 3h1m-5 0h1',
  list:'M8 6h13M8 12h13M8 18h13M3 6h1m-1 6h1m-1 6h1',
  grid:'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z'
}
const icon = key => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[key]}"/></svg>`
document.querySelectorAll('[data-icon]').forEach(i => i.outerHTML=icon(i.dataset.icon))
const names = ['Oxford','Art déco','Editorial','Invernadero','Pixel Art','Industrial','Pastel','Tinta','Japandi','Observatorio']
const demoIds=new Set('cien fic quij ray 1984 meta night aleph pedro ensayo cron don detect'.split(' '))
const LIMITS={title:160,author:120,category:50,shelf:45,coverBytes:8*1024*1024,pdfBytes:512*1024*1024}
const COVER_RE=/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/
const ID_RE=/^(?!data$|directory$)[A-Za-z0-9][\w-]{0,63}$/
const cleanText=(value,max=0)=>{
  if(typeof value!=='string')return ''
  let text=value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,' ').replace(/\s+/g,' ').trim()
  if(max&&text.length>max)text=text.slice(0,max).trim()
  return text
}
const safeCover=value=>typeof value==='string'&&value.length<=Math.ceil(LIMITS.coverBytes*4/3)+64&&COVER_RE.test(value)?value:''
let shelves=['Leyendo','Por leer','Leídos']
let books=[]
const storedTheme=Number(localStorage.getItem('theme'))
let theme=Number.isInteger(storedTheme)&&storedTheme>=1&&storedTheme<=names.length?storedTheme:4
let filter='',kind='',list=false,db,draft,pending=0,revision=0
const colors=['#25483d','#a34f34','#503425','#34424a','#852f26','#bd904d']
const element=(tag,cls,text)=>{
  const el=document.createElement(tag)
  el.className=cls
  if(text!==undefined) el.textContent=text
  return el
}
let timer
function notify(message){
  clearTimeout(timer)
  $('notice').textContent=message
  $('notice').hidden=false
  timer=setTimeout(()=>$('notice').hidden=true,4000)
}
const categories=()=>[...new Set(books.map(b=>b.category).filter(c=>typeof c==='string'&&c))]
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
function reset(){
  filter=kind=$('query').value=''
}
const clampRatio=r=>{
  const n=Number(r)
  return Math.min(1.12,Math.max(.56,Number((Number.isFinite(n)?n:.69).toFixed(3))))
}
function dbGet(store,key){
  if(!db)return Promise.resolve(null)
  return new Promise(resolve=>{
    try{
      const req=db.transaction(store).objectStore(store).get(key)
      req.onsuccess=()=>resolve(req.result??null)
      req.onerror=()=>resolve(null)
    }catch{resolve(null)}
  })
}
function dbPut(store,key,val){
  if(!db)return Promise.resolve(false)
  return new Promise(resolve=>{
    try{
      const tx=db.transaction(store,'readwrite')
      tx.objectStore(store).put(val,key)
      tx.oncomplete=()=>resolve(true)
      tx.onabort=tx.onerror=()=>resolve(false)
    }catch{resolve(false)}
  })
}
function dbDelete(store,key){
  if(!db)return Promise.resolve()
  return new Promise(resolve=>{
    try{
      const tx=db.transaction(store,'readwrite')
      tx.objectStore(store).delete(key)
      tx.oncomplete=tx.onabort=tx.onerror=()=>resolve()
    }catch{resolve()}
  })
}
async function openBookStudio(book){
  const blob=(await dbGet('files',book.id))||book.file
  if(!blob){
    notify('Este libro no tiene un archivo PDF adjunto.')
    edit(book)
    return
  }
  const rawNotes=await dbGet('notes',book.id)
  let savedNotes=rawNotes==null?null:projectDB.normalizeNotes(rawNotes,book.id)
  if(savedNotes===null&&rawNotes&&typeof rawNotes==='object')savedNotes=rawNotes
  window.openPdfStudio(book,blob,savedNotes,{
    onSave:async(id,notesData)=>{
      if(!await dbPut('notes',id,notesData))return false
      projectDB.notes(id,notesData)
      const target=books.find(x=>x.id===id)
      const pageCount=Number(target?.pageCount)
      const lastPage=Number(notesData?.lastPage)
      if(target&&Number.isFinite(pageCount)&&pageCount>0&&Number.isFinite(lastPage)){
        const nextProg=Math.min(100,Math.max(0,Math.round((lastPage/pageCount)*100)))
        if(target.progress!==nextProg){
          target.progress=nextProg
          save(false)
        }
      }
      return true
    },
    onEditBook:b=>edit(b),
    onClose:()=>render()
  })
}
function inspect(book){
  const panel=$('inspector')
  panel.hidden=theme!==6||!book
  if(panel.hidden)return
  const img=element('img','')
  const cover=safeCover(book.cover)
  if(cover)img.src=cover
  img.alt=''
  const actions=element('div','bar')
  if(book.hasPdf||book.file){
    const openBtn=element('button','primary','Abrir editor de notas')
    openBtn.onclick=()=>openBookStudio(book)
    actions.append(openBtn)
  }
  const editBtn=element('button',book.hasPdf||book.file?'':'primary','Editar libro')
  editBtn.onclick=()=>edit(book)
  actions.append(editBtn)
  panel.replaceChildren(element('h3','','Detalles del libro'),img,element('h2','',book.title),
    element('p','',book.author),element('p','',`${book.category} · ${book.shelf}`),actions)
}
function render(){
  document.body.dataset.theme=theme
  $('themes').title=`Tema: ${names[theme-1]}`
  $('themes').setAttribute('aria-label',`Temas · ${names[theme-1]}`)
  const nav=$('filters')
  nav.replaceChildren()
  function option(key,value,svg){
    const button=element('button',kind===key&&filter===value?'active':'')
    if(svg) button.innerHTML=icon(svg)
    else button.append(element('i','dot'))
    button.append(element('span','',value||'Todos los libros'))
    button.append(element('small','',books.filter(b=>!key||b[key]===value).length))
    button.onclick=()=>{kind=key;filter=value;$('query').value='';render()}
    nav.append(button)
  }
  option('','','all')
  nav.append(element('h3','','Estantes'))
  shelves.forEach(s=>option('shelf',s,'shelf'))
  nav.append(element('h3','','Categorías'))
  categories().forEach(c=>option('category',c))
  const term=normalize($('query').value.trim())
  const visible=books.filter(b=>(!kind||b[kind]===filter)&&normalize(`${b.title} ${b.author}`).includes(term))
  inspect(visible[0])
  $('total').textContent=`${visible.length} ${visible.length===1?'libro':'libros'}`
  document.querySelector('h1').textContent=filter||'Mi biblioteca'
  $('view').innerHTML=icon(list?'grid':'list')+(list?'Estantes':'Lista')
  const library=$('library')
  library.className=list?'list':''
  library.replaceChildren()
  shelves.forEach((name,index)=>{
    const subset=visible.filter(b=>b.shelf===name)
    if(!subset.length&&(term||kind==='category'||(kind==='shelf'&&filter!==name)))return
    const section=element('section','')
    const heading=element('h2','',name)
    heading.append(element('small','',subset.length))
    const row=element('div','row')
    section.append(heading,row)
    let stack
    subset.forEach(b=>{
      const hasPdf=!!(b.hasPdf||b.file)
      const pose=['face','flat','spine'].includes(b.pose)?b.pose:'face'
      const slot=element('div','book-slot'+(pose==='spine'?' is-spine':''))
      const button=element('button','volume '+pose)
      button.title=`${b.title} · ${b.author||'Sin autor'}`
      button.setAttribute('aria-label',button.title)
      const height=Number(b.height)
      button.style.setProperty('--size',(Number.isFinite(height)?Math.min(100,Math.max(65,height)):95)/100)
      if(Number.isFinite(Number(b.ratio))&&Number(b.ratio)>0)button.style.setProperty('--ratio',clampRatio(b.ratio))
      button.style.setProperty('--cloth',colors[books.indexOf(b)%colors.length])
      const img=element('img','')
      img.alt=''
      const cover=safeCover(b.cover)
      if(cover){img.src=cover;button.append(img)}
      else button.classList.add('plain')
      button.append(element('span','',b.title),element('small','',b.author))
      if(hasPdf){
        button.append(element('i','pdf-tag','PDF'))
        const progress=Number(b.progress)
        if(Number.isFinite(progress)&&progress>0){
          const prog=element('span','pdf-prog')
          const fill=element('i','')
          fill.style.width=`${Math.min(100,Math.max(0,progress))}%`
          prog.append(fill)
          button.append(prog)
        }
      }
      button.onclick=()=>hasPdf?openBookStudio(b):edit(b)
      button.oncontextmenu=e=>{e.preventDefault();edit(b)}
      if(theme===6)button.onfocus=button.onmouseenter=()=>inspect(b)
      const editBtn=element('button','book-edit','✎')
      editBtn.type='button'
      editBtn.title='Editar libro'
      editBtn.setAttribute('aria-label',`Editar ${b.title}`)
      editBtn.onclick=e=>{e.stopPropagation();edit(b)}
      slot.append(button,editBtn)
      if(!list&&b.pose==='flat'){
        if(!stack||stack.childElementCount>=4){
          stack=element('div','stack')
          row.append(stack)
        }
        stack.append(slot)
      }else{stack=null;row.append(slot)}
    })
    if(!subset.length){
      const add=element('button','empty','+ Añadir PDF')
      add.onclick=()=>edit(null,name)
      row.append(add)
    }
    if(!list&&subset.length&&subset.length<=6){
      const prop=({1:'lampara',2:'globo',4:'planta',5:'gato',9:'planta'})[theme]
      if(prop){
        const obj=element('img','prop '+prop)
        obj.onerror=()=>obj.remove()
        obj.src=(index%2&&theme===1?'globo':prop)+'.svg'
        obj.alt=''
        row.append(obj)
      }
    }
    library.append(section)
    // Cada línea de libros necesita su propia tabla, incluso al redimensionar.
    if(!list){
      let line=row
      for(const item of [...row.children]){
        if(line!==row)line.append(item)
        const previous=item.previousElementSibling
        if(!previous||previous.offsetTop+previous.offsetHeight>=item.offsetTop+item.offsetHeight-2)continue
        if(item.classList.contains('prop')){item.remove();break}
        line=element('div','row')
        section.append(line)
        line.append(item)
      }
    }
  })
  if(!library.childElementCount)library.append(element('p','empty','No se encontraron libros.'))
}
let width=window.innerWidth
window.addEventListener('resize',()=>{
  if(width!==window.innerWidth){width=window.innerWidth;render()}
})
$('themes').onclick=()=>{
  $('gallery').replaceChildren()
  names.forEach((name,i)=>{
    const n=i+1,num=String(n).padStart(2,'0')
    const button=element('button',n===theme?'selected':'')
    button.innerHTML=`<img alt="" src="assets/${num}-400.jpg"><span>${num} · ${name}${theme===n?' ✓':''}</span>`
    button.setAttribute('aria-pressed',n===theme)
    button.onclick=()=>{
      theme=n;localStorage.setItem('theme',theme);render();$('chooser').close()
      notify(`Tema: ${name}`)
    }
    $('gallery').append(button)
  })
  $('chooser').showModal()
  $('gallery').querySelector('.selected').focus()
}
$('view').onclick=()=>{list=!list;render()}
$('query').oninput=render
document.querySelectorAll('.close').forEach(el=>el.onclick=()=>el.closest('dialog').close())
$('newShelf').onclick=()=>{$('createShelf').reset();$('shelfDialog').showModal()}
$('createShelf').onsubmit=e=>{
  e.preventDefault()
  const name=cleanText($('shelfName').value,LIMITS.shelf)
  if(!name||shelves.some(s=>normalize(s)===normalize(name)))return alert('Elige un nombre nuevo para el estante.')
  shelves.push(name);reset();$('shelfDialog').close();save()
  $('library').lastElementChild.scrollIntoView()
}
function preview(){
  const cover=safeCover(draft.cover)
  $('cover').hidden=!cover
  if(cover)$('cover').src=cover
  else $('cover').removeAttribute('src')
  $('openPdf').hidden=!(draft.hasPdf||draft._blob||draft.file)
}
function edit(book,shelf){
  revision++
  pending=0
  $('details').reset()
  $('image').disabled=false
  draft=book?{...book}:{shelf:shelf||(kind==='shelf'?filter:shelves[0]),category:kind==='category'?filter:'General',title:'',author:'',height:95,pose:'face'}
  $('upload').hidden=!!(book?.hasPdf||book?.file)
  $('pdf').required=!(book&&(book.hasPdf||book.file))
  $('remove').hidden=!book
  $('editor').querySelector('h2').textContent=book?'Editar libro':'Añadir PDF'
  $('coverStatus').textContent=book?(book.hasPdf||book.file?'PDF local guardado':'Adjunta un PDF'):'Se usará la primera página del PDF.'
  $('shelf').replaceChildren(...shelves.map(s=>new Option(s,s)))
  $('categories').replaceChildren(...categories().map(s=>new Option(s,s)))
  for(const key of ['title','author','shelf','category','pose','height'])$(key).value=draft[key]
  $('save').disabled=false
  preview();$('editor').showModal()
}
$('add').onclick=()=>edit()
function cleanPdfTitle(infoTitle,fileName){
  const fallback=cleanText(String(fileName||'').replace(/\.pdf$/i,'').replace(/[_]+/g,' '),LIMITS.title)
  const title=cleanText(infoTitle,LIMITS.title)
  if(!title)return fallback||'Sin título'
  const bad=/^(untitled|sin título|about:blank|microsoft|document|documento|presentation|slide|https?:|file:)/i
  return bad.test(title)?(fallback||'Sin título'):title
}
async function readPdfFile(file){
  if(!file||!file.size)throw Error('empty-pdf')
  if(file.size>LIMITS.pdfBytes)throw Error('big-pdf')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const head=new TextDecoder('latin1').decode(bytes.subarray(0,1024))
  if(!head.includes('%PDF-'))throw Error('not-pdf')
  return new Blob([bytes],{type:'application/pdf'})
}
async function readCoverFile(file){
  if(!file||!file.size)throw Error('empty-cover')
  if(file.size>LIMITS.coverBytes)throw Error('big-cover')
  const bytes=new Uint8Array(await file.arrayBuffer())
  const png=bytes.length>8&&bytes[0]===0x89&&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47&&bytes[4]===0x0d&&bytes[5]===0x0a&&bytes[6]===0x1a&&bytes[7]===0x0a
  const jpeg=bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff
  const webp=bytes.length>12&&bytes[0]===0x52&&bytes[1]===0x49&&bytes[2]===0x46&&bytes[3]===0x46&&bytes[8]===0x57&&bytes[9]===0x45&&bytes[10]===0x42&&bytes[11]===0x50
  const mime=png?'image/png':jpeg?'image/jpeg':webp?'image/webp':''
  if(!mime)throw Error('bad-cover')
  const cover=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onload=()=>resolve(String(reader.result||''))
    reader.onerror=()=>reject(reader.error||Error('read-cover'))
    reader.readAsDataURL(new Blob([bytes],{type:mime}))
  })
  if(!safeCover(cover)||cover.length>Math.ceil(LIMITS.coverBytes*4/3)+64)throw Error('bad-cover')
  return cover
}
function coverError(err,custom){
  if(custom){
    if(err?.message==='big-cover')return `La portada supera el máximo de ${Math.round(LIMITS.coverBytes/1048576)} MB.`
    if(err?.message==='bad-cover')return 'La portada debe ser una imagen JPEG, PNG o WebP.'
    return 'No se pudo leer la portada.'
  }
  if(err?.message==='big-pdf')return `El PDF supera el máximo de ${Math.round(LIMITS.pdfBytes/1048576)} MB.`
  if(err?.message==='not-pdf')return 'El archivo elegido no es un PDF válido.'
  if(err?.message==='empty-pdf')return 'El archivo está vacío.'
  return 'No se pudo abrir el PDF. Elige otro archivo sin contraseña.'
}
async function loadCover(custom){
  const file=$(custom?'image':'pdf').files[0]
  if(!file)return
  const seq=++revision
  pending=seq
  $('save').disabled=true
  $('image').disabled=!custom
  $('coverStatus').textContent='Preparando portada…'
  try{
    if(custom){
      const cover=await readCoverFile(file)
      if(revision!==seq)return
      draft.cover=cover;draft.custom=true
      $('coverStatus').textContent='Portada personalizada'
    }else{
      delete draft._blob
      const pdfBlob=await readPdfFile(file)
      if(revision!==seq)return
      const info=await window.pdfCover.inspect(pdfBlob)
      if(revision!==seq)return
      draft._blob=pdfBlob
      if(!draft.custom)draft.cover=safeCover(info.cover)
      draft.pageCount=Number.isInteger(info.pageCount)&&info.pageCount>0?info.pageCount:1
      draft.ratio=clampRatio(info.ratio)
      $('title').value=cleanPdfTitle(info.title,file.name)
      const author=cleanText(info.author,LIMITS.author)
      if(author&&!$('author').value.trim())$('author').value=author
      $('coverStatus').textContent=`Primera página · ${draft.pageCount} pág.`
    }
  }catch(err){
    if(revision!==seq)return
    if(custom)$('image').value=''
    else $('pdf').value=''
    $('coverStatus').textContent=coverError(err,custom)
  }finally{
    if(pending===seq){pending=0;$('save').disabled=false;$('image').disabled=false;preview()}
  }
}
$('pdf').onchange=()=>loadCover(false)
$('image').onchange=()=>loadCover(true)
$('details').onsubmit=async e=>{
  e.preventDefault()
  if(pending)return
  draft.title=cleanText($('title').value,LIMITS.title)
  draft.author=cleanText($('author').value,LIMITS.author)
  draft.shelf=cleanText($('shelf').value,LIMITS.shelf)
  draft.category=cleanText($('category').value,LIMITS.category)
  draft.pose=['face','flat','spine'].includes($('pose').value)?$('pose').value:'face'
  const height=Number($('height').value)
  draft.height=Number.isFinite(height)?Math.min(100,Math.max(65,height)):95
  if(!draft.title||!draft.category||!draft.shelf||!shelves.includes(draft.shelf))return alert('Completa el título, el estante y la categoría.')
  const {_blob,...rawBook}=draft
  const book={...rawBook}
  if(!book.id||!ID_RE.test(book.id))book.id=crypto.randomUUID()
  book.cover=safeCover(book.cover)
  if(!book.cover)delete book.cover
  if(_blob)book.hasPdf=true
  if(!book.hasPdf&&!book.file)return
  const pageCount=Number(book.pageCount)
  if(Number.isInteger(pageCount)&&pageCount>0)book.pageCount=pageCount
  else delete book.pageCount
  if(Number.isFinite(Number(book.ratio)))book.ratio=clampRatio(book.ratio)
  else delete book.ratio
  $('save').disabled=$('openPdf').disabled=true
  const ok=await storeBook(book,_blob)
  $('save').disabled=$('openPdf').disabled=false
  if(!ok)return alert('No se pudo guardar el PDF. Revisa el almacenamiento disponible.')
  if(draft.id&&draft.id!==book.id)return
  $('editor').close()
  reset();render()
  if(e.submitter===$('openPdf'))await openBookStudio(book)
}
$('remove').onclick=async()=>{
  if(confirm(`¿Quitar «${cleanText(draft.title,LIMITS.title)}» de la biblioteca? El archivo original no se elimina.`)){
    const id=draft.id
    if(typeof id!=='string'||!db){$('editor').close();return}
    const notes=await dbGet('notes',id)
    const remaining=books.filter(b=>b.id!==id)
    try{
      const tx=db.transaction(['library','files','notes'],'readwrite')
      const recordings=Array.isArray(notes?.narration?.recordings)?notes.narration.recordings:[]
      for(const rec of recordings){
        const key=rec?.key
        if(typeof key==='string'&&key.startsWith(`audio:${id}:`)&&/^[\w:-]+$/.test(key))tx.objectStore('library').delete(key)
      }
      tx.objectStore('files').delete(id)
      tx.objectStore('notes').delete(id)
      tx.objectStore('library').put({shelves,books:remaining},'data')
      tx.oncomplete=()=>{
        books=remaining
        $('editor').close();reset();render()
        projectDB.catalog({shelves,books})
      }
      tx.onabort=()=>alert('No se pudo quitar el libro.')
    }catch{
      alert('No se pudo quitar el libro.')
    }
  }
}
// Un registro del catálogo nunca debe apuntar a un archivo que no se guardó.
function storeBook(book,blob){
  return new Promise(resolve=>{
    if(!db)return resolve(false)
    let tx
    try{tx=db.transaction(['library','files'],'readwrite')}catch{return resolve(false)}
    const catalog=tx.objectStore('library')
    const read=catalog.get('data')
    let updated
    read.onsuccess=()=>{
      updated=Array.isArray(read.result?.books)?read.result.books.slice():books.slice()
      const index=updated.findIndex(b=>b.id===book.id)
      if(index===-1)updated.push(book)
      else updated[index]=book
      if(blob)tx.objectStore('files').put(blob,book.id)
      catalog.put({shelves,books:updated},'data')
    }
    tx.oncomplete=()=>{books=updated;projectDB.catalog({shelves,books},book.id,blob);resolve(true)}
    tx.onabort=()=>resolve(false)
  })
}
function save(rerender=true){
  if(rerender)render()
  if(!db)return notify('Sin almacenamiento: cambios solo para esta sesión.')
  try{
    const tx=db.transaction('library','readwrite')
    tx.objectStore('library').put({shelves,books},'data')
    tx.oncomplete=()=>projectDB.catalog({shelves,books})
    tx.onabort=()=>notify('No se pudo guardar. Revisa el espacio disponible.')
  }catch{
    notify('No se pudo guardar. Revisa el espacio disponible.')
  }
}
const request=indexedDB.open('OpenBook',2)
request.onupgradeneeded=()=>{
  const d=request.result
  if(!d.objectStoreNames.contains('library'))d.createObjectStore('library')
  if(!d.objectStoreNames.contains('files'))d.createObjectStore('files')
  if(!d.objectStoreNames.contains('notes'))d.createObjectStore('notes')
}
request.onerror=()=>notify('No se pudo acceder al almacenamiento local.')
request.onsuccess=()=>{
  db=request.result
  db.onversionchange=()=>db.close()
  const read=db.transaction('library').objectStore('library').get('data')
  read.onsuccess=async()=>{
    if(read.result&&typeof read.result==='object'){
      const rawShelves=Array.isArray(read.result.shelves)?read.result.shelves.map(s=>cleanText(s,LIMITS.shelf)).filter(Boolean):[]
      shelves=rawShelves.length?[...new Set(rawShelves)]:['Leyendo','Por leer','Leídos']
      const rawBooks=Array.isArray(read.result.books)?read.result.books:[]
      books=rawBooks.filter(b=>b&&typeof b==='object'&&typeof b.id==='string'&&ID_RE.test(b.id))
      const count=books.length
      const candidates=books.filter(b=>demoIds.has(b.id)&&!b.file&&!b.hasPdf)
      await Promise.all(candidates.map(async b=>{
        if(await dbGet('files',b.id))b.hasPdf=true
      }))
      books=books.filter(b=>!demoIds.has(b.id)||b.file||b.hasPdf)
      let migrated=count!==books.length||candidates.some(b=>b.hasPdf)
      for(const b of books){
        if(b.file){
          try{
            const buf=await b.file.arrayBuffer()
            const blob=new Blob([buf],{type:'application/pdf'})
            if(!await dbPut('files',b.id,blob))continue
            b.hasPdf=true
            delete b.file
            migrated=true
          }catch{}
        }
      }
      if(migrated)save(false)
      render()
    }
    projectDB.init()
  }
}
let dragDepth=0
window.addEventListener('dragenter',e=>{
  if([...(e.dataTransfer?.types||[])].includes('Files')){dragDepth++;$('dropzone').hidden=false}
})
window.addEventListener('dragleave',()=>{
  dragDepth=Math.max(0,dragDepth-1)
  if(!dragDepth)$('dropzone').hidden=true
})
window.addEventListener('dragover',e=>e.preventDefault())
window.addEventListener('drop',async e=>{
  e.preventDefault()
  dragDepth=0
  $('dropzone').hidden=true
  const files=[...(e.dataTransfer?.files||[])].filter(f=>/\.pdf$/i.test(f.name)||f.type==='application/pdf')
  if(!files.length)return
  if(!$('studio').hidden||document.querySelector('dialog[open]'))return
  const targetShelf=kind==='shelf'?filter:shelves[0]
  const targetCat=kind==='category'?cleanText(filter,LIMITS.category):'General'
  let added=0
  for(const file of files){
    try{
      const blob=await readPdfFile(file)
      const info=await window.pdfCover.inspect(blob)
      const id=crypto.randomUUID()
      const cover=safeCover(info.cover)
      const book={
        id,
        title:cleanPdfTitle(info.title,file.name),
        author:cleanText(info.author,LIMITS.author),
        shelf:targetShelf,
        category:cleanText(targetCat,LIMITS.category)||'General',
        pose:'face',
        height:95,
        pageCount:Number.isInteger(info.pageCount)&&info.pageCount>0?info.pageCount:1,
        ratio:clampRatio(info.ratio),
        hasPdf:true
      }
      if(cover)book.cover=cover
      if(await storeBook(book,blob))added++
    }catch{}
  }
  if(added){
    reset();render()
    notify(`${added} de ${files.length} PDF guardados. Pulsa una portada para abrir el editor de notas.`)
  }else notify('No se pudo importar el PDF.')
})
render()
