// Synthetic origin logs. All requests (including authentication) are intercepted locally.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../src/main/resources/static')
const origin = 'https://analytics.test'
const output = process.env.SERVICE_ANALYTICS_SCREENSHOT_DIR
const generatedAt = '2026-12-30T05:20:00Z' // 14:20 KST
const today = '2026-12-30'
const yesterday = '2026-12-29'

function row(hour, bot, verification, status, count) {
  const day = new Date(Date.parse(hour) + 9 * 3600000).toISOString().slice(0,10)
  return {day, hour, bot, verification, path:'sitemap', status, count, first:hour, last:hour}
}
const logs = [
  ...Array.from({length:23}, (_,i) => {
    const hour = '2026-12-'+String(i+1).padStart(2,'0')+'T12:00:00Z'
    const requests = 10000+(i*5677)%17000
    return [row(hour, 'Naver Yeti', 'verified', 2, requests),
      row(hour, 'Naver Yeti', 'verified', 4, Math.round(requests*.2)),
      row(hour, 'Other bot', 'declared', 2, 5351+(i*846)%6900),
      row(hour, 'Googlebot', 'verified', 2, 1880+(i*187)%1200),
      row(hour, 'OAI-SearchBot', 'declared', 2, 500+(i*318)%1100),
      row(hour, 'Claude-SearchBot', 'declared', 4, 6+(i*3)%10),
      row(hour, 'ChatGPT-User', 'declared', 2, 25+(i*116)%84),
      row(hour, 'GPTBot', 'declared', 2, 20+(i*117)%121)]
  }).flat(),
  row('2026-12-24T04:00:00Z', 'Googlebot', 'verified', 2, 47),
  row('2026-12-25T11:00:00Z', 'GPTBot', 'declared', 2, 5),
  row('2026-12-25T12:00:00Z', 'AhrefsBot', 'declared', 2, 17),
  row('2026-12-26T07:00:00Z', 'Other bot', 'declared', 2, 12),
  row('2026-12-27T00:00:00Z', 'ChatGPT-User', 'declared', 2, 1),
  // No records on 12/28. The export is incomplete, so this must not become a zero.
  row('2026-12-29T14:00:00Z', 'Naver Yeti', 'verified', 2, 33), // 23:00 KST
  row('2026-12-29T15:00:00Z', 'Naver Yeti', 'verified', 2, 71), // 00:00 KST
  row('2026-12-29T15:00:00Z', 'Naver Yeti', 'verified', 4, 7),
  row('2026-12-29T15:00:00Z', 'Naver Yeti', 'verified', 5, 3),
  row('2026-12-29T16:00:00Z', 'Naver Yeti', 'verified', 3, 19),
  row('2026-12-30T04:00:00Z', 'OAI-SearchBot', 'declared', 2, 31),
  row('2026-12-30T05:00:00Z', 'Bingbot', 'unmatched', 4, 2),
]

async function mock(route) {
  const url = new URL(route.request().url())
  if (url.pathname.endsWith('/auth/me')) return route.fulfill({json:{roles:['ADMIN'],nickname:'검증'}})
  const range = url.searchParams.get('range')
  const from = {today, yesterday, '7d':'2026-12-24', '30d':'2026-12-01'}[range]
  const to = range==='yesterday' ? yesterday : today
  const dates = {from, to, generatedAt}
  if (url.pathname.endsWith('/service-analytics/origin-bots')) {
    return route.fulfill({json:{...dates, status:'OK', partial:range!=='yesterday', startedAt:'2026-11-30T15:00:00Z',
      message:'합성 기록', rows:logs.filter(r=>r.day >= from && r.day <= to)}})
  }
  if (url.pathname.endsWith('/service-analytics/automation-statistics')) {
    return route.fulfill({json:{...dates,status:'READY',job:{lastCompletedAt:generatedAt,intervalSeconds:600},
      coverage:{from,to,matchedEvents:100,totalEvents:100,unmatchedEvents:0},
      rows:[{classification:'UA_SIGNAL',reason:'UA_SIGNAL',sessions:88,views:98,events:100}]}})
  }
  const file = path.resolve(root,'.'+url.pathname)
  return url.origin===origin && file.startsWith(root+path.sep) && fs.existsSync(file)
    ? route.fulfill({path:file}) : route.abort()
}

