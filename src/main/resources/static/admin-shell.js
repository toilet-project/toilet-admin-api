// Reserve the same rows on first paint. A refresh keeps its last good result in place.
globalThis.AdminLoading = (() => {
  function rows(rowHeight, reserved, max = 20) {
    // Freeze the page size for this visit so a resize never skips records between pages.
    const height = window.innerHeight || 900
    return Math.max(4, Math.min(max, Math.floor((height - reserved) / rowHeight)))
  }
  function start(target, count = 5, cols = 0) {
    if (!target) return
    target.setAttribute('aria-busy', 'true')
    if (target.childElementCount) return
    const fragment = document.createDocumentFragment()
    for (let i = 0; i < count; i++) {
      const row = document.createElement(cols ? 'tr' : target.tagName === 'UL' ? 'li' : 'div')
      row.className = 'admin-loading-row'
      row.setAttribute('aria-hidden', 'true')
      for (let j = 0; j < (cols || 2); j++) {
        const slot = cols ? row.insertCell() : row
        const line = document.createElement('span')
        line.className = 'admin-skeleton'
        slot.append(line)
      }
      fragment.append(row)
    }
    target.append(fragment)
  }
  function finish(target) {
    if (!target) return
    target.removeAttribute('aria-busy')
    target.querySelectorAll(':scope > .admin-loading-row').forEach(node => node.remove())
  }
  return Object.freeze({ start, finish, rows })
})();

