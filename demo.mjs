import {adapters,run} from './runner.mjs'
import {fixture} from './engine.mjs'
import {listen} from './listener.mjs'
import {randomUUID} from 'node:crypto'
export async function simulate(config,i,change=()=>{},transport=false){
  const x=fixture(i), c={...config,isolated:true,fullWindowConfirmed:true}
  let clock=Date.parse(x.before.at),index=0
  const trace={...x.trace,execution:'exec_1',link:x.link,confirmed:x.confirmed,target:x.target,zone:x.zone}
  const call={call_id:x.call,agent_id:c.agent,start_timestamp:clock+1000,end_timestamp:Date.parse(x.ended),call_status:'ended'}
  const reads=[x.before,x.first,x.later]
  change({c,call,trace,reads})
  const mock=async url=>{
    if(url.includes('retellai.com'))return Response.json(call)
    if(url.includes('/locations/'))return Response.json({location:{id:c.account,timezone:c.zone}})
    const r=reads[index++]
    return Response.json({events:r.events.map(e=>({id:e.id,locationId:r.account,calendarId:r.calendar,contactId:e.contact,appointmentStatus:'confirmed',startTime:e.start,endTime:new Date(Date.parse(e.start)+e.minutes*60000).toISOString()}))})
  }
  const now=()=>clock
  const receive=async()=>{
    clock=Date.parse(x.ended)+5000
    if(!transport)return trace
    const token=randomUUID()
    return listen(token,async port=>{
      const res=await fetch('http://127.0.0.1:'+port+'/trace',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(trace)})
      if(res.status!==202)throw Error('Trace rejected')
    },0)
  }
  return run(c,adapters(c,{},mock,now),receive,now,async ms=>{clock+=ms})
}
