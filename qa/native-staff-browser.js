async page => {
 const base='http://localhost:4120',native=base+'/qa-native/index.html',results=[];
 const context=await page.context().browser().newContext({viewport:{width:390,height:844}}),p=await context.newPage();
 const events=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('qa-native-events')||'[]'));
 const signout=async()=>{await p.getByRole('button',{name:'Open menu',exact:true}).click();await p.locator('.gf-sidebar').getByRole('button',{name:'Sign out',exact:true}).click();await p.getByLabel('Login',{exact:true}).waitFor();};
 try {
  for(const [login,role] of [['integration-owner','Administrator'],['integration-desk','Front desk']]){
   await context.clearCookies();await p.goto(native);await p.evaluate(()=>{localStorage.clear();sessionStorage.clear();});await p.reload();
   await p.getByLabel('Username',{exact:true}).fill(login);await p.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();
   await p.getByRole('heading',{name:'Use fingerprint next time',exact:true}).waitFor();await p.getByRole('button',{name:'Enable fingerprint',exact:true}).click();await p.locator('.gf-app').waitFor();
   if(!await p.getByText(role,{exact:true}).count())throw Error('Wrong staff role '+login);
   results.push(login+': password login offers fingerprint before opening its authorized staff workspace');
   await p.reload();await p.locator('.gf-app').waitFor();if((await events()).includes('unlock'))throw Error('Valid staff session prompted again');
   for(let i=1;i<=2;i++){await context.clearCookies();await p.reload();await p.locator('.gf-app').waitFor();if((await events()).filter(e=>e==='unlock').length!==i)throw Error('Staff biometric rotation/prompt mismatch');}
   results.push(login+': valid-session restart and two lost-cookie restarts work without another password');
   await p.getByRole('link',{name:'Owned by Evolix Studio — open website',exact:true}).waitFor();await p.screenshot({path:'qa-results/071-'+login+'-native-simulated.png',fullPage:true});
   await signout();const count=(await events()).filter(e=>e==='unlock').length;await p.reload();await p.getByLabel('Login',{exact:true}).waitFor();
   if((await events()).filter(e=>e==='unlock').length!==count)throw Error('Staff logout automatically unlocked');
   await p.getByRole('button',{name:'Use fingerprint',exact:true}).click();await p.locator('.gf-app').waitFor();results.push(login+': explicit logout stays signed out and manual fingerprint still works');
   await signout();await p.evaluate(()=>localStorage.removeItem('qa-simulated-native-vault'));
   await p.getByLabel('Login',{exact:true}).fill(login);await p.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');
   await p.getByRole('button',{name:'Sign in',exact:true}).click();await p.getByRole('heading',{name:'Use fingerprint next time',exact:true}).waitFor();await p.getByRole('button',{name:'Not now',exact:true}).click();await p.locator('.gf-app').waitFor();
   results.push(login+': password fallback also works directly in the retained staff login');
  }
  return {pass:results.length,results,scope:'Actual compiled root and staff apps with real fictional PostgreSQL API; native SDK simulated; no production writes'};
 }finally {await context.close();}
}
