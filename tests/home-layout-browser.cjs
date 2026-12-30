// Run after node scripts/build-admin-preview.mjs --auth-review. All requests are intercepted.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path')
const origin = 'https://preview.geupddong.com', prefix = '/admin-auth-review/'
const root = path.resolve(__dirname,'../build/admin-auth-preview/admin-auth-review')
const now = Date.now(), iso = offset => new Date(now-offset*3600000).toISOString()
const today = iso(-9).slice(0,10)
const trend = [1053,1456,1275,1198,1602,1352,1537].map((activeUsers,i)=>({
  date:iso((6-i)*24-9).slice(0,10),activeUsers,insertedRecords:4+i,updatedRecords:201+27*i,successfulRuns:1,failedRuns:0
}))
const names = ['시청역 지하상가 동편 출입구 공중화장실','시립문화체육센터 지하주차장 연결통로 개방화장실','숲속공원 관리동','시외버스 터미널 2층','도서관 서관']
const reports = ['COORDINATE_CORRECTION','OPEN_TIME_CORRECTION','FACILITY_MISSING','TEMPORARILY_CLOSED','NEW_FACILITY']
  .map((reportType,i)=>({reportType,id:i+1,toiletId:10450+i,toiletName:names[i],createdAt:iso(73-18*i)}))
