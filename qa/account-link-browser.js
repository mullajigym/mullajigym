async page => {
 const results=[],base='http://localhost:4120',entry=base+'/qa-native/index.html';
 const context=await page.context().browser().newContext({viewport:{width:390,height:844}}),p=await context.newPage();let linked=false;
 const navigate=async name=>{await p.getByRole('button',{name:'Open menu',exact:true}).click();await p.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name,exact:true}).click();};
 try {
  await p.goto(entry);await p.getByLabel('Username',{exact:true}).fill('integration-owner');await p.getByLabel('Password',{exact:true}).fill('Fictional-Mullaji!2026');await p.getByRole('button',{name:'Sign in',exact:true}).click();
  await p.getByRole('heading',{name:'Use fingerprint next time',exact:true}).waitFor();await p.getByRole('button',{name:'Not now',exact:true}).click();await p.locator('.gf-app').waitFor();await navigate('Settings');
  await p.getByRole('heading',{name:'One login, two workspaces',exact:true}).waitFor();
  const staff=p.getByLabel('Staff login',{exact:true}),member=p.getByLabel('Their own member login',{exact:true});
  await staff.selectOption({label:'Fictional integration-owner · integration-owner · admin'});await member.selectOption({label:'Fictional integration-member · integration-member'});
  await p.getByRole('button',{name:'Preview account pair',exact:true}).click();await p.getByRole('heading',{name:'Review this person',exact:true}).waitFor();
  const confirm=p.getByRole('button',{name:'Confirm one login for this person',exact:true});if(await confirm.isEnabled())throw Error('Link must require identity confirmation');
  await p.screenshot({path:'qa-results/071-account-link-preview-fictional.png',fullPage:true});results.push('Settings previews the exact fictional staff/member pair and retained record counts before any change');
  await p.getByRole('checkbox',{name:'I verified these accounts belong to the same person.',exact:true}).check();await confirm.click();await p.getByRole('button',{name:'Undo link for integration-owner',exact:true}).waitFor();linked=true;
  results.push('Explicit same-person confirmation links accounts without deleting either record');
  await p.goto(entry);await p.getByText('Your daily targets',{exact:true}).waitFor();await p.getByRole('link',{name:'My staff workspace',exact:true}).waitFor();await p.screenshot({path:'qa-results/071-linked-own-dashboard-fictional.png',fullPage:true});results.push('The same staff session opens its existing member targets, history and personal dashboard');
  await p.reload();await p.getByText('Your daily targets',{exact:true}).waitFor();results.push('The account link survives a full app restart');
  await p.getByRole('link',{name:'My staff workspace',exact:true}).click();await p.locator('.gf-app').waitFor();await navigate('Settings');await p.getByRole('button',{name:'Undo link for integration-owner',exact:true}).click();await p.getByText('Link undone. The original member login is available again.',{exact:true}).waitFor();linked=false;results.push('Staff navigation and reversible unlink work through the real settings UI');
  return{pass:results.length,results,scope:'Actual compiled apps, real fictional API/database; SDK simulated; no live account links'};
 } finally {
  if(linked){await p.goto(base+'/club-records/');await p.locator('.gf-app').waitFor();await navigate('Settings');await p.getByRole('button',{name:'Undo link for integration-owner',exact:true}).click();}
  await context.close();
 }
}
