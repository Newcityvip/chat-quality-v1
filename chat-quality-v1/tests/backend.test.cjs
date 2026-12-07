const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{test}=require('node:test');
function app(){
 const store=new Map(),props=new Map();let logged;let clock=Date.now();class TestDate extends Date{constructor(...args){super(...(args.length?args:[++clock]));}}
 function sheet(){const cells=[];return {getLastRow:()=>cells.length,getMaxRows:()=>1000,insertRowsAfter(){},setFrozenRows(){},getRange(row,col,count,width){return {setNumberFormat(){return this},getValues(){return Array.from({length:count},(_,i)=>Array.from({length:width},(_,j)=>cells[row-1+i]?.[col-1+j]??''))},setValues(v){v.forEach((r,i)=>{cells[row-1+i]??=[];r.forEach((x,j)=>cells[row-1+i][col-1+j]=x);});}}},getDataRange(){return {getValues:()=>cells.length?cells.map(r=>r.slice()):[['']]}}};}
 const ss={getId:()=> 'test',getSheetByName:n=>store.get(n),insertSheet:n=>{const s=sheet();store.set(n,s);return s;}};
 const ctx=vm.createContext({Date:TestDate,SpreadsheetApp:{getActiveSpreadsheet:()=>ss,openById:()=>ss,flush(){}},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},Utilities:{getUuid:()=>crypto.randomUUID(),computeDigest:(a,s)=>Array.from(crypto.createHash('sha256').update(s).digest()),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'}},LockService:{getScriptLock:()=>({waitLock(){},hasLock:()=>true,releaseLock(){}})},console:{log:s=>logged=s}});
 vm.runInContext(fs.readFileSync('apps-script/Code.gs','utf8'),ctx);ctx.setupDatabase_();const admin=logged.split(' ').at(-1);
 function call(key,action,data){return JSON.parse(JSON.stringify(ctx.rpc({key,action,data})));}
 function ok(key,action,data){const r=call(key,action,data);assert.equal(r.ok,true,r.error);return r.result;}
 function fail(key,action,data){assert.equal(call(key,action,data).ok,false);}
 return {admin,ok,fail,ctx,store};
}
const chat=(id,assignee='Agent A')=>({id,assignee,status:'Closed',team:'Support',url:'https://example.test/chat/'+id});
test('end-to-end import, sample, review, approval, coaching and permissions',()=>{
 const {admin,ok,fail}=app();fail('x','load');const a=ok(admin,'load');assert.equal(a.users.length,1);assert.equal(a.users[0].keyHash,undefined);
 const r1=ok(admin,'addUser',{name:'Reviewer One',role:'reviewer'}).key,r2=ok(admin,'addUser',{name:'Reviewer Two',role:'reviewer'}).key;
 const uid=ok(r1,'load').user.id;fail(r1,'addUser',{name:'Unauthorized',role:'admin'});fail(r1,'import',{rows:[chat('x')]});
 assert.deepEqual(ok(admin,'import',{rows:[chat('s1'),chat('s2'),chat('s3','Agent B'),chat('s1')]}),{added:3,skipped:1});
 fail(admin,'import',{rows:[{...chat('bad'),url:'javascript:alert(1)'}]});fail(admin,'import',{rows:[{...chat('open'),status:'Open'}]});
 assert.equal(ok(admin,'sample',{reviewerId:uid,type:'Targeted',count:1,ids:['s1']}).assigned,1);
 assert.equal(ok(r2,'load').conversations.length,0);const d=ok(r1,'load');assert.equal(d.conversations.length,1);assert.equal(d.users.length,0);
 const q=d.queue[0],rub=d.rubric;const ratings=rub.criteria.map((c,i)=>({id:c.id,value:i===0?'na':i===1?'partial':'pass',evidence:i<2?'Timestamp / reason':''}));
 const payload={queueId:q.id,version:rub.version,ratings,concern:'Technical',outcome:'Resolved',feedback:'Follow up on understanding.'};
 fail(r2,'review',payload);fail(r1,'review',{...payload,ratings:ratings.map(x=>({...x,evidence:''}))});fail(r1,'review',{...payload,critical:true});
 const result=ok(r1,'review',payload);assert.equal(result.score,92.1);fail(r1,'review',payload);fail(r1,'approve',{id:result.id,approve:true,note:'Accepted'});
 ok(admin,'approve',{id:result.id,approve:true,note:'Evidence verified'});
 ok(admin,'coach',{reviewId:result.id,issue:'Understanding',action:'Practice active listening',due:'2026-12-15'});
 const c=ok(admin,'load').coaching[0];fail(admin,'closeCoach',{id:c.id,followupReviewId:result.id,result:'Same review'});
 const f=ok(admin,'sample',{reviewerId:uid,type:'Targeted',count:1,ids:['s2']});assert.equal(f.assigned,1);
 const next=ok(r1,'load').queue.find(q=>q.state==='Pending');
 const rr=ok(r1,'review',{...payload,queueId:next.id,ratings:ratings.map(x=>({...x,value:'pass'}))});
 ok(admin,'approve',{id:rr.id,approve:true,note:'Follow-up verified'});
 ok(admin,'closeCoach',{id:c.id,followupReviewId:rr.id,result:'Improved active listening'});assert.equal(ok(admin,'load').coaching[0].state,'Closed');
 assert.equal(ok(admin,'load').reviews.filter(r=>r.state==='Approved').length,2);
 ok(admin,'userAccess',{id:uid,mode:'disable'});fail(r1,'load');
});
test('rubric validation, versioning, balanced sample, returned review requeue',()=>{
 const {admin,ok,fail}=app(),d=ok(admin,'load'),r=ok(admin,'addUser',{name:'QA',role:'reviewer'}).key,uid=ok(r,'load').user.id;
 fail(admin,'rubric',{criteria:[{id:'x',name:'X',weight:10},{id:'y',name:'Y',weight:20}]});
 const criteria=[{id:'x',name:'Quality',weight:70},{id:'y',name:'Clarity',weight:30}];
 const v=ok(admin,'rubric',{criteria}).version;assert.notEqual(v,d.rubric.version);
 ok(admin,'import',{rows:[chat('1','A'),chat('2','A'),chat('3','B')]});
 ok(admin,'sample',{reviewerId:uid,type:'Random',count:2});
 const q=ok(r,'load');assert.equal(new Set(q.conversations.map(c=>c.assignee)).size,2);
 const input={queueId:q.queue[0].id,version:v,ratings:criteria.map(c=>({id:c.id,value:'pass'})),concern:'General',outcome:'Resolved',feedback:'Good'};
 fail(r,'review',{...input,version:'V1'});const x=ok(r,'review',input);assert.equal(x.score,100);
 ok(admin,'approve',{id:x.id,approve:false,note:'More evidence needed'});
 const pending=ok(r,'load').queue.filter(q=>q.state==='Pending');assert.equal(pending.length,2);
});
test('all N/A rejected; formula injection escaped',()=>{const {ctx}=app();assert.throws(()=>ctx.calculate_([{id:'a',name:'A',weight:100}],[{id:'a',value:'na',evidence:'missing'}]));assert.equal(ctx.safe_('=1+1'),"'=1+1");});
