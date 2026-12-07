const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {before,after,test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {execFileSync}=require('node:child_process');

const root=path.resolve(__dirname,'..');
const endpoint='https://script.google.com/macros/s/AKfycbwacxXI4iqZUqMteY2beRrttJX0drBewlAgxbS-ajUME76LVdEvobFl8mfI6AYh44TUYg/exec';
const capture=process.env.QA_SCREENSHOTS;
const fixtureKey='a'.repeat(64);
const cssUrl='/chat-quality-v1/';
let browser,server,base,baseline;
before(async()=>{
 if(capture){
  fs.mkdirSync(capture,{recursive:true});
  if(process.env.QA_BASELINE_REF)baseline=execFileSync('git',['show',process.env.QA_BASELINE_REF+':index.html'],{cwd:root});
 }
 server=http.createServer((req,res)=>{
  if(req.url==='/baseline/'&&baseline){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(baseline);return;}
  const file={ [cssUrl]:'index.html',[cssUrl+'favicon.svg']:'favicon.svg' }[req.url];
  if(!file){res.writeHead(404);res.end();return;}
  res.setHeader('Content-Type',file.endsWith('.svg')?'image/svg+xml':'text/html; charset=utf-8');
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
async function setup(t,{legacy=false,u=admin,failure=false,data=fixture()}={}){
 const page=await browser.newPage({viewport:{width:1280,height:850},acceptDownloads:true});
 t.after(()=>page.close());
 page.setDefaultTimeout(8000);
 const errors=[],actions=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
 const routeUrl=legacy?'https://script.google.com/macros/s/test/exec':endpoint;
 let failRefresh=false;
 await page.route(routeUrl,async route=>{
  const req=route.request().postDataJSON();
  actions.push(req.action);
  if(failRefresh){failRefresh=false;await route.abort();return;}
  let result={},ok=true,error;
  if(req.key!==fixtureKey||(!legacy&&req.username!==u.username)){
   ok=false;error='Invalid username or access key.';
  }else switch(req.action){
   case 'load':
    if(failure)await new Promise(resolve=>setTimeout(resolve,150));
    result=u===admin?data:{...data,user:u,users:[],reviews:[],coaching:[],queue:data.queue.filter(q=>q.reviewerId===u.id),conversations:data.conversations.filter(c=>data.queue.some(q=>q.reviewerId===u.id&&q.conversationId===c.id))};break;
   case 'import':data.conversations.push(...req.data.rows);result={added:req.data.rows.length,skipped:0};break;
   case 'sample':data.queue.push({id:'new',conversationId:'S1',reviewerId:u.id,state:'Pending',sampleType:req.data.type,createdAt:now});result={assigned:1};break;
   case 'review':{
    const q=data.queue.find(row=>row.id===req.data.queueId);
    assert.equal(q.state,'Pending');q.state='Submitted';
    data.reviews.push({id:'submitted',queueId:q.id,staff:'নীলা',team:'Support',conversationId:q.conversationId,reviewerId:u.id,sampleType:q.sampleType,state:'Submitted',critical:'no',score:80,ratings:JSON.stringify(req.data.ratings.map((rating,i)=>({...rubric.criteria[i],...rating}))),concern:req.data.concern,outcome:req.data.outcome,feedback:req.data.feedback,createdAt:now});
    result={score:80};break;
   }
   case 'addUser':assert.equal(req.data.username,'new-reviewer');data.users.push({id:'new-user',name:req.data.name,username:req.data.username,role:req.data.role,active:'yes'});result={key:'b'.repeat(64)};break;
   case 'exportReviews':assert.deepEqual(req.data.ids,['r1']);result={csv:'Staff,Score\r\n"Demo",30'};break;
   default:throw Error(req.action);
  }
  await route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({ok,result,error})});
 });
 await page.goto(base+(legacy?'/baseline/':cssUrl));
 return {page,actions,errors,breakNext:()=>{failRefresh=true;}};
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
test('login uses memory, displays errors and loading, and resolves favicon at Pages subpath',async t=>{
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
 await page.getByText(/Could not connect/).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Overview'}).count(),1);
 await page.getByRole('button',{name:'Sign out'}).click();
 assert.equal(await page.locator('#key').inputValue(),'');
 assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
 assert.deepEqual(actions,['load','load','load']);assert.deepEqual(errors,[]);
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
 await page.getByRole('button',{name:'Review queue'}).click();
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
 await page.getByRole('button',{name:'Review queue'}).click();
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
 await page.getByRole('dialog').getByText(/Username: new-reviewer/).waitFor();
 assert.equal(await page.getByLabel('New access key').inputValue(),'b'.repeat(64));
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
    if(req.username!==username||req.key!==key||req.action!=='load'){failure('Unexpected RPC request');return;}
    success({ok:true,result:data});
   }};}};}
  }}};
 },{data:fixture(),username:admin.username,key:fixtureKey});
 await page.route(endpoint,route=>route.abort());
 await page.goto(base+cssUrl);
 await signIn(page);
 await page.getByText('Approved random QA').waitFor();
});
test('capture V1 comparison images', {skip:!capture||!process.env.QA_BASELINE_REF},async t=>{
 const {page,errors}=await setup(t,{legacy:true});
 await shot(page,'before-login-desktop');
 await signIn(page,'admin',true);
 await shot(page,'before-overview-desktop');
 assert.deepEqual(errors,[]);
});
