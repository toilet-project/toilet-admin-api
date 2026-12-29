const authPageRoot = document.getElementById('security-shell')
const el = (id) => document.getElementById(id)
const API_BASE = 'https://api.geupddong.com'
const PAGE_SIZE = 20
let profile = null, userPage = 0, userTotalPages = 0, auditPage = 0, auditTotalPages = 0, userSearchTimer
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character])
const date = (value) => value ? new Intl.DateTimeFormat('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : '-'
const seoulDateValue = (value) => { const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value); const part = (type) => parts.find((item) => item.type === type).value; return `${part('year')}-${part('month')}-${part('day')}` }
const actionLabel = (action) => ({ ROLE_GRANTED: '권한 부여', ROLE_REVOKED: '권한 회수', REPORT_APPROVED: '제보 승인', REPORT_REJECTED: '제보 반려', USER_SUSPENDED: '사용자 정지', REVIEW_DELETED: '리뷰 삭제', ANNOUNCEMENT_CREATED: '공지 등록', ANNOUNCEMENT_UPDATED: '공지 수정' })[action] || action
const statusLabel = (status) => ({ ACTIVE: '활성', SUSPENDED: '정지', WITHDRAWN: '탈퇴' })[status] || status
function pageNav(targetId, current, total, loader) { const target = el(targetId); target.replaceChildren(); if (total <= 1) return; [['이전', current > 0, current - 1], [`${current + 1} / ${total}`, false], ['다음', current < total - 1, current + 1]].forEach(([label, enabled, page], index) => { const node = document.createElement(index === 1 ? 'span' : 'button'); node.textContent = label; if (index !== 1) { node.type = 'button'; node.className = 'secondary-button'; node.disabled = !enabled; node.addEventListener('click', () => void loader(page)) } target.append(node) }) }
function userQuery(page) { return new URLSearchParams({ keyword: el('user-keyword').value.trim(), role: el('user-role').value, status: el('user-status').value, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) }) }
function renderUsers(items) { const body = el('user-list'); body.replaceChildren(); if (!items.length) { body.innerHTML = '<tr><td colspan="6">조건에 맞는 사용자가 없습니다.</td></tr>'; return } items.forEach((user) => { const admin = user.roles.includes('ADMIN'); const own = String(user.id) === String(profile.userId); const tr = document.createElement('tr'); tr.innerHTML = `<td><strong>${escapeHtml(user.displayName || `사용자 #${user.id}`)}</strong><small>#${user.id}</small></td><td>${escapeHtml(user.email || '-')}</td><td><span class="account-status ${String(user.status).toLowerCase()}">${statusLabel(user.status)}</span></td><td>${user.roles.map((role) => `<span class="role-badge ${role.toLowerCase()}">${role}</span>`).join(' ')}</td><td>${escapeHtml(date(user.lastLoginAt))}</td><td></td>`; const button = document.createElement('button'); button.type = 'button'; button.className = admin ? 'danger-outline-button' : 'secondary-button'; button.textContent = admin ? '권한 회수' : '관리자 부여'; button.disabled = own && admin; button.title = own && admin ? '자신의 관리자 권한은 회수할 수 없습니다.' : ''; button.addEventListener('click', () => void changeAdminRole(user, !admin)); tr.lastElementChild.append(button); body.append(tr) }) }
async function loadUsers(page = 0) { const status = el('user-status-text'); status.className = 'status'; status.textContent = '사용자를 불러오는 중입니다.'; try { const response = await fetch(`${API_BASE}/api/admin/v1/security/users?${userQuery(page)}`, { credentials: 'include' }); if (!response.ok) throw new Error('사용자 목록을 불러오지 못했습니다.'); const data = await response.json(); userPage = data.page; userTotalPages = data.totalPages; renderUsers(data.items); pageNav('user-pagination', userPage, userTotalPages, loadUsers); status.textContent = data.totalElements ? `사용자 ${data.totalElements}명 · ${userPage + 1}페이지` : '조건에 맞는 사용자가 없습니다.' } catch (error) { renderUsers([]); status.className = 'status is-error'; status.textContent = error.message } }
async function changeAdminRole(user, grant) { const verb = grant ? '부여' : '회수'; if (!window.confirm(`${user.displayName || `사용자 #${user.id}`}의 관리자 권한을 ${verb}할까요?`)) return; try { const response = await fetch(`${API_BASE}/api/admin/v1/security/users/${user.id}/admin-role`, { method: grant ? 'POST' : 'DELETE', credentials: 'include' }); const data = await response.json().catch(() => null); if (!response.ok) throw new Error(data?.error?.message || `관리자 권한 ${verb}에 실패했습니다.`); await Promise.all([loadUsers(userPage), loadAuditLogs(0)]) } catch (error) { window.alert(error.message) } }
function auditQuery(page) { return new URLSearchParams({ from: el('audit-from').value, to: el('audit-to').value, action: el('audit-action').value, actorUserId: el('audit-actor').value, targetType: el('audit-target').value, sort: el('audit-sort').value, page: String(Math.max(page, 0)), size: String(PAGE_SIZE) }) }
function detailText(raw) { if (!raw) return '-'; try { const value = JSON.parse(raw); const reasons = { SPAM:'광고·스팸', ABUSE:'욕설·혐오·괴롭힘', PERSONAL_INFORMATION:'개인정보 노출', IRRELEVANT:'화장실 이용과 무관한 내용', MANIPULATION:'반복·조작 리뷰' }; return Object.entries(value).map(([key, item]) => key === 'reason' && Object.hasOwn(reasons, item) ? `사유: ${reasons[item]}` : key === 'policyVersion' ? `가이드: ${item}` : `${key}: ${item}`).join(' · ') || '-' } catch { return raw } }
function renderAudit(items) { const body = el('audit-list'); body.replaceChildren(); if (!items.length) { body.innerHTML = '<tr><td colspan="5">조건에 맞는 감사 로그가 없습니다.</td></tr>'; return } items.forEach((log) => { const tr = document.createElement('tr'); tr.innerHTML = `<td>${escapeHtml(date(log.createdAt))}</td><td><strong>${escapeHtml(log.actorDisplayName)}</strong><small>${log.actorUserId ? `#${log.actorUserId}` : ''}</small></td><td><span class="audit-action ${String(log.action).toLowerCase()}">${escapeHtml(actionLabel(log.action))}</span></td><td>${escapeHtml(log.targetType)}${log.targetId ? ` #${log.targetId}` : ''}</td><td class="audit-detail">${escapeHtml(detailText(log.detailJson))}</td>`; body.append(tr) }) }
async function loadAuditLogs(page = 0) { const status = el('audit-status-text'); status.className = 'status'; status.textContent = '감사 로그를 불러오는 중입니다.'; try { const response = await fetch(`${API_BASE}/api/admin/v1/security/audit-logs?${auditQuery(page)}`, { credentials: 'include' }); if (!response.ok) throw new Error('감사 로그를 불러오지 못했습니다.'); const data = await response.json(); auditPage = data.page; auditTotalPages = data.totalPages; renderAudit(data.items); pageNav('audit-pagination', auditPage, auditTotalPages, loadAuditLogs); status.textContent = data.totalElements ? `감사 로그 ${data.totalElements}건 · ${auditPage + 1}페이지` : '조건에 맞는 감사 로그가 없습니다.' } catch (error) { renderAudit([]); status.className = 'status is-error'; status.textContent = error.message } }
async function bootstrap() {
  try {
    profile = await AdminAuth.start(authPageRoot)
    if (!profile) return
    const today = new Date(), before = new Date()
    before.setDate(today.getDate() - 29)
    el('audit-to').value = seoulDateValue(today)
    el('audit-from').value = seoulDateValue(before)
    el('user-keyword').addEventListener('input', () => {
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
    await Promise.all([loadUsers(), loadAuditLogs()])
  } catch {
    if (!authPageRoot.isConnected) return
    el('user-status-text').textContent = '화면을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.'
  }
}
bootstrap()
