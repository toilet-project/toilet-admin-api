const authPageRoot = document.getElementById('toilet-shell')
const $ = id => document.getElementById(id)
const API = 'https://api.geupddong.com'
const PAGE_SIZE = 10
const SEARCH_DELAY_MS = 260
const SUGGESTION_DELAY_MS = 60
const SUGGESTION_CACHE_LIMIT = 40
const number = value => new Intl.NumberFormat('ko-KR').format(Number(value || 0))
const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[char])
const primaryAddress = value => value?.roadAddress?.trim() || value?.jibunAddress?.trim() || '주소 정보 없음'
const regionName = value => value?.sigunguName ? `${value.sidoName || ''} ${value.sigunguName}`.trim() : value?.sidoName || '지역 미확정'
const coordinateText = value => validCoordinates(value) ? `${Number(value.latitude).toFixed(7)}, ${Number(value.longitude).toFixed(7)}` : '좌표 없음'
const validCoordinates = value => value?.latitude != null && value?.longitude != null && Number.isFinite(Number(value.latitude)) && Number.isFinite(Number(value.longitude))

let page = 0
let listData = { items:[], page:0, totalPages:0, totalElements:0 }
let selectedId = selectedFromUrl()
let selectedDetail = null
let regions = []
let listSequence = 0
let detailSequence = 0
let suggestionSequence = 0
let mapSequence = 0
let listAbort = null
let detailAbort = null
let regionAbort = null
let suggestionAbort = null
let mapAbort = null
let searchTimer = null
let suggestionTimer = null
let composing = false
let kakaoReady = null
let saving = false
let legacyPreview = false
const suggestionCache = new Map()
let toiletPageActive = true

const legacySidoNames = [
  '서울특별시', '부산광역시', '대구광역시', '인천광역시', '광주광역시', '대전광역시',
  '울산광역시', '세종특별자치시', '경기도', '강원특별자치도', '충청북도', '충청남도',
  '전북특별자치도', '전남광주통합특별시', '경상북도', '경상남도', '제주특별자치도'
]

const fieldGroups = [
  { title:'기본 정보', fields:[
    ['name','화장실명','text',100], ['toiletType','구분','text',20], ['agencyName','관리 기관','text',100],
    ['phoneNumber','전화번호','text',20], ['openTime','개방 시간','text',50], ['openTimeDetail','개방 시간 상세','textarea',255],
    ['installationDate','설치일','text',20]
  ]},
  { title:'주소·좌표', fields:[
    ['roadAddress','도로명주소','textarea',255], ['jibunAddress','지번주소','textarea',255],
    ['latitude','위도','coordinate',null], ['longitude','경도','coordinate',null]
  ]},
  { title:'시설 수', collapsible:true, fields:[
    ['maleToiletCount','남성 대변기','number'], ['maleUrinalCount','남성 소변기','number'],
    ['maleDisabledToiletCount','남성 장애인 대변기','number'], ['maleDisabledUrinalCount','남성 장애인 소변기','number'],
    ['maleChildToiletCount','남성 어린이 대변기','number'], ['maleChildUrinalCount','남성 어린이 소변기','number'],
    ['femaleToiletCount','여성 대변기','number'], ['femaleDisabledToiletCount','여성 장애인 대변기','number'],
    ['femaleChildToiletCount','여성 어린이 대변기','number']
  ]},
  { title:'안전·편의', collapsible:true, fields:[
    ['hasEmergencyBell','비상벨','text',10], ['emergencyBellLocation','비상벨 위치','text',100],
    ['hasCctv','CCTV','text',10], ['hasDiaperTable','기저귀 교환대','text',10],
    ['diaperTableLocation','교환대 위치','text',100]
  ]}
]
const fieldDefinitions = fieldGroups.flatMap(group => group.fields)

function selectedFromUrl() {
  const value = new URLSearchParams(window.location.search).get('toiletId')
  return value && /^\d+$/.test(value) ? Number(value) : null
}

function updateUrl(id) {
  const url = new URL(window.location.href)
  if (id == null) url.searchParams.delete('toiletId')
  else url.searchParams.set('toiletId', String(id))
  window.history.replaceState({}, '', url)
}

function showLogin(status) {
  if (!toiletPageActive) return
  AdminAuth.reject(status, authPageRoot)
}

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, { credentials:'include', ...options })
  if (response.status === 401 || response.status === 403) showLogin(response.status)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const message = response.status === 409
      ? '다른 작업에서 화장실 정보가 변경되었습니다. 최신 값을 다시 불러와 주세요.'
      : body?.error?.message || body?.message || '요청을 처리하지 못했습니다.'
    const error = new Error(message)
    error.status = response.status
    throw error
  }
  return response.json()
}

async function legacyRequest(path, options = {}) {
  const response = await fetch(`${API}${path}`, { credentials:'include', ...options })
  if (response.status === 401 || response.status === 403) showLogin(response.status)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const error = new Error(body?.error?.message || body?.message || '실데이터 프리뷰를 불러오지 못했습니다.')
    error.status = response.status
    throw error
  }
  return response.json()
}

