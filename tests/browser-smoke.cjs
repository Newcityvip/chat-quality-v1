const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {before,after,test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const endpoint='https://script.google.com/macros/s/AKfycbwacxXI4iqZUqMteY2beRrttJX0drBewlAgxbS-ajUME76LVdEvobFl8mfI6AYh44TUYg/exec';
const capture=process.env.QA_SCREENSHOTS;
const visualCapture=process.env.QA_V12_VISUALS;
const scoring=vm.createContext();
vm.runInContext(fs.readFileSync(path.join(root,'apps-script','Code.gs'),'utf8'),scoring);
const fixtureKey='a'.repeat(64);
const cssUrl='/chat-quality-v1/';
let browser,server,base,baseline,workspaceBaseline;
before(async()=>{
 if(visualCapture)fs.mkdirSync(visualCapture,{recursive:true});
 if(capture){
  fs.mkdirSync(capture,{recursive:true});
  if(process.env.QA_BASELINE_REF)baseline=execFileSync('git',['show',process.env.QA_BASELINE_REF+':index.html'],{cwd:root});
  if(process.env.QA_WORKSPACE_BASELINE_REF)workspaceBaseline=execFileSync('git',['show',process.env.QA_WORKSPACE_BASELINE_REF+':index.html'],{cwd:root});
 }
 server=http.createServer((req,res)=>{
  if(req.url==='/baseline/'&&baseline){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(baseline);return;}
  if(req.url==='/workspace-baseline/'&&workspaceBaseline){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(workspaceBaseline);return;}
  const file={ [cssUrl]:'index.html',[cssUrl+'favicon.svg']:'favicon.svg',[cssUrl+'docs/example-import.csv']:'docs/example-import.csv' }[new URL(req.url,'http://127.0.0.1').pathname];
  if(!file){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',file.endsWith('.svg')?'image/svg+xml':file.endsWith('.csv')?'text/csv; charset=utf-8':'text/html; charset=utf-8');
  res.end(fs.readFileSync(path.join(root,file)));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),headless:true});
});
after(async()=>{await browser?.close();server?.close();});
const admin={id:'u',name:'Demo Administrator',username:'admin',role:'admin',active:'yes'};
const reviewer={id:'qa',name:'Demo Reviewer',username:'reviewer',role:'reviewer',active:'yes'};
const now='2026-12-07T09:00:00Z';
const chat=(id,staff='আরিফ · Arif',team='Support')=>({id,assignee:staff,team,status:'Closed',url:'https://example.test/chat/'+id,importedAt:now,createdAt:now});
const rubric={version:'V1',criteria:[{id:'clarity',name:'Clarity',weight:60},{id:'resolution',name:'Resolution',weight:40}]};
function fixture(){
 const conversations=[chat('RANDOM'),chat('TARGET'),chat('PENDING'),chat('OTHER','Demo Staff','Billing')];
 const queue=conversations.map((c,i)=>({id:'q'+i,conversationId:c.id,reviewerId:i===3?reviewer.id:admin.id,state:i<2?'Submitted':'Pending',sampleType:i===1?'Targeted':'Random',createdAt:now}));
 const reviews=queue.slice(0,2).map((q,i)=>({id:'r'+i,queueId:q.id,conversationId:q.conversationId,reviewerId:q.reviewerId,staff:conversations[i].assignee,team:conversations[i].team,sampleType:q.sampleType,score:i?30:94,state:'Approved',critical:i?'yes':'no',criticalEvidence:i?'Verified exception':'',createdAt:now,approvedAt:now,ratings:JSON.stringify(rubric.criteria.map(x=>({...x,value:i?'fail':'pass'}))),rubricVersion:'V1',concern:'Billing',outcome:'Resolved',feedback:'সমস্যা ঠিক হয়েছে · shomossha thik hoyeche'}));
 return {user:admin,users:[admin,reviewer],conversations,queue,reviews,coaching:[],rubric,audit:[]};
}
async function setup(t,{legacy=false,u=admin,failure=false,data=fixture(),context={},suppliedPage,appPath=cssUrl}={}){
 const page=suppliedPage??await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true,...context});
 t.after(()=>page.close());
 page.setDefaultTimeout(8000);
 const errors=[],actions=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 const routeUrl=legacy?'https://script.google.com/macros/s/test/exec':endpoint;
 let failures=0,failAction='',dropAction='',loginUser=u;
 const sessions=new Map();
 const scoped=user=>user.role!=='reviewer'?{...data,user}:{...data,user,users:[],reviews:data.reviews.filter(r=>r.reviewerId===user.id),coaching:[],audit:[],queue:data.queue.filter(q=>q.reviewerId===user.id),conversations:data.conversations.filter(c=>data.queue.some(q=>q.reviewerId===user.id&&q.conversationId===c.id))};
 await page.route(routeUrl,async route=>{
  const req=route.request().postDataJSON();
  actions.push(req.action);requests.push(req);
  if(failures>0&&(!failAction||req.action===failAction)){failures--;await route.abort();return;}
  let result={},ok=true,error,code;
  const current=legacy?loginUser:sessions.get(req.sessionToken);
  if(req.action==='login'||legacy){
   if(req.key!==fixtureKey||(!legacy&&req.username!==loginUser.username)){ok=false;error='Invalid username or access key.';}
   else if(legacy)result=scoped(loginUser);
   else{
    const token=randomBytes(32).toString('hex');
    sessions.set(token,loginUser);result={sessionToken:token,workspace:scoped(loginUser)};
   }
   if(failure)await new Promise(resolve=>setTimeout(resolve,150));
  }else if(!current){
   ok=false;error='Your session expired or is no longer valid. Please sign in again.';code='AUTH_REQUIRED';
  }else switch(req.action){
   case 'load':
    if(failure)await new Promise(resolve=>setTimeout(resolve,150));
    result=scoped(current);break;
   case 'logout':sessions.delete(req.sessionToken);break;
   case 'import':data.conversations.push(...req.data.rows);result={added:req.data.rows.length,skipped:0};break;
   case 'sample':{
    const input=req.data,assigned=new Set(data.queue.map(q=>q.conversationId));
    const chosen=data.conversations.filter(c=>!assigned.has(c.id)&&(!input.team||c.team===input.team)&&(!input.staff||c.assignee===input.staff)&&(input.type==='Random'||input.ids.includes(c.id))).slice(0,input.count);
    for(const c of chosen)data.queue.push({id:'q-'+c.id,conversationId:c.id,reviewerId:input.reviewerId,state:'Pending',sampleType:input.type,createdAt:now});
    result={assigned:chosen.length};break;
   }
   case 'review':{
    const q=data.queue.find(row=>row.id===req.data.queueId);
    assert.equal(q.state,'Pending');q.state='Submitted';
    if(failure)await new Promise(resolve=>setTimeout(resolve,160));
    assert.ok(!req.data.critical||req.data.criticalEvidence.trim());
    const calc=scoring.calculate_(data.rubric.criteria,req.data.ratings),c=data.conversations.find(row=>row.id===q.conversationId);
    data.reviews.push({id:'submitted',queueId:q.id,staff:c.assignee,team:c.team,conversationId:q.conversationId,reviewerId:current.id,sampleType:q.sampleType,state:'Submitted',critical:req.data.critical?'yes':'no',criticalEvidence:req.data.criticalEvidence,score:calc.score,ratings:JSON.stringify(calc.ratings),concern:req.data.concern,outcome:req.data.outcome,feedback:req.data.feedback,createdAt:now});
    result={score:calc.score};break;
   }
   case 'approve':{const r=data.reviews.find(r=>r.id===req.data.id);assert.equal(r.state,'Submitted');r.state=req.data.approve?'Approved':'Returned';r.approvedAt=now;r.approvedBy=current.id;r.approvalNote=req.data.note;break;}
   case 'closeCoach':{const c=data.coaching.find(c=>c.id===req.data.id);c.followupReviewId=req.data.followupReviewId;c.result=req.data.result;c.supervisorComments=req.data.supervisorComments;c.state='Closed';break;}
   case 'rubric':data.rubric={version:'V-synthetic',criteria:req.data.criteria};result={version:data.rubric.version};break;
   case 'addUser':assert.equal(req.data.username,'new-reviewer');data.users.push({id:'new-user',name:req.data.name,username:req.data.username,role:req.data.role,active:'yes'});result={key:'b'.repeat(64)};break;
   case 'exportReviews':assert.deepEqual(req.data.ids,['r1']);result={csv:'Staff,Score\r\n"Demo",30'};break;
   default:throw Error(req.action);
  }
  if(dropAction===req.action){dropAction='';await route.abort();return;}
  await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({ok,result,error,code})});
 });
 await page.goto(base+(legacy?'/baseline/':appPath));
 return {page,actions,requests,errors,breakNext:(count=1,action='')=>{failures=count;failAction=action;},loseResponse:action=>{dropAction=action;},invalidate:()=>sessions.clear(),useAccount:user=>{loginUser=user;}};
}
async function signIn(page,username='admin',legacy=false){
 if(legacy)await page.locator('#endpoint').fill('https://script.google.com/macros/s/test/exec');
 else await page.getByLabel('Username',{exact:true}).fill(username);
 await page.locator('#key').fill(fixtureKey);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.getByRole('heading',{name:'Overview',exact:true}).waitFor();
}
async function shot(page,name){if(capture)await page.screenshot({path:path.join(capture,name+'.png'),fullPage:false});}
async function fits(page){
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
}
async function topAligned(page){
 const controls=await page.evaluate(()=>({heading:document.querySelector('main h1').getBoundingClientRect().top,header:document.querySelector('header').getBoundingClientRect().bottom}));
 assert.ok(controls.heading-controls.header>=0&&controls.heading-controls.header<=38,JSON.stringify(controls));
}
test('login keeps the key in memory and checks loading, transient refresh and the favicon',async t=>{
 const {page,actions,breakNext,errors}=await setup(t,{failure:true});
 await shot(page,'after-login-desktop');
 const favicon=await page.locator('link[rel="icon"]').getAttribute('href');
 const icon=await page.request.get(new URL(favicon,page.url()).href);
 assert.equal(icon.status(),200);assert.match(await icon.text(),/<svg/);
 assert.equal(await page.locator('#endpoint').count(),0);
 await page.getByLabel('Username',{exact:true}).fill('wrong');
 await page.locator('#key').fill(fixtureKey);
 await page.getByRole('button',{name:'Show key'}).click();
 assert.equal(await page.locator('#key').getAttribute('type'),'text');
 await page.getByRole('button',{name:'Hide key'}).click();
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Signing in…'}).isDisabled(),true);
 await page.getByRole('alert').getByText('Invalid username or access key.').waitFor();
 assert.equal(await page.locator('#key').inputValue(),'');
 await signIn(page);
 await topAligned(page);
 breakNext();
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.getByText('Workspace updated.',{exact:true}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Overview'}).count(),1);
 await page.getByRole('button',{name:'Sign out'}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 assert.equal(await page.locator('#key').inputValue(),'');
 assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
 assert.deepEqual(actions,['login','login','load','load','logout']);assert.deepEqual(errors,[]);
});
test('desktop, tablet and phone layouts keep content near the header and display Bangla',async t=>{
 const {page,errors}=await setup(t);
 await signIn(page);await topAligned(page);await fits(page);
 await page.getByRole('cell',{name:'আরিফ · Arif',exact:true}).first().waitFor();
 await shot(page,'after-overview-desktop');
 const nav=page.getByRole('button',{name:'Toggle navigation'});
 await nav.click();assert.equal(await nav.getAttribute('aria-expanded'),'false');
 await nav.click();
 await page.setViewportSize({width:768,height:900});
 await fits(page);await topAligned(page);await shot(page,'after-overview-tablet');
 await page.setViewportSize({width:375,height:812});
 await nav.click();
 await page.getByRole('button',{name:'Review queue',exact:true}).click();
 await topAligned(page);await fits(page);
 assert.equal(await page.locator('.shell.mobileOpen').count(),0);
 await shot(page,'after-queue-mobile');
 await page.getByRole('button',{name:'Sort results'}).click();
 await page.getByRole('button',{name:'Staff',exact:true}).click();
 await fits(page);
 await nav.click();await page.keyboard.press('Escape');
 assert.equal(await page.locator('.shell.mobileOpen').count(),0);
 assert.deepEqual(errors,[]);
});
test('import, confirm assignment, live evaluation, navigation and review submission',async t=>{
 const {page,actions,errors}=await setup(t);
 await signIn(page);
 await page.getByRole('button',{name:'Import chats'}).click();
 await page.locator('#file').setInputFiles({name:'fixture.csv',mimeType:'text/csv',buffer:Buffer.from('Session ID,Conversation URL,Assignee,Conversation Status,Team,Email\nS1,https://example.test/chat,নীলা,Closed,Support,synthetic@example.test\nBAD,missing,Demo,Closed,Support,\nOPEN,https://example.test/open,Demo,Open,Support,\nTARGET,https://example.test/dup,Demo,Closed,Support,')});
 await page.getByText('1 eligible closed chats · 1 excluded by status · 1 invalid rows · 1 known duplicates').waitFor();
 assert.equal(await page.getByText('synthetic@example.test').count(),0);
 await page.getByRole('button',{name:'Import 1 chat'}).click();
 await page.getByText('1 added · 1 duplicates skipped · 1 excluded · 1 invalid').waitFor();
 await page.getByRole('button',{name:'Assign reviews'}).click();
 await page.locator('#reviewer').selectOption('u');
 await page.getByRole('button',{name:'Assign reviews',exact:true}).last().click();
 await page.getByText('1 reviews assigned').waitFor();
 await page.getByRole('button',{name:'Review queue',exact:true}).click();
 await page.getByLabel('Session ID or staff').fill('S1');
 const row=page.getByRole('row').filter({hasText:'S1'});
 assert.equal(await row.getByRole('link',{name:/Open original/}).getAttribute('rel'),'noopener noreferrer');
 await row.getByRole('button',{name:'Start review'}).click();
 await page.locator('[name=r0][value=pass]').check();
 await page.locator('[name=r1][value=partial]').check();
 await page.locator('#e1').fill('Time 10:02: shomossha thik hoyni.');
 await page.locator('#concern').fill('Technical');
 await page.locator('#outcome').selectOption('Resolved');
 await page.locator('#feedback').fill('পরের বার যাচাই করুন।');
 assert.equal(await page.locator('#score').innerText(),'80.0%');
 page.removeAllListeners('dialog');
 page.once('dialog',async dialog=>{assert.match(dialog.message(),/Discard this unfinished review/);await dialog.dismiss();});
 await page.getByRole('button',{name:'Overview',exact:true}).click();
 assert.equal(await page.locator('#score').innerText(),'80.0%');
 page.on('dialog',d=>d.accept());
 await page.setViewportSize({width:600,height:850});await fits(page);await shot(page,'after-review-form');
 await page.setViewportSize({width:1280,height:850});
 await page.getByRole('button',{name:'Submit for approval'}).click();
 await page.getByText('Submitted · 80%').waitFor();
 assert.equal(actions.filter(a=>a==='review').length,1);
 await row.getByRole('button',{name:'View review'}).click();
 await page.getByRole('dialog').getByText('পরের বার যাচাই করুন।').waitFor();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 assert.deepEqual(errors,[]);
});
test('report filtering and export keep random averages separate from targeted scores',async t=>{
 const {page}=await setup(t);
 await signIn(page);
 await page.getByText('94.0%',{exact:true}).first().waitFor();
 await page.getByText('30.0%',{exact:true}).first().waitFor();
 await page.getByRole('button',{name:'QA reports'}).click();
 await page.getByText('Advanced filters',{exact:true}).click();
 await page.getByLabel('Sample type').selectOption('Targeted');
 await page.getByLabel('Minimum score').fill('40');
 await page.getByText('No matching evaluations.',{exact:false}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Export filtered CSV'}).isDisabled(),true);
 await page.getByLabel('Minimum score').fill('20');
 await page.getByRole('button',{name:'View review'}).click();
 await page.getByRole('dialog').getByText('সমস্যা ঠিক হয়েছে · shomossha thik hoyeche').waitFor();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Export filtered CSV'}).click();
 assert.equal((await download).suggestedFilename(),'service-quality-reviews.csv');
});
test('dashboard and QA Reports place automatic approvals in the approved count and filter',async t=>{
 const data=fixture(),[approved,critical]=data.reviews;
 approved.approvedBy='System – Auto Approved';
 Object.assign(critical,{score:100,state:'Submitted',approvedAt:''});
 const {page}=await setup(t,{data});
 await signIn(page);
 assert.equal(await page.getByRole('button',{name:/Awaiting approval/}).locator('.metric').innerText(),'1');
 await page.getByRole('button',{name:'QA reports'}).click();
 for(const label of ['Approved evaluations','Awaiting approval']){
  assert.equal(await page.locator('.statusPanels .kpi').filter({hasText:label}).locator('.metric').innerText(),'1');
 }
 await page.getByLabel('Status',{exact:true}).selectOption('Submitted');
 assert.equal(await page.locator('#reportData tbody tr').count(),1);
 await page.locator('#reportData').getByRole('cell',{name:'TARGET',exact:true}).waitFor();
 await page.getByLabel('Status',{exact:true}).selectOption('Approved');
 assert.equal(await page.locator('#reportData tbody tr').count(),1);
 await page.locator('#reportData').getByRole('cell',{name:'RANDOM',exact:true}).waitFor();
 await page.getByRole('button',{name:'View review'}).click();
 const dialog=page.getByRole('dialog');
 await dialog.getByText(/System – Auto Approved/).waitFor();
 assert.equal(await dialog.getByRole('button',{name:'Approve',exact:true}).count(),0);
});
test('reviewer sees assigned work and role-appropriate actions',async t=>{
 const {page,errors}=await setup(t,{u:reviewer});
 await signIn(page,'reviewer');
 await page.getByText('My pending reviews').waitFor();
 await page.getByText('Your submitted reviews will appear here.').waitFor();
 await page.getByRole('button',{name:'Continue pending reviews'}).click();
 await page.getByText('OTHER',{exact:true}).waitFor();
 assert.equal(await page.getByText('PENDING',{exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Settings'}).count(),0);
 await page.getByRole('button',{name:'QA reports'}).click();
 assert.equal(await page.getByRole('button',{name:'Export filtered CSV'}).count(),0);
 assert.deepEqual(errors,[]);
});
test('administrator sees the new key once and settings validate username input',async t=>{
 const {page,actions}=await setup(t);
 await signIn(page);
 await page.getByRole('button',{name:'Settings'}).click();
 await page.getByLabel('Search users').fill('reviewer');
 await page.getByRole('cell',{name:'Demo Reviewer',exact:true}).waitFor();
 assert.equal(await page.getByRole('cell',{name:'Demo Administrator',exact:true}).count(),0);
 await page.getByLabel('Display name').fill('নতুন Reviewer');
 await page.getByLabel('Username',{exact:true}).fill('new-reviewer');
 await page.getByRole('button',{name:'Create user and generate key'}).click();
 await page.getByRole('dialog').getByText(/Username new-reviewer/).waitFor();
 assert.equal(await page.getByLabel('New access key').inputValue(),'b'.repeat(64));
 await page.getByRole('button',{name:'Copy key',exact:true}).click();
 await page.getByText(/Key (copied|selected)/).waitFor();
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await page.locator('#generated').waitFor({state:'detached'});
 assert.equal(actions.filter(a=>a==='addUser').length,1);
});
test('Apps Script-hosted frontend can use the native RPC bridge',async t=>{
 assert.equal(fs.readFileSync(path.join(root,'index.html'),'utf8'),fs.readFileSync(path.join(root,'apps-script','Index.html'),'utf8'));
 const page=await browser.newPage();
 t.after(()=>page.close());
 await page.addInitScript(({data,username,key})=>{
  window.google={script:{run:{
   withSuccessHandler(success){return {withFailureHandler(failure){return {rpc(req){
    const token='b'.repeat(64);
    if(req.action==='login'&&req.username===username&&req.key===key){success({ok:true,result:{sessionToken:token,workspace:data}});return;}
    if(req.action==='load'&&req.sessionToken===token){success({ok:true,result:data});return;}
    failure('Unexpected RPC request');
   }};}};}
  }}};
 },{data:fixture(),username:admin.username,key:fixtureKey});
 await page.route(endpoint,route=>route.abort());
 await page.goto(base+cssUrl);
 await signIn(page);
 await page.getByText('Approved random QA').waitFor();
 await page.reload();
 await page.getByText('Approved random QA').waitFor();
});
test('capture V1 comparison images', {skip:!capture||!process.env.QA_BASELINE_REF},async t=>{
 const {page,errors}=await setup(t,{legacy:true});
 await shot(page,'before-login-desktop');
 await signIn(page,'admin',true);
 await shot(page,'before-overview-desktop');
 assert.deepEqual(errors,[]);
});

const workspaceRubric={version:'V1',criteria:JSON.parse(vm.runInContext('JSON.stringify(DEFAULT)',scoring))};
async function navigate(page,tab){
 if((await page.viewportSize()).width<=850)await page.getByRole('button',{name:'Toggle navigation'}).click();
 await page.getByRole('button',{name:tab,exact:true}).click();
 await page.getByRole('heading',{name:tab,exact:true}).waitFor();
}
async function startReview(page,id){
 await navigate(page,'Review queue');
 await page.getByRole('row').filter({hasText:id}).getByRole('button',{name:'Start review'}).click();
 await page.locator('#scoreform').waitFor();
}
const setRating=(page,i,value)=>page.locator('label.ratingChoice.'+value).filter({has:page.locator('input[name=r'+i+']')}).click();
async function enterOutcome(page){
 await page.locator('#concern').fill('Billing support');
 await page.locator('#outcome').selectOption('Resolved');
 await page.locator('#feedback').fill('Confirm the next step with the customer.');
}
test('evaluation matches backend scoring, preserves evidence, and submits once with a critical flag',async t=>{
 const data=fixture();
 data.rubric={version:'V1',criteria:workspaceRubric.criteria.slice(0,4)};
 const {page,requests,errors}=await setup(t,{data,failure:true});
 await signIn(page);await startReview(page,'PENDING');
 assert.equal(await page.locator('.ratingChoice input:checked').count(),0);
 const first=page.locator('#criterion0');
 await first.getByText('5 pts',{exact:true}).first().waitFor();
 await first.getByText('2.5 pts',{exact:true}).waitFor();
 await setRating(page,0,'partial');
 await page.locator('#criterionMessage0').getByText('Add a reason',{exact:false}).waitFor();
 await page.locator('#e0').fill('09:15 · Confirmed the issue.');
 await setRating(page,0,'pass');
 assert.equal(await page.locator('#e0').inputValue(),'09:15 · Confirmed the issue.');
 await setRating(page,0,'partial');
 await setRating(page,1,'fail');await page.locator('#e1').fill('09:17 · Missed escalation.');
 await setRating(page,2,'na');await page.locator('#e2').fill('No account verification was needed.');
 await setRating(page,3,'pass');
 await page.getByText('4 of 4 completed · 4 rated',{exact:true}).waitFor();
 await enterOutcome(page);
 await page.locator('#critical').check();
 await page.getByRole('button',{name:'Submit for approval'}).click();
 await page.getByText('Document the critical failure.').waitFor();
 assert.equal(requests.filter(r=>r.action==='review').length,0);
 await page.locator('#criticalEvidence').fill('09:17 · Escalation SOP exception.');
 await page.getByText('✓ Ready to submit').waitFor();
 const displayed=await page.locator('#score').innerText();
 await page.evaluate(()=>{
  const form=document.querySelector('#scoreform');
  form.dispatchEvent(new Event('submit',{cancelable:true}));
  form.dispatchEvent(new Event('submit',{cancelable:true}));
 });
 await page.locator('#notice').getByText(/Submitted ·/).waitFor();
 const [review]=requests.filter(r=>r.action==='review');
 assert.equal(requests.filter(r=>r.action==='review').length,1);
 assert.equal(review.data.critical,true);
 assert.match(review.data.criticalEvidence,/SOP/);
 assert.equal(displayed,scoring.calculate_(data.rubric.criteria,review.data.ratings).score.toFixed(1)+'%');
 const stored=await page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage)));
 assert.doesNotMatch(stored,RegExp(fixtureKey+'|draft:'));
 assert.equal(await page.evaluate(()=>localStorage.length),0);
 assert.deepEqual(errors,[]);
 await navigate(page,'QA reports');
 await page.locator('tr').filter({hasText:'PENDING'}).getByRole('button',{name:'View review'}).click();
 await page.getByRole('dialog').getByText('Critical failure evidence',{exact:true}).waitFor();
 await page.locator('#decision').fill('Reviewed the evidence.');
 await page.getByRole('button',{name:'Approve',exact:true}).click();
 await page.locator('#notice').getByText('Review approved.').waitFor();
});
test('all N/A cannot submit and refresh and sign-out protect an unfinished evaluation',async t=>{
 const {page,actions}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await page.getByRole('button',{name:'Go to criterion 2'}).click();
 assert.equal(await page.evaluate(()=>document.activeElement.name),'r1');
 for(let i=0;i<2;i++){await setRating(page,i,'na');await page.locator('#e'+i).fill('Not applicable to this conversation.');}
 await enterOutcome(page);
 assert.equal(await page.locator('#score').innerText(),'—');
 await page.getByRole('button',{name:'Submit for approval'}).click();
 await page.locator('#formIssue').getByText('At least one criterion must apply.').waitFor();
 assert.equal(actions.includes('review'),false);
 page.removeAllListeners('dialog');
 const prompts=[];
 page.on('dialog',async d=>{prompts.push(d.message());await d.dismiss();});
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.getByText('Workspace updated.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 assert.deepEqual(prompts,['Discard this unfinished review?']);
 assert.equal(await page.locator('#e0').inputValue(),'Not applicable to this conversation.');
});
test('dashboard links preserve cohorts and queue filters track active criteria',async t=>{
 const {page}=await setup(t);
 await signIn(page);
 await page.getByLabel('Team',{exact:true}).selectOption('Support');
 await page.getByRole('button',{name:/Pending evaluations/}).click();
 await page.getByText('Dashboard cohort',{exact:true}).waitFor();
 await page.locator('#queueResult').getByText('1 of 4 assignments').waitFor();
 await page.getByText('Advanced filters',{exact:true}).click();
 await page.getByLabel('Sample type').selectOption('Targeted');
 await page.locator('#queueResult').getByText('0 of 4 assignments').waitFor();
 await page.getByRole('button',{name:'Clear filters'}).click();
 await page.locator('#queueResult').getByText('4 of 4 assignments').waitFor();
 await page.getByRole('button',{name:/^Approved/}).click();
 await page.locator('#queueResult').getByText('2 of 4 assignments').waitFor();
});
test('targeted assignment and eligible coaching follow-up use existing action contracts',async t=>{
 const data=fixture();
 data.conversations.push(chat('TARGET-NEW'),{...chat('LATER'),createdAt:'2026-12-07T11:00:00Z'});
 data.coaching=[{id:'c1',reviewId:'r0',staff:data.reviews[0].staff,team:'Support',issue:'Confirm the next step',action:'Practice callbacks',due:'2026-12-10',state:'Open',createdAt:'2026-12-07T10:00:00Z'}];
 data.reviews.push({...data.reviews[0],id:'later',conversationId:'LATER',score:96,createdAt:'2026-12-07T11:30:00Z'});
 const {page,requests}=await setup(t,{data});
 await signIn(page);await navigate(page,'Assign reviews');
 await page.getByLabel('Reviewer',{exact:true}).selectOption('qa');
 await page.getByText('Targeted sample',{exact:true}).click();
 assert.equal(await page.locator('#assign').isDisabled(),true);
 await page.locator('#targetSearch').fill('TARGET-NEW');
 await page.getByRole('checkbox',{name:/TARGET-NEW/}).check();
 await page.locator('#assign').click();
 await page.getByText('1 reviews assigned',{exact:true}).waitFor();
 const sample=requests.find(r=>r.action==='sample');
 assert.deepEqual(sample.data.ids,['TARGET-NEW']);assert.equal(sample.data.type,'Targeted');assert.equal(sample.data.reviewerId,'qa');
 await navigate(page,'Coaching');
 await page.getByRole('button',{name:'Record follow-up'}).click();
 const choices=await page.locator('#fu option').allTextContents();
 assert.deepEqual(choices,['Select a review','LATER · 96.0%']);
 await page.locator('#fu').selectOption('later');
 await page.locator('#comments').fill('Used the callback checklist.');
 await page.locator('#result').fill('Reviewed with supervisor.');
 await page.getByRole('button',{name:'Complete coaching'}).click();
 await page.getByText('Coaching completed.').waitFor();
 await page.getByText('+2.0 pts',{exact:true}).waitFor();
 assert.equal(requests.find(r=>r.action==='closeCoach').data.followupReviewId,'later');
});
test('rubric editing validates its live total and audit shows Colombo time',async t=>{
 const data=fixture();
 data.audit=[{at:now,actor:'u',action:'REVIEW_APPROVED',detail:'Checked evidence'}];
 const {page,requests}=await setup(t,{data});
 await signIn(page);await navigate(page,'Settings');
 await page.getByRole('button',{name:'Scoring rubric'}).click();
 await page.locator('#cw0').fill('55');
 await page.getByText('95 / 100 points',{exact:false}).waitFor();
 assert.equal(await page.locator('#publishRubric').isDisabled(),true);
 await page.locator('#cw1').fill('45');
 await page.locator('#publishRubric').click();
 await page.getByText('New rubric version saved.').waitFor();
 assert.deepEqual(requests.find(r=>r.action==='rubric').data.criteria.map(c=>c.weight),[55,45]);
 await page.getByRole('button',{name:'Audit activity'}).click();
 await page.getByText('Times are shown in Asia/Colombo (UTC+05:30).').waitFor();
 await page.getByRole('cell',{name:'Approved review'}).waitFor();
 await page.getByRole('cell',{name:/14:30/}).waitFor();
});
test('requested viewport widths keep dashboards, navigation, and rating controls usable',async t=>{
 const data=fixture();data.rubric=workspaceRubric;
 const {page,errors}=await setup(t,{data});
 await signIn(page);
 for(const width of [1920,1440,1024,768,390,320]){
  await page.setViewportSize({width,height:900});await fits(page);await topAligned(page);
  if(width===390){
   const toggle=page.getByRole('button',{name:'Toggle navigation'});
   await toggle.click();
   assert.equal(await page.evaluate(()=>document.activeElement?.dataset.tab),'Overview');
   await page.keyboard.press('Escape');
   assert.equal(await page.evaluate(()=>document.activeElement.id),'navToggle');
  }
  await startReview(page,'PENDING');await fits(page);await setRating(page,0,'pass');
  await page.getByText('1 of 9 completed · 1 rated',{exact:true}).waitFor();
  const sticky=await page.locator('.reviewSummary').evaluate(el=>getComputedStyle(el).position);
  assert.equal(sticky,width>850?'sticky':'static');
  await page.getByRole('button',{name:'Back to queue',exact:false}).click();
  await navigate(page,'Overview');
 }
 assert.deepEqual(errors,[]);
});

function visualData(){
 const data=fixture();
 data.rubric=workspaceRubric;
 const agents=['আরিফ · Arif','Maya Sen','Nila Das','Hasan Ali'];
 for(let i=0;i<13;i++){
  const date='2026-'+['09','10','11','12'][i%4]+'-12T09:00:00Z',staff=agents[i%agents.length],team=i<9?'Support':'Billing';
  const c={...chat('ICX-SAMPLE-'+(201+i),staff,team),createdAt:date,importedAt:date,firstResponse:(18+i*3)+' sec'};
  const q={id:'sample-q-'+i,conversationId:c.id,reviewerId:i%3===0?reviewer.id:admin.id,state:'Submitted',sampleType:i%5===0?'Targeted':'Random',createdAt:date};
  const ratings=data.rubric.criteria.map((criterion,index)=>({id:criterion.id,value:index===i%9?'partial':index===(i+2)%9&&i%3===0?'fail':'pass',evidence:'Synthetic note · Checked the handoff.'}));
  const calc=scoring.calculate_(data.rubric.criteria,ratings),state=i===0?'Returned':i===5?'Submitted':'Approved';
  data.conversations.push(c);data.queue.push(q);data.reviews.push({
   id:'sample-r-'+i,queueId:q.id,conversationId:c.id,reviewerId:q.reviewerId,staff,team,sampleType:q.sampleType,
   score:calc.score,state,ratings:JSON.stringify(calc.ratings),rubricVersion:'V1',critical:'no',createdAt:date,
   approvedAt:state==='Submitted'?'':date,approvedBy:state==='Submitted'?'':admin.id,
   approvalNote:state==='Returned'?'Add a redacted timestamp for the handoff.':'Evidence reviewed.',
   concern:'Account support',outcome:'Resolved',feedback:'Name the next step and confirm who owns it.',positive:'Clear summary of the issue.'
  });
  if(state==='Returned')data.queue.push({...q,id:q.id+'-return',state:'Pending'});
 }
 data.conversations.push(chat('ICX-OPEN-480','Maya Sen'),chat('ICX-OPEN-481','Hasan Ali','Billing'));
 data.conversations.find(c=>c.id==='PENDING').firstResponse='42 sec';
 const original=data.reviews.find(r=>r.id==='sample-r-1'),later=data.reviews.find(r=>r.id==='sample-r-9');
 data.conversations.find(c=>c.id===later.conversationId).createdAt='2026-10-11T13:00:00Z';
 data.coaching=[
  {id:'demo-coach-a',reviewId:original.id,staff:original.staff,team:original.team,issue:'Explain the next step clearly.',action:'Rehearse the escalation handoff.',expected:'Confirm timing and ownership.',due:'2026-12-10',state:'Open',createdAt:'2026-12-07T12:00:00Z'},
  {id:'demo-coach-b',reviewId:original.id,followupReviewId:later.id,staff:original.staff,team:original.team,issue:'Summarize the concern before escalating.',action:'Practice a one-sentence issue summary.',supervisorComments:'Applied the handoff checklist.',result:'Supervisor completed the follow-up.',due:'2026-10-15',state:'Closed',createdAt:'2026-10-10T12:00:00Z'}
 ];
 data.audit=[{at:now,actor:'u',action:'REVIEW_APPROVED',detail:'Checked synthetic evidence.'},{at:now,actor:'u',action:'ASSIGN',detail:'Random sample'}];
 return data;
}
async function captureFull(page,name){
 await fits(page);
 await page.evaluate(()=>window.scrollTo(0,0));
 await page.screenshot({path:path.join(visualCapture,name+'.png'),fullPage:true,animations:'disabled'});
}
test('capture all V1.2 screens in synthetic desktop and mobile sessions',{skip:!visualCapture},async t=>{
 for(const [device,width,height] of [['desktop',1440,960],['mobile',390,844]]){
  const data=visualData(), {page,errors}=await setup(t,{data});
  await page.setViewportSize({width,height});
  const shot=name=>captureFull(page,device+'-'+name);
  await shot('01-login');
  await signIn(page);await shot('02-admin-dashboard');
  await navigate(page,'Review queue');await shot('04-review-queue');
  await page.getByRole('row').filter({hasText:'PENDING'}).getByRole('button',{name:'Start review'}).click();
  await page.getByText('Evaluation · V1').waitFor();await shot('05-evaluation-form');
  await setRating(page,0,'pass');await setRating(page,1,'partial');await page.locator('#e1').fill('09:15 · Incomplete confirmation.');
  await setRating(page,2,'fail');await setRating(page,3,'na');await page.locator('#e3').fill('Not applicable to this conversation.');
  await shot('06-selected-ratings');
  await page.locator('#e2').fill('09:17 · Correct the reference information.');
  for(let i=4;i<9;i++)await setRating(page,i,'pass');
  await enterOutcome(page);
  await page.locator('#positive').fill('Clear and professional tone.');
  await page.locator('#critical').check();
  await page.locator('#criticalEvidence').fill('09:20 · Record the SOP exception.');
  await page.getByText('✓ Ready to submit').waitFor();
  await shot('07-completed-evaluation');
  await navigate(page,'QA reports');await shot('08-qa-reports');
  await page.locator('#reportData [data-id="r0"]').click();
  await page.getByRole('dialog').getByText('Criterion breakdown').waitFor();
  await shot('09-review-details');
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await navigate(page,'Import chats');
  await page.locator('#file').setInputFiles({name:'synthetic-icx.csv',mimeType:'text/csv',buffer:Buffer.from('Session ID,Conversation URL,Assignee,Conversation Status,Team\nICX-SYN-639,https://example.test/chat/639,Maya Sen,Closed,Support\nICX-SYN-640,https://example.test/chat/640,Hasan Ali,Open,Billing\nICX-SYN-641,missing,Demo,Closed,Support')});
  await page.getByRole('heading',{name:'Validation results'}).waitFor();
  await shot('10-import-chats');
  await navigate(page,'Assign reviews');
  await page.getByLabel('Reviewer',{exact:true}).selectOption('qa');
  await shot('11-assign-reviews');
  await navigate(page,'Coaching');await shot('12-coaching');
  await navigate(page,'Settings');await shot('13-settings');
  await page.getByRole('button',{name:'Scoring rubric'}).click();await shot('14-scoring-rubric');
  await page.getByRole('button',{name:'Audit activity'}).click();await shot('15-audit-activity');
  const qa=await setup(t,{u:reviewer,data:visualData()});
  await qa.page.setViewportSize({width,height});await signIn(qa.page,'reviewer');
  await qa.page.getByText('Returns requiring attention').waitFor();
  await captureFull(qa.page,device+'-03-reviewer-dashboard');
  const state={...fixture(),conversations:[],queue:[],reviews:[],coaching:[],audit:[]};
  const blank=await setup(t,{data:state});
  await blank.page.setViewportSize({width,height});await signIn(blank.page);
  await captureFull(blank.page,device+'-16-empty-overview');
  await navigate(blank.page,'Coaching');await captureFull(blank.page,device+'-17-empty-coaching');
  await navigate(blank.page,'Assign reviews');await captureFull(blank.page,device+'-18-empty-assignment');
  assert.deepEqual([...errors,...qa.errors,...blank.errors],[]);
 }
});

const sessionStorageKey='service-quality:1.2.1:session';
const draftCount=page=>page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.includes(':draft:')).length);
async function hardReload(page){
 const cdp=await page.context().newCDPSession(page);
 try{await cdp.send('Page.reload',{ignoreCache:true});}
 finally{await cdp.detach();}
}
async function waitForValue(page,selector,value){
 await page.waitForFunction(({selector,value})=>document.querySelector(selector)?.value===value,{selector,value});
}
test('administrator hard reload restores sidebar, report filters, open report, and settings section without a sign-in flash',async t=>{
 const {page,requests,errors}=await setup(t,{failure:true});
 await page.addInitScript(()=>{
  window.signInWasShown=false;
  new MutationObserver(()=>{if(document.querySelector('#login'))window.signInWasShown=true;}).observe(document,{childList:true,subtree:true});
 });
 await signIn(page);
 await page.getByRole('button',{name:'Toggle navigation'}).click();
 await navigate(page,'QA reports');
 await page.getByLabel('Session ID, staff or reviewer').fill('TARGET');
 await page.getByLabel('Status',{exact:true}).selectOption('Approved');
 await page.getByText('Advanced filters',{exact:true}).click();
 await page.getByLabel('Sample type',{exact:true}).selectOption('Targeted');
 await page.getByRole('button',{name:'View review',exact:true}).click();
 await page.getByRole('dialog').getByText('Criterion breakdown').waitFor();
 const loaded=page.waitForEvent('domcontentloaded');
 await hardReload(page);await loaded;
 await page.getByRole('dialog').getByText('Criterion breakdown').waitFor();
 assert.equal(await page.evaluate(()=>window.signInWasShown),false);
 assert.equal(await page.locator('.shell.compact').count(),1);
 assert.equal(await page.getByLabel('Session ID, staff or reviewer').inputValue(),'TARGET');
 assert.equal(await page.getByLabel('Status',{exact:true}).inputValue(),'Approved');
 assert.equal(await page.getByLabel('Sample type',{exact:true}).inputValue(),'Targeted');
 await page.getByRole('button',{name:'Close',exact:true}).click();
 await navigate(page,'Settings');
 await page.getByRole('button',{name:'Audit activity',exact:true}).click();
 await page.reload();
 await page.getByText('Times are shown in Asia/Colombo (UTC+05:30).').waitFor();
 const snapshot=await page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage)));
 assert.doesNotMatch(snapshot,RegExp(fixtureKey));assert.equal(await page.evaluate(()=>localStorage.length),0);
 assert.equal(requests.filter(r=>r.action==='login').length,1);
 assert.ok(requests.slice(1).every(r=>r.sessionToken&&!Object.hasOwn(r,'key')));
 assert.deepEqual(errors,[]);
});
test('mobile reviewer restores a redacted evaluation across refresh and hard refresh',async t=>{
 const data=fixture();data.rubric=workspaceRubric;
 const {page,requests,errors}=await setup(t,{u:reviewer,data,context:{viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2}});
 await signIn(page,'reviewer');
 await startReview(page,'OTHER');
 await page.locator('#draftConsent').check();
 await setRating(page,0,'pass');
 await page.locator('[data-evidence="0"]').click();
 await page.locator('#e0').fill('Timestamp 09:12 · Professional greeting.');
 await setRating(page,1,'partial');await page.locator('#e1').fill('09:13 · Clarification delayed.');
 await setRating(page,2,'fail');await page.locator('#e2').fill('09:15 · Incorrect policy guidance.');
 await setRating(page,3,'na');await page.locator('#e3').fill('Resolution was outside the assigned workflow.');
 await enterOutcome(page);
 await page.locator('#positive').fill('Clear tone.');
 await page.locator('#improvement').fill('Check the policy first.');
 await page.locator('#critical').check();await page.locator('#criticalEvidence').fill('09:16 · Confirm the policy exception.');
 await page.getByText('Draft saved in this tab.',{exact:true}).waitFor();
 const score=await page.locator('#score').innerText(),progress=await page.locator('#progress').innerText();
 await page.evaluate(()=>window.scrollTo(0,1100));
 await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('service-quality:1.2.1:workspace')).scroll>=1000);
 await page.reload();
 await page.getByText('Draft restored.',{exact:true}).waitFor();
 await page.waitForFunction(()=>window.scrollY>=1000);
 const loaded=page.waitForEvent('domcontentloaded');
 await hardReload(page);await loaded;
 await page.getByText('Draft restored.',{exact:true}).waitFor();
 assert.equal(await page.locator('#score').innerText(),score);
 assert.equal(await page.locator('#progress').innerText(),progress);
 assert.equal(await page.locator('#e0').inputValue(),'Timestamp 09:12 · Professional greeting.');
 assert.equal(await page.locator('#e1').inputValue(),'09:13 · Clarification delayed.');
 assert.equal(await page.locator('#e2').inputValue(),'09:15 · Incorrect policy guidance.');
 assert.equal(await page.locator('#e3').inputValue(),'Resolution was outside the assigned workflow.');
 assert.equal(await page.locator('#concern').inputValue(),'Billing support');
 assert.equal(await page.locator('#outcome').inputValue(),'Resolved');
 assert.equal(await page.locator('#feedback').inputValue(),'Confirm the next step with the customer.');
 assert.equal(await page.locator('#positive').inputValue(),'Clear tone.');
 assert.equal(await page.locator('#improvement').inputValue(),'Check the policy first.');
 assert.equal(await page.locator('#critical').isChecked(),true);
 assert.equal(await page.locator('#criticalEvidence').inputValue(),'09:16 · Confirm the policy exception.');
 assert.equal(await page.locator('[name="r3"][value="na"]').isChecked(),true);
 assert.equal(requests.filter(r=>r.action==='review').length,0);
 assert.equal(await page.getByRole('button',{name:'Settings',exact:true}).count(),0);
 if(capture)await page.locator('.reviewSummary').screenshot({path:path.join(capture,'mobile-restored-draft.png')});
 await fits(page);
 assert.deepEqual(errors,[]);
});
test('draft storage omits unconfirmed text, apparent contact details, transcript lines and access keys',async t=>{
 const {page}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await setRating(page,0,'partial');await page.locator('#e0').fill('Redacted observation without confirmation.');
 let draft=await page.evaluate(()=>Object.entries(sessionStorage).find(([key])=>key.includes(':draft:'))[1]);
 assert.doesNotMatch(draft,/without confirmation/);
 await page.getByText(/Recovery unavailable for unconfirmed/).waitFor();
 await page.locator('#draftConsent').check();
 await page.locator('#e0').fill('09:15 · Confirmed workflow evidence.');
 await page.locator('#concern').fill('Contact details');
 await page.locator('#feedback').fill('Please contact customer-fixture@example.test or +94 77 123 4567.');
 await page.locator('#positive').fill('Customer: synthetic transcript line');
 await page.locator('#improvement').fill('Key '+fixtureKey);
 draft=await page.evaluate(()=>Object.entries(sessionStorage).find(([key])=>key.includes(':draft:'))[1]);
 assert.match(draft,/Confirmed workflow evidence/);
 assert.doesNotMatch(draft,RegExp('customer-fixture|123 4567|transcript line|'+fixtureKey));
 await page.getByRole('button',{name:/Back to queue/}).click();
 assert.equal(await draftCount(page),0);
});
test('temporary startup outage keeps the session and draft behind a retry screen',async t=>{
 const {page,requests,breakNext}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await page.locator('#draftConsent').check();await setRating(page,0,'partial');await page.locator('#e0').fill('Redacted evidence.');
 breakNext(3,'load');
 await page.reload();
 await page.getByRole('button',{name:'Retry connection'}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Sign in',exact:true}).count(),0);
 assert.ok(await page.evaluate(key=>sessionStorage.getItem(key),sessionStorageKey));
 assert.equal(await draftCount(page),1);
 assert.equal(requests.filter(r=>r.action==='load').length,3);
 await page.getByRole('button',{name:'Retry connection'}).click();
 await page.getByText('Draft restored.',{exact:true}).waitFor();
 assert.equal(await page.locator('#e0').inputValue(),'Redacted evidence.');
});
test('an ambiguous submit is not replayed and an already submitted draft is not restored',async t=>{
 const {page,requests,loseResponse}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await page.locator('#draftConsent').check();
 for(let i=0;i<2;i++)await setRating(page,i,'pass');
 await enterOutcome(page);loseResponse('review');
 await page.getByRole('button',{name:'Submit for approval',exact:true}).click();
 await page.getByText(/Could not connect/).waitFor();
 assert.equal(await draftCount(page),1);
 assert.equal(requests.filter(r=>r.action==='review').length,1);
 await page.reload();
 await page.getByText('That evaluation is no longer available for editing.').waitFor();
 assert.equal(await page.locator('#scoreform').count(),0);
 assert.equal(requests.filter(r=>r.action==='review').length,1);
 assert.equal(await draftCount(page),0);
});
test('reassignment and a new rubric version both prevent stale recovery',async t=>{
 const data=fixture();
 const {page}=await setup(t,{data});
 await signIn(page);await startReview(page,'PENDING');
 await page.locator('#draftConsent').check();await setRating(page,0,'partial');await page.locator('#e0').fill('Redacted stale evidence.');
 data.rubric={...rubric,version:'V-next'};
 await page.reload();await page.locator('#scoreform').waitFor();
 assert.equal(await page.getByText('Draft restored.',{exact:true}).count(),0);
 assert.equal(await page.locator('[name=r0]:checked').count(),0);
 assert.equal(await draftCount(page),0);
 await setRating(page,0,'pass');
 data.queue.find(q=>q.id==='q2').reviewerId=reviewer.id;
 await page.reload();
 await page.getByText('That evaluation is no longer available for editing.').waitFor();
 assert.equal(await page.locator('#scoreform').count(),0);
 assert.equal(await draftCount(page),0);
});
test('revoked tokens require sign-in and another account cannot recover the previous draft',async t=>{
 const {page,invalidate,useAccount}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await page.locator('#draftConsent').check();await setRating(page,0,'partial');await page.locator('#e0').fill('Admin-only redacted note.');
 invalidate();
 await page.reload();
 await page.getByText(/Your session expired or is no longer valid/).waitFor();
 assert.equal(await page.evaluate(key=>sessionStorage.getItem(key),sessionStorageKey),null);
 useAccount(reviewer);
 await signIn(page,'reviewer');
 assert.equal(await draftCount(page),0);
 await startReview(page,'OTHER');
 assert.equal(await page.locator('[name=r0]:checked').count(),0);
 assert.equal(await page.getByText(/Admin-only redacted note/).count(),0);
});
test('confirmed manual sign-out clears token, workspace and draft, and does not retry logout offline',async t=>{
 const {page,requests,breakNext}=await setup(t);
 await signIn(page);await startReview(page,'PENDING');
 await page.locator('#draftConsent').check();await setRating(page,0,'pass');
 breakNext(1,'logout');
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByText('Sign-out could not be confirmed. Try again when connected.').waitFor();
 assert.equal(requests.filter(r=>r.action==='logout').length,1);
 assert.equal(await draftCount(page),1);
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(key=>key.startsWith('service-quality:')).length),0);
 await page.reload();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 assert.equal(requests.filter(r=>r.action==='logout').length,2);
});

