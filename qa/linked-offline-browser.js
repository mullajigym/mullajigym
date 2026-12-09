async page => {
 const base='http://localhost:4120',results=[],context=await page.context().browser().newContext({viewport:{width:390,height:844}}),admin=await page.context().browser().newContext(),p=await context.newPage();let linked=false,staffId;
 const signIn=async name=>{await p.getByLabel('Username',{exact:true}).fill(name);await p.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.locator('.mobile-top').waitFor();};
 const account=await admin.request.post(base+'/api/member-app/auth/login',{headers:{Origin:base},data:{username:'integration-owner',password:'Fictional-Mullaji!2026'}}),auth=await account.json();if(!account.ok())throw Error('Fictional admin login failed');staffId=auth.user.id;
 const headers={Origin:base,'X-CSRF-Token':auth.csrf};
 try {
  await p.goto(base);await signIn('integration-member');await p.goto(base+'/#/attendance');await p.getByRole('heading',{name:'Check in your way',exact:true}).waitFor();await p.getByText('Fictional integration-member ·',{exact:false}).waitFor();
  if(await p.getByRole('button',{name:'Confirm manual Check Out',exact:true}).count()){await p.getByRole('button',{name:'Confirm manual Check Out',exact:true}).click();await p.getByRole('button',{name:'Confirm manual Check In',exact:true}).waitFor();}
  const memberAuth=await(await context.request.get(base+'/api/member-app/auth/me')).json(),memberId=memberAuth.user.id;
  await p.route('**/api/member-app/club/attendance/events',route=>route.abort());await p.getByRole('button',{name:'Confirm manual Check In',exact:true}).click();await p.getByRole('heading',{name:'Waiting to upload',exact:true}).waitFor();
  await p.getByRole('button',{name:'Sign out of this account',exact:true}).click();await p.getByLabel('Username',{exact:true}).waitFor();
  // Reproduce a short-lived earlier client cache using real IndexedDB and non-exportable Web Crypto keys.
  const captured=await p.evaluate(async({memberId,staffId})=>{
   const db=await new Promise((ok,no)=>{const r=indexedDB.open('mullaji-attendance-v1',1);r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
   const stored=await new Promise((ok,no)=>{const r=db.transaction('accounts').objectStore('accounts').get(String(memberId));r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
   const value=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:stored.iv,additionalData:new TextEncoder().encode(stored.owner)},stored.key,stored.encrypted)));
   const user={...value.user,id:staffId,role:'admin',hasMemberProfile:true};delete user.fitnessAccountId;
   const migrated={...value,user,reviewArchive:[{...value.queue[0],error:'Fictional saved review'}]},owner=String(staffId),iv=crypto.getRandomValues(new Uint8Array(12));
   const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(owner)},stored.key,new TextEncoder().encode(JSON.stringify(migrated)));
   await new Promise((ok,no)=>{const tx=db.transaction('accounts','readwrite');tx.objectStore('accounts').put({owner,key:stored.key,iv,encrypted});tx.oncomplete=()=>ok();tx.onerror=()=>no(tx.error);});db.close();return value.queue[0].event;
  },{memberId,staffId});
  const pair={staffAccountId:Number(staffId),memberAccountId:Number(memberId)},review=await(await admin.request.post(base+'/api/member-app/admin/account-links/preview',{headers,data:pair})).json();
  const saved=await admin.request.post(base+'/api/member-app/admin/account-links',{headers,data:{...pair,confirmation:review.confirmation}});if(!saved.ok())throw Error('Fictional link failed '+await saved.text());linked=true;
  await signIn('integration-owner');await p.goto(base+'/#/attendance');await p.getByRole('heading',{name:'Waiting to upload',exact:true}).waitFor();
  const snapshot=await p.evaluate(async()=>{
   const owner=localStorage.getItem('mullaji-attendance-active-v1'),db=await new Promise(ok=>{const r=indexedDB.open('mullaji-attendance-v1',1);r.onsuccess=()=>ok(r.result);});
   const row=await new Promise(ok=>{const r=db.transaction('accounts').objectStore('accounts').get(owner);r.onsuccess=()=>ok(r.result);});
   const value=JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:row.iv,additionalData:new TextEncoder().encode(owner)},row.key,row.encrypted)));db.close();return {owner,value,extractable:row.key.extractable};
  });
  if(snapshot.owner!==memberId||snapshot.value.user.id!==staffId||snapshot.value.queue.length!==1||snapshot.value.queue[0].event.id!==captured.id||snapshot.extractable)throw Error('Lost or duplicated pre-merge attendance / wrong owner');
  if(!snapshot.value.reviewArchive.some(q=>q.error==='Fictional saved review'))throw Error('Lost former-login review archive');
  results.push('Merged staff login retains the former member queue, deduplicates the earlier staff cache and keeps its review archive with non-exportable encryption');
  await p.reload();await p.getByRole('heading',{name:'Waiting to upload',exact:true}).waitFor();results.push('Pre-merge queued attendance survives another full app restart');
  await p.unroute('**/api/member-app/club/attendance/events');await p.evaluate(()=>dispatchEvent(new Event('online')));await p.waitForFunction(()=>!document.body.innerText.includes('Waiting to upload'));
  const state=await(await context.request.get(base+'/api/member-app/state')).json();if(state.club.visits.filter(v=>v.checkIn===captured.recordedAt).length!==1)throw Error('Original attendance time was lost or recorded twice');results.push('Reconnection uploads exactly one original check-in with its captured timestamp through the linked member identity');
  await p.screenshot({path:'qa-results/071-linked-offline-attendance-fictional.png',fullPage:true});return {pass:results.length,results,scope:'Actual compiled web app, encrypted IndexedDB, real fictional API; no live data'};
 }catch(error){await p.screenshot({path:'qa-results/071-linked-offline-failure-fictional.png',fullPage:true});throw new Error(error.message+'\nRendered state: '+await p.locator('body').innerText());}finally {if(linked)await admin.request.delete(base+'/api/member-app/admin/account-links/'+staffId,{headers});await context.close();await admin.close();}
}
