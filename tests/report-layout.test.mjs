import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const css = readFileSync(new URL('../src/main/resources/static/reports.css', import.meta.url), 'utf8')
const html = readFileSync(new URL('../src/main/resources/static/reports.html', import.meta.url), 'utf8')

test('report queue has a bounded desktop width without overriding the mobile stack', () => {
  const desktop = css.slice(css.indexOf('@media (min-width: 761px)'), css.indexOf('.report-resolution {'))
  const shared = readFileSync(new URL('../src/main/resources/static/admin-responsive.css', import.meta.url), 'utf8')
  assert.match(shared, /--work-list-width:clamp\(320px,24%,370px\)/)
  assert.match(shared, /@media \(min-width:1101px\) \{\s*\.admin-frame main\.dashboard-shell :is\(\.review-layout,[^{]*\{\s*grid-template-columns:var\(--work-list-width\) minmax\(0,1fr\)/)
  assert.doesNotMatch(desktop, /(?:\.report-review-shell \{ max-width|\.review-layout \{ grid-template-columns)/)
  assert.equal(css.replace(desktop, '').includes('.review-layout'), false)
})

test('narrow queue keeps full names and metadata wrapped and styles load last', () => {
  assert.match(css, /\.report-list-item > strong \{[^}]*white-space: normal;[^}]*overflow-wrap: anywhere;/)
  assert.match(css, /\.report-list-meta \{[^}]*flex-wrap: wrap;/)
  assert.match(css, /\.review-detail-column \{ min-width: 0; \}/)
  assert.ok(html.indexOf('/reports.css?v=') > html.indexOf('/admin-responsive.css'))
})
