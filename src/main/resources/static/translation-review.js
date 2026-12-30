(() => {
  const main = document.querySelector('main[data-admin-page="translation-review"]')
  if (!main) return
  const find = selector => main.querySelector(selector)
  const rows = find('#tr-rows'), detail = find('#tr-detail'), search = find('#tr-search')
  const workspace = find('.tr-workspace'), filters = [...main.querySelectorAll('[data-queue]')]
  // Measure the list after the authenticated layout is visible. Header and
  // search controls use different heights in compact and desktop layouts.
  const capacity = () => rows.clientHeight ? Math.max(1, Math.min(16, Math.floor(rows.clientHeight / 64)))
    : AdminLoading.rows(64, 298, 16)
  let size, observer, resizeTimer
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]))
  const number = value => value.toLocaleString('ko-KR')
  const languages = {en:'영어', ja:'일본어', 'zh-cn':'중국어 간체', 'zh-tw':'중국어 번체 · 대만', 'zh-hk':'중국어 번체 · 홍콩'}
  const states = {COMPLETE:'완료', NAME_ONLY:'주소 없음', MISSING:'번역 없음', STALE:'갱신 필요', INCOMPLETE:'일부 누락'}
  let queue = 'ALL', page = 0, result, selected, timer, request, disposed = false

  function label(item) {
    if (item.state === 'REVIEW') return '<span class="tr-tag review">직접 검토</span>'
    if (item.reasonCode === 'AUTO_ADDR_V2') return '<span class="tr-tag auto">자동 보완 대기</span>'
    return '<span class="tr-tag waiting">처리 대기</span>'
  }

  // Older reviews have no diagnostic code. Show what is missing now without
  // attributing a historic failure to a guessed cause.
  function summary(item) {
    if (item.reasonCode === 'AUTO_ADDR_V2') return '영문 확인 후 일본어·간체 보완'
    if (item.reasonCode === 'REVIEW' || item.reasonCode === 'REVIEW_UNKNOWN') {
      return item.observedLabel || item.reasonLabel
    }
    return item.reasonLabel
  }

  function row(item, index) {
    const completed = item.locales.filter(locale => locale.status === 'COMPLETE').length
    const address = item.roadAddress || item.jibunAddress || '주소 없음'
    return `<button type="button" class="tr-columns tr-row" data-index="${index}" aria-pressed="false" aria-controls="tr-detail">
      <span><strong>${esc(item.name || '이름 없음')}</strong><small>${esc(address)}</small></span>
      <span>${label(item)}<small>${esc(summary(item))}</small></span>
      <span class="tr-ratio">${completed} / ${item.locales.length}</span>
    </button>`
  }

  function localeRow(locale) {
    const field = present => present ? '<span class="tr-ok">있음</span>' : '<span class="tr-missing">없음</span>'
    const state = Object.hasOwn(states, locale.status) ? states[locale.status] : '확인 필요'
    const lang = Object.hasOwn(languages, locale.locale) ? languages[locale.locale] : locale.locale
    return `<tr><th scope="row">${esc(lang)}</th><td>${field(locale.hasName)}</td><td>${field(locale.hasAddress)}</td>
      <td><span class="${locale.status === 'COMPLETE' ? 'tr-ok' : 'tr-missing'}">${state}</span>${locale.manual ? ' · 수동' : ''}</td></tr>`
  }

  function select(index) {
    const item = result.items[index]
    if (!item) return
    selected = item.toiletId
    rows.querySelectorAll('[data-index]').forEach((button,i) => button.setAttribute('aria-pressed', String(i === index)))
    detail.innerHTML = `<div class="tr-identity">
      <div>${label(item)}<span>시설 ID ${esc(item.toiletId)}</span></div>
      <h2>${esc(item.name || '이름 없음')}</h2>
      <p>${esc(item.roadAddress || item.jibunAddress || '주소 없음')}</p>
      ${item.roadAddress && item.jibunAddress && item.roadAddress !== item.jibunAddress ? `<p>지번 · ${esc(item.jibunAddress)}</p>` : ''}
      </div>
      <div class="tr-reason"><strong>${esc(summary(item))}</strong>
        ${summary(item) !== item.reasonLabel ? `<p>${esc(item.reasonLabel)}</p>` : ''}
        ${item.observedLabel && item.observedLabel !== summary(item) ? `<p>${esc(item.observedLabel)}</p>` : ''}
      </div>
      <h3>언어별 번역 현황</h3>
      <table aria-label="언어별 시설명과 주소 번역"><thead><tr><th>언어</th><th>시설명</th><th>주소</th><th>상태</th></tr></thead>
        <tbody>${item.locales.map(localeRow).join('')}</tbody></table>`
    detail.scrollTop = 0
  }

  function show(data, error = '') {
    AdminLoading.finish(rows)
    AdminLoading.finish(detail)
    result = data
    page = data?.page ?? 0
    for (const button of filters) {
      const key = button.dataset.queue === 'ALL' ? 'total' : button.dataset.queue.toLowerCase()
      button.querySelector('b').textContent = data ? number(data.summary[key]) : '—'
    }
    const items = data?.items ?? []
    const first = page * size + 1
    find('#tr-status').textContent = data && items.length ? `${number(data.total)}곳 중 ${first}–${first + items.length - 1}곳` : error ? '조회 실패' : '0곳'
    find('#tr-page').textContent = data?.totalPages ? `${page + 1} / ${data.totalPages}` : '—'
    find('#tr-prev').disabled = !page
    find('#tr-next').disabled = !data || page + 1 >= data.totalPages
    rows.innerHTML = items.map(row).join('')
    if (items.length) {
      const position = items.findIndex(item => item.toiletId === selected)
      if (position < 0) rows.scrollTop = 0
      select(Math.max(0, position))
    } else {
      selected = null
      const message = error || (search.value.trim() ? '검색 조건에 맞는 시설이 없습니다.' : '이 구분에 해당하는 시설이 없습니다.')
      rows.innerHTML = `<div class="tr-empty">${esc(message)}</div>`
      detail.innerHTML = '<div class="tr-empty">시설을 선택하면 언어별 상태를 볼 수 있습니다.</div>'
    }
  }

  async function load(nextPage) {
    clearTimeout(timer)
    request?.abort()
    const current = request = new AbortController()
    const params = new URLSearchParams({ queue, q:search.value.trim(), page:nextPage, size })
    workspace.setAttribute('aria-busy', 'true')
    find('#tr-status').textContent = '목록 확인 중…'
    find('#tr-next').disabled = find('#tr-prev').disabled = true
    try {
      const response = await fetch('/api/admin/v1/translation-review?' + params, {
        credentials:'include', cache:'no-store', signal:AbortSignal.any([current.signal, AbortSignal.timeout(15000)])
      })
      if (disposed || current.signal.aborted) return
      if (response.status === 401 || response.status === 403) return AdminAuth.reject(response.status)
      if (!response.ok) throw new Error()
      const data = await response.json()
      if (disposed || current.signal.aborted) return
      if (nextPage && !data.items.length && nextPage >= data.totalPages) return load(Math.max(0, data.totalPages - 1))
      show(data)
    } catch {
      if (!disposed && !current.signal.aborted) show(null, '목록을 불러오지 못했습니다. 새로고침해 주세요.')
    } finally {
      if (!disposed && !current.signal.aborted) workspace.setAttribute('aria-busy', 'false')
    }
  }

  async function start() {
    document.addEventListener('admin:before-route-change', () => {
      disposed = true
      observer?.disconnect()
      clearTimeout(resizeTimer)
      clearTimeout(timer)
      request?.abort()
    }, {once:true})
    if (!await AdminAuth.start(main) || disposed) return
    size = capacity()
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => {
        clearTimeout(resizeTimer)
        if (disposed || !rows.clientHeight || size === capacity()) return
        resizeTimer = setTimeout(() => {
          const next = capacity()
          if (disposed || !rows.clientHeight || size === next) return
          const index = result?.items.findIndex(item => item.toiletId === selected) ?? -1
          const offset = page * size + Math.max(0, index)
          size = next
          void load(Math.floor(offset / size))
        }, 200)
      })
      observer.observe(rows)
    }
    AdminLoading.start(rows, size)
    AdminLoading.start(detail, 5)
    filters.forEach(button => button.addEventListener('click', () => {
      queue = button.dataset.queue
      filters.forEach(filter => filter.setAttribute('aria-pressed', String(filter === button)))
      void load(0)
    }))
    rows.addEventListener('click', event => {
      const button = event.target.closest('[data-index]')
      if (button) select(Number(button.dataset.index))
    })
    const schedule = event => {
      clearTimeout(timer)
      request?.abort()
      if (!event.isComposing) timer = setTimeout(() => load(0), 280)
    }
    search.addEventListener('input', schedule)
    search.addEventListener('compositionend', schedule)
    search.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) void load(0)
    })
    find('#tr-refresh').onclick = () => load(page)
    find('#tr-prev').onclick = () => load(page - 1)
    find('#tr-next').onclick = () => load(page + 1)
    await load(0)
  }
  void start()
})()
