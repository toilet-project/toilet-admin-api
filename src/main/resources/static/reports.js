const authPageRoot = document.getElementById('reports-shell')
const el = (id) => document.getElementById(id)
const API_BASE = 'https://api.geupddong.com'
const PAGE_SIZE = 20
let reports = [], selectedReportId = null, currentPage = 0, totalPages = 0, totalReports = 0, searchTimer, kakaoMapsReady, locationConfirmation = null
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character])
const date = (value) => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Seoul' }).format(new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + '+09:00')) : '-'
const reportTypeLabel = (type) => ({ COORDINATE_CORRECTION: '위치 수정', OPEN_TIME_CORRECTION: '개방 시간 수정', FACILITY_MISSING: '시설 없음', TEMPORARILY_CLOSED: '현재 미개방', NEW_FACILITY: '신규 등록' })[type] || '기타 제보'
const coordinateReport = report => ['COORDINATE_CORRECTION', 'NEW_FACILITY'].includes(report.reportType)
const observationReport = report => ['FACILITY_MISSING', 'TEMPORARILY_CLOSED'].includes(report.reportType)
const approvalLabel = report => observationReport(report) ? '조치 없이 완료' : report.reportType === 'NEW_FACILITY' ? '승인 후 신규 등록' : '승인 후 반영'
function observationMarkup(report) { const hours = [report.openTime, report.openTimeDetail].filter(value => typeof value === 'string' && value.trim()); return `<div class="comparison-grid"><article><span>접수 당시 위치</span><strong>${escapeHtml(coordinateText(report.latitude, report.longitude))}</strong><small>${escapeHtml(report.roadAddress || report.jibunAddress || '주소 정보 없음')}</small></article><article><span>접수 당시 등록 개방시간</span><strong>${escapeHtml([...new Set(hours)].join(' · ') || '정보 없음')}</strong><small>${escapeHtml(date(report.observedAt || report.createdAt))} · 한국시간</small></article></div><p class="status">시설 변경이 필요하면 아래에서 조치하세요.</p>` }
const reportTypeClass = (report) => coordinateReport(report) ? 'location' : 'time'
const reportStatusLabel = (status) => ({ PENDING: '대기', APPROVED: '승인', REJECTED: '반려', CANCELLED: '취소' })[status] || status
const reportName = (report) => report.toiletName || `화장실 #${report.toiletId}`
const coordinateText = (latitude, longitude) => latitude != null && longitude != null ? `${Number(latitude).toFixed(7)}, ${Number(longitude).toFixed(7)}` : '좌표 정보 없음'
function selectedIdFromUrl() { const value = new URLSearchParams(window.location.search).get('reportId'); return value && /^\d+$/.test(value) ? Number(value) : null }
function updateUrl(reportId) { const url = new URL(window.location.href); if (reportId == null) url.searchParams.delete('reportId'); else url.searchParams.set('reportId', String(reportId)); window.history.replaceState({}, '', url) }
function renderPagination() { const target = el('report-pagination'); target.replaceChildren(); if (totalPages <= 1) return; [['이전', currentPage > 0, currentPage - 1], [`${currentPage + 1} / ${totalPages}`, false], ['다음', currentPage < totalPages - 1, currentPage + 1]].forEach(([label, enabled, page], index) => { const node = document.createElement(index === 1 ? 'span' : 'button'); node.textContent = label; if (index !== 1) { node.type = 'button'; node.className = 'secondary-button'; node.disabled = !enabled; node.addEventListener('click', () => void loadReports(page)) } target.append(node) }) }
// Keep a linked or edited report open even when the current query has no rows.
let emptyResult = null
function renderReportResults() {
  const showEmpty = emptyResult !== null && selectedReportId === null
  el('report-list-status').hidden = showEmpty
  el('report-workbench').hidden = showEmpty
  el('report-empty').hidden = !showEmpty
  if (!showEmpty) return
  const { keyword, status, from, to, failed } = emptyResult
  const filtered = keyword || from || to
  const action = el('report-empty-action')
  let title = '아직 접수된 제보가 없습니다'
  let help = '새 제보가 접수되면 이곳에서 검토할 수 있습니다.'
  if (failed) {
    title = '제보 목록을 불러오지 못했습니다'
    help = '잠시 후 다시 시도해 주세요.'
  } else if (filtered || (status && status !== 'PENDING')) {
    title = '조건에 맞는 제보가 없습니다'
    help = '검색어나 접수일, 처리 상태를 바꿔 보세요.'
  } else if (status === 'PENDING') {
    title = '검토를 기다리는 제보가 없습니다'
    help = '전체 제보에서 이미 처리한 내역을 확인할 수 있습니다.'
  }
  el('report-empty-title').textContent = title
  el('report-empty-help').textContent = help
  action.hidden = !failed && !filtered && !status
  action.textContent = failed ? '다시 시도' : '전체 제보 보기'
}

