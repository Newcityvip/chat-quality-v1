/** Service Quality V1.1 — private Sheet, authenticated RPC. */
const SCHEMA = {
 Users:['id','name','role','keyHash','active','username'],
 Conversations:['id','url','workspace','bot','team','assignee','tags','status','closedBy','closeRole','createdAt','assignedAt','firstResponse','closedAt','csat','importedAt'],
 Queue:['id','conversationId','reviewerId','sampleType','state','createdAt'],
 Reviews:['id','queueId','conversationId','staff','team','reviewerId','sampleType','rubricVersion','ratings','score','critical','criticalEvidence','concern','outcome','feedback','state','createdAt','approvedAt','approvedBy','approvalNote','positive','improvement'],
 Coaching:['id','reviewId','staff','team','issue','action','due','state','createdAt','closedAt','followupReviewId','result','expected','supervisorComments'],
 Rubric:['version','criteria','createdAt'],
 Audit:['at','actor','action','target','detail']
};
const DEFAULT = [
 ['greeting','Greeting & professionalism',5],['understanding','Understanding the concern',15],
 ['accuracy','Information accuracy',20],['resolution','Problem-solving & resolution',20],
 ['clarity','Communication clarity',10],['efficiency','Response efficiency',10],
 ['empathy','Empathy & ownership',10],['compliance','SOP & security compliance',5],['closing','Proper chat closing',5]
].map(x=>({id:x[0],name:x[1],weight:x[2]}));
const ADDITIONS={Users:1,Reviews:2,Coaching:2};
const USERNAME=/^[a-z0-9][a-z0-9._-]{1,39}$/;
const INVALID_CREDENTIALS='Invalid username or access key.';
function username_(value){return typeof value==='string'?value.trim().toLowerCase():'';}

function schemaPlan_(ss,fresh=false){
 return Object.entries(SCHEMA).map(([name,columns])=>{
  const sheet=ss.getSheetByName(name),width=sheet?.getLastColumn()||0;
  if((!width&&!fresh)||(width&&(width<columns.length-(ADDITIONS[name]||0)||width>columns.length||
     sheet.getRange(1,1,1,width).getValues()[0].some((header,i)=>header!==columns[i])))){
   throw Error('Unexpected schema: '+name);
  }
  return {name,columns,sheet,width};
 });
}
function usernamePlan_(entry){
 if(!entry.width)return [];
 const accounts=entry.sheet.getDataRange().getValues().slice(1)
  .map((row,i)=>({row,index:i+2})).filter(({row})=>row[0]!=='');
 const used=new Set(),pending=[];
 for(const account of accounts){
  if(account.row[5]===''||account.row[5]==null){pending.push(account);continue;}
  const username=username_(account.row[5]);
  if(!USERNAME.test(username)||used.has(username))throw Error('Invalid or duplicate username in Users');
  used.add(username);
 }
 const admin=pending.find(({row})=>username_(row[1])==='administrator'&&row[2]==='admin'&&row[4]==='yes')||
  (used.has('admin')?null:pending.find(({row})=>row[2]==='admin'&&row[4]==='yes'));
 const hossain=pending.find(({row})=>username_(row[1])==='hossain');
 const preferred=[...new Set([admin,hossain].filter(Boolean))];
 return [...preferred,...pending.filter(account=>!preferred.includes(account))].map(account=>{
  const base=(account===admin?'admin':account===hossain?'hossain':
   username_(account.row[1]).normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,32))||'user';
  const stem=base.length>1?base:base+'-user';
  let username=stem,suffix=2;
  while(used.has(username))username=stem+'-'+suffix++;
  used.add(username);
  return {index:account.index,username};
 });
}
function applySchema_(ss,plan,users){
 for(const {name,columns,sheet,width} of plan){
  if(width===columns.length)continue;
  const target=sheet||ss.insertSheet(name);
  if(columns.length>target.getMaxColumns())target.insertColumnsAfter(target.getMaxColumns(),columns.length-target.getMaxColumns());
  target.getRange(1,width+1,1,columns.length-width).setValues([columns.slice(width)]);
  if(!width)target.setFrozenRows(1);
 }
 for(const {index,username} of users)ss.getSheetByName('Users').getRange(index,6,1,1).setNumberFormat('@').setValues([[username]]);
}
function databaseUpgrade_(ss,{fresh=false,apply=false}={}){
 const plan=schemaPlan_(ss,fresh),users=usernamePlan_(plan.find(entry=>entry.name==='Users'));
 if(apply)applySchema_(ss,plan,users);
 return {columnsToAdd:plan.filter(entry=>entry.width<entry.columns.length).map(entry=>entry.name),usernamesToAssign:users.length};
}
// Named editor entry points are selectable in the Apps Script toolbar.
function preflightV11(){return preflightV11_(boundDatabase_());}
function migrateV11(){return migrateV11_(boundDatabase_());}
function setupDatabase(){return setupDatabase_(boundDatabase_(true));}

