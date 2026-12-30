// The API, authentication and all static assets are served by local fixtures.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname,'../src/main/resources/static')
const definitions = require('../src/main/resources/api-usage-catalog.json').services
const date = '2026-12-29T00:00:00+09:00'

const archive = (definition,used=12345)=>({
  month:'2026-09',asOf:'2026-10-01T07:00:00Z',status:'complete',
  metrics:{[definition.metrics[0].id]:{used}}
})
function fixture(mode) {
  const long=mode==='long'
  const services = definitions.filter(def=>def.id!=='kakao').map((definition,i)=>({
    definition:{...definition,name:definition.name+(long?' 아주 긴 이름 '.repeat(15):'')},
    periodStart:'2026-12-01',periodEnd:'2027-01-01',status:i&&!long?'error':'connected',asOf:i&&!long?null:date,
    message:'사용량을 읽지 못했습니다. 연결 권한과 집계 설정을 확인해 주세요.',
    metrics:definition.metrics.map(def=>({definition:def,used:i&&!long?null:long?95173284:3655,projected:i&&!long?null:long?109856321:4047}))
  }))
  if (mode==='billing' || mode==='mixed') {
    for (const service of services.slice(1)) {
      service.failureCode=mode==='billing' ? 'billing-disabled' : {
        'google-maps':'authentication','google-places':'permission','google-translation':'quota'
      }[service.definition.id]
      service.lastObservation=archive(service.definition,service.definition.id==='google-translation'?0:12345)
      service.message='untrusted <img src=x> provider error'
    }
    if (mode==='mixed') Object.assign(services[1],{status:'stale',lastSuccessfulAt:'2026-10-01T07:30:00Z'})
  }
  return {checkedAt:date,services}
}

