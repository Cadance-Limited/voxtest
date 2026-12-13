import {strict as assert} from 'node:assert'
import {cases,fixture,verify} from './engine.mjs'
import {simulate} from './demo.mjs'
import {readFileSync} from 'node:fs'
const c=JSON.parse(readFileSync(new URL('./scenario.json',import.meta.url)))
let count=0
for(let [i,[name,expected]] of cases.entries()){
  assert.equal(verify(fixture(i)).status,expected,name);count++
}
console.log(count,'replay checks passed')
for(const i of [0,1,3,5,6,7,9,10,11,12,13,14,16,18,20]){
  const r=await simulate(c,i,undefined,i===0)
  assert.equal(r.status,cases[i][1],cases[i][0]+' '+r.why);count++
}
for(const fn of [x=>x.call.agent_id='other',x=>x.call.start_timestamp=1,x=>x.trace.target='wrong',x=>x.c.isolated=false,x=>x.c.control='missing',x=>x.reads[1].calendar='other']){
  assert.equal((await simulate(c,0,fn)).status,'UNVERIFIED');count++
}
import {adapters} from './runner.mjs'
import {listen} from './listener.mjs'
import {randomUUID} from 'node:crypto'
const sample={appointmentStatus:'confirmed',locationId:c.account,calendarId:c.calendar,id:c.original,contactId:c.contact,startTime:c.target,endTime:'2027-01-14T16:30:00-05:00'}
function fromEvents(events,other={}){
  return adapters(c,{},async(url,opts)=>{
    assert.equal(opts.headers.Version,'v3')
    if(url.includes('/locations/'))return Response.json({data:{location:{id:c.account,timezone:c.zone}}})
    assert.equal(new URL(url).searchParams.get('calendarId'),c.calendar)
    return Response.json({data:{events,...other}})
  }).snapshot()
}
assert.equal((await fromEvents([sample,{...sample,appointmentStatus:'cancelled'}])).events.length,1);count++
await assert.rejects(fromEvents([{...sample,appointmentStatus:'unknown'}]),/Unsupported/);count++
await assert.rejects(fromEvents([sample],{hasMore:true}),/Incomplete/);count++
await assert.rejects(adapters(c,{},async()=>new Response(null,{status:403})).snapshot(),/403/);count++
const workflow=JSON.parse(readFileSync(new URL('./n8n-trace.json',import.meta.url)))
const expr=workflow.nodes[1].parameters.jsonBody.slice(3,-2)
const map=new Function('$json','return '+expr)
const secret=randomUUID()
const body=map({call:'call',execution:55,confirmed:true,transcript:'must be omitted'})
assert(!body.includes('transcript'));count++
const received=await listen(secret,async port=>{
  const send=key=>fetch('http://127.0.0.1:'+port+'/trace',{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body})
  assert.equal((await send('incorrect')).status,401);count++
  await send(secret)
},0)
assert.equal(received.execution,'55');count++
console.log(count,'checks passed, including local HTTP trace')
