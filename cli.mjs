import fs from 'node:fs'
import {adapters,run,unknown} from './runner.mjs'
import {simulate} from './demo.mjs'
import {listen} from './listener.mjs'
import {cases} from './engine.mjs'
const mode=process.argv[2]||'demo', results=[]
const sample=JSON.parse(fs.readFileSync(new URL('./scenario.json',import.meta.url)))
if(mode==='demo'){
  for(const i of [0,1,3,6,7,12])results.push({test:cases[i][0],...await simulate(sample,i)})
}else if(mode==='stage'){
  const env=process.env
  if(!env.RETELL_API_KEY||!env.GHL_TOKEN||!(env.VOX_TOKEN?.length>=32))throw Error('Missing staging credentials or short local token')
  const c=JSON.parse(fs.readFileSync(process.argv[3],'utf8').replace(/^\uFEFF/,''))
  const r=await run(c,adapters(c,env),()=>listen(env.VOX_TOKEN,()=>console.log('Armed. Start ONE authorised staging call now. Waiting for n8n.')))
  results.push({test:'Staging check',...r})
  process.exitCode={PASS:0,FAIL:1,UNVERIFIED:2}[r.status]
}else throw Error('Use demo or stage <scenario.json>')
const stamp=new Date().toISOString()
const base='VoxTest-'+mode+'-'+stamp.replace(/[:.]/g,'-')
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
fs.writeFileSync(base+'.json',JSON.stringify({mode,stamp,results},null,2))
const card=r=>`<article><b class="${r.status}">${r.status}</b><h2>${esc(r.test)}</h2><p>${esc(r.why)}</p><small>${(r.observations||[]).map(esc).join(' / ')}</small>${r.first.length?'<table><tr><th>Assertion</th><th>First</th><th>Later</th></tr>'+r.first.map((a,i)=>'<tr><td>'+esc(a.name)+'</td><td>'+(a.ok?'OK':'Mismatch')+'</td><td>'+(r.later[i].ok?'OK':'Mismatch')+'</td></tr>').join('')+'</table>':''}</article>`
fs.writeFileSync(base+'.html',`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>VoxTest report</title><style>body{font:16px/1.5 system-ui;color:#143047;background:#eef3f6;max-width:850px;margin:4% auto;padding:14px}article{padding:24px;background:white;border-radius:16px;margin:20px 0;break-inside:avoid}b{float:right;color:#916008}.PASS{color:#087456}.FAIL{color:#b63534}h2{font-size:18px;margin:0}table{width:100%;text-align:left;margin-top:18px}td,th{border-bottom:1px solid #ddd;padding:6px}small{overflow-wrap:anywhere}</style><h1>VoxTest / ${mode==='demo'?'Simulated release':'Staging release'}</h1>${stamp} · ${mode==='demo'?'Fictional data and accelerated clock':'One isolated calendar'}${results.map(card).join('')}Scope limited to observed active events. Review mismatches and sync delays before deciding to release.`)
for(const r of results)console.log(r.test,r.status,r.why)
console.log(base+'.html')
