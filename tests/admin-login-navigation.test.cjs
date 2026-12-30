const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { installAuth } = require('./helpers/admin-auth.cjs')

const staticRoot = path.resolve(__dirname, '../src/main/resources/static')
const html = fs.readFileSync(path.join(staticRoot, 'index.html'), 'utf8')
const source = fs.readFileSync(path.join(staticRoot, 'dashboard.js'), 'utf8')
const model = fs.readFileSync(path.join(staticRoot, 'admin-home-model.js'), 'utf8')
const homeMarkup = html.slice(html.indexOf('<main class="dashboard-shell home-shell"'), html.lastIndexOf('</main>'))
const allIds = ['auth-retry', ...[...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])]
const homeIds = [...homeMarkup.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
const destinationHtml = fs.readFileSync(path.join(staticRoot, 'toilets.html'), 'utf8')
const destinationMarkup = destinationHtml.slice(destinationHtml.indexOf('<main id="toilet-shell"'), destinationHtml.lastIndexOf('</main>'))
const destinationIds = [...destinationMarkup.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])
const homeEndpoints = [
  '/api/admin/v1/cloudflare/usage', '/api/admin/v1/service-analytics/overview',
  '/api/admin/v1/dashboard', '/api/admin/v1/reports/search',
  '/api/admin/v1/data-quality/duplicate-coordinates', '/api/admin/v1/regions',
  '/api/admin/v1/operations/status', '/api/admin/v1/operations/host',
]

function element() {
  return {
    hidden: false, disabled: false, textContent: '', innerHTML: '', value: '',
    isConnected: true, dataset: {}, style: { setProperty() {} },
    classList: { add() {}, toggle() {} },
    setAttribute() {}, addEventListener() {}, replaceChildren() {},
    closest() { return this },
  }
}

function dataFor(pathname) {
  switch (pathname) {
    case '/api/v1/auth/me': return { roles: ['ADMIN'], accessTokenExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString() }
    case '/api/admin/v1/operations/status': return { admin: {status: 'UP'}, publicApi: {status: 'UP'}, database: {status: 'UP'}, batch: {status: 'UP'} }
    case '/api/admin/v1/operations/host': return { status: 'OK', generatedAt: new Date().toISOString(), latest: {cpuPercent: 1, memoryPercent: 1, diskPercent: 1} }
    case '/api/admin/v1/cloudflare/usage': return { available: true, metrics: [], message: 'OK' }
    case '/api/admin/v1/service-analytics/overview': return { status: 'UP', available: true, data: {realtime:{activeUsers:1}} }
    case '/api/admin/v1/dashboard': return { from: '2026-10-03', to: '2026-10-09', batch: {successfulRuns: 1, failedRuns: 0, insertedRecords: 0, updatedRecords: 0} }
    case '/api/admin/v1/reports/search':
    case '/api/admin/v1/data-quality/duplicate-coordinates':
    case '/api/admin/v1/regions': return { items: [], page: 0, totalElements: 0, totalPages: 0 }
    default: throw new Error(`Unexpected request: ${pathname}`)
  }
}

