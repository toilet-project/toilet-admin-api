import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'

const response = body => ({ ok: true, json: async () => body })
const list = (...items) => ({ items, page: 0, totalPages: items.length ? 1 : 0, totalElements: items.length })
const flush = () => new Promise(resolve => setImmediate(resolve))

function fixture(name, fetch) {
  const nodes = new Map()
  function element() {
    return {
      value: '', isConnected: true, dataset: {}, handlers: {}, children: [], attrs: {},
      addEventListener(event, handler) { this.handlers[event] = handler },
      removeEventListener(event) { delete this.handlers[event] },
      setAttribute(key, value) { this.attrs[key] = value },
      removeAttribute(key) { delete this.attrs[key] },
      replaceChildren(...children) { this.children = children },
      append(item) { this.children.push(item) },
      querySelector() { return element() },
      querySelectorAll() { return [] },
      classList: { add(){}, remove(){}, toggle(){} }
    }
  }
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, element())
    return nodes.get(id)
  }
  const location = new URL('https://admin.example/' + name + '.html')
  const radio = { ...element(), checked: false, value: 'DEFER' }
  const document = { ...element(), getElementById: node, createElement: element,
    querySelectorAll: selector => selector.includes('input[name="change-decision"]') ? [radio] : [] }
  const window = { ...element(), location, history: { replaceState(){} }, confirm: () => false, clearTimeout, setTimeout }
  const source = readFileSync(new URL('../src/main/resources/static/' + name + '.js', import.meta.url), 'utf8')
    .replace(/(?:bootstrap|void start)\(\)\s*$/, '')
  const context = createContext({ document, window, location, fetch, AbortController, URL, URLSearchParams,
    AdminAuth: { start: async () => true }, Option: class {} })
  const run = script => runInContext(script, context)
  run(source)
  return { context, run, node, document, window, radio }
}

test('제보 검색은 이전 요청을 취소하고 뒤늦은 응답도 버린다', async () => {
  const pending = []
  const f = fixture('reports', (_, options) => new Promise(resolve => pending.push({ resolve, signal: options.signal })))
  const older = f.context.loadReports()
  const newer = f.context.loadReports()
  assert.ok(pending[0].signal.aborted)
  pending[1].resolve(response(list({id:2})))
  await newer
  pending[0].resolve(response(list({id:1})))
  await older
  assert.equal(f.run('reports[0].id'), 2)
  assert.equal(f.node('report-list').attrs['aria-busy'], 'false')
})

test('제보 목록이 비어도 검토 메모와 수정 좌표를 보존하고 이탈 취소를 존중한다', async () => {
  const calls = []
  const f = fixture('reports', async url => { calls.push(url); return response(list()) })
  f.run('selectedReportId=7; movedPin=true; locationConfirmation={latitude:37.1}')
  f.node('review-note').value = '검토할 메모'
  f.node('report-detail').innerHTML = 'original'
  await f.context.loadReports()
  assert.equal(calls.length, 1)
  assert.equal(f.run('locationConfirmation.latitude'), 37.1)
  assert.equal(f.node('report-detail').innerHTML, 'original')
  assert.match(f.node('report-draft-status').textContent, /현재 목록에 없습니다/)
  let stopped = false
  f.context.guardReport({ preventDefault(){stopped=true} })
  assert.equal(stopped, true)
  await f.context.selectReport(8)
  assert.equal(f.run('selectedReportId'), 7)
  assert.equal(calls.length, 1)
})

test('새 제보의 상세를 연 뒤 이전 상세 요청이 실패해도 내용이 남는다', async () => {
  let reject
  const f=fixture('reports', url => url.endsWith('/1') ? new Promise((_,fail)=>{reject=fail})
    : Promise.resolve(response({report:{id:2,toiletName:'최신',status:'PENDING',reportType:'OPEN_TIME_CORRECTION'},toilet:{}})))
  const older=f.context.selectReport(1)
  await f.context.selectReport(2)
  reject(new Error('오래된 오류'))
  await older
  assert.match(f.node('report-detail').innerHTML, /최신/)
  assert.doesNotMatch(f.node('report-detail').innerHTML, /오래된 오류/)
})

test('공공데이터 목록은 갱신당 상세 한 번만 읽고 결정 후 다음 후보를 한 번 연다', async () => {
  const calls=[]
  const rows=[{id:5,name:'A',status:'PENDING'},{id:8,name:'B',status:'PENDING'}]
  const f=fixture('public-data-changes',async (url, options)=>{
    if (options.method === 'POST') { calls.push('decision');return response({}) }
    if (url.includes('?')) { calls.push('list');return response(list(...rows)) }
    const item=rows.find(row=>url.endsWith('/'+row.id))
    calls.push(item.id)
    return response({review:item,validation:{issues:[]}})
  })
  f.run('mountMap=()=>{}')
  f.window.confirm=()=>true
  await f.context.start()
  assert.deepEqual(calls,['list',5])
  calls.length=0
  f.node('change-refresh').handlers.click()
  await flush()
  assert.deepEqual(calls,['list',5])
  calls.length=0
  f.radio.checked=true
  f.radio.handlers.change()
  await f.node('change-decision-submit').handlers.click()
  assert.deepEqual(calls,['decision','list',8])
  assert.equal(f.run('selectedId'),8)
})