function boundDatabase_(initialSetup=false){
 // Apps Script does not provide an active bound spreadsheet to web-app executions.
 const ss=SpreadsheetApp.getActiveSpreadsheet();
 const id=PropertiesService.getScriptProperties().getProperty('DB_ID');
 if(!ss||(!id&&!initialSetup)||(id&&ss.getId()!==id)){
  throw Error('Run this function in the Apps Script editor opened from the configured private spreadsheet.');
 }
 return ss;
}
function preflightV11_(ss){
 const result=databaseUpgrade_(ss);
 console.log(JSON.stringify(result));
 return result;
}
function migrateV11_(ss){
 const lock=LockService.getScriptLock();
 lock.waitLock(20000);
 try{
  const result=databaseUpgrade_(ss,{apply:true});
  SpreadsheetApp.flush();
  console.log(JSON.stringify(result));
  return result;
 }finally{lock.releaseLock();}
}
function setupDatabase_(ss){
 const lock=LockService.getScriptLock();
 lock.waitLock(20000);
 try{
  const p=PropertiesService.getScriptProperties(),id=p.getProperty('DB_ID');
  databaseUpgrade_(ss,{fresh:!id,apply:true});
  p.setProperty('DB_ID',ss.getId());
  if(!rows_('Rubric').length)append_('Rubric',{version:'V1',criteria:JSON.stringify(DEFAULT),createdAt:now_()});
  if(!rows_('Users').length){
   const ui=SpreadsheetApp.getUi(),key=key_();
   ui.showModalDialog(HtmlService.createHtmlOutput('<h2>Administrator access</h2><p>Username: admin</p><p>Copy and store this key privately.</p><input readonly size="64" value="'+key+'">'),'Service Quality');
   append_('Users',{id:id_(),name:'Administrator',role:'admin',keyHash:hash_(key),active:'yes',username:'admin'});
  }
  SpreadsheetApp.flush();
 }finally{lock.releaseLock();}
}
function doGet(){
 return HtmlService.createHtmlOutputFromFile('Index')
  .setTitle('Service Quality | Quality Assurance & Coaching')
  .addMetaTag('viewport','width=device-width,initial-scale=1');
}
function doPost(e) {
 try {return ContentService.createTextOutput(JSON.stringify(rpc(JSON.parse(e.postData.contents)))).setMimeType(ContentService.MimeType.JSON);}
 catch(err){return ContentService.createTextOutput(JSON.stringify({ok:false,error:'Invalid request'})).setMimeType(ContentService.MimeType.JSON);}
}
let requestRows;
function rpc(req) {
 let lock;
 try {
  if(!req || typeof req!=='object') throw Error('Invalid request');
  lock=LockService.getScriptLock();lock.waitLock(20000);
  requestRows=new Map();
  const d=req.data||{},a=req.action,usesSession=Object.prototype.hasOwnProperty.call(req,'sessionToken');
  if(typeof d!=='object'||Array.isArray(d))throw Error('Invalid request');
  if(a==='login'&&(usesSession||!USERNAME.test(username_(req.username))))throw Error(INVALID_CREDENTIALS);
  if(a==='logout'&&!usesSession)throw sessionError_();
  const u=usesSession?sessionAuth_(req.sessionToken,a!=='logout'):auth_(req.username,req.key);
  const legacy=!usesSession&&req.username===undefined;
  let result;
  switch(a){
   case 'login':{const workspace=load_(u);result={sessionToken:issueSession_(u),workspace};break;}
   case 'logout':PropertiesService.getScriptProperties().deleteProperty(SESSION_PREFIX+hash_(req.sessionToken));result={};break;
   case 'load':result=load_(u);break;
   case 'exportReviews':role_(u,'admin','manager');result=exportReviews_(u,d);break;
   case 'import':role_(u,'admin','manager');result=import_(u,d);break;
   case 'addUser':role_(u,'admin');result=addUser_(u,d,legacy);break;
   case 'userAccess':role_(u,'admin');result=userAccess_(u,d,legacy);break;
   case 'sample':role_(u,'admin','manager');result=sample_(u,d);break;
   case 'review':role_(u,'admin','manager','reviewer');result=review_(u,d);break;
   case 'approve':role_(u,'admin','manager');result=approve_(u,d);break;
   case 'coach':role_(u,'admin','manager');result=coach_(u,d);break;
   case 'closeCoach':role_(u,'admin','manager');result=closeCoach_(u,d);break;
   case 'rubric':role_(u,'admin');result=rubric_(u,d);break;
   default:throw Error('Unknown action');
  }
  SpreadsheetApp.flush();return {ok:true,result};
 }catch(e){
  // Commit any recorded progress while the lock is still held so a retry can reconcile it.
  if(lock?.hasLock()){try{SpreadsheetApp.flush();}catch{/* Return the original failure. */}}
  return {ok:false,error:redactKeys_(e.message||e),...(e.code==='AUTH_REQUIRED'?{code:e.code}:{})};
 }finally{requestRows=undefined;if(lock&&lock.hasLock())lock.releaseLock();}
}
function db_(){const id=PropertiesService.getScriptProperties().getProperty('DB_ID');if(!id)throw Error('Setup required');return SpreadsheetApp.openById(id);}
function rows_(name){
 if(requestRows?.has(name))return requestRows.get(name);
 const values=db_().getSheetByName(name).getDataRange().getValues();
 const rows=values.slice(1).filter(row=>row[0]!=='').map(row=>Object.fromEntries(
  SCHEMA[name].map((key,i)=>[key,row[i] instanceof Date?row[i].toISOString():row[i]??''])));
 requestRows?.set(name,rows);
 return rows;
}
function safe_(v){return typeof v==='string'&&/^(?:\s*[=+\-@]|[\t\r\n])/.test(v)?"'"+v:v;}
function redactKeys_(value){return String(value).replace(/[a-f0-9]{64}/gi,'[redacted]');}
function append_(n,o){appendMany_(n,[o]);}
function appendMany_(n,items){if(!items.length)return;requestRows?.delete(n);const s=db_().getSheetByName(n);const start=s.getLastRow()+1,end=start+items.length-1;if(end>s.getMaxRows())s.insertRowsAfter(s.getMaxRows(),end-s.getMaxRows());s.getRange(start,1,items.length,SCHEMA[n].length).setNumberFormat('@').setValues(items.map(o=>SCHEMA[n].map(k=>safe_(o[k]??''))));}
function patch_(name,id,changes){
 requestRows?.delete(name);
 const sheet=db_().getSheetByName(name),values=sheet.getDataRange().getValues();
 const index=values.findIndex((row,i)=>i>0&&String(row[0])===String(id));
 if(index<0)throw Error('Record not found');
 const fields=Object.keys(changes).map(key=>[SCHEMA[name].indexOf(key)+1,safe_(changes[key])]).sort((a,b)=>a[0]-b[0]);
 while(fields.length){
  const [start,value]=fields.shift(),group=[value];
  while(fields[0]?.[0]===start+group.length)group.push(fields.shift()[1]);
  sheet.getRange(index+1,start,1,group.length).setNumberFormat('@').setValues([group]);
 }
}
function id_(){return Utilities.getUuid();}
function key_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function hash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');}
function now_(){return new Date().toISOString();}
function txt_(x,max=500){return String(x??'').trim().slice(0,max);}
function needed_(x,label,max=500){const v=txt_(x,max);if(!v)throw Error(label+' is required');return v;}
function find_(n,id){const r=rows_(n).find(x=>String(x.id)===String(id));if(!r)throw Error(n+' record not found');return r;}
function auth_(name,key){
 if(typeof key!=='string'||!/^[a-f0-9]{64}$/.test(key))throw Error(INVALID_CREDENTIALS);
 const username=username_(name),legacy=name===undefined&&PropertiesService.getScriptProperties().getProperty('V11_LEGACY_KEY_ONLY')==='true';
 if(!legacy&&!USERNAME.test(username))throw Error(INVALID_CREDENTIALS);
 const hash=hash_(key),matches=rows_('Users').filter(u=>legacy?u.keyHash===hash:username_(u.username)===username);
 if(matches.length!==1||matches[0].active!=='yes'||matches[0].keyHash!==hash)throw Error(INVALID_CREDENTIALS);
 return matches[0];
}
const SESSION_PREFIX='SQ_SESSION_';
const SESSION_IDLE_MS=8*60*60*1000;
const SESSION_LIFETIME_MS=24*60*60*1000;
const SESSION_ROLES=['admin','manager','reviewer'];

