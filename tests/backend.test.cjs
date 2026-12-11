const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{test}=require('node:test');
function app(){
 const log=[];
 const store=new Map(),props=new Map();let initialKey,activeSheet;let clock=Date.parse('2026-12-07T09:00:00Z');class TestDate extends Date{constructor(...args){super(...(args.length?args:[clock+=100]));}static now(){return clock;}}
 function sheet(){const cells=[];return {cells,getLastColumn:()=>Math.max(0,...cells.map(r=>r.length)),getMaxColumns:()=>26,getLastRow:()=>cells.length,getMaxRows:()=>1000,insertRowsAfter(){},setFrozenRows(){},getRange(row,col,count,width){return {setNumberFormat(){return this},getValues(){return Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>cells[row-1+i]?.[col-1+j]??''))},setValues(v){v.forEach((r,i)=>{cells[row-1+i]??=[];r.forEach((x,j)=>cells[row-1+i][col-1+j]=x);});}}},getDataRange(){return {getValues:()=>cells.length?cells.map(r=>r.slice()):[['']]}}};}
 const ss={getId:()=> 'test',getSheetByName:n=>store.get(n),insertSheet:n=>{const s=sheet();store.set(n,s);return s;}};
 activeSheet=ss;
 const htmlCalls=[];
 const htmlOutput={setTitle(...args){htmlCalls.push(['title',...args]);return this;},addMetaTag(...args){htmlCalls.push(['meta',...args]);return this;}};
 const ctx=vm.createContext({Date:TestDate,SpreadsheetApp:{getActiveSpreadsheet:()=>activeSheet,openById:()=>ss,flush(){},getUi:()=>({showModalDialog(html){initialKey=html.match(/value="([a-f0-9]{64})"/)[1];}})},HtmlService:{createHtmlOutput:s=>s,createHtmlOutputFromFile(name){htmlCalls.push(['file',name]);return htmlOutput;}},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>props.set(k,v),getProperties:()=>Object.fromEntries(props),deleteProperty:k=>props.delete(k)})},Utilities:{getUuid:()=>crypto.randomUUID(),computeDigest:(a,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},LockService:{getScriptLock:()=>({waitLock(){},hasLock:()=>true,releaseLock(){}})},console:{log:s=>log.push(s)}});
 vm.runInContext(fs.readFileSync('apps-script/Code.gs','utf8'),ctx);ctx.setupDatabase();const admin=initialKey, names=new Map([[admin,'admin']]);
 function invoke(request){return JSON.parse(JSON.stringify(ctx.rpc(request)));}
 function call(key,action,data){return invoke({key,username:names.get(key)||'invalid',action,data});}
 function ok(key,action,data){
  if(action==='addUser')data={username:data.name.toLowerCase().replaceAll(' ','-'),...data};
  const r=call(key,action,data);assert.equal(r.ok,true,r.error);
  if(action==='addUser')names.set(r.result.key,data.username);
  return r.result;
 }
 function fail(key,action,data){assert.equal(call(key,action,data).ok,false);}
 return {admin,ok,fail,ctx,store,props,invoke,log,names,htmlCalls,setActiveSheet:value=>{activeSheet=value;},advance:milliseconds=>{clock+=milliseconds;}};
}
const chat=(id,assignee='Agent A')=>({id,assignee,status:'Closed',team:'Support',createdAt:'2026-12-07T08:00:00Z',url:'https://example.test/chat/'+id});
test('new Excellent reviews auto-approve without a critical failure and preserve older records',()=>{
 const {admin,ok,fail,ctx,store}=app();
 const reviewer=ok(admin,'addUser',{name:'Approval QA',role:'reviewer'}).key;
 const reviewerId=ok(reviewer,'load').user.id;
 const version=ok(admin,'rubric',{criteria:[{id:'a',name:'A',weight:60},{id:'b',name:'B',weight:20},{id:'c',name:'C',weight:20}]}).version;
 ok(admin,'import',{rows:['excellent','critical','good','needs','coaching'].map(id=>chat(id))});
 ok(admin,'sample',{reviewerId,type:'Random',count:5});
 ctx.append_('Reviews',{id:'legacy-submitted',score:100,state:'Submitted'});
 ctx.append_('Reviews',{id:'legacy-approved',score:100,state:'Approved',approvedAt:'2026-01-01T00:00:00Z',approvedBy:'previous-admin'});
 const existing=store.get('Reviews').cells.slice(1,3).map(row=>row.slice());
 const queue=ok(reviewer,'load').queue;
 const submit=(id,a,b,critical=false)=>({
  queueId:queue.find(q=>q.conversationId===id).id,version,critical,criticalEvidence:'Policy exception',
  ratings:[{id:'a',value:a,evidence:'Checked'},{id:'b',value:b,evidence:'Checked'},{id:'c',value:'pass'}],
  concern:'General',outcome:'Resolved',feedback:'Evidence verified'
 });
 const payload=submit('excellent','pass','partial');
 fail(admin,'review',payload);
 const approved=ok(reviewer,'review',payload);
 assert.equal(approved.score,90);
 assert.equal(approved.state,'Approved');
 fail(reviewer,'review',payload);
 const pending=[
  ok(reviewer,'review',submit('critical','pass','pass',true)),
  ok(reviewer,'review',{...submit('good','pass','fail'),state:'Approved',score:100}),
  ok(reviewer,'review',submit('needs','partial','pass')),
  ok(reviewer,'review',submit('coaching','partial','fail'))
 ];
 assert.deepEqual(pending.map(r=>r.score),[100,80,70,50]);
 const {reviews,audit}=ok(admin,'load');
 const record=reviews.find(r=>r.id===approved.id);
 assert.equal(record.approvedAt,record.createdAt);
 assert.equal(record.approvedBy,'System – Auto Approved');
 assert.deepEqual(audit.filter(a=>a.target===record.id&&a.action==='REVIEW_APPROVED').map(a=>a.actor),[record.approvedBy]);
 for(const {id,state} of pending){
  assert.equal(state,'Submitted');
  const row=reviews.find(r=>r.id===id);
  assert.equal(row.approvedAt,'');
  assert.equal(row.approvedBy,'');
 }
 assert.deepEqual(store.get('Reviews').cells.slice(1,3),existing);
 assert.equal(ok(reviewer,'load').reviews.find(r=>r.id===record.id).state,'Approved');
 assert.match(ok(admin,'exportReviews',{ids:[record.id]}).csv,/"Approved","[^"]+","[^"]+"/);
 assert.match(ok(admin,'exportReviews',{ids:[pending[0].id]}).csv,/"Submitted","[^"]+",""/);
 const decision={approve:true,note:'Evidence verified'};
 fail(admin,'approve',{...decision,id:approved.id});
 fail(reviewer,'approve',{...decision,id:pending[0].id});
 ok(admin,'approve',{...decision,id:pending[0].id});
});
test('Apps Script score classification matches both frontends',()=>{
 const {ctx}=app();
 const backendBand=vm.runInContext('scoreBand_',ctx);
 for(const path of ['index.html','apps-script/Index.html']){
  const definition=fs.readFileSync(path,'utf8').match(/^const band=.*;$/m)[0];
  const band=vm.runInNewContext(definition+'band');
  for(let tenths=0;tenths<=1000;tenths++){
   const score=tenths/10;
   assert.equal(backendBand(score),band(score),path+' at '+score);
  }
 }
});
test('end-to-end import, sample, review, approval, coaching and permissions',()=>{
 const {admin,ok,fail,advance}=app();fail('x','load');const a=ok(admin,'load');assert.equal(a.users.length,1);assert.equal(a.users[0].keyHash,undefined);
 const r1=ok(admin,'addUser',{name:'Reviewer One',role:'reviewer'}).key,r2=ok(admin,'addUser',{name:'Reviewer Two',role:'reviewer'}).key;
 const uid=ok(r1,'load').user.id;fail(r1,'addUser',{name:'Unauthorized',role:'admin'});fail(r1,'import',{rows:[chat('x')]});
 assert.deepEqual(ok(admin,'import',{rows:[chat('s1'),{...chat('s2'),createdAt:'2026-12-07T09:00:30Z'},chat('s3','Agent B'),chat('s1')]}),{added:3,skipped:1});
 fail(admin,'import',{rows:[{...chat('bad'),url:'javascript:alert(1)'}]});fail(admin,'import',{rows:[{...chat('open'),status:'Open'}]});
 assert.equal(ok(admin,'sample',{reviewerId:uid,type:'Targeted',count:1,ids:['s1']}).assigned,1);
 assert.equal(ok(r2,'load').conversations.length,0);const d=ok(r1,'load');assert.equal(d.conversations.length,1);assert.equal(d.users.length,0);
 const q=d.queue[0],rub=d.rubric;const ratings=rub.criteria.map((c,i)=>({id:c.id,value:i===0?'na':i===1?'partial':'pass',evidence:i<2?'Timestamp / reason':''}));
 const payload={queueId:q.id,version:rub.version,ratings,concern:'Technical',outcome:'Resolved',feedback:'Follow up on understanding.'};
 fail(r2,'review',payload);fail(r1,'review',{...payload,ratings:ratings.map(x=>({...x,evidence:''}))});fail(r1,'review',{...payload,critical:true});
 const result=ok(r1,'review',{...payload,critical:true,criticalEvidence:'Policy check failed at 08:03',positive:'ভালো সেবা',improvement:'Verify before promising'});assert.equal(result.score,92.1);fail(r1,'review',payload);fail(r1,'approve',{id:result.id,approve:true,note:'Accepted'});
 ok(admin,'approve',{id:result.id,approve:true,note:'Evidence verified'});
 ok(admin,'coach',{reviewId:result.id,issue:'Understanding',action:'Practice active listening',due:'2026-12-15'});
 const c=ok(admin,'load').coaching[0];fail(admin,'closeCoach',{id:c.id,followupReviewId:result.id,result:'Same review'});
 advance(60000);
 const f=ok(admin,'sample',{reviewerId:uid,type:'Targeted',count:1,ids:['s2']});assert.equal(f.assigned,1);
 const next=ok(r1,'load').queue.find(q=>q.state==='Pending');
 const rr=ok(r1,'review',{...payload,queueId:next.id,ratings:ratings.map(x=>({...x,value:'pass'}))});
 assert.equal(rr.state,'Approved');
 ok(admin,'closeCoach',{id:c.id,followupReviewId:rr.id,result:'Improved active listening'});assert.equal(ok(admin,'load').coaching[0].state,'Closed');
 const final=ok(admin,'load');assert.equal(final.reviews.filter(r=>r.state==='Approved').length,2);
 assert.equal(final.reviews[0].critical,'yes');assert.equal(final.reviews[0].positive,'ভালো সেবা');
 ok(admin,'userAccess',{id:uid,mode:'disable'});fail(r1,'load');
 ok(admin,'userAccess',{id:uid,mode:'enable'});assert.equal(ok(r1,'load').user.id,uid);
});
test('rubric validation, versioning, balanced sample, returned review requeue',()=>{
 const {admin,ok,fail}=app(),d=ok(admin,'load'),r=ok(admin,'addUser',{name:'QA',role:'reviewer'}).key,uid=ok(r,'load').user.id;
 fail(admin,'rubric',{criteria:[{id:'x',name:'X',weight:10},{id:'y',name:'Y',weight:20}]});
 const criteria=[{id:'x',name:'Quality',weight:70},{id:'y',name:'Clarity',weight:30}];
 const v=ok(admin,'rubric',{criteria}).version;assert.notEqual(v,d.rubric.version);
 ok(admin,'import',{rows:[chat('1','A'),chat('2','A'),chat('3','B')]});
 ok(admin,'sample',{reviewerId:uid,type:'Random',count:2});
 const q=ok(r,'load');assert.equal(new Set(q.conversations.map(c=>c.assignee)).size,2);
 const input={queueId:q.queue[0].id,version:v,ratings:criteria.map(c=>({id:c.id,value:'pass'})),concern:'General',outcome:'Resolved',feedback:'Good',critical:true,criticalEvidence:'Policy exception'};
 fail(r,'review',{...input,version:'V1'});const x=ok(r,'review',input);assert.equal(x.score,100);
 ok(admin,'approve',{id:x.id,approve:false,note:'More evidence needed'});
 const pending=ok(r,'load').queue.filter(q=>q.state==='Pending');assert.equal(pending.length,2);
});
test('all N/A rejected; formula injection escaped',()=>{const {ctx}=app();assert.throws(()=>ctx.calculate_([{id:'a',name:'A',weight:100}],[{id:'a',value:'na',evidence:'missing'}]));assert.equal(ctx.safe_('=1+1'),"'=1+1");});

