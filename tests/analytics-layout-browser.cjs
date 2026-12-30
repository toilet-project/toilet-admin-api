// Static dashboard, synthetic API responses. All requests are intercepted locally.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const path = require('node:path'), fs = require('node:fs')
const root = path.resolve(__dirname, '../src/main/resources/static')
const origin = 'https://analytics.test'
const shots = process.env.SERVICE_ANALYTICS_SCREENSHOT_DIR
const series = (length, map) => Array.from({length}, (_, i) => map(i))
const dates = {from:'2026-12-24', to:'2026-12-30', generatedAt:'2026-12-30T03:20:00Z'}
const metric = n => ({visitors:n, sessions:n+43, views:n*2, events:n*4, keyEvents:Math.round(n / 20),
  engagementSeconds:n*15, emptyResults:19, successes:n, failures:2})
const rows = names => names.map((key, i) => ({key, metrics:metric(Math.round(900/(i+1)))}))
const dimensions = {
  page:rows(['/regions/:sido/:district/toilet/:id','/','/toilet/:id','/regions','/account','/policies/terms','/policies/privacy','/other']),
  source:rows(['naver','google','bing','daum','kakao','unattributed:KAKAOTALK','share_link','copy_link','none']),
  channel:rows(['Organic Search','Referral','Organic Social','Direct']),
  event:rows(['page_view','session_start','engagement','screen_view','scroll_depth','toilet_search','nearby_search',
    'search_result_select','toilet_marker_select','toilet_detail_open','directions_click','report_start','report_submit','login_result','review_submit']),
  device:rows(['mobile','desktop','tablet']), city:rows(series(23, i => '검증 도시 '+(i+1))),
}
const categories = ['BOT_SIGNAL','LEGACY_OR_MIXED','NO_PAGE_VIEW','OBSERVED_ACTIVITY','APP_CONTEXT',
  'REENTRY','PASSIVE_SINGLE_VIEW','TIMED_SINGLE_VIEW','OTHER_UNFLAGGED'].map(key => ({key,sessions:100}))
const trend = (day, values) => values.map((value,i) => ({key:'2026-12-'+(day+i), metrics:metric(value)}))
const report = {
  ...dates, cutoff:'2026-12-30T12:20', previousFrom:'2026-12-17', previousTo:'2026-12-23', detailed:true,
  comparisonAvailable:true, comparisonNote:'이전 기간의 같은 시각까지 비교합니다.', visitorDefinition:'일별 추정 방문자 합계',
  current:metric(2919), previous:metric(3240), dimensions, previousDimensions:{...dimensions,channel:rows(['Referral','Direct','Organic Search','Organic Social']),source:rows(['google','naver','daum','bing','none']),page:rows([...dimensions.page].reverse().map(row=>row.key))},
  trend:trend(24,[415,403,481,430,520,460,210]), previousTrend:trend(17,[540,617,490,430,470,490,203]),
  quality:{unknownPageViews:12,unattributedSessions:350,internalSessions:4,duplicateStarts:0,
    lastCalculatedAt:dates.generatedAt,lastEventAt:dates.generatedAt},
  notices:['일별 추정 방문자는 날짜별로 중복될 수 있습니다.','조회 기간의 첫 유입 세션 기준입니다.'],
  botFilter:{excludeBots:true,toggleAvailable:true,note:'봇으로 표시된 이벤트를 제외합니다.'},
  flows:['장소 검색','제보','리뷰 작성'].map(name => ({name,steps:['시작','상세 확인','완료'].map((step,i)=>({name:step,sessions:750-i*300}))})),
  entryClues:{available:true,evidenceAvailable:true,review:{categories,totalSessions:900,displayedSessions:900,eventsWithoutStart:0,
    rows:series(18,i=>({review:categories[i%9].key,traffic:'UNFLAGGED',device:'mobile',landing:'/regions/:sido/:district/toilet/:id',
      browser:'Chrome '+i,os:'Android',client:'BROWSER',source:'naver',entry:'REFERRER',navigation:'NAVIGATE',
      sessions:50,views:80,withDetail:12,withSearch:2,engagementSeconds:44}))}},
}
const fixtures = {
  me:{roles:['ADMIN'], nickname:'검증'},
  explore:report, realtime:{available:true, fetchedAt:dates.generatedAt, data:{activeUsers:8,views:13,keyEvents:2}},
  reviews:{hasMore:false,items:series(10,i=>({id:'review-'+i,toiletId:i+1,authorRemoved:false,toiletName:'검증 공중화장실 '+(i+1),toiletVisibility:'VISIBLE',
    satisfaction:5,cleanliness:4,paper:true,waitMinutes:10,authorDisplayName:'검증',createdAt:dates.generatedAt,updatedAt:dates.generatedAt,hasComment:true}))},
  'popular-toilets':{...dates,status:'READY',views:2501,facilities:35,page:0,size:15,hasMore:true,collectedSince:dates.generatedAt,
    items:series(15,i=>({toiletId:i+1,name:i?'검증 공중화장실 '+(i+1):'도시철도 환승센터 지하상가 개방화장실',
      address:'서울특별시 중구 세종대로 '+(i+1), views:100-i,totalViews:1000-i,likes:5}))},
  'origin-bots':{...dates,status:'OK',message:'합성 봇 데이터',partial:true,rows:series(18,i=>({
    day:'2026-12-'+(24+i%7),hour:dates.generatedAt,first:dates.generatedAt,last:dates.generatedAt,
    bot:['Googlebot','Naver Yeti','Bingbot','Applebot','GPTBot','DuckDuckBot'][i%6],
    verification:['verified','declared','unmatched'][Math.floor(i/6)],path:i%2?'sitemap':'robots',status:2,count:i+1}))},
  'automation-statistics':{...dates,status:'READY',job:{intervalSeconds:600,lastCompletedAt:dates.generatedAt},coverage:dates,
    rows:[{classification:'PATTERN_INFERRED',reason:'KNOWN_BULK_CLIENT',sessions:75,views:85,events:120}]},
}