// Run the shipped code unchanged apart from observing its bootstrap promise.
// Deferred requests deliberately ignore cancellation to model an already queued response.
async function workspace({search = '', reply, delayedPath, delayJson = false, delayedStatus = 200, authStatus = 200, authError, roles = ['ADMIN']} = {}) {
  const elements = new Map(allIds.map(id => [id, element()]))
  elements.get('auth-shell').hidden = true
  const homeRoot = element(), card = element(), events = new Map(), requests = [], missingLookups = [], timers = new Map()
  let currentHomeRoot = homeRoot, release, timerId = 0, delayUsed = false
  const authReply = {status: authStatus, error: authError, roles}
  const periods = [1, 7, 30].map(days => ({
    ...element(), dataset: { period: String(days) },
    addEventListener(event, callback) { this[event] = callback },
  }))
  const queues = ['reports', 'coordinates', 'regions'].map(reviewType => ({
    ...element(), dataset: { reviewType },
    addEventListener(event, callback) { this[event] = callback },
  }))
  const delay = new Promise(resolve => { release = resolve })
  const document = {
    hidden: false,
    getElementById(id) {
      const target = elements.get(id) || null
      if (!target) missingLookups.push(id)
      return target
    },
    querySelector(selector) {
      if (selector === 'main[data-admin-page="home"]') return currentHomeRoot.isConnected ? currentHomeRoot : null
      if (selector === '.analytics-home-card') return currentHomeRoot.isConnected ? card : null
      return null
    },
    querySelectorAll(selector) { return selector === '[data-period]' ? periods : selector === '[data-review-type]' ? queues : [] },
    addEventListener(name, handler, options) {
      if (!events.has(name)) events.set(name, [])
      events.get(name).push({handler, once: options?.once})
    },
    createElement: element,
  }
  const context = vm.createContext({
    ResizeObserver: class { observe() {} disconnect() {} },
    document, window: {location:{search}}, console, URL, URLSearchParams, AbortSignal, AbortController, DOMException,
    setTimeout(handler) { timers.set(++timerId, handler); return timerId },
    clearTimeout(id) { timers.delete(id) },
    fetch: async (url, options) => {
      const target = new URL(url, 'https://admin.geupddong.com')
      const {pathname} = target
      requests.push({pathname, query: target.searchParams, signal: options?.signal})
      const isDelayed = !delayUsed && (typeof delayedPath === 'function' ? delayedPath(target) : pathname === delayedPath)
      if (isDelayed) delayUsed = true
      if (isDelayed && !delayJson) await delay
      if (pathname === '/api/v1/auth/me' && authReply.error) throw authReply.error
      const status = pathname === '/api/v1/auth/me' ? authReply.status : isDelayed ? delayedStatus : 200
      return { status, ok: status === 200, json: async () => {
        if (isDelayed && delayJson) await delay
        return pathname === '/api/v1/auth/me' ? {roles: authReply.roles} : (reply?.(target) ?? dataFor(pathname))
      } }
    },
  })
  installAuth(context)
  vm.runInContext(model, context, {filename: 'admin-home-model.js'})
  assert(/\bbootstrap\(\)\s*$/.test(source))
  vm.runInContext(source.replace(/\bbootstrap\(\)\s*$/, 'globalThis.bootstrapResult = bootstrap()'), context, {filename: 'dashboard.js'})
  const initialBootstrap = context.bootstrapResult
  const flush = () => new Promise(setImmediate)
  await flush()
  return {
    elements, requests, missingLookups, timers, context, homeRoot, release, flush, periods, queues,
    finished: () => initialBootstrap,
    setAuthentication(reply) { Object.assign(authReply, reply) },
    async revisitHome() {
      for (const id of destinationIds) elements.delete(id)
      for (const id of homeIds) elements.set(id, element())
      currentHomeRoot = element()
      // PJAX loads revisited scripts as modules, with a fresh lexical scope.
      vm.runInContext(`(() => {${source.replace(/\bbootstrap\(\)\s*$/, 'globalThis.revisitResult = bootstrap()')}\n})()`, context, {filename: 'dashboard.js?adminRoute=2'})
      await context.revisitResult
    },
    navigate() {
      for (const event of events.get('admin:before-route-change') || []) event.handler()
      events.set('admin:before-route-change', (events.get('admin:before-route-change') || []).filter(event => !event.once))
      homeRoot.isConnected = false
      for (const id of homeIds) elements.delete(id)
      for (const id of destinationIds) elements.set(id, element())
      // The destination's ADMIN authentication is successful.
      elements.get('auth-shell').hidden = true
      elements.get('dashboard-shell').hidden = false
    },
  }
}

