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

async function imageFile(page, type = 'image/png') {
  const src = await page.evaluate(type => {
    const canvas = document.createElement('canvas')
    canvas.width = 2000
    canvas.height = 600
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#116641'
    ctx.fillRect(0, 0, 2000, 600)
    return canvas.toDataURL(type)
  }, type)
  return { name: type === 'image/png' ? 'notice.png' : 'notice.jpg', mimeType: type, buffer: Buffer.from(src.split(',')[1], 'base64') }
}

async function checkImages(page, locator, writes, rejectNextSave) {
  const file = await imageFile(page)
  const dialog = locator('dialog')
  const reopen = async () => {
    await locator('list').locator('button').click()
    await dialog.waitFor()
  }
  const save = async () => {
    await locator('save').click()
    await dialog.waitFor({ state: 'hidden' })
    await page.getByText('공지를 비공개로 저장했습니다.').waitFor()
    return writes.at(-1)[2]
  }
  await locator('create').click()
  await locator('title').fill('이미지 공지')
  await locator('content').fill('## 새 기능\n홈에서 확인하세요.')
  const chooser = page.waitForEvent('filechooser')
  await locator('attach').click()
  await (await chooser).setFiles(file)
  await locator('preview').waitFor()
  await locator('preview').evaluate(img => img.decode())
  assert.equal(await locator('preview').evaluate(img => img.naturalWidth), 1600)
  assert.equal(await dialog.evaluate(d => d.scrollWidth > d.clientWidth), false)
  await locator('alt').fill('   ')
  const before = writes.length
  await locator('save').click()
  assert.equal(writes.length, before)
  assert.match(await locator('feedback').innerText(), /설명/)
  await locator('alt').fill('  화장실 안내  ')
  const created = await save()
  assert.equal(created.image.alt, '화장실 안내')
  assert.match(created.image.src, /^data:image\/png;base64,/)
  assert.ok(Buffer.from(created.image.src.split(',')[1], 'base64').length <= 512 * 1024)
  await reopen()
  assert.equal(await locator('preview').getAttribute('src'), created.image.src)
  assert.equal(await locator('alt').inputValue(), created.image.alt)
  await locator('title').fill('글 제목 수정')
  assert.equal('image' in await save(), false)
  await reopen()
  await locator('alt').fill('새 설명')
  assert.deepEqual((await save()).image, { ...created.image, alt: '새 설명' })
  await reopen()
  await locator('file').setInputFiles({ ...file, buffer: Buffer.from('<svg/>') })
  await locator('image-hint').filter({ hasText: '읽지 못했어요' }).waitFor()
  assert.equal(await locator('preview').getAttribute('src'), created.image.src)
  await locator('file').setInputFiles(await imageFile(page, 'image/jpeg'))
  await page.locator('#announcement-preview[src^="data:image/jpeg;"]').waitFor()
  assert.equal(await locator('alt').inputValue(), '')
  await locator('alt').fill('교체된 이미지')
  const replacement = await locator('preview').getAttribute('src')
  await rejectNextSave()
  assert.equal(await locator('preview').getAttribute('src'), replacement)
  assert.equal(await locator('alt').inputValue(), '교체된 이미지')
  assert.equal(await locator('title').inputValue(), '글 제목 수정')
  assert.equal(await locator('content').inputValue(), '## 새 기능\n홈에서 확인하세요.')
  assert.deepEqual((await save()).image, { src: replacement, alt: '교체된 이미지' })
  await reopen()
  await locator('remove').click()
  assert.equal(await locator('preview').isVisible(), false)
  assert.equal((await save()).image, null)
  await reopen()
  assert.equal(await locator('preview').getAttribute('src'), null)
  // Finishing the previous attachment after re-opening must not overwrite a new draft.
  await page.evaluate(() => {
    const decode = window.createImageBitmap
    window.createImageBitmap = file => new Promise(resolve => {
      window.resumeImage = () => {
        window.createImageBitmap = decode
        resolve(decode.call(window, file))
      }
    })
  })
  await locator('file').setInputFiles(file)
  await page.waitForFunction(() => !!window.resumeImage)
  assert.equal(await locator('save').isDisabled(), true)
  await locator('cancel').click()
  await locator('create').click()
  await page.evaluate(() => window.resumeImage())
  assert.equal(await locator('save').isEnabled(), true)
  assert.equal(await locator('preview').getAttribute('src'), null)
  await locator('cancel').click()
}