(() => {
  const main = document.querySelector('main[data-admin-page]')
  if (!main || main.closest('.admin-frame')) return

  const page = main.dataset.adminPage || 'home'
  const title = main.dataset.adminTitle || main.querySelector('h1')?.textContent || '관리자'
  const icon = (name, extra = '') => `<svg class="admin-icon ${extra}" aria-hidden="true"><use href="#admin-icon-${name}"/></svg>`
  const nav = (key, href, name, iconName, meta = '') => `<a class="admin-nav-link${page === key ? ' is-current' : ''}" href="${href}" aria-label="${name}" title="${name}"${page === key ? ' aria-current="page"' : ''}>${icon(iconName)}<span class="admin-nav-label">${name}</span>${meta ? `<span class="admin-nav-meta">${meta}</span>` : ''}</a>`
  const frame = document.createElement('div')
  frame.id = 'dashboard-shell'
  frame.className = 'admin-frame'
  frame.hidden = main.hidden
  frame.innerHTML = `
    <svg class="admin-icon-sprite" aria-hidden="true">
      <symbol id="admin-icon-map-pin" viewBox="0 0 24 24"><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/></symbol>
      <symbol id="admin-icon-dashboard" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></symbol>
      <symbol id="admin-icon-inbox" viewBox="0 0 24 24"><path d="M4 4h16l2 12v4H2v-4L4 4Z"/><path d="M2 16h5l2 2h6l2-2h5"/></symbol>
      <symbol id="admin-icon-map" viewBox="0 0 24 24"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z"/><path d="M9 3v15M15 6v15"/><circle cx="15" cy="10" r="2"/></symbol>
      <symbol id="admin-icon-scan" viewBox="0 0 24 24"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/></symbol>
      <symbol id="admin-icon-language" viewBox="0 0 24 24"><path d="M2 5h12M8 2v3m3 0c-1 5-4 8-8 11m2-8c1 2 3 5 6 6m1 8 5-13 5 13m-8.5-4h7"/></symbol>
      <symbol id="admin-icon-compare" viewBox="0 0 24 24"><path d="M4 7h13M14 4l3 3-3 3M20 17H7M10 14l-3 3 3 3"/></symbol>
      <symbol id="admin-icon-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol>
      <symbol id="admin-icon-activity" viewBox="0 0 24 24"><path d="M3 12h4l2-7 4 14 2-7h6"/></symbol>
      <symbol id="admin-icon-users" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></symbol>
      <symbol id="admin-icon-shield" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></symbol>
      <symbol id="admin-icon-history" viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/></symbol>
      <symbol id="admin-icon-grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></symbol>
      <symbol id="admin-icon-bell" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></symbol>
      <symbol id="admin-icon-megaphone" viewBox="0 0 24 24"><path d="M3 9h5l12-5v16L8 15H3zM8 9v6m-3 0 1 6h4l-1-5"/></symbol>
      <symbol id="admin-icon-cloud" viewBox="0 0 24 24"><path d="M17.5 19H7a5 5 0 1 1 1-9.9A7 7 0 0 1 21 12.5 4.5 4.5 0 0 1 17.5 19Z"/></symbol>
      <symbol id="admin-icon-chart" viewBox="0 0 24 24"><path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 5-6"/><circle cx="7" cy="15" r="1"/><circle cx="11" cy="11" r="1"/><circle cx="14" cy="13" r="1"/><circle cx="19" cy="7" r="1"/></symbol>
      <symbol id="admin-icon-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></symbol>
      <symbol id="admin-icon-refresh" viewBox="0 0 24 24"><path d="M20 7h-5V2M4 17h5v5"/><path d="M5.1 9A8 8 0 0 1 18.4 5.6L20 7M4 17l1.6 1.4A8 8 0 0 0 18.9 15"/></symbol>
    </svg>
    <aside class="admin-sidebar" aria-label="관리자 메뉴">
      <a class="admin-brand" href="/" aria-label="급똥 관리자 운영 홈"><strong>급똥</strong><small>WORKSPACE</small></a>
      <nav class="admin-nav" aria-label="업무별 탐색">
        <div class="admin-nav-group">${nav('home','/','운영 홈','dashboard')}</div>
        <div class="admin-nav-group"><p>데이터 관리</p>${nav('reports','/reports.html','제보 검토','inbox')}${nav('toilets','/toilets.html','화장실 데이터','map')}${nav('public-data-changes','/public-data-changes.html','공공데이터 변경 검토','compare')}${nav('translation-review','/translation-review.html','시설 번역 검토','language')}${nav('opening-hours','/opening-hours.html','개방시간 검토','clock')}${nav('quality','/data-quality.html','중복 좌표 품질 관리','scan')}${nav('regions','/regions.html','행정구역 검토','map')}</div>
        <div class="admin-nav-group"><p>서비스 운영</p>${nav('operations','/operations.html','수집·서비스 상태','activity')}${nav('analytics','/service-analytics.html','서비스 이용 분석','chart')}${nav('announcements','/announcements.html','공지사항','megaphone')}${nav('members','/members.html','회원 관리','users')}${nav('permissions','/permissions.html','권한 관리','shield')}${nav('history','/batch-syncs.html','배치 실행 이력','history')}</div>
        <div class="admin-nav-group"><p>워크스페이스</p>${nav('features','/features.html','전체 기능','grid')}${nav('cloudflare','/cloudflare.html','Cloudflare','cloud')}${nav('api-usage','/api-usage.html','API 사용량','chart')}${nav('notifications','/notifications.html','알림 센터','bell','준비 중')}</div>
      </nav>
      <div class="admin-sidebar-footer"><span class="admin-avatar">운</span><span><strong>관리자</strong><small>운영 워크스페이스</small></span></div>
    </aside>
    <div class="admin-workspace">
      <header class="admin-topbar">
        <div class="admin-breadcrumb"><span>워크스페이스</span><i>/</i><strong>${title}</strong></div>
        <div class="admin-topbar-actions"><div class="admin-search-wrap"><label class="admin-search">${icon('search')}<input type="search" placeholder="메뉴·기능 검색" aria-label="관리자 메뉴 검색" autocomplete="off" /></label><div class="admin-search-results" hidden></div></div><a class="admin-notification" href="/notifications.html" aria-label="알림 센터">${icon('bell')}</a><button id="refresh" class="admin-refresh" type="button">${icon('refresh')}새로고침</button></div>
      </header>
    </div>`

  frame.querySelector('a[href="/data-quality.html"]')?.insertAdjacentHTML('afterend', nav('duplicate-names','/duplicate-names.html','중복 이름 품질 관리','scan'))
  main.parentNode.insertBefore(frame, main)
  frame.querySelector('.admin-workspace').append(main)
  // Authentication owns frame visibility; the shell only owns layout and navigation.

  const input = frame.querySelector('.admin-search input')
  const results = frame.querySelector('.admin-search-results')
  const links = [...frame.querySelectorAll('.admin-nav-link[href]')]
  const close = () => { results.hidden = true; results.replaceChildren() }
  input.addEventListener('input', () => {
    const query = input.value.trim().toLocaleLowerCase('ko-KR')
    if (!query) return close()
    const matches = links.filter((link) => link.textContent.toLocaleLowerCase('ko-KR').includes(query)).slice(0, 7)
    results.replaceChildren(...(matches.length ? matches.map((link) => {
      const result = document.createElement('a')
      result.href = link.href
      result.textContent = link.textContent.trim()
      return result
    }) : [Object.assign(document.createElement('span'), { textContent: '일치하는 메뉴가 없습니다.' })]))
    results.hidden = false
  })
  input.addEventListener('keydown', (event) => { if (event.key === 'Escape') { input.value = ''; close() } })
  document.addEventListener('pointerdown', (event) => { if (!event.target.closest('.admin-search-wrap')) close() })
})();