test('loaded home continues to render data and permits navigation', async () => {
  const view = await workspace()
  await view.finished()
  assert.match(view.elements.get('home-status').textContent, /조회/)
  assert.equal(view.elements.get('refresh').disabled, false)
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.equal(view.timers.size, 1, 'Host polling is scheduled while home is active')
  view.navigate()
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.equal(view.timers.size, 0, 'Home polling is removed when leaving')
})

const usagePath = '/api/admin/v1/cloudflare/usage'
const lastUsage = {
  available: true, refreshing: true, stale: true, checkedAt: '2026-12-30T00:00:00Z',
  metrics: [{id: 'r2-a', used: 275, included: 1000, status: 'OK'}],
}
function delayedUsage(initial, delayedStatus = 200) {
  return workspace({
    reply: url => url.pathname === usagePath && url.searchParams.get('background') === 'true' ? initial : undefined,
    delayedPath: url => url.pathname === usagePath && !url.searchParams.has('background'),
    delayedStatus,
  })
}

test('usage shows dated values without blocking the other cards, and shares one refresh', async () => {
  const view = await delayedUsage(lastUsage)
  const note = view.elements.get('cloudflare-note')
  assert.match(note.textContent, /기준 · 최신 이용량 확인 중/)
  assert.match(view.elements.get('cloudflare-quotas').innerHTML, /27.5%/)
  assert.equal(view.elements.get('refresh').disabled, false)
  assert.equal(view.elements.get('home-status').textContent, 'Cloudflare 확인 중')
  const retry = view.context.window.AdminHomeRefresh()
  await view.flush()
  assert.deepEqual(view.requests.filter(r => r.pathname === usagePath).map(r => r.query.get('background')), ['true', null])
  view.release()
  await Promise.all([retry, view.finished()])
  assert.doesNotMatch(note.textContent, /확인 중/)
  assert.match(view.elements.get('home-status').textContent, /조회/)
})

test('cold usage renders four placeholders, no invented zeros, and aborts the follow-up on navigation', async () => {
  const view = await delayedUsage({available: false, refreshing: true, metrics: []})
  const content = view.elements.get('cloudflare-quotas').innerHTML
  assert.equal(content.match(/<strong>—<\/strong>/g)?.length, 4)
  assert.doesNotMatch(content, /0%|확인 필요/)
  const requests = view.requests.filter(r => r.pathname === usagePath)
  assert.equal(requests.length, 2)
  view.navigate()
  view.release()
  await view.finished()
  assert.deepEqual(view.missingLookups, [])
  assert(requests.every(r => r.signal.aborted))
})

test('a failed refresh never passes previous usage off as current', async () => {
  const view = await delayedUsage(lastUsage, 503)
  view.release()
  await view.finished()
  assert.doesNotMatch(view.elements.get('cloudflare-quotas').innerHTML, /27.5%/)
  assert.match(view.elements.get('cloudflare-note').textContent, /확인하지 못했습니다/)
  assert.match(view.elements.get('home-status').textContent, /일부 데이터 확인 불가/)
})

for (const delayedPath of homeEndpoints) {
  test(`navigation ignores a late successful home response: ${delayedPath}`, async () => {
    const search = delayedPath.includes('/operations/') ? '' :
      delayedPath.includes('/reports/') ? '?home=review' :
      delayedPath.endsWith('/regions') ? '?home=review&queue=regions' :
      delayedPath.endsWith('/duplicate-coordinates') ? '?home=review&queue=coordinates' : '?home=usage'
    const view = await workspace({delayedPath, search})
    assert(view.requests.some(request => request.pathname === delayedPath))
    assert.equal(view.elements.get('auth-shell').hidden, true)
    view.navigate()
    assert.equal(view.elements.get('refresh').disabled, false, 'The shared refresh button remains usable on the destination')
    assert(view.requests.filter(request => request.pathname !== '/api/v1/auth/me').every(request => request.signal?.aborted), 'All home requests are cancelled')
    view.release()
    await view.finished()
    assert.equal(view.elements.get('auth-shell').hidden, true)
    assert.equal(view.elements.get('dashboard-shell').hidden, false)
    assert.deepEqual(view.missingLookups, [], 'No disconnected home element is accessed')
    assert.equal(view.timers.size, 0)
  })
}

