(() => {
  const main = document.querySelector('main[data-admin-page="api-usage"]')
  if (!main) return
  const byId = id => main.querySelector(`#${id}`)
  const events = new AbortController()
  const requests = new AbortController()
  const dialog = byId('au-detail')
  const number = value => value == null ? '—' : new Intl.NumberFormat('ko-KR').format(value)
  const money = (value, currency) => value == null ? '—' : new Intl.NumberFormat('ko-KR', { style: 'currency', currency, minimumFractionDigits: currency === 'USD' ? 2 : 0, maximumFractionDigits: currency === 'USD' ? 2 : 0 }).format(value)
  const date = value => value ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value)) : '집계 전'
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
  const statusNames = { connected: '집계 연결됨', partial: '일부 집계', stale: '갱신 지연', error: '조회 실패', unconfigured: '연결 필요', inactive: '미사용', 'no-data': '집계 대기', 'reference-only': '자동 집계 없음' }
  const googleServices = new Map([['google-maps','지도 SDK'],['google-places','장소 검색'],['google-translation','번역']])
  const reasons = new Map([
    ['billing-disabled',['결제 비활성화','사용량 조회 프로젝트의 결제 계정이 활성 상태인지 확인하세요.']],
    ['authentication',['인증 실패','조회용 서비스 계정과 인증 설정을 확인하세요.']],
    ['permission',['조회 권한 부족','대상 프로젝트의 모니터링 읽기 권한을 확인하세요.']],
    ['api-disabled',['조회 API 꺼짐','프로젝트에서 사용량 조회용 API가 켜져 있는지 확인하세요.']],
    ['quota',['조회 한도 초과','사용량 조회 한도를 확인하고 잠시 후 다시 시도하세요.']],
    ['upstream',['조회 응답 오류','잠시 후 다시 조회하세요. 반복되면 Google Cloud 상태를 확인하세요.']],
    // Older admin servers do not supply a reason. Concurrent failures alone cannot identify billing issues.
    ['unknown',['사용량 조회 실패','조회 원인이 제공되지 않았습니다. 결제 상태와 조회 권한을 확인하세요.']]
  ])
  function failure(service) {
    if (!googleServices.has(service.definition.id) || data?.demo) return null
    if (['error','stale'].includes(service.status) && reasons.has(service.failureCode)) return service.failureCode
    return service.status === 'error' ? 'unknown' : null
  }
  const statusLabel = service => reasons.get(failure(service))?.[0] || statusNames[service.status] || '확인 필요'
  const state = service => `<span class="au-state ${data?.demo ? 'unconfigured' : escape(service.status)}">${data?.demo ? '예시 데이터 · 실제 사용량 아님' : escape(statusLabel(service))}</span>`
  const billingLink = code => ['billing-disabled','unknown'].includes(code)
    ? '<a class="au-billing-link" href="https://console.cloud.google.com/billing/projects" target="_blank" rel="noopener noreferrer">Google Cloud 결제 관리 ↗</a>' : ''
  const sum = (metrics, key) => metrics.every(item => item[key] != null) ? metrics.reduce((value, item) => value + Number(item[key]), 0) : null
  const unitValue = (value, unit) => value == null ? '—' : `${number(value)}<small class="au-unit"> ${escape(unit)}</small>`
  const math = window.ApiUsageMath
  const percent = value => value == null ? '—' : value > 0 && value < .01 ? '<0.01%' : `${new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(value)}%`
  const quota = (item,service) => math.quota(item.definition,item.used,item.projected,service.periodStart,service.asOf,service.periodEnd)
  function billingDetail(service) {
    const billing = service.billing
    if (!billing) return ''
    const b = billing.observed, format = value => money(value,b.currency)
    return `<details class="au-secondary"><summary>현재 크레딧과 결제 내역</summary><p>${escape(b.source)} · ${date(b.asOf)} KST 확인 · 계정 공용</p><dl class="au-billing-rows"><div><dt>이번 달 체험 크레딧 차감</dt><dd>${format(b.promotionalCreditApplied)}</dd></div><div><dt>남은 크레딧</dt><dd>${format(b.creditRemaining)}</dd></div><div><dt>크레딧 적용 후 현재 금액</dt><dd>${format(b.netCost)}</dd></div></dl><p>크레딧 종료일 ${escape(b.creditExpiresOn || '미확인')} · 다른 서비스와 잔액을 공유합니다.</p></details>`
  }
  let data, selectedId, timer, estimateTimer, estimateSequence = 0, busy = false, authorized = false, opener
  const tabs = [byId('au-tab-overview'),byId('au-tab-history')]
  function selectTab(selected, focus = false, target = null) {
    tabs.forEach(tab => {
      const active = tab === selected
      tab.setAttribute('aria-selected',String(active))
      tab.tabIndex = active ? 0 : -1
      byId(tab.getAttribute('aria-controls')).hidden = !active
    })
    if (focus) selected.focus()
    if (selected === byId('au-tab-history') && data) initHistory(target)
  }

  async function json(url, signal = requests.signal) {
    const response = await fetch(url, { credentials: 'include', signal: AbortSignal.any([requests.signal,signal,AbortSignal.timeout(30000)]), cache: 'no-store' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
  }
  function meter(item,service) {
    const metric=item.definition, q=quota(item,service)
    const ratio=q.projected, current=q.current
    const tone=ratio == null ? '' : ratio > 100 ? 'over' : ratio >= 80 ? 'warn' : ''
    const label=q.kind==='unlimited' ? '무제한 무료' : q.kind==='none' ? '무료 제공량 없음' : `${q.kind==='daily' ? '일' : '월'} 무료 ${number(metric.free)}${metric.unit}`
    const forecast=q.kind==='monthly' ? `월말 예상 ${percent(ratio)}` : q.kind==='daily' ? `일평균 예상 ${percent(ratio)}` : q.kind==='unlimited' ? '한도 제한 없음' : '사용량만 추적'
    return `<div class="au-meter ${tone}"><div><span>${escape(metric.name)}</span><b>${escape(label)}</b></div><div class="au-quota-values"><span>${item.used==null ? '집계 대기' : `현재 ${number(item.used)}${escape(metric.unit)}`}${current==null ? '' : ` · ${escape(percent(current))}`}</span><strong>${escape(forecast)}</strong></div>${ratio==null ? '' : `<div class="au-track ${tone}" role="meter" aria-label="${escape(metric.name)} ${q.kind==='daily' ? '일평균' : '월말'} 예상 무료 한도 사용률" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100,ratio)}" aria-valuetext="${escape(percent(ratio))}"><i class="au-projected" style="width:${Math.min(100,ratio)}%"></i>${current==null ? '' : `<i style="width:${Math.min(100,current)}%"></i>`}</div>`}${q.kind==='daily' ? `<small>월 누계 기준 일평균 ${q.dailyAverage==null ? '집계 대기' : number(Math.round(q.dailyAverage))+escape(metric.unit)} · 당일 최대 사용량 미집계</small>` : ''}</div>`
  }
  function overviewItem(service) {
    const def = service.definition
    const known = service.metrics.filter(item => item.used != null)
    const unit = known[0]?.definition.unit
    const comparable = known.length > 0 && known.every(item => item.definition.unit === unit)
    const volume = comparable ? sum(known,'used') : null
    const projected = comparable ? sum(known,'projected') : null
    const peak = service.metrics.map(item => ({item, ...quota(item,service)}))
      .filter(entry => Number.isFinite(entry.projected))
      .sort((a,b) => b.projected-a.projected)[0]
    return {service, def, known, unit, volume, projected, peak}
  }

  function observation(service, snapshot = service.lastObservation) {
    if (!snapshot || !/^\d{4}-(0[1-9]|1[0-2])$/.test(snapshot.month) || !Number.isFinite(Date.parse(snapshot.asOf))) return null
    const readings = service.metrics.flatMap(({definition}) => {
      const used = snapshot.metrics?.[definition.id]?.used
      return Number.isSafeInteger(used) && used >= 0 ? [{definition,used}] : []
    })
    if (!readings.length) return null
    const unit = readings[0].definition.unit
    const total = readings.every(item => item.definition.unit === unit) ? sum(readings,'used') : null
    const label = snapshot.month.replace('-', '년 ') + '월'
    const cutoff = new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(snapshot.asOf))
    const success = service.lastSuccessfulAt && Number.isFinite(Date.parse(service.lastSuccessfulAt))
      ? date(service.lastSuccessfulAt) : null
    return {readings, total, unit, label, cutoff, success}
  }
  function observationDetail(last) {
    if (!last) return '<p>확인 가능한 이전 집계가 없습니다.</p>'
    const rows = last.readings.map(({definition,used}) => `<div><dt>${escape(definition.name)}</dt><dd>${number(used)}${escape(definition.unit)}</dd></div>`).join('')
    const success = last.success ? `<p>마지막 조회 성공 · ${last.success} KST</p>` : ''
    return `<h3>마지막 정상 집계 · ${last.label}</h3>${success}<p>${last.cutoff} KST까지 집계된 항목만 표시합니다.</p><dl>${rows}</dl>`
  }
  function card({service, def, known, unit, volume, projected, peak}) {
    const partial = known.length && known.length < service.metrics.length
    const code = failure(service)
    const last = code || service.status === 'error' ? observation(service) : null
    const stamp = last?.success ? `마지막 조회 성공 · ${last.success} KST`
      : last ? `마지막 집계 · ${date(service.lastObservation.asOf)} KST`
      : service.asOf ? `${date(service.asOf)} KST · ${known.length}/${service.metrics.length}개 집계`
      : code ? ('lastObservation' in service ? '이전 집계 없음' : '상세보기에서 이전 집계 확인')
      : service.message || '집계 시각 미확인'
    const note = peak && !code ? `예상 한도 사용률 최대 ${percent(peak.projected)}` : '항목별 한도'
    const amount = (value, suffix = unit) => `<strong title="${number(value)} ${escape(suffix)}">${unitValue(value,suffix)}</strong>`
    return `<article class="au-card" data-service="${escape(def.id)}">
      <div class="au-card-identity">
        <span class="au-brand ${def.id==='kakao'||def.id==='naver' ? def.id : ''}" aria-hidden="true">${escape(def.badge)}</span>
        <div><h3 title="${escape(def.name)}">${escape(def.name)}</h3>${state(service)}</div>
      </div>
      <div class="au-volume-pair">
        <div><span>${last ? '이번 달 사용량' : service.status === 'stale' ? '최근 집계 사용량' : partial ? '집계분 사용량' : '이번 달 사용량'}</span>${amount(last ? null : volume)}</div>
        ${last && last.total != null
          ? `<div class="au-past"><span>${last.label} 집계분</span>${amount(last.total,last.unit)}</div>`
          : `<div><span>${partial ? '집계분 월말 예상' : '월말 예상 사용량'}</span>${amount(projected)}</div>`}
      </div>
      <div class="au-card-actions">
        <button type="button" class="au-detail-link" data-detail="${escape(def.id)}" aria-label="${escape(def.name)} 상세보기" aria-haspopup="dialog">상세보기</button>
        <a class="au-dashboard-link" href="${escape(def.consoleUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(def.name)} 공급자 대시보드 새 창에서 열기">공급자 ↗</a>
      </div>
      <p class="au-stamp" title="${escape(stamp)}">${escape(stamp)}</p>
      <button type="button" class="au-quota-more${!code && peak?.projected >= 80 ? ' is-warn' : ''}" data-quota="${escape(def.id)}" aria-haspopup="dialog">${escape(note)} ›</button>
    </article>`
  }

  function showQuota(id, button) {
    const service = data.services.find(s => s.definition.id === id)
    if (!service) return
    const {def, projected} = overviewItem(service)
    const shared = id==='kakao' && projected!=null ? `<p class="au-shared-quota">지도·Local 월말 예상 ${escape(percent(projected/3000000*100))} / 앱 공용 월 300만 건<br>다른 API 사용량 미포함 · 일간 한도도 별도 적용</p>` : ''
    selectedId = id
    opener = button
    byId('au-detail-title').textContent = def.name + ' · 항목별 한도'
    byId('au-detail-body').innerHTML = `${state(service)}<p class="au-detail-meta">${escape(def.description)} · 월간은 월말 예상, 일간은 일평균 예상 기준입니다.</p>
      <div class="au-card-metrics">${service.metrics.map(item=>meter(item,service)).join('')}${shared}</div>`
    dialog.showModal()
    dialog.scrollTop = 0
    byId('au-close').focus()
  }

  function renderOverview(items) {
    const connected = items.filter(item => item.service.status === 'connected')
    const pending = items.filter(item => item.service.status !== 'connected')
    const estimates = items.filter(item => item.peak && !failure(item.service)).sort((a,b) => b.peak.projected - a.peak.projected)
    const highest = estimates[0]
    const warnings = estimates.filter(item => item.peak.projected >= 80)
    const attention = [...new Set([...warnings,...pending])]
    const groups = new Map()
    const checks = attention.map(({def,service,peak}) => {
      const code = failure(service)
      if (code) {
        if (!groups.has(code)) groups.set(code, [])
        groups.get(code).push(def)
        return ''
      }
      const status = service.status === 'connected' ? '한도 주의' : statusLabel(service)
      return `<button type="button" data-detail="${escape(def.id)}" aria-haspopup="dialog">
        <span title="${escape(def.name)}">${escape(def.name)}</span>
        <b>${escape(status)}${peak?.projected >= 80 ? ' · '+escape(percent(peak.projected)) : ''} ›</b>
      </button>`
    }).join('')
    const issues = Array.from(groups, ([code,defs]) => {
      const [label,guide] = reasons.get(code)
      const links = defs.map(def => `<button type="button" data-detail="${escape(def.id)}" aria-label="${escape(def.name)} 집계 상세" aria-haspopup="dialog">${googleServices.get(def.id)} ›</button>`).join('')
      return `<div class="au-issue"><h4>Google ${label} · ${defs.length}개</h4><div class="au-affected">${links}</div><p>${guide}</p>${billingLink(code)}</div>`
    }).join('')
    const alerts = `<section class="au-alerts"><h3>확인할 항목</h3>
        <div>${issues + checks || `<p>${items.length ? '집계 오류나 예상 한도 주의 항목이 없습니다.' : '모니터링 대상이 없습니다.'}</p>`}</div>
      </section>`
    const count = (title,n) => `<div><dt>${title}</dt><dd>${n}<small>개</small></dd></div>`
    const target = byId('au-overall')
    target.innerHTML = `
      <dl class="au-counts">${count('집계 연결',connected.length)}${count('확인 필요',pending.length)}${count('한도 주의',warnings.length)}</dl>
      ${groups.size ? alerts : ''}
      <section class="au-peak">
        <h3>예상 무료 한도 사용률 최고 항목</h3>
        ${highest ? `<button type="button" data-quota="${escape(highest.def.id)}" aria-haspopup="dialog">
          <span>${escape(highest.def.name)} · ${escape(highest.peak.item.definition.name)}</span>
          <strong>${escape(percent(highest.peak.projected))} ›</strong></button>` : '<p>예측 가능한 항목이 없습니다.</p>'}
        <p>일평균 또는 월말 예상 사용률 80% 이상은 주의입니다.</p>
      </section>
      ${groups.size ? '' : alerts}`
    target.setAttribute('aria-busy','false')
  }
  const monitored = service => service.definition.id !== 'kakao' || ['connected','partial'].includes(service.status)
  function referenceEntry(service) {
    const snapshot = service.reference, billing = snapshot.billing
    const rows = Object.entries(snapshot.metrics).map(([id, value]) => {
      const metric = service.definition.metrics.find(item => item.id === id)
      return metric ? `<div><dt>${escape(metric.name)}</dt><dd>${number(value.used)}${escape(metric.unit)}</dd></div>` : ''
    }).join('')
    const credit = billing ? `<div><dt>확인 당시 크레딧 잔액</dt><dd>${money(billing.creditRemaining,billing.currency)}</dd></div><div><dt>이번 달 확인된 크레딧 차감</dt><dd>${money(billing.promotionalCreditApplied,billing.currency)}</dd></div>` : ''
    return `<article class="au-reference-entry"><div class="au-reference-head"><h3>${escape(service.definition.name)}</h3><a class="au-dashboard-link" href="${escape(service.definition.consoleUrl)}" target="_blank" rel="noopener noreferrer" aria-label="${escape(service.definition.name)} 공급자 대시보드 새 창에서 열기">대시보드 ↗</a></div><p>${escape(snapshot.source)} · ${date(snapshot.asOf)} KST 기준</p><dl>${rows}${credit}</dl></article>`
  }
  function render() {
    const live = data.services.filter(monitored), references = data.services.filter(service => service.reference)
    const items = live.map(overviewItem)
    byId('au-cards').innerHTML = items.map(card).join('') || '<p class="au-notice">모니터링 대상이 없습니다.</p>'
    renderOverview(items)
    byId('au-cards').setAttribute('aria-busy','false')
    byId('au-monitored-count').textContent=live.length
    byId('au-reference-section').hidden=references.length===0
    byId('au-reference-count').textContent=references.length
    byId('au-reference-list').innerHTML=references.map(referenceEntry).join('')
    byId('au-updated').textContent=`${date(data.checkedAt)} KST 조회`
    byId('au-status').classList.remove('is-error')
    byId('au-status').hidden=!data.demo
    byId('au-status').textContent=data.demo ? '화면 검증용 예시이며 실제 사용량이 아닙니다.' : ''
    if (!byId('au-monthly-panel').hidden) initHistory()
  }
  let historySequence=0, historyResult, historyServiceId, historyRequest
  function initHistory(target) {
    const select = byId('au-history-service')
    const previousId = target?.service ?? select.value
    const metricId = target?.metric ?? byId('au-history-metric').value
    const choices = data.services.filter(monitored)
    select.innerHTML=choices.map(s=>`<option value="${escape(s.definition.id)}">${escape(s.definition.name)}</option>`).join('')
    if (choices.some(s=>s.definition.id===previousId)) select.value=previousId
    const service=choices.find(s=>s.definition.id===select.value)
    if (!service) {
      byId('au-history-status').textContent='월별 기록을 확인할 서비스가 없습니다.'
      byId('au-history-content').replaceChildren()
      byId('au-history-content').setAttribute('aria-busy','false')
      return
    }
    const same = historyServiceId === select.value
    const fresh = same && historyResult && Date.parse(data.checkedAt)-Date.parse(historyResult.checkedAt)<3600000 && Date.parse(historyResult.checkedAt)>=Date.parse(service.periodStart)
    if (same && historyRequest && !target) return
    if (!fresh) { void selectHistoryService(metricId); return }
    if (metricId) byId('au-history-metric').value=metricId
    renderHistory()
  }
  byId('au-history-service').addEventListener('change',()=>selectHistoryService(),{signal:events.signal})
  byId('au-history-metric').addEventListener('change',renderHistory,{signal:events.signal})
  async function selectHistoryService(metricId) {
    const id=byId('au-history-service').value, service=data.services.find(s=>s.definition.id===id)
    byId('au-history-metric').innerHTML=service.metrics.map(m=>`<option value="${escape(m.definition.id)}">${escape(m.definition.name)}</option>`).join('')
    if(metricId && service.metrics.some(m=>m.definition.id===metricId)) byId('au-history-metric').value=metricId
    historyRequest?.abort()
    historyRequest=new AbortController()
    const sequence=++historySequence
    historyResult=null; historyServiceId=id
    byId('au-history-content').setAttribute('aria-busy','true')
    byId('au-history-status').textContent='공급자의 월별 기록을 확인하고 있습니다.'
    byId('au-history-content').innerHTML='<span class="admin-skeleton" aria-hidden="true"></span>'
    try {
      const result=await json(`/api/admin/v1/api-usage/history?service=${encodeURIComponent(id)}`, historyRequest.signal)
      if(sequence!==historySequence || events.signal.aborted) return
      historyResult=result; renderHistory()
    } catch(error) {
      if(sequence===historySequence && error.name!=='AbortError') {
        byId('au-history-content').replaceChildren()
        byId('au-history-status').textContent='월별 기록을 불러오지 못했습니다. 새로고침으로 다시 시도해 주세요.'
      }
    } finally {
      if(sequence===historySequence) {
        historyRequest=null
        byId('au-history-content').setAttribute('aria-busy','false')
      }
    }
  }
  function deltaText(value,previous) {
    const c=math.change(value,previous)
    return c.kind==='unknown' ? '비교 자료 없음' : c.kind==='new' ? `신규 사용 (+${number(c.delta)})` : c.percent===0 ? '변동 없음' : `${c.percent>0 ? '+' : ''}${percent(c.percent)}`
  }
  function renderHistory() {
    if(!historyResult || historyServiceId!==byId('au-history-service').value) return
    const service=data.services.find(s=>s.definition.id===historyServiceId), item=service.metrics.find(m=>m.definition.id===byId('au-history-metric').value), metric=item.definition
    const rows=historyResult.months.map(row=>({...row,status:row.metrics[metric.id]?.used==null && row.status==='complete' ? 'unavailable' : row.status,value:row.metrics[metric.id]?.used??null}))
    const parts=Object.fromEntries(new Intl.DateTimeFormat('en',{timeZone:service.definition.timeZone,year:'numeric',month:'2-digit'}).formatToParts(new Date(service.periodStart)).map(p=>[p.type,p.value])); const month=parts.year+'-'+parts.month
    const current={month,status:['stale','error'].includes(service.status) ? service.status : 'current',source:service.source,scope:service.scope,value:item.used,projected:item.projected,asOf:service.asOf}
    rows.push(current)
    const peak=Math.max(1,...rows.flatMap(r=>[r.value??0,r.projected??0]))
    const previous=rows.at(-2), comparison=math.comparable(current,previous) ? deltaText(item.projected,previous.value) : '비교 자료 없음'
    byId('au-history-status').textContent=`${failure(service) ? '이번 달 '+statusLabel(service)+' · ' : ''}${service.definition.description} · ${metric.name} · 단위 ${metric.unit} · 실선은 월 집계, 빗금은 이번 달 월말 예상`
    const labels={complete:'월 전체 조회',current:'이번 달 진행 중',partial:'일부 기간',provisional:'반영 대기',stale:'갱신 실패',unavailable:'미집계',error:'조회 실패'}
    const bars=rows.map(row=>`<div class="au-history-column"><span>${row.value==null ? '미집계' : number(row.value)}</span><div class="au-history-bar-space">${row.projected==null ? '' : `<i class="au-history-projection" style="height:${row.projected/peak*100}%" title="월말 예상 ${number(row.projected)}${escape(metric.unit)}"></i>`}${row.value==null ? '<b class="au-history-missing">—</b>' : `<i class="au-history-bar ${row.status!=='complete' ? 'partial' : ''}" style="height:${row.value===0 ? 0 : Math.max(.6,row.value/peak*100)}%" title="${escape(labels[row.status])} ${number(row.value)}${escape(metric.unit)}"></i>`}</div><b>${escape(row.month.slice(5))}월</b><small>${escape(labels[row.status])}</small></div>`).join('')
    const table=rows.map((row,index)=>{const prev=rows[index-1]; const growth=math.comparable(row,prev) ? deltaText(row.status==='current' ? row.projected : row.value,prev.value) : '—'; return `<tr><th scope="row">${escape(row.month)}</th><td>${row.value==null ? '—' : number(row.value)}</td><td>${escape(labels[row.status])}</td><td>${row.projected==null ? '—' : number(row.projected)}</td><td>${escape(growth)}${row.status==='current' && growth!=='—' ? ' (예상)' : ''}</td></tr>`}).join('')
    const eligible=rows.slice(0,-1).filter(row=>row.status==='complete'&&row.value!=null).length
    byId('au-history-content').innerHTML=`<div class="au-growth-stats"><div><span>이번 달 월말 예상</span><strong>${unitValue(item.projected,metric.unit)}</strong></div><div><span>전월 전체 대비 월말 예상 증감</span><strong>${escape(comparison)}</strong></div></div><div class="au-history-chart" role="img" aria-label="최근 6개월 ${escape(metric.name)} 사용량. 정확한 수치와 상태는 아래 표에서 확인할 수 있습니다.">${bars}</div><details class="au-monthly-table"><summary>월별 수치와 집계 범위</summary><div class="au-table-wrap"><table class="au-table"><thead><tr><th scope="col">월</th><th scope="col">조회 사용량 (${escape(metric.unit)})</th><th scope="col">집계 범위</th><th scope="col">월말 예상</th><th scope="col">전월 대비</th></tr></thead><tbody>${table}</tbody></table></div></details>${eligible===0 ? '<p class="au-notice">비교할 수 있는 과거 월 전체 기록이 아직 없습니다. 확보한 월별 기록을 보관하며, 미집계 월은 0건으로 처리하지 않습니다.</p>' : ''}<p class="au-detail-meta">${service.asOf ? `이번 달은 ${date(service.asOf)} KST까지의 누계와 월말 예상을 구분해 표시합니다.` : '이번 달의 확인된 사용량이 없습니다.'} 전월 대비는 같은 집계 출처·범위가 확인된 월끼리만 계산합니다.</p>`
  }
  async function load() {
    if (!authorized || busy || events.signal.aborted) return
    busy = true; byId('api-usage-refresh').disabled = true
    try { data = await json('/api/admin/v1/api-usage'); if (!events.signal.aborted) render() }
    catch (error) {
      if (error.name !== 'AbortError' && !events.signal.aborted) {
        byId('au-status').textContent = data ? '갱신 실패 · 이전 조회 결과입니다.' : '조회 실패 · 새로고침으로 다시 시도해 주세요.'
        byId('au-status').classList.add('is-error')
        byId('au-status').hidden = false
        byId('au-cards').setAttribute('aria-busy','false')
        if (!data) {
          byId('au-cards').innerHTML='<p class="au-notice">서비스별 사용량을 표시할 수 없습니다.</p>'
          byId('au-overall').innerHTML='<p class="au-notice">집계 현황을 확인할 수 없습니다.</p>'
          byId('au-overall').setAttribute('aria-busy','false')
          byId('au-updated').textContent='조회 실패'
          byId('au-history-content').replaceChildren()
          byId('au-history-content').setAttribute('aria-busy','false')
          byId('au-history-status').textContent='서비스 집계 조회 후 월별 기록을 확인할 수 있습니다.'
        }
      }
    } finally { busy = false; byId('api-usage-refresh').disabled = false }
  }
  function pricingRows(metric,currency) {
    if (metric.unlimited) return '<tr><td>모든 사용량</td><td>무제한 무료</td></tr>'
    let lower = metric.free
    const rows = [`<tr><td>${metric.period === 'day' ? '하루' : '한 달'} ${number(metric.free)}${escape(metric.unit)}까지</td><td>무료 대상인 경우 0</td></tr>`]
    for (const tier of metric.tiers) {
      rows.push(`<tr><td>${number(lower+1)}${escape(metric.unit)}${tier.through == null ? '부터' : ` ~ ${number(tier.through)}${escape(metric.unit)}`}</td><td>${tier.price == null ? '공식 요금 확인 필요' : `${money(tier.price,currency)} / ${number(metric.priceUnit)}${escape(metric.unit)}`}</td></tr>`)
      lower = tier.through
    }
    return rows.join('')
  }
  function renderMetric(service,id) {
    ++estimateSequence; clearTimeout(estimateTimer)
    const item = service.metrics.find(value => value.definition.id === id) || service.metrics[0]
    const metric = item.definition, currency = service.definition.currency
    const daily = metric.period === 'day'
    const q=quota(item,service), quotaLabel=q.kind==='unlimited' ? '무제한 무료' : q.kind==='none' ? '무료 제공량 없음' : `${daily ? '일' : '월'} ${number(metric.free)}${metric.unit}`
    byId('au-metric-detail').innerHTML=`<div class="au-detail-stats"><article><span>${service.status === 'stale' ? '이번 달 이전 집계' : '이번 달 사용량'}</span><strong>${unitValue(item.used,metric.unit)}</strong><small>${service.asOf ? date(service.asOf)+' KST까지' : '집계 시각 미확인'}</small></article><article><span>월말 예상 사용량</span><strong>${unitValue(item.projected,metric.unit)}</strong><small>월초부터의 하루 평균 기준</small></article><article><span>기본 무료 쿼터</span><strong>${escape(quotaLabel)}</strong><small>${daily ? '매일 적용 · 월 누계와 직접 비교하지 않음' : '공유 한도·계정별 적용 조건 확인'}</small></article><article><span>${daily ? '일평균 예상 / 일 무료 쿼터' : '월말 예상 / 월 무료 쿼터'}</span><strong>${q.kind==='unlimited' ? '제한 없음' : q.kind==='none' ? '해당 없음' : escape(percent(q.projected))}</strong><small>${q.projected>100 ? '기본 무료 한도 초과 예상' : q.projected==null ? '백분율을 계산하지 않습니다.' : '현재 사용 추세 기준'}</small></article></div><section class="au-detail-section"><h3>무료 쿼터 사용 현황</h3>${meter(item,service)}<p>${daily ? '현재 월 누계에서 계산한 하루 평균입니다. 특정일의 급증이나 오늘 실제 사용률은 확인되지 않아, 일간 한도를 지킨다는 의미는 아닙니다.' : metric.unlimited ? '사용량을 추적하며 무료 한도 백분율은 계산하지 않습니다.' : metric.free===0 ? '이 항목에는 기본 무료 제공량이 없습니다. 체험 크레딧은 별도 혜택입니다.' : `현재 남은 기본 무료량 ${item.used==null ? '미확인' : number(Math.max(0,metric.free-item.used))+escape(metric.unit)} · 월말 ${item.projected==null ? '예상 대기' : item.projected>metric.free ? `예상 초과 ${number(item.projected-metric.free)}${escape(metric.unit)}` : `예상 잔여 ${number(metric.free-item.projected)}${escape(metric.unit)}`}`}</p><button class="au-history-link" id="au-show-history" type="button">이 항목의 월별 사용량 보기 ↗</button></section><details class="au-secondary"><summary>요금표와 초과 요금 계산</summary><section class="au-detail-section"><div class="au-pricing-head"><h3>요금표</h3><a href="${escape(service.definition.pricingUrl)}" target="_blank" rel="noreferrer">공식 요금표 ↗</a></div><div class="au-table-wrap"><table class="au-table"><thead><tr><th scope="col">${daily ? '일간' : '월간'} 사용 구간</th><th scope="col">단가 · ${escape(currency)}</th></tr></thead><tbody>${pricingRows(metric,currency)}</tbody></table></div></section><section class="au-detail-section au-calculator"><h3>직접 입력해 초과 요금 계산</h3><div class="au-calc-input"><label for="au-quantity">가정한 ${daily ? '하루' : '월'} 사용량 (${escape(metric.unit)})<input id="au-quantity" type="number" min="0" max="1000000000000" step="1" value="${Math.max(metric.free+10000,item.projected||0)}" /></label><label class="au-check"><input id="au-free" type="checkbox" checked />기본 무료 한도 적용</label></div><output id="au-estimate" aria-live="polite">계산 중...</output><p>직접 입력한 사용량의 요금표 계산입니다. 체험 크레딧·계약 할인·세금은 포함하지 않습니다.</p></section></details>`
    byId('au-show-history').addEventListener('click',()=>{
      dialog.close()
      selectTab(byId('au-tab-history'),true,{service:service.definition.id,metric:metric.id})
    },{signal:events.signal})
    byId('au-quantity').addEventListener('input',scheduleEstimate,{signal:events.signal})
    byId('au-free').addEventListener('change',scheduleEstimate,{signal:events.signal})
    byId('au-quantity').closest('details').addEventListener('toggle',event=>{
      if (event.target.open) void calculate()
    },{signal:events.signal})
  }
  // A preview can run against the previous API. Only ask for history when the operator opens a failed service.
  async function loadLegacyObservation(service, panel) {
    const id = service.definition.id
    try {
      const history = await json(`/api/admin/v1/api-usage/history?service=${encodeURIComponent(id)}`)
      if (!panel.isConnected || events.signal.aborted || history.serviceId !== id) return
      const saved = history.months.filter(row => !['unavailable','error'].includes(row.status)
        && !row.source?.includes('콘솔 확인값') && observation(service,row)).at(-1)
      service.lastObservation = saved || null
      panel.innerHTML = observationDetail(observation(service))
      if (data.services.includes(service)) {
        const currentCard = main.querySelector(`[data-service="${id}"]`)
        if (currentCard) currentCard.outerHTML = card(overviewItem(service))
      }
    } catch (error) {
      if (error.name !== 'AbortError' && panel.isConnected) panel.textContent = '이전 집계를 불러오지 못했습니다.'
    }
  }
  function openDetail(id,button) {
    const service = data.services.find(value => value.definition.id === id)
    if (!service) return
    selectedId = id; opener = button
    byId('au-detail-title').textContent = service.definition.name
    const period = new Intl.DateTimeFormat('ko-KR',{timeZone:service.definition.timeZone,year:'numeric',month:'long'}).format(new Date(service.periodStart))
    const code = failure(service)
    const legacy = code === 'unknown' && !('lastObservation' in service)
    const previous = service.lastObservation || code
      ? `<section class="au-previous" aria-live="polite">${legacy ? '<span class="admin-skeleton" aria-label="이전 집계 조회 중"></span>' : observationDetail(observation(service))}</section>` : ''
    const context = code
      ? `<p class="au-notice">${reasons.get(code)[1]} 사용량 조회 결과만으로 실제 기능의 작동 여부는 알 수 없습니다. ${billingLink(code)}</p>`
      : `<p class="au-notice">${escape(service.message)}</p><p class="au-detail-meta">${escape(period)} · ${escape(service.definition.timeZone)} 월 경계 기준<br>집계 기준 · ${escape(service.source || '연결 전')}<br>범위 · ${escape(service.scope || '연결 후 표시')}<br>마지막 집계 · ${date(service.asOf)}${service.asOf ? ' KST' : ''}</p>`
    byId('au-detail-body').innerHTML = `${state(service)}${context}${previous}<label class="au-select-label" for="au-metric">확인할 API 항목<select id="au-metric">${service.metrics.map(item => `<option value="${escape(item.definition.id)}">${escape(item.definition.name)}</option>`).join('')}</select></label><div id="au-metric-detail"></div>${billingDetail(service)}<section class="au-detail-section"><h3>집계와 요금 적용 기준</h3><ul>${service.definition.notes.map(note=>`<li>${escape(note)}</li>`).join('')}</ul><p><a class="au-external" href="${escape(service.definition.consoleUrl)}" target="_blank" rel="noreferrer">공급자 콘솔에서 확인 ↗</a></p></section>`
    if (legacy) void loadLegacyObservation(service, byId('au-detail-body').querySelector('.au-previous'))
    byId('au-metric').addEventListener('change',event=>renderMetric(service,event.target.value),{signal:events.signal})
    renderMetric(service,service.metrics[0].definition.id)
    dialog.showModal(); dialog.scrollTop = 0; byId('au-close').focus()
  }
  function scheduleEstimate() {
    ++estimateSequence; clearTimeout(estimateTimer)
    byId('au-estimate').textContent = '계산 중...'
    estimateTimer = setTimeout(calculate,200)
  }
  async function calculate() {
    const sequence = ++estimateSequence, output = byId('au-estimate')
    const raw = byId('au-quantity').value
    if (!/^\d+$/.test(raw) || Number(raw) > 1000000000000) { output.textContent = '0부터 1조까지의 정수를 입력해 주세요.'; return }
    const params = new URLSearchParams({metric:byId('au-metric').value,quantity:raw,includeFree:String(byId('au-free').checked)})
    try {
      const result = await json(`/api/admin/v1/api-usage/estimate?${params}`)
      if (sequence !== estimateSequence || events.signal.aborted) return
      output.innerHTML = `${result.period === 'day' ? '이 하루의' : '이 한 달의'} 예상 비용<strong>${result.cost == null ? '요금 확인 필요' : money(result.cost,result.currency)}</strong><small>무료 적용 ${number(result.freeApplied)} · 초과 ${number(result.overage)} · 세금·추가 크레딧 제외</small>`
    } catch (error) { if (sequence === estimateSequence && error.name !== 'AbortError') output.textContent = '요금을 계산하지 못했습니다. 사용량을 다시 입력해 주세요.' }
  }
  async function bootstrap() {
    try {
      if (!await AdminAuth.start(main) || events.signal.aborted) return
      authorized = true
      await load()
      if (!events.signal.aborted) timer = setInterval(()=>{ if (!document.hidden) void load() },300000)
    } catch (error) {
      if (error.name === 'AbortError' || !main.isConnected) return
      const status = byId('au-status')
      status.hidden = false
      status.textContent = '화면을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'
    }
  }
  main.addEventListener('click',event=>{
    const quotaButton = event.target.closest('[data-quota]')
    if (quotaButton) showQuota(quotaButton.dataset.quota,quotaButton)
    const button = event.target.closest('[data-detail]')
    if (button) openDetail(button.dataset.detail,button)
  },{signal:events.signal})
  tabs.forEach((tab,index)=>{
    tab.addEventListener('click',()=>selectTab(tab),{signal:events.signal})
    tab.addEventListener('keydown',event=>{
      const next = event.key==='ArrowRight' ? (index+1)%tabs.length : event.key==='ArrowLeft' ? (index+tabs.length-1)%tabs.length : event.key==='Home' ? 0 : event.key==='End' ? tabs.length-1 : -1
      if(next<0) return
      event.preventDefault()
      selectTab(tabs[next],true)
    },{signal:events.signal})
  })
  const summaryToggle = byId('au-summary-toggle')
  summaryToggle.addEventListener('click', () => {
    const open = summaryToggle.getAttribute('aria-expanded') !== 'true'
    summaryToggle.setAttribute('aria-expanded', String(open))
    summaryToggle.textContent = open ? '상세 접기' : '상세 펼치기'
  }, {signal:events.signal})
  byId('au-close').addEventListener('click',()=>dialog.close(),{signal:events.signal})
  dialog.addEventListener('click',event=>{ if (event.target === dialog) { const box = dialog.getBoundingClientRect(); if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) dialog.close() } },{signal:events.signal})
  dialog.addEventListener('close',()=>{ ++estimateSequence; clearTimeout(estimateTimer); if (!byId('au-overview-panel').hidden) (opener?.isConnected ? opener : main.querySelector(`[data-detail="${selectedId}"]`))?.focus({preventScroll:true}) },{signal:events.signal})
  byId('api-usage-refresh').addEventListener('click',load,{signal:events.signal})
  document.addEventListener('admin:before-route-change',()=>{
    if (dialog.open) dialog.close()
    events.abort(); requests.abort(); clearInterval(timer); clearTimeout(estimateTimer)
  },{once:true,signal:events.signal})
  void bootstrap()
})()