test('username and key binding, case-folding, inactive accounts, last administrator and rotation',()=>{
 const {admin,ok,invoke,fail,log,names}=app();
 assert.equal(log.length,0);
 const adminRow=ok(admin,'load').user;
 const hossain=ok(admin,'addUser',{name:'Hossain',username:'hossain',role:'reviewer'}).key;
 const reviewer=ok(hossain,'load').user;
 assert.equal(invoke({username:' ADMIN ',key:admin,action:'load'}).result.user.id,adminRow.id);
 assert.equal(invoke({username:'HOSSAIN',key:hossain,action:'load'}).result.user.id,reviewer.id);
 const invalid='Invalid username or access key.';
 for(const [username,key] of [['wrong',admin],['admin','a'.repeat(64)],['hossain',admin],['admin',hossain],[undefined,admin]]){
  assert.deepEqual(invoke({username,key,action:'load'}),{ok:false,error:invalid});
 }
 assert.equal(invoke({username:'admin',key:admin,action:'addUser',data:{name:'Duplicate',username:' HOSSAIN ',role:'admin'}}).error,'Username already exists');
 assert.match(invoke({username:'admin',key:admin,action:'userAccess',data:{id:adminRow.id,mode:'disable'}}).error,/at least one active administrator/);
 ok(admin,'userAccess',{id:reviewer.id,mode:'disable'});
 fail(hossain,'load');
 const rotated=ok(admin,'userAccess',{id:reviewer.id,mode:'rotate'}).key;
 assert.notEqual(rotated,hossain);
 names.set(rotated,'hossain');fail(rotated,'load');
 ok(admin,'userAccess',{id:reviewer.id,mode:'enable'});
 fail(hossain,'load');assert.equal(ok(rotated,'load').user.id,reviewer.id);
 assert.ok(!JSON.stringify(ok(admin,'load')).includes(rotated));
});
test('populated V1 schema migrates additively and repeatably; compatibility flag is temporary',()=>{
 const {admin,ok,ctx,store,props,invoke}=app();
 const hossain=ok(admin,'addUser',{name:'Hossain',username:'initial-user',role:'reviewer'}).key;
 const account=ok(hossain,'load').user;
 ok(admin,'addUser',{name:'HOSSAIN!',username:'initial-collision',role:'reviewer'});
 ok(admin,'import',{rows:[chat('legacy')]});
 ok(admin,'sample',{type:'Random',count:1,reviewerId:account.id});
 const snapshot=ok(hossain,'load'), review=ok(hossain,'review',{queueId:snapshot.queue[0].id,version:'V1',ratings:snapshot.rubric.criteria.map(c=>({id:c.id,value:'pass'})),concern:'General',outcome:'Resolved',feedback:'সঠিক',critical:true,criticalEvidence:'Policy exception'});
 ok(admin,'approve',{id:review.id,approve:true,note:'Verified'});
 ok(admin,'coach',{reviewId:review.id,issue:'Clarity',action:'Rehearse',due:'2026-12-15'});
 const widths={Users:5,Reviews:20,Coaching:12};
 for(const [name,width] of Object.entries(widths))for(const row of store.get(name).cells)row.length=width;
 const data=()=>Object.fromEntries([...store].map(([name,sheet])=>[name,sheet.cells.map(row=>row.slice(0,widths[name]??row.length))]));
 const before=data();
 assert.equal(ctx.preflightV11().usernamesToAssign,3);
 assert.deepEqual(data(),before);
 assert.equal(ctx.migrateV11().usernamesToAssign,3);
 assert.deepEqual(data(),before);
 assert.equal(store.get('Users').cells[4]?.[5],undefined);
 assert.equal(store.get('Users').cells[3][5],'hossain-2');
 assert.equal(invoke({username:'admin',key:admin,action:'load'}).ok,true);
 assert.equal(invoke({username:'hossain',key:hossain,action:'load'}).result.reviews[0].id,review.id);
 assert.equal(ctx.migrateV11().usernamesToAssign,0);
 assert.equal(ctx.preflightV11().columnsToAdd.length,0);
 assert.deepEqual(data(),before);
 assert.equal(invoke({key:admin,action:'load'}).ok,false);
 props.set('V11_LEGACY_KEY_ONLY','true');
 assert.equal(invoke({key:admin,action:'load'}).ok,true);
 assert.equal(invoke({key:admin,username:'wrong',action:'load'}).ok,false);
 props.delete('V11_LEGACY_KEY_ONLY');
 assert.equal(invoke({key:admin,action:'load'}).ok,false);
});
test('migration preflight detects unexpected headers and duplicates without updating cells',()=>{
 const {admin,ok,ctx,store}=app();
 assert.equal(ctx.preflightV11().usernamesToAssign,0);
 ok(admin,'addUser',{name:'One',role:'reviewer'});
 const cells=store.get('Users').cells;
 cells[2][5]='ADMIN';
 assert.throws(()=>ctx.migrateV11(),/duplicate username/);
 assert.equal(cells[2][5],'ADMIN');
 cells[2][5]='one';
 store.get('Reviews').cells[0][1]='unknown';
 assert.throws(()=>ctx.preflightV11(),/Unexpected schema: Reviews/);
});
test('results stay partitioned and CSV export uses server permissions and literal cells',()=>{
 const {admin,ok,fail,ctx}=app();
 const reviewer=ok(admin,'addUser',{name:'QA',role:'reviewer'}).key,uid=ok(reviewer,'load').user.id;
 const manager=ok(admin,'addUser',{name:'Boss',role:'manager'}).key;
 ok(admin,'import',{rows:[chat('random','Agent A'),chat('target','Agent B')]});
 ok(admin,'sample',{reviewerId:uid,type:'Targeted',count:1,ids:['target']});
 ok(admin,'sample',{reviewerId:uid,type:'Random',count:1});
 const db=ok(reviewer,'load');
 const ids={};
 for(const row of db.queue){
  const result=ok(reviewer,'review',{queueId:row.id,version:'V1',ratings:db.rubric.criteria.map(c=>({id:c.id,value:row.sampleType==='Random'?'pass':'fail',evidence:'Redacted evidence'})),concern:'Support',outcome:'Resolved',feedback:'Private coaching note'});ids[row.sampleType]=result.id;
 }
 const data=ok(admin,'load');
 assert.deepEqual(data.reviews.filter(r=>r.state==='Approved'&&r.sampleType==='Random').map(r=>r.score),[100]);
 assert.deepEqual(data.reviews.filter(r=>r.state==='Approved'&&r.sampleType==='Targeted'),[]);
 assert.equal(data.reviews.find(r=>r.id===ids.Targeted).score,0);
 fail(reviewer,'exportReviews',{ids:[ids.Random]});
 const csv=ok(manager,'exportReviews',{ids:[ids.Random,ids.Random,'bogus']}).csv;
 assert.equal(csv.split('\r\n').length,2);
 assert.match(csv,/"random"/);
 assert.doesNotMatch(csv,/Private coaching note|Redacted evidence|https:\/\/|target/);
 assert.equal(ctx.csvCell_(' \t=1+1'),'"\' \t=1+1"');
 assert.equal(ctx.csvCell_('A,"B"'),'"A,""B"""');
 assert.equal(ctx.safe_('\rfoo'),"'\rfoo");
});
test('coaching follow-up rejects chats predating the action and ambiguous timestamps',()=>{
 const {admin,ok,invoke,ctx}=app();
 ok(admin,'import',{rows:[chat('original'),chat('too-old'),{...chat('ambiguous'),createdAt:'07/12/2026 15:00'}]});
 const user=ok(admin,'load').user;
 function approveChat(id){
  ok(admin,'sample',{reviewerId:user.id,type:'Targeted',ids:[id],count:1});
  const db=ok(admin,'load');
  const review=ok(admin,'review',{queueId:db.queue.find(q=>q.state==='Pending').id,version:'V1',ratings:db.rubric.criteria.map(c=>({id:c.id,value:'pass'})),concern:'Support',outcome:'Resolved',feedback:'Outcome'});
  assert.equal(review.state,'Approved');
  return review.id;
 }
 const first=approveChat('original');
 ok(admin,'coach',{reviewId:first,issue:'Ownership',action:'Role-play handoff',due:'2026-12-15',expected:'Clear ownership'});
 const coaching=ok(admin,'load').coaching[0];
 for(const id of ['too-old','ambiguous']){
  const followupReviewId=approveChat(id);
  const result=invoke({username:'admin',key:admin,action:'closeCoach',data:{id:coaching.id,followupReviewId,result:'Done'}});
  assert.match(result.error,/start time after coaching/);
 }
 assert.equal(ok(admin,'load').coaching[0].state,'Open');
 assert.ok(Number.isFinite(ctx.chatTime_('2026-12-07 15:00:00+05:30')));
 assert.ok(Number.isNaN(ctx.chatTime_('2026-02-31T15:00:00Z')));
});