function legacyRegion(item) {
  return {
    sidoName:item.sidoName || null,
    sidoCode:item.sidoCode || null,
    sigunguName:item.sigunguName || null,
    sigunguCode:item.sigunguCode || null,
    cityName:item.cityName || null,
    districtName:item.districtName || null
  }
}

function legacyListItem(item) {
  return {
    id:item.toiletId,
    name:item.name,
    toiletType:null,
    roadAddress:item.location?.roadAddress || null,
    jibunAddress:item.location?.jibunAddress || null,
    latitude:item.location?.latitude ?? null,
    longitude:item.location?.longitude ?? null,
    managementNumber:item.managementNumber || null,
    visibilityStatus:'VISIBLE',
    region:legacyRegion(item)
  }
}

function selectedRegionLabel() {
  const sido = $('toilet-sido')
  const sigungu = $('toilet-sigungu')
  return [sido.selectedOptions[0]?.textContent, sigungu.value ? sigungu.selectedOptions[0]?.textContent : '']
    .filter(value => value && !value.startsWith('전체 ')).join(' ')
}

function matchesSelectedRegion(item) {
  const sidoCode = $('toilet-sido').value
  const sigunguCode = $('toilet-sigungu').value
  return (!sidoCode || item.sidoCode === sidoCode) && (!sigunguCode || item.sigunguCode === sigunguCode)
}

async function loadLegacyList(targetPage, signal) {
  const nameKeyword = $('toilet-search').value.trim()
  const regionKeyword = selectedRegionLabel()
  const keyword = nameKeyword || regionKeyword
  const query = new URLSearchParams({ status:'ALL', keyword, page:String(Math.max(targetPage, 0)), size:String(PAGE_SIZE) })
  const data = await legacyRequest(`/api/admin/v1/regions?${query}`, { signal })
  const filtered = nameKeyword && regionKeyword ? data.items.filter(matchesSelectedRegion) : data.items
  return {
    items:filtered.map(legacyListItem), page:data.page, size:data.size,
    totalElements:nameKeyword && regionKeyword ? filtered.length : data.totalElements,
    totalPages:nameKeyword && regionKeyword ? (filtered.length ? 1 : 0) : data.totalPages
  }
}

function pageWindow(current, total) {
  const count = Math.min(5, total)
  const start = Math.min(Math.max(current - Math.floor(count / 2), 0), Math.max(total - count, 0))
  return Array.from({ length:count }, (_, index) => start + index)
}

function renderPagination() {
  const target = $('toilet-pagination')
  target.replaceChildren()
  if (listData.totalPages <= 1) return
  const current = Math.min(Math.max(listData.page, 0), listData.totalPages - 1)
  const icons = {
    first:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m11 7-5 5 5 5M18 7l-5 5 5 5"/></svg>',
    previous:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 7-5 5 5 5"/></svg>',
    next:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 7 5 5-5 5"/></svg>',
    last:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 7 5 5-5 5M13 7l5 5-5 5"/></svg>'
  }
  const add = (label, destination, disabled, icon = null) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.disabled = disabled
    if (icon) { button.innerHTML = icons[icon]; button.setAttribute('aria-label', label); button.title = label }
    else button.textContent = label
    if (!icon && destination === current) button.setAttribute('aria-current', 'page')
    if (!disabled) button.addEventListener('click', () => void loadList(destination))
    target.append(button)
  }
  add('맨앞', 0, current === 0, 'first')
  add('이전', current - 1, current === 0, 'previous')
  pageWindow(current, listData.totalPages).forEach(next => add(String(next + 1), next, next === current))
  add('다음', current + 1, current === listData.totalPages - 1, 'next')
  add('맨뒤', listData.totalPages - 1, current === listData.totalPages - 1, 'last')
}

function renderList() {
  const target = $('toilet-list')
  target.replaceChildren()
  if (!listData.items.length) {
    target.innerHTML = '<p class="toilet-list-empty">검색 조건에 맞는 화장실이 없습니다.</p>'
  } else {
    for (const item of listData.items) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'toilet-list-item'
      button.setAttribute('aria-pressed', String(item.id === selectedId))
      const visible = item.visibilityStatus === 'VISIBLE'
      button.innerHTML = `<span class="toilet-list-name"><strong>${escapeHtml(item.name || '이름 없는 화장실')}</strong><em class="${visible ? '' : 'hidden'}">${visible ? escapeHtml(item.toiletType || '화장실') : '숨김'}</em></span><span class="toilet-list-address">${escapeHtml(primaryAddress(item))}</span><span class="toilet-list-meta"><b>${escapeHtml(regionName(item.region))}</b><span>ID ${item.id}${item.managementNumber ? ` · ${escapeHtml(item.managementNumber)}` : ''}</span></span>`
      button.addEventListener('click', () => void selectToilet(item.id))
      target.append(button)
    }
  }
  $('toilet-list-count').textContent = `${number(listData.totalElements)}개`
  renderPagination()
}

function listQuery(targetPage) {
  const query = new URLSearchParams({
    keyword:$('toilet-search').value.trim(),
    sidoCode:$('toilet-sido').value,
    sigunguCode:$('toilet-sigungu').value,
    page:String(Math.max(targetPage, 0)),
    size:String(PAGE_SIZE)
  })
  return query
}

