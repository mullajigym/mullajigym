import{useState}from'react';
import{ArrowRight,CalendarDays,Dumbbell}from'lucide-react';
import{useApp}from'../context.tsx';import{api}from'../api.ts';
import{Card,PageLink}from'../components.tsx';
import{clubWorkoutId,trainingPlanLabel}from'../../shared/club.ts';
import{trainingWeek,workoutExerciseGroups}from'../../shared/training-plan.ts';
import{exerciseGuide}from'../../shared/exercise-guides.ts';
import ExerciseDemoButton from'../ExerciseDemo.tsx';
const dateLabel=(date:string,weekday:'short'|'long'='short')=>new Intl.DateTimeFormat('en-IN',{weekday,day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(date+'T12:00:00Z'));
export default function TrainingWeek({onOpen}:{onOpen:(id:string)=>void}){
 const ctx=useApp();const[loading,setLoading]=useState(false),[error,setError]=useState('');const days=trainingWeek(ctx.state.member!,ctx.today);
 const requested=ctx.route.startsWith('gym/plan/')?ctx.route.slice(9):ctx.today;
 const selected=days.find(day=>day.date===requested)||days.find(day=>day.date===ctx.today)||days[0];
 const saved=ctx.state.items.find(item=>item.id===clubWorkoutId(ctx.state.member!,selected.date));
 async function open(){if(saved){onOpen(saved.id);return}setLoading(true);setError('');try{const data=await api('/member/workout','POST',{date:selected.date});await ctx.refresh();onOpen(data.item.id)}catch(e){setError((e as Error).message)}finally{setLoading(false)}}
 return <Card className="training-week"><div className="row between"><div><p className="eyebrow">YOUR DAY-BY-DAY PLAN</p><h2>Your training week</h2></div><CalendarDays size={22}/></div>
  <p className="muted">{trainingPlanLabel(ctx.state.member!.trainingPlan)} · Week of {dateLabel(days[0].date)}</p>
  <div className="training-days" role="group" aria-label="Choose a training day">{days.map(day=><button key={day.date} type="button" aria-pressed={selected.date===day.date} aria-label={dateLabel(day.date,'long')+': '+(day.plan?.title||'Recovery')} className={selected.date===day.date?'selected':''} onClick={()=>{setError('');location.hash='#/gym/plan/'+day.date}}><span>{dateLabel(day.date).split(',')[0]}</span><small>{day.date.slice(8)}</small></button>)}</div>
  <div className="training-day-heading"><p className="eyebrow">{dateLabel(selected.date,'long')}{selected.date===ctx.today?' · TODAY':''}</p><h3>{selected.plan?.title||'Recovery day'}</h3></div>
  {selected.plan?<><ol className="training-exercises">{workoutExerciseGroups(selected.plan.sets).map(exercise=><li key={exercise.name}><div className="training-exercise-name"><Dumbbell size={18}/><div><strong>{exercise.name}</strong><span>{exercise.indices.length} sets × {exercise.reps.join('–')} reps{exerciseGuide(exercise.name)?.perSide?' per '+exerciseGuide(exercise.name)!.perSide:''}</span></div></div><ExerciseDemoButton name={exercise.name}/></li>)}</ol>
   <p className="note">Working sets are shown above; warm-up sets are additional. Choose the load with your coach and leave 2–3 controlled repetitions in reserve. Six days is optional, not a requirement for every member.</p>
   {selected.date<ctx.today&&!saved?<p className="note">This is a past plan. Open a saved workout below to review what you logged.</p>:<button type="button" className="button" disabled={loading||ctx.busy} onClick={()=>void open()}>{loading?'Opening…':saved?'Open saved workout':selected.date===ctx.today?"Open today's workout":'Save this planned workout'}<ArrowRight size={17}/></button>}
   {selected.date>ctx.today&&<p className="note">You can save and preview this plan now. Start logging on its scheduled day.</p>}
  </>:<p className="muted">No strength session is assigned. Take a recovery day or choose gentle movement that suits you. Nothing is logged automatically.</p>}
  {error&&<p className="error" role="alert">{error}</p>}<PageLink to="member-profile">Change my training week</PageLink>
 </Card>;
}