test('revisited home is not changed by an earlier home instance or its late authorization failure', async () => {
  const view = await workspace({delayedPath: '/api/admin/v1/operations/status', delayedStatus: 401})
  view.navigate()
  await view.revisitHome()
  const currentStatus = view.elements.get('home-status').textContent
  assert.match(currentStatus, /조회/)
  view.release()
  await view.finished()
  assert.equal(view.elements.get('home-status').textContent, currentStatus)
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.equal(view.elements.get('dashboard-shell').hidden, false)
  assert.equal(view.timers.size, 1, 'Only the new home instance polls')
})

test('retry after an authentication connection failure rechecks the profile and loads home', async () => {
  const view = await workspace({authStatus: 503})
  await view.finished()
  assert.equal(view.requests.length, 1)
  view.setAuthentication({status: 200})
  await view.context.window.AdminHomeRefresh()
  assert.match(view.elements.get('home-status').textContent, /조회/)
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.equal(view.requests.filter(request => request.pathname === '/api/v1/auth/me').length, 2)
})

test('a data-service failure keeps the verified session and reports a page error', async () => {
  const view = await workspace({search:'?home=usage', delayedPath: '/api/admin/v1/dashboard', delayedStatus: 503})
  view.release()
  await view.finished()
  assert.equal(view.context.AdminAuth.getState().status, 'authenticated')
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.equal(view.elements.get('dashboard-shell').hidden, false)
})

test('navigation also ignores a response whose JSON parsing completes late', async () => {
  const view = await workspace({search:'?home=usage', delayedPath: homeEndpoints[0], delayJson: true})
  view.navigate()
  view.release()
  await view.finished()
  assert.equal(view.elements.get('auth-shell').hidden, true)
  assert.deepEqual(view.missingLookups, [])
})

for (const authStatus of [200, 401, 403]) {
  test(`a previous home's late authentication response cannot change the next page (${authStatus})`, async () => {
    const view = await workspace({delayedPath: '/api/v1/auth/me', authStatus})
    view.navigate()
    view.release()
    await view.finished()
    assert.equal(view.elements.get('auth-shell').hidden, true)
    assert.equal(view.elements.get('dashboard-shell').hidden, false)
    assert.equal(view.requests.length, 1, 'Stale authentication starts no home data requests')
    assert.deepEqual(view.missingLookups, [])
  })
}

for (const options of [{authStatus: 503}, {authError: new TypeError('Network unavailable')}]) {
  test(`authentication connection failure keeps retry available without requesting a second login (${options.authStatus || 'network'})`, async () => {
    const view = await workspace(options)
    await view.finished()
    assert.equal(view.elements.get('auth-shell').hidden, false)
    assert.equal(view.elements.get('dashboard-shell').hidden, true)
    assert.equal(view.context.AdminAuth.getState().status, 'unavailable')
    assert.equal(view.elements.get('auth-retry').hidden, false)
    assert.match(view.elements.get('auth-title').textContent, /로그인 상태.*확인하지 못했습니다/)
    assert.equal(view.elements.get('refresh').disabled, false)
    assert.equal(typeof view.context.window.AdminHomeRefresh, 'function')
    assert.equal(view.requests.length, 1, 'Home data is not fetched before ADMIN authentication')
  })
}

for (const [options, title] of [
  [{authStatus: 401}, '관리자 로그인'],
  [{authStatus: 403}, '관리자 권한이 필요합니다'],
  [{roles: ['USER']}, '관리자 권한이 필요합니다'],
]) {
  test(`current authentication failure remains enforced: ${JSON.stringify(options)}`, async () => {
    const view = await workspace(options)
    await view.finished()
    assert.equal(view.elements.get('auth-shell').hidden, false)
    assert.equal(view.elements.get('dashboard-shell').hidden, true)
    assert.equal(view.elements.get('auth-title').textContent, title)
    assert.equal(view.requests.length, 1)
  })
}