async function loadList(targetPage = 0) {
  const sequence = ++listSequence
  listAbort?.abort()
  listAbort = new AbortController()
  const status = $('toilet-status')
  status.classList.remove('is-error')
  $('toilet-list').setAttribute('aria-busy', 'true')
  status.querySelector('span').textContent = '검색 결과를 불러오는 중입니다.'
  try {
    let data
    if (legacyPreview) data = await loadLegacyList(targetPage, listAbort.signal)
    else {
      try {
        data = await request(`/api/admin/v1/toilets?${listQuery(targetPage)}`, { signal:listAbort.signal })
      } catch (error) {
        if (error.status !== 404) throw error
        legacyPreview = true
        data = await loadLegacyList(targetPage, listAbort.signal)
      }
    }
    if (sequence !== listSequence) return
    listData = data
    page = data.page
    const keyword = $('toilet-search').value.trim()
    if (keyword) {
      const items = data.items.slice(0, 8).map(item => ({ id:item.id, name:item.name, address:primaryAddress(item) }))
      rememberSuggestions(keyword, items)
      if (document.activeElement === $('toilet-search') && $('toilet-suggestions').hidden && items.length) renderSuggestions(items)
    }
    renderList()
    status.querySelector('span').textContent = data.totalElements
      ? `${number(data.totalElements)}개 시설 · ${data.page + 1}페이지`
      : '검색 조건에 맞는 화장실이 없습니다.'
    return true
  } catch (error) {
    if (error.name === 'AbortError' || sequence !== listSequence) return
    if (!listData.items.length) $('toilet-list').replaceChildren()
    status.querySelector('span').textContent = error.message + (listData.items.length ? ' 이전 목록을 표시합니다.' : '')
    status.classList.add('is-error')
  } finally {
    if (sequence === listSequence) $('toilet-list').setAttribute('aria-busy', 'false')
  }
}

function closeSuggestions() {
  const suggestions = $('toilet-suggestions')
  if (!toiletPageActive || !suggestions) return
  suggestions.hidden = true
  suggestions.replaceChildren()
}

function closeSuggestionsOutsideSearch(event) {
  if (toiletPageActive && !event.target.closest('.toilet-search-wrap')) closeSuggestions()
}

function suggestionKey(value) {
  return String(value || '').trim().toLocaleLowerCase('ko-KR')
}

function rememberSuggestions(keyword, items) {
  const key = suggestionKey(keyword)
  if (!key) return
  suggestionCache.delete(key)
  suggestionCache.set(key, items.slice(0, 8))
  while (suggestionCache.size > SUGGESTION_CACHE_LIMIT) suggestionCache.delete(suggestionCache.keys().next().value)
}

function cachedSuggestions(keyword) {
  const key = suggestionKey(keyword)
  if (!key) return null
  const exact = suggestionCache.get(key)
  if (exact) return { exact:true, items:exact }

  let prefix = ''
  let items = null
  for (const [cachedKey, cachedItems] of suggestionCache) {
    if (!key.startsWith(cachedKey) || cachedKey.length <= prefix.length) continue
    const filtered = cachedItems.filter(item => suggestionKey(item.name).includes(key))
    if (!filtered.length) continue
    prefix = cachedKey
    items = filtered
  }
  return items ? { exact:false, items } : null
}

function renderSuggestions(items) {
  const target = $('toilet-suggestions')
  target.replaceChildren()
  if (!items.length) {
    target.innerHTML = '<span class="toilet-list-empty">연관된 화장실명이 없습니다.</span>'
  } else {
    for (const item of items) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'toilet-suggestion'
      button.setAttribute('role', 'option')
      button.innerHTML = `<span><strong>${escapeHtml(item.name)}</strong><small>${escapeHtml(item.address)}</small></span><i>ID ${item.id}</i>`
      button.addEventListener('click', () => {
        if (saving || (selectedId !== item.id && !canDiscardToilet())) return
        window.clearTimeout(searchTimer)
        window.clearTimeout(suggestionTimer)
        suggestionAbort?.abort()
        ++suggestionSequence
        $('toilet-search').value = item.name
        $('toilet-search-clear').hidden = false
        closeSuggestions()
        void loadList(0)
        void selectToilet(item.id, true)
      })
      target.append(button)
    }
  }
  target.hidden = false
}

