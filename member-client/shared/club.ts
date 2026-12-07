export{clubTargets}from'./member.ts';
import {bmi,suggestedWorkout} from './member.ts';
import {weekday,type Data,type Item} from './domain.ts';
export const splitDays={FULL1:[3],FULL2:[1,4],SPLIT3:[1,3,5],SPLIT6:[1,2,3,4,5,6]};
export const trainingPlanLabel=(plan:string)=>({FULL1:'Full body once weekly',FULL2:'Full body twice weekly',SPLIT3:'3-day muscle split',SPLIT6:'6-day muscle split'}[plan]||'Suggested training week');
export const clubWorkoutId=(member:Data,date:string)=>member.trainingPlan?`member_split_${member.trainingPlan}_${date}`:`member_fullbody_${date}`;
const groups=[{title:'Chest & biceps',exercises:[['Bench press',8],['Incline dumbbell press',10],['Cable chest fly',12],['Biceps curl',10],['Hammer curl',12]]},{title:'Back & triceps',exercises:[['Lat pulldown',10],['Seated cable row',10],['One-arm dumbbell row',10],['Triceps pushdown',12],['Overhead triceps extension',12]]},{title:'Legs & shoulders',exercises:[['Goblet squat',10],['Romanian deadlift',10],['Leg curl',12],['Dumbbell shoulder press',10],['Lateral raise',12],['Calf raise',15]]}];
export function clubPlan(member:Data,date:string){const plan=member.trainingPlan as keyof typeof splitDays;const days=splitDays[plan]||splitDays.SPLIT3,index=days.indexOf(weekday(date));if(index<0)return null;if(plan==='FULL1'||plan==='FULL2')return suggestedWorkout({...member,days},date);const group=groups[index%3];return {title:group.title,date,kind:'WORKOUT',notes:'Club starting template. Warm up, choose comfortable loads and leave 2–3 reps in reserve. Adjust for experience, soreness and your coach’s advice. Six days is an experienced-member option, not necessary for everyone.',sets:group.exercises.flatMap(([name,reps])=>Array.from({length:2},()=>({exerciseId:String(name).toLowerCase().replaceAll(' ','_'),name:String(name),reps:Number(reps),weight:0,completed:false})))};}
export function monthlyBodyBadge(member:Data,items:Item[],month:string){
 const rows=items.filter(i=>i.type==='weight'&&i.data.heightCm&&i.data.date.startsWith(month)).sort((a,b)=>a.data.date.localeCompare(b.data.date));
 if(member.age<20||rows.length<2)return {status:'MORE_CHECK_INS',label:'Building a baseline'};
 const first=rows[0].data,last=rows.at(-1)!.data;if(Date.parse(last.date)-Date.parse(first.date)<7*864e5)return {status:'MORE_CHECK_INS',label:'Building a baseline'};
 if(Math.abs(last.heightCm-first.heightCm)>1)return {status:'REVIEW',label:'Check measurements'};
 const a=bmi(first.kg,first.heightCm),b=bmi(last.kg,last.heightCm),distance=(v:number)=>v<18.5?18.5-v:v>24.9?v-24.9:0;
 if(distance(a)>0&&distance(b)<distance(a)&&(b>=18.5||a<18.5&&b>a&&b<=24.9))return {status:'TOWARD_REFERENCE',label:'Moving toward adult reference range'};
 if(distance(a)===0&&distance(b)===0)return {status:'CONSISTENT',label:'Consistent check-ins · reference range maintained'};
 return {status:'CHECKED_IN',label:'Weekly check-ins completed'};
}
