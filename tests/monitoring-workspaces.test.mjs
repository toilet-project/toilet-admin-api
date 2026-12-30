import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import vm from 'node:vm'
import {createRequire} from 'node:module'

const assets = new URL('../src/main/resources/static/', import.meta.url)
const source = name => readFile(new URL(name,assets),'utf8')
const flush = () => new Promise(resolve=>setImmediate(resolve))

test('overview keeps Cloudflare alert sources, deferring detail-only queries',async()=>{
  const model = createRequire(import.meta.url)('../src/main/resources/static/cloudflare-monitor-model.js')
  const paths=[]
  const loader=model.createLoader({fetchJson:async path=>{
    paths.push(path)
    return {sections:{[path.split('/').pop()]:{status:'OK',data:{}}}}
  },onChange(){}})
  await loader.load(model.sourcesFor('overview'))
  assert.deepEqual(paths.map(path=>path.split('/').pop()),['usage','r2','workers','d1','traffic','objects','refresh'])
  assert.deepEqual(model.sourcesFor('cache','bots'),['bots'])
  assert.deepEqual(model.sourcesFor('cache','writes'),['writes'])
  assert.deepEqual(model.sourcesFor('health','d1'),['d1','storage'])
  assert.deepEqual(model.sourcesFor('health','operations'),['operations','host'])
  assert.deepEqual(model.sourcesFor('health','guide'),[])
  assert.equal(loader.states.storage.status,'idle')
  assert.equal(loader.states.host.status,'idle')
})

test('Cloudflare tabs expire with the original snapshot, monitoring interval and billing cycle',()=>{
  const {needsLoad}=createRequire(import.meta.url)('../src/main/resources/static/cloudflare-monitor-model.js')
  const now=Date.parse('2026-10-29T00:15:00Z')
  const recent={status:'loaded',receivedAt:now-100,checkedAt:'2026-10-29T00:14:29Z'}
  const r2={...recent,end:'2026-10-28T23:00:00Z'}
  assert.equal(needsLoad('r2',r2,now-1),false)
  assert.equal(needsLoad('r2',r2,now),true)
  assert.equal(needsLoad('usage',recent,now),false)
  assert.equal(needsLoad('usage',{...recent,checkedAt:'2026-10-29T00:10:00Z'},now),true)
  assert.equal(needsLoad('usage',{...recent,usagePeriodEnd:'2026-10-28T00:00:00Z'},now),true)
  assert.equal(needsLoad('usage',{status:'loading'},now),false)
  assert.equal(needsLoad('usage',{status:'idle'},now),true)
})

test('failed Cloudflare refresh suppresses old budget alerts and clears a previous billing cycle',async()=>{
  const model=createRequire(import.meta.url)('../src/main/resources/static/cloudflare-monitor-model.js')
  const previous={usagePeriodStart:'2099-09-29T00:00:00Z',usagePeriodEnd:'2099-10-28T00:00:00Z',costSummary:{observedSubtotalUsd:30}}
  let response=previous
  const loader=model.createLoader({fetchJson:async()=>response,onChange(){}})
  await loader.load(['usage'])
  response={...previous,status:'UNAVAILABLE'}
  await loader.load(['usage'])
  assert.equal(loader.bundle.usage,previous)
  const alerts=model.assess(loader.bundle.usage,{sections:{}},10,{states:loader.states})
  assert.ok(alerts.some(a=>a.id==='cost-unavailable'))
  assert.ok(!alerts.some(a=>a.id==='budget'))
  response={status:'UNAVAILABLE',usagePeriodStart:'2099-10-29T00:00:00Z'}
  await loader.load(['usage'])
  assert.equal(loader.bundle.usage,undefined)
  assert.equal(loader.states.usage.status,'error')
})