test('all home summaries render independently and slow checks never trigger duplicate requests', async () => {
  const view = await workspace({delayedPath:'/api/admin/v1/reports/search'})
  const paths = () => view.requests.map(r => r.pathname)
  assert.deepEqual(paths().slice(0,3), ['/api/v1/auth/me','/api/admin/v1/operations/status','/api/admin/v1/operations/host'])
  assert.deepEqual(paths().slice(1).sort(), [...homeEndpoints].sort())
  assert.equal(view.requests.find(r => r.pathname.endsWith('/cloudflare/usage')).query.get('view'), 'home')
  assert.equal(view.elements.get('service-overall').textContent, '정상')
  assert.equal(view.elements.get('analytics-realtime-users').textContent, '1')
  assert.equal(view.elements.get('period-runs').textContent, '1')
  assert.match(view.elements.get('review-count-coordinates').innerHTML, /0<small>/)
  assert.match(view.elements.get('review-count-regions').innerHTML, /0<small>/)
  assert.match(view.elements.get('review-list').innerHTML, /admin-skeleton/)
  const first = view.context.window.AdminHomeRefresh()
  const second = view.context.window.AdminHomeRefresh()
  await view.flush()
  assert.equal(paths().filter(path => path.endsWith('/reports/search')).length, 1)
  view.release()
  await Promise.all([first, second, view.finished()])
  assert.equal(view.elements.get('refresh').disabled, false)
  assert.match(view.elements.get('review-list').innerHTML, /현재 확인할 항목이 없습니다/)
  assert.deepEqual(view.missingLookups, [])
})

test('one-minute refresh only rechecks the service and host', async () => {
  const view = await workspace()
  await view.finished()
  const before = view.requests.length
  const tick = [...view.timers.values()][0]
  tick()
  await view.flush()
  assert.deepEqual(view.requests.slice(before).map(request => request.pathname),
    ['/api/admin/v1/operations/status', '/api/admin/v1/operations/host'])
})

for (const totalElements of [3, 4, 5, 6, 7, 8, 14]) {
  test(`review queue displays every pending report exactly once for ${totalElements} reports`, async () => {
    const view = await workspace({search:'?home=review',reply(url) {
      if (!url.pathname.endsWith('/reports/search')) return
      const page = Number(url.searchParams.get('page')), size = Number(url.searchParams.get('size'))
      assert.equal(size, 4)
      assert.equal(url.searchParams.get('status'), 'PENDING')
      assert.equal(url.searchParams.get('sort'), 'OLDEST')
      const items = Array.from({length:totalElements}, (_,n) => ({id:n+1, toiletName:'시설', reportType:'NEW_FACILITY'}))
        .slice(page * size, (page+1)*size)
      return {items,totalElements,totalPages:Math.ceil(totalElements/size),page}
    }})
    await view.finished()
    const ids = []
    for (let index = 0; index < Math.ceil(totalElements / 4); index++) {
      if (index) await view.context.changeReviewPage(1)
      const rows = view.elements.get('review-list').innerHTML
      assert.match(rows, /신규 등록/)
      ids.push(...[...rows.matchAll(/reportId=(\d+)/g)].map(match => Number(match[1])))
    }
    assert.deepEqual(ids, Array.from({length:totalElements},(_,i)=>i+1))
    assert.equal(view.elements.get('review-next').disabled, true)
  })
}

function pendingQueues(url) {
  if (url.pathname.endsWith('/duplicate-coordinates')) return {
    items:[{representativeName:'중복 시설', groupKey:'sample', toiletCount:8}], page:0, totalElements:3811, totalPages:953,
  }
  if (url.pathname.endsWith('/regions')) return {
    items:[{name:'지역 시설', toiletId:2}], page:0, totalElements:1666, totalPages:417,
  }
}