async function loadSuggestions() {
  const keyword = $('toilet-search').value.trim()
  if (!keyword) return closeSuggestions()
  const cached = cachedSuggestions(keyword)
  if (cached?.items.length) renderSuggestions(cached.items)
  if (cached?.exact) return
  const sequence = ++suggestionSequence
  suggestionAbort?.abort()
  suggestionAbort = new AbortController()
  try {
    let items
    if (legacyPreview) {
      const data = await legacyRequest(`/api/admin/v1/regions?status=ALL&keyword=${encodeURIComponent(keyword)}&page=0&size=8`, { signal:suggestionAbort.signal })
      items = data.items.map(item => ({ id:item.toiletId, name:item.name, address:item.location?.roadAddress || item.location?.jibunAddress || '주소 정보 없음' }))
    } else {
      try {
        items = await request(`/api/admin/v1/toilets/suggestions?keyword=${encodeURIComponent(keyword)}&limit=8`, { signal:suggestionAbort.signal })
      } catch (error) {
        if (error.status !== 404) throw error
        legacyPreview = true
        const data = await legacyRequest(`/api/admin/v1/regions?status=ALL&keyword=${encodeURIComponent(keyword)}&page=0&size=8`, { signal:suggestionAbort.signal })
        items = data.items.map(item => ({ id:item.toiletId, name:item.name, address:item.location?.roadAddress || item.location?.jibunAddress || '주소 정보 없음' }))
      }
    }
    if (sequence === suggestionSequence && $('toilet-search').value.trim() === keyword) {
      rememberSuggestions(keyword, items)
      renderSuggestions(items)
    }
  } catch (error) {
    if (error.name !== 'AbortError' && sequence === suggestionSequence) closeSuggestions()
  }
}

function bindSearch() {
  if (!toiletPageActive) return
  const input = $('toilet-search')
  const schedule = ({ includeList = !composing } = {}) => {
    $('toilet-search-clear').hidden = !input.value
    window.clearTimeout(searchTimer)
    window.clearTimeout(suggestionTimer)
    ++listSequence
    ++suggestionSequence
    listAbort?.abort()
    suggestionAbort?.abort()
    const cached = cachedSuggestions(input.value)
    if (cached?.items.length) renderSuggestions(cached.items)
    else if (!input.value.trim()) closeSuggestions()
    if (includeList) searchTimer = window.setTimeout(() => void loadList(0), SEARCH_DELAY_MS)
    suggestionTimer = window.setTimeout(() => void loadSuggestions(), SUGGESTION_DELAY_MS)
  }
  input.addEventListener('compositionstart', () => { composing = true; window.clearTimeout(searchTimer); window.clearTimeout(suggestionTimer) })
  input.addEventListener('compositionend', () => { composing = false; schedule() })
  input.addEventListener('input', event => schedule({ includeList: !event.isComposing && !composing }))
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeSuggestions(); input.blur(); return }
    if (event.key !== 'Enter' || event.isComposing || composing || event.keyCode === 229) return
    event.preventDefault()
    window.clearTimeout(searchTimer); window.clearTimeout(suggestionTimer); closeSuggestions(); void loadList(0)
  })
  $('toilet-search-clear').addEventListener('click', () => { input.value = ''; closeSuggestions(); schedule(); input.focus() })
  document.addEventListener('pointerdown', closeSuggestionsOutsideSearch)
}

async function loadRegions() {
  if (regionAbort) return
  regionAbort = new AbortController()
  const {signal} = regionAbort
  try {
    regions = await request('/api/admin/v1/toilets/regions', { signal })
  } catch (error) {
    if (error.status !== 404) throw error
    legacyPreview = true
    const batches = await Promise.all(legacySidoNames.map(name => legacyRequest(`/api/admin/v1/regions/options?keyword=${encodeURIComponent(name)}&limit=50`, { signal })))
    regions = batches.flat().map(item => item.region)
  }
  if (!toiletPageActive) return
  const sido = $('toilet-sido')
  const unique = new Map(regions.map(item => [item.sidoCode, item.sidoName]))
  for (const [value, label] of unique) sido.add(new Option(label, value))
}

function populateSigungu() {
  const sidoCode = $('toilet-sido').value
  const sigungu = $('toilet-sigungu')
  sigungu.replaceChildren(new Option('전체 시·군·구', ''))
  regions.filter(item => item.sidoCode === sidoCode).forEach(item => sigungu.add(new Option(item.sigunguName, item.sigunguCode)))
  sigungu.disabled = !sidoCode
}

function canDiscardToilet() {
  return !saving && (!changedKeys().length || window.confirm('저장하지 않은 화장실 수정 내용을 버리고 이동할까요?'))
}
function guardToilet(event) {
  if (!canDiscardToilet()) event.preventDefault()
}
function warnToilet(event) {
  if (saving || changedKeys().length) {
    event.preventDefault()
    event.returnValue = ''
  }
}
async function selectToilet(id, confirmed = false) {
  if (saving || (selectedId === id && (selectedDetail || detailAbort))) return
  if (!confirmed && !canDiscardToilet()) return
  selectedId = id
  selectedDetail = null
  updateUrl(id)
  renderList()
  await loadDetail(id)
}

