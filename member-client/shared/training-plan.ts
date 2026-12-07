import{addDays,weekday,type Data}from'./domain.ts';
import{clubPlan}from'./club.ts';
export function trainingWeek(member:Data,today:string){
 const monday=weekday(today)===0?addDays(today,1):addDays(today,-((weekday(today)+6)%7));
 return Array.from({length:7},(_,n)=>{const date=addDays(monday,n);return{date,plan:clubPlan(member,date)}});
}
export function workoutExerciseGroups(sets:Data[]){
 const groups=new Map<string,{name:string;indices:number[];reps:number[]}>();
 sets.forEach((set,index)=>{const key=String(set.exerciseId||set.name).toLowerCase();const group=groups.get(key)||{name:String(set.name),indices:[],reps:[]};group.indices.push(index);if(!group.reps.includes(set.reps))group.reps.push(set.reps);groups.set(key,group)});
 return [...groups.values()];
}
export function workoutRouteId(route:string){const match=/^gym\/session\/([a-zA-Z0-9:_-]{1,150})$/.exec(route);return match?.[1]||null}