test('blocked browser storage leaves sign-in and evaluation usable and reports recovery unavailable',async t=>{
 const {page}=await setup(t);
 await page.addInitScript(()=>{
  const write=Storage.prototype.setItem;
  Storage.prototype.setItem=function(name,value){
   if(name.startsWith('service-quality:'))throw new DOMException('Storage blocked','SecurityError');
   return write.call(this,name,value);
  };
 });
 await page.reload();await signIn(page);
 await page.getByText('Browser storage is unavailable. Refreshing this tab will require sign-in.').waitFor();
 await startReview(page,'PENDING');
 await setRating(page,0,'pass');
 await page.getByText('Draft recovery unavailable in this tab.',{exact:true}).waitFor();
 assert.equal(await page.locator('#score').innerText(),'100.0%');
 assert.equal(await draftCount(page),0);
});

test('native ICX CSV previews all row categories and imports only supported metadata',async t=>{
 const {page,requests}=await setup(t);
 await signIn(page);
 await navigate(page,'Import chats');
 const header='session_id,conversation_link,workspace_name,bot_name,team_name,assignee_name,tag_names,conversation_status,created_at,assigned_at,first_response_time,closed_at,closed_by_name,close_role,csat_score,customer_name,customer_email,transcript';
 const url='https://example.test/Conversation/00017?source=ICX%2FExport&lang=en#Message';
 const first='2026-12-07 09:11:06.123';
 const data=['00017',url,'HQ','Bot A','Support','Demo Agent','"Help, ""Account"""','Closed','2026-12-07 09:10:00','2026-12-07 09:10:15',first,'2026-12-07 09:30:00','Demo Agent','Staff','5','Synthetic Customer','synthetic@example.test','"Sample transcript,\r\nnext line"'];
 const row=(id,staff='Demo Agent',status='Closed',link='https://example.test/chat/'+id)=>[id,link,'HQ','Bot A','Support',staff,'Help',status,'','','','','','','','','',''].join(',');
 const file='\uFEFF'+[header,data.join(','),row('00018','Other Agent','Resolved'),row('00017'),row('TARGET'),row('NO-OWNER',''),row('UNASSIGNED','Unassigned'),row('ACTIVE','Demo Agent','Open'),row('BAD','Demo Agent','Closed','invalid'),'short,malformed'].join('\r\n');
 await page.locator('#file').setInputFiles({name:'native-icx.csv',mimeType:'text/csv',buffer:Buffer.from(file)});
 await page.getByText('9 total rows · 2 unassigned chats · 2 staff covered by eligible chats').waitFor();
 await page.getByText('2 eligible closed chats · 1 excluded by status · 2 invalid rows · 2 known duplicates').waitFor();
 await page.getByText('Staff coverage (2)',{exact:true}).click();
 await page.getByRole('table').last().getByRole('row').filter({hasText:'Other Agent'}).getByRole('cell',{name:'1',exact:true}).waitFor();
 assert.equal(requests.filter(r=>r.action==='import').length,0);
 await page.getByRole('button',{name:'Import 2 chats',exact:true}).click();
 await page.getByText('2 added · 2 duplicates skipped · 1 excluded · 2 invalid · 2 unassigned').waitFor();
 const rows=requests.find(r=>r.action==='import').data.rows;
 assert.deepEqual(rows[0],{id:'00017',url,workspace:'HQ',bot:'Bot A',team:'Support',assignee:'Demo Agent',tags:'Help, "Account"',status:'Closed',createdAt:'2026-12-07 09:10:00',assignedAt:'2026-12-07 09:10:15',firstResponse:first,closedAt:'2026-12-07 09:30:00',closedBy:'Demo Agent',closeRole:'Staff',csat:'5'});
 assert.doesNotMatch(JSON.stringify(rows),/Synthetic Customer|synthetic@example|Sample transcript|next line/);
});
test('native TSV supports more than 500 eligible rows in ordered batches and excludes empty imports',async t=>{
 const {page,requests}=await setup(t);
 await signIn(page);
 await navigate(page,'Import chats');
 const header='session_id\tconversation_link\tassignee_name\tconversation_status\ttranscript';
 const ignored='Synthetic text '.repeat(400);
 const rows=Array.from({length:1001},(_,i)=>['ICX-'+String(i).padStart(5,'0'),'https://example.test/chat/'+i,'Synthetic Staff','Completed',ignored].join('\t'));
 const buffer=Buffer.from([header,...rows].join('\n'));
 assert.ok(buffer.length>5e6);
 await page.locator('#file').setInputFiles({name:'large-icx.tsv',mimeType:'text/tab-separated-values',buffer});
 await page.getByText('1001 total rows · 0 unassigned chats · 1 staff covered by eligible chats').waitFor();
 await page.getByRole('button',{name:'Import 1001 chats'}).click();
 await page.getByText('1001 added · 0 duplicates skipped · 0 excluded · 0 invalid').waitFor();
 const batches=requests.filter(r=>r.action==='import').map(r=>r.data.rows);
 assert.deepEqual(batches.map(rows=>rows.length),[500,500,1]);
 assert.equal(batches[0][0].id,'ICX-00000');
 assert.equal(batches[2][0].id,'ICX-01000');
 assert.ok(batches.flat().every(row=>!Object.hasOwn(row,'transcript')));
 await page.locator('#file').setInputFiles({name:'none.tsv',mimeType:'text/tab-separated-values',buffer:Buffer.from(header+'\nICX-X\thttps://example.test/chat/x\t\tClosed\t')});
 await page.getByText('1 total rows · 1 unassigned chats · 0 staff covered by eligible chats').waitFor();
 assert.equal(await page.locator('#commit').count(),0);
});
test('first-response timestamps, durations and ambiguous values keep their exported timezone or units',async t=>{
 const data=fixture();
 const c=data.conversations.find(row=>row.id==='PENDING');
 c.createdAt='2026-12-07 09:00:00';
 c.assignedAt='2026-12-07T09:01:00+02:00';
 c.firstResponse='2026-12-07 09:01:34';
 const {page}=await setup(t,{data});
 await signIn(page);
 await startReview(page,'PENDING');
 await page.getByText('First response timestamp (as exported)',{exact:true}).waitFor();
 await page.getByText('2026-12-07 09:01:34',{exact:true}).waitFor();
 await page.getByText('Chat started (as exported)',{exact:true}).waitFor();
 await page.getByText('2026-12-07 09:00:00',{exact:true}).waitFor();
 await page.getByText('Assigned (Colombo)',{exact:true}).waitFor();
 c.firstResponse='1m 20s';
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.getByText('First response duration',{exact:true}).waitFor();
 await page.getByText('1m 20s',{exact:true}).waitFor();
 c.firstResponse='00:01:20';
 await page.getByRole('button',{name:'Refresh',exact:true}).click();
 await page.getByText('First response (as exported)',{exact:true}).waitFor();
 await page.getByText('00:01:20',{exact:true}).waitFor();
});