function sessionError_(){
 const error=Error('Your session expired or is no longer valid. Please sign in again.');
 error.code='AUTH_REQUIRED';
 return error;
}
function sessionRecord_(value){
 try{return JSON.parse(value);}catch{return null;}
}
function sessionExpired_(session,now){
 return !session||!Number.isFinite(session.issuedAt)||!Number.isFinite(session.lastSeen)||
  now-session.issuedAt>=SESSION_LIFETIME_MS||now-session.lastSeen>=SESSION_IDLE_MS;
}
function visitSessions_(properties,callback){
 for(const [name,value] of Object.entries(properties.getProperties())){
  if(name.startsWith(SESSION_PREFIX))callback(name,sessionRecord_(value));
 }
}
function issueSession_(u){
 if(!SESSION_ROLES.includes(u.role))throw Error(INVALID_CREDENTIALS);
 const properties=PropertiesService.getScriptProperties(),now=Date.now();
 // Remove expired records at issuance. Script properties survive web app version updates.
 visitSessions_(properties,(name,record)=>{if(sessionExpired_(record,now))properties.deleteProperty(name);});
 const token=key_(),name=SESSION_PREFIX+hash_(token);
 properties.setProperty(name,JSON.stringify({userId:u.id,keyVersion:hash_(u.keyHash),issuedAt:now,lastSeen:now}));
 return token;
}
function sessionAuth_(token,touch=true){
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw sessionError_();
 const properties=PropertiesService.getScriptProperties(),name=SESSION_PREFIX+hash_(token),now=Date.now();
 const session=sessionRecord_(properties.getProperty(name));
 if(sessionExpired_(session,now)){
  if(session)properties.deleteProperty(name);
  throw sessionError_();
 }
 const user=rows_('Users').find(account=>account.id===session.userId);
 if(!user||user.active!=='yes'||!SESSION_ROLES.includes(user.role)||hash_(String(user.keyHash))!==session.keyVersion){
  properties.deleteProperty(name);
  throw sessionError_();
 }
 if(touch){
  session.lastSeen=now;
  properties.setProperty(name,JSON.stringify(session));
 }
 return user;
}
function revokeSessions_(userId){
 const properties=PropertiesService.getScriptProperties();
 visitSessions_(properties,(name,record)=>{if(record?.userId===userId)properties.deleteProperty(name);});
}
function role_(u,...r){if(!r.includes(u.role))throw Error('Permission denied');}
function audit_(u,a,t,d=''){append_('Audit',{at:now_(),actor:u.id,action:a,target:t,detail:txt_(redactKeys_(d),2000)});}
function publicUser_(u){return {id:u.id,name:u.name,username:u.username||'',role:u.role,active:u.active};}
function load_(u){
 const allQ=rows_('Queue'), allR=rows_('Reviews'), isReviewer=u.role==='reviewer';
 const queue=isReviewer?allQ.filter(q=>q.reviewerId===u.id):allQ;
 const reviews=isReviewer?allR.filter(r=>r.reviewerId===u.id):allR;
 const ids=new Set(queue.map(q=>String(q.conversationId)));
 const conv=rows_('Conversations').filter(c=>!isReviewer||ids.has(String(c.id)));
 return {user:publicUser_(u),users:isReviewer?[]:rows_('Users').map(publicUser_),conversations:conv,queue,reviews,coaching:isReviewer?[]:rows_('Coaching'),rubric:currentRubric_(),audit:u.role==='admin'?rows_('Audit').slice(-100).reverse():[]};
}
function addUser_(u,d,legacy=false){
 const name=needed_(d.name,'Display name',120),role=txt_(d.role);
 const existing=rows_('Users');
 let username=username_(d.username);
 if(legacy&&!username){
  const stem=username_(name).replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,32);
  const base=stem.length>1?stem:'user';
  const used=new Set(existing.map(account=>username_(account.username)));
  username=base;
  for(let suffix=2;used.has(username);suffix++)username=base+'-'+suffix;
 }
 if(!USERNAME.test(username))throw Error('Use 2–40 letters, numbers, dots, underscores or hyphens for the username. Start with a letter or number.');
 if(existing.some(account=>username_(account.username)===username))throw Error('Username already exists');
 if(!['admin','manager','reviewer'].includes(role))throw Error('Invalid role');
 const key=key_(),id=id_();
 append_('Users',{id,name,username,role,keyHash:hash_(key),active:'yes'});
 audit_(u,'USER_CREATED',id,role);
 return {key};
}
function userAccess_(u,d,legacy=false){
 const users=rows_('Users'),target=users.find(account=>account.id===d.id);
 if(!target)throw Error('User record not found');
 if(d.mode==='disable'&&target.role==='admin'&&target.active==='yes'&&!users.some(account=>account.id!==target.id&&account.role==='admin'&&account.active==='yes')){
  throw Error('Keep at least one active administrator');
 }
 if(target.id===u.id)throw Error('Cannot change your own active access here');
 if(d.mode==='disable'||d.mode==='enable'){
  if(d.mode==='disable')revokeSessions_(target.id);
  patch_('Users',target.id,{active:d.mode==='enable'?'yes':'no'});
  audit_(u,d.mode==='enable'?'USER_ENABLED':'USER_DISABLED',target.id);
  return {};
 }
 if(d.mode==='rotate'){
  revokeSessions_(target.id);
  const key=key_();
  const changes={keyHash:hash_(key)};
  if(legacy)changes.active='yes'; // Preserve the V1 Rotate / enable operation during the transition.
  patch_('Users',target.id,changes);
  audit_(u,'USER_KEY_ROTATED',target.id);
  return {key};
 }
 throw Error('Invalid operation');
}
function csvCell_(value){return '"'+String(safe_(String(value??''))).replace(/"/g,'""')+'"';}
function exportReviews_(u,d){
 if(!Array.isArray(d.ids)||d.ids.length>5000||d.ids.some(id=>typeof id!=='string'))throw Error('Select up to 5,000 reviews per export');
 const reviews=new Map(rows_('Reviews').map(r=>[r.id,r])),users=new Map(rows_('Users').map(u=>[u.id,u.name]));
 const lines=[['Staff','Team','Session ID','Reviewer','QA score','Critical','Sample','Status','Submission date','Approval date']];
 for(const id of new Set(d.ids)){
  const r=reviews.get(id);
  if(r)lines.push([r.staff,r.team,r.conversationId,users.get(r.reviewerId)||'',r.score,r.critical,r.sampleType,r.state,r.createdAt,r.state==='Approved'?r.approvedAt:'']);
 }
 audit_(u,'REVIEWS_EXPORTED','',String(lines.length-1));
 return {csv:lines.map(line=>line.map(csvCell_).join(',')).join('\r\n')};
}
function url_(v){const x=needed_(v,'Conversation URL',1500);if(!/^https:\/\/[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?(?:[/?#]|$)/i.test(x)||/[\s\\]/.test(x))throw Error('HTTPS conversation URL required');return x;}
function import_(u,d){
 if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>500)throw Error('Import 1–500 rows at a time.');
 const seen=new Set(rows_('Conversations').map(r=>String(r.id))), out=[];let skipped=0;
 d.rows.forEach(r=>{const id=needed_(r.id,'Session ID',200);if(seen.has(id)){skipped++;return;}const o={id,url:url_(r.url),assignee:needed_(r.assignee,'Assignee',150),status:needed_(r.status,'Status',80),importedAt:now_()};if(!/^(closed|resolved|completed)$/i.test(o.status))throw Error('Only closed/resolved/completed conversations');SCHEMA.Conversations.forEach(k=>{if(!(k in o))o[k]=txt_(r[k],300);});seen.add(id);out.push(o);});
 appendMany_('Conversations',out);audit_(u,'IMPORT','',out.length+' added, '+skipped+' duplicates');return {added:out.length,skipped};
}
function sample_(u,d){
 const reviewer=find_('Users',d.reviewerId);if(reviewer.active!=='yes'||!['reviewer','manager','admin'].includes(reviewer.role))throw Error('Inactive reviewer');
 const n=Number(d.count);if(!Number.isInteger(n)||n<1||n>100)throw Error('Count must be 1–100');const type=d.type;if(!['Random','Targeted'].includes(type))throw Error('Invalid sampling type');
 const assigned=new Set(rows_('Queue').map(q=>String(q.conversationId)));let pool=rows_('Conversations').filter(c=>!assigned.has(String(c.id))&&/^(closed|resolved|completed)$/i.test(c.status)&&(!d.team||c.team===d.team)&&(!d.staff||c.assignee===d.staff));
 let chosen=[];if(type==='Targeted'){const ids=new Set(Array.isArray(d.ids)?d.ids.filter(id=>typeof id==='string'):[]);chosen=pool.filter(c=>ids.has(String(c.id))).slice(0,n);}else{
 // Shuffle inside each staff bucket; draw round-robin across staff.
 const buckets=new Map();pool.forEach(c=>{if(!buckets.has(c.assignee))buckets.set(c.assignee,[]);buckets.get(c.assignee).push(c);});const lists=Array.from(buckets.values());lists.forEach(shuffle_);shuffle_(lists);
 while(chosen.length<n&&lists.some(x=>x.length)){for(const b of lists){if(b.length&&chosen.length<n)chosen.push(b.pop());}}
 }
 const q=chosen.map(c=>({id:id_(),conversationId:c.id,reviewerId:reviewer.id,sampleType:type,state:'Pending',createdAt:now_()}));appendMany_('Queue',q);audit_(u,'ASSIGN',reviewer.id,type+' '+q.length);return {assigned:q.length};
}
function shuffle_(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function currentRubric_(){const r=rows_('Rubric').slice(-1)[0];return {version:r.version,criteria:JSON.parse(r.criteria)};}
function rubric_(u,d){if(!Array.isArray(d.criteria)||d.criteria.length<2||d.criteria.length>20)throw Error('2–20 criteria required');const ids=new Set();const c=d.criteria.map(x=>{const id=needed_(x.id,'Criterion ID',60),name=needed_(x.name,'Criterion name',150),weight=Number(x.weight);if(ids.has(id)||!Number.isInteger(weight)||weight<1||weight>100)throw Error('Invalid criterion');ids.add(id);return {id,name,weight};});if(c.reduce((s,x)=>s+x.weight,0)!==100)throw Error('Weights must total 100');const version='V-'+id_().slice(0,8);append_('Rubric',{version,criteria:JSON.stringify(c),createdAt:now_()});audit_(u,'RUBRIC_UPDATED',version);return {version};}
function calculate_(criteria,ratings){let earned=0,app=0;const validated=criteria.map(c=>{const r=ratings.find(x=>x.id===c.id);if(!r||!['pass','partial','fail','na'].includes(r.value))throw Error('Rate '+c.name);const evidence=txt_(r.evidence,1000);if(r.value!=='pass'&&!evidence)throw Error('Evidence/reason required: '+c.name);if(r.value!=='na'){app+=c.weight;earned+=c.weight*(r.value==='pass'?1:r.value==='partial'?.5:0);}return {...c,value:r.value,evidence};});if(!app)throw Error('At least one applicable criterion required');return {score:Math.round(earned/app*1000)/10,ratings:validated};}
// Keep this classification in sync with band() in the two hosted frontends.
const scoreBand_=n=>n>=90?'Excellent':n>=80?'Good':n>=70?'Needs Improvement':'Coaching Recommended';
const AUTO_APPROVER='System – Auto Approved';
function recordSubmissionAudit_(u,review,retry=false){
 const audit=retry?rows_('Audit').filter(a=>a.target===review.id):[];
 if(!audit.some(a=>a.action==='REVIEW_SUBMITTED'))audit_(u,'REVIEW_SUBMITTED',review.id);
 if(review.approvedBy===AUTO_APPROVER&&!audit.some(a=>a.action==='REVIEW_APPROVED')){
  audit_({id:AUTO_APPROVER},'REVIEW_APPROVED',review.id,AUTO_APPROVER);
 }
}
function review_(u,d){
 const q=find_('Queue',d.queueId);
 if(q.reviewerId!==u.id)throw Error('Only assigned reviewer may submit');
 const existing=rows_('Reviews').find(r=>r.queueId===q.id);
 if(existing){
  if(q.state==='Pending'){
   recordSubmissionAudit_(u,existing,true);
   patch_('Queue',q.id,{state:'Submitted'});
  }
  throw Error('Already reviewed');
 }
 if(q.state!=='Pending')throw Error('Already reviewed');
 const c=find_('Conversations',q.conversationId),rub=currentRubric_();
 if(d.version!==rub.version)throw Error('Rubric changed; reload before submitting');
 if(!Array.isArray(d.ratings)||d.ratings.some(r=>!r||typeof r!=='object'))throw Error('Ratings required');
 const calc=calculate_(rub.criteria,d.ratings),critical=d.critical===true,id=id_();
 const autoApproved=!critical&&scoreBand_(calc.score)==='Excellent',createdAt=now_();
 const record={
  id,queueId:q.id,conversationId:c.id,staff:c.assignee,team:c.team,reviewerId:u.id,sampleType:q.sampleType,
  rubricVersion:rub.version,ratings:JSON.stringify(calc.ratings),score:calc.score,critical:critical?'yes':'no',
  criticalEvidence:critical?needed_(d.criticalEvidence,'Critical error evidence',1500):'',
  concern:needed_(d.concern,'Concern category',120),outcome:needed_(d.outcome,'Outcome',100),
  feedback:needed_(d.feedback,'Feedback',2000),positive:txt_(d.positive,1000),improvement:txt_(d.improvement,1000),
  state:autoApproved?'Approved':'Submitted',createdAt
 };
 if(autoApproved)Object.assign(record,{approvedAt:createdAt,approvedBy:AUTO_APPROVER});
 append_('Reviews',record);
 recordSubmissionAudit_(u,record);
 patch_('Queue',q.id,{state:'Submitted'});
 return {id,score:calc.score,state:record.state};
}
function approve_(u,d){
 const r=find_('Reviews',d.id);
 if(typeof d.approve!=='boolean')throw Error('Choose an approval decision');
 if(r.reviewerId===u.id&&u.role!=='admin')throw Error('Independent approval required');
 const returning=d.approve===false;
 const queue=returning?rows_('Queue'):null;
 const original=queue?.find(row=>row.id===r.queueId);
 if(returning&&!original)throw Error('Original assignment not found');
 const returnId='return-'+r.id;
 if(r.state!=='Submitted'){
  // A retry by the deciding user can restore a requeue interrupted after the decision write.
  if(!returning||r.state!=='Returned'||r.approvedBy!==u.id||queue.some(q=>q.id===returnId)||
     queue.some(q=>q.id!==r.queueId&&q.conversationId===r.conversationId&&
      q.reviewerId===r.reviewerId&&q.createdAt>=r.approvedAt))throw Error('Already decided');
 }else{
  const note=needed_(d.note,'Decision note',1000);
  patch_('Reviews',r.id,{state:returning?'Returned':'Approved',approvedAt:now_(),approvedBy:u.id,approvalNote:note});
  r.approvalNote=note;
 }
 if(returning){
  append_('Queue',{id:returnId,conversationId:original.conversationId,reviewerId:original.reviewerId,sampleType:original.sampleType,state:'Pending',createdAt:now_()});
 }
 audit_(u,returning?'REVIEW_RETURNED':'REVIEW_APPROVED',r.id,r.approvalNote);
 return {};
}
function coach_(u,d){const r=find_('Reviews',d.reviewId);if(r.state!=='Approved')throw Error('Approve review first');if(rows_('Coaching').some(c=>c.reviewId===r.id&&c.state==='Open'))throw Error('Open coaching already exists');const due=needed_(d.due,'Due date',10);if(!/^\d{4}-\d{2}-\d{2}$/.test(due)||!Number.isFinite(Date.parse(due))||new Date(due).toISOString().slice(0,10)!==due)throw Error('Invalid date');const id=id_();append_('Coaching',{id,reviewId:r.id,staff:r.staff,team:r.team,issue:needed_(d.issue,'Issue',500),action:needed_(d.action,'Coaching action',1000),expected:txt_(d.expected,1000),due,state:'Open',createdAt:now_()});audit_(u,'COACHING_CREATED',id);return {};}
function chatTime_(value){
 const raw=String(value??'').trim();
 if(!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw))return NaN;
 const day=new Date(raw.slice(0,10));
 if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==raw.slice(0,10))return NaN;
 return Date.parse(raw.replace(' ','T'));
}
function closeCoach_(u,d){
 const c=find_('Coaching',d.id),r=find_('Reviews',d.followupReviewId);
 if(c.state!=='Open'||r.state!=='Approved'||r.staff!==c.staff||r.id===c.reviewId||!(Date.parse(r.createdAt)>Date.parse(c.createdAt))){
  throw Error('Choose a later approved review for the same staff');
 }
 const chat=find_('Conversations',r.conversationId),started=chatTime_(chat.createdAt);
 if(!(started>Date.parse(c.createdAt)&&started<=Date.parse(r.createdAt)))throw Error('The follow-up chat must have a verifiable start time after coaching was assigned and before the review was submitted.');
 patch_('Coaching',c.id,{state:'Closed',closedAt:now_(),followupReviewId:r.id,result:needed_(d.result,'Final coaching outcome',1200),supervisorComments:txt_(d.supervisorComments,1200)});
 audit_(u,'COACHING_CLOSED',c.id);
}
