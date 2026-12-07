import{useEffect,useRef,useState}from'react';
import{createPortal}from'react-dom';
import{ExternalLink,PlayCircle,X}from'lucide-react';
import{exerciseGuide,exerciseVideoUrl,type ExerciseGuide}from'../shared/exercise-guides.ts';

export default function ExerciseDemoButton({name}:{name:string}){
 const guide=exerciseGuide(name);const[open,setOpen]=useState(false);
 if(!guide)return null;
 return <><button type="button" className="button secondary exercise-demo-button" aria-label={'Watch '+name+' demonstration'} onClick={()=>setOpen(true)}><PlayCircle size={17}/>Watch demo</button>{open&&createPortal(<ExerciseDemo guide={guide} onClose={()=>setOpen(false)}/>,document.body)}</>;
}
function ExerciseDemo({guide,onClose}:{guide:ExerciseGuide;onClose:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const previous=document.activeElement as HTMLElement|null;const dialog=ref.current!;dialog.showModal();return()=>{if(dialog.open)dialog.close();if(previous?.isConnected)previous.focus({preventScroll:true})}},[]);
 return <dialog ref={ref} className="exercise-video-dialog" aria-labelledby="exercise-video-title" onCancel={event=>{event.preventDefault();onClose()}}>
  <div className="row between"><div><p className="eyebrow">HUMAN EXERCISE DEMONSTRATION</p><h2 id="exercise-video-title">{guide.name}</h2></div><button autoFocus type="button" className="icon-button" aria-label="Close exercise demonstration" onClick={onClose}><X size={21}/></button></div>
  <p className="muted">{guide.variant} · {guide.equipment}</p>
  <iframe className="exercise-video-player" src={exerciseVideoUrl(guide)} title={guide.variant+' — real-person demonstration'} allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>
  <p className="note">Video by {guide.credit||'Muscle & Strength'}. Internet is required. Watching does not log a set.</p>
  <h3>Follow the movement</h3><ol className="exercise-cues">{guide.cues.map(cue=><li key={cue}>{cue}</li>)}</ol>
  {guide.perSide&&<p className="note">The suggested repetitions are for each {guide.perSide}. Keep the same logging convention each session.</p>}
  <p className="note">Warm up first, use a load you can control, and stop for sharp pain. Ask your coach to check your setup and range.</p>
  <a className="text-button" href={guide.source} target="_blank" rel="noreferrer">Open the original guide if the player is unavailable <ExternalLink size={15}/></a>
 </dialog>;
}
