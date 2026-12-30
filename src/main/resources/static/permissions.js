const authPageRoot = document.getElementById('security-shell')
const el = (id) => authPageRoot.querySelector('#'+id)
const API_BASE = 'https://api.geupddong.com'
const PAGE_SIZE = globalThis.AdminLoading?.rows(58, 408) ?? 20
let profile = null, userPage = 0, userSearchTimer
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character])
const date = (value) => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '-'
const seoulDateValue = (value) => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value); const part = (type) => parts.find((item) => item.type === type).value; return `${part('year')}-${part('month')}-${part('day')}` }
const actionLabel = (action) => ({ ROLE_GRANTED: '권한 부여', ROLE_REVOKED: '권한 회수', REPORT_APPROVED: '제보 승인', REPORT_REJECTED: '제보 반려', USER_SUSPENDED: '사용자 정지', REVIEW_DELETED: '리뷰 삭제', ANNOUNCEMENT_CREATED: '공지 등록', ANNOUNCEMENT_UPDATED: '공지 수정' })[action] || action
const statusLabel = (status) => ({ ACTIVE: '활성', SUSPENDED: '정지', WITHDRAWN: '탈퇴' })[status] || status
function pageNav(targetId, current, total, loader) { const target = el(targetId); target.replaceChildren(); if (total <= 1) return; [['이전', current > 0, current - 1], [`${current + 1} / ${total}`, false], ['다음', current < total - 1, current + 1]].forEach(([label, enabled, page], index) => { const node = document.createElement(index === 1 ? 'span' : 'button'); node.textContent = label; if (index !== 1) { node.type = 'button'; node.className = 'secondary-button'; node.disabled = !enabled; node.addEventListener('click', () => void loader(page)) } target.append(node) }) }
function userQuery(page) { return new URLSearchParams({ keyword: el('user-keyword').value.trim(), role: el('user-role').value, status: el('user-status').value, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) }) }
function renderUsers(items) { const body = el('user-list'); body.replaceChildren(); if (!items.length) { body.innerHTML = '<tr><td colspan="6">조건에 맞는 사용자가 없습니다.</td></tr>'; return } items.forEach((user) => { const admin = user.roles.includes('ADMIN'); const own = String(user.id) === String(profile.userId); const tr = document.createElement('tr'); tr.innerHTML = `<td><strong>${escapeHtml(user.displayName || `사용자 #${user.id}`)}</strong><small>#${user.id}</small></td><td>${escapeHtml(user.email || '-')}</td><td><span class="account-status ${String(user.status).toLowerCase()}">${statusLabel(user.status)}</span></td><td>${user.roles.map((role) => `<span class="role-badge ${role.toLowerCase()}">${role}</span>`).join(' ')}</td><td>${escapeHtml(date(user.lastLoginAt))}</td><td></td>`; const button = document.createElement('button'); button.type = 'button'; button.className = admin ? 'danger-outline-button' : 'secondary-button'; button.textContent = admin ? '권한 회수' : '관리자 부여'; button.disabled = own && admin; button.title = own && admin ? '자신의 관리자 권한은 회수할 수 없습니다.' : ''; button.addEventListener('click', () => void changeAdminRole(user, !admin)); tr.lastElementChild.append(button); body.append(tr) }) }
async function changeAdminRole(user, grant) { const verb = grant ? '부여' : '회수'; if (!window.confirm(`${user.displayName || `사용자 #${user.id}`}의 관리자 권한을 ${verb}할까요?`)) return; try { const response = await fetch(`${API_BASE}/api/admin/v1/security/users/${user.id}/admin-role`, { method: grant ? 'POST' : 'DELETE', credentials: 'include' }); const data = await response.json().catch(() => null); if (!response.ok) throw new Error(data?.error?.message || `관리자 권한 ${verb}에 실패했습니다.`); if (!authPageRoot.isConnected || !profile) return; auditDirty = true; channels.get('audit')?.abort(); await loadUsers(userPage); if (!el('audit-list').closest('section').inert) await loadAuditLogs(0) } catch (error) { window.alert(error.message) } }
function auditQuery(page) { return new URLSearchParams({ from: el('audit-from').value, to: el('audit-to').value, action: el('audit-action').value, actorUserId: el('audit-actor').value, targetType: el('audit-target').value, sort: el('audit-sort').value, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) }) }
function detailText(raw) { if (!raw) return '-'; try { const value = JSON.parse(raw); const reasons = { SPAM:'광고·스팸', ABUSE:'욕설·혐오·괴롭힘', PERSONAL_INFORMATION:'개인정보 노출', IRRELEVANT:'화장실 이용과 무관한 내용', MANIPULATION:'반복·조작 리뷰' }; return Object.entries(value).map(([key, item]) => key === 'reason' && Object.hasOwn(reasons, item) ? `사유: ${reasons[item]}` : key === 'policyVersion' ? `가이드: ${item}` : `${key}: ${item}`).join(' · ') || '-' } catch { return raw } }
function renderAudit(items) { const body = el('audit-list'); body.replaceChildren(); if (!items.length) { body.innerHTML = '<tr><td colspan="5">조건에 맞는 감사 로그가 없습니다.</td></tr>'; return } items.forEach((log) => { const tr = document.createElement('tr'); tr.innerHTML = `<td>${escapeHtml(date(log.createdAt))}</td><td><strong>${escapeHtml(log.actorDisplayName)}</strong><small>${log.actorUserId ? `#${log.actorUserId}` : ''}</small></td><td><span class="audit-action ${String(log.action).toLowerCase()}">${escapeHtml(actionLabel(log.action))}</span></td><td>${escapeHtml(log.targetType)}${log.targetId ? ` #${log.targetId}` : ''}</td><td class="audit-detail">${escapeHtml(detailText(log.detailJson))}</td>`; body.append(tr) }) }
// Delay audit history until requested. Never leave role controls active for stale results.
const channels = new Map()
let auditDirty = true
async function loadTable(kind, page, reload) {
  const users = kind === 'user'
  const body = el(kind+'-list'), status = el(kind+'-status-text')
  const endpoint = users ? 'users' : 'audit-logs'
  const query = users ? userQuery(page) : auditQuery(page)
  channels.get(kind)?.abort()
  const controller = new AbortController()
  channels.set(kind, controller)
  const current = () => !controller.signal.aborted && authPageRoot.isConnected && channels.get(kind) === controller
  body.inert = true
  status.className = 'status'
  status.textContent = users ? '사용자를 불러오는 중입니다.' : '감사 로그를 불러오는 중입니다.'
  globalThis.AdminLoading?.start(body, PAGE_SIZE, users ? 6 : 5)
  try {
    const response = await fetch(API_BASE + '/api/admin/v1/security/' + endpoint + '?' + query, {
      credentials:'include', cache:'no-store',
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    })
    if (!current()) return
    if (response.status === 401 || response.status === 403) {
      clearAccess()
      AdminAuth.reject(response.status, authPageRoot)
      return
    }
    if (!response.ok) throw new Error()
    const data = await response.json()
    if (!current()) return
    if (users) {
      userPage = data.page
      renderUsers(data.items)
    } else {
      auditDirty = false
      renderAudit(data.items)
    }
    pageNav(kind+'-pagination', data.page, data.totalPages, reload)
    status.textContent = data.totalElements
      ? (users ? '사용자 '+data.totalElements+'명' : '감사 로그 '+data.totalElements+'건') + ' · ' + (data.page+1) + '페이지'
      : '조건에 맞는 기록이 없습니다.'
    body.inert = false
  } catch {
    if (!current()) return
    status.className = 'status is-error'
    status.textContent = '조회하지 못했습니다. 이전 결과는 최신 정보가 아닙니다. 조회를 다시 눌러 주세요.'
  } finally {
    if (current()) globalThis.AdminLoading?.finish(body)
  }
}
function loadUsers(page = 0) { clearTimeout(userSearchTimer); return loadTable('user', page, loadUsers) }
function loadAuditLogs(page = 0) { return loadTable('audit', page, loadAuditLogs) }
function clearAccess() {
  clearTimeout(userSearchTimer)
  channels.forEach(controller => controller.abort())
  for (const id of ['user-list','audit-list','user-pagination','audit-pagination']) el(id).replaceChildren()
  el('user-keyword').value = ''
  profile = null
}

async function bootstrap() {
  try {
    profile = await AdminAuth.start(authPageRoot)
    if (!profile) return
    const today = new Date(), before = new Date()
    before.setDate(today.getDate() - 29)
    el('audit-to').value = seoulDateValue(today)
    el('audit-from').value = seoulDateValue(before)
    el('user-keyword').addEventListener('input', () => {
      channels.get('user')?.abort()
      el('user-list').inert = true
      clearTimeout(userSearchTimer)
      userSearchTimer = setTimeout(() => void loadUsers(0), 250)
    })
    for (const id of ['user-role', 'user-status']) {
      el(id).addEventListener('change', () => void loadUsers(0))
    }
    el('user-refresh').addEventListener('click', () => void loadUsers(0))
    for (const id of ['audit-from', 'audit-to', 'audit-action', 'audit-actor', 'audit-target', 'audit-sort']) {
      el(id).addEventListener('change', () => void loadAuditLogs(0))
    }
    el('audit-refresh').addEventListener('click', () => void loadAuditLogs(0))
    authPageRoot.addEventListener('admin:view-change', ({ detail }) => {
      if (detail.key === 'permissions' && detail.index === 1 && auditDirty) void loadAuditLogs(0)
    })
    const stop = AdminAuth.subscribe(state => { if (state.status !== 'authenticated') clearAccess() })
    document.addEventListener('admin:before-route-change', () => { stop(); clearAccess() }, { once:true })
    await loadUsers()
  } catch {
    if (!authPageRoot.isConnected) return
    el('user-status-text').textContent = '화면을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'
  }
}
bootstrap()
