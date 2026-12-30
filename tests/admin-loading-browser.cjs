// Run after node scripts/build-admin-preview.mjs --auth-review. All HTTP is intercepted locally.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs'), path = require('node:path')
const origin = 'https://preview.geupddong.com', prefix = '/admin-auth-review/'
const root = path.resolve(__dirname,'../build/admin-auth-preview/admin-auth-review')
const pages = fs.readdirSync(root).filter(name => name.endsWith('.html') && !name.startsWith('responsive-'))
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms))
async function run(browser,width,height) {
  const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'})
  page.setDefaultTimeout(3500)
  const calls=[], errors=[], heights={}
  page.on('pageerror',e=>errors.push(e.message+' '+String(e.stack).split('\n')[1]))
  let hold=true, release
  const gate = new Promise(done => { release=done })
  await page.route('**/*', async route => {
    const request=route.request(), url=new URL(request.url())
    if (url.origin===origin && url.pathname.startsWith(prefix)) {
      let file = path.resolve(root,url.pathname.slice(prefix.length)||'index.html')
      if (!path.extname(file)) file+='.html'
      if (file.startsWith(root+path.sep) && fs.existsSync(file)) return route.fulfill({path:file})
      return route.abort()
    }
    if (!url.pathname.startsWith('/api/')) return route.abort()
    calls.push(url.pathname)
    if (url.pathname==='/api/v1/auth/me') return route.fulfill({json:{id:123,roles:['ADMIN'],nickname:'검증'}})
    if (url.pathname.endsWith('/security/users') && hold) await gate
    else await delay(120)
    if (url.pathname.includes('/public-data-change-reviews')) {
      const records=Array.from({length:15},(_,i)=>({
        id:i+1,toiletId:i+1000,name:i===1?'가상 문화복지센터 지하주차장 연결통로 공중화장실 일반인 개방시설':'시설 '+(i+1)+' 공중화장실',
        status:'PENDING',managementNumber:'202540700001000079',receiptCount:2,
        changedFields:['LATITUDE','LONGITUDE','ROAD_ADDRESS','JIBUN_ADDRESS'],hasWarning:i===1,
        lastReceivedAt:'2026-12-18T02:00:00+09:00'
      }))
      if(url.pathname.endsWith('/public-data-change-reviews')) return route.fulfill({json:{
        items:records,totalElements:19,page:0,size:15,totalPages:2,summary:{pending:19,aged:4,coordinate:13,warning:1}
      }})
      const review=records.find(item=>item.id===Number(url.pathname.split('/').pop()))
      return route.fulfill({json:{review,current:{roadAddress:'세종대로 11'},proposal:{roadAddress:'세종대로 12'},
        dataSource:'테스트',validation:{issues:[]},receipt:{receiptCount:2},decisionHistory:[]}})
    }
    const size=Number(url.searchParams.get('size')||5)
    const items = url.pathname.endsWith('/security/users') ? Array.from({length:size},(_,i)=>({
      id:i+1,displayName:i===1?'긴검증용회원이름'.repeat(8):'가상회원 '+i,email:i===1?'member'.repeat(14)+'@example.invalid':'m***@example.invalid',status:'ACTIVE',roles:['USER'],lastLoginAt:null
    })) : []
    if (/security\/|batch-syncs|regions$|reports\/search/.test(url.pathname)) return route.fulfill({json:{items,size,page:0,totalElements:items.length,totalPages:1}})
    return route.fulfill({status:503,json:{message:'synthetic offline'}})
  })
  await page.goto(origin+prefix+'members.html')
  const memberList=page.locator('#member-list')
  await memberList.locator('tr.admin-loading-row').first().waitFor()
  const count=await memberList.locator('.admin-loading-row').count()
  const y=async ()=> (await page.locator('#member-pagination').boundingBox())?.y
  const memberGeometry=()=>page.locator('#members-list-panel table').evaluate(table =>
    [...table.querySelectorAll('th,tbody tr')].map(node=>{
      const {left,top,width,height}=node.getBoundingClientRect()
      return [left,top,width,height].map(Math.round)
    }))
  const initialY=await y()
  const reservedGeometry=await memberGeometry()
  release();hold=false
  await memberList.getByText('가상회원 0',{exact:true}).waitFor()
  assert.equal(await memberList.locator('tr').count(),count)
  if(width>760) {
    assert.ok(Math.abs(await y()-initialY)<3,'member controls shifted')
    assert.deepEqual(await memberGeometry(),reservedGeometry,'member columns or rows shifted on load')
  }
  await memberList.locator('strong[data-full-value]').waitFor({state:'attached'})
  assert.ok(await memberList.locator('strong[data-full-value]').getAttribute('tabindex')==='0')
  await page.locator('.admin-topbar .admin-refresh').click()
  await memberList.getByText('가상회원 0',{exact:true}).waitFor()
  assert.equal(await memberList.locator('.admin-loading-row').count(),0)
  const navigate=async file=>{
    await page.evaluate(async name=>{await window.AdminNavigation.go(new URL('/admin-auth-review/'+name,location.href).href)},file)
    await page.locator('main[data-admin-page]:visible').waitFor()
    await page.waitForFunction(()=>!document.querySelector('.admin-frame[aria-busy=true]'))
    assert.equal(await page.locator('[data-responsive-tabs="mobile-review"],[data-responsive-tabs="features"]').count(),0)
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(255, 255, 255)',file+' background')
    await page.evaluate(()=>document.fonts.ready)
    const fonts=await page.evaluate(()=>({
      loaded:[...document.fonts].some(font=>font.family.includes('Pretendard') && font.status==='loaded'),
      unexpected:[...document.querySelectorAll('main :is(h1,h2,button,td,th,input,select,textarea,svg text)')]
        .filter(el=>el.getClientRects().length && !getComputedStyle(el).fontFamily.startsWith('Pretendard')).map(el=>el.tagName)
    }))
    assert.deepEqual(fonts,{loaded:true,unexpected:[]},file+' self-hosted font '+JSON.stringify(fonts))
    if (width>760) {
      const edges=await page.evaluate(()=>{
        const contentBounds=el=>{
          const r=el.getBoundingClientRect(), css=getComputedStyle(el)
          return [Math.round(r.left+parseFloat(css.paddingLeft)),Math.round(r.right-parseFloat(css.paddingRight))]
        }
        const main=document.querySelector('main[data-admin-page]')
        const bar=contentBounds(document.querySelector('.admin-topbar'))
        const children=[...main.children].map(el=>el.getBoundingClientRect()).filter(r=>r.width>100 && r.height>5)
        return {bar,body:contentBounds(main),areas:children.map(b=>[Math.round(b.left),Math.round(b.right)])}
      })
      assert.deepEqual(edges.body,edges.bar,file+' content and top bar must share edges')
      assert.ok(edges.body[1]-edges.body[0]<=1540)
      for(const bounds of edges.areas) assert.deepEqual(bounds,edges.bar,file+' panel edges')
    }
    if(file==='reports.html') {
      await page.locator('#report-empty').waitFor()
      assert.equal(await page.locator('#report-workbench').isVisible(),false)
      assert.equal(await page.getByRole('button',{name:'전체 제보 보기'}).isVisible(),true)
    }
    // Inspect the actual cascaded foreground and nearest opaque surface on each route.
    const readability=await page.evaluate(()=>{
      const channels=color=>color.match(/[\d.]+/g).map(Number)
      const luminance=rgb=>rgb.slice(0,3).map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
        .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0)
      const failures=[]
      const targets='.admin-nav-link[aria-current="page"], .admin-topbar .admin-refresh, main h1, main h2, main h3, main th, main button[aria-selected=true], main button[aria-pressed=true]'
      for(const node of document.querySelectorAll(targets)) {
        if(!node.innerText?.trim() || node.matches(':disabled') || node.clientWidth<=2 || node.clientHeight<=2) continue
        const style=getComputedStyle(node)
        let parent=node, surface
        while(parent) {
          surface=channels(getComputedStyle(parent).backgroundColor)
          if(surface[3]!==0) break
          parent=parent.parentElement
        }
        if(!parent || (surface[3]!==undefined && surface[3]<1)) continue
        const lum1=luminance(channels(style.color)),lum2=luminance(surface)
        const contrast=(Math.max(lum1,lum2)+.05)/(Math.min(lum1,lum2)+.05)
        if(contrast<4.5) failures.push([node.className || node.id || node.tagName,style.color,surface,contrast.toFixed(2)])
      }
      return failures
    })
    assert.deepEqual(readability,[])
    if (file==='public-data-changes.html') {
      const rows=page.locator('.change-list-item')
      await rows.first().waitFor()
      assert.equal(await rows.count(),15)
      const issues=await rows.evaluateAll(items=>{
        const failures=[]
        let bottom=0
        for(const item of items) {
          const box=item.getBoundingClientRect()
          const fields=item.querySelector('.change-list-fields').getBoundingClientRect()
          const chips=item.querySelectorAll('.change-field-chip')
          const title=item.querySelector('.change-list-main').getBoundingClientRect()
          const meta=item.querySelector('.change-list-meta').getBoundingClientRect()
          if(box.top<bottom || title.bottom>fields.top || fields.bottom>meta.top || meta.bottom>box.bottom || !chips.length) failures.push('row '+item.dataset.id)
          for(const chip of chips) {
            const r=chip.getBoundingClientRect()
            if(r.height<17 || r.top<fields.top-1 || r.bottom>fields.bottom+1 || r.right>box.right || r.left<box.left) failures.push('clipped '+item.dataset.id)
          }
          bottom=box.bottom
        }
        return failures
      })
      assert.deepEqual(issues,[])
    }
    if (file==='features.html') {
      const links=page.locator('.feature-group .feature-item')
      assert.ok(await links.count()>0)
      const brokenHeadings=await page.locator('.feature-group-head h2').evaluateAll(titles=>
        titles.filter(title=>title.clientHeight>parseFloat(getComputedStyle(title).fontSize)*2).map(title=>title.textContent))
      assert.deepEqual(brokenHeadings,[])
      assert.equal(await links.count(),await page.locator('.feature-group .feature-item:visible').count())
    }
    const review=page.locator('.quality-workbench,.opening-hours-layout,.change-review-layout')
    if (['data-quality.html','duplicate-names.html','opening-hours.html','public-data-changes.html'].includes(file)) {
      const back=review.locator('.admin-review-back')
      assert.equal(await back.isVisible(),false)
      if (width<=760) {
        const quality=file==='data-quality.html'||file==='duplicate-names.html'
        const list=review.locator('.quality-list-column,.opening-hours-list-pane,.change-queue-pane')
        const facilities=review.locator('.quality-stack > section:not(.quality-list-column)')
        const detail=review.locator(':scope > .quality-pane,:scope > .opening-hours-detail,:scope > .change-detail-pane')
        // The offline responses contain no rows. Exercise the same delegated click path as a selected row.
        const choose=(pane,cls)=>pane.evaluate((el,className)=>{
          const item=document.createElement('button')
          item.type='button';item.className=className;item.setAttribute('aria-pressed','true')
          if(el.id==='dn-facilities') {
            item.dataset.detail='1'
            item.onclick=()=>item.remove() // the real handler rebuilds the rows on selection
          }
          el.append(item); item.click(); item.remove()
        },cls)
        assert.equal(await list.isVisible(),true)
        assert.equal(await detail.isVisible(),false)
        if (quality) {
          assert.equal(await review.locator('[data-responsive-tabs="quality"]').isVisible(),false)
          assert.equal(await facilities.isVisible(),false)
          await choose(list,'quality-list-item')
          assert.equal(await facilities.isVisible(),true)
          if (file==='duplicate-names.html') await choose(review.locator('#dn-facilities'),'dn-detail-probe')
          else await choose(facilities,'coordinate-edit')
        } else if (file==='opening-hours.html') await choose(list,'opening-hours-item')
        else await list.locator('.change-list-item').first().click()
        assert.equal(await list.isVisible(),false)
        assert.equal(await detail.isVisible(),true)
        await back.click()
        if (quality) {
          assert.equal(await facilities.isVisible(),true)
          await back.click()
        }
        assert.equal(await back.isVisible(),false)
        assert.equal(await list.isVisible(),true)
        assert.equal(await detail.isVisible(),false)
      }
    }
    if (file==='index.html') {
      assert.equal(await page.locator('main [role="tablist"]').count(),0)
      await page.locator('#home-status').filter({hasText:/일부 데이터|조회/}).waitFor()
      if(width>=1150) {
        const layout=await page.locator('.home-overview').evaluate(el=>{
          const rect=el.getBoundingClientRect()
          const content=el.closest('main').getBoundingClientRect()
          const bar=document.querySelector('.admin-topbar').getBoundingClientRect()
          return {width:Math.round(rect.width),height:Math.round(rect.height),above:Math.round(content.top-bar.bottom),below:Math.round(innerHeight-content.bottom)}
        })
        console.log('Home',width,height,layout)
        assert.ok(layout.above>=-1 && layout.below>=-1,'home should fit within the viewport')
        assert.ok(layout.width<=1540 && layout.height<=884,'home should stop growing on large displays')
        if (height>=1050) assert.ok(Math.abs(layout.above-layout.below)<=2,'center the content below the topbar')
        else assert.ok(layout.below<=70,'wasted space on a compact screen')
      }
      await page.getByRole('button',{name:'최근 5회 보기'}).click()
      await page.locator('#home-history').waitFor()
      await page.locator('#home-history').getByRole('button',{name:'닫기'}).click()
      await page.locator('#home-history').waitFor({state:'hidden'})
    }
    if (process.env.ADMIN_TEST_SHOTS && (width===1366 || ['index.html','public-data-changes.html','service-analytics.html','members.html','features.html','permissions.html','opening-hours.html','data-quality.html','api-usage.html'].includes(file))) {
      await page.screenshot({path:path.join(process.env.ADMIN_TEST_SHOTS,width+'-'+file+'.png')})
    }
    const metrics=await page.evaluate(()=>[document.documentElement.scrollWidth-innerWidth,document.documentElement.scrollHeight-innerHeight])
    assert.ok(metrics[0]<3,file+' overflows horizontally '+metrics[0])
    if(metrics[1]>3) heights[file.slice(0,-5)]=metrics[1]
  }
  await navigate('permissions.html')
  assert.equal(calls.filter(s=>s.endsWith('/audit-logs')).length,0)
  await Promise.all([page.waitForResponse(r=>r.url().includes('/audit-logs')), page.getByRole('tab',{name:'감사 이력'}).click()])
  assert.equal(calls.filter(s=>s.endsWith('/audit-logs')).length,1)
  await page.getByRole('tab',{name:'관리자 권한'}).click()
  for(const name of pages) {
    if(name==='permissions.html') continue
    try { await navigate(name) } catch(e) {errors.push(name+' '+e.message.slice(0,140))}
  }
  await navigate('members.html')
  await memberList.getByText('가상회원 0',{exact:true}).waitFor()
  console.log(width+'x'+height, pages.length+' screens, additional document height (px)',JSON.stringify(heights))
  assert.deepEqual(errors,[])
  if (width>760) assert.deepEqual(heights,{})
  await page.close()
}
;(async()=>{
  const browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL||'chrome',headless:true})
  try { for(const [width,height] of [[1366,768],[1920,1080],[390,844],[1280,720],[2560,1215]]) await run(browser,width,height) }
  finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
