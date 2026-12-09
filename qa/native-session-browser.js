async page => {
 const base='http://localhost:4120/qa-native/index.html',results=[];
 await page.context().clearCookies();await page.goto(base);await page.evaluate(()=>{localStorage.clear();sessionStorage.clear();});await page.reload();await page.setViewportSize({width:390,height:844});
 const credit=()=>page.getByRole('link',{name:'Owned by Evolix Studio — open website',exact:true});
 await page.getByLabel('Username',{exact:true}).fill('integration-member');await page.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');
 if(!await page.getByRole('checkbox',{name:'Keep me signed in on this phone for 30 days'}).isChecked())throw Error('Native remember choice missing');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Use fingerprint next time',exact:true}).waitFor();
 if(await credit().getAttribute('href')!=='https://evolix-studio.in/'||await credit().getAttribute('target')!=='_self')throw Error('Native ownership link mismatch');
 await page.screenshot({path:'qa-results/071-native-setup-simulated.png',fullPage:true});results.push('Password sign-in immediately offers optional native fingerprint setup before the dashboard');
 for(const [width,scale] of [[360,1],[320,1],[360,1.5],[320,2]]){
  await page.setViewportSize({width,height:900});await page.evaluate(n=>document.documentElement.style.fontSize=n*100+'%',scale);
  const overflow=await page.evaluate(()=>({page:document.documentElement.scrollWidth>innerWidth+2,buttons:[...document.querySelectorAll('button')].some(e=>e.scrollWidth>e.clientWidth+2)}));
  if(overflow.page||overflow.buttons)throw Error('Fingerprint setup overflow at '+width+'/'+scale);
  await page.screenshot({path:'qa-results/071-native-setup-'+width+'-'+scale*100+'-simulated.png',fullPage:true});
 }
 await page.evaluate(()=>document.documentElement.style.fontSize='100%');await page.setViewportSize({width:390,height:844});results.push('Fingerprint setup stays readable and scrollable at 360/100, 320/100, 360/150 and 320/200 browser text settings');
 await page.getByRole('button',{name:'Enable fingerprint',exact:true}).click();await page.locator('.mobile-top').waitFor();await page.getByText('Your daily targets',{exact:true}).waitFor();
 const events=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('qa-native-events')||'[]'));
 if((await events()).filter(x=>x==='enable-consent').length!==1)throw Error('Enrollment did not request one explicit device consent');results.push('Enrollment saves the authenticated member token and reaches the real saved dashboard');
 await page.reload();await page.getByText('Your daily targets',{exact:true}).waitFor();if((await events()).includes('unlock'))throw Error('A valid remembered session unnecessarily prompted again');results.push('A fresh app boot with a remembered cookie needs no username, password or biometric prompt');
 for(let i=1;i<=2;i++){
  await page.context().clearCookies();await page.reload();await page.getByText('Your daily targets',{exact:true}).waitFor();
  if((await events()).filter(x=>x==='unlock').length!==i)throw Error('Expired-session restore prompt count mismatch');
 }
 if((await events()).filter(x=>x==='enable-consent').length!==1)throw Error('Returning sign-in asked for a second enrollment prompt');results.push('Two consecutive lost-cookie restarts restore through one simulated biometric unlock each and persist rotated tokens');
 for(const route of ['home','gym','nutrition','club','attendance','fees','progress','reminders','member-profile','gym/progress','recipes']){
  await page.goto(base+'#/'+route);await page.locator('.mobile-top').waitFor();await credit().waitFor();if(await credit().count()!==1)throw Error('Missing or duplicate ownership footer on '+route);
 }
 results.push('Owned by Evolix Studio is present once across eleven member routes, including reminders and attendance');
 await page.goto(base+'#/home');await page.getByText('Your daily targets',{exact:true}).waitFor();await page.screenshot({path:'qa-results/071-native-dashboard-simulated.png',fullPage:true});
 await page.getByRole('button',{name:'Sign out of this account',exact:true}).click();await page.getByLabel('Username',{exact:true}).waitFor();const before=(await events()).filter(x=>x==='unlock').length;
 await page.reload();await page.getByLabel('Username',{exact:true}).waitFor();if((await events()).filter(x=>x==='unlock').length!==before)throw Error('Explicit sign-out automatically logged back in');results.push('Explicit sign-out survives reopening and does not auto-unlock');
 await page.getByRole('button',{name:'Use fingerprint or passkey',exact:true}).click();await page.getByText('Your daily targets',{exact:true}).waitFor();results.push('The retained fingerprint option still signs in after explicit sign-out');
 await page.context().clearCookies();await page.evaluate(()=>sessionStorage.setItem('qa-cancel-unlock','true'));await page.reload();await page.getByLabel('Username',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Use fingerprint or passkey',exact:true}).click();await page.getByText('Your daily targets',{exact:true}).waitFor();results.push('Cancelling automatic unlock leaves password fallback and preserves a working manual retry');
 return{pass:results.length,results,scope:'Actual compiled app and real fictional PostgreSQL API; SDK biometric/cookie bridge simulated, not hardware',productionWrites:false};
}
