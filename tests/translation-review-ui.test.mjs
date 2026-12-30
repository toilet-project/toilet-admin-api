import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'

const read = file => readFileSync(new URL('../src/main/resources/static/' + file, import.meta.url), 'utf8')
const source = read('translation-review.js')
const item = {toiletId:37, name:'<시설>', state:'REVIEW', reasonCode:'REVIEW', reasonLabel:'이전 검토 · 원인 미기록',
  observedLabel:'주소 없음', locales:[{locale:'en', hasName:true, hasAddress:false, status:'NAME_ONLY'}]}
const report = {items:[item], page:0, total:6, totalPages:2, summary:{review:2, pending:4, total:6}}
async function visit(authorized=true, listHeight=0) {
  const calls = [], controls = new Map(), events = {}
  const el = id => {
    if (!controls.has(id)) controls.set(id, {value:'', dataset:{}, querySelectorAll:() => [],
      setAttribute(k,v){this[k]=v}, addEventListener(k,fn){this[k]=fn}})
    return controls.get(id)
  }
  const filters = ['ALL','REVIEW','PENDING'].map(queue => Object.assign(el(queue), {
    dataset:{queue}, querySelector:() => el(queue+'-count')
  }))
  const main = {querySelector:el, querySelectorAll:() => filters}
  const rejected = []
  el('#tr-rows').clientHeight = listHeight
  runInNewContext(source, {
    document:{querySelector:() => main, addEventListener(k,fn){events[k]=fn}},
    AdminAuth:{start:async()=>authorized, reject:s=>rejected.push(s)},
    AdminLoading:{rows:()=>4,start(){},finish(){}},
    fetch:(url,options)=>new Promise(resolve=>calls.push({url,options,
      respond:(data,status=200)=>resolve({status,ok:status===200,json:async()=>data})})),
    URLSearchParams, AbortController, AbortSignal, clearTimeout, setTimeout
  })
  await tick()
  return {calls,el,events,rejected}
}

test('shared navigation and feature catalogue link to a read-only workspace', () => {
  for (const file of ['admin-shell.js','index.html','features.html']) assert.match(read(file), /\/translation-review\.html/)
  assert.match(read('translation-review.html'), /data-admin-route/)
  assert.doesNotMatch(source, /\b(?:POST|PUT|PATCH|DELETE)\b/)
})

test('only authenticated reads, escaped content and stale request cancellation', async () => {
  assert.equal((await visit(false)).calls.length,0)
  const {calls,el,events} = await visit()
  assert.match(calls[0].url,/^\/api\/admin\/v1\/translation-review\?queue=ALL&q=&page=0&size=4$/)
  assert.equal(calls[0].options.credentials,'include')
  assert.equal(calls[0].options.cache,'no-store')
  calls[0].respond(report)
  await tick()
  assert.match(el('#tr-detail').innerHTML,/&lt;시설&gt;/)
  assert.match(el('#tr-detail').innerHTML,/직접 검토/)
  assert.match(el('#tr-rows').innerHTML,/주소 없음/)
  assert.doesNotMatch(el('#tr-rows').innerHTML,/원인 미기록/)
  assert.match(el('#tr-detail').innerHTML,/원인 미기록/)
  assert.equal(el('PENDING-count').textContent,'4')
  void el('#tr-next').onclick()
  assert.match(calls[1].url,/page=1/)
  el('#tr-search').value='청사&공원'
  el('PENDING').click()
  assert.equal(calls[1].options.signal.aborted,true)
  const params = new URLSearchParams(calls[2].url.split('?')[1])
  assert.equal(params.get('q'),'청사&공원')
  assert.equal(params.get('page'),'0')
  assert.equal(params.get('queue'),'PENDING')
  calls[2].respond({...report,items:[{...item,state:'WAITING',reasonCode:'AUTO_ADDR_V2',reasonLabel:'주소 자동 보완 대기'}]})
  await tick()
  calls[1].respond(report)
  await tick()
  assert.match(el('#tr-detail').innerHTML,/자동 보완 대기/)
  void el('#tr-refresh').onclick()
  events['admin:before-route-change']()
  assert.equal(calls[3].options.signal.aborted,true)
})

test('only whole facility rows are requested for the measured list height', async () => {
  for (const [height, count] of [[735,11],[567,8],[199,3],[1600,16]]) {
    const {calls} = await visit(true, height)
    assert.equal(new URL(calls[0].url, 'https://admin.example').searchParams.get('size'), String(count))
  }
})

test('ordinary limits are distinct from address recovery and lookup failure is not zero', async () => {
  const {calls,el,rejected} = await visit()
  calls[0].respond({...report,items:[{...item,state:'WAITING',reasonCode:'LIMIT',reasonLabel:'사용 한도 대기'}]})
  await tick()
  assert.match(el('#tr-rows').innerHTML,/사용 한도 대기/)
  assert.doesNotMatch(el('#tr-rows').innerHTML,/자동 보완/)
  void el('#tr-refresh').onclick()
  calls[1].respond(null,503)
  await tick()
  assert.equal(el('ALL-count').textContent,'—')
  assert.equal(el('#tr-status').textContent,'조회 실패')
  void el('#tr-refresh').onclick()
  calls[2].respond(null,403)
  await tick()
  assert.deepEqual(rejected,[403])
})