async function loadDetail(id) {
  const sequence = ++detailSequence
  detailAbort?.abort()
  detailAbort = new AbortController()
  const {signal} = detailAbort
  ++mapSequence
  mapAbort?.abort()
  $('toilet-map-card').innerHTML = '<div class="toilet-empty is-map"><strong>위치를 불러오는 중입니다.</strong><div class="admin-skeleton" aria-hidden="true"></div></div>'
  $('toilet-editor-card').innerHTML = '<div class="toilet-empty"><strong>시설 정보를 불러오는 중입니다.</strong><div class="admin-skeleton" aria-hidden="true"></div></div>'
  try {
    let data
    if (!legacyPreview) {
      try {
        data = await request(`/api/admin/v1/toilets/${id}`, { signal })
      } catch (error) {
        if (error.status !== 404 || !window.location.pathname.startsWith('/preview')) throw error
        legacyPreview = true
      }
    }
    if (!data && legacyPreview) {
      const [editable, regionDetail] = await Promise.all([
        legacyRequest(`/api/v1/toilets/${id}`, { signal }),
        legacyRequest(`/api/admin/v1/regions/${id}`, { signal })
      ])
      data = {
        id, managementNumber:regionDetail.toilet?.managementNumber || null,
        visibilityStatus:'VISIBLE', coordinateSource:null, snapshotToken:'preview-read-only',
        region:legacyRegion(regionDetail.toilet || {}), editable
      }
    }
    if (sequence !== detailSequence || selectedId !== id) return
    selectedDetail = data
    renderList()
    renderDetail(data)
  } catch (error) {
    if (sequence !== detailSequence) return
    $('toilet-map-card').innerHTML = `<div class="toilet-empty"><strong>${escapeHtml(error.message)}</strong></div>`
    $('toilet-editor-card').innerHTML = `<div class="toilet-empty"><strong>${escapeHtml(error.message)}</strong></div>`
  } finally {
    if (sequence === detailSequence) detailAbort = null
  }
}

function displayValue(value) {
  return value == null || String(value).trim() === '' ? '—' : String(value)
}

function inputMarkup(definition, editable) {
  const [key, label, type, maximum] = definition
  const value = editable[key]
  const common = `id="edit-${key}" data-field="${key}" aria-label="${escapeHtml(label)} 수정값"`
  let control
  if (type === 'textarea') control = `<textarea ${common}${maximum ? ` maxlength="${maximum}"` : ''}>${escapeHtml(value ?? '')}</textarea>`
  else if (type === 'number') control = `<input ${common} type="number" min="0" step="1" value="${escapeHtml(value ?? '')}"/>`
  else if (type === 'coordinate') control = `<input ${common} type="text" value="${escapeHtml(value ?? '')}" readonly/>`
  else control = `<input ${common} type="text"${maximum ? ` maxlength="${maximum}"` : ''} value="${escapeHtml(value ?? '')}"/>`
  return `<div class="toilet-compare-row"><label for="edit-${key}">${escapeHtml(label)}</label><span class="toilet-current-value" title="${escapeHtml(displayValue(value))}">${escapeHtml(displayValue(value))}</span>${control}</div>`
}

function editorGroupsMarkup(item, expanded) {
  return fieldGroups.map(({ title, fields, collapsible }, i) => {
    const id = 'toilet-section-' + i
    const heading = `${escapeHtml(title)}<span class="toilet-section-changes" id="toilet-changes-${i}"></span>`
    const rows = fields.map(field => inputMarkup(field, item)).join('')
    const body = `<div class="toilet-compare-head"><span>항목</span><span>현재값</span><span>수정값</span></div>${rows}`
    if (!collapsible) return `<section class="toilet-edit-section" id="${id}"><h3>${heading}</h3>${body}</section>`
    return `<details class="toilet-edit-section" id="${id}"${expanded.includes(id) ? ' open' : ''}><summary>${heading}</summary>${body}</details>`
  }).join('')
}

function renderDetail(detail) {
  const item = detail.editable
  $('toilet-map-card').innerHTML = `<header class="toilet-card-head"><div><small>위치 확인</small><h2>${escapeHtml(item.name)}</h2></div><div class="toilet-card-actions"><button id="toilet-origin" class="secondary-button" type="button">기존 위치</button></div></header><form id="toilet-map-search-form" class="toilet-map-toolbar"><input id="toilet-map-search" type="search" autocomplete="off" placeholder="지도에서 장소나 주소 찾기"/><button type="submit">이동</button></form><div id="toilet-map" class="toilet-map"></div><footer class="toilet-map-foot"><span>지도를 누르거나 주황 핀을 움직여 수정 좌표를 지정합니다.</span><strong id="toilet-coordinate-status">${escapeHtml(coordinateText(item))}</strong></footer>`
  const editor = $('toilet-editor-card')
  const sameFacility = editor.dataset.facilityId === String(detail.id)
  const expanded = sameFacility ? [...editor.querySelectorAll('details[open]')].map(group => group.id) : []
  const scrollTop = sameFacility ? editor.querySelector('.toilet-editor-scroll')?.scrollTop || 0 : 0
  editor.dataset.facilityId = String(detail.id)
  editor.innerHTML = `<header class="toilet-card-head"><div><small>시설 정보 수정</small><h2>${escapeHtml(item.name)}</h2></div><div class="toilet-editor-meta"><span>ID ${detail.id}</span><span>${escapeHtml(detail.managementNumber || '관리번호 없음')}</span><span>${escapeHtml(regionName(detail.region))}</span><span>${escapeHtml(({VISIBLE:'공개', HIDDEN_DUPLICATE:'중복 숨김', HIDDEN_TEMPORARY:'임시 숨김'})[detail.visibilityStatus] || detail.visibilityStatus)}</span></div></header><div class="toilet-editor-scroll">${editorGroupsMarkup(item, expanded)}</div><footer class="toilet-save-bar"><p id="toilet-save-status">${legacyPreview ? '실데이터 프리뷰에서는 저장하지 않습니다.' : '변경된 항목이 없습니다.'}</p><div class="toilet-card-actions"><button id="toilet-reset-form" class="secondary-button" type="button" disabled>되돌리기</button><button id="toilet-save" type="button" disabled>${legacyPreview ? '프리뷰 저장 차단' : '변경 저장'}</button></div></footer>`
  document.querySelectorAll('#toilet-editor-card [data-field]').forEach(input => input.addEventListener('input', updateDirtyState))
  editor.querySelector('.toilet-editor-scroll').scrollTop = scrollTop
  $('toilet-reset-form').addEventListener('click', () => {
    if (window.confirm('수정한 모든 항목과 좌표를 처음 값으로 되돌릴까요?')) renderDetail(selectedDetail)
  })
  $('toilet-save').addEventListener('click', () => void saveDetail())
  updateDirtyState()
  void drawMap(detail)
}