function renderReports() {
  const target = el('report-list')
  target.replaceChildren()
  renderReportResults()
  reports.forEach((report) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `report-list-item${selectedReportId === report.id ? ' is-selected' : ''}`
    button.setAttribute('aria-pressed', String(selectedReportId === report.id))
    button.innerHTML = `<span class="report-type-badge ${reportTypeClass(report)}">${reportTypeLabel(report.reportType)}</span><strong>${escapeHtml(reportName(report))}</strong><span class="report-list-meta"><i class="report-status ${String(report.status || '').toLowerCase()}">${reportStatusLabel(report.status)}</i>${report.reporterKind === 'GUEST' ? '<span class="guest-report-badge">비회원</span>' : ''}${escapeHtml(date(report.createdAt))}</span>`
    button.addEventListener('click', () => void selectReport(report.id))
    target.append(button)
  })
  renderPagination()
}
function hasCoordinates(latitude, longitude) { return latitude != null && longitude != null && String(latitude).trim() !== '' && String(longitude).trim() !== '' && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude)); }
function currentFacilityForReview(report, toilet) { return report.reportType === 'NEW_FACILITY' && toilet.id == null ? { ...toilet, latitude: null, longitude: null, roadAddress: null, jibunAddress: null } : toilet }
function locationDetailMarkup(report, toilet) { const editable = report.status === 'PENDING'; const valid = hasCoordinates(toilet.latitude, toilet.longitude); return `<section class="location-review"><div class="location-review-intro"><span>좌표 검토 지도</span><p>${editable ? '승인 예정 지도를 클릭하거나 핀을 움직여 최종 위치를 보정할 수 있습니다.' : '현재 등록 위치와 제보 당시 위치를 비교합니다.'}</p></div><div class="map-comparison-grid"><article class="map-panel current-map-panel"><div class="map-panel-head"><span>현재 등록 위치</span><i class="legend-dot current"></i></div>${valid ? '<div id="current-location-map" class="review-location-map"></div>' : '<div class="map-empty">현재 등록 좌표가 없습니다.</div>'}<strong>${escapeHtml(coordinateText(toilet.latitude, toilet.longitude))}</strong><small>${escapeHtml(toilet.roadAddress || toilet.jibunAddress || '주소 정보 없음')}</small></article><article class="map-panel proposed-map-panel"><div class="map-panel-head"><span>${editable ? '승인 예정 위치' : '제보 당시 위치'}</span><span class="map-panel-actions"><i class="legend-dot proposed"></i><button id="reset-approved-location" class="map-reset-button" type="button" aria-label="사용자 제보 위치로 초기화" title="사용자 제보 위치로 초기화">↻</button></span></div><div id="approved-location-map" class="review-location-map"></div><strong id="confirmed-coordinate">${escapeHtml(coordinateText(report.latitude, report.longitude))}</strong><small id="confirmed-address">${escapeHtml(report.roadAddress || report.jibunAddress || '주소 정보 없음')}</small></article></div></section>` }
function readOnlyMarkup(report) { return `<section class="report-read-only"><strong>${reportStatusLabel(report.status)} 처리된 제보입니다.</strong><p>${report.reviewedAt ? `${escapeHtml(date(report.reviewedAt))} 처리` : '처리 이력이 기록되어 있습니다.'}${report.reviewNote ? ` · ${escapeHtml(report.reviewNote)}` : ''}</p></section>` }
function reporterMarkup(name, kind) { const label = typeof name === 'string' && name.trim() ? name : kind === 'GUEST' ? '비회원' : '작성자 정보 없음'; return `<p class="report-author" style="overflow-wrap:anywhere">작성자 · ${escapeHtml(label)}${kind === 'GUEST' ? '<span class="guest-report-badge">비회원 접수</span>' : ''}</p>` }
let reportRequest, selectionRequest
let listSequence = 0, detailSequence = 0
let active = true, deciding = false, edited = false, movedPin = false, resolutionEdited = false
let initialSelection = null