async function run(browser,width,height) {
  const page = await browser.newPage({viewport:{width,height}})
  const errors = []
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(4500)
  let resume, mode='normal', historyRequests=0
  const loading = new Promise(done=>resume=done)
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.pathname.endsWith('/auth/me')) return route.fulfill({json:{roles:['ADMIN']}})
    if(url.pathname.endsWith('/api-usage')) {
      await loading
      if(mode==='offline') return route.fulfill({status:503,json:{}})
      return route.fulfill({json:fixture(mode)})
    }
    if(url.pathname.endsWith('/api-usage/history')) {
      historyRequests++
      const serviceId=url.searchParams.get('service')
      return route.fulfill({json:{serviceId,months:[archive(definitions.find(d=>d.id===serviceId))]}})
    }
    const file=path.resolve(root,url.pathname.slice(1))
    if(file.startsWith(root+path.sep)&&fs.existsSync(file)) return route.fulfill({path:file})
    return route.abort()
  })
  await page.goto('https://admin.geupddong.com/api-usage.html')
  await page.locator('#au-cards:visible').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const boxes = selector=>page.locator(selector).evaluateAll(nodes=>nodes.map(el=>{
    const {x,y,width,height}=el.getBoundingClientRect()
    return [x+scrollX,y+scrollY,width,height].map(Math.round)
  }))
  const skeleton = await boxes('#au-cards > *, .au-summary')
  resume()
  await page.locator('#au-cards[aria-busy=false] .au-card').first().waitFor()
  const grid = await boxes('#au-cards > *, .au-summary')
  const overflow = () => page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth, document.documentElement.scrollHeight-innerHeight, ...['#au-cards','.au-summary','.au-card'].map(sel=>{const el=document.querySelector(sel);return el.scrollHeight-el.clientHeight})])
  if(process.env.ADMIN_TEST_SHOTS) {
    fs.mkdirSync(process.env.ADMIN_TEST_SHOTS,{recursive:true})
    await page.screenshot({path:path.join(process.env.ADMIN_TEST_SHOTS,width+'.png')})
  }
  const cells = '.au-card-identity,.au-volume-pair,.au-stamp,.au-card-actions'
  const initial = await boxes(cells)
  console.log(width,grid[0],grid[4],await overflow())
  assert.deepEqual(skeleton, grid)
  assert.equal(historyRequests,0)
  assert.equal(await page.locator('.au-issue').count(),1)
  assert.doesNotMatch(await page.locator('.au-issue').textContent(),/비활성화/)
  assert.equal(await page.locator('.au-alerts button').count(),3)
  assert.equal(await page.locator('.au-volume-pair strong').nth(2).innerText(),'—')
  await page.locator('.au-quota-more').first().click()
  await page.locator('#au-detail .au-meter').first().waitFor()
  await page.keyboard.press('Escape')
  const toggle=page.locator('#au-summary-toggle')
  if (width<1080) {
    assert.ok(grid[4][1]<grid[0][1] && grid[4][3]<160, 'show a compact summary first')
    await toggle.click()
  }
  const expanded = await boxes(cells)
  await page.locator('.au-alerts button').first().click()
  await page.locator('#au-detail #au-metric').waitFor()
  await page.locator('.au-previous dd').waitFor()
  assert.equal(historyRequests,1)
  assert.match(await page.locator('.au-previous').innerText(),/12,345건/)
  await page.keyboard.press('Escape')
  mode='billing'
  await page.locator('.admin-refresh').click()
  await page.locator('.au-issue h4').filter({hasText:'결제 비활성화 · 3개'}).waitFor()
  assert.equal(await page.locator('.au-issue').count(),1)
  assert.equal(await page.locator('.au-issue .au-billing-link').getAttribute('href'),'https://console.cloud.google.com/billing/projects')
  assert.equal(await page.locator('.au-past strong').count(),3)
  assert.match(await page.locator('.au-past strong').last().textContent(),/0\s*자/)
  assert.equal(await page.locator('.au-volume-pair strong').nth(2).innerText(),'—')
  assert.deepEqual(await boxes(cells),expanded)
  if(process.env.ADMIN_TEST_SHOTS) await page.screenshot({path:path.join(process.env.ADMIN_TEST_SHOTS,'billing-'+width+'.png')})
  await page.locator('.au-affected button').last().click()
  assert.doesNotMatch(await page.locator('#au-detail-body').innerText(),/untrusted|마지막 조회 성공/)
  assert.match(await page.locator('.au-previous').innerText(),/2026년 09월/)
  assert.equal(historyRequests,1)
  await page.keyboard.press('Escape')
  mode='mixed'
  await page.locator('.admin-refresh').click()
  await page.locator('.au-issue h4').filter({hasText:'인증 실패'}).waitFor()
  assert.equal(await page.locator('.au-issue').count(),3)
  assert.match(await page.locator('.au-alerts').textContent(),/조회 권한 부족/)
  assert.match(await page.locator('.au-alerts').textContent(),/조회 한도 초과/)
  assert.equal(await page.locator('.au-issue .au-billing-link').count(),0)
  await page.locator('.au-affected button').first().click()
  assert.match(await page.locator('.au-previous').innerText(),/마지막 조회 성공.*16:30/)
  await page.keyboard.press('Escape')
  if (width<1080) await toggle.click()
  mode='long'
  await page.locator('.admin-refresh').click()
  await page.locator('.au-card h3').first().filter({hasText:'아주 긴 이름'}).waitFor()
  assert.deepEqual(await boxes(cells),initial)
  const [x,y] = await overflow()
  assert.equal(x,0)
  if(width>=1080) assert.equal(y,0)
  mode='offline'
  await page.locator('.admin-refresh').click()
  await page.locator('#au-status.is-error').waitFor()
  assert.equal(await page.locator('.au-card').count(),4)
  assert.deepEqual(await boxes(cells),initial)
  assert.deepEqual(errors,[])
  await page.close()
}

;(async()=>{
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome',headless:true})
  try {for(const size of [[1280,720],[1366,768],[1920,1080],[2560,1215],[390,844],[320,640],[820,900],[1140,780],[1080,720]]) await run(browser,...size)}
  finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