test('locked retries repair interrupted queue updates without duplicate reviews or requeues',()=>{
 const {admin,ok,invoke,store}=app();
 const reviewer=ok(admin,'addUser',{name:'Retry Reviewer',role:'reviewer'}).key;
 const data={reviewerId:ok(reviewer,'load').user.id,type:'Random',count:1};
 ok(admin,'import',{rows:[chat('retry')]});ok(admin,'sample',data);
 const workspace=ok(reviewer,'load'),q=workspace.queue[0];
 const payload={queueId:q.id,version:'V1',ratings:workspace.rubric.criteria.map(c=>({id:c.id,value:'pass'})),concern:'General',outcome:'Resolved',feedback:'Evidence checked',critical:true,criticalEvidence:'Policy exception'};
 const queue=store.get('Queue'),range=queue.getRange.bind(queue);
 function failNextQueueWrite(){
  queue.getRange=(...args)=>{
   queue.getRange=range;
   const cell=range(...args);
   cell.setValues=()=>{throw Error('Simulated interruption');};
   return cell;
  };
 }
 failNextQueueWrite();
 const submit=()=>invoke({username:'retry-reviewer',key:reviewer,action:'review',data:payload});
 assert.equal(submit().error,'Simulated interruption');
 assert.equal(submit().error,'Already reviewed');
 const after=ok(reviewer,'load');
 assert.equal(after.reviews.length,1);
 assert.equal(after.queue[0].state,'Submitted');
 failNextQueueWrite();
 const decide=()=>invoke({username:'admin',key:admin,action:'approve',data:{id:after.reviews[0].id,approve:false,note:'Add more context'}});
 assert.equal(decide().error,'Simulated interruption');
 assert.equal(decide().ok,true);
 assert.equal(decide().error,'Already decided');
 const final=ok(reviewer,'load');
 assert.equal(final.reviews.length,1);
 assert.equal(final.reviews[0].state,'Returned');
 assert.equal(countPending(final.queue),1);
 const next=final.queue.find(row=>row.state==='Pending');
 const resubmit=()=>invoke({username:'retry-reviewer',key:reviewer,action:'review',data:{...payload,queueId:next.id,critical:false}});
 failNextQueueWrite();
 assert.equal(resubmit().error,'Simulated interruption');
 assert.equal(resubmit().error,'Already reviewed');
 const recovered=ok(admin,'load'),automatic=recovered.reviews.find(row=>row.queueId===next.id);
 assert.equal(recovered.reviews.length,2);
 assert.equal(automatic.state,'Approved');
 assert.deepEqual(recovered.audit.filter(row=>row.target===automatic.id).map(row=>row.action),['REVIEW_APPROVED','REVIEW_SUBMITTED']);
 assert.equal(countPending(recovered.queue),0);
 function countPending(rows){return rows.filter(row=>row.state==='Pending').length;}
});
test('public RPC ignores claimed roles and cannot invoke editor migration',()=>{
 const {admin,ok,invoke}=app();
 const key=ok(admin,'addUser',{name:'Scope Test',role:'reviewer'}).key;
 for(const action of ['import','sample','approve','coach','closeCoach','userAccess','addUser','rubric','exportReviews']){
  assert.equal(invoke({username:'scope-test',key,role:'admin',action,data:{role:'admin'}}).error,'Permission denied',action);
 }
 for(const action of ['preflightV11','migrateV11','setupDatabase'])assert.equal(invoke({username:'admin',key:admin,action}).error,'Unknown action');
});

