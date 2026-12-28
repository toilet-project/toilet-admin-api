(() => {
  const root = document.getElementById('announcements-shell')
  if (!root) return
  const readOnly = Boolean(window.AdminPreviewRuntime)
  const publicPreview = readOnly && location.origin === 'https://preview.geupddong.com'
    && location.pathname.startsWith('/admin-auth-review/')
  const endpoint = publicPreview ? '/api/v1/announcements' : 'https://api.geupddong.com/api/admin/v1/announcements'
  const el = name => root.querySelector('#announcement-' + name)
  const list = el('list'), form = el('editor'), dialog = el('dialog')
  const title = el('title'), content = el('content'), visible = el('visible')
  const formatDate = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
  })
  let currentPage = 0
  let editing = null
  let active = null

  function message(target, text, error = false) {
    target.textContent = text
    target.classList.toggle('is-error', error)
  }

  function clearPrivate() {
    active?.abort()
    active = null
    if (dialog.open) dialog.close()
    form.reset()
    editing = null
    list.replaceChildren()
    el('total').textContent = ''
    el('pager').hidden = true
    message(el('status'), '')
    message(el('feedback'), '')
  }

  async function request(path, options = {}) {
    if (active || !root.isConnected || AdminAuth.getState().status !== 'authenticated') return
    const controller = new AbortController()
    const writing = Boolean(options.method)
    if (writing && readOnly) return
    const target = writing ? el('feedback') : el('status')
    const previousStatus = target.classList.contains('is-error') ? '' : target.textContent
    const container = writing ? form : root.querySelector('.panel')
    active = controller
    container.setAttribute('aria-busy', 'true')
    container.inert = true
    el('refresh').hidden = true
    message(target, writing ? '저장 중입니다.' : '공지사항을 불러오는 중입니다.')
    try {
      const response = await fetch(endpoint + path, {
        ...options, credentials: publicPreview ? 'omit' : 'include', cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      })
      if (controller.signal.aborted || (!publicPreview && AdminAuth.reject(response.status, root))) return
      if (!response.ok) {
        const reason = response.status === 409 ? '다른 관리자가 먼저 수정했어요. 작성한 내용을 복사한 뒤 공지를 다시 열어 주세요.'
          : response.status === 400 ? '제목과 내용의 형식 및 글자 수를 확인해 주세요.'
          : response.status === 404 && /^\/\d+$/.test(path) ? '공지를 찾을 수 없습니다. 목록을 새로고침해 주세요.'
          : null
        if (!reason) throw new Error()
        message(target, reason, true)
        if (!writing) el('refresh').hidden = false
        return
      }
      const result = await response.json()
      if (controller.signal.aborted) return
      message(target, writing ? '' : previousStatus)
      return result
    } catch {
      if (!controller.signal.aborted) {
        message(target, writing ? '저장 여부를 확인하지 못했어요. 다시 저장하기 전에 목록을 확인해 주세요.' : '공지사항을 불러오지 못했어요.', true)
        if (!writing) el('refresh').hidden = false
      }
    } finally {
      container.inert = false
      container.removeAttribute('aria-busy')
      if (active === controller) active = null
    }
  }

  function row(item) {
    const li = document.createElement('li')
    const badge = document.createElement('span')
    const published = publicPreview || item.visible
    badge.className = published ? 'visibility published' : 'visibility'
    badge.textContent = published ? '공개' : '비공개'
    const summary = document.createElement('div')
    const name = document.createElement('strong')
    name.textContent = item.title
    const date = document.createElement('small')
    date.textContent = publicPreview
      ? formatDate.format(new Date(item.publishedAt)) + ' 게시'
      : formatDate.format(new Date(item.updatedAt)) + ' 수정'
    summary.append(name, date)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'outline'
    button.textContent = readOnly ? '보기' : '수정'
    button.setAttribute('aria-label', item.title + ' ' + button.textContent)
    button.setAttribute('aria-haspopup', 'dialog')
    button.addEventListener('click', async () => {
      const detail = await request(`/${item.id}`)
      if (detail) openEditor(detail)
    })
    li.append(badge, summary, button)
    return li
  }

  async function load(page, notice = '') {
    const data = await request(publicPreview ? '' : '?page=' + page + '&size=10')
    if (!data) return
    if (publicPreview) {
      el('total').textContent = data.length + '건'
      list.replaceChildren(...data.map(row))
      message(el('status'), '프리뷰에 공개된 최근 공지 최대 20건' + (data.length ? ' · 읽기 전용' : ' · 현재 공개된 공지가 없습니다.'))
      return
    }
    currentPage = data.page
    el('total').textContent = data.totalElements.toLocaleString('ko-KR') + '건'
    list.replaceChildren(...data.items.map(row))
    el('pager').hidden = data.totalPages <= 1
    el('page').textContent = currentPage + 1 + ' / ' + data.totalPages
    el('prev').disabled = currentPage === 0
    el('next').disabled = currentPage + 1 >= data.totalPages
    const hint = readOnly ? '프리뷰에서는 조회만 가능합니다.' : '공개 여부는 공지를 수정할 때 변경할 수 있습니다.'
    message(el('status'), notice || (data.items.length ? hint : '등록된 공지사항이 없습니다.'))
  }

  function updateAction() {
    el('save').textContent = visible.checked ? '공개 저장' : '비공개 저장'
  }

  function openEditor(item) {
    if (active || !root.isConnected || AdminAuth.getState().status !== 'authenticated') return
    editing = item
    el('editor-heading').textContent = readOnly ? '공지사항 보기' : item ? '공지 수정' : '새 공지'
    title.value = item?.title ?? ''
    content.value = item?.content ?? ''
    visible.checked = publicPreview || Boolean(item?.visible)
    title.readOnly = content.readOnly = visible.disabled = readOnly
    el('save').hidden = readOnly
    el('cancel').textContent = readOnly ? '닫기' : '취소'
    updateAction()
    message(el('feedback'), readOnly ? '프리뷰에서는 조회만 가능합니다.' : '')
    dialog.showModal()
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (readOnly || active || !dialog.open) return
    const body = { title: title.value.trim(), content: content.value.trim(), visible: visible.checked }
    if (!body.title || !body.content) {
      message(el('feedback'), '제목과 내용을 모두 입력해 주세요.', true)
      const missing = !body.title ? title : content
      missing.focus()
      return
    }
    if (editing) body.version = editing.version
    const saved = await request(editing ? `/${editing.id}` : '', {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!saved) return
    dialog.close()
    await load(0, saved.visible ? '공지를 공개로 저장했습니다.' : '공지를 비공개로 저장했습니다.')
  })
  dialog.addEventListener('cancel', event => { if (active) event.preventDefault() })
  form.addEventListener('input', () => {
    if (el('feedback').classList.contains('is-error')) message(el('feedback'), '')
  })
  el('cancel').addEventListener('click', () => dialog.close())
  visible.addEventListener('change', updateAction)
  el('create').hidden = readOnly
  el('create').addEventListener('click', () => openEditor(null))
  el('refresh').addEventListener('click', () => load(currentPage))
  el('prev').addEventListener('click', () => load(currentPage - 1))
  el('next').addEventListener('click', () => load(currentPage + 1))

  const unsubscribe = AdminAuth.subscribe(state => {
    if (state.status !== 'authenticated') clearPrivate()
  })
  document.addEventListener('admin:before-route-change', () => {
    unsubscribe()
    clearPrivate()
  }, { once: true })
  void AdminAuth.start(root).then(profile => { if (profile && root.isConnected) void load(0) })
})()