async function mock(route) {
  const url = new URL(route.request().url())
  if (url.pathname.startsWith('/api/')) {
    const key = url.pathname.split('/').pop()
    return fixtures[key] ? route.fulfill({json:fixtures[key]}) : route.fulfill({status:404,json:{}})
  }
  const file = path.resolve(root, '.'+url.pathname)
  return url.origin === origin && file.startsWith(root + path.sep) && fs.existsSync(file)
    ? route.fulfill({path:file}) : route.abort()
}

const selectors = {
  overview:'#analytics-realtime .analytics-live', acquisition:'[data-table="source"]', content:'[data-table="page"]',
  popular:'.popular-results tbody tr', reviews:'.written-review-row', behavior:'[data-table="event"]',
  audience:'[data-table="device"]', bots:'#origin-bot-name',
}

async function run(browser, width, height) {
  const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
  const errors = [], desktop = width >= 1100
  page.on('pageerror', err => errors.push(err.message))
  await page.route('**/*', mock)
  page.setDefaultTimeout(5000)
  await page.goto(origin+'/service-analytics.html')
  const view = page.locator('#analytics-view')
  const frame = () => view.evaluate(async el => {
    await document.fonts.ready
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const rect = node => {
      const {x,y,width,height} = node.getBoundingClientRect()
      return [x,y,width,height].map(Math.round)
    }
    const doc = document.documentElement
    return {box:rect(el), overflowX:doc.scrollWidth-innerWidth, overflowY:doc.scrollHeight-innerHeight,
      cards:[...el.querySelectorAll('.analytics-panel:not(details)')].map(rect)}
  })
  async function check(tab, name=tab) {
    const state = await frame()
    if (shots) await page.screenshot({path:path.join(shots,`analytics-${width}-${name}.png`),fullPage:true})
    const note = `${width} ${name}`
    if (await view.getAttribute('data-analytics-tab') !== tab) errors.push(note+' incorrect tab')
    if (state.overflowX > 1) errors.push(note+' horizontal overflow '+state.overflowX)
    if (desktop && (state.box[1] < 0 || state.box[3] < 1 || state.box[1]+state.box[3] > height+1 || state.overflowY > 2))
      errors.push(note+' outside viewport '+JSON.stringify(state))
    if (desktop) {
      const clipped = await view.locator('.analytics-table-wrap').evaluateAll(nodes => nodes.filter(el =>
        el.clientWidth && el.scrollWidth > el.clientWidth + 2
      ).map(el => el.scrollWidth - el.clientWidth))
      if (clipped.length) errors.push(note+' horizontal table overflow '+clipped)
    }
    return state
  }
  async function search(tab, type) {
    const query = view.locator(`[data-search="${type}"]`)
    const rows = view.locator(`[data-table="${type}"] tbody tr`)
    const before = await frame(), count = await rows.count()
    assert.ok(count >= 3, type+' should have several rows')
    for (const value of ['not-a-match','']) {
      await query.fill(value)
      assert.equal(await rows.count(),value ? 1 : count,type+' search')
      const after = await frame()
      if (desktop && JSON.stringify(before)!==JSON.stringify(after))
        errors.push(`${width} ${tab}/${type} changed on search ${JSON.stringify({before,after})}`)
    }
  }
  async function checkDimensions(tab, initial) {
    const keys = tab==='content' ? ['page','screen'] : ['device','os','browser','country','city']
    const group = view.locator('.analytics-dimension')
    await group.locator('button').first().press('ArrowRight')
    await group.locator('[data-dimension="'+keys[1]+'"][aria-pressed=true]').waitFor()
    await group.locator('button').nth(1).press('Home')
    await group.locator('[data-dimension="'+keys[0]+'"][aria-pressed=true]').waitFor()
    if (shots && tab==='audience') await group.screenshot({path:path.join(shots,'dimensions-'+width+'.png')})
    for (const key of [...keys,keys[0]]) {
      const note = `${width} ${tab}/${key}`
      await group.locator(`[data-dimension="${key}"]`).click()
      await view.locator(`[data-table="${key}"]`).waitFor()
      const state = await frame()
      if (desktop) assert.deepEqual(state.cards,initial.cards,note+' moved the panels')
      const buttons = await group.evaluate(el => {
        const parent = el.getBoundingClientRect()
        const area = el.closest('#analytics-view').getBoundingClientRect()
        return [...el.querySelectorAll('[data-dimension]')].map(button => {
          const {top,bottom,left,right,height} = button.getBoundingClientRect()
          return {
            key:button.dataset.dimension, active:button.getAttribute('aria-pressed')==='true', top,
            clipped:height < 1 || top < Math.max(parent.top,area.top)-0.5 ||
              bottom > Math.min(parent.bottom,area.bottom)+0.5 ||
              left < Math.max(parent.left,area.left,0)-0.5 ||
              right > Math.min(parent.right,area.right,innerWidth)+0.5 ||
              button.scrollWidth > button.clientWidth+1 || button.scrollHeight > button.clientHeight+1,
          }
        })
      })
      assert.deepEqual(buttons.map(b=>b.key),keys,note+' options')
      assert.deepEqual(buttons.filter(b=>b.active).map(b=>b.key),[key],note+' active option')
      assert.deepEqual(buttons.filter(b=>b.clipped || Math.abs(b.top-buttons[0].top)>1),[],note+' clipped or wrapped buttons')
    }
  }
  let first
  for (const tab of [...Object.keys(selectors),'overview']) {
    if (first) await page.locator(`.analytics-tabs [data-tab="${tab}"]`).click()
    await view.locator(selectors[tab]).first().waitFor()
    const state = await check(tab)
    if (!first) {
      first = state
      if (desktop) {
        for (const [trigger, panel] of [['.admin-filter-toggle','.admin-analytics-filters'],['[data-range="custom"]','#analytics-custom-range'],['.analytics-definitions summary','.analytics-help-body'], ['#analytics-collection summary','#analytics-collection-report']]) {
          await page.locator(trigger).click()
          await page.locator(panel).waitFor()
          assert.deepEqual(await frame(),first, trigger+' changed the overview layout')
          await page.keyboard.press('Escape')
          await page.locator(panel).waitFor({state:'hidden'})
        }
      }
      if (shots && [1366,390].includes(width)) {
        await page.locator('#analytics-collection summary').click()
        await page.locator('.collection-panel').screenshot({path:path.join(shots,'collection-'+width+'.png')})
        await page.locator('#analytics-collection summary').click()
      }
      const toggle = view.locator('.analytics-trend-data summary')
      await toggle.click()
      await view.locator('.analytics-trend-data table').waitFor()
      const table = await check(tab,'trend-table')
      if (JSON.stringify(first.cards)!==JSON.stringify(table.cards)) errors.push(width+' chart/table toggle resized overview')
      await toggle.click()
    } else if (tab==='overview' && desktop) assert.deepEqual(state,first,'overview changed on return')
    if (tab==='content' || tab==='audience') await checkDimensions(tab,state)
    if (tab==='content' || tab==='behavior') await search(tab,tab==='content' ? 'page' : 'event')
    if (tab==='acquisition' || tab==='audience') {
      const type = tab==='acquisition' ? 'clues' : 'city'
      if (tab==='acquisition') {
        assert.equal(await view.locator('.traffic-context').getByText('자연 검색').count(),1)
        assert.equal(await view.locator('.analytics-dimension').count(),0)
        await view.locator('[data-review-group="APP_CONTEXT"]').click()
        await view.locator('[data-table="clues"]').waitFor()
        assert.equal(await view.locator('[data-clue-review]').inputValue(),'APP_CONTEXT')
        await view.locator('[data-dimension="sources"]').click()
        await view.locator('.traffic-picker').selectOption('channel')
        await view.locator('article[data-table="channel"] [data-search]').waitFor()
        for (const key of ['client','evidence','entry','navigation','sources']) {
          await view.locator('.traffic-picker').selectOption(key)
          if (desktop) assert.deepEqual((await frame()).cards,state.cards,'acquisition picker shifted its panels')
        }
      }
      await view.locator(`[data-dimension="${type}"]`).click()
      const detail = await check(tab,type)
      if (desktop && detail.box.join() !== state.box.join())
        errors.push(`${width} ${type} workspace changed from ${state.box} to ${detail.box}`)
      if (type==='clues') {
        assert.equal(new URL(page.url()).searchParams.get('dimension'), 'clues')
        await view.locator('[data-select-clue="1"]').click()
        await view.locator('#analytics-clue-selection [data-clue="1"]').waitFor()
        assert.equal(await page.locator('#analytics-filter-chips button').count(), 0)
        const help = view.locator('.analytics-clue-help summary')
        await help.click()
        await view.locator('.analytics-clue-help .analytics-clue-body').waitFor()
        if (desktop) assert.deepEqual(await frame(),detail,'clue selection and help must not move the panels')
        await help.click()
        await view.locator('[data-page="clues"][data-value="1"]').click()
        await view.locator('#analytics-clue-selection [data-clue="10"]').waitFor()
        if (desktop) assert.deepEqual(await frame(),detail,'clue pagination must not move the panels')
        await view.locator('[data-page="clues"][data-value="0"]').click()
      }
      await search(tab,type)
    }
  }
  if (width===1366) {
    const small = {...report, current:{...report.current,sessions:14},
      dimensions:{...dimensions,source:rows(['naver','chatgpt.com','none']), channel:rows(['Organic Search','Referral','Direct'])},
      previousDimensions:{source:rows(['naver','google','none']), channel:rows(['Organic Search','Referral','Direct'])}}
    for (const type of ['source','channel']) {
      small.dimensions[type].forEach((row,i)=>{
        const sessions=[4,1,9][i]
        row.metrics={...metric(sessions), sessions, engagementSeconds:[60,44,12][i]}
      })
      small.previousDimensions[type].forEach((row,i)=>row.metrics.sessions=[9,2,5][i])
    }
    small.entryClues = {...report.entryClues,review:{...report.entryClues.review,totalSessions:14,displayedSessions:14,
      categories:['PASSIVE_SINGLE_VIEW','APP_CONTEXT','OBSERVED_ACTIVITY','REENTRY','TIMED_SINGLE_VIEW'].map((key,i)=>({key,sessions:[7,3,2,1,1][i]}))}}
    await page.route('**/service-analytics/explore?**',route=>route.fulfill({json:small}))
    await page.locator('[data-range="today"]').click()
    const overview = page.locator('.analytics-source-overview')
    await overview.getByText('chatgpt.com').waitFor()
    assert.match(await overview.innerText(),/64.3%/)
    assert.match(await overview.innerText(),/Google/)
    if (shots) await overview.screenshot({path:path.join(shots,'traffic-small.png')})
    await overview.locator('[data-tab="acquisition"]').click()
    await view.locator('article[data-table="source"] [data-search]').waitFor()
    await view.locator('.traffic-context').getByText('9 → 4세션').waitFor()
    assert.match(await view.locator('[data-table="source"]').innerText(),/Google/)
    if (shots) await view.screenshot({path:path.join(shots,'traffic-detail.png')})
    await page.unroute('**/service-analytics/explore?**')
    await page.goto(origin+'/service-analytics.html?tab=acquisition&dimension=clues')
    await view.locator('[data-select-clue="0"]').waitFor()
    if (shots) await view.locator('.analytics-entry-clues').screenshot({path:path.join(shots,'analytics-session-panel.png')})
    assert.equal(await view.locator('[data-table="clues"]').count(),1)
  }
  await page.close()
  console.log(width+'x'+height, errors.length ? errors : 'PASS 8 tabs, collection, search and return')
  return errors.length
}

;(async () => {
  const channel = process.env.PLAYWRIGHT_CHANNEL || 'chrome'
  const browser = await chromium.launch(channel==='bundled' ? {} : {channel})
  try {
    for (const [width,height] of [[1280,720],[1366,768],[1920,1080],[2560,1215],[390,844]]) {
      if (await run(browser,width,height)) process.exitCode=1
    }
  } finally { await browser.close() }
})().catch(error=>{console.error(error);process.exitCode=1})
