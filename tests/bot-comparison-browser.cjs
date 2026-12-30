// Browser regression for the origin-request comparison. Nothing leaves the mock origin.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const staticRoot = path.resolve(__dirname, '../src/main/resources/static')
const origin = 'https://bot-comparison.test'
const output = process.env.SERVICE_ANALYTICS_SCREENSHOT_DIR
const today = '2026-12-30', yesterday = '2026-12-29'
const generatedAt = '2026-12-30T05:20:00Z' // 14:20 KST
const meta = 'Meta-WebIndexer'
const ai = [meta, 'ExaSearchBot', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', 'DuckAssistBot']
const rows = []
const dateOf = day => '2026-12-' + String(day).padStart(2, '0')
function add(dayNumber, kstHour, bot, count, status = 2) {
  const day = dateOf(dayNumber)
  const hour = new Date(day + 'T' + String(kstHour).padStart(2, '0') + ':00:00+09:00').toISOString()
  const verification = ['Naver Yeti', 'Googlebot'].includes(bot) ? 'verified' : 'declared'
  rows.push({day, hour, bot, verification, path:'toilets_api', status, count, first:hour, last:hour})
}
for (let day = 1; day <= 30; day++) {
  if (day === 15) continue // Missing from the incomplete 30-day export, not zero.
  if (day < 29) add(day, 9, meta, 4900 + day * 1783 % 5700)
  add(day, 7, 'Naver Yeti', 15300 + day * 927 % 3700)
  add(day, 8, 'Googlebot', 4100 + day * 421 % 800)
  for (const [i, bot] of ai.slice(1).entries()) {
    add(day, 10, bot, [3000, 2300, 1700, 1200, 800][i] + day * (47 + i * 19) % 410)
  }
  add(day, 3, 'GPTBot', 450)
  add(day, 4, 'ClaudeBot', 220)
  add(day, 5, 'Other bot', 65)
}
// Through 13:59 KST yesterday = 10,000 and today = 25,000 (+150%).
// Including either day's 14:00 bucket or yesterday's evening changes that result.
add(29, 0, meta, 1000)
add(29, 13, meta, 9000)
add(29, 14, meta, 5000)
add(29, 23, meta, 2000)
for (let h = 0; h < 14; h++) add(30, h, meta, 1300)
add(30, 13, meta, 6500, 4)
add(30, 13, meta, 300, 5)
add(30, 14, meta, 5000)
add(30, 8, 'Auto:examplebot', 200)

async function mock(route) {
  const url = new URL(route.request().url())
  if (url.pathname.endsWith('/auth/me')) return route.fulfill({json:{roles:['ADMIN'],nickname:'검증'}})
  const range = url.searchParams.get('range')
  const from = range === 'custom' ? url.searchParams.get('from') :
    {today, yesterday, '7d':dateOf(24), '30d':dateOf(1)}[range]
  const to = range === 'custom' ? url.searchParams.get('to') : range === 'yesterday' ? yesterday : today
  if (url.pathname.endsWith('/service-analytics/origin-bots')) {
    return route.fulfill({json:{from,to,generatedAt,status:'OK',startedAt:'2026-11-30T15:00:00Z',
      partial:range === '30d', message:'합성 기록', rows:rows.filter(r => r.day >= from && r.day <= to)}})
  }
  if (url.pathname.endsWith('/service-analytics/automation-statistics')) {
    return route.fulfill({json:{from,to,generatedAt,status:'READY',job:{lastCompletedAt:generatedAt,intervalSeconds:600},
      coverage:{from,to,matchedEvents:12,totalEvents:12,unmatchedEvents:0},
      rows:[{classification:'UA_SIGNAL',reason:'UA_SIGNAL',sessions:7,views:9,events:12}]}})
  }
  if (url.origin !== origin) return route.abort()
  const file = path.resolve(staticRoot, '.' + url.pathname)
  return file.startsWith(staticRoot + path.sep) && fs.existsSync(file) ? route.fulfill({path:file}) : route.abort()
}

async function check(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height}, timezoneId:'America/Los_Angeles',
    reducedMotion:'reduce', serviceWorkers:'block'})
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.route('**/*', mock)
  await page.goto(origin + '/service-analytics.html?tab=bots')
  const trend = page.locator('.bot-trend')
  const mode = trend.locator('select[data-trend-mode]')
  const series = trend.locator('.bot-plot svg g[data-series]')
  const legends = trend.locator('button[data-series-toggle]')
  const botRow = name => page.locator('tr:has([data-origin-bot="' + name + '"])')
  const line = name => trend.locator('.bot-plot svg g[data-series="' + name + '"] path')
  const metaToggle = trend.locator('button[data-series-toggle="' + meta + '"]')
  const point = key => trend.locator('[data-bot-point="' + key + '"]')
  async function checkSeries(expected) {
    assert.deepEqual(await legends.evaluateAll(nodes => nodes.map(n => n.dataset.seriesToggle)), expected)
    assert.deepEqual((await series.evaluateAll(nodes => nodes.map(n => n.dataset.series))).sort(), [...expected].sort())
    for (const name of expected) {
      assert.ok(await line(name).count(), 'missing series path for ' + name)
      assert.ok(await line(name).first().evaluate(el => el.getTotalLength() > 0 &&
        ['none',''].includes(getComputedStyle(el).strokeDasharray)), 'expected solid line for ' + name)
    }
  }
  async function screenshot(label) {
    if (!output) return
    await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0) })
    await page.screenshot({path:path.join(output,'bot-comparison-' + label + '-' + width + '.png'),fullPage:true})
  }
  await mode.waitFor({state:'attached'}).catch(async error=>{
    console.error(errors, page.url(), (await page.locator('body').innerText()).slice(-440))
    throw error
  })
  assert.equal(await mode.inputValue(), 'ai')
  await checkSeries(ai)
  assert.equal(await point(today).count(), 1)
  const aiToday = rows.filter(r => r.day === today && ai.includes(r.bot)).reduce((sum,r) => sum + r.count, 0)
  assert.equal(await point(today).getAttribute('data-requests'), String(aiToday))
  assert.equal(await point(today).locator('em.pending').count(), 6)
  assert.equal(await botRow(meta).locator('.bot-change').textContent(), '+150%')
  assert.equal(await botRow(meta).locator('.bot-change [data-surge]').count(), 1)
  const unknown = botRow('Auto:examplebot')
  assert.match(await unknown.textContent(), /유형 미확인/)
  assert.equal(await unknown.locator('[data-origin-bot]').textContent(), 'examplebot')
  assert.equal(await unknown.locator('.bot-change').textContent(), '신규')
  await screenshot('ai')
  assert.equal(await metaToggle.getAttribute('aria-pressed'), 'true')
  await metaToggle.click()
  assert.equal(await metaToggle.getAttribute('aria-pressed'), 'false')
  assert.equal(await line(meta).count(), 0)
  assert.equal(await series.count(), 5)
  assert.equal(await point(today).getAttribute('data-requests'), String(aiToday - 30000))
  await metaToggle.click()
  assert.equal(await metaToggle.getAttribute('aria-pressed'), 'true')
  await checkSeries(ai)
  await mode.selectOption('top')
  await checkSeries(['Naver Yeti', meta, 'Googlebot', ...ai.slice(1,4)])
  await screenshot('top')
  await trend.locator('[data-pick-series]').click()
  const picker = page.locator('dialog.bot-picker[open]')
  assert.equal(await picker.locator('input:checked').count(), 6)
  assert.ok(await picker.locator('input[value="GPTBot"]').isDisabled())
  await picker.locator('[data-clear]').click()
  assert.ok(await picker.locator('[data-apply]').isDisabled())
  for (const bot of [meta,'GPTBot']) await picker.locator('input[value="' + bot + '"]').check()
  await picker.locator('[data-apply]').click()
  assert.equal(await mode.inputValue(), 'custom')
  await checkSeries([meta, 'GPTBot'])
  await botRow(meta).locator('[data-origin-bot]').click()
  assert.equal(await trend.getAttribute('data-chart'), 'bars')
  await trend.locator('[data-bot-all]').click()
  await checkSeries([meta,'GPTBot'])
  await trend.locator('[data-pick-series]').click()
  await picker.locator('input[value="GPTBot"]').uncheck()
  await picker.locator('[data-apply]').click()
  assert.equal(await trend.getAttribute('data-selected-bot'), meta)
  assert.equal(await trend.getAttribute('data-chart'), 'bars')
  await trend.locator('[data-bot-all]').click()
  await checkSeries([meta,'GPTBot'])
  await mode.selectOption('total')
  assert.equal(await series.count(), 0)
  assert.ok(await point(today).locator('i').count(), 'the total should use bars')
  const todayTotal = rows.filter(row => row.day === today).reduce((n,row) => n + row.count, 0)
  assert.equal(await point(today).getAttribute('data-requests'), String(todayTotal))
  await mode.selectOption('ai')
  await page.locator('[data-range="30d"]').click()
  await point(dateOf(1)).waitFor({state:'attached'})
  await checkSeries(ai)
  const shape = (await line(meta).evaluateAll(paths => paths.map(p => p.getAttribute('d')).join(' ')))
  assert.equal((shape.match(/[Mm]/g) || []).length, 2, 'the missing day must split the line')
  assert.equal(await point(dateOf(15)).getAttribute('data-requests'), '')
  assert.equal(await botRow(meta).locator('.bot-change').textContent(), '—')
  await screenshot('gap')
  await page.locator('[data-range="today"]').click()
  await point('00:00').waitFor({state:'attached'})
  await botRow(meta).locator('.bot-change [data-surge]').waitFor({state:'attached'})
  assert.equal(await botRow(meta).locator('.bot-change').textContent(), '+150%')
  assert.equal(await botRow(meta).locator('.bot-server-rate').textContent(), '1%') // 300 of 30,000, excluding 4xx.
  await botRow(meta).locator('[data-origin-bot]').click()
  assert.equal(await series.count(), 0)
  assert.ok(await point('13:00').locator('i').count(), 'one selected bot should use bars')
  assert.equal(await trend.getAttribute('data-selected-bot'), meta)
  assert.equal(await point('00:00').getAttribute('data-requests'), '1300')
  assert.equal(await point('13:00').getAttribute('data-requests'), '8100')
  assert.equal(await point('14:00').getAttribute('data-requests'), '5000')
  assert.equal(await point('15:00').getAttribute('data-requests'), '')
  await screenshot('hour')
  assert.deepEqual(errors, [])
  await page.close()
  console.log(width + 'x' + height, 'PASS AI comparison, ranking, toggles, incomplete series, KST comparison and 5xx')
}

;(async () => {
  if (output) fs.mkdirSync(output,{recursive:true})
  const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'
  const browser = await chromium.launch(channel === 'bundled' ? {} : {channel})
  try {
    for (const [width,height] of [[1366,768],[1920,1080],[390,844]]) await check(browser,width,height)
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode=1 })
