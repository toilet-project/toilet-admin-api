// Run after node scripts/build-admin-preview.mjs --auth-review. All requests are local fixtures.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '../build/admin-auth-preview/admin-auth-review')
const csp = fs.readFileSync(path.join(root, '../_headers'), 'utf8').match(/Content-Security-Policy: (.+)/)[1].trim()
const origin = 'https://preview.geupddong.com'
const prefix = '/admin-auth-review/'
const beacon = '<script defer src="https://static.cloudflareinsights.com/beacon.min.js"></script>'
function latch() {
  let release
  const promise = new Promise(done => { release = done })
  return { promise, release }
}

async function run(browser) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(5000)
  const documents = [], profiles = [], errors = [], scripts = []
  let blockScript, started, failScript = false
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.isNavigationRequest()) documents.push(url.pathname)
    if (url.pathname === '/api/v1/auth/me') {
      profiles.push(url.pathname)
      return route.fulfill({json:{id:1,roles:['ADMIN'],nickname:'검증'}})
    }
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({json:{items:[],totalPages:0,totalElements:0,page:0}})
    }
    if (url.origin !== origin || !url.pathname.startsWith(prefix)) return route.abort()
    let name = url.pathname.slice(prefix.length) || 'index.html'
    if (!path.extname(name)) name += '.html'
    const file = path.resolve(root, name)
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.abort()
    if (name.endsWith('.html')) {
      // The CDN appends its own tag to each HTML response. It is blocked by the preview CSP.
      const body = fs.readFileSync(file,'utf8').replace('</body>',beacon+'</body>')
      return route.fulfill({body,contentType:'text/html',headers:{'Content-Security-Policy':csp}})
    }
    if (name.endsWith('.js')) scripts.push(name)
    if (name === 'members.js' && failScript) return route.abort()
    if (name === 'members.js' && blockScript) {
      started.release()
      await blockScript.promise
    }
    return route.fulfill({path:file})
  })

  const link = name => page.locator('.admin-nav-link[aria-label="' + name + '"]')
  const visible = key => page.locator('main[data-admin-page="' + key + '"]:visible')
  const settled = async key => {
    await visible(key).waitFor()
    await page.waitForFunction(() => !document.querySelector('.admin-frame[aria-busy=true]'))
  }
  await page.goto(origin+prefix+'features.html')
  await settled('features')
  await page.evaluate(() => {
    window.originalBar = document.querySelector('.admin-topbar')
    window.originalNav = document.querySelector('.admin-sidebar')
  })
  await link('권한 관리').click()
  await settled('permissions')
  console.log('After one menu click:',documents.length,'documents,',profiles.length,'profile checks')
  assert.equal(documents.length,1,'only the initial entry should load a document')
  assert.equal(profiles.length,1,'do not recheck the login on every visit')

  blockScript = latch()
  started = latch()
  await link('회원 관리').click()
  await page.waitForFunction(() => !!document.querySelector('link[rel=modulepreload][href*="members.js"]'))
  await started.promise
  await page.waitForFunction(() => [...document.styleSheets].some(sheet=>sheet.href?.includes('members.css')))
  assert.ok(await visible('permissions').isVisible(), 'keep prior content until modules are ready')
  assert.equal(await page.locator('.admin-route-loading:visible').count(),0)
  blockScript.release()
  await settled('members')
  blockScript = null
  await page.evaluate(() => history.replaceState({}, '', '?tab=all'))
  const visits = scripts.length
  await link('회원 관리').click()
  await page.waitForFunction(() => !document.querySelector('.admin-frame[aria-busy=true]'))
  assert.equal(scripts.length, visits, 'active menu preserves current filters')
  assert.equal(new URL(page.url()).search, '?tab=all')
  await page.goBack()
  await settled('permissions')
  await page.goForward()
  await settled('members')
  await link('전체 기능').click()
  await settled('features')
  // A late result from an abandoned visit must never overtake the last click.
  blockScript = latch()
  started = latch()
  await link('회원 관리').click()
  await page.waitForFunction(() => !!document.querySelector('link[rel=modulepreload][href*="members.js"]'))
  await started.promise
  await link('권한 관리').click()
  await settled('permissions')
  blockScript.release()
  blockScript = null
  await page.waitForFunction(() => !document.querySelector('link[rel=modulepreload]'))
  assert.ok(await visible('permissions').isVisible())
  assert.ok(await page.evaluate(()=>[...document.styleSheets].filter(sheet=>sheet.href?.includes('members.css'))
    .every(sheet=>sheet.media.mediaText==='not all')))

  // Preserve the guard for unsaved forms and the usable screen if a resource fails.
  await page.evaluate(()=>document.addEventListener('admin:will-route-change', e=>e.preventDefault(), {once:true}))
  await link('회원 관리').click()
  assert.ok(await visible('permissions').isVisible())
  failScript = true
  await link('회원 관리').click()
  await page.locator('.admin-route-error:visible').waitFor()
  assert.ok(await visible('permissions').isVisible())
  assert.equal(await visible('permissions').evaluate(el=>el.inert),false)
  failScript = false
  await link('회원 관리').click()
  await settled('members')
  assert.ok(await page.evaluate(() => window.originalBar === document.querySelector('.admin-topbar')
    && window.originalNav === document.querySelector('.admin-sidebar')))
  assert.equal(documents.length,1)
  assert.equal(profiles.length,1)
  assert.deepEqual(errors,[])
  console.log('PASS persistent shell, delayed module, current route, back and forward, CSP, late results, failure/retry, leave guard')
  await page.close()
}

;(async () => {
  const browser = await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || 'chrome',headless:true})
  try { await run(browser) } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode=1 })