test('editor operations require the configured bound spreadsheet before reading or writing it',()=>{
 const {ctx,setActiveSheet,props,log}=app();
 for(const sheet of [null,{getId:()=> 'different-sheet'}]){
  setActiveSheet(sheet);
  for(const fn of ['preflightV11','migrateV11','setupDatabase'])assert.throws(()=>ctx[fn](),/configured private spreadsheet/);
 }
 assert.equal(props.get('DB_ID'),'test');
 assert.equal(log.length,0);
});
test('Apps Script hosted UI sets HtmlOutput viewport without an unsupported favicon',()=>{
 const {ctx,htmlCalls}=app();
 ctx.doGet();
 assert.deepEqual(htmlCalls,[
  ['file','Index'],['title','Service Quality | Quality Assurance & Coaching'],
  ['meta','viewport','width=device-width,initial-scale=1'],
 ]);
});

test('temporary key-only compatibility preserves the V1 Rotate / enable action',()=>{
 const {admin,ok,invoke,props}=app();
 const key=ok(admin,'addUser',{name:'Legacy Reviewer',role:'reviewer'}).key;
 const id=ok(key,'load').user.id;
 ok(admin,'userAccess',{id,mode:'disable'});
 const request={key:admin,action:'userAccess',data:{id,mode:'rotate'}};
 assert.equal(invoke(request).ok,false);
 props.set('V11_LEGACY_KEY_ONLY','true');
 const rotated=invoke(request).result.key;
 assert.equal(invoke({key:rotated,action:'load'}).result.user.id,id);
 assert.equal(invoke({username:'legacy-reviewer',key,action:'load'}).ok,false);
 props.delete('V11_LEGACY_KEY_ONLY');
 assert.equal(invoke({key:rotated,action:'load'}).ok,false);
 assert.equal(invoke({username:'legacy-reviewer',key:rotated,action:'load'}).result.user.id,id);
});