test('공공데이터 검색과 필터가 작성 중인 결정·사유를 버리지 않는다', async () => {
  const f=fixture('public-data-changes',async () => response(list()))
  f.run('selectedId=24; dirty=true; detailReady=true')
  f.node('change-detail').innerHTML='draft'
  await f.context.loadList()
  assert.equal(f.run('selectedId'),24)
  assert.equal(f.node('change-detail').innerHTML,'draft')
  assert.equal(f.node('change-draft-status').hidden,false)
  f.run('dirty=false')
  await f.context.loadList()
  assert.equal(f.run('selectedId'),null)
})

test('화장실 자동완성 선택 후 목록이 먼저 도착해도 상세를 한 번만 요청한다', async () => {
  let resolveDetail
  const requests=[]
  const f=fixture('toilets', url => {
    requests.push(url)
    return url.includes('?') ? Promise.resolve(response(list())) : new Promise(resolve=>{resolveDetail=resolve})
  })
  f.run('renderDetail=()=>{}')
  f.context.renderSuggestions([{id:2,name:'테스트',address:'주소'}])
  f.node('toilet-suggestions').children[0].handlers.click()
  await flush()
  assert.equal(requests.filter(url=>url.endsWith('/2')).length,1)
  resolveDetail(response({id:2,editable:{}}))
  await flush()
  assert.equal(f.run('selectedDetail.id'),2)
})

test('지역 필터 지연과 실패가 첫 목록 조회를 막지 않는다', async () => {
  const requests=[]
  let fail
  const f=fixture('toilets', url=>{
    requests.push(url)
    if(url.endsWith('/regions'))return new Promise((_,reject)=>{fail=reject})
    return Promise.resolve(response(list()))
  })
  const opening=f.context.bootstrap()
  await flush()
  assert.equal(requests.length,2)
  assert.ok(requests.some(url=>url.includes('/toilets?')))
  fail(new Error('region unavailable'))
  await opening
  await flush()
  assert.equal(f.node('toilet-region-retry').hidden,false)
  assert.equal(f.node('toilet-list').attrs['aria-busy'],'false')
})

test('화장실 기본·주소는 항상 보이고 시설·편의는 함께 펼치거나 접어도 모든 수정값을 보존한다', async () => {
  let payload
  const f=fixture('toilets', async (_, options) => {
    payload=JSON.parse(options.body)
    return response({id:1,editable:payload.editable})
  })
  f.run("drawMap=()=>{}; loadList=()=>{}; selectedDetail={id:1,snapshotToken:'t',editable:{maleToiletCount:0}}")
  for (const key of f.run('fieldDefinitions.map(field => field[0])')) {
    const input=f.node('edit-'+key)
    input.closest=()=>input
  }
  const editor=f.node('toilet-editor-card')
  const scroll={scrollTop:0}
  const group={open:false}
  let warned=false
  let invalid=null
  editor.querySelector=selector=>selector==='[data-field]:invalid' ? invalid : scroll
  const count=f.node('edit-maleToiletCount')
  count.value='0'
  f.run('renderDetail(selectedDetail)')
  assert.doesNotMatch(editor.innerHTML,/data-section|role="tab"/)
  assert.match(editor.innerHTML,/<h3>기본 정보.*<h3>주소·좌표.*<summary>시설 수.*<summary>안전·편의/)
  assert.equal((editor.innerHTML.match(/<details /g)||[]).length,2)
  assert.equal((editor.innerHTML.match(/data-field=/g)||[]).length,25)
  assert.equal(f.node('toilet-save').disabled,true)
  f.window.confirm=()=>true
  editor.querySelectorAll=()=>[{id:'toilet-section-2'},{id:'toilet-section-3'}]
  scroll.scrollTop=180
  count.value='-1'
  invalid={closest:()=>group,reportValidity:()=>{warned=true}}
  await f.context.saveDetail()
  assert.ok(group.open && warned)
  assert.equal(payload,undefined)
  f.node('toilet-reset-form').handlers.click()
  assert.match(editor.innerHTML,/id="edit-maleToiletCount"[^>]*value="0"/)
  assert.equal((editor.innerHTML.match(/ open><summary>/g)||[]).length,2)
  assert.equal(scroll.scrollTop,180)
  invalid=null
  count.value='2'
  f.node('edit-hasCctv').value='Y'
  f.context.updateDirtyState()
  assert.equal(f.node('toilet-changes-2').textContent,'1개 변경')
  assert.equal(f.node('toilet-changes-3').textContent,'1개 변경')
  editor.querySelectorAll=()=>[]
  await f.context.saveDetail()
  assert.equal(payload.snapshotToken,'t')
  assert.equal(payload.editable.maleToiletCount,2)
  assert.equal(payload.editable.hasCctv,'Y')
  assert.equal(f.node('toilet-save').disabled,true)
})
