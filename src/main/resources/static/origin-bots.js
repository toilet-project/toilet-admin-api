(() => {
  const escape = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const formatter = new Intl.NumberFormat('ko-KR');
  const number = v => formatter.format(v || 0);
  const when = v => v ? new Intl.DateTimeFormat('ko-KR', {timeZone:'Asia/Seoul', month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)) : '—';
  const verification = {verified:'공식 IP 확인', declared:'이름만 확인', unmatched:'공식 IP 불일치'};
  const paths = {home:'홈',toilet_detail:'화장실 상세',regions:'지역 페이지',sitemap:'사이트맵',robots:'robots.txt',toilets_api:'화장실 API',analytics_api:'분석 이벤트 API',auth_api:'인증 API',admin:'관리자 API',assets:'정적 파일',other:'기타 경로'};

  // Bot names describe a declared purpose. Only the verification field represents an IP check.
  const botKinds = {
    search: {label:'검색엔진', bots:['Naver Yeti','Googlebot','Bingbot','Applebot','Baiduspider','YandexBot','YandexRenderResources','PetalBot'], icon:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6'},
    'ai-search': {label:'AI 검색', bots:['OAI-SearchBot','Claude-SearchBot','Meta-WebIndexer','ExaSearchBot','PerplexityBot','DuckAssistBot'], icon:'M10 3Q11 12 19 13Q11 14 10 22Q9 14 2 13Q9 12 10 3ZM19 2v6m-3-3h6'},
    'ai-crawl': {label:'AI 수집', bots:['GPTBot','ClaudeBot','Meta-ExternalAgent'], icon:'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5'},
    user: {label:'요청 대행', bots:['ChatGPT-User','Claude-User','ExaUser'], icon:'M4 4l16 7-7 2-2 7zM14 14l6 6'},
    seo: {label:'SEO 분석', bots:['AhrefsBot','AhrefsSiteAudit'], icon:'M4 3v17h17M9 15v-5m5 5V5m5 10V8'},
    crawler: {label:'웹 수집', bots:['ElevenLabsCrawler','Bytespider','Amazonbot','CCBot'], icon:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M2 12h20M12 2q-8 10 0 20 8-10 0-20'},
    automation: {label:'자동 실행', bots:['HeadlessChrome'], icon:'M3 4h18v16H3zM3 9h18M10 12l5 3-5 3Z'},
    ads: {label:'광고', bots:['Naver Ads-Naver','AdsBot-Google'], icon:'M3 9v6h5l12 5V4L8 9zM8 9v6l2 6'},
    preview: {label:'미리보기', bots:['Facebook Preview'], icon:'M10 14l4-4m-2-3 3-3a4 4 0 0 1 6 6l-4 4m-5 3-3 3a4 4 0 0 1-6-6l4-4'},
    unknown: {label:'유형 미확인', bots:[], icon:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M9 9a3 3 0 1 1 4 3l-1 1v1M12 17v.5'},
    other: {label:'기타', bots:[], icon:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M8 12h.1M12 12h.1M16 12h.1'}
  };
  const kindsByName = new Map(Object.entries(botKinds).flatMap(([key,kind]) => kind.bots.map(name => [name,key])));
  const kindOf = name => name.startsWith('Auto:') ? 'unknown' : kindsByName.get(name) || 'other';
  const displayName = name => name.startsWith('Auto:') ? name.slice(5) : name;
  const hourMs = 3600000;
  const midnight = date => Date.parse(date + 'T00:00:00+09:00');
  const dayBefore = day => new Date(Date.parse(day+'T00:00:00Z') - 24 * hourMs).toISOString().slice(0,10);
  const groupKey = row => row.bot + '|' + row.verification;
  const rate = (count,total) => !total ? '—' : !count ? '0%' :
    count * 10000 < total ? '<0.01%' : number(Math.round(count*10000/total)/100) + '%';

  // Compare completed KST hours only. A zero baseline is not an infinite increase.
  function change(now, previous) {
    const difference = now - previous;
    const percent = previous ? Math.round(difference * 100 / previous) : null;
    const text = percent == null ? now ? '신규' : '—' :
      (percent > 0 ? '+' : '') + number(percent) + '%';
    return {text, difference, surge:difference >= 100 && now >= 2 * previous};
  }
  function changeMarkup(trend) {
    const text = escape(trend.text);
    return `<span ${trend.surge?'data-surge aria-label="급증 '+text+'"':''}>${text}</span>`;
  }
  function compareDay(report, prior) {
    const day = report.to, before = dayBefore(day);
    const cutoff = Math.min(Date.parse(report.generatedAt),report.reviewUntil ?? Infinity);
    const hours = Math.min(24, Math.floor((cutoff - midnight(day)) / hourMs));
    const missingReason = !Number.isFinite(hours) || hours <= 0 ? '완료된 시간대 없음' :
      report.status !== 'OK' || report.partial || report.reviewIncomplete || prior?.reviewIncomplete ? '기록 미확정' :
      !prior || prior.status !== 'OK' || prior.partial || prior.from > before || prior.to < before ||
      Date.parse(prior.startedAt) > midnight(before) ||
      !(Date.parse(prior.generatedAt) >= midnight(before) + hours * hourMs) ? '전일 기록 부족' : '';
    const short = date => date.slice(5).replace('-','.');
    const span = missingReason || (short(day)+' 전일 대비 · '+(hours === 24 ? '하루 전체' : '00–'+String(hours).padStart(2,'0')+'시'));
    function totalFor(data, date) {
      const totals = new Map(), until = midnight(date) + hours * hourMs;
      for (const row of data.rows) {
        if (row.day !== date || Date.parse(row.hour) >= until) continue;
        const key = groupKey(row);
        totals.set(key,(totals.get(key)||0)+row.count);
      }
      return totals;
    }
    const today = !missingReason && totalFor(report,day);
    const yesterday = !missingReason && totalFor(prior,before);
    return {span, get(key) {
      if (missingReason) return {text:'—',title:missingReason};
      const a = today.get(key)||0, b = yesterday.get(key)||0;
      const result = change(a,b);
      if (result.text.length > 8) result.text = new Intl.NumberFormat('ko-KR',{notation:'compact',maximumSignificantDigits:3}).format(a/b)+'배';
      return {...result,title:span+' · '+short(before)+' '+number(b)+'건 → '+short(day)+' '+number(a)+'건'};
    }};
  }

  // Older admin servers also expose single-day reads. A failed comparison
  // must leave the selected day's report usable.
  async function previousReport(report, current) {
    if (report.from !== report.to) return report;
    if (report.partial || report.status !== 'OK') return null;
    const date = dayBefore(report.to);
    try {
      const params = new URLSearchParams({range:'custom',from:date,to:date});
      const res = await fetch('/api/admin/v1/service-analytics/origin-bots?'+params,
        {credentials:'include',signal:AbortSignal.any([current.signal,AbortSignal.timeout(3500)])});
      if (!res.ok) return null;
      const data = await res.json();
      return data.from === date && data.to === date && Array.isArray(data.rows) ? data : null;
    } catch { return null; }
  }
  function purpose(name) {
    const key = kindOf(name), {label,icon} = botKinds[key];
    return `<span class="bot-kind" data-kind="${key}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icon}"/></svg>${label}</span>`;
  }

  function series(report, rows) {
    const hourly = report.from === report.to;
    const hour = 3600000, day = 24 * hour, interval = hourly ? hour : day;
    const start = midnight(report.from), end = midnight(report.to) + day;
    const last = Date.parse(report.generatedAt), first = Date.parse(report.startedAt);
    const points = Array.from({length:(end-start)/interval}, (_,i) => {
      const at = start + i * interval;
      const key = hourly ? String(i).padStart(2,'0') + ':00' : new Date(at + 9*hour).toISOString().slice(0,10);
      const state = at > last ? '수집 전' : at+interval > last ? '집계 중' :
        report.partial || report.status === 'STALE' || at < first ? '기록 미확인' : '';
      return {key, state, total:0, client:0, server:0};
    });
    for (const row of rows) {
      const at = hourly ? Date.parse(row.hour) : midnight(row.day);
      const point = points[Math.floor((at-start)/interval)];
      if (!point) continue;
      point.total += row.count;
      if (row.status === 4) point.client += row.count;
      if (row.status === 5) point.server += row.count;
    }
    if (!hourly && report.status === 'OK' && !report.partial && !report.reviewIncomplete) {
      for (let i=1;i<points.length;i++) {
        const p=points[i], previous=points[i-1];
        if (!p.state && !previous.state && (!report.reviewUntil || midnight(p.key)+day <= report.reviewUntil)) p.change=change(p.total,previous.total);
      }
    }
    return points;
  }

  const missing = p => !p.total && p.state;
  // Preserve the variation of low-volume bots even beside the busiest crawler.
  // Each row uses its own peak, the detail chart supplies the absolute counts.
  function miniTrend(report, group, name) {
    const points = series(report, group);
    const peak = Math.max(1, ...points.map(p => p.total));
    const bars = points.map(p => {
      const label = missing(p) ? p.state : number(p.total) + '건' + (p.state === '집계 중' ? ' · 집계 중' : p.change?.surge ? ' · 급증 '+p.change.text : '');
      const height = p.total ? Math.max(2,Math.round(23 * p.total / peak)) : 1;
      return `<i ${p.change?.surge ? 'data-surge' : ''} title="${escape(p.key)} · ${label}" ${missing(p) ? 'class="gap"' : `style="height:${height}px"`}></i>`;
    }).join('');
    return `<span aria-hidden="true" class="bot-kind bot-mini" data-kind="${kindOf(name)}">${bars}</span>`;
  }

  // Keep familiar bot colours when the sort order changes or lines are hidden.
  const lineColors = ['#267563','#526ab0','#ad672e','#81549a','#287f98','#b34e68','#748032','#5b6d85'];
  const colorOrder = new Map(['Meta-WebIndexer','OAI-SearchBot','ExaSearchBot','GPTBot','ExaUser',
    'Claude-SearchBot','ElevenLabsCrawler','ChatGPT-User'].map((name,i)=>[name,i]));
  const aiKinds = new Set(['ai-search','ai-crawl','user']);
  const isAI = name => aiKinds.has(kindOf(name)) || name === 'ElevenLabsCrawler';
  function comparisonLines(report,rows,filters) {
    const byName = new Map();
    for (const row of rows) {
      const entry = byName.get(row.bot) || {name:row.bot,entries:[],total:0};
      entry.entries.push(row);
      entry.total += row.count;
      byName.set(row.bot,entry);
    }
    const ranked = [...byName.values()].sort((a,b)=> b.total-a.total || a.name.localeCompare(b.name));
    const ai = ranked.filter(entry=>isAI(entry.name));
    const mode = !ai.length && filters.mode === 'ai' ? 'top' :
      filters.mode || (filters.kind || !ai.length ? 'top' : 'ai');
    const list = mode === 'total' ? [] : (mode === 'custom' ? filters.custom.map(name=>byName.get(name) || {name,total:0,entries:[]}) :
      mode === 'ai' ? ai : ranked).slice(0,6);
    const used = new Set(list.map(r=>colorOrder.get(r.name)).filter(i=>i!=null));
    const lines = list.map(entry=>{
      const index = colorOrder.get(entry.name) ?? lineColors.findIndex((_,i)=>!used.has(i));
      used.add(index);
      return {...entry,color:lineColors[index],points:series(report,entry.entries)};
    });
    if (lines.length && lines.every(l=>filters.hidden.has(l.name))) filters.hidden.clear();
    return {lines,mode,ranked};
  }

  function lineChart(lines, limit) {
    const paths = lines.map(({name,color,points})=>{
      let path='', open=false;
      points.forEach((p,i)=>{
        if (missing(p) || p.state==='집계 중') { open=false; return; }
        const x=(i+.5)*1000/points.length, y=300*(1-p.total/limit);
        path += (open?'L':'M')+x.toFixed(2)+' '+y.toFixed(2);
        open=true;
      });
      return `<g data-series="${escape(name)}"><path stroke="${color}" d="${path}" stroke-width="2.3" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" fill="none"/></g>`;
    });
    return `<svg viewBox="0 0 1000 300" preserveAspectRatio="none" aria-hidden="true">${paths.join('')}</svg>`;
  }

  function chooseLines(host, ranked, lines, apply) {
    const chosen = new Set(lines.map(l=>l.name));
    const picker = host.querySelector('[data-pick-series]');
    if (!picker) return;
    picker.onclick = () => {
      const dialog = document.createElement('dialog');
      dialog.className = 'analytics-detail-popover bot-picker';
      dialog.setAttribute('aria-label','비교할 봇 선택');
      dialog.innerHTML = `<form method="dialog"><h2>비교할 봇 선택</h2><button>취소</button></form>
        <p>최대 6개까지 같은 눈금으로 비교합니다.</p>
        <section>${ranked.map(({name,total})=>`<label><input type="checkbox" value="${escape(name)}" ${chosen.has(name)?'checked':''}><span>${escape(displayName(name))}</span><small>${number(total)}건</small></label>`).join('')}</section>
        <footer><button type="button" data-clear>선택 해제</button><button type="button" data-apply>비교하기</button></footer>`;
      host.append(dialog);
      const inputs = [...dialog.querySelectorAll('input')], submit = dialog.querySelector('[data-apply]');
      const checked = () => inputs.filter(i=>i.checked).map(i=>i.value);
      const sync = () => {
        const n=checked().length;
        inputs.forEach(i=>i.disabled = n>=6 && !i.checked);
        submit.textContent = n===1 ? '개별 추이 보기' : '비교하기 ('+n+'/6)';
        submit.disabled = !n;
      };
      dialog.onchange=sync;
      dialog.querySelector('[data-clear]').onclick=()=>{inputs.forEach(i=>i.checked=false);sync();};
      submit.onclick=()=>{const names=checked();dialog.close();apply(names);};
      dialog.onclose=()=>dialog.remove();
      sync();
      dialog.showModal();
    };
  }

  function drawTrend(host, report, rows, filters, reset, redraw) {
    const {selected,bot,kind,check} = filters;
    const hourly = report.from === report.to, name = selected || bot;
    const {lines,mode,ranked} = name ? {lines:[],mode:filters.mode,ranked:[]} : comparisonLines(report,rows,filters);
    const compare = !name && mode !== 'total' && lines.length > 0;
    const visible = compare ? lines.filter(l=>!filters.hidden.has(l.name)) : [];
    const matched = name ? rows.filter(r => r.bot === name) : compare ? visible.flatMap(l=>l.entries) : rows;
    const mixed = name && new Set(matched.map(r => r.verification)).size > 1;
    const points = series(report, matched);
    const total = key => points.reduce((sum,p) => sum + p[key],0);
    const count = total('total'), client = total('client'), server = total('server');
    const unknown = !count && points.some(missing);
    const scale = Math.max(1,...(compare ? visible.flatMap(l=>l.points) : points).map(p => p.total));
    const unit = Math.pow(10,Math.max(0,Math.floor(Math.log10(scale))-1));
    const limit = Math.ceil(scale/(2*unit)) * 2*unit;
    const tickStep = points.length <= 7 ? 1 : Math.ceil((points.length-1)/5);
    const brief = key => hourly ? key : key.slice(5).replace('-','.');
    const describe = p => missing(p) ? `${p.key} · ${p.state}` :
      `${p.key}${p.state==='집계 중'?' 집계 중':''} · 요청 ${number(p.total)} · 4xx ${number(p.client)} · 5xx ${number(p.server)}`;
    const peak = points.reduce((best,p,i) => p.change?.surge &&
      (best < 0 || p.change.difference > points[best].change.difference) ? i : best,-1);
    const title = displayName(name || '') || (kind ? botKinds[kind].label : '전체 봇');
    const status = check ? verification[check] : mixed ? '식별 상태 합산' : '';
    const legend = lines.map(line=>{
      const shown = !filters.hidden.has(line.name);
      return `<button type="button" data-series-toggle="${escape(line.name)}" aria-pressed="${shown}" style="--ink:${line.color}"
        title="${escape(displayName(line.name))} · 기간 합계 ${number(line.total)}건 · 클릭하여 표시 전환">
        <i></i><span>${escape(displayName(line.name))}</span><b></b></button>`;
    }).join('');
    const bars = points.map((p,i) => {
      const gap = missing(p);
      const label = i === points.length-1 || (i % tickStep === 0 && points.length-1-i >= tickStep * .6);
      const mark = (key,n) => n ? `<i class="response-${key}" style="height:${100*n/limit}%"></i>` : '';
      const details = compare ? visible.map(l=>displayName(l.name)+' '+(missing(l.points[i]) ? '미확정' : number(l.points[i].total))).join(', ') : '';
      const dots = visible.map(l=>{
        const value = l.points[i];
        if (missing(value)) return '';
        const isolated = (!i || missing(l.points[i-1])) && (!l.points[i+1] || missing(l.points[i+1]) || l.points[i+1].state === '집계 중');
        return `<em class="${value.state==='집계 중'?'pending':isolated?'isolated':''}" style="--ink:${l.color};bottom:${value.total*100/limit}%"></em>`;
      }).join('');
      return `<button type="button" data-bot-point="${p.key}" aria-label="${escape(describe(p)+(details?' · '+details:''))}" tabindex="-1"
        data-requests="${gap?'':p.total}" data-4xx="${gap?'':p.client}" data-5xx="${gap?'':p.server}"
        class="${gap?'gap':compare ? p.state==='집계 중'?'pending':'' : p.total?'':'zero'}" ${p.change?.surge ? 'data-surge' : ''}>
        ${compare ? dots : mark('rest',p.total-p.client-p.server)+mark('4xx',p.client)+mark('5xx',p.server)}
        ${label?`<span>${brief(p.key)}</span>`:''}
      </button>`;
    }).join('');
    const metric = (label,n,cls) => `<strong><small><i class="response-${cls}"></i>${label}</small>${unknown?'—':number(n)}</strong>`;
    const controls = `<select data-trend-mode aria-label="그래프 표시">
      <option value="ai" ${mode==='ai'?'selected':''} ${ranked.some(entry=>isAI(entry.name))?'':'disabled'}>AI 봇 비교</option>
      <option value="top" ${mode==='top'?'selected':''}>상위 봇 비교</option>
      <option value="total" ${mode==='total'?'selected':''}>요청 합계</option>
      ${mode==='custom'?'<option value="custom" selected>직접 비교</option>':''}</select>
      <button type="button" class="analytics-link" data-pick-series ${ranked.length?'':'disabled'}>봇 선택</button>`;
    host.innerHTML = `<article class="analytics-panel bot-trend" data-chart="${compare?'lines':'bars'}" data-selected-bot="${escape(name)}" data-interval="${hourly?'hour':'day'}">
      <header><h2>${hourly?'시간대별':'일별'} 요청 추이</h2>
        ${name ? `<span aria-live="polite">${escape(title)}${status?' · '+status:''}</span>
        <button type="button" class="analytics-link" data-bot-all>${mode==='total'?'합계로 돌아가기':'비교로 돌아가기'}</button>` : controls}
      </header>
      ${compare ? `<div class="bot-legend">${legend}</div>` : `<div class="bot-metrics">
        <strong><small>전체 요청</small>${unknown?'—':number(count)}</strong>
        ${metric('1–3xx',count-client-server,'rest')}${metric('4xx',client,'4xx')}${metric('5xx',server,'5xx')}
        <strong class="bot-rate"><small>서버 오류율</small>${unknown?'—':escape(rate(server,count))}</strong>
      </div>`}
      <div class="bot-plot" role="group" aria-label="요청 수 · 한국 시간 기준. 좌우 방향키로 구간별 요청 확인">
        ${[0,.5,1].map(t=>`<div class="bot-guide" style="bottom:${100*t}%"><span>${number(t*limit)}</span></div>`).join('')}
        ${compare ? lineChart(visible,limit) : ''}${bars}
        ${!count?`<p>${unknown?'확인할 수 있는 요청 기록이 없습니다.':'선택 조건에 해당하는 요청이 없습니다.'}</p>`:''}
      </div>
      <output></output>
      <div class="bot-caption">${compare?(mode==='custom'?'선택한 봇':`상위 ${lines.length}개`)+' · ':''}${hourly?escape(report.from):escape(report.from+' ~ '+report.to)} · KST${points.some(missing)?' · 빗금은 집계 미확정':''}
        ${peak < 0 ? '' : `<button type="button" class="analytics-link" data-peak="${peak}">${brief(points[peak].key)} 급증 +${number(points[peak].change.difference)}건</button>`}</div>
    </article>`;
    const buttons = [...host.querySelectorAll('[data-bot-point]')];
    if (!buttons.length) return;
    const readout = host.querySelector('output');
    const toggles = [...host.querySelectorAll('[data-series-toggle]')];
    const chooser = host.querySelector('[data-trend-mode]');
    if (chooser) {
      chooser.onchange = () => {
        filters.mode = chooser.value;
        filters.hidden.clear();
        redraw();
        host.querySelector('[data-trend-mode]').focus({preventScroll:true});
      };
      chooseLines(host,ranked,compare?visible:[], names=>{
        if (names.length === 1) {
          filters.selected = names[0];
          redraw();
          host.querySelector('[data-bot-all]').focus({preventScroll:true});
          return;
        }
        filters.mode='custom';
        filters.custom=names;
        filters.hidden.clear();
        redraw();
        host.querySelector('[data-pick-series]').focus({preventScroll:true});
      });
    }
    let active = buttons[0];
    function highlight(i) {
      active.tabIndex = -1;
      active = buttons[i];
      active.tabIndex = 0;
      toggles.forEach((button,n)=>{
        const p = lines[n].points[i];
        button.querySelector('b').textContent = filters.hidden.has(lines[n].name) || missing(p) ? '—' : number(p.total);
      });
      readout.textContent = (compare ? '표시 합계 · ' : '') + describe(points[i]);
    }
    buttons.forEach((button,i) => {
      button.onpointerenter = button.onfocus = button.onclick = () => highlight(i);
      button.onkeydown = e => {
        const index = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:buttons.length-1}[e.key];
        if (index === undefined) return;
        e.preventDefault();
        buttons[index]?.focus();
      };
    });
    const completed = points.findLastIndex(p => !missing(p) && p.state !== '집계 중');
    highlight(completed >= 0 ? completed : Math.max(0,points.findLastIndex(p=>!missing(p))));
    toggles.forEach((button,i)=>{
      button.onclick=()=>{
        const key=lines[i].name;
        if (filters.hidden.has(key)) filters.hidden.delete(key);
        else if (visible.length>1) filters.hidden.add(key);
        else filters.hidden.clear();
        const index=buttons.indexOf(active);
        redraw();
        host.querySelectorAll('[data-series-toggle]')[i].focus({preventScroll:true});
        host.querySelectorAll('[data-bot-point]')[index].click();
      };
    });
    if (peak >= 0) host.querySelector('[data-peak]').onclick = () => buttons[peak].focus();
    const all = host.querySelector('[data-bot-all]');
    if (all) all.onclick = reset;
  }
  let controller;
  function cancel() { controller?.abort(); }
  function detail(id, button, title, content) {
    return `<button type="button" class="analytics-link" data-bot-detail="${id}" aria-haspopup="dialog">${button}</button>
      <dialog id="${id}" class="analytics-detail-popover" aria-labelledby="${id}-title">
        <form method="dialog"><h2 id="${id}-title">${title}</h2><button autofocus>닫기</button></form>
        ${content}
      </dialog>`;
  }
  function bindDetails(panel) {
    panel.querySelectorAll('[data-bot-detail]').forEach(button => {
      button.onclick = () => panel.querySelector('#' + button.dataset.botDetail).showModal();
    });
  }
  function skeleton(title) {
    return `<article class="analytics-panel bot-loading" role="status"><h2>${title}</h2>
      <div class="admin-skeleton"></div><span class="analytics-empty">집계를 불러오고 있습니다.</span></article>`;
  }
  async function show(host, query) {
    cancel(); controller = new AbortController(); const current = controller;
    host.innerHTML = `<section data-origin-log>${skeleton('미니 PC 봇 접근')}</section><section class="bot-side"><div data-origin-trend id="origin-trend">${skeleton('봇 요청 추이')}</div><div data-automation-statistics></div></section>`;
    const originHost=host.querySelector('[data-origin-log]'), trendHost=host.querySelector('[data-origin-trend]');
    const unavailable = () => {
      trendHost.innerHTML = '<article class="analytics-panel"><header><h2>봇 요청 추이</h2></header><p class="analytics-empty">서버 로그를 불러오면 추이를 표시합니다.</p></article>';
    };
    void showAutomation(host.querySelector('[data-automation-statistics]'),query,current);
    try {
      const response = await fetch(`/api/admin/v1/service-analytics/origin-bots?${new URLSearchParams(query)}`, {credentials:'include', signal:current.signal});
      if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'auth' : 'load');
      const original = await response.json();
      let report = original;
      if (current !== controller || current.signal.aborted) return;
      if (!['OK','STALE'].includes(report.status)) {
        unavailable();
        originHost.innerHTML = `<article class="analytics-panel"><header><h2>미니 PC 봇 접근</h2></header><p class="analytics-empty">${escape(report.message)}</p><p>Cloudflare 차단 요청은 포함하지 않습니다. 수집기 미연결 상태는 봇 0건이 아닙니다.</p></article>`;
        return;
      }
      const review = window.OriginBotReview;
      let previous = original.from === original.to ? null : original;
      let comparison;
      function prepare() {
        report = review ? review.apply(original) : original;
        const prior = previous === original ? report : previous && review ? review.apply(previous) : previous;
        comparison = compareDay(report,prior);
      }
      prepare();
      const initial = {bot:'', kind:'', check:'', selected:'',mode:'',hidden:new Set(),custom:[]};
      const filters = host.botFilters ||= {...initial, hidden:new Set()};
      const draw = () => {
        const {bot,kind,check} = filters;
        const names = new Set(report.rows.map(r => r.bot));
        if (bot) names.add(bot);
        const rows = report.rows.filter(r => (!bot || r.bot === bot) && (!kind || kindOf(r.bot) === kind)
          && (!check || r.verification === check));
        const metric = key => {
          const count = rows.filter(r => !key || r.verification === key).reduce((n,r) => n+r.count,0);
          return !count && (report.partial || report.status === 'STALE') ? '—' : number(count);
        };
        const group = (key, collect = false) => {
          const result = new Map();
          for (const r of rows) {
            const k = key(r), v = result.get(k) || {key:k,count:0,first:r.first,last:r.last,server:0};
            if (collect) (v.rows ||= []).push(r);
            v.count += r.count; v.server += r.status === 5 ? r.count : 0;
            if (r.first < v.first) v.first = r.first; if (r.last > v.last) v.last = r.last;
            result.set(k,v);
          }
          return [...result.values()].sort((a,b) => b.count-a.count || a.key.localeCompare(b.key));
        };
        const groups = group(groupKey, true);
        const byPath = group(r => r.path);
        const hourly = report.from === report.to;
        const times = group(r => hourly ? r.hour : r.day).sort((a,b) => a.key.localeCompare(b.key));
        const max = Math.max(1,...times.map(r => r.count));
        const status = [report.status === 'STALE' && '수집 지연', report.partial && '부분 기록'].filter(Boolean).join(' · ');
        const details = `
          <p>${escape(report.message)} 조회 ${escape(report.from)} ~ ${escape(report.to)} · 마지막 수집 ${when(report.generatedAt)} KST</p>
          ${report.partial ? '<p>수집 시작·로그 교체·보관 기간·처리 지연으로 빠진 구간이 있을 수 있습니다. 빈 구간을 0건으로 해석하지 마세요.</p>' : ''}
          <p>전일 대비는 선택한 마지막 날과 하루 전을 비교합니다. 오늘은 한국 시간 기준으로 종료된 시간대만 양쪽에 포함합니다. 전일 0건에서 요청이 발생하면 ‘신규’로 표시합니다.</p>
          <p>전일의 2배 이상이면서 100건 이상 증가하면 ‘급증’으로 표시합니다. 일별 그래프는 하루가 끝난 구간만 비교합니다. 서버 오류율은 선택 기간 전체 요청 중 5xx 응답의 비율입니다.</p>
          <p>새 봇은 요청이 밝힌 제품명을 자동으로 분리합니다. 용도가 확인되지 않으면 ‘유형 미확인’으로 표시합니다. 이름을 구분하기 어렵거나 집계 한도를 넘은 요청은 Other bot에 포함됩니다.</p>
          ${review ? review.controls(report) : ''}
          <p>표의 작은 그래프는 각 행의 최댓값을 기준으로 표시합니다. 유형은 요청에 표시된 봇 이름을 기준으로 나눕니다. 요청 대행은 사용자를 대신해 페이지를 여는 도구입니다. 이름을 선택하면 해당 봇의 식별 상태를 합산해 추이를 표시합니다. 특정 상태만 보려면 식별 상태를 선택하세요.</p>
          <p>‘이름만 확인’은 요청이 해당 봇이라고 표명한 상태입니다. IP 불일치만으로 악성·사칭을 확정하지 않습니다. 일반 브라우저처럼 행동하는 미식별 봇은 이 목록에서 빠질 수 있습니다.</p>
          <p>기기·유입·방문 페이지 필터와 별개로, 서버에 도착한 요청만 집계합니다. 실제 색인·학습 여부를 증명하지 않습니다. 2xx에는 저장하지 않은 이벤트도 포함될 수 있습니다. 요청 건수를 방문 통계에서 그대로 빼지 않습니다.</p>`;
        const breakdown = `<p>${escape(displayName(bot) || botKinds[kind]?.label || '전체 봇')} · ${verification[check] || '전체 상태'} · ${escape(report.from)} ~ ${escape(report.to)} · KST</p>
          <h3>경로별 요청</h3>
          <div class="analytics-table-wrap"><table><thead><tr><th>경로</th><th>요청</th><th>마지막 접근</th></tr></thead>
            <tbody>${byPath.map(r => `<tr><td>${paths[r.key] || '기타 경로'}</td><td>${number(r.count)}</td><td>${when(r.last)}</td></tr>`).join('') || '<tr><td colspan="3">표시할 접근 기록이 없습니다.</td></tr>'}</tbody>
          </table></div>
          <h3>${hourly?'시간대별':'날짜별'} 요청</h3>
          <div class="origin-bot-times">${times.map(r => `<div><span>${escape(hourly ? when(r.key) : r.key)}</span><meter min="0" max="${max}" value="${r.count}" aria-label="${escape(r.key)} 요청 ${r.count}건"></meter><b>${number(r.count)}</b></div>`).join('') || '<p class="analytics-empty">표시할 접근 기록이 없습니다.</p>'}</div>`;
        originHost.innerHTML = `<article class="analytics-panel bot-report">
          <header><h2>미니 PC 봇 접근</h2><span class="${status?'bot-alert':''}">${status || (report.reviewLabel ? escape(report.reviewLabel) : '서버 요청 기준')}</span>
            <span class="bot-comparison-date">${comparison.span}</span></header>
          <div class="bot-metrics">
            <strong><small>서버 도착 요청</small>${metric()}</strong>
            <strong><small>공식 IP 확인</small>${metric('verified')}</strong>
            <strong><small>이름만 확인</small>${metric('declared')}</strong>
            <strong><small>공식 IP 불일치</small>${metric('unmatched')}</strong>
          </div>
          <div class="analytics-table-controls">
            <label><span>유형</span> <select id="origin-bot-kind"><option value="">전체 유형</option>${Object.entries(botKinds).map(([key,value]) => `<option value="${key}" ${key===kind?'selected':''}>${value.label}</option>`).join('')}</select></label>
            <label><span>봇</span> <select id="origin-bot-name"><option value="">전체 봇</option>${[...names].filter(name => !kind || kindOf(name)===kind).sort().map(name => `<option value="${escape(name)}" ${bot===name?'selected':''}>${escape(displayName(name))}</option>`).join('')}</select></label>
            <label><span>식별 상태</span> <select id="origin-bot-check"><option value="">전체 상태</option>${Object.entries(verification).map(([key,label]) => `<option value="${key}" ${key===check?'selected':''}>${label}</option>`).join('')}</select></label>
          </div>
          <div class="analytics-table-wrap" tabindex="0" role="region" aria-label="봇별 요청">
            <table class="bot-request-table"><thead><tr><th>봇 이름</th><th>유형</th><th>식별 상태</th><th>요청</th><th title="선택 기간 중 5xx 응답 비율">5xx 비율</th><th class="bot-spark-col" title="각 행의 최대 요청 수 기준"> ${hourly?'시간대별':'일별'} 추이</th><th title="${comparison.span}">전일 대비</th></tr></thead>
              <tbody>${groups.map(r => {
                const [name, state] = r.key.split('|');
                const trend = comparison.get(r.key);
                const title = escape(displayName(name));
                return `<tr title="최초 접근 ${when(r.first)} · 최근 접근 ${when(r.last)}">
                  <td><button type="button" class="analytics-link" data-origin-bot="${escape(name)}" aria-controls="origin-trend" aria-label="${title} 요청 추이 보기" title="${title} · 최근 ${when(r.last)}">${title}</button>
                    <small class="bot-condensed">${purpose(name)}</small>
                    <small class="bot-narrow is-${escape(state)}">${verification[state] || '미확인'}</small>
                  </td>
                  <td>${purpose(name)}</td>
                  <td><span class="is-${escape(state)}">${verification[state] || '미확인'}</span></td>
                  <td><strong>${number(r.count)}</strong></td>
                  <td class="bot-server-rate" title="5xx ${number(r.server)}건 / ${number(r.count)}건" data-errors="${r.server}">${escape(rate(r.server,r.count))}</td>
                  <td class="bot-spark-col">${miniTrend(report,r.rows,name)}</td>
                  <td class="bot-change" data-compare-key="${escape(r.key)}" title="${escape(trend.title)}">${changeMarkup(trend)}</td>
                </tr>`;
              }).join('') || '<tr><td colspan="7">선택한 조건의 요청 기록이 없습니다.</td></tr>'}</tbody>
            </table>
          </div>
          <footer><span>${when(report.generatedAt)} 수집</span>
            ${detail('bot-breakdown','경로·시간별 요청','경로·시간별 요청',breakdown)}
            ${detail('bot-criteria','집계 기준','봇 접근 집계 기준',details)}
          </footer>
        </article>`;
        bindDetails(originHost);
        review?.bind(originHost, () => {
          if (current !== controller || current.signal.aborted) return;
          Object.assign(filters,initial,{hidden:new Set()});
          prepare();
          draw();
        });
        const reflect = () => {
          originHost.querySelectorAll('[data-origin-bot]').forEach(button => {
            button.setAttribute('aria-pressed',String(button.dataset.originBot === (filters.selected || bot)));
          });
          drawTrend(trendHost,report,rows,filters,() => {
            filters.selected='';
            if (filters.bot) {
              filters.bot='';
              draw();
            } else reflect();
            (trendHost.querySelector('[data-trend-mode]') || originHost.querySelector('#origin-bot-kind')).focus({preventScroll:true});
          },reflect);
        };
        const change = (key,value) => {
          filters[key==='name'?'bot':key] = value;
          if (key === 'kind') filters.bot = '';
          if (key !== 'name') { filters.mode='';filters.hidden.clear(); }
          filters.selected = '';
          draw();
          originHost.querySelector('#origin-bot-'+key).focus();
        };
        originHost.querySelector('#origin-bot-kind').onchange = e => change('kind',e.target.value);
        originHost.querySelector('#origin-bot-name').onchange = e => change('name',e.target.value);
        originHost.querySelector('#origin-bot-check').onchange = e => change('check',e.target.value);
        originHost.querySelectorAll('[data-origin-bot]').forEach(button => {
          button.closest('tr').onclick = () => {
            filters.selected = button.dataset.originBot;
            reflect();
            if (window.matchMedia('(max-width: 1099px)').matches) {
              trendHost.scrollIntoView({block:'nearest'});
            }
          };
        });
        reflect();
      };
      draw();
      if (!previous && !original.partial && original.status === 'OK') {
        previous = await previousReport(original,current);
        if (!previous || current !== controller || current.signal.aborted) return;
        prepare();
        // Fill comparison cells without resetting keyboard focus, the selected chart or the scroll position.
        const caption = originHost.querySelector('.bot-comparison-date');
        if (caption) caption.textContent = comparison.span;
        const column = originHost.querySelector('.bot-request-table th:last-child');
        if (column) column.title = comparison.span;
        originHost.querySelectorAll('[data-compare-key]').forEach(cell => {
          const trend = comparison.get(cell.dataset.compareKey);
          cell.title = trend.title;
          cell.innerHTML = changeMarkup(trend);
        });
      }
    } catch(error) {
      if (error.name === 'AbortError' || current !== controller) return;
      unavailable();
      originHost.innerHTML = `<p class="analytics-error" role="alert">${error.message==='auth'?'관리자 로그인이 필요합니다.':'봇 접근 기록을 불러오지 못했습니다. 새로고침으로 다시 시도해 주세요.'}</p>`;
    }
  }
  const automationReasons={UA_SIGNAL:'요청 브라우저 정보의 자동화 표시',DISTRIBUTED_PASSIVE_PROFILE:'분산 접속 · 반복 브라우저 패턴 · 단일 조회',DISTRIBUTED_MOBILE_PASSIVE_PROFILE:'분산 모바일 접속 · 반복 브라우저 패턴 · 단일 조회',KNOWN_BULK_CLIENT:'반복 수집 클라이언트 패턴'};
  const automationKinds={UA_SIGNAL:'자동화 표시 있음 · 신원 인증 아님',PATTERN_INFERRED:'패턴 판별 · 운영 주체 미확인'};
  function sourceCatalog(report) {
    const sources=report.officialSources||[];
    const states={OK:'확인 완료',STALE:'과거 대조',UNAVAILABLE:'조회 실패',NOT_REPORTED:'조회 상태 미보고'};
    return `<h3>공개 IP 대조 범위 · 전체 봇 목록 아님${sources.length?` · ${number(sources.length)}개 파일 / ${number(new Set(sources.map(source=>source.provider)).size)}개 제공처`:''}</h3><p class="analytics-section-note">공개한 IP 목록이 있는 일부 서비스와 대조하는 범위입니다. 인터넷의 모든 검색·AI·자동화 도구 목록이 아닙니다. 목록에 없다는 이유만으로 악의적 접속·사칭이나 자동화라고 판정하지 않습니다. IP 대역 일치와 운영 주체의 신원 확인도 구분합니다.</p><div class="analytics-table-wrap"><table><thead><tr><th>제공처 · 목록</th><th>공식 출처</th><th>조회 상태</th><th>대역 개수</th><th>대조 파일 조회 시각</th></tr></thead><tbody>${sources.map(source=>`<tr><td>${escape(source.provider)}<small>${escape(source.title)}</small></td><td><a href="${escape(source.url)}" target="_blank" rel="noopener noreferrer">${escape(source.url)}</a></td><td>${escape(states[source.status]||'미확인')}</td><td>${source.prefixCount===null||source.prefixCount===undefined?'—':number(source.prefixCount)}</td><td>${when(source.fetchedAt)} KST<small>${escape(source.fetchedAt||'실제 조회 시각이 보고되지 않았습니다.')}</small></td></tr>`).join('')||'<tr><td colspan="5">이 응답은 출처 목록을 아직 제공하지 않습니다.</td></tr>'}</tbody></table></div>`;
  }
  async function showAutomation(host,query,current) {
    host.innerHTML = skeleton('통계 자동화 분류');
    try {
      const response=await fetch(`/api/admin/v1/service-analytics/automation-statistics?${new URLSearchParams(query)}`,{credentials:'include',signal:current.signal});
      if(!response.ok)throw new Error(response.status===401||response.status===403?'auth':'load');
      const report=await response.json();
      if(current!==controller||current.signal.aborted)return;
      if(!report.job||!report.coverage||!Array.isArray(report.rows)) {
        host.innerHTML=`<article class="analytics-panel"><header><h2>통계에서 분리한 자동화</h2></header>
          <p>${escape(report.message||'분류 집계를 준비하고 있습니다. 0건을 뜻하지 않습니다.')}</p>
          ${detail('bot-sources','공개 IP 대조 범위','공개 IP 대조 범위',sourceCatalog(report))}
        </article>`;
        bindDetails(host);
        return;
      }
      const plan=report.status==='PLAN'||report.job.applyMode==='plan',sum=(kind,key)=>report.rows.filter(row=>row.classification===kind).reduce((n,row)=>n+row[key],0);
      const groups=new Map();
      for(const row of report.rows) {
        const key=row.classification+'|'+row.reason,value=groups.get(key)||{classification:row.classification,reason:row.reason,sessions:0,events:0,views:0};
        for(const metric of ['sessions','events','views'])value[metric]+=row[metric];groups.set(key,value);
      }
      let status={READY:'통계 분리 적용',PLAN:'계획 검토 · 미반영',PARTIAL:'부분 기록',ERROR:'최근 작업 오류',STALE:'분류 작업 지연'}[report.status]||'상태 확인 필요';
      if(plan&&report.status!=='PLAN')status+=' · 계획 검토 · 미반영';
      const job=report.job,c=report.coverage;
      const criteria = `
        <p>${escape(report.message)}</p>
        <p>조회 ${escape(report.from)} ~ ${escape(report.to)} · 집계 갱신 ${when(report.generatedAt)} KST · ${plan?'예정 주기':'작업 주기'} ${number(job.intervalSeconds/60)}분 · 마지막 완료 ${when(job.lastCompletedAt)} KST</p>
        ${report.partial?'<p>부분 범위 또는 대조하지 못한 기록이 있습니다. 일반 방문이나 봇 0건으로 단정하지 않습니다.</p>':''}
        <p>작업 대조 범위 ${escape(c.from)} ~ ${escape(c.to)} · 이벤트 ${number(c.matchedEvents)} / ${number(c.totalEvents)}건 대조 · 미대조 ${number(c.unmatchedEvents)}건 · 연결 모호 ${number(c.ambiguousEvents)}건 · 범위 미확인 ${number(c.unaccountedEvents)}건</p>
        <p>공식 IP 대조는 별도 기준입니다. 패턴 판별은 운영 주체의 신원을 확인했다는 뜻이 아닙니다. 접속 제한 없이 통계만 분리하며 원본 이벤트는 보존합니다.</p>
        <p>요청 자동화 표시 · 세션은 브라우저 정보에 자동화 표시가 있는 세션입니다. ${plan?'패턴 분리 예정':'패턴으로 분리한'} 세션·조회·이벤트는 반복 접속 패턴에 근거합니다.</p>`;
      const breakdown = `
        <div class="bot-coverage">이벤트 대조 ${number(c.matchedEvents)} / ${number(c.totalEvents)}건 · 미대조 ${number(c.unmatchedEvents)}건</div>
        <div class="analytics-table-wrap" tabindex="0" role="region" aria-label="자동화 분류별 집계">
          <table><thead><tr><th>분류 · 확인 근거</th><th>세션</th><th>조회</th><th>이벤트</th></tr></thead>
            <tbody>${[...groups.values()].map(row=>`<tr>
              <td>${escape(automationKinds[row.classification]||'미확인')}<small>${escape(automationReasons[row.reason]||'근거 확인 필요')}</small></td>
              <td><strong>${number(row.sessions)}</strong></td><td>${number(row.views)}</td><td>${number(row.events)}</td>
            </tr>`).join('')||'<tr><td colspan="4">이 기간의 분류 집계가 없습니다. 작업 범위와 완료 상태를 함께 확인하세요.</td></tr>'}</tbody>
          </table>
        </div>
        <p>${when(job.lastCompletedAt)} 완료</p>
        ${criteria}`;
      host.innerHTML = `<article class="analytics-panel automation-statistics">
        <header><h2>통계 자동화 분류</h2><span class="${report.status!=='READY'||plan||report.partial?'bot-alert':''}">${escape(status)}${report.partial && report.status!=='PARTIAL'?' · 부분 기록':''}</span>
          ${detail('bot-automation','분류 상세','통계 자동화 분류',breakdown)}
          ${detail('bot-sources','공개 IP 대조 범위','공개 IP 대조 범위',sourceCatalog(report))}
        </header>
        <div class="bot-metrics">
          <strong><small>자동화 표시 세션</small>${number(sum('UA_SIGNAL','sessions'))}</strong>
          <strong><small>패턴 분류 세션</small>${number(sum('PATTERN_INFERRED','sessions'))}</strong>
          <strong><small>패턴 분류 조회</small>${number(sum('PATTERN_INFERRED','views'))}</strong>
          <strong><small>패턴 분류 이벤트</small>${number(sum('PATTERN_INFERRED','events'))}</strong>
        </div>
      </article>`;
      bindDetails(host);
    } catch(error) {
      if(error.name==='AbortError'||current!==controller)return;
      host.innerHTML=`<article class="analytics-panel"><header><h2>통계에서 분리한 자동화</h2></header><p class="analytics-error">${error.message==='auth'?'관리자 로그인이 필요합니다.':'자동화 분류 집계를 읽지 못했습니다. 0건이나 분류 완료를 뜻하지 않습니다.'}</p></article>`;
    }
  }
  window.OriginBotAnalytics = {show,cancel};
})();
