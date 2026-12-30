const el = (id) => document.getElementById(id)
const API_BASE = 'https://api.geupddong.com'
const REVIEW_SIZE = AdminHomeModel.REVIEW_SIZE
const number = (value) => new Intl.NumberFormat('ko-KR').format(value ?? 0)
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character])

const healthKeys = ['service', 'host']
const usageKeys = ['batch', 'analytics', 'cloudflare']
const state = {
  period: 7,
  reviewType: 'reports',
  reviewSelection: 'initial',
  reviewPages: { reports: 0, coordinates: 0, regions: 0 },
  reviews: {},
}
const jobs = new Map()
const skeleton = '<span class="admin-skeleton" aria-hidden="true"></span>'
const countOrDash = value => Number.isFinite(value) ? number(value) : '—'
let batchController
function rememberFilters() {
  if (!window.history?.replaceState) return
  const url = new URL(window.location.href)
  const params = url.searchParams
  params.delete('home')
  if (state.reviewSelection === 'manual') params.set('queue', state.reviewType)
  else params.delete('queue')
  const page = state.reviewPages[state.reviewType]
  if (page) params.set('page', String(page + 1))
  else params.delete('page')
  if (state.period === 7) params.delete('period')
  else params.set('period', String(state.period))
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
}

function restoreFilters() {
  const params = new URLSearchParams(window.location?.search)
  if (Object.hasOwn(state.reviewPages, params.get('queue'))) {
    state.reviewType = params.get('queue')
    state.reviewSelection = 'manual'
  }
  const page = Number(params.get('page'))
  if (Number.isInteger(page) && page > 0 && page <= 100000) {
    state.reviewPages[state.reviewType] = page - 1
    state.reviewSelection = 'manual'
  }
  const period = Number(params.get('period'))
  if ([1, 7, 30].includes(period)) state.period = period
}
const homeRoot = document.querySelector('main[data-admin-page="home"]')
const homeController = new AbortController()
let homeActive = true
let homeEventsBound = false
let hostPollTimer = null
const isHomeActive = () => homeActive && homeRoot?.isConnected
function assertHomeActive() {
  if (!isHomeActive()) throw new DOMException('운영 홈을 떠났습니다.', 'AbortError')
}
document.addEventListener('admin:before-route-change', () => {
  el('refresh').disabled = false
  homeActive = false
  homeController.abort()
  clearTimeout(hostPollTimer)
  periodChartSize?.disconnect()
  if (window.AdminHomeRefresh === refreshAll || window.AdminHomeRefresh === bootstrap) delete window.AdminHomeRefresh
}, { once: true })
let serviceHealth = null
let hostDiskStatus = null
let hostRequest = null
const hostNumber = (value, digits = 1) => typeof value === 'number' && Number.isFinite(value) ? value.toLocaleString('ko-KR', {maximumFractionDigits: digits}) : '—'
const hostPercent = value => typeof value === 'number' && Number.isFinite(value) ? `${hostNumber(value)}%` : '—'

function renderServiceHealth() {
  if (!isHomeActive()) return
  const rows = [...(serviceHealth || [])]
  if (hostDiskStatus) rows.push(['디스크', hostDiskStatus])
  const abnormal = rows.filter(([, status]) => status !== 'UP').map(([name]) => name)
  // Keep the initial loading label while the other check is still pending.
  if (!abnormal.length && (!serviceHealth || !hostDiskStatus)) return
  setState(el('service-overall'), worstStatus(rows.map(([, status]) => status)))
  el('service-note').textContent = abnormal.length ? `${abnormal.join('·')} 상태를 확인해 주세요.` : '확인된 서비스 이상이 없습니다.'
}

function renderHomeHost(data) {
  if (!isHomeActive()) return
  const v = data.latest || {}
  const timestamp = Date.parse(data.generatedAt)
  const age = Date.now() - timestamp
  const fresh = data.status === 'OK' && Number.isFinite(age) && age >= -60000 && age <= 180000
  const today = data.days?.find(day => day.date === seoulDateValue(new Date()))
  for (const [key, metric] of [['cpu','cpuPercent'], ['memory','memoryPercent'], ['disk','diskPercent']]) {
    el(`home-host-${key}`).textContent = hostPercent(v[metric])
    const value = v[metric]
    const valid = typeof value === 'number' && Number.isFinite(value)
    const gauge = el(`home-host-${key}-gauge`)
    gauge.style.setProperty('--gauge-value', `${valid ? Math.max(0, Math.min(100, value)) : 0}%`)
    gauge.dataset.level = !fresh || !valid ? 'unknown' : value >= 90 ? 'critical' : value >= 80 ? 'warning' : 'normal'
    gauge.title = !fresh || !valid ? '최근 수집 상태를 확인해 주세요.' : value >= 80 ? '높은 사용률입니다. 상세 화면에서 지속 시간과 추이를 확인하세요.' : '최근 수집한 사용률'
    if (key !== 'disk') {
      const values = today?.metrics?.[metric]
      el(`home-host-${key}-note`).textContent = `평균 ${hostPercent(values?.avg)}\n최대 ${hostPercent(values?.max)}`
      el(`home-host-${key}-note`).title = '한국 시간 기준 오늘 평균과 최대'
    }
  }
  const speed = value => value == null ? '—' : `${hostNumber(value,3)} Mbps`
  el('home-host-network').textContent = speed(v.txMbps)
  el('home-host-network-note').textContent = speed(v.rxMbps)
  el('home-host-disk-note').textContent = `남은 공간\n${v.diskAvailableBytes == null ? '—' : hostNumber(v.diskAvailableBytes / 1024 ** 3,1) + ' GiB'}`
  el('home-host-note').textContent = fresh ? `${formatDateTime(data.generatedAt)} 수집 · 평균/최대는 오늘 기준` : data.latest ? `수집 지연 · 마지막 기록 ${formatDateTime(data.generatedAt)}` : data.message || '미니 PC 기록을 확인하지 못했습니다.'
  el('home-host-title').closest('article').dataset.state = fresh ? 'fresh' : 'stale'
  // Both home cards consume the exact host sample used by the detailed monitor.
  const validDisk = fresh && typeof v.diskPercent === 'number' && Number.isFinite(v.diskPercent)
  hostDiskStatus = validDisk ? (v.diskPercent >= 90 ? 'DOWN' : v.diskPercent >= 80 ? 'WARN' : 'UP') : 'UNKNOWN'
  setState(el('service-disk'), hostDiskStatus, validDisk ? `${hostPercent(v.diskPercent)} 사용` : '확인 필요')
  renderServiceHealth()
  return fresh
}

