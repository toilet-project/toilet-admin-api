(function (root, factory) {
  const model = factory()
  if (typeof module === 'object' && module.exports) module.exports = model
  root.AdminHomeModel = model
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const REVIEW_SIZE = 4
  const KST_OFFSET = 9 * 60 * 60 * 1000

  function nextBatchInstant(value = new Date()) {
    const now = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(now.getTime())) throw new TypeError('A valid date is required.')
    const korean = new Date(now.getTime() + KST_OFFSET)
    let next = new Date(Date.UTC(
      korean.getUTCFullYear(), korean.getUTCMonth(), korean.getUTCDate(), -7, 0, 0,
    ))
    if (next <= now) next = new Date(next.getTime() + 86400000)
    return next
  }

  function reviewPage(totalElements, page, itemCount) {
    const total = Math.max(0, Number(totalElements) || 0)
    const currentPage = Math.max(0, Number(page) || 0)
    const count = Math.max(0, Number(itemCount) || 0)
    const start = currentPage * REVIEW_SIZE
    return {
      start,
      first: total ? start + 1 : 0,
      last: total ? Math.min(start + count, total) : 0,
      totalPages: Math.ceil(total / REVIEW_SIZE),
    }
  }

  function reviewHref(type, item) {
    if (type === 'reports') return `/reports.html?reportId=${encodeURIComponent(item.id)}`
    if (type === 'coordinates') return `/data-quality.html?groupKey=${encodeURIComponent(item.groupKey)}`
    if (type === 'regions') return `/regions.html?toiletId=${encodeURIComponent(item.toiletId)}`
    throw new TypeError(`Unsupported review type: ${type}`)
  }

  function trendSummary(rows, today) {
    const points = [...(rows || [])].filter(row => Number.isFinite(row.activeUsers) && row.activeUsers >= 0)
      .sort((a, b) => a.date.localeCompare(b.date)).slice(-7)
    const total = points.reduce((sum, point) => sum + point.activeUsers, 0)
    const maximum = Math.max(1, ...points.map(point => point.activeUsers))
    const label = points.length === 7 ? '최근 7일 활성 사용자 · 일별 합계'
      : points.length === 1 ? (points[0].date === today ? '오늘 활성 사용자' : points[0].date + ' 활성 사용자')
        : points.length ? `집계된 ${points.length}일 활성 사용자 · 일별 합계` : '일별 활성 사용자'
    return { label, total: points.length ? total : null,
      points: points.map(point => ({ ...point, height: point.activeUsers === 0 ? 0 : point.activeUsers * 100 / maximum })) }
  }

  function reportTypeLabel(type) {
    return ({ COORDINATE_CORRECTION: '위치 수정', OPEN_TIME_CORRECTION: '개방 시간 수정',
      FACILITY_MISSING: '시설 없음', TEMPORARILY_CLOSED: '현재 미개방', NEW_FACILITY: '신규 등록' })[type] || '기타 제보'
  }

  return { REVIEW_SIZE, nextBatchInstant, reviewPage, reviewHref, trendSummary, reportTypeLabel }
})
