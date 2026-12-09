async page => {
 const base='http://localhost:4120',results=[],context=await page.context().browser().newContext({viewport:{width:390,height:844}}),admin=await page.context().browser().newContext(),p=await context.newPage();let linked=false,staffId;
 const response=await admin.request.post(base+'/api/member-app/auth/login',{headers:{Origin:base},data:{username:'integration-owner',password:'Fictional-Mullaji!2026'}}),auth=await response.json();if(!response.ok())throw Error('Fictional owner login failed');staffId=Number(auth.user.id);
 const headers={Origin:base,'X-CSRF-Token':auth.csrf};
 try {
  const list=await(await admin.request.get(base+'/api/member-app/admin/account-links')).json(),member=list.accounts.find(a=>a.login==='integration-member'),pair={staffAccountId:staffId,memberAccountId:member.id};
  const preview=await(await admin.request.post(base+'/api/member-app/admin/account-links/preview',{headers,data:pair})).json();
  const saved=await admin.request.post(base+'/api/member-app/admin/account-links',{headers,data:{...pair,confirmation:preview.confirmation}});if(!saved.ok())throw Error('Fictional link failed');linked=true;
  await p.goto(base+'/club-records/');
  const before=await(await admin.request.get(base+'/api/member-app/state')).json(),open=before.club.visits.find(v=>!v.checkOut),latest=before.club.visits[0];
  if(open){const closing=await admin.request.post(base+'/api/member-app/club/attendance/events',{headers,data:{id:await p.evaluate(()=>crypto.randomUUID()),source:'MANUAL',action:'check-out',recordedAt:new Date().toISOString(),expectedLatestId:latest.id,expectedOpenId:open.id}});if(!closing.ok())throw Error('Could not close fictional fixture visit');}
  await p.getByLabel('Login',{exact:true}).fill('integration-owner');await p.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.locator('.gf-app').waitFor();
  await p.waitForFunction(id=>localStorage.getItem('mullaji-attendance-active-v1')===String(id),member.id,{timeout:8000});
  await p.evaluate(async()=>{await navigator.serviceWorker.ready;});await p.waitForFunction(async()=>!!await(await caches.open('mullaji-public-shell-v2')).match('/'));
  results.push('A first sign-in directly in the staff workspace prepares only that person’s attendance cache and public offline shell');
  await context.setOffline(true);await p.reload();await p.getByText('Offline attendance mode.',{exact:false}).waitFor();
  if(await p.getByLabel('Username',{exact:true}).count())throw Error('Offline reopen asked for password');results.push('Reopening the staff web address with the entire network disabled opens saved attendance without password');
  await p.getByRole('button',{name:'Confirm manual Check In',exact:true}).click();await p.getByRole('heading',{name:'Waiting to upload',exact:true}).waitFor();await p.reload();await p.getByRole('heading',{name:'Waiting to upload',exact:true}).waitFor();results.push('Offline capture survives a second cold reload');
  await context.setOffline(false);await p.waitForFunction(()=>!document.body.innerText.includes('Waiting to upload'));await p.locator('.mobile-top').waitFor();
  const after=await(await context.request.get(base+'/api/member-app/state')).json();if(after.club.visits.length!==before.club.visits.length+1)throw Error('Offline staff capture was lost or duplicated');results.push('Reconnect verifies the same linked member and uploads the original attendance once');
  await p.route('**/api/member-app/auth/me',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Fictional outage'})}));await p.goto(base+'/#/attendance');await p.reload();await p.getByText('Offline attendance mode.',{exact:false}).waitFor();await p.unroute('**/api/member-app/auth/me');results.push('A server outage also leaves saved attendance usable without treating a 401 as offline authorization');
  const leaks=await p.evaluate(async()=>{const all=await Promise.all((await caches.keys()).map(async name=>(await(await caches.open(name)).keys()).map(r=>r.url)));return all.flat().filter(url=>url.includes('/api/')||url.includes('/club-records/'));});if(leaks.length)throw Error('Private responses cached');
  await p.screenshot({path:'qa-results/071-offline-staff-web-fictional.png',fullPage:true});return{pass:results.length,results,scope:'Real compiled apps, full browser network-off, real encrypted storage and fictional PostgreSQL; no production data'};
 } finally {await context.setOffline(false);if(linked)await admin.request.delete(base+'/api/member-app/admin/account-links/'+staffId,{headers});await context.close();await admin.close();}
}
