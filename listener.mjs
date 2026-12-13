import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
export function listen(secret,ready,port=8787){
  return new Promise((resolve,reject)=>{
    const expected=Buffer.from('Bearer '+secret)
    let used=false
    const server=createServer(async(req,res)=>{
      const reply=n=>{res.writeHead(n,{'Connection':'close'});res.end()}
      const actual=Buffer.from(req.headers.authorization||'')
      if(actual.length!==expected.length||!timingSafeEqual(actual,expected))return reply(401)
      if(req.method!=='POST'||req.url!=='/trace'||!req.headers['content-type']?.startsWith('application/json'))return reply(400)
      try{
        let body=''
        for await(const chunk of req){body+=chunk;if(body.length>4096)return reply(413)}
        const t=JSON.parse(body)
        if(used||!t?.call||!t.execution)return reply(400)
        used=true
        reply(202)
        clearTimeout(timer);server.close();resolve(t)
      }catch{reply(400)}
    })
    const timer=setTimeout(()=>{server.close();reject(Error('No n8n trace in ten minutes'))},600000)
    server.on('error',()=>{clearTimeout(timer);reject(Error('Local listener unavailable'))})
    server.listen(port,'127.0.0.1',()=>ready(server.address().port))
  })
}