test('ICX assignment workspace resizes, preserves drafts, and switches conversations without reusing frames',async t=>{
 const data=fixture();data.rubric=workspaceRubric;
 const first='https://cs003.icxglobal.ai/conversation/OTHER', second='https://cs003.icxglobal.ai/conversation/SECOND';
 data.conversations.find(row=>row.id==='OTHER').url=first;
 data.conversations.push({...chat('SECOND'),url:second});
 data.queue.push({...data.queue[3],id:'private',reviewerId:admin.id});
 data.queue.push({id:'q4',conversationId:'SECOND',reviewerId:reviewer.id,state:'Pending',sampleType:'Random',createdAt:now});
 const {page,requests,errors}=await setup(t,{u:reviewer,data,context:{viewport:{width:1440,height:900}}});
 const authorizedRequests=[];
 let unavailable=false;
 await page.context().route('https://cs003.icxglobal.ai/conversation/**',async route=>{
  authorizedRequests.push(route.request().url());
  const title=route.request().url()===first?'ICX fixture OTHER':'ICX fixture SECOND';
  const body=unavailable?'<h1>ICX session expired</h1>':'<main style="min-height:1600px"><h1>'+title+'</h1><p>Test-only marker</p></main>';
  await route.fulfill({contentType:'text/html',body});
 });
 await signIn(page,'reviewer');
 assert.equal(await page.locator('.shell.compact').count(),0);
 await startReview(page,'OTHER');
 assert.equal(await page.locator('.shell.compact').count(),1);
 assert.equal(await page.getByRole('button',{name:'Previous review'}).isDisabled(),true);
 const qa=page.getByRole('region',{name:'QA evaluation',exact:true});
 const transcript=page.getByRole('region',{name:'Conversation preview',exact:true});
 const separator=page.getByRole('separator',{name:'Resize evaluation and conversation'});
 const frame=page.frameLocator('iframe[title="Assigned ICX conversation"]');
 await frame.getByRole('heading',{name:'ICX fixture OTHER'}).waitFor();
 const help=transcript.getByText('If the chat is unavailable',{exact:false});
 assert.equal(await help.isVisible(),false);
 await transcript.getByText('ICX help',{exact:true}).click();
 assert.equal(await help.isVisible(),true);
 await transcript.getByText('ICX help',{exact:true}).click();
 await page.getByRole('button',{name:'Full screen',exact:true}).click();
 await page.getByRole('button',{name:'Exit full screen',exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>document.fullscreenElement?.tagName),'MAIN');
 await page.getByRole('button',{name:'Exit full screen',exact:true}).click();
 await page.getByRole('button',{name:'Full screen',exact:true}).waitFor();
 const original=page.getByRole('link',{name:/Open original chat/});
 assert.equal(await original.getAttribute('rel'),'noopener noreferrer');
 const popupPromise=page.waitForEvent('popup');
 await original.click();
 const popup=await popupPromise;
 await popup.getByRole('heading',{name:'ICX fixture OTHER'}).waitFor();
 await popup.close();
 assert.equal(await separator.getAttribute('aria-valuenow'),'35');
 await separator.focus();await page.keyboard.press('ArrowRight');
 assert.equal(await separator.getAttribute('aria-valuenow'),'38');
 const bounds=await separator.boundingBox();
 await page.mouse.move(bounds.x+bounds.width/2,bounds.y+50);
 await page.mouse.down();await page.mouse.move(bounds.x+100,bounds.y+50,{steps:4});await page.mouse.up();
 const preferredRatio=await separator.getAttribute('aria-valuenow');
 assert.ok(Number(preferredRatio)>38);
 await frame.locator('main').evaluate(element=>element.ownerDocument.defaultView.scrollTo(0,220));
 const transcriptScroll=await frame.locator('main').evaluate(element=>element.ownerDocument.defaultView.scrollY);
 assert.ok(transcriptScroll>0);
 assert.equal(await qa.evaluate(element=>element.scrollTop),0);
 await qa.evaluate(element=>element.scrollTop=180);
 assert.ok(await qa.evaluate(element=>element.scrollTop)>0);
 assert.equal(await frame.locator('main').evaluate(element=>element.ownerDocument.defaultView.scrollY),transcriptScroll);
 await page.getByRole('button',{name:'Expand conversation'}).click();
 assert.equal(await qa.isVisible(),false);
 await page.getByRole('button',{name:'Expand evaluation'}).click();
 assert.equal(await transcript.isVisible(),false);
 await page.getByRole('button',{name:'Split view'}).click();
 await page.getByRole('button',{name:'Toggle navigation'}).click();
 assert.equal(await page.locator('.shell.compact').count(),0);
 await qa.evaluate(element=>element.scrollTop=0);
 await page.getByText('Score details and draft settings').click();
 await page.locator('#draftConsent').check();
 await setRating(page,0,'pass');await setRating(page,1,'partial');
 await page.locator('#e1').fill('09:12 · Clarification could be more direct.');
 const provisional=await page.locator('#score').innerText();
 await page.getByRole('button',{name:'Expand evaluation'}).click();
 const qaScrollBefore=await qa.evaluate(element=>element.scrollTop);
 await page.reload();
 await page.getByText('Draft restored.',{exact:true}).waitFor();
 assert.equal(await page.locator('#score').innerText(),provisional);
 assert.equal(await page.getByRole('button',{name:'Expand evaluation'}).getAttribute('aria-pressed'),'true');
 assert.equal(await transcript.isVisible(),false);
 assert.equal(await qa.evaluate(element=>element.scrollTop),qaScrollBefore);
 await page.getByRole('button',{name:'Split view'}).click();
 assert.equal(await separator.getAttribute('aria-valuenow'),preferredRatio);
 assert.equal(await page.locator('.shell.compact').count(),1);
 assert.equal(await page.locator('#e1').inputValue(),'09:12 · Clarification could be more direct.');
 assert.equal(requests.filter(req=>req.action==='login').length,1);
 assert.equal(requests.filter(req=>req.action==='review').length,0);
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(Object.entries(sessionStorage))),/Test-only marker/);
 await frame.locator('main').evaluate(element=>element.ownerDocument.defaultView.scrollTo(0,0));
 await qa.evaluate(element=>element.scrollTop=0);
 await page.evaluate(()=>window.scrollTo(0,0));
 await shot(page,'v13-desktop-split');
 await page.getByRole('button',{name:'Expand conversation'}).click();
 await shot(page,'v13-desktop-expanded');
 await page.getByRole('button',{name:'Split view'}).click();
 await page.setViewportSize({width:390,height:844});
 await fits(page);
 assert.equal(await separator.isVisible(),false);
 assert.equal(await qa.isVisible(),true);
 assert.equal(await transcript.isVisible(),true);
 if(capture)await page.screenshot({path:path.join(capture,'v13-mobile.png'),fullPage:true});
 assert.deepEqual(errors,[]);
 unavailable=true;
 await transcript.getByRole('button',{name:'Reload conversation'}).click();
 await frame.getByRole('heading',{name:'ICX session expired'}).waitFor();
 assert.equal(await page.locator('#e1').inputValue(),'09:12 · Clarification could be more direct.');
 unavailable=false;
 await transcript.getByRole('button',{name:'Reload conversation'}).click();
 await frame.getByRole('heading',{name:'ICX fixture OTHER'}).waitFor();
 await page.setViewportSize({width:1440,height:900});
 await page.getByRole('button',{name:'Next review'}).click();
 await frame.getByRole('heading',{name:'ICX fixture SECOND'}).waitFor();
 assert.equal(await frame.getByRole('heading',{name:'ICX fixture OTHER'}).count(),0);
 assert.equal(await page.locator('#e1').inputValue(),'');
 assert.equal(authorizedRequests.at(-1),second);
 assert.equal(await page.getByRole('button',{name:'Next review'}).isDisabled(),true);
 await page.getByRole('button',{name:'Previous review'}).click();
 await frame.getByRole('heading',{name:'ICX fixture OTHER'}).waitFor();
 assert.equal(await page.locator('#e1').inputValue(),'09:12 · Clarification could be more direct.');
 await page.locator('#feedback').fill('Sensitive unconfirmed text');
 await page.locator('#scoreform summary').click();
 await page.locator('#draftConsent').uncheck();
 page.removeAllListeners('dialog');
 page.once('dialog',async dialog=>{
  assert.match(dialog.message(),/Some unsaved draft content cannot be restored/);
  await dialog.dismiss();
 });
 await page.getByRole('button',{name:'Next review'}).click();
 assert.equal(await page.locator('#feedback').inputValue(),'Sensitive unconfirmed text');
 await frame.getByRole('heading',{name:'ICX fixture OTHER'}).waitFor();
 page.on('dialog',dialog=>dialog.accept());
 await page.getByRole('button',{name:'Back to queue'}).click();
 assert.equal(await page.locator('iframe[title="Assigned ICX conversation"]').count(),0);
 assert.equal(await page.locator('.shell.compact').count(),0);
 assert.equal(requests.filter(req=>req.action==='review').length,0);
 assert.deepEqual(errors,[]);
});