function hasReportDraft() {
  return selectedReportId != null && (edited || movedPin || resolutionEdited || !!el('review-note')?.value?.trim())
}
function canLeaveReport() {
  return !deciding && (!hasReportDraft() || window.confirm('작성한 메모와 수정 내용을 버리고 이동할까요?'))
}
function warnBeforeLeaving(event) {
  if (deciding || hasReportDraft()) {
    event.preventDefault()
    event.returnValue = ''
  }
}
function guardReport(event) {
  if (!canLeaveReport()) event.preventDefault()
}
function syncReportNotice() {
  const notice = el('report-draft-status')
  if (!notice) return
  const outside = selectedReportId && !reports.some(item => item.id === selectedReportId)
  notice.hidden = !outside && !hasReportDraft()
  notice.textContent = [outside && '선택한 제보가 현재 목록에 없습니다.', hasReportDraft() && '저장하지 않은 변경이 있습니다.'].filter(Boolean).join(' ')
}
function clearSelection() {
  selectionRequest?.abort()
  ++detailSequence
  selectedReportId = locationConfirmation = initialSelection = null
  resolutionEdited = movedPin = edited = false
  updateUrl(null)
  syncReportNotice()
}
function closeReport() {
  if (!canLeaveReport()) return
  clearSelection()
  el('report-detail').innerHTML = '<p class="empty-state">왼쪽 목록에서 제보를 선택해 주세요.</p>'
  renderReports()
}
async function selectReport(id) {
  if (deciding || (id === selectedReportId ? hasReportDraft() : !canLeaveReport())) return
  if (id !== initialSelection) initialSelection = null
  selectionRequest?.abort()
  selectionRequest = globalThis.AbortController ? new AbortController() : null
  const seq = ++detailSequence
  selectedReportId = id
  locationConfirmation = null
  resolutionEdited = edited = movedPin = false
  updateUrl(id)
  renderReports()
  const detail = el('report-detail')
  detail.innerHTML = '<div class="report-progress" role="status">제보 상세를 불러오는 중입니다.<span class="admin-skeleton" aria-hidden="true"></span><span class="admin-skeleton" aria-hidden="true"></span></div>'
  syncReportNotice()
  try {
    const response = await fetch(`${API_BASE}/api/admin/v1/reports/${id}`, { credentials: 'include', signal: selectionRequest?.signal })
    if (seq !== detailSequence) return
    if (response.status === 401 || response.status === 403) return showLogin(response.status)
    if (!response.ok) throw new Error('제보 상세를 불러오지 못했습니다.')
    const { report, toilet, reporterDisplayName } = await response.json()
    if (selectedReportId !== id) return
    if (seq !== detailSequence) return
    const location = coordinateReport(report)
    const editable = report.status === 'PENDING'
    detail.innerHTML = `<div class="report-detail-head"><div><span class="report-type-badge ${reportTypeClass(report)}">${reportTypeLabel(report.reportType)}</span><h3>${escapeHtml(reportName(report))}</h3>${reporterMarkup(reporterDisplayName, report.reporterKind)}<p>${escapeHtml(date(report.createdAt))} 접수 · ${reportStatusLabel(report.status)}</p></div><button id="report-detail-close" class="icon-button" type="button" aria-label="제보 상세 닫기">×</button></div>${location ? locationDetailMarkup(report, currentFacilityForReview(report, toilet)) : observationReport(report) ? observationMarkup(report) : `<div class="comparison-grid"><article><span>현재 개방 시간</span><strong>${escapeHtml(toilet.openTime || '정보 없음')}</strong></article><article><span>제보된 개방 시간</span><strong>${escapeHtml(report.openTime || '정보 없음')}</strong></article></div>`}<div class="report-reason"><span>제보 사유</span><p>${escapeHtml(report.reason || (report.reportType === 'FACILITY_MISSING' ? '이 위치에 화장실이 없어요' : report.reportType === 'TEMPORARILY_CLOSED' ? '지금 안 열려 있어요' : '추가 설명 없음'))}</p></div>${globalThis.ReportFacilityInfo?.markup(report, editable) || ''}<section id="report-resolution" class="report-resolution"></section>${editable ? `<label class="review-note"><span>검토 메모 <em>(선택)</em></span><textarea id="review-note" maxlength="500" placeholder="승인 또는 반려 사유를 남길 수 있습니다."></textarea></label><div class="review-actions"><button id="report-reject" class="reject-button" type="button">반려</button><button id="report-approve" type="button">${approvalLabel(report)}</button></div>` : readOnlyMarkup(report)}`
    el('report-detail-close').addEventListener('click', closeReport)
    if (editable) {
      el('report-approve').addEventListener('click', () => void reviewReport(report, 'approve'))
      el('report-reject').addEventListener('click', () => void reviewReport(report, 'reject'))
    }
    globalThis.ReportFacilityInfo?.mount()
    const mountResolution = () => globalThis.ReportResolution?.mount(report, async () => {
      if (seq !== detailSequence) return
      resolutionEdited = false
      syncReportNotice()
      await Promise.all([loadReports(currentPage), mountResolution()])
    }, {apiBase: API_BASE, isSelected: () => selectedReportId === report.id && seq === detailSequence, hasCoordinates, loadMaps: loadKakaoMaps})
    await Promise.all([
      mountResolution(),
      location && drawLocationMap(report, currentFacilityForReview(report, toilet), editable),
    ])
  } catch (error) {
    if (seq !== detailSequence || error.name === 'AbortError') return
    detail.innerHTML = `<p class="status is-error">${escapeHtml(error.message ?? '제보 상세를 불러오지 못했습니다.')}</p>`
  }
}
async function loadKakaoMaps() { if (kakaoMapsReady) return kakaoMapsReady; kakaoMapsReady = (async () => { const response = await fetch('/api/admin/v1/map-config'); if (!response.ok) throw new Error('지도 설정을 불러오지 못했습니다.'); const config = await response.json(); if (!config.enabled || !config.javascriptKey) throw new Error('카카오 지도 키가 아직 배포되지 않았습니다.'); await new Promise((resolve, reject) => { const script = document.createElement('script'); script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(config.javascriptKey)}&libraries=services&autoload=false`; script.onload = resolve; script.onerror = () => reject(new Error('카카오 지도 SDK를 불러오지 못했습니다.')); document.head.append(script) }); await new Promise((resolve) => window.kakao.maps.load(resolve)) })(); return kakaoMapsReady }
async function drawLocationMap(report, toilet, editable) { const approvedTarget = el('approved-location-map'); if (!approvedTarget) return; try { await loadKakaoMaps(); if (selectedReportId !== report.id || !approvedTarget.isConnected) return; let lookupSequence = 0; if (hasCoordinates(toilet.latitude, toilet.longitude)) { const currentPosition = new kakao.maps.LatLng(toilet.latitude, toilet.longitude); const currentMap = new kakao.maps.Map(el('current-location-map'), { center: currentPosition, level: 3 }); globalThis.AdminResponsive?.watchMap(currentMap, el('current-location-map')); new kakao.maps.Marker({ map: currentMap, position: currentPosition, title: '현재 등록 위치' }) } const proposed = new kakao.maps.LatLng(report.latitude, report.longitude); const map = new kakao.maps.Map(approvedTarget, { center: proposed, level: 3, draggable: editable, scrollwheel: editable }); globalThis.AdminResponsive?.watchMap(map, approvedTarget); const marker = new kakao.maps.Marker({ map, position: proposed, draggable: editable, title: editable ? '승인 예정 위치' : '제보 당시 위치' }); locationConfirmation = { latitude: Number(report.latitude), longitude: Number(report.longitude), roadAddress: report.roadAddress || report.jibunAddress }; const update = (position, address) => { locationConfirmation = { latitude: position.getLat(), longitude: position.getLng(), roadAddress: address || locationConfirmation.roadAddress }; el('confirmed-coordinate').textContent = coordinateText(locationConfirmation.latitude, locationConfirmation.longitude); el('confirmed-address').textContent = locationConfirmation.roadAddress || '주소를 확인하는 중입니다.' }; const geocoder = new kakao.maps.services.Geocoder(); const apply = (position, address) => { if (deciding || !approvedTarget.isConnected || report.id !== selectedReportId) return; movedPin = position.getLat() !== Number(report.latitude) || position.getLng() !== Number(report.longitude); syncReportNotice(); const sequence = ++lookupSequence; marker.setPosition(position); update(position, address); if (address) return; geocoder.coord2Address(position.getLng(), position.getLat(), (result, status) => { if (sequence !== lookupSequence || selectedReportId !== report.id || !approvedTarget.isConnected) return; if (status === kakao.maps.services.Status.OK) update(position, result[0]?.road_address?.address_name || result[0]?.address?.address_name || '주소 정보 없음') }) }; if (editable) { kakao.maps.event.addListener(marker, 'dragend', () => apply(marker.getPosition())); kakao.maps.event.addListener(map, 'click', (event) => apply(event.latLng)); el('reset-approved-location').addEventListener('click', () => { map.setCenter(proposed); apply(proposed, report.roadAddress || report.jibunAddress) }) } else el('reset-approved-location')?.remove() } catch (error) { approvedTarget.outerHTML = `<p class="status is-error">${escapeHtml(error.message || '지도를 표시하지 못했습니다.')}</p>` } }
async function reviewReport(report, action) {
  if (deciding || selectedReportId !== report.id) return
  const detail = el('report-detail'), body = { note: el('review-note')?.value?.trim() ?? '' }
  const buttonStates = [...detail.querySelectorAll('button')].map(button => [button, button.disabled])
  try {
    if (action === 'approve' && report.reportType === 'NEW_FACILITY')
      body.confirmedFacilityInfo = globalThis.ReportFacilityInfo.read()
    if (resolutionEdited && !window.confirm('저장하지 않은 시설 조치가 있습니다. 시설 조치를 버리고 제보 처리를 계속할까요?')) return
    if (!window.confirm(`이 제보를 ${action === 'approve' ? approvalLabel(report) : '반려'}할까요?`)) return
    deciding = true
    detail.inert = true
    detail.querySelectorAll('button').forEach(button => { button.disabled = true })
    if (action === 'approve' && coordinateReport(report) && locationConfirmation)
      Object.assign(body, { confirmedLatitude: locationConfirmation.latitude, confirmedLongitude: locationConfirmation.longitude, confirmedRoadAddress: locationConfirmation.roadAddress })
    const response = await fetch(`${API_BASE}/api/admin/v1/reports/${report.id}/${action}`, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    })
    if (!response.ok) {
      const payload = await response.json().catch(() => null)
      throw new Error(payload?.error?.message || payload?.message || '제보 처리에 실패했습니다.')
    }
    if (!active) return
    clearSelection()
    detail.innerHTML = '<p class="empty-state">제보가 처리되었습니다.</p>'
    await loadReports(currentPage, { afterDecision: true })
  } catch (error) {
    detail.insertAdjacentHTML('afterbegin', `<p class="status is-error">${escapeHtml(error.message)}</p>`)
  } finally {
    deciding = false
    detail.inert = false
    buttonStates.forEach(([button, disabled]) => { button.disabled = disabled })
  }
}
function showLogin(status) {
  AdminAuth.reject(status, authPageRoot)
}
function filters() { return { keyword: el('report-search').value.trim(), status: el('report-status-filter').value, from: el('report-from').value, to: el('report-to').value, sort: el('report-sort').value } }
function cancelReportList() {
  ++listSequence
  reportRequest?.abort()
  window.clearTimeout(searchTimer)
}
async function loadReports(page = 0, { afterDecision = false, refresh = false } = {}) {
  if (!active) return
  cancelReportList()
  const seq = listSequence
  const selectionAtStart = detailSequence
  if (page !== currentPage) initialSelection = null
  reportRequest = new AbortController()
  const status = el('report-list-status')
  el('report-empty').setAttribute('aria-busy', 'true')
  el('report-empty-action').disabled = true
  status.className = 'status'
  status.textContent = '제보를 불러오는 중입니다.'
  el('report-list').setAttribute('aria-busy', 'true')
  const requestedFilters = filters()
  try {
    const query = new URLSearchParams({ ...requestedFilters, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) })
    const response = await fetch(`${API_BASE}/api/admin/v1/reports/search?${query}`, { credentials: 'include', signal: reportRequest.signal })
    if (seq !== listSequence) return
    if (response.status === 401 || response.status === 403) return showLogin(response.status)
    if (!response.ok) throw new Error('제보 목록을 불러오지 못했습니다.')
    const data = await response.json()
    if (seq !== listSequence) return
    if (page > 0 && page >= data.totalPages) return loadReports(Math.max(0, data.totalPages - 1), { afterDecision })
    reports = data.items
    currentPage = data.page
    totalPages = data.totalPages
    totalReports = data.totalElements
    emptyResult = reports.length ? null : requestedFilters
    renderReports()
    status.textContent = totalReports ? `${reportStatusLabel(requestedFilters.status) || '전체'} 제보 ${totalReports}건 · ${currentPage + 1}페이지` : '표시할 제보가 없습니다.'
    const visible = reports.some(item => item.id === selectedReportId)
    if (selectionAtStart === detailSequence && !hasReportDraft() && !deciding) {
      if (selectedReportId && !visible && selectedReportId !== initialSelection) closeReport()
      else if (refresh && visible) void selectReport(selectedReportId)
    }
    if (afterDecision && !selectedReportId) {
      const next = reports.find(item => item.status === 'PENDING')
      if (next) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'secondary-button'
        button.textContent = `다음 대기 제보 검토 · ${reportName(next)}`
        button.addEventListener('click', () => void selectReport(next.id))
        el('report-detail').append(button)
      }
    }
    syncReportNotice()
  } catch (error) {
    if (seq !== listSequence || error.name === 'AbortError') return
    status.className = 'status is-error'
    status.textContent = (error.message || '목록 조회 실패') + (reports.length ? ' 이전 목록을 표시합니다.' : '')
    if (!reports.length) {
      emptyResult = { failed: true }
      renderReports()
    }
  } finally {
    if (seq === listSequence) {
      el('report-list').setAttribute('aria-busy', 'false')
      el('report-empty').setAttribute('aria-busy', 'false')
      el('report-empty-action').disabled = false
    }
  }
}
async function bootstrap() {
  document.addEventListener('admin:before-route-change', () => {
    active = false
    cancelReportList()
    ++detailSequence
    selectionRequest?.abort()
    document.removeEventListener('admin:will-route-change', guardReport)
    window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, { once:true })
  try {
    if (!await AdminAuth.start(authPageRoot) || !active) return
    document.addEventListener('admin:will-route-change', guardReport)
    window.addEventListener('beforeunload', warnBeforeLeaving)
    el('report-detail').addEventListener('input', event => {
      if (event.target.closest('#report-resolution')) resolutionEdited = true
      else if (event.target.id !== 'review-note') edited = true
      syncReportNotice()
    })
    el('report-detail').addEventListener('pointerup', event => {
      if (event.target.closest('#resolution-map')) {
        resolutionEdited = true
        syncReportNotice()
      }
    })
    const search = el('report-search')
    const schedule = event => {
      initialSelection = null
      cancelReportList()
      if (!event.isComposing) searchTimer = window.setTimeout(() => void loadReports(0), 250)
    }
    search.addEventListener('input', schedule)
    search.addEventListener('compositionend', schedule)
    search.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) void loadReports(0)
    })
    for (const id of ['report-status-filter', 'report-from', 'report-to', 'report-sort']) {
      el(id).addEventListener('change', () => { initialSelection = null; void loadReports(0) })
    }
    el('report-refresh').addEventListener('click', () => void loadReports(currentPage, { refresh:true }))
    el('report-empty-action').addEventListener('click', () => {
      if (!emptyResult?.failed) {
        for (const id of ['report-search', 'report-status-filter', 'report-from', 'report-to']) el(id).value = ''
        initialSelection = null
      }
      void loadReports(0)
    })
    initialSelection = selectedIdFromUrl()
    await Promise.all([loadReports(), initialSelection && selectReport(initialSelection)])
  } catch {
    if (!authPageRoot.isConnected) return
    el('report-list-status').textContent = '화면을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'
  }
}
bootstrap()