const data = {
  '/api/v1/auth/me':{id:123,roles:['ADMIN'],nickname:'검증'},
  '/api/admin/v1/operations/status':{admin:{status:'UP'},publicApi:{status:'UP'},database:{status:'UP'},batch:{status:'UP',completedAt:iso(9)}},
  '/api/admin/v1/operations/host':{status:'OK',generatedAt:iso(0),latest:{cpuPercent:24.7,memoryPercent:63.3,diskPercent:51.7,diskAvailableBytes:218*1024**3,txMbps:12.278,rxMbps:41.253},
    days:[{date:today,metrics:{cpuPercent:{avg:21,max:77},memoryPercent:{avg:58,max:76}}}]},
  '/api/admin/v1/dashboard':{from:trend[0].date,to:today,batch:{totalToiletCount:52371,successfulRuns:7,failedRuns:0,insertedRecords:49,updatedRecords:1974},dailySummaries:trend,
    recentExecutions:trend.slice(-5).reverse().map((row,i)=>({...row,status:'SUCCESS',completedAt:iso(9+i*24)}))},
  '/api/admin/v1/cloudflare/usage':{available:true,planLabel:'Workers Paid',usagePeriodStart:iso(24*17),usagePeriodEnd:iso(-24*13),checkedAt:iso(0),lastSuccessfulAt:iso(0),
    metrics:[['r2-a','R2 Class A · 저장·목록',124507,1000000],['workers-cpu','Workers CPU',6218781,30000000],
      ['r2-b','R2 Class B · 읽기',1960234,10000000],['d1-write','D1 행 쓰기',2811204,50000000]]
      .map(([id,label,used,included])=>({id,label,used,included,status:'OK'}))},
  '/api/admin/v1/service-analytics/overview':{available:true,status:'UP',lastSuccessfulAt:iso(0),data:{current:{activeUsers:1537,views:12898,keyEvents:2459},
    activeUsersChangePercent:13.68,realtime:{activeUsers:58,events:137},trend,pages:[{label:'내 주변 화장실 지도'}],channels:[{label:'자연 검색'}]}}
}
function fixtures(scenario) {
  if(scenario==='queue'){
    const path='/api/admin/v1/service-analytics/overview', overview=data[path]
    return {...data,[path]:{...overview,data:{...overview.data,trend:trend.slice(-1),activeUsersChangePercent:null,realtime:{activeUsers:8,events:12}}}}
  }
  if(scenario==='incident'){
    const status='/api/admin/v1/operations/status',host='/api/admin/v1/operations/host'
    return {...data,
      [status]:{...data[status],publicApi:{status:'DOWN'},database:{status:'WARN'},
        batch:{status:'FAILED',completedAt:iso(9),message:'수집 중 데이터베이스 연결이 끊겼습니다.'}},
      [host]:{...data[host],latest:{...data[host].latest,diskPercent:94.6,diskAvailableBytes:24*1024**3}}}
  }
  return data
}
function mockPage(url,scenario) {
  const page=Number(url.searchParams.get('page')||0),size=Number(url.searchParams.get('size')||4)
  const start=page*size, queue=scenario==='queue'
  const regions=url.pathname.endsWith('/regions'), isReports=url.pathname.endsWith('/reports/search')
  const totalElements=isReports ? (queue?0:reports.length) : regions ? (queue?1666:112) : (queue?3811:63)
  const items=Array.from({length:Math.max(0,Math.min(size,totalElements-start))},(_,offset)=>{
    const i=start+offset
    return isReports ? reports[i] : {
      toiletId:i+1,groupKey:'test-'+i,name:names[i%5],representativeName:names[i%5],region:'서울특별시 중구',
      checkedAt:iso(57-i%50),status:'REVIEW',location:{roadAddress:'서울특별시 중구 가상로 45'},pendingReportCount:2,toiletCount:9-i%6
    }
  })
  return {items,totalElements,page,size,totalPages:Math.ceil(totalElements/size)}
}
async function run(browser,width,height,scenario='populated') {
  const responses=fixtures(scenario), label=width+'x'+height+' '+scenario
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  let release
  const holdData = new Promise(done=>{ release = done })
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin===origin && url.pathname.startsWith(prefix)){
      const file=path.resolve(root,url.pathname.slice(prefix.length)||'index.html')
      if(file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file})
      return route.abort()
    }
    if (url.pathname.startsWith('/api/') && !url.pathname.endsWith('/auth/me')) await holdData
    if(/\/(reports\/search|duplicate-coordinates|regions)$/.test(url.pathname)) return route.fulfill({json:mockPage(url,scenario)})
    if(responses[url.pathname]) return route.fulfill({json:responses[url.pathname]})
    return route.abort()
  })
  await page.goto(origin+prefix+'index.html')
  const cardPositions = () => page.locator('.home-overview .home-card').evaluateAll(cards =>
    cards.filter(c => c.getClientRects().length).map(card => {
      const {x,y,width,height}=card.getBoundingClientRect()
      return [x,y,width,height].map(Math.round)
    }))
  await page.locator('.home-overview:visible').waitFor()
  await page.evaluate(()=>document.fonts.ready)
  const reserved = await cardPositions()
  release()
  await page.waitForFunction(queue=>document.querySelector('.home-overview') && !document.querySelector('#refresh:disabled') &&
    document.querySelectorAll('#cloudflare-quotas [role=progressbar]').length===4 &&
    (queue ? document.querySelector('#analytics-mini-chart')?.textContent.trim() : document.querySelectorAll('#analytics-mini-chart i').length===7) &&
    document.querySelector('#period-chart svg') && document.querySelector('.home-host-card[data-state=fresh]') &&
    ['reports','coordinates','regions'].every(type=>document.getElementById('review-count-'+type)?.textContent.trim()),
    scenario==='queue')
  await page.evaluate(()=>document.fonts.ready)
  const filled = await cardPositions()
  if (reserved.length !== 6 || reserved.some((rect,i) => rect.some((n,j) => Math.abs(n - filled[i]?.[j]) > 2))) {
    errors.push('card layout moved: ' + JSON.stringify([reserved[0],filled[0],reserved.at(-1),filled.at(-1)]))
  }
  const inspect=async()=>page.evaluate(()=>{
    const issues=[]
    const cards=[...document.querySelectorAll('.home-overview .home-card')].filter(c=>c.getClientRects().length)
    const name=el=>el.id||el.className||el.tagName
    const box=el=>el.getBoundingClientRect()
    for (const gauge of document.querySelectorAll('.home-host-gauge')) {
      if (gauge.clientWidth - box(gauge.querySelector('strong')).width < 16) issues.push('gauge text reaches ring')
    }
    if(cards.length!==6) issues.push('visible cards: '+cards.length)
    const period=document.getElementById('period-dates')
    if(!/^\d{2}\.\d{2} – \d{2}\.\d{2} · 최근 7일$/.test(period.textContent) ||
        period.clientHeight>parseFloat(getComputedStyle(period).lineHeight)+1) issues.push('period label '+period.textContent)
    const groups=document.querySelectorAll('.home-metrics')
    if(groups.length!==2) issues.push('missing metrics')
    for(const group of groups) {
      if(group.children.length!==4) issues.push('missing metric')
      for(const item of group.children) {
        const label=item.querySelector('dt'),value=item.querySelector('dd'),number=value.querySelector('strong')
        const delta=box(value).top-box(label).bottom
        if(Math.abs(box(number).left-box(label).left)>1 || delta<0 || delta>8 ||
           parseFloat(getComputedStyle(number).fontSize)>18 || value.scrollWidth>value.clientWidth+1 ||
           label.scrollWidth>label.clientWidth+1 || label.clientHeight>parseFloat(getComputedStyle(label).lineHeight)+1)
          issues.push('label and number separated or clipped: '+label.textContent)
      }
    }
    const live=document.querySelector('#analytics-realtime-users').closest('div')
    if(live.querySelector('dt').textContent!=='최근 30분 활성 사용자' || !/^\d+명$/.test(live.querySelector('dd').innerText.replace(/\s/g,'')))
      issues.push('incomplete live metric')
    const legend=document.getElementById('analytics-trend-label')
    if(legend.offsetWidth && box(document.getElementById('analytics-seven-total')).left-box(legend).right>14)
      issues.push('distant trend total')
    for(const id of [['.home-status-card','.home-host-card','.review-board'],['.home-cloud-card','.period-card','.analytics-home-card']]) {
      const row = id.map(selector=>document.querySelector(selector))
      for (const section of ['.home-card-heading','.home-card-body','.home-card-footer']) {
        const areas=row.map(card=>box(card.querySelector(':scope > '+section)))
        if(areas.some(b=>Math.abs(b.top-areas[0].top)>1 || Math.abs(b.bottom-areas[0].bottom)>1))
          issues.push('misaligned '+section+' '+areas.map(b=>[b.top,b.bottom].map(Math.round).join('-')).join(','))
      }
    }
    if (innerWidth>=1920 && innerHeight>=1050) {
      const bounds=box(document.querySelector('.home-overview'))
      const shell=box(document.querySelector('main.home-shell'))
      const topbar=box(document.querySelector('.admin-topbar'))
      if (bounds.width>1540 || bounds.height>884) issues.push('oversized home '+bounds.width+'x'+bounds.height)
      if (Math.abs((shell.top-topbar.bottom)-(innerHeight-shell.bottom))>2) issues.push('home is off-center')
      if (box(document.querySelector('.review-table th:nth-child(2)')).width<180) issues.push('narrow facility column')
    }
    if(document.documentElement.scrollHeight>innerHeight+2||document.documentElement.scrollWidth>innerWidth+2) issues.push('document overflow')
    for(const [i,card] of cards.entries()){
      const r=box(card)
      if(r.bottom>innerHeight+2 || r.right>innerWidth+2 || r.left<0 || r.top<0) issues.push(name(card)+' outside viewport')
      for(const other of cards.slice(i+1)){
        const b=box(other)
        if(Math.min(r.bottom,b.bottom)-Math.max(r.top,b.top)>1 && Math.min(r.right,b.right)-Math.max(r.left,b.left)>1) issues.push(name(card)+' overlaps '+name(other))
      }
      for (const group of [card,card.querySelector(".home-card-body")]) {
        const visible=[...group.children].filter(el=>el.getClientRects().length && !el.matches('.home-hidden-label'))
        for(const [index,child] of visible.entries()){
          const a=box(child)
          for(const sibling of visible.slice(index+1)){
            const b=box(sibling)
            if(Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2 && Math.min(a.right,b.right)-Math.max(a.left,b.left)>2)
              issues.push(name(child)+' overlaps '+name(sibling))
          }
        }
        for(const child of [group,...visible,...card.querySelectorAll('#analytics-mini-chart,#service-note,.review-type-card')]){
          if(!child.getClientRects().length || child.matches('.home-hidden-label')) continue
          const deltaX=child.scrollWidth-child.clientWidth,deltaY=child.scrollHeight-child.clientHeight
          if(deltaX>2||deltaY>2) issues.push(name(child)+' overflow '+deltaX+'x'+deltaY)
        }
      }
    }
    return issues
  })
  if(process.env.ADMIN_TEST_SHOTS){
    fs.mkdirSync(process.env.ADMIN_TEST_SHOTS,{recursive:true})
    await page.screenshot({path:path.join(process.env.ADMIN_TEST_SHOTS,width+(height===1384?'x1384':'')+'-home-'+scenario+'.png')})
  }
  errors.push(...await inspect())
  const clipped = await page.locator('.review-table th,#review-list .review-kind,#review-list td:last-child').evaluateAll(cells=>
    cells.filter(cell=>cell.scrollWidth>cell.clientWidth).map(cell=>[cell.textContent,cell.scrollWidth-cell.clientWidth]))
  if(clipped.length) errors.push('truncated review metadata '+JSON.stringify(clipped))
  assert.equal(await page.locator('#analytics-realtime-users').textContent(),String(responses['/api/admin/v1/service-analytics/overview'].data.realtime.activeUsers))
  const list=page.locator('#review-list tr[data-href]')
  const count=await list.count()
  if(scenario==='queue'){
    for(const [type,total] of Object.entries({reports:0,coordinates:3811,regions:1666})){
      const value=await page.locator('#review-count-'+type).innerText()
      if(value.replace(/\D/g,'')!==String(total)) errors.push(type+' count: '+value)
    }
    if(!count || !await page.locator('[data-review-type="coordinates"][aria-pressed="true"]').count() ||
      !/groupKey=/.test(await list.first().getAttribute('data-href'))) errors.push('missing automatic coordinate queue')
    const chart=page.locator('#analytics-mini-chart')
    if(await chart.locator('i').count() || !await chart.isVisible() || !(await chart.innerText()).trim())
      errors.push('single day should show a message without trend bars')
  } else {
    if(count<reports.length){
      await page.locator('#review-next').click()
      await list.first().filter({hasText:names[count]}).waitFor()
      assert.equal(await list.count()+count,reports.length)
    } else assert.equal(count,reports.length)
    if(scenario==='incident'){
      if(!await page.locator('#service-overall.state-bad').count() || !await page.locator('#service-note').isVisible())
        errors.push('service incident is not visible')
    }
  }
  console.log(label,errors.length?errors:'OK')
  await page.close()
  return errors.map(error=>label+': '+error)
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
  try {
    const failures=[]
    for(const [width,height] of [[1150,720],[1280,720],[1366,768],[1440,900],[1770,990],[1536,864],[1680,900],[1920,1080],[2560,1215],[2560,1384]]) failures.push(...await run(browser,width,height))
    for(const scenario of ['queue','incident']){
      for(const [width,height] of [[1280,720],[1920,1080],[2560,1215],[2560,1384]]) failures.push(...await run(browser,width,height,scenario))
    }
    assert.deepEqual(failures,[])
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1})