function collectEditable() {
  const result = {}
  for (const [key,,type] of fieldDefinitions) {
    const input = $(`edit-${key}`)
    if (!input) continue
    const value = input.value.trim()
    if (type === 'number') result[key] = value === '' ? null : Number(value)
    else if (type === 'coordinate') result[key] = value === '' ? null : Number(value)
    else result[key] = value === '' ? null : value
  }
  return result
}

function changedKeys() {
  if (!selectedDetail) return []
  const current = collectEditable()
  return fieldDefinitions.map(field => field[0]).filter(key => {
    const left = selectedDetail.editable[key] == null || selectedDetail.editable[key] === '' ? null : selectedDetail.editable[key]
    if ($('edit-' + key)?.validity?.badInput) return true
    const right = current[key]
    if (left == null || right == null) return left !== right
    if (typeof left === 'number' || typeof right === 'number') return Number(left) !== Number(right)
    return left !== right
  })
}

function updateDirtyState() {
  const changed = changedKeys()
  const status = $('toilet-save-status')
  if (!status) return
  fieldGroups.forEach((group, i) => {
    const count = group.fields.filter(([key]) => changed.includes(key)).length
    $('toilet-changes-' + i).textContent = count ? count + '개 변경' : ''
    for (const [key] of group.fields) {
      $('edit-' + key)?.closest('.toilet-compare-row').classList.toggle('has-change', changed.includes(key))
    }
  })
  status.textContent = legacyPreview
    ? (changed.length ? `${changed.length}개 수정값을 프리뷰 중입니다. 운영 데이터에는 반영되지 않습니다.` : '실데이터 프리뷰에서는 저장하지 않습니다.')
    : (changed.length ? `${changed.length}개 항목이 변경되었습니다.` : '변경된 항목이 없습니다.')
  status.classList.toggle('is-dirty', changed.length > 0)
  $('toilet-save').disabled = legacyPreview || !changed.length || saving
  $('toilet-reset-form').disabled = !changed.length || saving
}

async function saveDetail() {
  if (legacyPreview) return
  if (!selectedDetail || saving) return
  const invalid = $('toilet-editor-card').querySelector('[data-field]:invalid')
  if (invalid) {
    const section = invalid.closest('details')
    if (section) section.open = true
    invalid.reportValidity()
    return
  }
  const changed = changedKeys()
  if (!changed.length) return
  const fields = changed.map(key => fieldDefinitions.find(field => field[0] === key)[1])
  if (!window.confirm(`${selectedDetail.editable.name}의 변경 항목 ${fields.length}개를 저장할까요?\n\n${fields.join(' · ')}`)) return
  saving = true
  const cards = [$('toilet-editor-card').querySelector('.toilet-editor-scroll'), $('toilet-map-card')]
  cards.forEach(node => { node.inert = true })
  let failure
  updateDirtyState()
  $('toilet-save-status').textContent = '변경 내용을 저장하는 중입니다.'
  try {
    const updated = await request(`/api/admin/v1/toilets/${selectedDetail.id}`, {
      method:'PUT', headers:{ 'Content-Type':'application/json' },
      body:JSON.stringify({ snapshotToken:selectedDetail.snapshotToken, editable:collectEditable() })
    })
    if (!toiletPageActive) return
    selectedDetail = updated
    suggestionCache.clear()
    renderDetail(updated)
    void loadList(page)
  } catch (error) {
    failure = error.message
  } finally {
    saving = false
    cards.forEach(node => { node.inert = false })
    if (toiletPageActive) {
      updateDirtyState()
      $('toilet-save-status').textContent = failure || '변경 내용을 저장했습니다.'
    }
  }
}