function loadHomeHost() {
  if (!isHomeActive()) return Promise.resolve(false)
  if (hostRequest) return hostRequest
  hostRequest = (async () => {
    try {
      const data = await fetchJson('/api/admin/v1/operations/host?days=7', {credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(8000)})
      return renderHomeHost(data)
    } catch (error) {
      if (!isHomeActive()) return false
      if (error instanceof AuthError) return handleAuthError(error)
      renderHomeHost({message:'미니 PC 기록을 확인하지 못했습니다.'})
      return false
    } finally { hostRequest = null }
  })()
  return hostRequest
}

function pollHomeHost() {
  if (!isHomeActive()) return
  hostPollTimer = setTimeout(() => {
    if (!isHomeActive()) return
    if (!document.hidden && !el('dashboard-shell').hidden) void refreshCards(healthKeys, true)
    pollHomeHost()
  }, 60000)
}

const reviewConfig = {
  reports: {
    title: '제보 검토',
    link: '/reports.html',
    headers: ['화장실', '제보 유형', '접수 시각', '경과'],
  },
  coordinates: {
    title: '중복 좌표',
    link: '/data-quality.html',
    headers: ['대표 시설', '지역', '연결 제보', '시설 수'],
  },
  regions: {
    title: '행정구역 검토',
    link: '/regions.html',
    headers: ['화장실', '검토 사유', '현재 주소', '경과'],
  },
}

class AuthError extends Error {
  constructor(status) {
    super('관리자 인증이 필요합니다.')
    this.status = status
  }
}

function parseKoreanDate(value) {
  if (!value) return null
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}+09:00`
  const parsed = new Date(normalized)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function formatDateTime(value) {
  const parsed = parseKoreanDate(value)
  return parsed ? new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(parsed) : '-'
}

function formatMonthDay(value) {
  // A dashboard date already denotes a Korean calendar day, without a time or zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.slice(5).replace('-', '.')
  const parsed = parseKoreanDate(value)
  return parsed ? new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit',
  }).format(parsed) : '-'
}

function formatAge(value) {
  const parsed = parseKoreanDate(value)
  if (!parsed) return '-'
  const minutes = Math.max(0, Math.floor((Date.now() - parsed.getTime()) / 60000))
  if (minutes < 60) return `${minutes}분`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}시간`
  return `${Math.floor(hours / 24)}일 ${hours % 24}시간`
}

function ageHours(value) {
  const parsed = parseKoreanDate(value)
  return parsed ? Math.max(0, (Date.now() - parsed.getTime()) / 3600000) : 0
}

function seoulDateValue(value) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value)
  const part = (type) => parts.find((item) => item.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function periodRange(days) {
  const today = new Date()
  const from = new Date(today.getTime() - (days - 1) * 86400000)
  return { from: seoulDateValue(from), to: seoulDateValue(today) }
}

function statusText(status) {
  return ({ UP: '정상', SUCCESS: '성공', NO_DATA: '데이터 대기', NOT_CONFIGURED: '연동 필요', WAITING_FOR_DATA: '데이터 대기', WARN: '주의', STALE: '확인 필요', DOWN: '장애', FAILED: '실패', UNKNOWN: '정보 없음', UNAVAILABLE: '연동 필요', AUTH_ERROR: '권한 확인', QUOTA_LIMITED: '한도 확인', API_UNAVAILABLE: '조회 지연' })[status] || '확인 필요'
}

function statusClass(status) {
  if (status === 'UP' || status === 'SUCCESS') return 'state-good'
  if (status === 'WARN' || status === 'STALE' || status === 'NO_DATA' || status === 'WAITING_FOR_DATA' || status === 'NOT_CONFIGURED' || status === 'AUTH_ERROR' || status === 'QUOTA_LIMITED' || status === 'API_UNAVAILABLE') return 'state-warn'
  if (status === 'DOWN' || status === 'FAILED') return 'state-bad'
  return 'state-unknown'
}

function setState(target, status, detail) {
  target.className = `state ${statusClass(status)}`
  target.textContent = detail || statusText(status)
}

function worstStatus(statuses) {
  const rank = { DOWN: 4, FAILED: 4, WARN: 3, STALE: 3, UNKNOWN: 2, UNAVAILABLE: 2, UP: 1, SUCCESS: 1 }
  return statuses.reduce((worst, current) => (rank[current] || 2) > (rank[worst] || 0) ? current : worst, 'UP')
}

async function fetchJson(url, options = {}) {
  assertHomeActive()
  const signal = AbortSignal.any([homeController.signal, AbortSignal.timeout(16000), ...(options.signal ? [options.signal] : [])])
  const response = await fetch(url, { ...options, signal })
  assertHomeActive()
  signal.throwIfAborted()
  if (response.status === 401 || response.status === 403) throw new AuthError(response.status)
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    assertHomeActive()
    throw new Error(payload?.error?.message || payload?.message || '데이터를 불러오지 못했습니다.')
  }
  const payload = await response.json()
  signal.throwIfAborted()
  assertHomeActive()
  return payload
}