test('empty reports choose coordinates ahead of faster regions without another request', async () => {
  const view = await workspace({reply:pendingQueues, delayedPath:'/api/admin/v1/data-quality/duplicate-coordinates'})
  assert.match(view.elements.get('review-list').innerHTML, /admin-skeleton/)
  view.release()
  await view.finished()
  assert.match(view.elements.get('review-list').innerHTML, /중복 시설/)
  assert.equal(view.elements.get('review-detail-link').href, '/data-quality.html')
  assert.deepEqual(view.requests.slice(1).map(r => r.pathname).sort(), [...homeEndpoints].sort())
})

test('empty reports and coordinates select the available region queue', async () => {
  const view = await workspace({reply:url => url.pathname.endsWith('/regions') ? pendingQueues(url) : undefined})
  await view.finished()
  assert.match(view.elements.get('review-list').innerHTML, /지역 시설/)
})

test('manual report choice survives late responses, refresh and reloading the selected URL', async () => {
  const view = await workspace({reply:pendingQueues, delayedPath:'/api/admin/v1/reports/search'})
  const win = view.context.window
  win.location = new URL('https://admin.example/')
  win.history = {replaceState(_, __, url) { win.location = url }}
  view.queues[0].click()
  view.release()
  await view.finished()
  await win.AdminHomeRefresh()
  assert.equal(win.location.searchParams.get('queue'), 'reports')
  assert.equal(view.elements.get('review-current-title').textContent, '제보 검토')
  const restored = await workspace({search:win.location.search, reply:pendingQueues})
  await restored.finished()
  assert.equal(restored.elements.get('review-current-title').textContent, '제보 검토')
})

test('failed report lookup stays visible until a successful retry confirms zero reports', async () => {
  const view = await workspace({reply:pendingQueues, delayedPath:'/api/admin/v1/reports/search', delayedStatus:503})
  view.release()
  await view.finished()
  assert.match(view.elements.get('review-list').innerHTML, /목록을 불러오지 못했습니다/)
  await view.context.window.AdminHomeRefresh()
  assert.match(view.elements.get('review-list').innerHTML, /중복 시설/)
})

test('legacy review links restore the selected queue and its page alongside other cards', async () => {
  const view = await workspace({search:'?home=review&queue=coordinates&page=2&period=30',reply(url) {
    if (url.pathname.endsWith('/duplicate-coordinates')) return {
      items:[{representativeName:'두 번째 페이지',groupKey:'group2'}],page:1,totalElements:5,totalPages:2,
    }
  }})
  await view.finished()
  const selected = view.requests.find(request => request.pathname.endsWith('/duplicate-coordinates'))
  assert.equal(selected.query.get('status'), 'PENDING')
  assert.equal(selected.query.get('page'), '1')
  assert.equal(view.elements.get('review-current-title').textContent,'중복 좌표')
  assert.match(view.elements.get('review-list').innerHTML,/두 번째 페이지/)
  assert.match(view.elements.get('period-dates').textContent,/최근 30일/)
  assert.equal(view.elements.get('service-overall').textContent,'정상')
})

test('a single daily row is labelled accurately, missing realtime and a genuine zero are distinct', async () => {
  let live = null
  const view = await workspace({search:'?home=usage',reply(url) {
    if (url.pathname.endsWith('/overview')) return {available:true,status:'UP',data:{
      current:{activeUsers:0},trend:[{date:'2026-01-01',activeUsers:0}],realtime:live}}
  }})
  await view.finished()
  assert.equal(view.elements.get('analytics-realtime-users').textContent,'—')
  assert.equal(view.elements.get('analytics-realtime-users-unit').hidden,true)
  assert.equal(view.elements.get('analytics-active-users').textContent,'0')
  assert.match(view.elements.get('analytics-trend-label').textContent,/2026-01-01/)
  assert.doesNotMatch(view.elements.get('analytics-trend-label').textContent,/7일/)
  assert.equal(view.elements.get('analytics-seven-total').textContent,'0명')
  live = {activeUsers:0,events:1}
  await view.context.window.AdminHomeRefresh()
  assert.equal(view.elements.get('analytics-realtime-users').textContent,'0')
  assert.equal(view.elements.get('analytics-realtime-users-unit').hidden,false)
  const trend = view.context.AdminHomeModel.trendSummary([{date:'2026-01-01',activeUsers:0},{date:'2026-01-02',activeUsers:9}])
  assert.equal(trend.points[0].height,0)
  assert.equal(trend.points[1].height,100)
  assert.equal(trend.total,9)
})

