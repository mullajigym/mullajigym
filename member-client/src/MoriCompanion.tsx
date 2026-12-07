import{useEffect,useRef,useState}from'react';
import type{Data}from'../shared/domain.ts';import{sceneFor}from'../shared/domain.ts';
const cache=new Map<string,Promise<HTMLImageElement>>();
function load(path:string){if(!cache.has(path))cache.set(path,new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>{cache.delete(path);reject(new Error('Art could not load'))};image.src=path}));return cache.get(path)!}
let geometry:Promise<Record<string,number[][]>>;
export default function MoriCompanion({event,reducedMotion=false}:{event?:Data;reducedMotion?:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null);const[failed,setFailed]=useState(false);const selected=sceneFor(event);
 useEffect(()=>{let disposed=false,raf=0;const element=canvas.current!;const ctx=element.getContext('2d');if(!ctx)return;
  const reduced=reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches;
  const atlas=selected.sheet==='original'?'/assets/companion/mori_atlas.png':`/assets/companion/life/${selected.sheet}_atlas.png`;
  geometry ||= fetch('/assets/sprite-geometry.json').then(r=>r.json());
  let start=0,last=0;
  Promise.all([load(atlas),geometry]).then(([sprite,rects])=>{
   if(disposed)return;
   function paint(t:number){if(disposed||!ctx)return;raf=requestAnimationFrame(paint);if(document.hidden||t-last<100)return;last=t;if(!start)start=t;
    const box=element.getBoundingClientRect(),ratio=Math.min(devicePixelRatio,2),w=box.width,h=box.height;
    if(element.width!==Math.round(w*ratio)||element.height!==Math.round(h*ratio)){element.width=Math.round(w*ratio);element.height=Math.round(h*ratio)}
    ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);
    const frame=reduced||t-start>6000?3:Math.floor((t-start)/320)%4;
    let x,y,sw,sh;
    if(selected.sheet==='original'){
     const col=selected.row===3?[3,1,2,3][frame]:selected.row===5?[1,2,3,2][frame]:frame;
     sw=sprite.width/4;sh=sprite.height/6;x=col*sw;y=selected.row*sh;
    }else{const r=rects[selected.sheet][selected.row*4+frame];[x,y]=r;sw=r[2]-r[0];sh=r[3]-r[1]}
    const actorH=h*.97,actorW=sw/sh*actorH;
    const actorX=w*.5-actorW/2,actorY=h-actorH-h*.015;
    ctx.drawImage(sprite,x,y,sw,sh,actorX,actorY,actorW,actorH);
    element.dataset.renderedState=selected.label;element.dataset.frame=String(frame);
    if(reduced||t-start>6200)cancelAnimationFrame(raf);
   }
   raf=requestAnimationFrame(paint);
  }).catch(()=>{if(!disposed)setFailed(true)});
  return()=>{disposed=true;cancelAnimationFrame(raf)};
 },[event?.id,selected.sheet,selected.row,reducedMotion]);
 return <div className="scene"><canvas ref={canvas} role="img" aria-label={`Mori gym companion: ${selected.label}. ${reducedMotion?'Reduced motion enabled.':''}`}/>{failed&&<p className="scene-fallback">Mori's artwork is unavailable. Your saved activities remain available below.</p>}</div>;
}