async function loadOperations() {
  try {
    const data = await fetchJson('/api/admin/v1/operations/status', {signal: AbortSignal.timeout(8000)})
    if (!isHomeActive()) return false
    setState(el('service-admin'), data.admin.status)
    setState(el('service-api'), data.publicApi.status)
    setState(el('service-db'), data.database.status)
    setState(el('batch-overall'), data.batch.status)
    el('batch-last').textContent = data.batch.completedAt ? formatDateTime(data.batch.completedAt) : '기록 없음'
    el('batch-overall').title = data.batch.message || ''
    serviceHealth = [['관리자', data.admin.status], ['공개 API', data.publicApi.status], ['데이터베이스', data.database.status], ['배치 수집', data.batch.status]]
    renderServiceHealth()
    return true
  } catch (error) {
    if (!isHomeActive()) return false
    if (error instanceof AuthError) return handleAuthError(error)
    ;['service-admin', 'service-api', 'service-db', 'batch-overall'].forEach((id) => setState(el(id), 'UNKNOWN'))
    serviceHealth = ['관리자', '공개 API', '데이터베이스', '배치 수집'].map(name => [name, 'UNKNOWN'])
    renderServiceHealth()
    el('batch-last').textContent = '—'
    el('batch-overall').title = ''
    return false
  }
}

function formatBytes(value) {
  const bytes = Number(value || 0)
  if (bytes < 1000) return `${bytes} B`
  if (bytes < 1000 ** 2) return `${Math.round(bytes / 1000)} kB`
  if (bytes < 1000 ** 3) return `${(bytes / 1000 ** 2).toFixed(1)} MB`
  return `${(bytes / 1000 ** 3).toFixed(2)} GB`
}

function quotaMarkup(label, metric, bytes = false) {
  const used = bytes ? formatBytes(metric.used) : number(metric.used)
  const limit = bytes ? formatBytes(metric.limit) : number(metric.limit)
  const level = metric.usedPercent >= 100 ? 'is-critical' : metric.usedPercent >= 80 || metric.status === 'WARN' ? 'is-high' : ''
  return `<div class="quota-item ${level}"><div><span>${escapeHtml(label)}</span><span class="quota-amount">${used} / ${limit}</span><strong>${metric.usedPercent}%</strong></div><div class="quota-track ${level}" role="progressbar" aria-label="${escapeHtml(label)} 이용률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${metric.usedPercent}"><i style="width:${Math.min(metric.usedPercent, 100)}%"></i></div></div>`
}

const homeUsageUrl = '/api/admin/v1/cloudflare/usage?view=home'
const quotaNames = [
  ['r2-a', 'R2 Class A · 저장·목록'], ['workers-cpu', 'Workers CPU'],
  ['r2-b', 'R2 Class B · 읽기'], ['d1-write', 'D1 행 쓰기'],
]

function showUsage(data) {
  const updating = data.refreshing === true
  const note = el('cloudflare-note')
  const quotas = el('cloudflare-quotas')
  quotas.setAttribute('aria-busy', String(updating))
  quotas.innerHTML = quotaNames.map(([id, label]) => {
    const metric = data.metrics?.find(item => item.id === id)
    if (!metric || metric.used == null || metric.status === 'STALE') {
      const placeholder = updating && !data.available ? '—' : '확인 필요'
      return `<div class="quota-item"><div><span>${label}</span><strong>${placeholder}</strong></div><div class="quota-track" aria-hidden="true"></div></div>`
    }
    const percent = metric.included > 0 ? metric.used * 100 / metric.included : 0
    return quotaMarkup(label, {used: metric.used, limit: metric.included, usedPercent: Math.round(percent * 10) / 10, status: metric.status})
  }).join('')
  note.title = data.message || ''
  if (updating) {
    note.textContent = data.stale && data.checkedAt
      ? `${formatDateTime(data.checkedAt)} 기준 · 최신 이용량 확인 중`
      : '이용량을 확인하고 있습니다.'
  } else if (data.available) {
    const period = `${formatMonthDay(data.usagePeriodStart)}–${formatMonthDay(data.usagePeriodEnd)}`
    note.textContent = `${data.planLabel} · 청구 주기 ${period} · ${formatDateTime(data.checkedAt)} 조회`
  } else {
    const last = data.lastSuccessfulAt ? ` · 마지막 성공 ${formatDateTime(data.lastSuccessfulAt)}` : ''
    note.textContent = `${data.message || '이용량을 확인하지 못했습니다.'}${last}`
  }
}