test('legacy zero metrics are verified before reporting an empty realtime window', async () => {
  let available = false
  const view = await workspace({search:'?home=usage',reply(url) {
    if (url.pathname.endsWith('/overview')) return {available:true,status:'UP',data:{
      trend:[{date:'2026-01-01',activeUsers:0}],realtime:{activeUsers:0,events:0}}}
    if (url.pathname.endsWith('/realtime')) return {available,data:{activeUsers:0,events:0}}
  }})
  await view.finished()
  assert.equal(view.elements.get('analytics-realtime-users').textContent,'—')
  assert.equal(view.elements.get('analytics-home-state').textContent,'실시간 확인 불가')
  available = true
  await view.context.window.AdminHomeRefresh()
  assert.equal(view.elements.get('analytics-realtime-users').textContent,'0')
  assert.equal(view.requests.filter(request => request.pathname.endsWith('/realtime')).length,2)
})

test('changes to the selected period cancel previous work and only the last choice updates results', async () => {
  const delayedPath = '/api/admin/v1/dashboard'
  const view = await workspace({search:'?home=usage',delayedPath,delayJson:true})
  const dashboards = () => view.requests.filter(request => request.pathname === delayedPath)
  view.periods[0].click()
  view.periods[2].click()
  await view.flush()
  assert.equal(dashboards().length,2)
  assert.equal(dashboards()[0].signal.aborted,true)
  assert.match(view.elements.get('period-dates').textContent,/최근 30일/)
  view.release()
  await view.finished()
  assert.match(view.elements.get('period-dates').textContent,/최근 30일/)
  assert.equal(view.elements.get('refresh').disabled,false)
})

test('narrow batch chart keeps all bars and spaces the first and last dates apart from other labels', async () => {
  const view = await workspace()
  await view.finished()
  for (const count of [1,7,8,25,30]) {
    const rows = Array.from({length:count}, (_,i) => ({
      date:'2026-04-' + String(i+1).padStart(2,'0'), insertedRecords:1, updatedRecords:4,
    }))
    Object.assign(view.elements.get('period-chart'), {clientWidth:442,clientHeight:144})
    view.context.renderChart(rows)
    const chart = view.elements.get('period-chart').innerHTML
    assert.match(chart, /viewBox="0 0 442 144"/)
    assert.equal((chart.match(/<g>/g)||[]).length, count)
    const labels = [...chart.matchAll(/<text x="([\d.]+)" y="140" text-anchor="middle">([^<]+)/g)]
    assert.equal(labels.length,count <= 7 ? count : 6)
    assert.equal(labels[0][2],'04.01')
    assert.equal(labels.at(-1)[2],'04.' + String(count).padStart(2,'0'))
    assert(labels.every((label,i) => !i || label[1] - labels[i-1][1] > 40))
  }
})

test('a pending host sample is not presented as a service incident', async () => {
  const view = await workspace({delayedPath:'/api/admin/v1/operations/host'})
  assert.equal(view.elements.get('service-admin').textContent,'정상')
  assert.doesNotMatch(view.elements.get('service-note').textContent,/확인해 주세요/)
  view.release()
  await view.finished()
  assert.equal(view.elements.get('service-overall').textContent,'정상')
})