function fixture() {
  class Element {
    dataset={}; hidden=false; isConnected=true; value=''; children=[]; style={}; handlers={}; attrs={};
    classList={remove(){},add(){}}
    getAttribute(key){return this.attrs[key]}
    setAttribute(key,value){this.attrs[key]=value}
    addEventListener(type,fn){this.handlers[type]=fn}
    fire(type){return this.handlers[type]({target:this})}
    querySelector(selector){return get(selector.startsWith('#')?selector.slice(1):selector.split('"')[1])}
    querySelectorAll(){return []}
    contains(){return false}
    append(child){this.children.push(child)}
    replaceChildren(...children){this.children=children}
    remove(){this.isConnected=false}
    showModal(){this.open=true}
    close(){this.open=false;this.fire('close')}
    set innerHTML(value){
      this.html=value
      if(value.startsWith('<option')) this.value=value.match(/value="([^"]+)"/)[1]
    }
    get innerHTML(){return this.html}
  }
  const items=new Map(),get=key=>{
    if(!items.has(key)) items.set(key,new Element())
    return items.get(key)
  }
  const document=get('document')
  document.createElement=document.createElementNS=()=>new Element()
  const requests=[]
  const env={document,AbortSignal,AbortController,Intl,URLSearchParams,
    setInterval(){}, clearInterval(){}, clearTimeout, setTimeout, AdminAuth:{start:async()=>true},
    fetch:(url,{signal})=>new Promise(resolve=>requests.push({url,signal,send:data=>resolve({ok:true,json:async()=>data})})),
  }
  return {env,get,requests}
}

test('host timeline only mounts the visible seven days and ignores superseded responses',async()=>{
  const {env,get,requests}=fixture()
  const script=await source('host-monitor.js')
  const main=get('main')
  get('range').value='7'
  get('summary').hidden=true
  vm.runInNewContext(script.replace('export function','function')+'\nmountHostMonitor(main)',{...env,main})
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul'}).format(new Date())
  const snapshot={days:[{date:today,sampleCount:10}],assessment:{level:'OK',messages:[]},latest:{},generatedAt:Date.now(),status:'OK'}
  requests[0].send(snapshot)
  await flush()
  assert.equal(get('days').children.length,0)
  assert.equal(get('chart').children.length,1)
  get('range').value='30'
  get('range').fire('change')
  get('range').value='365'
  get('range').fire('change')
  assert.equal(requests[1].signal.aborted,true)
  requests[2].send(snapshot)
  await flush()
  requests[1].send({latest:null,message:'late'})
  await flush()
  assert.equal(get('content').hidden,false)
  get('table-mode').fire('click')
  assert.equal(get('days').children.length,7)
  assert.equal(get('page-label').textContent,'1–7 / 365일')
  get('days').children[0].children[0].children[0].fire('click')
  assert.equal(get('detail').open,true)
  get('close').fire('click')
  assert.equal(requests[3].signal.aborted,true)
  for(let i=0;i<52;i++) get('next').fire('click')
  assert.equal(get('days').children.length,1)
  assert.equal(get('next').disabled,true)
  assert.equal(requests.length,4)
})

test('API overview defers history until opened and cancels prior service requests',async()=>{
  const {env,get,requests}=fixture()
  const main=get('api-usage-shell')
  env.document.querySelector=()=>main
  get('au-tab-history').attrs['aria-controls']='au-monthly-panel'
  get('au-tab-overview').attrs['aria-controls']='au-overview-panel'
  get('au-monthly-panel').hidden=true
  const math=createRequire(import.meta.url)('../src/main/resources/static/api-usage-math.js')
  vm.runInNewContext(await source('api-usage.js'),{...env,window:{ApiUsageMath:math}})
  await flush()
  const services=['one','two'].map(id=>({
    definition:{id,name:id,metrics:[{unit:'건'}],timeZone:'Asia/Seoul'},
    status:'connected',periodStart:'2026-12-01',metrics:[{definition:{name:id,id,unit:'건',free:20},used:1,projected:3}]
  }))
  requests[0].send({checkedAt:'2026-12-29',services})
  await flush()
  assert.match(get('au-cards').innerHTML,/data-service="one"/)
  assert.equal(requests.length,1)
  get('au-tab-history').fire('click')
  assert.match(requests[1].url,/history\?service=one$/)
  get('au-history-service').value='two'
  get('au-history-service').fire('change')
  assert.equal(requests[1].signal.aborted,true)
  assert.match(requests[2].url,/history\?service=two$/)
  requests[2].send({checkedAt:'2026-12-29',months:[]})
  await flush()
  assert.match(get('au-history-content').innerHTML,/월별 수치/)
  get('au-tab-overview').fire('click')
  get('au-tab-history').fire('click')
  assert.equal(requests.length,3)
})
