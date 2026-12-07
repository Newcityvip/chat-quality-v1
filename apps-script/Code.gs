/** Chat Quality & Coaching V1 — private Sheet, authenticated RPC. */
const SCHEMA = {
 Users:['id','name','role','keyHash','active'],
 Conversations:['id','url','workspace','bot','team','assignee','tags','status','closedBy','closeRole','createdAt','assignedAt','firstResponse','closedAt','csat','importedAt'],
 Queue:['id','conversationId','reviewerId','sampleType','state','createdAt'],
 Reviews:['id','queueId','conversationId','staff','team','reviewerId','sampleType','rubricVersion','ratings','score','critical','criticalEvidence','concern','outcome','feedback','state','createdAt','approvedAt','approvedBy','approvalNote'],
 Coaching:['id','reviewId','staff','team','issue','action','due','state','createdAt','closedAt','followupReviewId','result'],
 Rubric:['version','criteria','createdAt'],
 Audit:['at','actor','action','target','detail']
};
const DEFAULT = [
 ['greeting','Greeting & professionalism',5],['understanding','Understanding the concern',15],
 ['accuracy','Information accuracy',20],['resolution','Problem-solving & resolution',20],
 ['clarity','Communication clarity',10],['efficiency','Response efficiency',10],
 ['empathy','Empathy & ownership',10],['compliance','SOP & security compliance',5],['closing','Proper chat closing',5]
].map(x=>({id:x[0],name:x[1],weight:x[2]}));
function setupDatabase_() {
 const ss=SpreadsheetApp.getActiveSpreadsheet();
 if(!ss) throw Error('Run setup in a script bound to a new private spreadsheet.');
 const p=PropertiesService.getScriptProperties();
 if(p.getProperty('DB_ID') && p.getProperty('DB_ID')!==ss.getId()) throw Error('Already configured for another sheet.');
 p.setProperty('DB_ID',ss.getId());
 Object.keys(SCHEMA).forEach(n=>{
  const s=ss.getSheetByName(n)||ss.insertSheet(n);
  if(!s.getLastRow()) {s.getRange(1,1,1,SCHEMA[n].length).setValues([SCHEMA[n]]);s.setFrozenRows(1);}
  else if(JSON.stringify(s.getRange(1,1,1,SCHEMA[n].length).getValues()[0])!==JSON.stringify(SCHEMA[n])) throw Error('Unexpected schema: '+n);
 });
 if(!rows_('Rubric').length) append_('Rubric',{version:'V1',criteria:JSON.stringify(DEFAULT),createdAt:now_()});
 if(!rows_('Users').length) {
  const key=key_();append_('Users',{id:id_(),name:'Administrator',role:'admin',keyHash:hash_(key),active:'yes'});
  console.log('INITIAL ADMIN ACCESS KEY (copy privately): '+key);
 }
}
function doGet(){return HtmlService.createHtmlOutputFromFile('Index').setTitle('Chat Quality & Coaching');}
function doPost(e) {
 try {return ContentService.createTextOutput(JSON.stringify(rpc(JSON.parse(e.postData.contents)))).setMimeType(ContentService.MimeType.JSON);}
 catch(err){return ContentService.createTextOutput(JSON.stringify({ok:false,error:'Invalid request'})).setMimeType(ContentService.MimeType.JSON);}
}
function rpc(req) {
 let lock;
 try {
  if(!req || typeof req!=='object') throw Error('Invalid request');
  lock=LockService.getScriptLock();lock.waitLock(20000);
  const u=auth_(req.key), d=req.data||{}, a=req.action;
  let result;
  switch(a){
   case 'load':result=load_(u);break;
   case 'import':role_(u,'admin','manager');result=import_(u,d);break;
   case 'addUser':role_(u,'admin');result=addUser_(u,d);break;
   case 'userAccess':role_(u,'admin');result=userAccess_(u,d);break;
   case 'sample':role_(u,'admin','manager');result=sample_(u,d);break;
   case 'review':role_(u,'admin','manager','reviewer');result=review_(u,d);break;
   case 'approve':role_(u,'admin','manager');result=approve_(u,d);break;
   case 'coach':role_(u,'admin','manager');result=coach_(u,d);break;
   case 'closeCoach':role_(u,'admin','manager');result=closeCoach_(u,d);break;
   case 'rubric':role_(u,'admin');result=rubric_(u,d);break;
   default:throw Error('Unknown action');
  }
  SpreadsheetApp.flush();return {ok:true,result};
 }catch(e){return {ok:false,error:String(e.message||e)};}finally{if(lock&&lock.hasLock())lock.releaseLock();}
}
function db_(){const id=PropertiesService.getScriptProperties().getProperty('DB_ID');if(!id)throw Error('Setup required');return SpreadsheetApp.openById(id);}
function rows_(n){const s=db_().getSheetByName(n),v=s.getDataRange().getValues();return v.slice(1).filter(r=>r[0]!=='').map(r=>Object.fromEntries(SCHEMA[n].map((k,i)=>[k,r[i] instanceof Date?r[i].toISOString():r[i]])));}
function safe_(v){return typeof v==='string'&&/^[=+\-@\t\r]/.test(v)?"'"+v:v;}
function append_(n,o){appendMany_(n,[o]);}
function appendMany_(n,items){if(!items.length)return;const s=db_().getSheetByName(n);const start=s.getLastRow()+1,end=start+items.length-1;if(end>s.getMaxRows())s.insertRowsAfter(s.getMaxRows(),end-s.getMaxRows());s.getRange(start,1,items.length,SCHEMA[n].length).setNumberFormat('@').setValues(items.map(o=>SCHEMA[n].map(k=>safe_(o[k]??''))));}
function patch_(n,id,p){const s=db_().getSheetByName(n),v=s.getDataRange().getValues(),i=v.findIndex((r,j)=>j>0&&String(r[0])===String(id));if(i<0)throw Error('Record not found');const r=v[i];SCHEMA[n].forEach((k,j)=>{if(Object.prototype.hasOwnProperty.call(p,k))r[j]=safe_(p[k]);});s.getRange(i+1,1,1,r.length).setValues([r.map(safe_)]);}
function id_(){return Utilities.getUuid();}
function key_(){return Utilities.getUuid().replace(/-/g,'')+Utilities.getUuid().replace(/-/g,'');}
function hash_(s){return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,s,Utilities.Charset.UTF_8).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');}
function now_(){return new Date().toISOString();}
function txt_(x,max=500){return String(x??'').trim().slice(0,max);}
function needed_(x,label,max=500){const v=txt_(x,max);if(!v)throw Error(label+' is required');return v;}
function find_(n,id){const r=rows_(n).find(x=>String(x.id)===String(id));if(!r)throw Error(n+' record not found');return r;}
function auth_(k){if(typeof k!=='string'||!/^[a-f0-9]{64}$/.test(k))throw Error('Invalid or inactive access key');const h=hash_(k),u=rows_('Users').find(x=>x.active==='yes'&&x.keyHash===h);if(!u)throw Error('Invalid or inactive access key');return u;}
function role_(u,...r){if(!r.includes(u.role))throw Error('Permission denied');}
function audit_(u,a,t,d=''){append_('Audit',{at:now_(),actor:u.id,action:a,target:t,detail:txt_(d,2000)});}
function publicUser_(u){return {id:u.id,name:u.name,role:u.role,active:u.active};}
function load_(u){
 const allQ=rows_('Queue'), allR=rows_('Reviews'), isReviewer=u.role==='reviewer';
 const queue=isReviewer?allQ.filter(q=>q.reviewerId===u.id):allQ;
 const reviews=isReviewer?allR.filter(r=>r.reviewerId===u.id):allR;
 const ids=new Set(queue.map(q=>q.conversationId));
 const conv=rows_('Conversations').filter(c=>!isReviewer||ids.has(c.id));
 return {user:publicUser_(u),users:isReviewer?[]:rows_('Users').map(publicUser_),conversations:conv,queue,reviews,coaching:isReviewer?[]:rows_('Coaching'),rubric:currentRubric_(),audit:u.role==='admin'?rows_('Audit').slice(-100).reverse():[]};
}
function addUser_(u,d){const name=needed_(d.name,'Name',120),role=txt_(d.role);if(!['admin','manager','reviewer'].includes(role))throw Error('Invalid role');const k=key_(),id=id_();append_('Users',{id,name,role,keyHash:hash_(k),active:'yes'});audit_(u,'USER_CREATED',id,role);return {key:k};}
function userAccess_(u,d){const target=find_('Users',d.id);if(target.id===u.id)throw Error('Cannot change your own active access here');if(d.mode==='disable'){patch_('Users',target.id,{active:'no'});audit_(u,'USER_DISABLED',target.id);return {};}if(d.mode==='rotate'){const key=key_();patch_('Users',target.id,{keyHash:hash_(key),active:'yes'});audit_(u,'USER_KEY_ROTATED',target.id);return {key};}throw Error('Invalid operation');}
function url_(v){const x=needed_(v,'Conversation URL',1500);if(!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:[/?#]|$)/i.test(x)||/[\s\\]/.test(x))throw Error('HTTPS conversation URL required');return x;}
function import_(u,d){
 if(!Array.isArray(d.rows)||!d.rows.length||d.rows.length>500)throw Error('Import 1–500 rows at a time.');
 const seen=new Set(rows_('Conversations').map(r=>String(r.id))), out=[];let skipped=0;
 d.rows.forEach(r=>{const id=needed_(r.id,'Session ID',200);if(seen.has(id)){skipped++;return;}const o={id,url:url_(r.url),assignee:needed_(r.assignee,'Assignee',150),status:needed_(r.status,'Status',80),importedAt:now_()};if(!/^(closed|resolved|completed)$/i.test(o.status))throw Error('Only closed/resolved/completed conversations: '+id);SCHEMA.Conversations.forEach(k=>{if(!(k in o))o[k]=txt_(r[k],300);});seen.add(id);out.push(o);});
 appendMany_('Conversations',out);audit_(u,'IMPORT','',out.length+' added, '+skipped+' duplicates');return {added:out.length,skipped};
}
function sample_(u,d){
 const reviewer=find_('Users',d.reviewerId);if(reviewer.active!=='yes'||!['reviewer','manager','admin'].includes(reviewer.role))throw Error('Inactive reviewer');
 const n=Number(d.count);if(!Number.isInteger(n)||n<1||n>100)throw Error('Count must be 1–100');const type=d.type;if(!['Random','Targeted'].includes(type))throw Error('Invalid sampling type');
 const assigned=new Set(rows_('Queue').map(q=>q.conversationId));let pool=rows_('Conversations').filter(c=>!assigned.has(c.id)&&/^(closed|resolved|completed)$/i.test(c.status)&&(!d.team||c.team===d.team)&&(!d.staff||c.assignee===d.staff));
 let chosen=[];if(type==='Targeted'){const ids=new Set(Array.isArray(d.ids)?d.ids:[]);chosen=pool.filter(c=>ids.has(c.id)).slice(0,n);}else{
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
function review_(u,d){
 const q=find_('Queue',d.queueId);if(q.reviewerId!==u.id)throw Error('Only assigned reviewer may submit');if(q.state!=='Pending'||rows_('Reviews').some(r=>r.queueId===q.id))throw Error('Already reviewed');const c=find_('Conversations',q.conversationId),rub=currentRubric_();if(d.version!==rub.version)throw Error('Rubric changed; reload before submitting');
 if(!Array.isArray(d.ratings))throw Error('Ratings required');const calc=calculate_(rub.criteria,d.ratings);const critical=d.critical===true;const id=id_();append_('Reviews',{id,queueId:q.id,conversationId:c.id,staff:c.assignee,team:c.team,reviewerId:u.id,sampleType:q.sampleType,rubricVersion:rub.version,ratings:JSON.stringify(calc.ratings),score:calc.score,critical:critical?'yes':'no',criticalEvidence:critical?needed_(d.criticalEvidence,'Critical error evidence',1500):'',concern:needed_(d.concern,'Concern category',120),outcome:needed_(d.outcome,'Outcome',100),feedback:needed_(d.feedback,'Feedback',2000),state:'Submitted',createdAt:now_()});patch_('Queue',q.id,{state:'Submitted'});audit_(u,'REVIEW_SUBMITTED',id);return {id,score:calc.score};
}
function approve_(u,d){const r=find_('Reviews',d.id);if(r.state!=='Submitted')throw Error('Already decided');if(r.reviewerId===u.id&&u.role!=='admin')throw Error('Independent approval required');const state=d.approve===true?'Approved':'Returned';const note=needed_(d.note,'Decision note',1000);patch_('Reviews',r.id,{state,approvedAt:now_(),approvedBy:u.id,approvalNote:note});if(state==='Returned'){const q=find_('Queue',r.queueId);append_('Queue',{id:id_(),conversationId:q.conversationId,reviewerId:q.reviewerId,sampleType:q.sampleType,state:'Pending',createdAt:now_()});}audit_(u,'REVIEW_'+state.toUpperCase(),r.id,note);return {};}
function coach_(u,d){const r=find_('Reviews',d.reviewId);if(r.state!=='Approved')throw Error('Approve review first');if(rows_('Coaching').some(c=>c.reviewId===r.id&&c.state==='Open'))throw Error('Open coaching already exists');const due=needed_(d.due,'Due date',10);if(!/^\d{4}-\d{2}-\d{2}$/.test(due))throw Error('Invalid date');const id=id_();append_('Coaching',{id,reviewId:r.id,staff:r.staff,team:r.team,issue:needed_(d.issue,'Issue',500),action:needed_(d.action,'Coaching action',1000),due,state:'Open',createdAt:now_()});audit_(u,'COACHING_CREATED',id);return {};}
function closeCoach_(u,d){const c=find_('Coaching',d.id),r=find_('Reviews',d.followupReviewId);if(c.state!=='Open'||r.state!=='Approved'||r.staff!==c.staff||r.id===c.reviewId||r.createdAt<=c.createdAt)throw Error('Choose a later approved review for the same staff');patch_('Coaching',c.id,{state:'Closed',closedAt:now_(),followupReviewId:r.id,result:needed_(d.result,'Improvement result',1200)});audit_(u,'COACHING_CLOSED',c.id);return {};}
