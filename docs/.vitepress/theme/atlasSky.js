// Draw once per resize. A fixed seed keeps the same sky when the selection changes.
export function paintSky(canvas){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h)return
  const ratio=Math.min(2,window.devicePixelRatio||1)
  canvas.width=Math.round(w*ratio)
  canvas.height=Math.round(h*ratio)
  const ctx=canvas.getContext('2d')
  if(!ctx)return
  ctx.scale(ratio,ratio)
  let seed=781
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const spread=()=>rand()+rand()+rand()-1.5
  const glow=(x,y,r,c)=>{
    const g=ctx.createRadialGradient(x,y,0,x,y,r)
    g.addColorStop(0,c)
    g.addColorStop(1,'transparent')
    ctx.fillStyle=g
    ctx.fillRect(x-r,y-r,r*2,r*2)
  }
  ctx.globalCompositeOperation='lighter'
  const band=t=>h*(.82-t*.68+.075*Math.sin(t*8))
  for(let i=0;i<170;i++){
    const t=rand()
    glow(w*t,band(t)+spread()*h*.26,(.025+rand()*.22)*Math.min(w,h),t>.53?'#475cff0d':'#4869ab10')
  }
  for(let i=0;i<Math.min(6300,w*h/105);i++){
    const t=rand(),x=t*w,y=i%2?rand()*h:band(t)+spread()*h*.22
    const r=.23+rand()**7*.82
    ctx.fillStyle='rgba(202,225,255,'+(.1+rand()*.5)+')'
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
    if(i%113===0){
      glow(x,y,9,'#74a9ff80')
      ctx.fillStyle='#deefffc0'
      ctx.fillRect(x-3,y-.35,6,.7)
      ctx.fillRect(x-.35,y-4,.7,8)
    }
  }
}