test('evaluation spans the available width at five zoom levels with either sidebar state',async t=>{
 const viewport={width:1920,height:1080};
 const zoomLevels=[.8,.9,1,1.1,1.25];
 // Ordinary CI covers the equivalent layout viewports. The release audit also drives native Chrome zoom.
 const nativeZoom=process.env.QA_NATIVE_ZOOM==='1';
 const releaseBrowser=nativeZoom?await chromium.launchPersistentContext('',{
  executablePath:process.env.CHROMIUM_PATH,headless:true,viewport
 }):null;
 try{
  const settings=releaseBrowser?.pages()[0];
  if(settings)await settings.goto('chrome://settings/appearance');
  const cases=workspaceBaseline?[
   {file:'before',appPath:'/workspace-baseline/'},{file:'after',appPath:cssUrl}
  ]:[{file:'after',appPath:cssUrl}];
  for(const {file,appPath} of cases){
   if(settings)await settings.evaluate(()=>chrome.settingsPrivate.setDefaultZoom(1));
   const data=fixture();data.rubric=workspaceRubric;
   data.conversations.find(row=>row.id==='OTHER').url='https://cs003.icxglobal.ai/conversation/WIDTH-TEST';
   const suppliedPage=await releaseBrowser?.newPage();
   const {page,errors}=await setup(t,{u:reviewer,data,context:{viewport},suppliedPage,appPath});
   await page.route('https://cs003.icxglobal.ai/conversation/WIDTH-TEST',route=>route.fulfill({
    contentType:'text/html',body:'<h2>Conversation preview fixture</h2><p>No customer data is used in this layout test.</p>'
   }));
   await signIn(page,'reviewer');
   assert.equal(await page.locator('main').evaluate(main=>getComputedStyle(main).maxWidth),'1660px');
   await startReview(page,'OTHER');
   await page.frameLocator('iframe[title="Assigned ICX conversation"]').getByRole('heading',{name:'Conversation preview fixture'}).waitFor();
   const toggle=page.getByRole('button',{name:'Toggle navigation'});
   const measure=()=>page.evaluate(()=>{
    const bounds=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
    const sidebar=document.querySelector('aside');
    const edge=document.fullscreenElement||getComputedStyle(sidebar).display==='none'?0:sidebar.getBoundingClientRect().right;
    const viewport=document.documentElement.clientWidth;
    return {
     edge,viewport,overflow:document.documentElement.scrollWidth-viewport,
     staff:bounds('.workspace-staff'),controls:bounds('.workspace-controls'),split:bounds('.workspace-split'),
     qa:bounds('.workspace-qa'),chat:bounds('.workspace-chat')
    };
   });
   const verifyWidth=layout=>{
    assert.ok(layout.overflow<=1,'Outer document overflows horizontally');
    for(const rect of [layout.staff,layout.controls,layout.split]){
     assert.ok(rect.left-layout.edge>=8&&rect.left-layout.edge<=12,'Left edge gutter outside 8–12 CSS px');
     assert.ok(layout.viewport-rect.right>=8&&layout.viewport-rect.right<=12,'Right edge gutter outside 8–12 CSS px');
    }
   };
   for(const zoom of zoomLevels){
    const width=Math.round(viewport.width/zoom);
    if(settings){
     assert.equal(await settings.evaluate(z=>chrome.settingsPrivate.setDefaultZoom(z),zoom),true);
     await page.waitForFunction(({zoom,width})=>Math.abs(devicePixelRatio-zoom)<.01&&Math.abs(innerWidth-width)<=1,{zoom,width});
    }else await page.setViewportSize({width,height:Math.round(viewport.height/zoom)});
    for(const sidebar of ['collapsed','expanded']){
     assert.equal(await toggle.getAttribute('aria-expanded'),String(sidebar==='expanded'));
     const layout=await measure();
     if(file==='before'){
      assert.ok(layout.split.left-layout.edge>12);
      assert.ok(layout.viewport-layout.split.right>12);
     }else{
      verifyWidth(layout);
      assert.ok(Math.abs(layout.qa.width/(layout.qa.width+layout.chat.width)-.35)<.001);
      assert.ok(Math.abs(layout.qa.left-layout.split.left)<=1);
      assert.ok(Math.abs(layout.chat.right-layout.split.right)<=1);
     }
     if(capture&&(zoom===.8||zoom===1)){
      await page.evaluate(()=>window.scrollTo(0,0));
      await shot(page,'v131-'+file+'-'+Math.round(zoom*100)+'-'+sidebar);
     }
     await toggle.click();
    }
   }
   if(file==='after'){
    await page.getByRole('button',{name:'Expand evaluation'}).click();
    let layout=await measure();
    verifyWidth(layout);
    assert.equal(layout.qa.width,layout.split.width);
    await page.getByRole('button',{name:'Expand conversation'}).click();
    layout=await measure();
    verifyWidth(layout);
    assert.equal(layout.chat.width,layout.split.width);
    await page.getByRole('button',{name:'Split view'}).click();
    await page.getByRole('button',{name:'Full screen',exact:true}).click();
    await page.getByRole('button',{name:'Exit full screen',exact:true}).waitFor();
    verifyWidth(await measure());
    await page.getByRole('button',{name:'Exit full screen',exact:true}).click();
    await page.getByRole('button',{name:'Full screen',exact:true}).waitFor();
    if(settings){
     assert.equal(await settings.evaluate(()=>chrome.settingsPrivate.setDefaultZoom(1)),true);
     await page.waitForFunction(()=>devicePixelRatio===1);
    }
    await page.setViewportSize({width:390,height:844});
    layout=await measure();
    verifyWidth(layout);
    assert.ok(layout.qa.bottom<=layout.chat.top,'Mobile panes should stack');
    assert.equal(await page.getByRole('separator').isVisible(),false);
    assert.deepEqual(errors,[]);
   }
   await page.close();
  }
 }finally{await releaseBrowser?.close();}
});

