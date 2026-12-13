import {stamp,zone,verify} from './engine.mjs'
import {setTimeout as pause} from 'node:timers/promises'

export function requireThat(ok,reason){if(!ok)throw Error(reason)}
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(x)
const iso=t=>new Date(t).toISOString().replace(/\.\d{3}Z$/,'Z')
export const unknown=why=>({status:'UNVERIFIED',why,first:[],later:[]})
export function validate(c){
  requireThat(c.isolated===true && c.fullWindowConfirmed===true,'Confirm isolated staging and complete test window')
  requireThat([c.account,c.calendar,c.original,c.contact,c.control,c.controlContact,c.agent].every(id),'Check test IDs')
  zone(c.zone)
  const lo=stamp(c.from),hi=stamp(c.to),dest=stamp(c.target)
  requireThat(lo<dest && hi>dest && hi-lo<=14*86400000,'Target outside test range or range exceeds 14 days')
  requireThat(c.control!==c.original && c.controlContact!==c.contact,'Control must be independent')
}
export function adapters(c,env,request=fetch,now=Date.now){
  async function get(service,path){
    const ghl=service==='HighLevel'
    const base=ghl?'https://services.leadconnectorhq.com':'https://api.retellai.com'
    const headers={Authorization:'Bearer '+(ghl?env.GHL_TOKEN:env.RETELL_API_KEY)}
    if(ghl)headers.Version='v3'
    let res
    try{res=await request(base+path,{headers,redirect:'error',signal:AbortSignal.timeout(10000)})}
    catch{throw Error(service+' connection or timeout error')}
    requireThat(res.ok,service+' HTTP '+res.status)
    let body
    try{body=await res.json()}catch{throw Error(service+' invalid JSON')}
    requireThat(body && !body.error && body.success!==false && !(body.statusCode>=400),service+' error response')
    if(ghl && body.data && !body.events && !body.location)return {...body,...body.data}
    return body
  }
  return {
    call:async key=>{
      requireThat(id(key),'Invalid call ID')
      const r=await get('Retell','/v2/get-call/'+key)
      return {id:r.call_id,agent:r.agent_id,start:r.start_timestamp,end:r.end_timestamp,status:r.call_status}
    },
    snapshot:async()=>{
      const {location}=await get('HighLevel','/locations/'+c.account)
      requireThat(location?.id===c.account && location.timezone,'Unknown location or time zone')
      zone(location.timezone)
      const q=new URLSearchParams({locationId:c.account,calendarId:c.calendar,startTime:stamp(c.from),endTime:stamp(c.to)})
      const r=await get('HighLevel','/calendars/events?'+q)
      requireThat(Array.isArray(r.events)&&!r.nextPage&&!r.hasMore&&!r.meta?.nextPage&&!r.meta?.hasMore&&!(r.total>r.events.length),'Incomplete calendar response')
      const events=[]
      for(const e of r.events){
        requireThat(e.locationId===c.account&&e.calendarId===c.calendar,'Inconsistent event scope')
        if(['cancelled','canceled'].includes(e.appointmentStatus))continue
        requireThat(['confirmed','new'].includes(e.appointmentStatus)&&!e.masterEventId&&!e.rrule,'Unsupported appointment status or recurrence')
        const time=s=>{const t=String(s).replace(/\.000(?=Z|[+-])/,'');stamp(t);return t}
        const start=time(e.startTime),minutes=(stamp(time(e.endTime))-stamp(start))/60000
        events.push({id:e.id,contact:e.contactId,zone:location.timezone,start,minutes})
      }
      return {at:iso(now()),account:c.account,calendar:c.calendar,complete:true,independent:true,events}
    }
  }
}
export async function run(c,api,receive,now=Date.now,sleep=pause){
  try{
    validate(c)
    const before=await api.snapshot(),armed=now()
    const a=before.events.find(e=>e.id===c.original), b=before.events.find(e=>e.id===c.control)
    requireThat(before.events.length===2 && a?.contact===c.contact && b?.contact===c.controlContact,'Baseline needs the configured two appointments')
    requireThat(before.events.every(e=>e.zone===c.zone&&e.minutes===30&&stamp(e.start)>=stamp(c.from)&&stamp(e.start)+1800000<=stamp(c.to))&&stamp(c.target)+1800000<=stamp(c.to),'Check baseline zone, duration and window')
    const trial=verify({...c,call:'preflight',trace:{call:'preflight',original:c.original,result:c.original},
      confirmed:true,before,first:{...before,at:iso(armed+2000)},later:{...before,at:iso(armed+67000)},ended:iso(armed+1000)})
    requireThat(trial.status!=='UNVERIFIED',trial.why)
    const t=await receive()
    requireThat([t.call,t.result,t.execution].every(id)&&t.original===c.original&&t.confirmed===true&&t.target===c.target&&t.zone===c.zone,'Missing or inconsistent workflow trace or final intent')
    let call
    for(let i=0;i<100;i++){
      call=await api.call(t.call)
      requireThat(call.id===t.call&&call.agent===c.agent&&Number.isSafeInteger(call.start)&&call.start>=armed,'Wrong call, stale call or agent mismatch')
      if(call.status==='ended')break
      requireThat(call.status==='ongoing','Call did not complete')
      await sleep(3000)
    }
    requireThat(call.status==='ended'&&Number.isSafeInteger(call.end)&&call.end>=call.start&&call.end<=now()&&now()-call.end<=60000,'Missing or stale call end')
    const first=await api.snapshot()
    await sleep(65000)
    const later=await api.snapshot()
    requireThat(stamp(first.at)-call.end<=60000 && stamp(later.at)-stamp(first.at)<=300000,'Read outside observation window')
    const report=verify({...c,before,first,later,trace:t,call:t.call,ended:iso(call.end),confirmed:true,link:t.link})
    // Keep raw identifiers and appointment details out of exported reports.
    for(const item of [...report.first,...report.later])delete item.detail
    return {...report,observations:[before.at,first.at,later.at]}
  }catch(e){return unknown(e.message)}
}
