import {addDays,weekday,type Data,type Item} from './domain.ts';
import {memberSummary} from './member.ts';

const positive=(value:unknown)=>Math.max(0,Number(value)||0);
export function memberDashboard(member:Data,items:Item[],today:string){
 const summary=memberSummary(member,items,today);
 const monday=addDays(today,-((weekday(today)+6)%7));
 const week=Array.from({length:7},(_,index)=>({date:addDays(monday,index),sets:0,reps:0,workouts:0,waterMl:0}));
 for(const item of items){
  const day=week.find(d=>d.date===item.data.date&&d.date<=today);if(!day)continue;
  if(item.type==='water')day.waterMl+=positive(item.data.amountMl);
  if(item.type!=='workout'||item.data.kind!=='WORKOUT'||item.data.status!=='COMPLETED')continue;
  const sets=(Array.isArray(item.data.sets)?item.data.sets:[]).filter((s:Data)=>s.completed&&positive(s.reps)>0);
  if(!sets.length)continue;
  day.workouts++;day.sets+=sets.length;day.reps+=sets.reduce((n:number,s:Data)=>n+positive(s.reps),0);
 }
 const food=items.filter(i=>i.type==='food'&&i.data.date===today);
 const macros=[{label:'Protein',grams:food.reduce((n,i)=>n+positive(i.data.protein),0),factor:4},{label:'Carbs',grams:food.reduce((n,i)=>n+positive(i.data.carbs),0),factor:4},{label:'Fat',grams:food.reduce((n,i)=>n+positive(i.data.fat),0),factor:9}].map(m=>({...m,kcal:m.grams*m.factor,percent:0}));
 const macroCalories=macros.reduce((n,m)=>n+m.kcal,0);
 if(macroCalories){
  const shares=macros.map((m,index)=>({index,raw:m.kcal/macroCalories*100}));
  for(const s of shares)macros[s.index].percent=Math.floor(s.raw);
  const remainder=100-macros.reduce((n,m)=>n+m.percent,0);
  shares.sort((a,b)=>(b.raw-Math.floor(b.raw))-(a.raw-Math.floor(a.raw))||a.index-b.index);
  for(let n=0;n<remainder;n++)macros[shares[n].index].percent++;
 }
 const workoutDays=week.filter(d=>d.workouts>0).length;
 return {summary,week,weekStart:monday,weekEnd:week[6].date,sets:week.reduce((n,d)=>n+d.sets,0),workouts:week.reduce((n,d)=>n+d.workouts,0),workoutDays,plannedDays:member.days.length,macros,macroCalories,proteinRatio:Math.min(1,summary.consumed.proteinGrams/summary.targets.proteinGrams),proteinOver:Math.max(0,summary.consumed.proteinGrams-summary.targets.proteinGrams)};
}
export type MemberDashboardModel=ReturnType<typeof memberDashboard>;