test('Chromium honors both iframe framing headers and isolates an allowed cross-origin frame',async t=>{
 const secondary=http.createServer((req,res)=>{
  if(req.url==='/csp')res.setHeader('Content-Security-Policy',"frame-ancestors 'none'");
  if(req.url==='/xfo')res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Type','text/html');res.end('<h1>Synthetic conversation fixture</h1>');
 });
 await new Promise(resolve=>secondary.listen(0,'127.0.0.1',resolve));
 t.after(()=>secondary.close());
 const page=await browser.newPage();t.after(()=>page.close());
 await page.goto(base+cssUrl);
 const origin='http://127.0.0.1:'+secondary.address().port;
 for(const route of ['allow','csp','xfo']){
  await page.evaluate(url=>{
   window.syntheticFrameLoaded=false;
   document.querySelector('#probeFrame')?.remove();
   const frame=document.createElement('iframe');frame.id='probeFrame';frame.src=url;
   frame.onload=()=>{window.syntheticFrameLoaded=true;};
   document.body.append(frame);
  },origin+'/'+route);
  await page.waitForFunction(()=>window.syntheticFrameLoaded);
  assert.equal(await page.evaluate(()=>document.querySelector('#probeFrame').contentDocument),null);
  const child=page.frames().find(frame=>frame.parentFrame());
  assert.ok(child);
  assert.equal((await child.getByRole('heading',{name:'Synthetic conversation fixture'}).count())===1,route==='allow');
 }
});
