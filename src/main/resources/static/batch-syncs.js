const authPageRoot = document.getElementById('batch-shell')
const el = (id) => document.getElementById(id)
const PAGE_SIZE = globalThis.AdminLoading?.rows(52, 315) ?? 20
let currentPage = 0, totalPages = 0, totalRows = 0
const number = (value) => new Intl.NumberFormat('ko-KR').format(value ?? 0)
const date = (value) => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '-'
function seoulDateValue(value) { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value); const part = (type) => parts.find((item) => item.type === type).value; return `${part('year')}-${part('month')}-${part('day')}` }
function render(rows) { const body = el('history'); body.replaceChildren(); if (!rows.length) { body.innerHTML = '<tr><td colspan="9">표시할 배치 실행 이력이 없습니다.</td></tr>'; return } rows.forEach((row) => { const tr = document.createElement('tr'); const cell = (value) => Object.assign(document.createElement('td'), { textContent: value }); const status = document.createElement('td'); status.innerHTML = `<span class="badge ${row.status === 'FAILED' ? 'failed' : ''}">${row.status === 'SUCCESS' ? '성공' : '실패'}</span>`; tr.append(cell(date(row.completedAt)), cell(row.triggerType === 'SCHEDULED' ? '정기' : '수동'), status, cell(`${row.rangeFrom || '-'} ~ ${row.rangeTo || '-'}`), cell(number(row.requestedPages)), cell(number(row.receivedRecords)), cell(number(row.insertedRecords)), cell(number(row.updatedRecords)), cell(row.errorMessage || '-')); body.append(tr) }) }
function renderPagination() { const target = el('history-pagination'); target.replaceChildren(); if (totalPages <= 1) return; [['이전', currentPage > 0, currentPage - 1], [`${currentPage + 1} / ${totalPages}`, false], ['다음', currentPage < totalPages - 1, currentPage + 1]].forEach(([label, enabled, page], index) => { const node = document.createElement(index === 1 ? 'span' : 'button'); node.textContent = label; if (index !== 1) { node.type = 'button'; node.className = 'secondary-button'; node.disabled = !enabled; node.addEventListener('click', () => void load(page)); } target.append(node) }) }
let request
async function load(page = 0) {
  request?.abort()
  const controller = request = new AbortController()
  const current = () => request === controller && authPageRoot.isConnected && !controller.signal.aborted
  const status = el('history-status'), body = el('history')
  status.className = 'status'
  status.textContent = '실행 이력을 불러오는 중입니다.'
  globalThis.AdminLoading?.start(body, PAGE_SIZE, 9)
  try {
    const query = new URLSearchParams({ from: el('from').value, to: el('to').value,
      status: el('batch-status').value, sort: el('batch-sort').value, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) })
    const response = await fetch('/api/admin/v1/batch-syncs/search?' + query, {
      cache:'no-store', signal:AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    })
    if (!current()) return
    if (response.status === 401 || response.status === 403) {
      body.replaceChildren()
      AdminAuth.reject(response.status, authPageRoot)
      return
    }
    if (!response.ok) throw new Error()
    const data = await response.json()
    if (!current()) return
    currentPage = data.page
    totalPages = data.totalPages
    totalRows = data.totalElements
    render(data.items)
    renderPagination()
    status.textContent = totalRows ? totalRows + '건의 실행 이력 · ' + (currentPage + 1) + '페이지' : '표시할 배치 실행 이력이 없습니다.'
  } catch {
    if (!current()) return
    status.className = 'status is-error'
    status.textContent = '실행 이력을 불러오지 못했습니다. 이전 결과가 보이면 조회를 다시 눌러 주세요.'
  } finally {
    if (current()) globalThis.AdminLoading?.finish(body)
  }
}
document.addEventListener('admin:before-route-change', () => request?.abort(), { once:true })
async function bootstrap() {
  try {
    if (!await AdminAuth.start(authPageRoot)) return
    const today = new Date(), before = new Date()
    before.setDate(today.getDate() - 29)
    el('to').value = seoulDateValue(today)
    el('from').value = seoulDateValue(before)
    el('history-refresh').addEventListener('click', () => void load(0))
    for (const id of ['batch-status', 'batch-sort']) {
      el(id).addEventListener('change', () => void load(0))
    }
    await load()
  } catch {
    if (!authPageRoot.isConnected) return
    el('history-status').textContent = '화면을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'
  }
}
bootstrap()