async function loadCloudflare() {
  try {
    const data = await fetchJson(homeUsageUrl + '&background=true', { cache: 'no-store' })
    if (!isHomeActive()) return false
    showUsage(data)
    if (!data.refreshing) return data.available
    // One follow-up joins the server's ongoing request. Never poll on a timer.
    const updated = await fetchJson(homeUsageUrl, { cache: 'no-store' })
    if (!isHomeActive()) return false
    showUsage(updated)
    return updated.available
  } catch (error) {
    if (!isHomeActive()) return false
    if (error instanceof AuthError) return handleAuthError(error)
    showUsage({ message: 'Cloudflare 이용량을 확인하지 못했습니다.' })
    return false
  }
}

const homePageNames = new Map([
  ['/', '지도 홈'], ['/toilet/:id', '화장실 상세'], ['/regions', '지역 탐색'],
  ['/regions/:sido/:district/toilet/:id', '지역별 화장실 상세'], ['/account', '내 페이지'],
  ['/policies/terms', '이용약관'], ['/policies/privacy', '개인정보 처리방침'],
  ['/policies/location', '위치정보 안내'], ['/policies/all', '전체 정책'], ['/other', '알 수 없는 경로'],
])

function renderAnalyticsMiniChart(rows) {
  const target = el('analytics-mini-chart')
  const { points, total, label } = AdminHomeModel.trendSummary(rows, seoulDateValue(new Date()))
  el('analytics-trend-label').textContent = label
  el('analytics-seven-total').textContent = total === null ? '—' : `${number(total)}명`
  target.setAttribute('aria-label', label)
  target.classList.toggle('today-only', points.length === 1 && points[0].date === seoulDateValue(new Date()))
  if (points.length < 2) {
    target.innerHTML = points.length
      ? '<span class="home-muted">하루치만 집계되어 일별 추이는 표시되지 않습니다.</span>'
      : '<span class="home-muted">표시할 추이가 없습니다.</span>'
    return
  }
  target.innerHTML = points.map(point => {
    const date = escapeHtml(point.date)
    return `<i style="height:${point.height}%" data-label="${date.slice(5).replace('-', '.')}" title="${date} · ${number(point.activeUsers)}명" aria-label="${date} ${number(point.activeUsers)}명" role="img"></i>`
  }).join('')
}

async function loadServiceAnalytics() {
  const card = document.querySelector('.analytics-home-card')
  try {
    const response = await fetchJson('/api/admin/v1/service-analytics/overview')
    const data = response.data || {}
    let live = data.realtime
    // Older servers substituted an empty object when the realtime query failed.
    // Only verify an ambiguous zero in the legacy, single-day response.
    if (response.available && data.trend?.length === 1 && live?.activeUsers === 0 && live.events === 0) {
      try {
        const verified = await fetchJson('/api/admin/v1/service-analytics/realtime')
        live = verified.available ? verified.data : null
      } catch (error) {
        if (error instanceof AuthError) throw error
        live = null
      }
    }
    assertHomeActive()
    if (!response.available) throw new Error('조회 불가')
    const current = data.current || {}
    el('analytics-realtime-users').textContent = countOrDash(live?.activeUsers)
    el('analytics-realtime-users-unit').hidden = !Number.isFinite(live?.activeUsers)
    el('analytics-active-users').textContent = countOrDash(current.activeUsers)
    el('analytics-views').textContent = countOrDash(current.views)
    el('analytics-key-events').textContent = countOrDash(current.keyEvents)
    const change = data.activeUsersChangePercent
    const changeTarget = el('analytics-active-change')
    changeTarget.className = ''
    if (change == null) changeTarget.textContent = '전일 비교 없음'
    else {
      const rounded = Math.abs(change) >= 10 ? Math.round(change) : change.toFixed(1)
      changeTarget.textContent = `전일 대비 ${change >= 0 ? '+' : ''}${rounded}%`
      changeTarget.classList.add(change >= 0 ? 'is-up' : 'is-down')
    }
    renderAnalyticsMiniChart(data.trend)
    const topPage = data.pages?.[0]?.label
    const channel = data.channels?.[0]?.label
    el('analytics-top-page').textContent = homePageNames.get(topPage) || topPage || '데이터 대기'
    el('analytics-top-channel').textContent = channel === 'Direct' ? '직접 유입' : channel || '데이터 대기'
    const hasLive = Number.isFinite(live?.activeUsers)
    setState(el('analytics-home-state'), hasLive ? response.status : 'UNKNOWN', hasLive ? null : '실시간 확인 불가')
    card.classList.toggle('is-unavailable', !hasLive)
    el('analytics-home-note').textContent = response.lastSuccessfulAt
      ? `일별 집계 ${formatDateTime(response.lastSuccessfulAt)} 기준 · 날짜별 방문자는 중복될 수 있습니다.`
      : response.message || '오늘 집계를 기다리고 있습니다.'
    return hasLive && !response.stale
  } catch (error) {
    if (!isHomeActive()) return false
    if (error instanceof AuthError) return handleAuthError(error)
    setState(el('analytics-home-state'), 'UNKNOWN', '확인 불가')
    card.classList.add('is-unavailable')
    if (!jobs.get('analytics')?.at) {
      el('analytics-realtime-users-unit').hidden = true
      for (const id of ['realtime-users', 'active-users', 'active-change', 'views', 'key-events', 'top-page', 'top-channel']) {
        el('analytics-' + id).textContent = '—'
      }
      renderAnalyticsMiniChart([])
    }
    el('analytics-home-note').textContent = jobs.get('analytics')?.at
      ? '갱신 실패 · 마지막으로 확인한 집계입니다.' : '서비스 이용 분석을 확인하지 못했습니다.'
    return false
  }
}

