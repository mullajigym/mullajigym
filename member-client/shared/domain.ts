export type Data = Record<string, any>;
export type Item = { id: string; type: string; data: Data; version: number; createdAt: string; updatedAt: string };
export type Fact = { id: string; kind: string; sourceId: string; day: string; at: string; valid: boolean; amount: number; title?: string };
export const localDay = (at: string|Date = new Date(), zone='UTC') => new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
export const addDays=(day:string,n:number)=>new Date(Date.parse(day+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
export const weekday=(day:string)=>new Date(day+'T12:00:00Z').getUTCDay();
export function zonedInstant(day:string,time:string,zone:string):string {
  const desired=Date.parse(`${day}T${time}:00Z`); let guess=desired;
  for(let i=0;i<3;i++){
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(guess)).map(p=>[p.type,p.value]));
    const actual=Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
    const delta=desired-actual;if(!delta)break;guess+=delta;
  }
  return new Date(guess).toISOString();
}
export function recipeTotals(recipe:Data,ingredients:Data[]):Data {
  return recipe.ingredients.reduce((total:Data,portion:Data)=>{
    const item=ingredients.find(i=>i.id===portion.ingredient);if(!item)throw new Error('Unknown recipe ingredient');
    for(const key of ['kcal','protein','carbs','fat'])total[key]+=item[key]*portion.grams/100;
    return total;
  },{kcal:0,protein:0,carbs:0,fat:0});
}
export function quietDelivery(day:string,time:string,options:Data):{day:string,time:string} {
  const {quietStart:start='22:00',quietEnd:end='07:00'}=options;
  const quiet=options.quietEnabled && start!==end && (start<end?time>=start&&time<end:time>=start||time<end);
  return quiet?{day:start>end&&time>=start?addDays(day,1):day,time:end}:{day,time};
}
export function sceneFor(event?:Data):{sheet:string;row:number;label:string}{
 const choices:Record<string,[string,number,string]>={HYDRATION:['original',3,'drinking'],MEAL:['daily',1,'eating'],WORKOUT:['active',2,'training'],GREETING:['original',1,'greeting'],READY:['original',2,'ready'],CELEBRATING:['original',4,'celebrating'],SLEEPING:['original',5,'sleeping']};
 const selected=choices[event?.kind]||['original',0,'idle'];return{sheet:selected[0],row:selected[1],label:selected[2]};
}
