// Superpone solo las anotaciones. El texto, las imágenes y los enlaces del PDF se conservan.
window.exportNotes=async function({blob,title,pages,objects,drawMark,drawStroke,active,progress}){
  if(!window.PDFLib)await new Promise((resolve,reject)=>{
    const script=document.createElement('script')
    script.src='vendor/pdf-lib/pdf-lib.min.js'
    script.onload=resolve
    script.onerror=()=>reject(Error('No se encontró el módulo PDF local.'))
    document.head.append(script)
  })
  const pdf=await PDFLib.PDFDocument.load(await blob.arrayBuffer(),{updateMetadata:false})
  const annotated=Object.entries(pages).filter(([,p])=>p.marks?.length||p.strokes?.length||p.texts?.length||p.objects?.length)
  const canvas=document.createElement('canvas')
  let count=0
  for(const [num,p] of annotated){
    if(!active())return
    progress(++count,annotated.length)
    const page=pdf.getPage(Number(num)-1)
    const rotation=(page.getRotation().angle%360+360)%360
    const box=page.getCropBox()
    const width=rotation%180?box.height:box.width
    const height=rotation%180?box.width:box.height
    const scale=Math.min(3,Math.sqrt(4500000/(width*height)),8192/Math.max(width,height))
    canvas.width=Math.max(1,Math.round(width*scale))
    canvas.height=Math.max(1,Math.round(height*scale))
    const ctx=canvas.getContext('2d')
    for(const m of p.marks||[])drawMark(ctx,m,canvas.width,canvas.height)
    for(const s of p.strokes||[])drawStroke(ctx,s,canvas.width,canvas.height)
    if(p.objects?.length)await objects.paint(Number(num),ctx)
    if(!active())return
    ctx.save()
    const unit=canvas.width/760
    ctx.scale(unit,unit)
    const pageHeight=canvas.height/unit
    for(const note of p.texts||[]){
      if(!note.text?.trim())continue
      const w=205
      let size=13,lines=[]
      do{
        ctx.font=`${size}px "Segoe UI", sans-serif`
        lines=[]
        for(const paragraph of note.text.split('\n')){
          let line=''
          for(const ch of paragraph){
            if(ctx.measureText(line+ch).width>w-18){lines.push(line);line=''}
            line+=ch
          }
          lines.push(line)
        }
        if(lines.length*size*1.35+18<=pageHeight||size<=5)break
        size--
      }while(true)
      const h=lines.length*size*1.35+18
      const x=Math.min(760-w,note.x*760),y=Math.max(0,Math.min(pageHeight-h,note.y*pageHeight))
      ctx.fillStyle='#fff7ba'
      ctx.fillRect(x,y,w,h)
      ctx.fillStyle=note.color||'#edb800'
      ctx.fillRect(x,y,w,4)
      ctx.fillStyle='#152235'
      lines.forEach((line,i)=>ctx.fillText(line,x+9,y+10+size*(1+i*1.35)))
    }
    ctx.restore()
    const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
    if(!png)throw Error('No se pudo procesar la página '+num)
    const image=await pdf.embedPng(await png.arrayBuffer())
    page.drawImage(image,{
      x:box.x+([90,180].includes(rotation)?box.width:0),
      y:box.y+([180,270].includes(rotation)?box.height:0),
      width,height,rotate:PDFLib.degrees(rotation)
    })
    await image.embed()
  }
  canvas.width=canvas.height=0
  const bytes=await pdf.save()
  if(!active())return
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}))
  link.download=title.replace(/[\\/:*?"<>|]/g,'-').slice(0,120)+' - anotado.pdf'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
