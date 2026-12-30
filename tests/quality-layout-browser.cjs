// Exercise both duplicate workflows with local assets only. No admin host or map SDK is contacted.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const root = path.resolve(__dirname, '../src/main/resources/static')
const origin = 'https://admin.invalid'
const title = '가상 시설 지하철 도시철도 공용 화장실 ' + 'MixedCaseLocationCode'.repeat(2)
const group = {
  name:title, representativeName:title, groupKey:'sample', total:10, hidden:0, toiletCount:10,
  latitude:37.1234567, longitude:127.1234567, status:'CONFIRMED_SHARED', region:'서울특별시 가상 자치구', pendingReportCount:1
}
const rows = Array.from({length:10}, (_,i)=>({
  id:10240000+i, name:title, regionName:group.region, latitude:group.latitude, longitude:group.longitude,
  visibilityStatus:'VISIBLE', roadAddress:'시범로 ' + 'A'.repeat(65),
  displayGroupId:5, displayGroupName:'도시철도 동쪽 출입구 ' + 'B'.repeat(35)
}))
const fixture = { items:[group,{...group,groupKey:'second',name:'두 번째 묶음',representativeName:'두 번째 묶음'}], page:0, totalPages:1200, totalElements:12000 }

async function mock(route) {
  const url = new URL(route.request().url())
  const file = path.resolve(root, '.' + url.pathname)
  if (url.origin === origin && file.startsWith(root + path.sep) && fs.existsSync(file)) return route.fulfill({path:file})
  const json = data => route.fulfill({json:data,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true'}})
  if (url.pathname.endsWith('/auth/me')) return json({id:101,roles:['ADMIN'],nickname:'검증'})
  if (/\/(duplicate-names|duplicate-coordinates)$/.test(url.pathname)) return json(fixture)
  if (url.pathname.endsWith('/duplicate-coordinates/sample')) return json({group,toilets:rows,pendingReports:[{reportId:1,toiletName:title}],revisions:[]})
  if (/\/(coordinate-)?facilities$/.test(url.pathname)) return json(rows)
  if (url.pathname.endsWith('/map-config')) return json({enabled:false})
  return route.fulfill({status:503,json:{message:'테스트 중 연결하지 않는 서비스입니다.'}})
}

async function inspect(page,label) {
  const problems = await page.evaluate(()=>{
    const failures = []
    const check = (el,kind)=>failures.push([kind,el.id||el.className||el.tagName,el.clientWidth,el.scrollWidth])
    const selectors = [
      '.quality-workspace','.quality-toolbar','.quality-pane','.quality-pane-head','.quality-main strong',
      '.quality-list-item','.quality-list-scroll','.report-pagination','.quality-toilets-section','.quality-toilet-main strong',
      '.quality-review-box','.quality-display-group-chip','.coordinate-form','.coordinate-hide-choice','#coordinate-draft-value',
      '.quality-pane-head h2','.dn-selection','.dn-head-actions','.dn-scroll','.dn-facility button','.dn-facility small'
    ]
    for (const el of document.querySelectorAll(selectors.join(','))) {
      if (!el.getClientRects().length) continue
      if (el.scrollWidth > el.clientWidth + 2) check(el,'horizontal overflow')
      if (el.matches('strong,small,h2,#coordinate-draft-value') && el.scrollHeight > el.clientHeight + 2) check(el,'clipped text')
    }
    for (const count of document.querySelectorAll('#quality-group-summary,#dn-total,.quality-list-item .quality-count')) {
      if (count.getClientRects().length && getComputedStyle(count).backgroundColor!=='rgba(0, 0, 0, 0)') check(count,'boxed count')
    }
    for (const row of document.querySelectorAll('.quality-list-item.is-selected,.dn-group-row:has([aria-pressed=true]),.quality-toilet.is-editing,.dn-facility.selected')) {
      const style=getComputedStyle(row)
      if (style.boxShadow!=='none' || style.borderLeftWidth!==style.borderRightWidth) check(row,'selection stripe')
    }
    if (document.documentElement.scrollWidth > innerWidth + 2) check(document.documentElement,'document overflow')
    return failures
  })
  assert.deepEqual(problems,[],label + ': ' + JSON.stringify(problems))
}
async function run(browser,width,height,byName) {
  const page = await browser.newPage({viewport:{width,height},serviceWorkers:'block',reducedMotion:'reduce'})
  page.setDefaultTimeout(3500)
  await page.route('**/*',mock)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const name = byName?'duplicate-names':'data-quality'
  const label = name+' '+width+'x'+height
  await page.goto(origin+'/'+name+'.html')
  const firstGroup = page.locator('.quality-list-item').first()
  await firstGroup.waitFor()
  assert.equal(await page.locator('.quality-list-column .report-pagination button').count(),9)
  await inspect(page,label+' list')
  const pager = await page.locator('.quality-list-column .report-pagination').boundingBox()
  assert.ok(pager && pager.y+pager.height<=height+2,label+' pagination outside viewport '+JSON.stringify(pager))
  await firstGroup.click()
  const item = page.locator(byName?'#dn-facilities button[data-detail]':'.coordinate-edit').first()
  await item.waitFor()
  if(byName) await page.selectOption('#dn-member-match','COORDINATES')
  else await page.locator('.coordinate-hide-choice').first().waitFor()
  await inspect(page,label+' facilities')
  await item.click()
  await page.locator(byName?'#dn-detail-name':'#coordinate-draft-value').waitFor()
  await inspect(page,label+' detail')
  if(width<=760) {
    const back = page.locator('.admin-review-back')
    await back.click()
    await item.waitFor()
    await back.click()
    await firstGroup.waitFor()
  }
  assert.deepEqual(errors,[])
  await page.close()
  console.log(label+' OK')
}
;(async()=>{
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
  try {
    for(const [width,height] of [[390,844],[320,640],[1366,768],[1920,1080],[800,670],[1280,720]]) {
      for(const byName of [false,true]) await run(browser,width,height,byName)
    }
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
