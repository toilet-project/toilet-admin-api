// Isolated static admin + synthetic API. No request leaves Playwright.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const assets = path.resolve(__dirname, '../src/main/resources/static')
const previewOrigin = 'https://preview.geupddong.com'
const api = 'https://api.geupddong.com'
const base = '/api/admin/v1/announcements'
const attack = '<img src=x onerror=alert(1)>'
const timestamp = '2026-12-01T12:00:00+09:00'

async function verify(browser, mode) {
  const preview = mode === 'public-preview'
  const admin = preview ? previewOrigin : 'https://admin.example.test'
  const context = await browser.newContext({ viewport: { width: mode === 'mobile' ? 360 : 1400, height: 850 } })
  try {
    if (mode === 'readonly' || preview) await context.addInitScript(() => { window.AdminPreviewRuntime = true })
    const page = await context.newPage()
    page.setDefaultTimeout(6000)
    const requests = [], writes = [], errors = []
    let conflict = false, failRead = mode === 'desktop', expired = false
    let detail = { id: 12, title: attack, content: '한 줄\n두 줄', visible: false, publishedAt: null, updatedAt: timestamp, version: 0 }
    page.on('pageerror', error => errors.push(error.message))
    await context.route('**/*', route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === admin) {
        if (preview && url.pathname.startsWith('/api/')) {
          requests.push([req.method(), url.pathname + url.search])
          const item = { id: detail.id, title: detail.title, publishedAt: timestamp }
          return route.fulfill({ json: url.pathname === '/api/v1/announcements' ? [item] : { ...item, content: detail.content } })
        }
        const file = path.resolve(assets, '.' + url.pathname.replace(/^\/admin-auth-review\//, '/'))
        if (!file.startsWith(assets + path.sep)) return route.abort()
        return route.fulfill({ path: file })
      }
      if (url.origin !== api) return route.abort()
      const reply = (json, status = 200) => route.fulfill({
        status, json, headers: {
          'Access-Control-Allow-Origin': admin, 'Access-Control-Allow-Credentials': 'true',
          'Access-Control-Allow-Methods': 'GET, POST, PUT', 'Access-Control-Allow-Headers': 'content-type',
        },
      })
      if (req.method() === 'OPTIONS') return reply({})
      if (url.pathname === '/api/v1/auth/me') return reply({ roles: [mode === 'forbidden' ? 'USER' : 'ADMIN'] }, mode === 'guest' ? 401 : 200)
      if (!url.pathname.startsWith(base)) return route.abort()
      requests.push(url.pathname)
      if (expired) return reply({}, 403)
      if (req.method() === 'GET') {
        if (failRead) { failRead = false; return reply({}, 500) }
        if (url.pathname === base + '/' + detail.id) return reply(detail)
        assert.equal(url.pathname, base)
        assert.equal(url.searchParams.get('size'), '10')
        const number = Number(url.searchParams.get('page'))
        const { content, ...item } = detail
        const items = mode === 'mobile' && !writes.length ? [] : [number ? { ...item, title: '지난 공지' } : item]
        return reply({ items, page: number, size: 10, totalPages: items.length ? 2 : 0, totalElements: items.length ? 11 : 0 })
      }
      const body = req.postDataJSON()
      writes.push([req.method(), url.pathname, body])
      if (conflict) return reply({}, 409)
      detail = { ...detail, ...body, id: 20, version: (body.version ?? -1) + 1 }
      return reply(detail)
    })
    await page.goto(admin + (preview ? '/admin-auth-review' : '') + '/announcements.html')
    const locator = name => page.locator('#announcement-' + name)
    const dialog = locator('dialog')
    if (mode === 'guest' || mode === 'forbidden') {
      await page.locator('#auth-shell').waitFor()
      assert.equal(await page.locator('#announcements-shell').isVisible(), false)
      assert.deepEqual(requests, [])
      return
    }
    if (mode === 'desktop') await locator('refresh').click()
    if (mode === 'mobile') await page.getByText('등록된 공지사항이 없습니다.').waitFor()
    else {
      await locator('list').locator('strong').waitFor()
      assert.equal(await locator('list').locator('strong').textContent(), attack)
      assert.equal(await locator('list').locator('img').count(), 0)
      await locator('list').locator('button').click()
      await dialog.waitFor()
      assert.equal(await locator('content').inputValue(), detail.content)
      if (mode === 'readonly' || preview) {
        assert.equal(await locator('create').isVisible(), false)
        assert.equal(await locator('save').isVisible(), false)
        assert.equal(await locator('content').isEditable(), false)
        assert.equal(writes.length, 0)
        if (preview) {
          assert.deepEqual(requests, [['GET', '/api/v1/announcements'], ['GET', '/api/v1/announcements/12']])
          assert.equal(await locator('visible').isChecked(), true)
          assert.equal(await locator('visible').isDisabled(), true)
          await locator('cancel').click()
          assert.match(await locator('status').innerText(), /프리뷰에 공개된 최근 공지 최대 20건/)
          assert.match(await locator('list').locator('small').innerText(), /게시/)
          assert.equal(await locator('pager').isVisible(), false)
        }
        return
      }
      await page.keyboard.press('Escape')
      await locator('next').click()
      await page.getByText('지난 공지', { exact: true }).waitFor()
      await locator('prev').click()
    }
    await locator('create').click()
    assert.equal(await locator('visible').isChecked(), false)
    assert.equal(await locator('title').getAttribute('maxlength'), '100')
    assert.equal(await locator('content').getAttribute('maxlength'), '5000')
    await locator('title').fill('    ')
    await locator('content').fill('기능 안내\n' + attack)
    await locator('save').click()
    assert.match(await locator('feedback').innerText(), /입력/)
    assert.equal(writes.length, 0)
    await locator('title').fill('  새 기능 안내  ')
    assert.equal(await locator('feedback').innerText(), '')
    await locator('visible').check()
    assert.equal(await dialog.evaluate(d => d.scrollWidth > d.clientWidth), false)
    await locator('save').click()
    await page.getByText('공지를 공개로 저장했습니다.').waitFor()
    assert.deepEqual(writes[0], ['POST', base, { title: '새 기능 안내', content: '기능 안내\n' + attack, visible: true }])
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await locator('list').locator('button').click()
    await locator('visible').uncheck()
    await locator('content').fill('수정 후 비공개')
    conflict = true
    await locator('save').click()
    await page.getByText(/다른 관리자가 먼저/).waitFor()
    assert.equal(await locator('content').inputValue(), '수정 후 비공개')
    conflict = false
    await locator('save').click()
    await page.getByText('공지를 비공개로 저장했습니다.').waitFor()
    assert.deepEqual(writes[2], ['PUT', base + '/20', { title: '새 기능 안내', content: '수정 후 비공개', visible: false, version: 0 }])
    await page.evaluate(() => window.AdminNavigation.go('/features.html'))
    await page.locator('.feature-item[href="/announcements.html"]').click()
    await locator('list').locator('strong').waitFor()
    assert.equal(await page.locator('.admin-nav-link[aria-current="page"]').getAttribute('href'), '/announcements.html')
    expired = true
    await locator('list').locator('button').click()
    await page.locator('#auth-shell').waitFor()
    assert.equal(await locator('list').locator('li').count(), 0)
    assert.equal(await locator('content').inputValue(), '')
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}

async function run() {
  const browser = await chromium.launch({ headless: true, channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' })
  try {
    for (const mode of ['desktop', 'mobile', 'guest', 'forbidden', 'readonly', 'public-preview']) {
      await verify(browser, mode)
      console.log('Announcements verified', mode)
    }
  } finally {
    await browser.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