async function run(browser,width,height) {
  // Force a browser timezone that does not match the server or the time buckets.
  const page = await browser.newPage({viewport:{width,height},timezoneId:'America/Los_Angeles',
    reducedMotion:'reduce',serviceWorkers:'block'})
  const errors = []
  page.setDefaultTimeout(5000)
  page.on('pageerror',err=>errors.push(err.message))
  await page.route('**/*',mock)
  await page.goto(origin+'/service-analytics.html?tab=bots')
  const view = page.locator('#analytics-view')
  const trend = view.locator('.bot-trend')
  const rows = view.locator('[data-origin-bot]')
  const names = () => rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.originBot).sort())
  const check = view.locator('#origin-bot-check')
  const kind = view.locator('#origin-bot-kind')
  const bot = view.locator('#origin-bot-name')
  const point = key => trend.locator('[data-bot-point="'+key+'"]')
  async function screenshot(label) {
    if (!output) return
    await page.evaluate(()=>window.scrollTo(0,0))
    await page.screenshot({path:path.join(output,'bot-trend-'+label+width+'.png'),fullPage:true})
  }
  async function expectPoint(key,requests,clientErrors=0,serverErrors=0) {
    const counts = await point(key).evaluate(el=>['requests','4xx','5xx'].map(attr=>el.getAttribute('data-'+attr)))
    assert.deepEqual(counts,[requests,clientErrors,serverErrors].map(String),key)
  }
  async function layout() {
    const result = await trend.evaluate(async el=>{
      await document.fonts.ready
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
      const {width,height,x,y} = el.getBoundingClientRect()
      const table = document.querySelector('.bot-report').getBoundingClientRect()
      const plot = el.querySelector('.bot-plot').getBoundingClientRect()
      const scroll = document.querySelector('.bot-report .analytics-table-wrap')
      return {box:[width,height,x,y+scrollY].map(Math.round),
        pageX:document.documentElement.scrollWidth-innerWidth,
        pageY:document.documentElement.scrollHeight-innerHeight,
        overlap:table.right>x+1 && table.left<x+width-1 && table.top<y+height-1 && table.bottom>y+1,
        plotVisible:plot.height>0 && plot.width>0 && plot.top>=y && plot.bottom<=y+height,
        tableX:scroll.scrollWidth-scroll.clientWidth, chartX:el.scrollWidth-el.clientWidth}
    })
    assert.ok(result.pageX<=1 && result.chartX<=1 && result.tableX<=1,'horizontal overflow '+JSON.stringify(result))
    assert.ok(!result.overlap && result.plotVisible,'chart layout '+JSON.stringify(result))
    if (width>=1100) assert.ok(result.pageY<=2,'vertical overflow '+JSON.stringify(result))
    return result.box
  }
  await trend.locator('[data-bot-point]').first().waitFor({state:'attached'})
  assert.equal(await trend.getAttribute('data-interval'),'day')
  assert.equal(await trend.locator('[data-bot-point]').count(),7)
  assert.ok(await trend.locator('g[data-series]').count()>0)
  await trend.locator('[data-trend-mode]').selectOption('total')
  await expectPoint(today,133,9,3)
  assert.equal(await point('2026-12-28').getAttribute('data-requests'),'')
  const mini = view.locator('tr:has([data-origin-bot="Naver Yeti"]) .bot-mini i')
  assert.equal(await mini.count(),7)
  assert.equal(await mini.locator('..').locator('i.gap').count(),5)
  assert.match(await mini.last().getAttribute('title'),/100건/)
  const before = await layout()
  await screenshot('all-')
  const all = await names()
  await view.locator('[data-origin-bot="Naver Yeti"]').click()
  assert.equal(await trend.getAttribute('data-selected-bot'),'Naver Yeti')
  assert.deepEqual(await names(),all,'selecting a trend must preserve the comparison list')
  await expectPoint('2026-12-29',33)
  assert.equal(await trend.getAttribute('data-chart'),'bars')
  assert.equal(await trend.locator('g[data-series]').count(),0)
  await expectPoint(today,100,7,3)
  assert.deepEqual(await layout(),before,'selection moved trend panel')
  if (width < 1100) {
    const visible = await view.locator('[data-origin-trend]').evaluate(el=>{
      const {top,bottom} = el.getBoundingClientRect()
      return top>=0 && bottom<=innerHeight+1
    })
    assert.ok(visible,'choosing a bot should bring its trend into view on mobile')
  }
  await screenshot('')
  await point('2026-12-29').press('ArrowRight')
  assert.match(await trend.locator('output').innerText(),/2026-12-30.*100.*4xx 7.*5xx 3/)
  await view.locator('[data-bot-all]').click()
  await expectPoint(today,133,9,3)
  for (const [key,expected] of Object.entries({
    search:['Bingbot','Googlebot','Naver Yeti'], 'ai-search':['OAI-SearchBot'],
    'ai-crawl':['GPTBot'], user:['ChatGPT-User'], seo:['AhrefsBot'], other:['Other bot']
  })) {
    await kind.selectOption(key)
    assert.deepEqual(await names(),expected,key)
  }
  await kind.selectOption('')
  await check.selectOption('unmatched')
  assert.deepEqual(await names(),['Bingbot'])
  await expectPoint(today,2,2,0)
  await check.selectOption('')
  await bot.selectOption('Naver Yeti')
  assert.deepEqual(await names(),['Naver Yeti'])
  await expectPoint(today,100,7,3)
  await bot.selectOption('')
  await view.locator('[data-origin-bot="Naver Yeti"]').click()
  await page.locator('[data-range="30d"]').click()
  await expectPoint('2026-12-01',12000,2000)
  assert.equal(await trend.locator('[data-bot-point]').count(),30)
  assert.equal(await trend.getAttribute('data-selected-bot'),'Naver Yeti')
  await layout()
  assert.equal(await mini.count(),30)
  await screenshot('30d-')
  await page.locator('[data-range="today"]').click()
  await expectPoint('00:00',81,7,3)
  assert.equal(await trend.getAttribute('data-interval'),'hour')
  assert.equal(await trend.getAttribute('data-selected-bot'),'Naver Yeti')
  await expectPoint('01:00',19)
  assert.equal(await point('06:00').getAttribute('data-requests'),'')
  assert.equal(await trend.locator('[data-bot-point]').count(),24)
  assert.equal(await point('23:00').getAttribute('data-requests'),'')
  await layout()
  await view.locator('[data-bot-detail="bot-automation"]').click()
  const dialog = page.locator('#bot-automation[open]')
  await dialog.waitFor()
  assert.match(await dialog.innerText(),/88/)
  await page.keyboard.press('Escape')
  await dialog.waitFor({state:'hidden'})
  await page.locator('[data-range="yesterday"]').click()
  // Same x-axis as today. Wait for the new report to replace the previous points.
  await trend.locator('[data-bot-point="23:00"][data-requests="33"]').waitFor({state:'attached'})
  await expectPoint('23:00',33)
  await expectPoint('06:00',0)
  assert.equal(await mini.count(),24)
  assert.match(await mini.nth(6).getAttribute('title'),/0건/)
  assert.deepEqual(errors,[])
  await page.close()
  console.log(width+'x'+height,'PASS bot trends, filters, KST and incomplete logs')
}

;(async()=>{
  const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'
  const browser = await chromium.launch(channel==='bundled'?{}:{channel})
  try {
    for (const [width,height] of [[1366,768],[1920,1080],[390,844],[1280,720],[1100,768]]) await run(browser,width,height)
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1})