async function checkTranslations(page, locator, writes, rejectNextSave) {
  const language = locator('language'), dialog = locator('dialog')
  const title = locator('title'), content = locator('content'), alt = locator('alt')
  const reopen = async () => {
    await locator('list').locator('button').click()
    await dialog.waitFor()
    assert.equal(await language.inputValue(), 'ko')
  }
  const save = async () => {
    await locator('save').click()
    await dialog.waitFor({ state: 'hidden' })
    await locator('status').filter({ hasText: '공지를 비공개로 저장했습니다.' }).waitFor()
    return writes.at(-1)[2]
  }
  await locator('create').click()
  await dialog.waitFor()
  const count = writes.length
  await language.selectOption('en')
  await title.fill('  News  ')
  await locator('save').click()
  assert.equal(await language.inputValue(), 'ko')
  await title.fill('한국어 공지')
  await content.fill('내용')
  await locator('save').click()
  assert.equal(await language.inputValue(), 'en')
  assert.match(await locator('feedback').innerText(), /영어/)
  assert.equal(await title.inputValue(), '  News  ')
  await content.fill('## Updates\n' + attack)
  await locator('file').setInputFiles(await imageFile(page))
  await locator('preview').waitFor()
  await alt.fill('Illustration')
  await locator('save').click()
  assert.equal(await language.inputValue(), 'ko')
  assert.match(await locator('feedback').innerText(), /한국어 설명/)
  assert.equal(writes.length, count)
  await alt.fill('안내 그림')
  const translations = { en: { title: 'News', content: '## Updates\n' + attack, imageAlt: 'Illustration' } }
  for (const locale of ['ja', 'zh-CN', 'zh-TW', 'zh-HK']) {
    await language.selectOption(locale)
    assert.equal(await title.inputValue(), '')
    assert.equal(await alt.inputValue(), '')
    assert.equal(await locator('preview').getAttribute('alt'), '안내 그림')
    await title.fill(locale)
    await content.fill(locale + ' 안내')
    translations[locale] = { title: locale, content: locale + ' 안내' }
  }
  assert.equal(await dialog.evaluate(d => d.scrollWidth > d.clientWidth), false)
  const created = await save()
  assert.equal(created.title, '한국어 공지')
  assert.equal(created.content, '내용')
  assert.equal(created.image.alt, '안내 그림')
  assert.deepEqual(created.translations, translations)
  await reopen()
  await title.fill('한국어만 변경')
  assert.equal('translations' in await save(), false)
  await reopen()
  await language.selectOption('en')
  assert.equal(await alt.inputValue(), 'Illustration')
  assert.equal(await content.inputValue(), translations.en.content)
  await title.fill('New title')
  await rejectNextSave()
  assert.equal(await title.inputValue(), 'New title')
  await language.selectOption('ko')
  assert.equal(await title.inputValue(), '한국어만 변경')
  await language.selectOption('ja')
  await title.fill('')
  await content.fill('')
  delete translations.ja
  translations.en.title = 'New title'
  const updated = await save()
  assert.deepEqual(updated.translations, translations)
  assert.equal('image' in updated, false)
  await reopen()
  await language.selectOption('en')
  await locator('file').setInputFiles(await imageFile(page, 'image/jpeg'))
  await page.locator('#announcement-preview[src^="data:image/jpeg;"]').waitFor()
  assert.equal(await alt.inputValue(), '')
  await alt.fill('Updated image')
  await language.selectOption('ko')
  assert.equal(await alt.inputValue(), '')
  await alt.fill('바꾼 이미지')
  translations.en.imageAlt = 'Updated image'
  const replaced = await save()
  assert.equal(replaced.image.alt, '바꾼 이미지')
  assert.deepEqual(replaced.translations, translations)
  await reopen()
  await language.selectOption('en')
  await locator('remove').click()
  const removed = await save()
  assert.equal(removed.image, null)
  delete translations.en.imageAlt
  assert.deepEqual(removed.translations, translations)
  await reopen()
  for (const locale of Object.keys(translations)) {
    await language.selectOption(locale)
    await title.fill('')
    await content.fill('')
  }
  assert.deepEqual((await save()).translations, {})
  await locator('create').click()
  await language.selectOption('ja')
  await title.fill('취소할 초안')
  await locator('cancel').click()
  await locator('create').click()
  await language.selectOption('ja')
  assert.equal(await title.inputValue(), '')
  await locator('cancel').click()
}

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
    if (mode === 'readonly' || preview) {
      const file = await imageFile(page)
      detail.image = { src: 'data:image/png;base64,' + file.buffer.toString('base64'), alt: '안내 이미지' }
      if (!preview) detail.translations = { en: { title: 'News', content: 'Update', imageAlt: 'New image' } }
    }
    page.on('pageerror', error => errors.push(error.message))
    await context.route('**/*', route => {
      const req = route.request()
      const url = new URL(req.url())
      if (url.origin === admin) {
        if (preview && url.pathname.startsWith('/api/')) {
          requests.push([req.method(), url.pathname + url.search])
          const item = { id: detail.id, title: detail.title, publishedAt: timestamp }
          return route.fulfill({ json: url.pathname === '/api/v1/announcements' ? [item] : { ...item, content: detail.content, image: detail.image } })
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
        const size = Number(url.searchParams.get('size'))
        assert.equal(size, Math.floor((850 - 305) / 80))
        const number = Number(url.searchParams.get('page'))
        const { content, image, ...item } = detail
        const items = mode === 'mobile' && !writes.length ? [] : [number ? { ...item, title: '지난 공지' } : item]
        return reply({ items, page: number, size, totalPages: items.length ? 2 : 0, totalElements: items.length ? size + 1 : 0 })
      }
      const body = req.postDataJSON()
      writes.push([req.method(), url.pathname, body])
      if (conflict) {
        conflict = false
        return reply({}, 409)
      }
      detail = { ...detail, ...body, id: 20, version: (body.version ?? -1) + 1 }
      return reply(detail)
    })
    await page.goto(admin + (preview ? '/admin-auth-review' : '') + '/announcements.html')
    const locator = name => page.locator('#announcement-' + name)
    const dialog = locator('dialog')
    async function rejectNextSave() {
      const count = writes.length
      conflict = true
      await locator('save').click()
      await locator('feedback').filter({ hasText: /다른 관리자가 먼저/ }).waitFor()
      assert.equal(writes.length, count + 1)
      assert.equal(await dialog.isVisible(), true)
      assert.equal(await locator('visible').isChecked(), false)
      assert.equal(await locator('save').isEnabled(), true)
      assert.equal(await locator('editor').evaluate(form => form.inert), false)
    }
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
        assert.equal(await locator('preview').getAttribute('alt'), detail.image.alt)
        assert.equal(await locator('alt').isEditable(), false)
        assert.equal(await locator('attach').isVisible(), false)
        assert.equal(await locator('remove').isVisible(), false)
        assert.equal(writes.length, 0)
        if (!preview) {
          await locator('language').selectOption('en')
          assert.equal(await locator('title').inputValue(), 'News')
          assert.equal(await locator('content').inputValue(), 'Update')
          assert.equal(await locator('alt').inputValue(), 'New image')
          assert.equal(await locator('content').isEditable(), false)
          assert.equal(await locator('save').isVisible(), false)
        }
        if (preview) {
          assert.equal(await locator('language').isVisible(), false)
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
    // uncheck() can succeed against the hidden, reset form before the detail GET finishes.
    await dialog.waitFor()
    assert.equal(await locator('visible').isChecked(), true)
    await locator('visible').uncheck()
    await locator('content').fill('수정 후 비공개')
    const button = locator('save')
    await button.scrollIntoViewIfNeeded()
    const before = await button.boundingBox()
    await rejectNextSave()
    const after = await button.boundingBox()
    assert.ok(Math.abs(after.y - before.y) <= 1, 'save target moved on conflict')
    assert.equal(await locator('title').inputValue(), '새 기능 안내')
    assert.equal(await locator('content').inputValue(), '수정 후 비공개')
    const [retried] = await Promise.all([
      page.waitForResponse(response => response.url() === api + base + '/20' && response.request().method() === 'PUT'),
      button.click(),
    ])
    assert.equal(retried.status(), 200)
    await dialog.waitFor({ state: 'hidden' })
    await locator('status').filter({ hasText: '공지를 비공개로 저장했습니다.' }).waitFor()
    assert.deepEqual(writes[1], writes[2])
    assert.deepEqual(writes[2], ['PUT', base + '/20', { title: '새 기능 안내', content: '수정 후 비공개', visible: false, version: 0 }])
    await checkImages(page, locator, writes, rejectNextSave)
    await checkTranslations(page, locator, writes, rejectNextSave)
    await page.evaluate(() => window.AdminNavigation.go('/features.html'))
    await page.locator('.feature-item[href="/announcements.html"]').click()
    await locator('list').locator('strong').waitFor()
    assert.equal(await page.locator('.admin-nav-link[aria-current="page"]').getAttribute('href'), '/announcements.html')
    await locator('list').locator('button').click()
    await dialog.waitFor()
    await locator('file').setInputFiles(await imageFile(page))
    await locator('preview').waitFor()
    await locator('alt').fill('권한 해제 시 삭제할 설명')
    await locator('language').selectOption('en')
    await locator('title').fill('Draft')
    await locator('content').fill('Draft content')
    expired = true
    await locator('save').click()
    await page.locator('#auth-shell').waitFor()
    assert.equal(await locator('list').locator('li').count(), 0)
    assert.equal(await locator('content').inputValue(), '')
    assert.equal(await locator('language').inputValue(), 'ko')
    assert.equal(await locator('title').inputValue(), '')
    assert.equal(await locator('alt').inputValue(), '')
    assert.equal(await locator('preview').getAttribute('src'), null)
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
