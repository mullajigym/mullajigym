import {addDays,localDay,weekday,type Data,type Item} from './domain.ts';

export function bmi(kg:number,cm:number){return Math.round(kg/(cm/100)**2*10)/10}
export function bmiLabel(value:number,age:number){return age<20?'Adult categories start at 20':value<18.5?'Below adult reference range':value<25?'Within adult reference range':value<30?'Above adult reference range':'High adult screening range'}
export function suggestedTargets(member:Data,kg:number,cm:number){
 const protein=Math.round(kg*(member.goal==='FIT'?1.4:1.6));
 const resting=10*kg+6.25*cm-5*member.age+(member.sex==='MALE'?5:-161);
 const maintenance=resting*({SEDENTARY:1.2,LIGHT:1.375,MODERATE:1.55,ACTIVE:1.725}[member.activity as string]||1.375);
 const adjusted=maintenance+(member.goal==='BULK'?200:member.goal==='LEAN'&&bmi(kg,cm)>=18.5?-250:0);
 return {proteinGrams:member.proteinGrams||protein,calories:member.calories||(member.sex==='UNSPECIFIED'||member.age<20?null:Math.round(Math.max(adjusted,member.sex==='MALE'?1500:1200)/50)*50),waterMl:member.waterMl||Math.round(Math.min(3500,Math.max(1500,kg*30))/50)*50};
}
export function clubTargets(member:Data,kg:number,cm:number){const old=suggestedTargets(member,kg,cm);return {...old,proteinGrams:member.proteinGrams||Math.round(kg*(member.goal==='LEAN'?1.8:1.6)/5)*5,waterMl:member.waterMl||(member.sex==='MALE'?3000:member.sex==='FEMALE'?2200:2500),proteinRange:[Math.round(kg*1.4),Math.round(kg*2)],basis:'General adult starting estimates; refine with saved weekly progress.'};}

export function memberSummary(member:Data,items:Item[],today=localDay()){
 const measurements=items.filter(i=>i.type==='weight'&&i.data.heightCm).sort((a,b)=>b.data.date.localeCompare(a.data.date)||b.updatedAt.localeCompare(a.updatedAt));
 const latest=measurements[0];const kg=latest?.data.kg||member.initialKg,cm=latest?.data.heightCm||member.initialCm;
 const targets=member.trainingPlan?clubTargets(member,kg,cm):suggestedTargets(member,kg,cm),food=items.filter(i=>i.type==='food'&&i.data.date===today),water=items.filter(i=>i.type==='water'&&i.data.date===today);
 const consumed={proteinGrams:food.reduce((n,i)=>n+i.data.protein,0),calories:food.reduce((n,i)=>n+i.data.kcal,0),waterMl:water.reduce((n,i)=>n+i.data.amountMl,0)};
 const pending={proteinGrams:Math.max(0,targets.proteinGrams-consumed.proteinGrams),calories:targets.calories===null?null:Math.max(0,targets.calories-consumed.calories),waterMl:Math.max(0,targets.waterMl-consumed.waterMl)};
 const last=latest?.data.date||member.startedOn;
 return {kg,cm,bmi:bmi(kg,cm),bmiLabel:bmiLabel(bmi(kg,cm),member.age),targets,consumed,pending,measurements,checkInDue:today>=addDays(last,7),nextCheckIn:addDays(last,7)};
}
export function nextTrainingDay(member:Data,today=localDay()) {for(let n=0;n<8;n++){const date=addDays(today,n);if(member.days.includes(weekday(date)))return date}return today}
const sessions=[
 [['Goblet squat',10],['Bench press',10],['Barbell row',10],['Romanian deadlift',10],['Overhead press',8],['Biceps curl',12]],
 [['Split squat',10],['Push-up',10],['Lat pulldown',10],['Hip thrust',10],['Dumbbell shoulder press',8],['Biceps curl',12]],
];
export function suggestedWorkout(member:Data,date:string){
 const index=member.days.indexOf(weekday(date));if(index<0)return null;
 return {title:`Full body ${index===0?'A':'B'} · ${index===0?'chest & biceps focus':'back & legs focus'}`,date,kind:'WORKOUT',notes:'Suggested starting plan, not a trainer prescription. Choose comfortable loads and adjust with your coach. Warm up first; leave recovery time between sessions.',sets:sessions[index%2].flatMap(([name,reps])=>Array.from({length:2},()=>({exerciseId:String(name).toLowerCase().replaceAll(' ','_'),name:String(name),reps:Number(reps),weight:0,completed:false})))};
}
