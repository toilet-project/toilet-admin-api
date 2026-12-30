// Offline layout regression check. Set PLAYWRIGHT_MODULE to a local Playwright installation if needed.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const read = name => fs.readFileSync(path.resolve(__dirname, '../src/main/resources/static', name), 'utf8')

const queues = {
  reports: ['report-list', 'reports = sample.items; totalPages = sample.totalPages; currentPage = sample.page; selectedReportId = 1; renderReports()'],
  regions: ['region-list', 'listData = sample; selected = 1; renderList()'],
  toilets: ['toilet-list', 'listData = sample; selectedId = 1; renderList()'],
  'opening-hours': ['opening-hours-list', 'selectedKey = 1; renderList(sample)']
}

async function check(browser, name, [id, render]) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' })
  await page.route('**/*', route => route.abort())
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  const html = read(name + '.html')
  const css = Array.from(html.matchAll(/href="\/([^"?]+\.css)/g), match => read(match[1])).join('\n')
  const main = html.match(/<main id="[^"]+" class="dashboard-shell[\s\S]*?<\/main>/)[0].replace(' hidden>', '>')
  await page.setContent(`<!doctype html><html lang="ko"><head><style>${css}</style></head>
    ${html.match(/<body[^>]*>/)[0]}<div class="admin-frame"><aside class="admin-sidebar"></aside>
    <div class="admin-workspace"><header class="admin-topbar"></header>${main}</div></div></body></html>`)
  await page.addScriptTag({ content: read('admin-responsive.js') })
  // Exercise the screen's own rendering and pagination without starting auth, API or map initialization.
  await page.addScriptTag({ content: read(name + '.js').replace(/(?:bootstrap|void start)\(\)\s*$/, '') })
  await page.evaluate(id => {
    const name = '강원특별자치도 강릉시 올림픽파크 제2주차장 남녀공용 공중화장실'
    const roadAddress = '강원특별자치도 강릉시 올림픽로 123-1 강릉국제아이스하키경기장 제2주차장 관리사무소 옆'
    window.sample = {
      totalElements: 55120, totalPages: 5512, page: 2456,
      items: Array.from({ length: 10 }, (_, i) => ({
        id: i + 1, toiletId: i + 1, patternKey: i + 1, name, toiletName: name, sampleName: name,
        location: { roadAddress }, roadAddress, region: { sidoName: '강원특별자치도', sigunguName: '강릉시' },
        reportType: 'OPEN_TIME_CORRECTION', reporterKind: 'GUEST', createdAt: '2026-12-01T00:00:00Z',
        status: id === 'region-list' ? 'ADDRESS_UNVERIFIED' : 'PENDING', toiletType: '개방화장실', visibilityStatus: 'VISIBLE', managementNumber: '12345-01234',
        openTime: '월~금요일 오전 9시~오후 6시', openTimeDetail: '주말 및 공휴일 휴무',
        facilityCount: 1204, targetCount: 1160, protectedCount: 44
      }))
    }
  }, id)
  await page.addScriptTag({ content: render })
  assert.deepEqual(errors, [])
  for (const [width, height] of [[1920, 1080], [1366, 768], [1024, 640], [820, 768], [390, 844], [320, 640]]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const result = await page.locator('#' + id).evaluate(list => {
      const cards = Array.from(list.children)
      const nav = list.parentElement.querySelector('nav')
      const box = el => el.getBoundingClientRect()
      const inside = (el, outer) => box(el).top >= box(outer).top && box(el).bottom <= box(outer).bottom
      const fits = el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1
      const buttons = Array.from(nav.querySelectorAll('button'))
      return {
        count: cards.length, listHeight: list.clientHeight, cardHeight: cards[0].offsetHeight,
        gap: Math.round(box(cards[1]).top - box(cards[0]).bottom),
        overflows: cards.filter(card => !fits(card) || Array.from(card.children).some(line => !inside(line, card))).length,
        clipped: Array.from(cards[0].children).filter(line => !fits(line)).map(line => line.className),
        addressHeights: Array.from(list.querySelectorAll('.toilet-list-address'), el => el.clientHeight),
        buttonCount: buttons.length,
        cut: buttons.filter(button => !fits(button) || box(button).left < box(nav).left || box(button).right > box(nav).right).map(button => button.outerHTML),
        extraWidth: document.body.scrollWidth - innerWidth
      }
    })
    const context = name + ' ' + width + 'px'
    assert.equal(result.count, 10, context)
    assert.ok(result.listHeight >= result.cardHeight, context + ' must fit a full card')
    assert.ok(result.gap > 0, context + ' overlapping cards')
    assert.equal(result.overflows, 0, context)
    assert.deepEqual(result.clipped, [], context)
    assert.equal(result.buttonCount, name === 'reports' ? 2 : 9, context)
    assert.deepEqual(result.cut, [], context)
    assert.equal(result.extraWidth, 0, context)
    if (name === 'toilets') {
      assert.equal(result.addressHeights.length, 10)
      assert.ok(result.addressHeights.every(height => height >= 36), context + ' must fit two address lines')
    }
  }
  assert.deepEqual(errors, [])
  await page.close()
  console.log(name + ' queue passed')
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const [name, queue] of Object.entries(queues)) await check(browser, name, queue)
  } finally {
    await browser.close()
  }
})()