async function loadKakaoMaps() {
  if (window.kakao?.maps?.services) return
  if (!kakaoReady) kakaoReady = (async () => {
    const response = await fetch('/api/admin/v1/map-config')
    if (!response.ok) throw new Error('지도 설정을 불러오지 못했습니다.')
    const config = await response.json()
    if (!config.enabled || !config.javascriptKey) throw new Error('카카오 지도 키가 설정되지 않았습니다.')
    await new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(config.javascriptKey)}&libraries=services&autoload=false`
      script.onload = resolve
      script.onerror = () => reject(new Error('카카오 지도를 불러오지 못했습니다.'))
      document.head.append(script)
    })
    await new Promise(resolve => window.kakao.maps.load(resolve))
  })()
  return kakaoReady
}

function markerImage(K, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="38" viewBox="0 0 24 38"><path d="M12 11V36" stroke="${color}" stroke-width="3"/><circle cx="12" cy="10" r="8" fill="${color}" stroke="white" stroke-width="2"/></svg>`
  return new K.MarkerImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, new K.Size(24,38), { offset:new K.Point(12,36) })
}

function nearbyMarkerOverlay(map, K, toilet, sequence, showName) {
  const name = toilet.name || '이름 없는 화장실'
  const content = document.createElement('button')
  content.type = 'button'
  content.className = 'toilet-public-marker'
  content.setAttribute('aria-label', `${name} 수정하기`)

  const pin = document.createElement('span')
  pin.className = 'toilet-public-marker-pin'
  pin.setAttribute('aria-hidden', 'true')
  const logo = document.createElement('img')
  logo.className = 'toilet-public-marker-logo'
  logo.src = '/toilet-marker-logo.svg'
  logo.alt = ''
  pin.append(logo)
  content.append(pin)

  if (showName) {
    const label = document.createElement('span')
    label.className = 'toilet-public-marker-name'
    label.textContent = name
    content.append(label)
  }

  content.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    if (sequence === mapSequence) void selectToilet(Number(toilet.id))
  })

  const overlay = new K.CustomOverlay({
    position:new K.LatLng(Number(toilet.latitude), Number(toilet.longitude)),
    content,
    yAnchor:1,
    zIndex:5,
    clickable:true
  })
  overlay.setMap(map)
  return overlay
}

async function loadNearbyMarkers(map, K, sequence, activeId, markers) {
  if (sequence !== mapSequence) return
  mapAbort?.abort()
  if (map.getLevel() > 6) {
    markers.splice(0).forEach(marker => marker.setMap(null))
    return
  }
  const bounds = map.getBounds()
  const southWest = bounds.getSouthWest()
  const northEast = bounds.getNorthEast()
  const query = new URLSearchParams({
    southLat:southWest.getLat().toFixed(7), northLat:northEast.getLat().toFixed(7),
    westLng:southWest.getLng().toFixed(7), eastLng:northEast.getLng().toFixed(7),
    zoom:String(map.getLevel()), includeList:'true'
  })
  mapAbort = new AbortController()
  const { signal } = mapAbort
  try {
    const data = await request(`/api/v1/toilets?${query}`, { signal })
    if (sequence !== mapSequence || signal.aborted) return
    markers.splice(0).forEach(marker => marker.setMap(null))
    const showName = map.getLevel() <= 4
    for (const toilet of data.toilets || []) {
      if (Number(toilet.id) === Number(activeId) || !validCoordinates(toilet)) continue
      markers.push(nearbyMarkerOverlay(map, K, toilet, sequence, showName))
    }
  } catch (error) {
    if (error.name !== 'AbortError') console.warn('주변 화장실을 불러오지 못했습니다.', error)
  }
}

