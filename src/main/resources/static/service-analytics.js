(() => {
  const root = document.getElementById('analytics-shell');
  if (!root) return;
  window.ServiceAnalyticsWorkspace?.dispose?.();
  let disposed = false;
  const alive = () => !disposed && root.isConnected;
  const $ = (id) => document.getElementById(id);
  const esc = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) =>
        ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[c],
    );
  const num = (value) =>
    new Intl.NumberFormat('ko-KR').format(Number(value || 0));
  const pct = (part, total) =>
    total ? `${((part / total) * 100).toFixed(1)}%` : '—';
  const time = (seconds) => {
    const s = Math.max(0, Math.round(seconds || 0));
    return s >= 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s}초`;
  };
  const dateTime = (value) =>
    value
      ? new Intl.DateTimeFormat('ko-KR', {
          timeZone: 'Asia/Seoul',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(new Date(value))
      : '—';
  const labels = {
    page: {
      '/': '지도 홈',
      '/toilet/:id': '화장실 상세',
      '/regions': '지역 탐색',
      '/regions/:sido/:district/toilet/:id': '지역별 화장실 상세',
      '/account': '내 페이지',
      '/policies/terms': '이용약관',
      '/policies/privacy': '개인정보 처리방침',
      '/policies/location': '위치정보 안내',
      '/policies/all': '전체 정책',
      '/other': '알 수 없는 경로',
    },
    source: {
      none: '직접 접속·확인 불가',
      unknown: '미확인',
      google: 'Google',
      naver: 'Naver',
      daum: 'Daum',
      bing: 'Bing',
      geupddong: '급똥 내부',
      kakao: 'Kakao',
      instagram: 'Instagram',
      facebook: 'Facebook',
      copy_link: '복사된 공유 링크',
      share_link: '공유 링크 · 대상 앱 미확인',
    },
    channel: {
      Direct: '직접 접속·확인 불가',
      Internal: '내부 이동',
      'Organic Search': '자연 검색',
      Referral: '외부 링크',
      'Organic Social': '소셜',
      'Paid Search': '유료 검색',
      'Paid Social': '유료 소셜',
      Email: '이메일',
      Offline: 'QR·오프라인',
      Campaign: '캠페인',
      Unassigned: '미분류',
    },
    client: { KAKAOTALK: '카카오톡 앱', LINE: 'LINE 앱', NAVER_APP: '네이버 앱', INSTAGRAM: 'Instagram 앱', FACEBOOK: 'Facebook 앱', GOOGLE_APP: 'Google 앱', ANDROID_WEBVIEW: 'Android 앱 내 브라우저', IOS_WEBVIEW: 'iOS 앱 내 브라우저·미확인', BROWSER: '일반 브라우저', AUTOMATION: '자동화 표시', UNKNOWN: '미확인·기록 없음' },
    evidence: { REQUEST_UA: '접속 요청에서 확인', LOG_UA: '기존 로그 대조로 보완', UNCLASSIFIED: '미분류·기록 없음' },
    entry: { UTM: '공유·홍보 링크 표시', REFERRER: '이전 사이트 전달', INTERNAL: '서비스 내부 이동', NO_REFERRER: '이전 사이트 정보 없음', INVALID_REFERRER: '이전 사이트 정보 해석 실패', UNRECORDED: '과거 기록 · 사유 미수집' },
    navigation: { NAVIGATE: '일반 페이지 진입', RELOAD: '새로고침', HISTORY: '뒤로·앞으로 가기', PRERENDER: '미리 열린 화면', CONTINUATION: '열린 탭에서 세션 재시작', UNKNOWN: '진입 방식 미기록' },
    review: { BOT_SIGNAL: '기존 자동화 표시', LEGACY_OR_MIXED: '과거·혼합 기록 · 판단 보류', NO_PAGE_VIEW: '페이지 조회 기록 없음', OBSERVED_ACTIVITY: '기능 이용·화면 활성 기록', APP_CONTEXT: '앱 환경 확인 · 기능 이용 없음', REENTRY: '재진입 확인 · 기능 이용 없음', PASSIVE_SINGLE_VIEW: '출처 없는 단일 조회 · 활성 시간 없음', TIMED_SINGLE_VIEW: '출처 없는 단일 조회 · 활성 시간만 기록', OTHER_UNFLAGGED: '그 밖의 미확정 세션' },
    traffic: { BOT: 'BOT · 자동화 신호', UNFLAGGED: 'UNFLAGGED · 미탐지', LEGACY: 'LEGACY · 과거 미분류', MIXED: '혼합 기록' },
    unattributed: { true: '출처 미확인 방문만' },
    device: { mobile: '모바일', desktop: '데스크톱', tablet: '태블릿' },
    country: {
      KR: '대한민국',
      US: '미국',
      JP: '일본',
      CN: '중국',
      TW: '대만',
      HK: '홍콩',
      GB: '영국',
      DE: '독일',
      SG: '싱가포르',
      XX: '확인 불가',
    },
    screen: {
      notifications: '알림',
      account_home: '내 페이지',
      my_reports: '내 제보',
      my_reviews: '내 리뷰',
      account_settings: '계정 관리',
      review_list: '리뷰 목록',
      review_write: '리뷰 작성',
      not_found: '찾을 수 없는 화면',
    },
    event: {
      page_view: '페이지 조회',
      session_start: '세션 시작',
      engagement: '체류 시간 기록',
      screen_view: '화면 열기',
      scroll_depth: '스크롤 도달',
      toilet_search: '장소 검색',
      nearby_search: '주변 검색',
      search_result_select: '검색 결과 선택',
      toilet_marker_select: '지도 마커 선택',
      toilet_detail_open: '화장실 상세 열기',
      directions_click: '길찾기 선택',
      report_start: '제보 시작',
      report_submit: '제보 제출',
      login_result: '로그인 결과',
      review_submit: '리뷰 제출',
    },
  };
  const acquisitionApps = new Set(['KAKAOTALK', 'LINE', 'NAVER_APP', 'INSTAGRAM', 'FACEBOOK', 'GOOGLE_APP', 'ANDROID_WEBVIEW', 'IOS_WEBVIEW']);
  const label = (type, key) => {
    if (type === 'landing') return `첫 화면: ${labels.page[key] || key}`;
    if ((type === 'source' || type === 'channel') && key?.startsWith('unattributed:')) {
      const client = key.slice('unattributed:'.length);
      if (acquisitionApps.has(client)) return `${labels.client[client]} · 출처 미확인`;
    }
    return labels[type]?.[key] || key || '값 없음';
  };
  const specs = {
    page: ['페이지', 'views', '조회'],
    screen: ['앱 안의 화면', 'events', '열기'],
    channel: ['유입 채널', 'sessions', '첫 유입 세션'],
    source: ['유입 소스', 'sessions', '첫 유입 세션'],
    client: ['접속 환경', 'sessions', '첫 유입 세션'],
    evidence: ['접속 환경 확인 근거', 'sessions', '첫 유입 세션'],
    entry: ['유입 출처 확인 근거', 'sessions', '첫 유입 세션'],
    navigation: ['첫 진입 방식', 'sessions', '첫 유입 세션'],
    event: ['이용 행동', 'events', '발생'],
    device: ['기기', 'visitors', '일별 방문자 합계'],
    os: ['운영체제', 'visitors', '일별 방문자 합계'],
    browser: ['브라우저', 'visitors', '일별 방문자 합계'],
    country: ['접속 국가', 'visitors', '일별 방문자 합계'],
    city: ['접속 도시', 'visitors', '일별 방문자 합계'],
  };
  const initialParams = new URLSearchParams(window.location?.search || '');
  const initialTab = initialParams.get('tab');
  let openCollectionOnce = initialTab === 'quality';
  const views = ['overview','acquisition','content','behavior','audience','bots','popular','reviews'];
  const dimensions = {
    acquisition: [['sources','유입 출처'], ['channel','유입 채널'], ['client','접속 앱·브라우저'],
      ['evidence','앱 확인 근거'], ['entry','출처 확인 근거'], ['navigation','진입 방식'], ['clues','방문 유형 상세']],
    audience: ['device','os','browser','country','city'].map(type => [type,specs[type][0]]),
    content: [['page','페이지'],['screen','화면']],
  };
  const state = {
    range: '7d',
    from: '',
    to: '',
    tab: views.includes(initialTab) ? initialTab : 'overview',
    detail: {acquisition:'sources', audience:'device', content:'page'},
    filters: {},
    tables: {},
    report: null,
    request: 0,
    controller: null,
    back: null,
    lowerMetric: 'views',
    busy: false,
    realtime: null,
    realtimeController: null,
    realtimePending: false,
    realtimeExcludeBots: true,
    successfulQuery: null,
    loadedViews: new Set(),
    reportQuery: null,
    excludeBots: true,
  };
  const initialDimension = initialParams.get('dimension');
  if (dimensions[state.tab]?.some(([id]) => id === initialDimension))
    state.detail[state.tab] = initialDimension;
  let activePoint = null;
  let touchPoint = null;
  let touchInput = false;
  function delta(current, previous) {
    if (previous == null) return '비교 없음';
    if (!previous) return current ? '이전 기록 0' : '변화 없음';
    const d = ((current - previous) / previous) * 100;
    return `${d > 0 ? '+' : ''}${d.toFixed(1)}%`;
  }
  function fallback(type, key) {
    return (type === 'page' && key === '/other') ||
      (['source', 'channel'].includes(type) && key?.startsWith('unattributed:')) ||
      (type === 'source' && ['none', 'unknown'].includes(key)) ||
      (type === 'channel' && ['Direct', 'Unassigned'].includes(key)) ||
      (type === 'country' && key === 'XX')
      ? 1
      : 0;
  }
  function canCompareTraffic(type) {
    const report = state.report;
    const previous = report.previousDimensions?.[type];
    return report.comparisonAvailable && !report.quality?.rowsTruncated && previous?.length < 500 &&
      previous.some(row => row.metrics.sessions > 0);
  }
  function tableRows(type, includeLost = false) {
    const pref = state.tables[type] || { search: '', sort: 'metric', page: 0 },
      metric = specs[type][1],
      prior = new Map(
        (state.report.previousDimensions[type] || []).map((r) => [
          r.key,
          r.metrics,
        ]),
      );
    const current = state.report.dimensions[type] || [];
    const rows = [...current];
    // A disappeared source has no row this period. Compare only complete periods,
    // and keep these visual comparison rows out of the current-period CSV.
    if (includeLost && ['channel','source'].includes(type) && canCompareTraffic(type)) {
      const present = new Set(current.map(row => row.key));
      for (const [key, metrics] of prior) {
        if (metrics.sessions && !present.has(key))
          rows.push({key, missing:true, metrics:{sessions:0, visitors:0, engagementSeconds:0}});
      }
    }
    return rows
      .filter((r) =>
        `${label(type, r.key)} ${r.key}`
          .toLowerCase()
          .includes(pref.search.toLowerCase()),
      )
      .map((r) => ({
        ...r,
        previous: state.report.comparisonAvailable
          ? prior.get(r.key)?.[metric] || 0
          : null,
      }))
      .sort((a, b) => {
        if (metric !== 'sessions' && fallback(type, a.key) !== fallback(type, b.key))
          return fallback(type, a.key) - fallback(type, b.key);
        if (pref.sort === 'name')
          return label(type, a.key).localeCompare(label(type, b.key), 'ko');
        if (pref.sort === 'change')
          return (
            b.metrics[metric] -
            (b.previous || 0) -
            (a.metrics[metric] - (a.previous || 0))
          );
        if (pref.sort === 'visitors')
          return b.metrics.visitors - a.metrics.visitors;
        return (
          b.metrics[metric] - a.metrics[metric] || a.key.localeCompare(b.key)
        );
      });
  }
  function panel(title, content, note = '') {
    return `<article class="analytics-panel"><header><h2>${esc(title)}</h2>${note ? `<span>${esc(note)}</span>` : ''}</header>${content}</article>`;
  }
  function table(type) {
    const [title, metric, unit] = specs[type],
      pref = state.tables[type] || { search: '', sort: 'metric', page: 0 },
      rows = tableRows(type, true),
      page = Math.min(pref.page, Math.max(0, Math.ceil(rows.length / 15) - 1)),
      part = rows.slice(page * 15, page * 15 + 15);
    const total = (state.report.dimensions[type] || []).reduce(
        (s, r) => s + r.metrics[metric],
        0,
      ),
      filterable =
        ['page', 'source', 'channel', 'device', 'country', 'client', 'evidence', 'entry', 'navigation', 'browser', 'os'].includes(type) &&
        state.report.detailed,
      detail = type === 'event';
    const incoming = state.tab === 'acquisition';
    const comparable = incoming && canCompareTraffic(type);
    function currentValue(row) {
      const value = num(row.metrics[metric]);
      if (comparable && !row.previous && row.metrics[metric])
        return `<strong class="traffic-diff up" title="이전 기간 0세션">${value}</strong>`;
      return `<strong>${value}</strong>`;
    }
    function changeCell(row) {
      if (!incoming) return delta(row.metrics[metric], row.previous);
      const now = row.metrics[metric];
      if (row.previous == null || !comparable) return '—';
      const diff = now - row.previous;
      const text = diff ? (diff > 0 ? '↑ ' : '↓ ') + num(Math.abs(diff)) : '변화 없음';
      return `<span class="traffic-diff ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}" title="이전 ${num(row.previous)}세션 · ${delta(now,row.previous)}">${text}</span>`;
    }
    const priorOnly = part.some(r => r.missing);
    const heading = incoming ? acquisitionPicker() : `<h2>${esc(title)}</h2>`;
    return `<article class="analytics-panel analytics-detail-table" data-table="${type}"><header>${heading}<span>${num(rows.length)}개${filterable && !incoming ? ' · 항목을 선택해 필터 적용' : ''}</span></header><div class="analytics-table-controls"><input aria-label="${esc(title)} 검색" data-search="${type}" type="search" placeholder="항목 찾기" value="${esc(pref.search)}"><select aria-label="${esc(title)} 정렬" data-sort="${type}">${[
      ['metric', metric === 'visitors' ? '방문자 많은 순' : `${unit} 많은 순`],
      ...(metric === 'visitors' ? [] : [['visitors', '방문자 많은 순']]),
      ['change', '증가 건수 순'],
      ['name', '이름순'],
    ]
      .map(
        ([v, t]) =>
          `<option value="${v}" ${pref.sort === v ? 'selected' : ''}>${t}</option>`,
      )
      .join(
        '',
      )}</select></div><div class="analytics-table-wrap"><table><thead><tr><th>항목</th><th>${unit}</th><th>비중</th><th>${incoming ? '세션 증감' : '이전 대비'}</th>${metric === 'visitors' ? '' : '<th>일별 방문자 합계</th>'}${detail ? '<th>성공 / 실패</th>' : '<th>평균 체류</th>'}</tr></thead><tbody>${part.map((r) => `<tr${incoming ? ` data-kind="${routeKind(type, r.key)}"` : ''}><td${type === 'page' ? ` title="${esc(r.key)}"` : ''}>${incoming ? trafficIcon(routeKind(type, r.key)) : ''}${filterable && !r.missing ? `<button type="button" class="analytics-link" data-filter="${type}" data-value="${esc(r.key)}">${esc(label(type, r.key))}</button>` : `<strong>${esc(label(type, r.key))}</strong>`}</td><td>${currentValue(r)}</td><td><span class="analytics-share" style="--share:${total ? pct(r.metrics[metric], total) : '0%'}">${pct(r.metrics[metric], total)}</span></td><td>${changeCell(r)}</td>${metric === 'visitors' ? '' : `<td>${num(r.metrics.visitors)}</td>`}<td>${detail ? (state.report.detailed ? `${num(r.metrics.successes)} / ${num(r.metrics.failures)}${r.metrics.unspecified ? `<small>미기록 ${num(r.metrics.unspecified)}</small>` : ''}` : '—') : !r.metrics.visitors ? '—' : time(r.metrics.engagementSeconds / r.metrics.visitors)}</td></tr>`).join('') || `<tr><td colspan="${metric === 'visitors' ? 5 : 6}">조건에 해당하는 기록이 없습니다.</td></tr>`}</tbody></table></div><footer class="analytics-table-footer"><span>${priorOnly ? '이전에만 유입된 항목은 0세션으로 표시' : detail ? '성공·실패는 결과가 기록된 행동만 집계' : metric === 'visitors' ? '항목별 일별 방문자 합계 기준' : `표시 가능한 ${unit} 합계 기준`}</span><div><button data-page="${type}" data-value="${page - 1}" ${page === 0 ? 'disabled' : ''}>이전</button><span>${page + 1} / ${Math.max(1, Math.ceil(rows.length / 15))}</span><button data-page="${type}" data-value="${page + 1}" ${(page + 1) * 15 >= rows.length ? 'disabled' : ''}>다음</button></div></footer></article>`;
  }
  function chart(metric, title, unit) {
    return `<div class="analytics-single-chart" data-metric="${metric}"><h3>${title} <small>${unit}</small></h3><svg data-label="${title}" data-unit="${unit}" aria-label="${title} 추이. 가리키거나 터치하면 수치를 확인할 수 있습니다."></svg></div>`;
  }
  // Match the viewBox to the plot so narrow or short cards don't scale down the labels.
  function drawChart(svg, w, h) {
    if (!alive() || !svg.isConnected || w < 100 || h < 60 || !state.report) return;
    const metric = svg.parentElement.dataset.metric,
      title = svg.dataset.label,
      unit = svg.dataset.unit,
      rows = state.report.trend,
      previous = state.report.previousTrend || [],
      left = 54,
      right = 24,
      top = 15,
      bottom = 28;
    const maximum = Math.max(
        2,
        ...rows.map((p) => p.metrics?.[metric] || 0),
        ...previous.map((p) => p.metrics?.[metric] || 0),
      ),
      step = Math.pow(10, Math.floor(Math.log10(maximum))),
      max = Math.ceil(maximum / (step * 2)) * step * 2;
    const x = (i) =>
        left +
        (w - left - right) * (rows.length === 1 ? 0.5 : i / (rows.length - 1)),
      y = (v) => top + (h - top - bottom) * (1 - v / max);
    const path = (data) => {
      let started = false;
      return data
        .map((p, i) => {
          if (!p.metrics) {
            started = false;
            return '';
          }
          const value = `${started ? 'L' : 'M'}${x(i)},${y(p.metrics[metric])}`;
          started = true;
          return value;
        })
        .join(' ');
    };
    const grid = [0, 0.5, 1]
        .map(
          (p) =>
            `<line x1="${left}" y1="${y(max * p)}" x2="${w - right}" y2="${y(max * p)}" class="analytics-grid"/><text x="${left - 9}" y="${y(max * p) + 4}" text-anchor="end">${num(Math.round(max * p))}</text>`,
        )
        .join(''),
      stepLabel = Math.max(1, Math.ceil(rows.length / Math.max(3, Math.floor((w - left - right) / 90))));
    const points = rows.map((p, i) => {
      // Adjacent hit regions meet at midpoints: no dead gaps between data points.
      const start = i ? (x(i - 1) + x(i)) / 2 : left - 8;
      const end = i < rows.length - 1 ? (x(i) + x(i + 1)) / 2 : w - right + 8;
      const tick = i === rows.length - 1 || (i % stepLabel === 0 && x(rows.length - 1) - x(i) >= 45)
        ? `<text x="${x(i)}" y="${h - 5}" text-anchor="middle">${esc(state.report.hourly ? p.key : p.key.slice(5).replace('-', '.'))}</text>` : '';
      if (!p.metrics) return tick;
      return `${tick}<circle data-dot="${i}" cx="${x(i)}" cy="${y(p.metrics[metric])}" r="3"/><rect data-point="${i}" data-day="${esc(p.key)}" x="${start}" y="${top}" width="${end - start}" height="${h - top - bottom}" fill="transparent" tabindex="0" role="button" aria-label="${esc(p.key)} ${title} ${num(p.metrics[metric])}${unit}${state.report.hourly ? '' : ' · 날짜 상세 보기'}"/>`;
    }).join('');
    const viewBox = '0 0 ' + w + ' ' + h;
    if (svg.getAttribute('viewBox') === viewBox) return;
    svg.setAttribute('viewBox', viewBox);
    svg.innerHTML = `${grid}${previous.length ? `<path class="analytics-previous" d="${path(previous)}"/>` : ''}<path class="analytics-line" d="${path(rows)}"/>${points}`;
  }
  const chartSize = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      drawChart(target, Math.round(contentRect.width), Math.round(contentRect.height));
    }
  });
  function liveMarkup() {
    const live = state.realtime?.data;
    if (state.realtimePending && !live)
      return '<div class="analytics-skeleton" role="status">최근 30분 집계 불러오는 중<span class="admin-skeleton" aria-hidden="true"></span></div>';
    if (!live || state.realtimeExcludeBots !== (state.report?.botFilter?.excludeBots !== false))
      return '<p class="analytics-empty">최근 30분 집계를 가져올 수 없습니다.</p>';
    return `<div class="analytics-live"><strong>${num(live.activeUsers)}<small>추정 방문자</small></strong><strong>${num(live.views)}<small>페이지뷰</small></strong><strong>${num(live.keyEvents)}<small>주요 행동</small></strong></div>
      <p>전체 서비스 · ${state.realtimeExcludeBots ? '봇 제외' : '봇 포함'} · ${dateTime(state.realtime.fetchedAt)}${state.realtimePending ? ' 갱신 중' : ' 기준'}</p>`;
  }
  // Live data ignores the date and acquisition filters. It must not block the report.
  async function loadRealtime() {
    state.realtimeController?.abort();
    const controller = state.realtimeController = new AbortController();
    const excludeBots = state.excludeBots;
    if (excludeBots !== state.realtimeExcludeBots) state.realtime = null;
    state.realtimeExcludeBots = excludeBots;
    state.realtimePending = true;
    const timeout = setTimeout(() => controller.abort(), 12000);
    let result = null;
    try {
      const response = await fetch(`/api/admin/v1/service-analytics/realtime?excludeBots=${excludeBots}`, {
        credentials: 'include', signal: controller.signal,
      });
      if (response.ok) result = await response.json();
    } catch { /* Failure only affects this panel. */ }
    finally { clearTimeout(timeout); }
    if (controller !== state.realtimeController || !alive()) return;
    state.realtime = result?.available ? result : null;
    state.realtimePending = false;
    const node = $('analytics-realtime');
    if (node && state.tab === 'overview') node.innerHTML = liveMarkup();
  }

  // Icons describe the recorded category only. A referring site is not proof of a channel.
  const trafficIcons = {
    search: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
    link: 'M10 14l4-4m-5 0-2 0a5 5 0 0 0 0 10h2a5 5 0 0 0 5-5m1-1h2a5 5 0 1 0 0-10h-2a5 5 0 0 0-5 5',
    share: 'M20 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm11 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM9 10l5-3m-5 7 5 3',
    campaign: 'M4 8h5l11-5v16L9 14H4Zm2 6 2 6h3l-1-5M9 8v6',
    internal: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
    unknown: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM9 9a3 3 0 1 1 4 3q-1 .6-1 2m0 3v.1',
    site: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3q-8 9 0 18 8-9 0-18Z',
    app: 'M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm4 16h2',
    active: 'M3 12h5l3-9 4 17 2-8h4',
    timed: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    single: 'M5 3h10l4 4v14H5ZM9 11h6m-6 4h4',
    back: 'M3 10a9 9 0 1 1 2 8M3 4v6h6',
    bot: 'M5 7h14v12H5ZM9 12v2m6-2v2M12 7V3m-1 0h2M2 11v4m20-4v4',
    other: 'M4 6h16M4 12h16M4 18h16',
  };
  const channelIcons = new Map([
    ['Organic Search','search'], ['Paid Search','campaign'], ['Referral','link'],
    ['Organic Social','share'], ['Paid Social','campaign'], ['Internal','internal'],
    ['Campaign','campaign'], ['Email','campaign'], ['Offline','campaign'],
  ]);
  const reviewIcons = {
    PASSIVE_SINGLE_VIEW:'single', TIMED_SINGLE_VIEW:'timed', APP_CONTEXT:'app', REENTRY:'back',
    BOT_SIGNAL:'bot', OBSERVED_ACTIVITY:'active', NO_PAGE_VIEW:'unknown',
  };
  const sourceMarks = new Map([['naver','N'], ['google','G'], ['bing','b'], ['daum','D'], ['kakao','K']]);
  function trafficIcon(kind) {
    if (sourceMarks.has(kind)) return `<span class="traffic-icon traffic-letter" aria-hidden="true">${sourceMarks.get(kind)}</span>`;
    return `<svg class="traffic-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${trafficIcons[kind]}"/></svg>`;
  }
  function anonymousRoute(type, key) {
    return !key || key.startsWith('unattributed:') ||
      (type === 'source' ? ['none','unknown'].includes(key) : ['Direct','Unassigned'].includes(key));
  }
  function routeKind(type, key) {
    if (anonymousRoute(type,key)) return 'unknown';
    if (type === 'channel') return channelIcons.get(key) || 'other';
    if (type === 'client' || type === 'evidence') return 'app';
    if (type === 'navigation') return key === 'NAVIGATE' ? 'site' : 'back';
    if (type === 'entry') return key === 'REFERRER' ? 'link' : key === 'UTM' ? 'campaign' : key === 'INTERNAL' ? 'internal' : 'unknown';
    if (sourceMarks.has(key)) return key;
    if (key === 'geupddong') return 'internal';
    if (['copy_link','share_link'].includes(key)) return 'share';
    return 'site';
  }
  // Use the full returned distribution for both periods, including unattributed app visits.
  // Preserve the underlying keys on the filterable table and in the CSV.
  function trafficBreakdown(type, limit) {
    const report = state.report;
    function distribution(rows = []) {
      const byKey = new Map();
      let total = 0;
      for (const {key, metrics} of rows) {
        if (!(metrics.sessions > 0)) continue;
        const group = anonymousRoute(type,key) ? null : key;
        byKey.set(group, (byKey.get(group) || 0) + metrics.sessions);
        total += metrics.sessions;
      }
      return {byKey, total};
    }
    const current = distribution(report.dimensions[type]);
    const prior = distribution(report.previousDimensions?.[type]);
    const comparable = canCompareTraffic(type);
    const keys = new Set(current.byKey.keys());
    if (comparable && (!limit || current.total)) prior.byKey.forEach((_,key) => keys.add(key));
    const named = [...keys].filter(k => k !== null).sort((a,b) =>
      (current.byKey.get(b) || 0) - (current.byKey.get(a) || 0) || (prior.byKey.get(b) || 0) - (prior.byKey.get(a) || 0));
    const row = (key, title, count, previous, kind) => ({
      key, title, count, kind, previous:comparable ? previous : null,
      share:current.total ? count / current.total : null,
      change:comparable && current.total ? 100 * (count / current.total - previous / prior.total) : null,
    });
    const single = key => row(key, key === null ? '직접·출처 미확인' : label(type,key),
      current.byKey.get(key) || 0, prior.byKey.get(key) || 0, routeKind(type,key));
    const top = limit ? named.slice(0,limit) : named;
    const list = top.map(single);
    if (limit && named.length > top.length) {
      const rest = named.slice(top.length);
      const sum = period => rest.reduce((n,k) => n + (period.byKey.get(k) || 0), 0);
      list.push(row('', '기타 출처',sum(current),sum(prior),'other'));
    }
    if (keys.has(null)) list.push(single(null));
    if (!limit) list.sort((a,b) => b.count - a.count);
    return {list, comparable};
  }
  function trafficRow({title,kind,count,share,change,previous}, comparison, reviewKey) {
    const direction = Math.abs(change) < 0.05 ? 'flat' : change > 0 ? 'up' : 'down';
    const diff = change == null ? '—' : direction === 'flat' ? '0.0%p' :
      `${direction === 'up' ? '↑' : '↓'} ${Math.abs(change).toFixed(1)}%p`;
    const attrs = reviewKey ? `type="button" data-review-group="${esc(reviewKey)}"` : '';
    const tag = reviewKey ? 'button' : 'div';
    const tooltip = [title, previous != null ? `이전 ${num(previous)}세션` : '', `현재 ${num(count)}세션`].filter(Boolean).join(' · ');
    return `<${tag} ${attrs} class="traffic-row" data-kind="${kind}" title="${esc(tooltip)}">
      ${trafficIcon(kind)}<span class="traffic-name">${esc(title)}</span>
      <span class="traffic-count"><strong>${num(count)}</strong></span>
      <span class="traffic-rate">${share == null ? '—' : pct(share,1)}</span>
      ${comparison ? `<span class="traffic-diff ${direction}">${diff}</span>` : ''}
      <span class="traffic-bar" aria-hidden="true"><i style="width:${100 * share}%"></i></span>
    </${tag}>`;
  }
  function trafficList(rows, column, comparison, empty) {
    return `<div class="traffic-list ${comparison ? 'with-diff' : ''}">
      <div class="traffic-columns"><span>${column}</span><span>세션</span><span>비중</span>${comparison ? '<span title="이전 기간 대비 비중 차이입니다. 10%에서 15%가 되면 5%p 상승입니다.">비중 변화</span>' : ''}</div>
      <div class="traffic-items">${rows || `<p class="traffic-empty">${empty}</p>`}</div>
    </div>`;
  }
  function sourceOverview() {
    const {list,comparable} = trafficBreakdown('source',3);
    return `<article class="analytics-panel analytics-source-overview">
      <header><h2>유입 경로</h2><button type="button" class="analytics-link" data-tab="acquisition" data-traffic-overview>전체 보기 →</button></header>
      ${trafficList(list.map(row => trafficRow(row,comparable)).join(''),'출처',comparable,'유입 기록이 없습니다.')}
    </article>`;
  }

  function changeLine(list, comparable) {
    if (!comparable) return '<span>유입 채널과 방문 유형은 첫 유입 세션 기준입니다.</span>';
    const sorted = [...list].sort((a,b) => Math.abs(b.count-b.previous) - Math.abs(a.count-a.previous));
    const top = sorted[0];
    if (!top || top.count === top.previous) return '<span>이전 기간과 채널별 세션 수가 같습니다.</span>';
    const gain = top.count > top.previous;
    return `<span>세션 수 변화가 가장 큰 채널</span>
      <strong data-kind="${top.kind}">${trafficIcon(top.kind)}${esc(top.title)}</strong>
      <span>${num(top.previous)} → ${num(top.count)}세션</span>
      <b class="${gain?'up':'down'}">${gain?'↑':'↓'} ${num(Math.abs(top.count-top.previous))}세션</b>`;
  }
  function acquisitionView(selected) {
    const r = state.report;
    const review = r.entryClues?.review;
    if (selected === 'clues') {
      const group = review && state.tables.clues?.review;
      const count = review?.categories.find(c => c.key === group);
      return `<div class="traffic-context">
        <button type="button" class="analytics-link" data-dimension="sources">← 유입 경로</button>
        ${count ? `<strong data-kind="${reviewIcons[group] || 'other'}">${trafficIcon(reviewIcons[group] || 'other')}${esc(label('review',group))}</strong>
          <span>${num(count.sessions)}세션 · ${pct(count.sessions,review.totalSessions)}</span>` : '<span>방문 유형별 상세 기록</span>'}
      </div>${entryClues()}`;
    }
    const {list,comparable} = trafficBreakdown('channel');
    const groups = (review?.categories || []).filter(c => c.sessions > 0).sort((a,b) => b.sessions - a.sessions);
    const patterns = groups.map(c => trafficRow({
      title:clueTitles[c.key] || label('review',c.key), kind:reviewIcons[c.key] || 'other',
      count:c.sessions, share:review.totalSessions ? c.sessions / review.totalSessions : 0,
    },false,c.key)).join('');
    const type = selected === 'sources' ? 'source' : selected;
    const side = type === 'channel' ? 'source' : 'channel';
    const summary = side === 'source' ? trafficBreakdown('source') : {list,comparable};
    const headings = side === 'source' ? ['유입 출처','출처','sources'] : ['유입 채널','채널','channel'];
    return `<div class="traffic-context">${changeLine(list,comparable)}</div>
      <div class="analytics-two-column traffic-report">
        ${table(type)}
        <div class="traffic-side">
          <article class="analytics-panel" data-table="${side}">
            <header><h2>${headings[0]}</h2><button type="button" class="analytics-link" data-dimension="${headings[2]}">상세 보기 →</button></header>
            ${trafficList(summary.list.map(row=>trafficRow(row,summary.comparable)).join(''),headings[1],summary.comparable,'유입 기록이 없습니다.')}
          </article>
          <article class="analytics-panel">
            <header><h2>방문 유형</h2>${r.entryClues?.available ? '<button type="button" class="analytics-link" data-dimension="clues">상세 보기 →</button>' : ''}</header>
            ${trafficList(patterns,'관찰된 행동',false,review ? '방문 기록이 없습니다.' : r.detailed ? '방문 유형 합계를 제공하지 않는 기록입니다.' : '최근 35일의 상세 기록에서 확인할 수 있습니다.')}
          </article>
        </div>
      </div>`;
  }
  function acquisitionPicker() {
    return `<select id="analytics-traffic-picker" class="traffic-picker" aria-label="유입 내역 분류 기준">
      ${dimensions.acquisition.filter(([key])=>key!=='clues' && (state.report.detailed || ['sources','channel'].includes(key))).map(([key,title])=>
        `<option value="${key}" ${state.detail.acquisition===key?'selected':''}>${title}</option>`).join('')}
    </select>`;
  }
  function overview() {
    const r = state.report;
    const trend = panel(
      r.hourly ? '시간대별 방문 변화' : '일별 방문 변화',
      `<div class="analytics-chart-toolbar"><span><i class="analytics-solid"></i> 선택 기간 ${r.comparisonAvailable ? '<i class="analytics-dashed"></i> 이전 기간' : ''}</span><select id="analytics-lower-metric" aria-label="두 번째 그래프 지표">${[
        ['views', '페이지뷰'],
        ['sessions', '첫 유입 세션'],
        ['keyEvents', '주요 행동'],
      ]
        .map(
          ([v, t]) =>
            `<option value="${v}" ${state.lowerMetric === v ? 'selected' : ''}>${t}</option>`,
        )
        .join(
          '',
        )}</select></div>${chart('visitors', '추정 방문자', '명')}${chart(state.lowerMetric, { views: '페이지뷰', sessions: '첫 유입 세션', keyEvents: '주요 행동' }[state.lowerMetric], '건')}<div id="analytics-point-readout" class="analytics-point-readout" aria-live="polite">${r.hourly ? '시간을 가리키면 두 지표를 함께 확인합니다.' : '날짜를 선택하면 해당 날짜의 유입·페이지·행동을 자세히 봅니다.'}</div><details class="analytics-trend-data"><summary><span>표로 보기</span><span>그래프로 보기</span></summary><div class="analytics-table-wrap"><table><thead><tr><th>${r.hourly ? '시간' : '날짜'}</th><th>추정 방문자</th><th>조회</th><th>첫 유입 세션</th><th>주요 행동</th></tr></thead><tbody>${r.trend.map((p) => `<tr><td>${!r.hourly && p.metrics ? `<button class="analytics-link" data-day="${esc(p.key)}">${esc(p.key)}</button>` : esc(p.key)}</td>${['visitors', 'views', 'sessions', 'keyEvents'].map((k) => `<td>${p.metrics ? num(p.metrics[k]) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`,
    );
    const realtime = panel('최근 30분 방문', `<div id="analytics-realtime" aria-live="polite">${liveMarkup()}</div>`);
    return `<div class="analytics-main-grid">${trend}<div class="analytics-overview-side">${realtime}${sourceOverview()}</div></div><div id="analytics-chart-tooltip" class="analytics-chart-tooltip" role="tooltip" hidden></div>`;
  }
  function behavior() {
    const { flows } = state.report;
    const steps = flows.map(f => `
      <section><h3>${esc(f.name)}</h3>
        <ol class="analytics-flow">${f.steps.map((step, i) => `
          <li><span>${esc(step.name)}</span>
            <strong>${num(step.sessions)}<small>세션</small></strong>
            <div><i style="width:${f.steps[0].sessions ? (100 * step.sessions) / f.steps[0].sessions : 0}%"></i></div>
            <small>${i ? '직전 대비 ' + pct(step.sessions, f.steps[i-1].sessions) : '시작'}</small>
          </li>`).join('')}</ol>
      </section>`).join('');
    const overview = panel('이용 흐름', steps
      ? `<div class="analytics-flow-grid">${steps}</div><p>같은 세션에서 순서대로 진행한 행동입니다. 제보와 리뷰 완료는 성공 기록만 포함합니다.</p>`
      : '<p class="analytics-empty">이용 흐름은 최근 35일의 상세 기록이 있는 기간에 제공됩니다.</p>');
    return `<div class="analytics-two-column analytics-behavior">${overview}${table('event')}</div>`;
  }

  // Events are available only in detailed reports. Rollups use a zero placeholder.
  // The current hour/day and buckets before collection began are not completed observations.
  function blankBuckets(r) {
    if (!r.detailed || !r.cutoff) return [];
    const end = r.hourly ? r.cutoff.slice(0,13) : r.cutoff.slice(0,10);
    return r.trend.filter(p => {
      const start = r.hourly ? `${r.from}T${p.key.slice(0,2)}` : p.key;
      return start < end && p.metrics?.events === 0;
    }).map(p => p.key);
  }
  function renderCollection(r) {
    const q = r.quality;
    const minutes = at => at ? Math.floor((Date.parse(r.generatedAt) - Date.parse(at)) / 60000) : null;
    const relative = at => {
      const n = minutes(at);
      if (n == null || !Number.isFinite(n)) return '기록 없음';
      if (n < 0) return dateTime(at);
      return n < 1 ? '1분 이내' : n < 60 ? `${n}분 전` : dateTime(at);
    };
    const field = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;
    // Matches the daily summary freshness rule used by the service. It says
    // nothing about the health of the raw collector.
    const delayed = minutes(q.lastCalculatedAt) >= 15;
    const quietHours = Math.floor(minutes(q.lastEventAt) / 60);
    const blanks = blankBuckets(r);
    const filtered = Object.keys(r.filters || {}).length > 0;
    const fraction = q.unknownPageViews && r.current.views && q.unknownPageViews / r.current.views < 0.001
      ? '0.1% 미만' : pct(q.unknownPageViews, r.current.views);
    const status = !q.lastEventAt ? '최근 이벤트 확인 불가' : !q.lastCalculatedAt ? '일별 집계 대기' :
      delayed ? '일별 집계 지연' : quietHours >= 1 ? `마지막 이벤트 ${num(quietHours)}시간 전` :
      blanks.length && !filtered ? '기록 공백 확인' : '수집 확인';
    $('analytics-collection-label').textContent = status;
    $('analytics-collection').dataset.attention = String(status !== '수집 확인');
    const dayList = blanks.map(key => r.hourly ? `<span>${esc(key)}</span>` :
      `<button type="button" class="analytics-link" data-inspect-day="${esc(key)}">${esc(key.slice(5).replace('-','.'))}</button>`).join('');
    $('analytics-collection-report').innerHTML = `
      <h2>최근 수집 <small>전체 서비스 · 조회 시점 기준</small></h2>
      <dl>${field('마지막 이벤트',relative(q.lastEventAt))}
          ${field('일별 집계 갱신',relative(q.lastCalculatedAt))}</dl>
      ${quietHours >= 1 ? `<p>최근 ${num(quietHours)}시간 동안 기록된 이벤트가 없습니다. 같은 시간대의 서버 요청과 대조하세요.</p>` : ''}
      ${delayed ? '<p>일별 집계가 15분 이상 갱신되지 않았습니다. 집계 작업을 확인하세요.</p>' : ''}
      <h2>선택 기간 <small>${esc(r.from)} ~ ${esc(r.to)}</small></h2>
      ${r.detailed ? `<dl>
          ${field('경로 미분류',`${num(q.unknownPageViews)}건${q.unknownPageViews ? ` · 조회의 ${fraction}` : ''}`)}
          ${field('중복 세션 시작',`${num(q.duplicateStarts)}건`)}
        </dl>
        ${blanks.length ? `<p>${filtered?'필터 적용 후 ':''}이벤트가 없는 ${r.hourly?'시간대':'날짜'}입니다. 방문이 없었는지 수집이 끊겼는지는 서버 로그와 대조해야 합니다.</p>
          <div class="collection-days">${dayList}</div>` : ''}` :
        '<p>일별 합계만 남아 있어 수집 공백과 중복을 확인할 수 없습니다.</p>'}`;
    if (openCollectionOnce) {
      $('analytics-collection').open = true;
      openCollectionOnce = false;
      rememberTab();
    }
  }
  function clueCollection() { return state.report.entryClues?.review?.rows ?? state.report.entryClues?.rows ?? []; }
  function clueTruncated() { return state.report.entryClues?.review?.truncated ?? state.report.entryClues?.truncated ?? false; }
  function clueRows() {
    const search=(state.tables.clues?.search || '').toLowerCase();
    const review=state.report.entryClues?.review ? state.tables.clues?.review || '' : '';
    return clueCollection().map((row,index)=>({...row,index})).filter(row=>
      (!review || row.review===review) && [row.os,row.browser,...['device','landing','client','entry','navigation','review','source','channel','traffic'].map(type=>label(type,row[type]))].join(' ').toLowerCase().includes(search));
  }
  // Keep the original, more precise definitions in the detail pane and CSV.
  const clueTitles = {
    BOT_SIGNAL: '자동화 신호', LEGACY_OR_MIXED: '과거·혼합 기록', NO_PAGE_VIEW: '페이지 조회 없음',
    OBSERVED_ACTIVITY: '기능 이용·화면 활성', APP_CONTEXT: '앱에서 열기', REENTRY: '새로고침·재진입',
    PASSIVE_SINGLE_VIEW: '1회 조회 · 활성 0초', TIMED_SINGLE_VIEW: '1회 조회 · 활성 기록',
    OTHER_UNFLAGGED: '그 밖의 미확정 방문',
  };
  function clueDetail(row) {
    if (!row) return '<p class="analytics-empty">표시할 접속 단서가 없습니다.</p>';
    const item = (title, value) => `<div><dt>${title}</dt><dd>${esc(value)}</dd></div>`;
    const source = label('source', row.source || 'unknown');
    const classification = {BOT:'자동화 신호 감지', UNFLAGGED:'자동화 신호 미감지', MIXED:'혼합 기록', LEGACY:'과거 미분류'};
    return `<div class="analytics-clue-body">
      <dl class="analytics-clue-metrics">
        ${item('상세 조회 세션', num(row.withDetail) + '개')}
        ${item('검색 세션', num(row.withSearch) + '개')}
        ${item('총 활성 시간', time(row.engagementSeconds))}
      </dl>
      <dl class="analytics-clue-facts">
        ${item('분류', row.review ? label('review', row.review) : '출처 미확인')}
        ${item('접속 환경', [row.browser, row.os, label('device', row.device)].join(' · '))}
        ${item('첫 화면', label('page', row.landing))}
        ${item('유입 경로', source + ' · ' + label('entry', row.entry))}
        ${item('진입 방식', label('navigation', row.navigation) + ' · ' + label('client', row.client))}
        ${row.traffic ? item('자동화 여부', classification[row.traffic] || '확인 불가') : ''}
      </dl>
    </div><button type="button" class="analytics-link" data-clue="${row.index}">이 환경·출처로 전체 분석 필터링 →</button>`;
  }
  function entryClues() {
    const clues = state.report.entryClues;
    if (!clues?.available) return panel('세션별 접속 단서 분류','<p class="analytics-empty">세션별 단서는 최근 35일 상세 조회에서 제공됩니다.</p>');
    const review = clues.review;
    const summary = review ? `
      <p>시작 세션 ${num(review.totalSessions)}개 전체 중 ${num(review.displayedSessions)}개 세션(${pct(review.displayedSessions,review.totalSessions)})을 표에 담았습니다. 시작 기록 없이 남은 이벤트 ${num(review.eventsWithoutStart)}건은 제외했습니다.</p>
      <dl class="analytics-clue-facts">${review.categories.map(category =>
        `<div><dt>${esc(label('review',category.key))}</dt><dd>${num(category.sessions)} · ${pct(category.sessions,review.totalSessions)}</dd></div>`
      ).join('')}</dl>` : '<p>기존 출처 미확인 표만 제공합니다. 전체 분류 합계는 제공되지 않습니다.</p>';
    const rows = clueRows(), pref = state.tables.clues || {search:'',page:0};
    const page = Math.min(pref.page, Math.max(0, Math.ceil(rows.length/10)-1));
    const part = rows.slice(page*10, page*10+10);
    const line = (row, i) => {
      const title = review && pref.review ? label('page',row.landing) : clueTitles[row.review] || (row.review ? label('review',row.review) : '출처 미확인');
      const client = [row.browser, row.os].filter(Boolean).join(' · ');
      const source = label('source',row.source || 'unknown');
      return `<tr data-clue-row="${row.index}" data-kind="${reviewIcons[row.review] || 'other'}"><td>${review && pref.review ? '' : trafficIcon(reviewIcons[row.review] || 'other')}<button type="button" class="analytics-link" title="${esc(title)}" data-select-clue="${row.index}" aria-controls="analytics-clue-selection" aria-pressed="${i === 0}">${esc(title)}</button></td>
        <td title="${esc(client)}">${esc(client)}</td><td title="${esc(source)}">${esc(source)}</td>
        <td><strong>${num(row.sessions)}</strong></td><td>${num(row.views)}</td></tr>`;
    };
    return `<div class="analytics-two-column analytics-entry-clues" data-table="clues">
      <article class="analytics-panel analytics-clue-list">
        <header><h2>접속 내역</h2><button type="button" class="analytics-link" data-filter="unattributed" data-value="true">미확인 방문만 보기</button></header>
        <div class="analytics-table-controls">
          <select data-clue-review aria-label="표의 세션 단서 분류" ${review?'':'disabled'}><option value="">모든 분류</option>
          ${Object.entries(labels.review).map(([key,value])=>`<option value="${key}" ${pref.review===key?'selected':''}>${esc(value)}</option>`).join('')}</select>
          <input type="search" data-search="clues" aria-label="세션 접속 단서 검색" placeholder="브라우저·기기·출처 검색" value="${esc(pref.search)}">
        </div>
        <div class="analytics-table-wrap"><table><thead><tr><th>${review && pref.review ? '첫 화면' : '분류'}</th><th>접속 환경</th><th>출처</th><th>세션</th><th>조회</th></tr></thead>
          <tbody>${part.map(line).join('') || '<tr><td colspan="5">해당하는 세션이 없습니다.</td></tr>'}</tbody>
        </table></div>
        <footer class="analytics-table-footer"><span>${num(rows.length)}개 유형${clueTruncated()?' · 상위 100개 기준':''}</span>
          <div><button data-page="clues" data-value="${page-1}" ${page===0?'disabled':''}>이전</button><span>${page+1} / ${Math.max(1,Math.ceil(rows.length/10))}</span><button data-page="clues" data-value="${page+1}" ${(page+1)*10>=rows.length?'disabled':''}>다음</button></div>
        </footer>
      </article>
      <article class="analytics-panel analytics-clue-info">
        <h2>접속 단서</h2>
        <details class="analytics-clue-help">
          <summary><span>분류 기준과 합계</span><span>선택한 유형 보기</span></summary>
          <div class="analytics-clue-body">
            ${summary}
            <p>출처 없는 단일 조회는 자동화 의심 후보이며 사람이나 봇으로 확정하지 않습니다. 기존 분류와 집계는 유지됩니다.</p>
            <p>검색과 CSV는 반환된 상위 유형에 적용합니다. 첫 화면은 경로 유형입니다. ${clues.evidenceAvailable ? '진입 방식은 첫 시작 기록 기준입니다.' : '진입 방식은 수집되지 않았습니다.'}</p>
          </div>
        </details>
        <div id="analytics-clue-selection" aria-live="polite">${clueDetail(part[0])}</div>
      </article>
    </div>`;
  }
  function selectClue(line) {
    const index = Number(line.dataset.clueRow);
    const row = clueCollection()[index];
    if (!row) return;
    root.querySelectorAll('[data-select-clue]').forEach(b => {
      b.setAttribute('aria-pressed', String(Number(b.dataset.selectClue) === index));
    });
    root.querySelector('.analytics-clue-help').open = false;
    const target = $('analytics-clue-selection');
    target.innerHTML = clueDetail({...row,index});
    if (window.innerWidth < 1100) target.closest('article').scrollIntoView({ block:'nearest' });
  }
  // Rank absolute gains/losses only where both periods have an observation.
  // Search in the table is local. The chart retains the selected report scope.
  function movement(type) {
    const [,metric] = specs[type];
    const rows = state.report.dimensions[type] || [];
    const prior = new Map((state.report.previousDimensions[type] || []).map(row => [row.key,row.metrics[metric]]));
    const differences = state.report.comparisonAvailable ? rows
      .filter(row => prior.has(row.key))
      .map(row => ({key:row.key, value:row.metrics[metric] - prior.get(row.key)}))
      .filter(row => row.value) : [];
    const changed = differences.length > 0;
    const ranking = changed ? differences : rows.map(row => ({key:row.key, value:row.metrics[metric]}));
    const total = rows.reduce((sum,row) => sum + row.metrics[metric],0);
    const top = ranking.sort((a,b) => Math.abs(b.value) - Math.abs(a.value)).slice(0,5);
    const scale = changed ? Math.abs(top[0].value) : total;
    const measure = metric === 'visitors' ? '방문자' : metric === 'views' ? '조회수' : '화면 열기';
    const title = `${measure} ${changed ? '증감' : '비중'}`;
    const items = top.map(({key,value}) => {
      const change = changed ? (value > 0 ? '+' : '−') + num(Math.abs(value)) : pct(value,total);
      const name = esc(label(type,key));
      return `<li><span title="${name}">${name}</span><strong>${change}</strong>
        <div><i class="${value < 0 ? 'loss' : ''}" style="width:${scale ? 100 * Math.abs(value) / scale : 0}%"></i></div></li>`;
    }).join('');
    return panel(title, items ? `<ol class="analytics-movement">${items}</ol>
      <p>${changed ? '두 기간 모두 기록된 항목 중 증감 폭이 큰 순서입니다.' : '전체 목록에서 비중이 큰 순서입니다.'}${['country','city'].includes(type) ? ' 접속 지역은 네트워크 기준 추정치입니다.' : ''}</p>` : '<p class="analytics-empty">표시할 항목이 없습니다.</p>');
  }
  const dimensionIcons = {
    device: 'M2 4h13v12H2z M5 20h8 M9 16v4 M17 8h5v12h-5z',
    os: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    browser: 'M3 4h18v16H3z M3 9h18 M6 6.5h.2 M9 6.5h.2',
    country: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3q-8 9 0 18 8-9 0-18Z',
    city: 'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Zm-4 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    page: 'M5 3h10l4 4v14H5ZM9 11h6m-6 4h4',
    screen: 'M6 2h12v20H6z M11 18h2',
  };
  function dimensionView() {
    const selected = state.detail[state.tab];
    if (state.tab === 'acquisition') return acquisitionView(selected);
    const controls = dimensions[state.tab].map(([id, label]) =>
      `<button type="button" data-dimension="${id}" aria-pressed="${id === selected}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dimensionIcons[id]}"/></svg>${label}</button>`).join('');
    const selector = `<div class="analytics-dimension" role="group" aria-label="${state.tab === 'audience' ? '방문 환경별 보기' : '콘텐츠별 보기'}">${controls}</div>`;
    const note = state.tab === 'content'
      ? '페이지는 URL 변경, 화면은 지도 안에서의 이동입니다. 화장실 상세는 유형별로 합산합니다.'
      : '';
    return selector + `<p class="analytics-section-note">${note}</p>
      <div class="analytics-two-column analytics-dimension-report">${table(selected)}${movement(selected)}</div>`;
  }
  function rememberTab() {
    if (!window.history?.replaceState) return;
    const params = new URLSearchParams(window.location.search);
    if (state.tab === 'overview') params.delete('tab'); else params.set('tab', state.tab);
    if (dimensions[state.tab] && state.detail[state.tab] !== dimensions[state.tab][0][0])
      params.set('dimension', state.detail[state.tab]);
    else params.delete('dimension');
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${params.size ? '?' + params : ''}${window.location.hash}`);
  }
  function renderView() {
    if (!alive()) return;
    hidePoint();
    const viewport = $('analytics-view');
    if (viewport.dataset.analyticsTab !== state.tab) viewport.scrollTop = 0;
    viewport.dataset.analyticsTab = state.tab;
    chartSize.disconnect();
    const popular = state.tab === 'popular';
    const reviews = state.tab === 'reviews';
    const bots = state.tab === 'bots' || popular || reviews;
    root.querySelector('.analytics-controls').hidden = reviews;
    $('analytics-update').hidden = bots;
    $('analytics-collection').hidden = bots || !state.report;
    $('analytics-kpis').hidden = bots;
    root.querySelector('.analytics-filter-line').hidden = bots;
    const filterToggle = root.querySelector('.admin-filter-toggle');
    if (filterToggle) filterToggle.hidden = bots;
    $('analytics-filter-chips').hidden = bots;
    $('analytics-range-note').hidden = bots;
    root.querySelector('.analytics-definitions').hidden = bots;
    $('analytics-exclude-bots').hidden = bots;
    $('analytics-bot-note').hidden = bots;
    $('analytics-export').hidden = bots;
    $('analytics-export').disabled = bots || state.busy || !state.report || !state.loadedViews.has(state.tab);
    document.querySelectorAll('.analytics-tabs [data-tab]').forEach(b => {
      const selected = b.dataset.tab === state.tab;
      if (selected && b.getAttribute?.('aria-current') !== 'page') b.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      b.setAttribute('aria-current', selected ? 'page' : 'false');
    });
    if (bots) {
      // Independent tabs must not be reset by a late global-summary response.
      state.request++;
      state.controller?.abort();
      state.busy = false;
      root.classList.remove('is-loading');
      $('analytics-refresh').disabled = false;
      $('analytics-error').hidden = true;
      $('analytics-view').setAttribute('aria-busy', 'false');
      const query = {range: state.range};
      if (state.range === 'custom') { query.from=state.from; query.to=state.to; }
      if (reviews) { window.OriginBotAnalytics?.cancel(); window.PopularToiletsAnalytics?.cancel(); window.WrittenReviewsAnalytics?.show($('analytics-view')); }
      else if (popular) { window.WrittenReviewsAnalytics?.cancel(); window.OriginBotAnalytics?.cancel(); window.PopularToiletsAnalytics?.show($('analytics-view'), query); }
      else { window.WrittenReviewsAnalytics?.cancel(); window.PopularToiletsAnalytics?.cancel(); window.OriginBotAnalytics?.show($('analytics-view'), query); }
      return;
    }
    window.OriginBotAnalytics?.cancel();
    window.PopularToiletsAnalytics?.cancel();
    window.WrittenReviewsAnalytics?.cancel();
    if (!state.report || !state.loadedViews.has(state.tab)) {
      const placeholders = '<div class="analytics-skeleton" role="status">통계를 불러오고 있습니다.<span class="admin-skeleton" aria-hidden="true"></span><span class="admin-skeleton" aria-hidden="true"></span></div>';
      const split = state.tab === 'acquisition' ? (state.detail.acquisition === 'clues' ? 'analytics-entry-clues' : 'traffic-report') : ['content','audience'].includes(state.tab) ? 'analytics-dimension-report' : state.tab === 'behavior' ? 'analytics-behavior' : '';
      $('analytics-view').innerHTML = state.tab === 'overview'
        ? '<div class="analytics-main-grid analytics-loading-grid">' + placeholders + '<div class="analytics-overview-side" aria-hidden="true"><div class="admin-skeleton"></div><div class="admin-skeleton"></div></div></div>'
        : `${dimensions[state.tab] ? '<div class="analytics-dimension"><span class="admin-skeleton"></span></div>' : ''}<div class="analytics-two-column ${split}">${placeholders}${placeholders}</div>`;
      return;
    }
    $('analytics-view').innerHTML =
      state.tab === 'overview'
        ? overview()
        : dimensions[state.tab] ? dimensionView()
        : behavior();
    root.querySelectorAll('.analytics-single-chart svg').forEach(svg => chartSize.observe(svg));
    document
      .querySelectorAll('.analytics-tabs [data-tab]')
      .forEach((b) =>
        b.setAttribute(
          'aria-current',
          b.dataset.tab === state.tab ? 'page' : 'false',
        ),
      );
  }
  function render() {
    if (!alive()) return;
    const r = state.report,
      c = r.current,
      p = r.previous,
      cards = [
        ['visitors', r.visitorDefinition, num(c.visitors)],
        ['views', '페이지뷰', num(c.views)],
        ['sessions', '첫 유입 세션', num(c.sessions)],
        ['keyEvents', '주요 행동', num(c.keyEvents)],
        [
          'engagementSeconds',
          '방문자당 측정 체류',
          time(c.visitors ? c.engagementSeconds / c.visitors : 0),
        ],
      ];
    $('analytics-kpis').dataset.compare = String(!!p && r.comparisonAvailable);
    $('analytics-kpis').innerHTML = cards
      .map(
        ([k, title, value]) =>
          `<article><span>${esc(title)}</span><strong>${value}</strong><em>${!r.comparisonAvailable ? '' : k === 'engagementSeconds' ? '일별 방문자 합계 기준' : p?.[k] == null ? '' : `이전 대비 <b class="${c[k] > p[k] ? 'increase' : c[k] < p[k] ? 'decrease' : ''}">${delta(c[k], p[k])}</b>`}</em></article>`,
      )
      .join('');
    $('analytics-range-note').innerHTML =
      `<div><strong>${esc(r.from)} ~ ${esc(r.to)}</strong><span>${esc(r.comparisonNote)}</span></div>${state.back ? '<button id="analytics-back" type="button">← 이전 기간으로</button>' : ''}`;
    $('analytics-updated-at').textContent =
      `${dateTime(r.generatedAt)} 조회 · KST`;
    renderCollection(r);
    $('analytics-bot-note').textContent = r.botFilter?.note || '봇 필터 연결을 준비하고 있습니다.';
    syncBotToggle();
    $('analytics-definitions-list').innerHTML = r.notices
      .map((n) => `<li>${esc(n)}</li>`)
      .join('');
    for (const type of ['source', 'page', 'country', 'client']) {
      const select = $(`filter-${type}`),
        existing = new Map(
          [...select.options]
            .filter((o) => o.value)
            .map((o) => [o.value, o.textContent]),
        );
      (r.dimensions[type] || []).forEach((row) =>
        existing.set(row.key, label(type, row.key)),
      );
      if (state.filters[type])
        existing.set(state.filters[type], label(type, state.filters[type]));
      select.innerHTML =
        `<option value="">${{ source: '전체 유입', page: '전체 페이지', country: '모든 국가', client: '모든 접속 환경' }[type]}</option>` +
        [...existing]
          .sort(
            (a, b) =>
              fallback(type, a[0]) - fallback(type, b[0]) ||
              a[1].localeCompare(b[1], 'ko'),
          )
          .map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`)
          .join('');
      select.value = state.filters[type] || '';
    }
    $('filter-device').value = state.filters.device || '';
    for (const type of ['device', 'source', 'page', 'country', 'client'])
      $(`filter-${type}`).disabled = !r.detailed;
    $('analytics-filter-chips').innerHTML = Object.entries(state.filters)
      .map(
        ([type, value]) =>
          `<button type="button" data-remove="${type}" aria-label="${esc(label(type, value))} 필터 해제">${esc(label(type, value))} ×</button>`,
      )
      .join('');
    document
      .querySelectorAll('[data-range]')
      .forEach((b) =>
        b.setAttribute('aria-pressed', String(b.dataset.range === state.range)),
      );
    $('analytics-from').value = r.from;
    $('analytics-to').value = r.to;
    renderView();
  }
  function showDatePicker(visible) {
    $('analytics-custom-range').hidden = !visible;
    root.querySelector('[data-range="custom"]').setAttribute('aria-expanded', String(visible));
  }
  function closeTools() {
    root.querySelector('.admin-filter-toggle[aria-expanded="true"]')?.click();
    root.querySelector('.analytics-definitions').open = false;
    $('analytics-collection').open = false;
    showDatePicker(false);
  }
  async function load() {
    if (!alive()) return;
    closeTools();
    hidePoint();
    if (state.tab === 'bots' || state.tab === 'popular' || state.tab === 'reviews') {
      document.querySelectorAll('[data-range]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.range === state.range)));
      renderView();
      return;
    }
    const request = ++state.request;
    const view = state.tab;
    state.controller?.abort();
    state.controller = new AbortController();
    state.busy = true;
    if (view === 'overview') void loadRealtime();
    syncBotToggle();
    root.classList.add('is-loading');
    $('analytics-view').setAttribute('aria-busy', 'true');
    $('analytics-refresh').disabled = true;
    $('analytics-export').disabled = true;
    $('analytics-error').hidden = true;
    renderView();
    root
      .querySelectorAll('.analytics-filter-line select')
      .forEach((s) => (s.disabled = true));
    const params = new URLSearchParams({
      range: state.range,
      ...state.filters,
      excludeBots: String(state.excludeBots),
    });
    if (state.range === 'custom') {
      params.set('from', state.from);
      params.set('to', state.to);
    }
    params.sort();
    const queryKey = params.toString();
    params.set('view', view);
    try {
      const response = await fetch(`/api/admin/v1/service-analytics/explore?${params}`, {
        credentials: 'include',
        signal: state.controller.signal,
      });
      if (request !== state.request || !alive()) return;
      if (response.status === 401 || response.status === 403) {
        showLogin(response.status === 403);
        return;
      }
      if (!response.ok)
        throw new Error(response.status === 400 ? 'invalid-query' : 'load');
      const data = await response.json();
      if (request !== state.request || !alive()) return;
      if (queryKey !== state.reportQuery || data.generatedAt !== state.report?.generatedAt)
        state.loadedViews.clear();
      state.loadedViews.add(view);
      state.reportQuery = queryKey;
      state.report = data;
      if (state.tab === 'acquisition' && !data.detailed && !['sources','channel'].includes(state.detail.acquisition)) {
        state.detail.acquisition = 'sources';
        rememberTab();
      }
      state.successfulQuery = {
        range: state.range,
        from: state.from,
        to: state.to,
        filters: { ...state.filters },
        back: state.back,
        excludeBots: state.excludeBots,
        tab: view,
      };
      Object.values(state.tables).forEach((t) => (t.page = 0));
      render();
    } catch (error) {
      if (error.name === 'AbortError' || request !== state.request || !alive()) return;
      if (state.successfulQuery) {
        Object.assign(state, {
          ...state.successfulQuery,
          filters: { ...state.successfulQuery.filters },
        });
        rememberTab();
        render();
      } else {
        $('analytics-view').innerHTML = '';
      }
      $('analytics-error').textContent =
        error.message === 'invalid-query'
          ? '조회 조건을 확인해 주세요. 상세 필터와 봇 포함 조회는 최근 35일에 사용할 수 있습니다. 마지막 성공 조건으로 되돌렸습니다.'
          : (state.report
              ? '새 데이터를 불러오지 못해 마지막 성공 결과와 조건을 유지합니다.'
              : '데이터를 불러오지 못했습니다.') +
            ' 새로고침으로 다시 시도해 주세요.';
      $('analytics-error').hidden = false;
    } finally {
      if (request === state.request && alive()) {
        state.busy = false;
        syncBotToggle();
        root.classList.remove('is-loading');
        $('analytics-view').setAttribute('aria-busy', 'false');
        $('analytics-refresh').disabled = false;
        $('analytics-export').disabled = state.tab === 'bots' || state.tab === 'popular' || state.tab === 'reviews' || !state.report;
        root
          .querySelectorAll('.analytics-filter-line select')
          .forEach(
            (s) => (s.disabled = state.report ? !state.report.detailed : false),
          );
      }
    }
  }
  function syncBotToggle() {
    if (!alive()) return;
    const button = $('analytics-exclude-bots');
    button.setAttribute('aria-checked', String(state.excludeBots));
    button.disabled = state.busy || !state.report?.botFilter?.toggleAvailable;
    button.title = state.excludeBots ? '끄면 보관 중인 봇 분석 이벤트도 포함합니다.' : '켜면 봇으로 분류된 분석 이벤트를 제외합니다.';
  }
  function showLogin(forbidden) {
    if (!alive()) return;
    AdminAuth.reject(forbidden ? 403 : 401, root);
  }
  function applyFilter(type, value) {
    if (state.busy) return;
    if (value) state.filters[type] = value;
    else delete state.filters[type];
    load();
  }
  function hidePoint() {
    if (!alive()) return;
    const tooltip = $('analytics-chart-tooltip');
    if (tooltip) tooltip.hidden = true;
    root.querySelectorAll('.is-active-point').forEach((node) => node.classList.remove('is-active-point'));
    root.querySelectorAll('[aria-describedby="analytics-chart-tooltip"]').forEach((node) => node.removeAttribute('aria-describedby'));
    activePoint = null;
    touchPoint = null;
  }
  function point(index, anchor, event) {
    const p = state.report?.trend[index];
    const tooltip = $('analytics-chart-tooltip');
    if (!p?.metrics || !tooltip || !anchor || state.busy) return;
    const prior = state.report.comparisonAvailable ? state.report.previousTrend?.[index] : null;
    const changed = activePoint?.anchor !== anchor || activePoint?.index !== index;
    if (changed || tooltip.hidden) {
      hidePoint();
      const metrics = [['visitors', '추정 방문자', '명'], ['views', '페이지뷰', '회']];
      if (state.lowerMetric !== 'views') metrics.push([state.lowerMetric, state.lowerMetric === 'sessions' ? '첫 유입 세션' : '주요 행동', '건']);
      const date = state.report.hourly ? `${state.report.from} · ${p.key}` : p.key;
      tooltip.innerHTML = `<strong class="analytics-tooltip-date">${esc(date)} <small>KST</small></strong>${prior?.metrics ? `<div class="analytics-tooltip-comparison">이전 ${esc(state.report.hourly ? `${state.report.previousFrom} · ${prior.key}` : prior.key)} 비교</div>` : ''}<div class="analytics-tooltip-values ${prior?.metrics ? 'has-comparison' : ''}">${prior?.metrics ? '<span></span><small>현재</small><small>이전</small>' : ''}${metrics.map(([key, title, unit]) => `<span>${title}</span><b>${num(p.metrics[key])}<small>${unit}</small></b>${prior?.metrics ? `<span class="analytics-tooltip-prior">${num(prior.metrics[key])}<small>${unit}</small></span>` : ''}`).join('')}</div>${state.report.hourly ? '' : `<small class="analytics-tooltip-hint">${touchInput || event?.pointerType === 'touch' ? '한 번 더 누르면 날짜별 상세' : '선택하면 날짜별 상세'}</small>`}`;
      anchor.setAttribute('aria-describedby', 'analytics-chart-tooltip');
      root.querySelectorAll(`[data-point="${index}"], [data-dot="${index}"]`).forEach((node) => node.classList.add('is-active-point'));
      tooltip.hidden = false;
    }
    activePoint = { index, anchor };
    if (changed) $('analytics-point-readout').textContent =
      `${p.key} · 추정 방문자 ${num(p.metrics.visitors)}명 · 페이지뷰 ${num(p.metrics.views)}회 · 세션 ${num(p.metrics.sessions)}건${prior?.metrics ? ` / 이전 방문자 ${num(prior.metrics.visitors)}명 · 조회 ${num(prior.metrics.views)}회` : ''}`;
    const dot = anchor.closest('.analytics-single-chart').querySelector(`[data-dot="${index}"]`).getBoundingClientRect();
    const box = tooltip.getBoundingClientRect();
    const x = event?.pointerType === 'mouse' ? event.clientX : dot.left + dot.width / 2;
    const y = event?.pointerType === 'mouse' ? event.clientY : dot.top;
    const left = Math.max(8, Math.min(x + 14, window.innerWidth - box.width - 8));
    const top = Math.max(8, Math.min(y - box.height - 14 >= 8 ? y - box.height - 14 : y + 18, window.innerHeight - box.height - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }
  function selectDay(day) {
    if (state.busy || state.report.hourly) return;
    state.back = { range: state.range, from: state.from, to: state.to };
    state.range = 'custom';
    state.from = day;
    state.to = day;
    load();
  }
  function exportCsv(tab = state.tab) {
    if (state.busy || !state.report) return;
    const rows = [
        ['조회 시작', '조회 종료', '지표 기준'],
        [state.report.from, state.report.to, state.report.visitorDefinition],
        ['필터', JSON.stringify(state.report.filters)],
        ['봇 제외', state.report.botFilter?.excludeBots ? '켬' : '끔'],
        ['봇 분류 기준', state.report.botFilter?.note || '분류 정보 없음'],
        [],
      ],
      types = {
        acquisition: ['channel', 'source', 'client', 'evidence', 'entry', 'navigation'],
        content: ['page', 'screen'],
        behavior: ['event'],
        audience: ['device', 'os', 'browser', 'country', 'city'],
      };
    if (types[tab])
      for (const type of types[tab]) {
        rows.push([
          specs[type][0],
          '항목 키',
          '일별 방문자 합계',
          '조회',
          '세션',
          '발생',
          '성공',
          '실패',
        ]);
        for (const r of tableRows(type))
          rows.push([
            label(type, r.key),
            r.key,
            r.metrics.visitors,
            r.metrics.views,
            r.metrics.sessions,
            r.metrics.events,
            state.report.detailed ? r.metrics.successes : '',
            state.report.detailed ? r.metrics.failures : '',
          ]);
        rows.push([]);
      }
    else if (tab === 'quality') {
      rows.push(['항목', '값']);
      for (const [key, value] of Object.entries(state.report.quality))
        rows.push([
          key,
          state.report.detailed ||
          (!key.endsWith('Sessions') &&
            key !== 'unknownPageViews' &&
            key !== 'duplicateStarts')
            ? value
            : '상세 기록 없음',
        ]);
      state.report.notices.forEach((n) => rows.push(['해석 기준', n]));
    } else {
      rows.push([
        '날짜/시간',
        '추정 방문자',
        '조회',
        '첫 유입 세션',
        '주요 행동',
      ]);
      state.report.trend.forEach((p) =>
        rows.push([
          p.key,
          ...['visitors', 'views', 'sessions', 'keyEvents'].map(
            (k) => p.metrics?.[k] ?? '',
          ),
        ]),
      );
    }
    if (tab === 'acquisition' && state.report.entryClues?.available) {
      const clues=state.report.entryClues;
      if (clues.review) {
        rows.push([],['세션별 관찰 분류 합계 · 선택 조건 전체','세션']);
        clues.review.categories.forEach(category=>rows.push([label('review',category.key),category.sessions]));
        rows.push(['전체 시작 세션',clues.review.totalSessions],['반환된 상위 유형의 세션',clues.review.displayedSessions],['시작 기록 없는 이벤트',clues.review.eventsWithoutStart]);
      }
      rows.push(['표 포함 범위',clueTruncated()?'상위 100개 유형 · 전체 아님':'반환된 전체 유형'],['표 분류 필터',label('review',state.tables.clues?.review || '')],['표 검색',state.tables.clues?.search || '']);
      rows.push([],['세션 관찰 분류','기존 트래픽 표시','기기','운영체제','브라우저','첫 화면 유형','접속 환경','출처','채널','출처 확인 근거','진입 방식','세션','조회','상세를 연 세션','검색한 세션','활성 시간 합계(초)']);
      for (const row of clueRows()) rows.push([label('review',row.review),label('traffic',row.traffic),label('device',row.device),row.os,row.browser,label('landing',row.landing),label('client',row.client),label('source',row.source),label('channel',row.channel),label('entry',row.entry),label('navigation',row.navigation),row.sessions,row.views,row.withDetail,row.withSearch,row.engagementSeconds]);
    }
    const cell = (v) => {
        let s = String(v ?? '');
        if (/^[\s]*[=+\-@]/.test(s)) s = "'" + s;
        return `"${s.replaceAll('"', '""')}"`;
      },
      blob = new Blob(
        ['\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n')],
        { type: 'text/csv;charset=utf-8' },
      ),
      url = URL.createObjectURL(blob),
      a = document.createElement('a');
    a.href = url;
    a.download = `서비스-이용분석-${state.report.from}-${state.report.to}-${tab}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  root.addEventListener('click', (e) => {
    const line = e.target.closest('[data-clue-row]');
    if (line?.dataset.clueRow !== undefined) {
      selectClue(line);
      return;
    }
    const b = e.target.closest('button,[data-day]');
    if (!b) return;
    if (b.hasAttribute('data-point') && touchInput && touchPoint !== b) {
      point(Number(b.dataset.point), b, { pointerType: 'touch' });
      touchPoint = b;
      return;
    }
    if (state.tab === 'acquisition' && (b.dataset.reviewGroup || b.dataset.dimension === 'clues')) {
      state.tables.clues = {search:'', page:0, review:b.dataset.reviewGroup || ''};
      state.detail.acquisition = 'clues';
      rememberTab();
      renderView();
      root.querySelector('.traffic-context button')?.focus?.({preventScroll:true});
      return;
    }
    if (b.dataset.dimension && dimensions[state.tab]?.some(([id]) => id === b.dataset.dimension)) {
      if (state.detail[state.tab] === b.dataset.dimension) return;
      state.detail[state.tab] = b.dataset.dimension;
      rememberTab();
      renderView();
      root.querySelector('.traffic-picker, [data-dimension][aria-pressed="true"]')?.focus?.({preventScroll:true});
      return;
    }
    if (b.dataset.inspectDay && !state.busy) {
      state.tab = 'overview';
      rememberTab();
      selectDay(b.dataset.inspectDay);
      return;
    }
    if (b.dataset.tab) {
      closeTools();
      const leavingBots = (state.tab === 'bots' || state.tab === 'popular' || state.tab === 'reviews') && b.dataset.tab !== state.tab;
      if (leavingBots) window.OriginBotAnalytics?.cancel();
      if (leavingBots) window.PopularToiletsAnalytics?.cancel();
      if (leavingBots) window.WrittenReviewsAnalytics?.cancel();
      if (b.hasAttribute('data-traffic-overview')) state.detail.acquisition = 'sources';
      state.tab = b.dataset.tab;
      rememberTab();
      if (state.tab === 'bots' || state.tab === 'popular' || state.tab === 'reviews') renderView();
      else if (leavingBots || state.busy || !state.loadedViews.has(state.tab)) load();
      else {
        if (state.successfulQuery) state.successfulQuery.tab = state.tab;
        renderView();
      }
    } else if (b.dataset.range) {
      if (b.dataset.range === 'custom') {
        showDatePicker($('analytics-custom-range').hidden);
        return;
      }
      state.range = b.dataset.range;
      state.back = null;
      load();
    } else if (b.dataset.clue !== undefined && !state.busy) {
      const row=clueCollection()[Number(b.dataset.clue)];
      if (!row) return;
      for (const type of ['device','os','browser','landing','client','entry','navigation']) state.filters[type]=row[type];
      delete state.filters.source; delete state.filters.channel; delete state.filters.unattributed;
      if (!row.source || (['none','unknown'].includes(row.source) && ['Direct','Unassigned'].includes(row.channel))) state.filters.unattributed='true';
      else if (row.source) state.filters.source=row.source;
      load();
    } else if (b.dataset.filter) applyFilter(b.dataset.filter, b.dataset.value);
    else if (b.dataset.remove) applyFilter(b.dataset.remove, '');
    else if (b.dataset.day) selectDay(b.dataset.day);
    else if (b.dataset.page) {
      const type = b.dataset.page;
      state.tables[type] ??= { search: '', sort: 'metric', page: 0 };
      state.tables[type].page = Number(b.dataset.value);
      renderView();
    } else if (b.id === 'analytics-back') {
      Object.assign(state, state.back);
      state.back = null;
      load();
    } else if (b.id === 'analytics-reset') {
      state.filters = {};
      state.excludeBots = true;
      load();
    } else if (b.id === 'analytics-exclude-bots' && !state.busy) {
      state.excludeBots = !state.excludeBots;
      load();
    } else if (b.id === 'analytics-refresh') load();
    else if (b.id === 'analytics-collection-export') exportCsv('quality');
    else if (b.id === 'analytics-export') exportCsv();
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'analytics-traffic-picker') {
      state.detail.acquisition = e.target.value;
      rememberTab();
      renderView();
      root.querySelector('.traffic-picker')?.focus({preventScroll:true});
      return;
    }
    if (e.target.hasAttribute('data-clue-review')) {
      state.tables.clues ??= { search: '', page: 0 };
      state.tables.clues.review=e.target.value;
      state.tables.clues.page=0;
      renderView();
    }
    if (e.target.id.startsWith('filter-'))
      applyFilter(e.target.id.slice(7), e.target.value);
    if (e.target.dataset.sort) {
      const type = e.target.dataset.sort;
      state.tables[type] ??= { search: '', sort: 'metric', page: 0 };
      state.tables[type].sort = e.target.value;
      state.tables[type].page = 0;
      renderView();
    }
    if (e.target.id === 'analytics-lower-metric') {
      state.lowerMetric = e.target.value;
      renderView();
    }
  });
  root.addEventListener('input', (e) => {
    if (!e.target.dataset.search) return;
    const type = e.target.dataset.search,
      pos = e.target.selectionStart;
    state.tables[type] ??= { search: '', sort: 'metric', page: 0 };
    state.tables[type].search = e.target.value;
    state.tables[type].page = 0;
    renderView();
    const input = root.querySelector(`[data-search="${type}"]`);
    input.focus();
    input.setSelectionRange(pos, pos);
  });
  root.addEventListener('pointerover', (e) => {
    const p = e.target.closest('[data-point]');
    if (p && e.pointerType !== 'touch') point(Number(p.dataset.point), p, e);
  });
  root.addEventListener('pointermove', (e) => {
    const p = e.target.closest('[data-point]');
    if (p && e.pointerType !== 'touch') point(Number(p.dataset.point), p, e);
  });
  root.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'touch' && e.target.closest('[data-point]') && !e.relatedTarget?.closest?.('[data-point]')) hidePoint();
  });
  root.addEventListener('focusin', (e) => {
    if (e.target.hasAttribute('data-point')) point(Number(e.target.dataset.point), e.target);
  });
  root.addEventListener('focusout', (e) => {
    if (e.target.hasAttribute('data-point')) hidePoint();
  });
  root.addEventListener('keydown', (e) => {
    touchInput = false;
    if (e.target.closest('.analytics-dimension') && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
      const buttons = Array.from(root.querySelectorAll('.analytics-dimension button'));
      const i = buttons.indexOf(e.target);
      if (i < 0) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 :
        (i + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].click();
      return;
    }
    if (e.key === 'Escape') {
      hidePoint();
      const trigger = !$('analytics-custom-range').hidden ? root.querySelector('[data-range="custom"]')
        : root.querySelector('.admin-filter-toggle[aria-expanded="true"], .analytics-definitions[open] summary, #analytics-collection[open] summary');
      closeTools();
      trigger?.focus?.({ preventScroll:true });
    }
    if (e.target.dataset.day && ['Enter', ' '].includes(e.key)) {
      e.preventDefault();
      selectDay(e.target.dataset.day);
    }
  });
  const pointerDown = (e) => {
    touchInput = e.pointerType === 'touch';
    if (!e.target.closest('[data-point]')) hidePoint();
    if (!e.target.closest('#analytics-collection')) $('analytics-collection').open = false;
    if (!e.target.closest('.analytics-definitions')) root.querySelector('.analytics-definitions').open = false;
    if (!e.target.closest('.admin-filter-toggle, .admin-analytics-filters'))
      root.querySelector('.admin-filter-toggle[aria-expanded="true"]')?.click();
    if (!e.target.closest('[data-range="custom"], #analytics-custom-range')) showDatePicker(false);
  };
  document.addEventListener('pointerdown', pointerDown);
  window.addEventListener('scroll', hidePoint, { capture: true, passive: true });
  window.addEventListener('resize', hidePoint, { passive: true });
  $('analytics-custom-range').addEventListener('submit', (e) => {
    e.preventDefault();
    state.range = 'custom';
    state.from = $('analytics-from').value;
    state.to = $('analytics-to').value;
    state.back = null;
    load();
  });
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
  }).format(new Date());
  $('analytics-from').max = today;
  $('analytics-to').max = today;
  function dispose() {
    if (disposed) return;
    hidePoint();
    disposed = true;
    chartSize.disconnect();
    state.realtimeController?.abort();
    ++state.request;
    state.controller?.abort();
    window.OriginBotAnalytics?.cancel();
    window.PopularToiletsAnalytics?.cancel();
    window.WrittenReviewsAnalytics?.cancel();
    document.removeEventListener('admin:before-route-change', dispose);
    document.removeEventListener('pointerdown', pointerDown);
    window.removeEventListener('scroll', hidePoint, true);
    window.removeEventListener('resize', hidePoint);
  }
  document.addEventListener('admin:before-route-change', dispose);
  window.ServiceAnalyticsWorkspace = { dispose };
  void AdminAuth.start(root).then(profile => { if (profile && alive()) return load(); });
})();