function regionReason(item) {
  const labels = {
    MISMATCH: '지역 불일치', ADDRESS_UNVERIFIED: '주소 검증 불확실', REVERSE_FAILED: '역조회·코드 충돌',
    NO_COORDINATE: '좌표 미입력', STALE: '재판정 필요', UNASSESSED: '최초 판정 필요',
  }
  return labels[item.status] || item.reason || '검토 필요'
}

function itemAddress(item) {
  return item.location?.roadAddress?.trim() || item.location?.jibunAddress?.trim() || '주소 정보 없음'
}

function reviewRow(type, item) {
  if (type === 'reports') return {
    href: AdminHomeModel.reviewHref(type, item),
    cells: [item.toiletName || `화장실 #${item.toiletId}`, AdminHomeModel.reportTypeLabel(item.reportType), formatDateTime(item.createdAt), formatAge(item.createdAt)],
    danger: ageHours(item.createdAt) >= 48,
  }
  if (type === 'coordinates') return {
    href: AdminHomeModel.reviewHref(type, item),
    cells: [item.representativeName || '이름 없는 화장실', item.region || '-', item.pendingReportCount ? `${number(item.pendingReportCount)}건` : '없음', `${number(item.toiletCount)}개`],
    danger: false,
  }
  return {
    href: AdminHomeModel.reviewHref(type, item),
    cells: [item.name || `화장실 #${item.toiletId}`, regionReason(item), itemAddress(item), formatAge(item.checkedAt)],
    danger: ageHours(item.checkedAt) >= 48,
  }
}

// Resolve in queue priority order, independent of which parallel request finishes first.
function selectInitialReview() {
  let selected = 'reports'
  for (const type of reviewKeys) {
    const data = state.reviews[type]
    const job = jobs.get(type)
    if (!job || job.pending || !data) return
    if (job.failed || data.error) {
      state.reviewType = type
      return
    }
    if (data.totalElements === 0) continue
    selected = type
    break
  }
  state.reviewType = selected
  state.reviewSelection = 'automatic'
}

function renderReview() {
  if (!isHomeActive()) return
  const type = state.reviewType
  const config = reviewConfig[type]
  const data = state.reviews[type]
  document.querySelectorAll('[data-review-type]').forEach((button) => {
    const active = button.dataset.reviewType === type
    button.setAttribute('aria-pressed', String(active))
    button.closest('.review-type-card').classList.toggle('is-active', active)
  })
  el('review-current-title').textContent = config.title
  el('review-detail-link').href = config.link
  el('review-caption').textContent = `${config.title} 목록`
  ;['review-column-main', 'review-column-detail', 'review-column-context', 'review-column-value'].forEach((id, index) => { el(id).textContent = config.headers[index] })
  if (!data || (state.reviewSelection === 'initial' && data.totalElements === 0 && reviewKeys.some(key => jobs.get(key)?.pending))) {
    el('review-list').innerHTML = Array(REVIEW_SIZE).fill(`<tr aria-hidden="true"><td colspan="5">${skeleton}</td></tr>`).join('')
    el('review-range').textContent = '-'
    updateReviewPagination({ page: 0, totalPages: 0 })
    return
  }
  if (data.error) {
    el('review-list').innerHTML = `<tr><td colspan="5" class="home-empty is-error">${escapeHtml(data.error)}</td></tr>`
    el('review-range').textContent = '-'
    updateReviewPagination({ page: 0, totalPages: 0 })
    return
  }
  const page = AdminHomeModel.reviewPage(data.totalElements, data.page, data.items.length)
  const start = page.start
  el('review-range').textContent = data.totalElements ? `${page.first}–${page.last} / ${number(data.totalElements)}${type === 'coordinates' ? '그룹' : '건'}` : '0건'
  const rows = data.items.map((item, index) => {
    const row = reviewRow(type, item)
    return `<tr tabindex="0" data-href="${escapeHtml(row.href)}" aria-label="${escapeHtml(row.cells[0])} 상세 보기"><td>${start + index + 1}</td><td><strong title="${escapeHtml(row.cells[0])}">${escapeHtml(row.cells[0])}</strong></td><td><span class="review-kind" title="${escapeHtml(row.cells[1])}">${escapeHtml(row.cells[1])}</span></td><td><span class="review-context" title="${escapeHtml(row.cells[2])}">${escapeHtml(row.cells[2])}</span></td><td><span class="${row.danger ? 'review-attention' : ''}">${escapeHtml(row.cells[3])}</span></td></tr>`
  }).join('')
  el('review-list').innerHTML = rows || '<tr><td colspan="5" class="home-empty">현재 확인할 항목이 없습니다.</td></tr>'
  updateReviewPagination(data)
}

function updateReviewPagination(data) {
  el('review-page').textContent = data.totalPages ? data.page + 1 : 0
  el('review-pages').textContent = data.totalPages || 0
  const busy = Boolean(jobs.get(state.reviewType)?.pending)
  el('review-prev').disabled = busy || !data.totalPages || data.page <= 0
  el('review-next').disabled = busy || !data.totalPages || data.page + 1 >= data.totalPages
}