async function drawMap(detail) {
  const sequence = ++mapSequence
  const target = $('toilet-map')
  try {
    await loadKakaoMaps()
    if (sequence !== mapSequence || selectedId !== detail.id || !target?.isConnected) return
    const K = window.kakao.maps
    const original = detail.editable
    const fallback = new K.LatLng(37.5665, 126.9780)
    const initial = validCoordinates(original) ? new K.LatLng(Number(original.latitude), Number(original.longitude)) : fallback
    const map = new K.Map(target, { center:initial, level:validCoordinates(original) ? 3 : 12 })
    globalThis.AdminResponsive?.watchMap(map, target)
    const nearbyMarkers = []
    let nearbyTimer = null
    const scheduleNearby = () => {
      window.clearTimeout(nearbyTimer)
      nearbyTimer = window.setTimeout(() => void loadNearbyMarkers(map, K, sequence, detail.id, nearbyMarkers), 80)
    }
    const currentMarker = validCoordinates(original) ? new K.Marker({ map, position:initial, image:markerImage(K,'#157d48'), title:'현재 등록 위치' }) : null
    if (currentMarker) currentMarker.setZIndex(10)
    const editMarker = new K.Marker({ position:initial, image:markerImage(K,'#ee872c'), draggable:true, title:'수정 좌표' })
    editMarker.setZIndex(20)
    const geocoder = new K.services.Geocoder()

    let coordinateGeneration = 0
    const setCoordinate = (position, lookup = true) => {
      if (sequence !== mapSequence || selectedId !== detail.id || saving) return
      const generation = ++coordinateGeneration
      editMarker.setPosition(position); editMarker.setMap(map); editMarker.setZIndex(20)
      $('edit-latitude').value = position.getLat().toFixed(7)
      $('edit-longitude').value = position.getLng().toFixed(7)
      $('toilet-coordinate-status').textContent = `${position.getLat().toFixed(7)}, ${position.getLng().toFixed(7)}`
      updateDirtyState()
      if (lookup) geocoder.coord2Address(position.getLng(), position.getLat(), (rows, status) => {
        if (sequence !== mapSequence || generation !== coordinateGeneration || status !== K.services.Status.OK) return
        const address = rows[0]?.road_address?.address_name || rows[0]?.address?.address_name
        if (address) $('toilet-coordinate-status').textContent = `${position.getLat().toFixed(7)}, ${position.getLng().toFixed(7)} · ${address}`
      })
    }
    K.event.addListener(map, 'click', event => setCoordinate(event.latLng))
    K.event.addListener(map, 'idle', scheduleNearby)
    K.event.addListener(editMarker, 'dragend', () => setCoordinate(editMarker.getPosition()))
    $('toilet-origin').addEventListener('click', () => {
      ++coordinateGeneration
      map.setCenter(initial); map.setLevel(validCoordinates(original) ? 3 : 12)
      editMarker.setMap(null)
      if (validCoordinates(original)) {
        $('edit-latitude').value=Number(original.latitude).toFixed(7)
        $('edit-longitude').value=Number(original.longitude).toFixed(7)
        $('toilet-coordinate-status').textContent=`${Number(original.latitude).toFixed(7)}, ${Number(original.longitude).toFixed(7)}`
        updateDirtyState()
      }
      else { editMarker.setMap(null); $('edit-latitude').value=''; $('edit-longitude').value=''; $('toilet-coordinate-status').textContent='좌표 없음'; updateDirtyState() }
    })
    $('toilet-map-search-form').addEventListener('submit', event => {
      event.preventDefault()
      const keyword = $('toilet-map-search').value.trim()
      if (!keyword) return
      const generation = ++coordinateGeneration
      new K.services.Places().keywordSearch(keyword, (results, status) => {
        if (sequence !== mapSequence || generation !== coordinateGeneration || saving) return
        if (status !== K.services.Status.OK || !results.length) { $('toilet-coordinate-status').textContent = '검색 결과를 찾지 못했습니다.'; return }
        const position = new K.LatLng(Number(results[0].y), Number(results[0].x))
        map.setCenter(position); map.setLevel(3); setCoordinate(position, false)
        $('toilet-coordinate-status').textContent = `${results[0].place_name} · ${results[0].road_address_name || results[0].address_name}`
      })
    })
    scheduleNearby()
  } catch (error) {
    if (sequence === mapSequence && target?.isConnected) target.innerHTML = `<div class="toilet-empty"><strong>${escapeHtml(error.message)}</strong></div>`
  }
}

async function bootstrap() {
  const root = $('toilet-shell')
  if (!root?.isConnected) return
  try {
    if (!await AdminAuth.start(authPageRoot) || !toiletPageActive || !root.isConnected) return
    bindSearch()
    document.addEventListener('admin:will-route-change', guardToilet)
    window.addEventListener('beforeunload', warnToilet)
    const prepareFilters = async () => {
      if (regionAbort) return
      $('toilet-sido').disabled = true
      $('toilet-region-retry').hidden = true
      try {
        await loadRegions()
        if (!toiletPageActive) return
        populateSigungu()
        $('toilet-sido').disabled = false
      } catch {
        if (toiletPageActive) $('toilet-region-retry').hidden = false
      } finally {
        regionAbort = null
      }
    }
    $('toilet-region-retry').addEventListener('click', prepareFilters)
    $('toilet-sido').addEventListener('change', () => { populateSigungu(); void loadList(0) })
    $('toilet-sigungu').addEventListener('change', () => void loadList(0))
    $('toilet-refresh').addEventListener('click', () => { closeSuggestions(); void loadList(page) })
    void prepareFilters()
    if (selectedId) void loadDetail(selectedId)
    await loadList(0)
    if (!toiletPageActive || !root.isConnected) return
    $('toilet-shell').closest('.admin-frame')?.removeAttribute('aria-busy')
    document.querySelector('.toilet-data-workspace')?.setAttribute('aria-busy','false')
  } catch (error) {
    if (!toiletPageActive || !root.isConnected) return
    $('toilet-status').querySelector('span').textContent = error.message
    $('toilet-status').classList.add('is-error')
  }
}

document.addEventListener('admin:before-route-change', () => {
  toiletPageActive = false
  regionAbort?.abort()
  detailAbort?.abort()
  document.removeEventListener('admin:will-route-change', guardToilet)
  window.removeEventListener?.('beforeunload', warnToilet)
  document.removeEventListener('pointerdown', closeSuggestionsOutsideSearch)
  window.clearTimeout(searchTimer); window.clearTimeout(suggestionTimer)
  listAbort?.abort(); suggestionAbort?.abort()
  mapAbort?.abort()
  ++listSequence; ++detailSequence; ++suggestionSequence; ++mapSequence
}, { once:true })

bootstrap()
