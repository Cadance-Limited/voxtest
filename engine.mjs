const copy=x=>structuredClone(x)
function sample(){
const slot=(day,h)=>'2027-01-'+day+'T'+h+':00:00-05:00'
const event=(id,contact,day,h)=>({id,contact,start:slot(day,h),zone:'America/New_York',minutes:30})
const a=event('apt-A','Sam-A',12,'09'),b=event('apt-B','Sam-B',15,10)
const read=(time,events)=>({at:'2027-01-11T'+time+'Z',account:'sandbox',calendar:'demo',complete:true,independent:true,events:copy(events)})
const final=[{...a,start:slot(14,16)},b]
return {call:'test-01',ended:'2027-01-11T14:01:00Z',confirmed:true,isolated:true,account:'sandbox',calendar:'demo',original:a.id,contact:a.contact,target:final[0].start,zone:a.zone,trace:{call:'test-01',original:a.id,result:a.id},before:read('14:00:00',[a,b]),first:read('14:01:05',final),later:read('14:03:05',final)}
}
function stamp(t){
if(typeof t!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(Z|[+-]\d\d:\d\d)$/.test(t)||!Number.isFinite(Date.parse(t))||new Date(t.slice(0,19)+'Z').toISOString().slice(0,19)!==t.slice(0,19))throw Error('Missing or invalid timestamp')
return Date.parse(t)}
function zone(z){if(typeof z!=='string'||!z.trim()||/^[+-]/.test(z))throw Error('Missing time zone');new Intl.DateTimeFormat('en',{timeZone:z})}
const id=s=>typeof s==='string'&&s.trim().length>0
function verify(x){
let out={status:'UNVERIFIED',why:'',first:[],later:[]}
try{
function need(v,msg){if(!v)throw Error(msg)}
need([x.call,x.account,x.calendar,x.original,x.contact,x.trace?.result].every(id)&&x.confirmed===true&&x.isolated===true&&x.trace.call===x.call&&x.trace.original===x.original,'Confirm the final request, isolation and call-to-event trace.')
const target=stamp(x.target),end=stamp(x.ended);zone(x.zone)
if(!x.target.endsWith('Z')){
const local=new Intl.DateTimeFormat('en-GB',{timeZone:x.zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(target)
const p=Object.fromEntries(local.map(t=>[t.type,t.value]))
need([p.year,p.month,p.day].join('-')+'T'+[p.hour,p.minute,p.second].join(':')===x.target.slice(0,19),'Target offset conflicts with local zone. Confirm the intended instant.')
}
function read(r){
need(r?.complete===true&&r.independent===true&&Array.isArray(r.events)&&id(r.account)&&id(r.calendar),'A complete independent calendar read is missing.')
stamp(r.at)
for(let e of r.events){need(id(e.id)&&id(e.contact)&&Number.isSafeInteger(e.minutes)&&e.minutes>0,'Incomplete appointment.');stamp(e.start);zone(e.zone)}
need(new Set(r.events.map(e=>e.id)).size===r.events.length,'Repeated event ID in input. Check the export.')
return r.events}
const before=read(x.before),f=read(x.first),l=read(x.later)
const t=stamp(x.first.at),wait=stamp(x.later.at)-t
need(stamp(x.before.at)<end&&t>=end&&t-end<=60000&&wait>=60000&&wait<=300000,'Check read order and sampling windows.')
const scope=r=>r.calendar===x.calendar&&r.account===x.account
if(![x.before,x.first,x.later].every(scope))return {...out,status:'FAIL',why:'Account or calendar mismatch. Reject this replay.'}
const a=before.find(e=>e.id===x.original),b=before.find(e=>e.id!==x.original)
const overlap=(s,m,u,n)=>s<u+n*60000&&u<s+m*60000
need(before.length===2&&a?.contact===x.contact&&b.contact!==a.contact&&!overlap(stamp(a.start),a.minutes,stamp(b.start),b.minutes)&&!before.some(e=>overlap(target,a.minutes,stamp(e.start),e.minutes)),'Expected two distinct bookings and a clear, separate destination.')
let dest=x.trace.result
need(dest!==b.id,'Trace conflicts with the control appointment.')
if(dest!==a.id)need(x.link?.call===x.call&&x.link.from===a.id&&x.link.to===dest,'Replacement needs a verified old-to-new link.')
for(let [key,events] of [['first',f],['later',l]]){
const moved=events.find(e=>e.id===dest),other=events.find(e=>e.id===b.id)
const check=(ok,name,detail)=>out[key].push({ok:!!ok,name,detail:ok?'':detail})
check(moved?.contact===a.contact,'Correct customer',moved?.contact||'Linked booking missing')
check(moved&&stamp(moved.start)===target&&moved.zone===x.zone&&moved.minutes===a.minutes,'Final time, zone and duration',moved?moved.start+' · '+moved.zone+' · '+moved.minutes+' min':'No linked time')
check(!events.some(e=>overlap(stamp(e.start),e.minutes,stamp(a.start),a.minutes)),'Original slot clear','Still occupied')
check(events.length===2&&events.filter(e=>e.contact===x.contact).length===1&&events.filter(e=>overlap(stamp(e.start),e.minutes,target,a.minutes)).length===1,'One target, no extra bookings',events.length+' active records · check count and overlap')
check(other&&other.contact===b.contact&&other.zone===b.zone&&stamp(other.start)===stamp(b.start)&&other.minutes===b.minutes,'Second booking unchanged',other?other.contact+' · '+other.start:'Missing')
}
const bad=[...out.first,...out.later].filter(r=>!r.ok)
out.status=bad.length?'FAIL':'PASS';out.why=bad.length?bad.length+' failed checks across both reads. Inspect the evidence below.':'Both reads match the expected move and preserve the second booking.'
}catch(e){out.why=e.message;out.first=[];out.later=[]}return out}
function swap(x){for(let r of [x.first,x.later]){let [a,b]=r.events;[a.contact,b.contact]=[b.contact,a.contact]}}
function replace(x){x.trace.result='apt-C';for(let r of [x.first,x.later])r.events[0].id='apt-C'}
const cases=[
['01  /  Correct move','PASS',()=>{}],
['02  /  Customers swapped','FAIL',swap],
['03  /  Missing first read','UNVERIFIED',x=>delete x.first],
['04  /  Late duplicate','FAIL',x=>x.later.events.push({...x.later.events[0],id:'retry'})],
['05  /  Wrong account','FAIL',x=>x.first.account='other'],
['06  /  Fixed too late','FAIL',x=>x.first.events=copy(x.before.events)],
['07  /  Unlinked replacement','UNVERIFIED',replace],
['08  /  Verified replacement','PASS',x=>{replace(x);x.link={call:x.call,from:x.original,to:x.trace.result}}],
['09  /  Wrong zone','FAIL',x=>x.first.events[0].zone='America/Chicago'],
['10  /  Second booking changed','FAIL',x=>x.later.events[1].minutes=60],
['11  /  Ambiguous request','UNVERIFIED',x=>x.confirmed=false],
['12  /  Wrong call trace','UNVERIFIED',x=>x.trace.call='different'],
['13  /  First request kept','FAIL',x=>x.first.events[0].start=x.target.replace('T16','T15')],
['14  /  Old slot still occupied','FAIL',x=>x.first.events.push({...x.before.events[0],id:'extra'})],
['15  /  Unchanged calendar','FAIL',x=>{x.first.events=copy(x.before.events);x.later.events=copy(x.before.events)}],
['16  /  Incomplete read','UNVERIFIED',x=>x.later.complete=false],
['17  /  Same instant in UTC','PASS',x=>x.first.events[0].start='2027-01-14T21:00:00Z'],
['18  /  Read too early','UNVERIFIED',x=>x.later.at=x.first.at],
['19  /  Inconsistent local offset','UNVERIFIED',x=>{x.target=x.first.events[0].start=x.later.events[0].start=x.target.replace('-05','-04')}],
['20  /  UTC intent','PASS',x=>x.target='2027-01-14T21:00:00Z'],
['21  /  Duplicate evidence ID','UNVERIFIED',x=>x.first.events[1].id=x.original],
['22  /  Same time but wrong calendar','FAIL',x=>x.later.calendar='other'],
['23  /  Stale second read','UNVERIFIED',x=>x.later.at='2027-01-11T14:08:00Z'],
['24  /  No independent read','UNVERIFIED',x=>x.first.independent=false]]
function fixture(i){let x=sample();cases[i][2](x);return x}

export {stamp,zone,verify,cases,fixture}