async function loadReviewType(type, page = state.reviewPages[type]) {
  if (!isHomeActive()) return false
  const mode = {
    reports: ['reports/search', { status: 'PENDING', sort: 'OLDEST' }],
    coordinates: ['data-quality/duplicate-coordinates', { status: 'PENDING' }],
    regions: ['regions', { status: 'REVIEW' }],
  }[type]
  const request = async index => {
    const query = new URLSearchParams({ ...mode[1], page: String(index), size: String(REVIEW_SIZE) })
    return fetchJson(`${API_BASE}/api/admin/v1/${mode[0]}?${query}`, { credentials: 'include' })
  }
  const previous = state.reviews[type]
  const count = el('review-count-' + type)
  const note = el('review-note-' + type)
  if (!previous || previous.error) {
    state.reviews[type] = null
    count.innerHTML = skeleton
    note.textContent = '조회 중'
  }
  if (state.reviewType === type) renderReview()
  try {
    let data = await request(page)
    assertHomeActive()
    // Corrections can remove the last page while an operator is reading it.
    if (page > 0 && !data.items.length && page >= data.totalPages) {
      data = await request(Math.max(0, data.totalPages - 1))
      assertHomeActive()
    }
    if (!Array.isArray(data?.items) || !Number.isSafeInteger(data.totalElements) || data.totalElements < 0 ||
        (data.totalElements === 0) !== (data.items.length === 0)) throw new Error('검토 목록 응답이 올바르지 않습니다.')
    state.reviewPages[type] = data.page
    state.reviews[type] = data
    count.innerHTML = `${number(data.totalElements)}<small>${type === 'coordinates' ? '그룹' : '건'}</small>`
    note.textContent = type === 'coordinates' ? '미검토 그룹' : type === 'reports' ? '접수 순' : '확인 필요'
    if (data.page === 0 && data.items.length) {
      const first = data.items[0]
      if (type === 'reports' && first.createdAt) note.textContent = `최장 대기 ${formatAge(first.createdAt)}`
      if (type === 'coordinates') note.textContent = `미검토 · 최대 ${number(first.toiletCount)}개 시설`
      if (type === 'regions' && first.checkedAt) note.textContent = `최장 대기 ${formatAge(first.checkedAt)}`
    }
    if (type === state.reviewType) rememberFilters()
    return true
  } catch (error) {
    if (!isHomeActive()) return false
    if (error instanceof AuthError) return handleAuthError(error)
    if (!previous || previous.error) {
      count.textContent = '—'
      note.textContent = '조회 실패'
      state.reviews[type] = { error: '목록을 불러오지 못했습니다.' }
    } else {
      note.textContent = '갱신 실패 · 이전 목록 표시'
    }
    return false
  }
}

let periodChartSize
function renderChart(rows) {
  periodChartSize?.disconnect()
  const target = el('period-chart')
  const series = [...rows].sort((left, right) => String(left.date).localeCompare(String(right.date)))
  if (!series.length) {
    target.innerHTML = '<p class="home-empty">선택한 기간의 수집 이력이 없습니다.</p>'
    return
  }
  drawPeriodChart(target, series)
  periodChartSize = new ResizeObserver(() => {
    if (isHomeActive() && target.querySelector('svg')) drawPeriodChart(target, series)
  })
  periodChartSize.observe(target)
}

