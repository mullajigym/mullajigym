import type{Item}from'../domain.ts';
import{buildWorkoutProgress,type WorkoutProgressLog,type ProgressSelection}from'./workout-progress.ts';
import{exerciseIdentity,istDay,personalRecords}from'./gym-identity.ts';

/** One view of MoriQuest-owned source sets, not a second workout or membership database. */
export function memberWorkoutLogs(items:Item[]):WorkoutProgressLog[]{
 const rows:Omit<WorkoutProgressLog,'id'>[]=[];
 for(const item of [...items].sort((a,b)=>a.id.localeCompare(b.id))){
  if(item.type!=='workout'||item.data.kind!=='WORKOUT'||item.data.status!=='COMPLETED')continue;
  const groups=new Map<string,Omit<WorkoutProgressLog,'id'>>();
  for(const set of item.data.sets||[]){
   if(!set.completed||!Number.isInteger(set.reps)||set.reps<1||!Number.isFinite(set.weight)||set.weight<0)continue;
   const identity=exerciseIdentity(set.name);if(!identity)continue;
   const key=`${identity}|${set.weight}|${set.reps}`;
   const row=groups.get(key);if(row)row.sets++;
   else groups.set(key,{exercise:set.name.trim().replace(/\s+/g,' '),performedOn:item.data.date,weightKg:set.weight,reps:set.reps,sets:1});
  }
  rows.push(...[...groups.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([,value])=>value));
 }
 return rows.map((row,index)=>({id:index+1,...row}));
}
export function memberWorkoutReport(items:Item[],selection:ProgressSelection,today=istDay()){
 return buildWorkoutProgress(memberWorkoutLogs(items),selection,today);
}
export function memberPersonalRecords(items:Item[]){
 return personalRecords(memberWorkoutLogs(items).filter(log=>log.performedOn<=istDay()).map(log=>({...log,weightKg:String(log.weightKg)})));
}