test('sessions use opaque tokens, retain no raw key, and enforce exact idle and absolute expiry',()=>{
 const {admin,props,invoke,advance,log,store}=app();
 const begin=()=>invoke({username:'admin',key:admin,action:'login'});
 const load=sessionToken=>invoke({sessionToken,action:'load'});
 const init=begin();
 assert.equal(init.ok,true);assert.equal(init.result.workspace.user.role,'admin');
 const token=init.result.sessionToken,entries=()=>[...props.entries()].filter(([key])=>key.startsWith('SQ_SESSION_'));
 assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(token,admin);
 assert.equal(entries().length,1);
 const stored=JSON.stringify(entries());
 assert.ok(!stored.includes(token)&&!stored.includes(admin));
 assert.ok(!stored.includes(store.get('Users').cells[1][3]));
 const hour=60*60*1000;
 advance(8*hour-1);assert.equal(load(token).ok,true);
 advance(8*hour);assert.equal(load(token).code,'AUTH_REQUIRED');
 const absolute=begin().result.sessionToken;
 for(let i=0;i<3;i++){advance(7*hour);assert.equal(load(absolute).ok,true);}
 advance(3*hour);assert.equal(load(absolute).code,'AUTH_REQUIRED');
 assert.equal(log.length,0);
});
test('session authorization is account-bound and responds to changes in roles and assignments',()=>{
 const {admin,ok,invoke,store}=app();
 const k1=ok(admin,'addUser',{name:'Reviewer One',role:'reviewer'}).key;
 const k2=ok(admin,'addUser',{name:'Reviewer Two',role:'reviewer'}).key;
 const one=invoke({key:k1,username:'REVIEWER-ONE',action:'login'}).result;
 const two=invoke({key:k2,username:'reviewer-two',action:'login'}).result;
 ok(admin,'import',{rows:[chat('only-one')]});
 ok(admin,'sample',{reviewerId:one.workspace.user.id,type:'Targeted',ids:['only-one'],count:1});
 assert.equal(invoke({sessionToken:one.sessionToken,action:'load'}).result.queue.length,1);
 const scoped=invoke({sessionToken:two.sessionToken,username:'admin',role:'admin',action:'load'}).result;
 assert.equal(scoped.user.role,'reviewer');assert.equal(scoped.queue.length,0);
 assert.equal(invoke({sessionToken:two.sessionToken,key:admin,action:'approve'}).error,'Permission denied');
 assert.equal(invoke({sessionToken:'invalid',username:'admin',key:admin,action:'load'}).code,'AUTH_REQUIRED');
 const u1=store.get('Users').cells.find(row=>row[0]===one.workspace.user.id);
 u1[2]='manager';
 assert.equal(invoke({sessionToken:one.sessionToken,action:'load'}).result.user.role,'manager');
 u1[2]='invalid';
 assert.equal(invoke({sessionToken:one.sessionToken,action:'load'}).code,'AUTH_REQUIRED');
});
test('logout revokes one session, while rotation or deactivation revokes all sessions for an account',()=>{
 const {admin,ok,invoke,props}=app();
 const reviewer=ok(admin,'addUser',{name:'QA Reviewer',role:'reviewer'}).key;
 const begin=(username,key)=>invoke({key,username,action:'login'}).result;
 const owner=begin('admin',admin).sessionToken;
 const r1=begin('qa-reviewer',reviewer),r2=begin('qa-reviewer',reviewer);
 const target=r1.workspace.user.id;
 const load=sessionToken=>invoke({sessionToken,action:'load'});
 assert.equal(invoke({sessionToken:r1.sessionToken,action:'logout'}).ok,true);
 assert.equal(load(r1.sessionToken).code,'AUTH_REQUIRED');
 assert.equal(load(r2.sessionToken).ok,true);
 const rotated=invoke({sessionToken:owner,action:'userAccess',data:{id:target,mode:'rotate'}}).result.key;
 assert.equal(load(r2.sessionToken).code,'AUTH_REQUIRED');
 assert.equal(invoke({key:reviewer,username:'qa-reviewer',action:'login'}).ok,false);
 const newSession=begin('qa-reviewer',rotated).sessionToken;
 const newSecondSession=begin('qa-reviewer',rotated).sessionToken;
 assert.equal(invoke({sessionToken:owner,action:'userAccess',data:{id:target,mode:'disable'}}).ok,true);
 assert.equal(load(newSession).code,'AUTH_REQUIRED');
 assert.equal(invoke({sessionToken:owner,action:'userAccess',data:{id:target,mode:'enable'}}).ok,true);
 assert.equal(load(newSecondSession).code,'AUTH_REQUIRED');
 assert.equal(load(owner).ok,true);
 assert.equal([...props.keys()].filter(key=>key.startsWith('SQ_SESSION_')).length,1);
});
test('backend-first rollout preserves old load requests and key-only callers cannot issue sessions',()=>{
 const {admin,invoke,props}=app();
 const keyOnly={key:admin};
 props.set('V11_LEGACY_KEY_ONLY','true');
 assert.equal(invoke({...keyOnly,action:'load'}).ok,true);
 assert.equal(invoke({...keyOnly,action:'login'}).ok,false);
 props.delete('V11_LEGACY_KEY_ONLY');
 assert.equal(invoke({...keyOnly,action:'load'}).ok,false);
 assert.equal(invoke({...keyOnly,username:'admin',action:'load'}).ok,true);
});
test('persisted session validation rejects direct access-key changes and prunes abandoned expired sessions',()=>{
 const {admin,invoke,advance,props,store,ctx}=app();
 const issue=()=>invoke({username:'admin',key:admin,action:'login'});
 const first=issue().result.sessionToken;
 advance(8*60*60*1000);
 const second=issue().result.sessionToken;
 assert.equal([...props.keys()].filter(name=>name.startsWith('SQ_SESSION_')).length,1);
 assert.equal(invoke({sessionToken:first,action:'load'}).code,'AUTH_REQUIRED');
 store.get('Users').cells[1][3]=ctx.hash_('different access key');
 assert.equal(invoke({sessionToken:second,action:'load'}).code,'AUTH_REQUIRED');
});