function drawPeriodChart(target, series) {
  const width = Math.max(220, target.clientWidth)
  const height = Math.max(74, Math.min(225, target.clientHeight))
  const baseline = height - 21
  const left = 46
  const right = 16
  const top = 8
  const max = Math.max(...series.map((row) => row.insertedRecords + row.updatedRecords), 1)
  const roundedMax = Math.max(100, Math.ceil(max / 100) * 100)
  const slot = (width - left - right) / series.length
  const barWidth = Math.min(30, slot * .56)
  const scale = (baseline - top) / roundedMax
  const axes = [0, roundedMax / 2, roundedMax].map((value) => {
    const y = baseline - value * scale
    return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}"/><text x="${left - 7}" y="${y + 4}" text-anchor="end">${Math.round(value)}</text>`
  }).join('')
  // Evenly space labels, including both ends. A fixed stride can crowd the final date.
  const labelCount = Math.min(series.length <= 7 ? series.length : 6, Math.max(2, Math.floor((width - left - right) / 42)))
  const labels = new Set(Array.from({length: labelCount}, (_, i) =>
    Math.round(i * (series.length - 1) / Math.max(1, labelCount - 1))))
  const bars = series.map((row, index) => {
    const x = left + slot * (index + .5) - barWidth / 2
    const updated = row.updatedRecords * scale
    const inserted = row.insertedRecords * scale
    const failed = row.failedRuns > 0 && row.successfulRuns === 0
    const label = labels.has(index)
    const dateLabel = String(row.date).slice(5).replace('-', '.')
    return `<g><title>${dateLabel}: 신규 ${number(row.insertedRecords)}건, 수정 ${number(row.updatedRecords)}건${failed ? ', 실패 있음' : ''}</title>${failed && inserted + updated === 0 ? `<rect class="bar-failed" x="${x}" y="${baseline - 4}" width="${barWidth}" height="4" rx="2"/>` : `<rect class="bar-updated" x="${x}" y="${baseline - updated}" width="${barWidth}" height="${updated}"/><rect class="bar-new" x="${x}" y="${baseline - updated - inserted}" width="${barWidth}" height="${inserted}" rx="2"/>`}${label ? `<text x="${x + barWidth / 2}" y="${height - 4}" text-anchor="middle">${dateLabel}</text>` : ''}</g>`
  }).join('')
  target.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="일별 신규 및 수정 데이터 반영량">${axes}${bars}</svg>`
}

function renderRecent(rows) {
  const recent = rows.slice(0, 5)
  el('recent-list').innerHTML = recent.map((row) => `<tr><td><time>${escapeHtml(formatDateTime(row.completedAt))}</time></td><td><span class="state ${statusClass(row.status)}">${statusText(row.status)}</span></td><td>${number(row.insertedRecords)}</td><td>${number(row.updatedRecords)}</td></tr>`).join('') || '<tr><td colspan="4" class="home-empty">최근 수집 이력이 없습니다.</td></tr>'
  const failures = recent.filter((row) => row.status === 'FAILED').length
  el('recent-note').textContent = recent.length ? failures ? `최근 ${recent.length}회 중 실패 ${failures}회가 있습니다.` : `최근 ${recent.length}회 모두 정상 완료했습니다.` : '최근 수집 이력이 없습니다.'
  el('recent-note').classList.toggle('is-attention', failures > 0)
}

async function loadDashboard() {
  const range = periodRange(state.period)
  const controller = new AbortController()
  batchController = controller
  try {
    const query = new URLSearchParams(range)
    const data = await fetchJson(`/api/admin/v1/dashboard?${query}`, { signal: controller.signal })
    if (!isHomeActive() || controller.signal.aborted) return false
    const batch = data.batch
    const runs = batch.successfulRuns + batch.failedRuns
    el('home-total-toilets').textContent = countOrDash(batch.totalToiletCount)
    el('home-total-toilets-unit').hidden = !Number.isFinite(batch.totalToiletCount)
    const periodDates = el('period-dates')
    periodDates.title = state.period === 1 ? data.to : `${data.from} – ${data.to}`
    periodDates.textContent = state.period === 1 ? `${data.to} · 오늘`
      : `${formatMonthDay(data.from)} – ${formatMonthDay(data.to)} · 최근 ${state.period}일`
    el('period-runs').textContent = number(runs)
    el('period-new').textContent = number(batch.insertedRecords)
    el('period-updated').textContent = number(batch.updatedRecords)
    el('period-result').textContent = `성공 ${number(batch.successfulRuns)} · 실패 ${number(batch.failedRuns)}`
    el('period-result').classList.toggle('is-attention', batch.failedRuns > 0)
    el('failed-legend').hidden = batch.failedRuns === 0
    renderChart(data.dailySummaries || [])
    renderRecent(data.recentExecutions || [])
    return true
  } catch (error) {
    if (!isHomeActive() || controller.signal.aborted) return false
    if (error instanceof AuthError) return handleAuthError(error)
    if (jobs.get('batch')?.at) {
      el('period-dates').textContent = '갱신 실패 · 마지막으로 확인한 수집 이력입니다.'
      return false
    }
    el('home-total-toilets-unit').hidden = true
    for (const id of ['home-total-toilets','period-runs','period-new','period-updated','period-result','recent-note']) el(id).textContent = '—'
    el('period-dates').textContent = '수집 요약을 불러오지 못했습니다.'
    el('period-chart').innerHTML = '<p class="home-empty is-error">수집 이력을 확인하지 못했습니다.</p>'
    el('recent-list').innerHTML = '<tr><td colspan="4" class="home-empty is-error">수집 이력을 확인하지 못했습니다.</td></tr>'
    return false
  }
}

function showLoginPage(forbidden = false) {
  if (!isHomeActive()) return
  AdminAuth.reject(forbidden ? 403 : 401, homeRoot)
}

function handleAuthError(error) {
  showLoginPage(error.status === 403)
  return false
}

const reviewKeys = Object.keys(reviewConfig)
const allKeys = [...healthKeys, ...reviewKeys, ...usageKeys]

function renderHomeProgress() {
  if (!isHomeActive()) return
  const active = allKeys.map(key => jobs.get(key))
  const busy = allKeys.some(key => key !== 'cloudflare' && jobs.get(key)?.pending)
  el('refresh').disabled = busy
  const reviewJobs = state.reviewSelection === 'initial' ? reviewKeys : [state.reviewType]
  for (const [section, keys] of [['service-overview', healthKeys], ['home-reviews', reviewJobs], ['home-usage', usageKeys]]) {
    el(section).setAttribute('aria-busy', String(keys.some(key => jobs.get(key)?.pending)))
  }
  const failed = active.some(job => job?.failed)
  const status = el('home-status')
  status.classList.toggle('is-attention', !busy && failed)
  const oldest = Math.min(...active.map(job => job?.at || 0))
  const time = oldest ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul',
    hour: '2-digit', minute: '2-digit', hour12: false }).format(oldest) : null
  status.textContent = busy ? '새로 확인 중' : failed ? '일부 데이터 확인 불가 · 새로고침으로 다시 시도하세요.'
    : jobs.get('cloudflare')?.pending ? 'Cloudflare 확인 중' : time ? `${time} 조회` : '확인 중'
}

// One in-flight request per resource. A previously rendered card stays visible during refresh.
function runJob(key, loader, force) {
  const job = jobs.get(key) || {}
  if (job.pending) return job.pending
  if (!force && !job.failed && Date.now() - job.at < 60000) return Promise.resolve()
  jobs.set(key, job)
  job.pending = Promise.resolve().then(() => isHomeActive() && jobs.get(key) === job && loader()).then(ok => {
    job.failed = !ok
    if (ok) job.at = Date.now()
  }).catch(() => { job.failed = true }).finally(() => {
    job.pending = null
    if (jobs.get(key) !== job || !isHomeActive()) return
    if (state.reviewSelection === 'initial' && reviewKeys.includes(key)) {
      selectInitialReview()
      renderReview()
    } else if (key === state.reviewType) renderReview()
    renderHomeProgress()
  })
  return job.pending
}

function refreshCards(keys, force = false) {
  if (!isHomeActive()) return
  const loaders = { service: loadOperations, host: loadHomeHost, cloudflare: loadCloudflare, analytics: loadServiceAnalytics, batch: loadDashboard }
  const requests = keys.map(key => runJob(key, loaders[key] || (() => loadReviewType(key)), force))
  if (keys.includes(state.reviewType)) renderReview()
  renderHomeProgress()
  return Promise.all(requests)
}

function refreshAll() {
  return refreshCards(allKeys, true)
}

function changeReviewPage(delta) {
  const type = state.reviewType
  if (jobs.get(type)?.pending) return
  const page = state.reviewPages[type] + delta
  if (page < 0 || page >= state.reviews[type]?.totalPages) return
  state.reviewSelection = 'manual'
  const request = runJob(type, () => loadReviewType(type, page), true)
  updateReviewPagination(state.reviews[type])
  renderHomeProgress()
  return request
}

window.AdminHomeRefresh = bootstrap

function bindEvents() {
  document.querySelectorAll('[data-period]').forEach(item => item.setAttribute('aria-pressed', String(Number(item.dataset.period) === state.period)))
  document.querySelectorAll('[data-period]').forEach((button) => button.addEventListener('click', () => {
    const period = Number(button.dataset.period)
    if (period === state.period) return
    state.period = period
    batchController?.abort()
    jobs.delete('batch')
    el('period-dates').title = ''
    el('period-dates').textContent = '선택한 기간 확인 중'
    document.querySelectorAll('[data-period]').forEach((item) => item.setAttribute('aria-pressed', String(item === button)))
    rememberFilters()
    void refreshCards(['batch'], true)
  }))
  document.querySelectorAll('[data-review-type]').forEach((button) => button.addEventListener('click', () => {
    state.reviewSelection = 'manual'
    state.reviewType = button.dataset.reviewType
    rememberFilters()
    void refreshCards([state.reviewType])
  }))
  el('review-prev').addEventListener('click', () => void changeReviewPage(-1))
  el('review-next').addEventListener('click', () => void changeReviewPage(1))
  el('review-list').addEventListener('click', (event) => {
    const row = event.target.closest('tr[data-href]')
    if (row) void (window.AdminNavigation?.go(row.dataset.href) || window.location.assign(row.dataset.href))
  })
  el('review-list').addEventListener('keydown', (event) => {
    const row = event.target.closest('tr[data-href]')
    if (row && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      void (window.AdminNavigation?.go(row.dataset.href) || window.location.assign(row.dataset.href))
    }
  })
  const menuSearch = el('menu-search')
  const menuResults = el('menu-search-results')
  if (menuSearch && menuResults && !menuSearch.dataset.adminSearchBound) {
    menuSearch.dataset.adminSearchBound = 'true'
    const links = [...document.querySelectorAll('.admin-nav-link[href]')]
    const closeSearch = () => {
      menuResults.hidden = true
      menuResults.replaceChildren()
    }
    menuSearch.addEventListener('input', () => {
      const query = menuSearch.value.trim().toLocaleLowerCase('ko-KR')
      if (!query) return closeSearch()
      const matches = links.filter((link) => link.textContent.toLocaleLowerCase('ko-KR').includes(query)).slice(0, 7)
      menuResults.replaceChildren(...(matches.length ? matches.map((link) => {
        const result = document.createElement('a')
        result.href = link.href
        result.textContent = link.textContent.trim()
        if (link.target) result.target = link.target
        if (link.rel) result.rel = link.rel
        return result
      }) : [Object.assign(document.createElement('span'), { textContent: '일치하는 메뉴가 없습니다.' })]))
      menuResults.hidden = false
    })
    menuSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        menuSearch.value = ''
        closeSearch()
      }
    })
    document.addEventListener('pointerdown', (event) => {
      if (!event.target.closest('.admin-search-wrap')) closeSearch()
    })
  }
}

async function bootstrap() {
  if (!isHomeActive()) return
  el('refresh').disabled = true
  if (!await AdminAuth.start(homeRoot) || !isHomeActive()) {
    if (isHomeActive()) el('refresh').disabled = false
    return
  }
  window.AdminHomeRefresh = refreshAll
  try {
    if (!homeEventsBound) {
      restoreFilters()
      bindEvents()
      homeEventsBound = true
    }
    // Start health checks first. Each card renders as its own request completes.
    const loading = refreshAll()
    pollHomeHost()
    await loading
  } catch {
    if (!isHomeActive()) return
    el('home-status').textContent = '운영 데이터를 확인하지 못했습니다. 새로고침으로 다시 확인해 주세요.'
    el('refresh').disabled = false
  }
}

bootstrap()