(() => {
  const frame = document.querySelector('.admin-frame')
  let main = document.querySelector('main[data-admin-page]')
  if (!frame || !main || window.AdminNavigation) return
  frame.dataset.adminNavigation = 'initializing'
  const bar = frame.querySelector('.admin-topbar')
  if (bar && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
      if (bar.offsetHeight) frame.style.setProperty('--admin-bar-height', bar.offsetHeight + 'px')
    }).observe(bar)
  }

  const pageCache = new Map()
  const sharedStyles = new Set(['admin-auth.css', 'dashboard.css', 'admin-shell.css', 'admin-session.css', 'brand.css', 'admin-responsive.css'])
  const routeStyles = new Map()
  const rootRoute = String.fromCharCode(47)
  const routeNames = new Set([rootRoute, '/toilets', '/reports', '/public-data-changes', '/opening-hours', '/data-quality', '/regions', '/operations', '/service-analytics', '/members', '/permissions', '/batch-syncs', '/features', '/cloudflare', '/notifications'])
  let navigationSequence = 0
  let mounting = null
  let pendingHref = null
  let renderedHref = location.href
  // Page scripts may adjust their tab or filter URL with replaceState.
  const rememberLocation = () => { renderedHref = location.href }
  document.addEventListener('click', () => queueMicrotask(rememberLocation))
  document.addEventListener('change', () => queueMicrotask(rememberLocation))
  routeNames.add('/duplicate-names')
  routeNames.add('/translation-review')
  routeNames.add('/api-usage')
  routeNames.add('/announcements')

  const normalizedRoute = (pathname) => {
    const withoutPreview = pathname.replace(/^\/preview(?=\/|$)/, '') || rootRoute
    const withoutDocument = withoutPreview.replace(/\/index\.html$/, rootRoute).replace(/\.html$/, '')
    return withoutDocument.length > 1 ? withoutDocument.replace(/\/$/, '') : rootRoute
  }
  const routeUrl = (value) => new URL(value, window.location.href)
  const isInternalRoute = (url) => url.origin === window.location.origin && routeNames.has(normalizedRoute(url.pathname))
  const routeKey = (url) => `${url.origin}${url.pathname}`
  const assetName = (pathname) => pathname.slice(pathname.lastIndexOf(rootRoute) + 1)

  const routeError = document.createElement('div')
  routeError.className = 'admin-route-error'
  routeError.setAttribute('role', 'alert')
  routeError.hidden = true
  bar.append(routeError)
  let errorTimer

  const ensureIconAliases = () => {
    const sprite = frame.querySelector('.admin-icon-sprite')
    if (!sprite) return
    const aliases = [
      ['admin-icon-map-pin', 'icon-map-pin'], ['admin-icon-dashboard', 'icon-layout-dashboard'],
      ['admin-icon-inbox', 'icon-inbox'], ['admin-icon-map', 'icon-map-pinned'],
      ['admin-icon-scan', 'icon-scan-line'], ['admin-icon-compare', 'icon-compare'], ['admin-icon-clock', 'icon-clock'], ['admin-icon-activity', 'icon-activity'],
      ['admin-icon-users', 'icon-users'], ['admin-icon-shield', 'icon-shield'],
      ['admin-icon-megaphone', 'icon-megaphone'],
      ['admin-icon-history', 'icon-history'], ['admin-icon-grid', 'icon-layout-grid'],
      ['admin-icon-bell', 'icon-bell'], ['admin-icon-cloud', 'icon-cloud'], ['admin-icon-chart', 'icon-chart'],
      ['admin-icon-language', 'icon-language'],
      ['admin-icon-search', 'icon-search'], ['admin-icon-refresh', 'icon-refresh']
    ]
    for (const [adminId, homeId] of aliases) {
      const source = document.getElementById(adminId) || document.getElementById(homeId)
      if (!source) continue
      for (const targetId of [adminId, homeId]) {
        if (document.getElementById(targetId)) continue
        const clone = source.cloneNode(true)
        clone.id = targetId
        sprite.append(clone)
      }
    }
  }

  const pageDocument = async (url) => {
    const key = routeKey(url)
    if (!pageCache.has(key)) {
      pageCache.set(key, fetch(key, { credentials: 'same-origin' }).then(async (response) => {
        if (!response.ok) throw new Error(`관리자 화면을 불러오지 못했습니다. (${response.status})`)
        return new DOMParser().parseFromString(await response.text(), 'text/html')
      }).catch((error) => { pageCache.delete(key); throw error }))
    }
    return pageCache.get(key)
  }

  // Keep a single sheet per route asset. Staging must not restyle the current page,
  // even when a slow previous navigation finishes after a newer click.
  const pageStyles = (doc, baseUrl) => [...doc.querySelectorAll('link[rel="stylesheet"][href]')]
    .map(link => ({ link, url: new URL(link.getAttribute('href'), baseUrl) }))
    .filter(({url}) => url.origin === location.origin && !sharedStyles.has(assetName(url.pathname)))

  const loadRouteStyles = async (nextDocument, destination) => {
    const required = new Set(pageStyles(nextDocument, destination).map(({url}) => url.href))
    await Promise.all([...required].map(href => {
      if (routeStyles.has(href)) return routeStyles.get(href).ready
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.media = 'not all'
      link.href = href
      const ready = new Promise((resolve, reject) => {
        link.onload = resolve
        link.onerror = () => {
          routeStyles.delete(href)
          link.remove()
          reject(new Error('화면 스타일을 불러오지 못했습니다.'))
        }
      })
      routeStyles.set(href, {link, ready})
      document.head.insertBefore(link, document.querySelector('link[href*="admin-responsive.css"]'))
      return ready
    }))
    return () => routeStyles.forEach(({link}, href) => {
      link.media = required.has(href) ? 'all' : 'not all'
    })
  }

  // Only explicitly marked page modules may run on navigation. CDN-injected
  // analytics and the shared shell belong to the initial document only.
  const pageScripts = (nextDocument, destination) => [...nextDocument.querySelectorAll('script[data-admin-route][src]')]
    .map(script => new URL(script.getAttribute('src'), destination))
    .filter(url => url.origin === location.origin)

  // Fragments give each visit a fresh module scope without changing the HTTP cache key.
  // Preload dependencies in parallel with the styles; preserve their execution order.
  const preparePageScripts = (doc, destination, sequence) => pageScripts(doc, destination).map(url => {
    url.hash = 'visit-' + sequence
    const link = document.createElement('link')
    link.rel = 'modulepreload'
    link.href = url.href
    return link
  })

  const preloadScript = link => new Promise((resolve, reject) => {
    if (!link.relList.supports('modulepreload')) { resolve(); return }
    link.onload = resolve
    link.onerror = () => reject(new Error('화면 기능을 불러오지 못했습니다.'))
    document.head.append(link)
  })

  const executePageScripts = async links => {
    for (const link of links) {
      const url = new URL(link.href)
      await new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.type = 'module'
        script.src = url.href
        script.onload = () => { script.remove(); resolve() }
        script.onerror = () => { script.remove(); reject(new Error(`${url.pathname} 기능을 불러오지 못했습니다.`)) }
        document.head.append(script)
      })
    }
  }

  const syncChrome = (destination, nextMain, nextDocument) => {
    document.title = nextDocument.title
    document.body.className = nextDocument.body.className
    const route = normalizedRoute(destination.pathname)
    frame.querySelectorAll('.admin-nav-link[href]').forEach((link) => {
      const current = normalizedRoute(new URL(link.href).pathname) === route
      link.classList.toggle('is-current', current)
      if (current) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    })
    const title = nextMain.dataset.adminTitle || nextMain.querySelector('h1')?.textContent || '관리자'
    const breadcrumb = frame.querySelector('.admin-breadcrumb strong')
    if (breadcrumb) breadcrumb.textContent = title
  }

  frame.querySelector('.admin-refresh')?.addEventListener('click', () => {
    if (main.dataset.adminPage === 'home' && typeof window.AdminHomeRefresh === 'function') {
      void window.AdminHomeRefresh()
      return
    }
    const pageRefresh = main.querySelector('[data-responsive-refresh], .members-tab-bar #members-refresh, [role="tabpanel"]:not(.admin-panel-inactive, [hidden]) button[id$="-refresh"]')
      || main.querySelector('button[id$="-refresh"], button[data-hm="refresh"]')
    if (pageRefresh) {
      if (!pageRefresh.disabled) pageRefresh.click()
      return
    }
    if (document.dispatchEvent(new CustomEvent('admin:will-route-change', { cancelable: true }))) window.location.reload()
  })

  const go = async (value, options = {}) => {
    const destination = routeUrl(value)
    if (!isInternalRoute(destination)) { window.location.assign(destination.href); return }
    // Do not interrupt a page midway through binding its ordered dependencies.
    if (mounting) {
      try { await mounting } catch { return } // The active visit owns its error recovery.
    }
    if (window.AdminAuth.getState().status !== 'authenticated') return
    if (!options.fromHistory && (destination.href === location.href || (options.menu &&
        !destination.search && !destination.hash && normalizedRoute(destination.pathname) === normalizedRoute(location.pathname)))) {
      if (pendingHref) {
        ++navigationSequence
        pendingHref = null
        main.inert = false
        frame.removeAttribute('aria-busy')
      }
      return
    }
    if (!options.fromHistory && destination.href === pendingHref) return
    const allowed = document.dispatchEvent(new CustomEvent('admin:will-route-change', {
      cancelable: true, detail: { url: destination.href }
    }))
    if (!allowed) {
      if (options.fromHistory) history.pushState({adminRoute:true}, '', renderedHref)
      return
    }
    const sequence = ++navigationSequence
    let preloads = []
    let committed = false
    pendingHref = destination.href
    routeError.hidden = true
    // Keep the old content visible without allowing edits after the leave guard.
    main.inert = true
    frame.setAttribute('aria-busy', 'true')
    try {
      const nextDocument = await pageDocument(destination)
      if (sequence !== navigationSequence) return
      const parsedMain = nextDocument.querySelector('main[data-admin-page]')
      if (!parsedMain) throw new Error('관리자 본문을 찾지 못했습니다.')
      preloads = preparePageScripts(nextDocument, destination, sequence)
      if (!preloads.length) throw new Error('화면 기능을 찾지 못했습니다.')
      const [activateStyles] = await Promise.all([loadRouteStyles(nextDocument, destination), ...preloads.map(preloadScript)])
      if (sequence !== navigationSequence || window.AdminAuth.getState().status !== 'authenticated') return
      const nextMain = document.importNode(parsedMain, true)
      document.dispatchEvent(new CustomEvent('admin:before-route-change'))
      if (!options.fromHistory) window.history.pushState({ adminRoute: true }, '', destination)
      committed = true
      activateStyles()
      main.replaceWith(nextMain)
      main = nextMain
      syncChrome(destination, nextMain, nextDocument)
      ensureIconAliases()
      window.scrollTo({ top: 0, behavior: 'instant' })
      rememberLocation()
      mounting = executePageScripts(preloads)
      await mounting
      document.dispatchEvent(new CustomEvent('admin:route-change', { detail: { url: destination.href } }))
    } catch (error) {
      if (sequence !== navigationSequence) return
      if (committed) { window.location.replace(destination.href); return }
      pageCache.delete(routeKey(destination))
      if (options.fromHistory) history.replaceState({adminRoute:true}, '', renderedHref)
      routeError.textContent = '화면을 불러오지 못했습니다. 다시 선택해 주세요.'
      routeError.hidden = false
      clearTimeout(errorTimer)
      errorTimer = setTimeout(() => { routeError.hidden = true }, 4000)
    } finally {
      for (const link of preloads) link.remove()
      if (sequence === navigationSequence) {
        mounting = null
        pendingHref = null
        main.inert = false
        frame.removeAttribute('aria-busy')
      }
    }
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const link = event.target.closest('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const destination = routeUrl(link.href)
    if (!isInternalRoute(destination)) return
    event.preventDefault()
    void go(destination, {menu: link.matches('.admin-nav-link')})
  })
  window.addEventListener('popstate', () => void go(window.location.href, { fromHistory: true }))

  const warm = (link) => {
    const destination = routeUrl(link.href)
    if (isInternalRoute(destination) && normalizedRoute(destination.pathname) !== normalizedRoute(location.pathname)) {
      void pageDocument(destination).catch(() => {})
    }
  }
  frame.addEventListener('pointerover', (event) => { const link = event.target.closest('a[href]'); if (link) warm(link) })
  frame.addEventListener('focusin', (event) => { const link = event.target.closest('a[href]'); if (link) warm(link) })

  pageStyles(document, location.href).forEach(({link, url}) => {
    routeStyles.set(url.href, {link, ready: Promise.resolve()})
  })
  ensureIconAliases()
  window.AdminNavigation = Object.freeze({ go })
  frame.dataset.adminNavigation = 'ready'
})()
