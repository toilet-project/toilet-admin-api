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
  const fileInput = el('file'), preview = el('preview'), alt = el('alt'), attach = el('attach')
  const imageHint = el('image-hint'), remove = el('remove'), save = el('save')
  const imageHelp = '모든 언어에 공통으로 표시합니다. JPG 또는 PNG 1장 · 최대 10MB. 교체·삭제하면 각 언어의 설명도 지워집니다.'
  const language = el('language')
  const locales = Array.from(language.options, option => option.value)
  let currentLanguage = 'ko'
  let drafts = {}
  const formatDate = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
  })
  let currentPage = 0
  let editing = null
  let active = null
  let preparing = null

  function message(target, text, error = false) {
    target.textContent = text
    target.classList.toggle('is-error', error)
  }

  // Re-encode local files to remove metadata and keep the request below the API image limit.
  async function prepareImage(file) {
    const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer())
    const png = file.type === 'image/png' && [137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => signature[i] === n)
    const jpg = file.type === 'image/jpeg' && signature[0] === 255 && signature[1] === 216 && signature[2] === 255
    if (!png && !jpg) throw new Error()
    const bitmap = await createImageBitmap(file)
    try {
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { alpha: png })
      const max = Math.max(bitmap.width, bitmap.height)
      for (let edge = Math.min(1600, max); edge >= 1 && preparing === file; edge = Math.floor(edge * 0.75)) {
        const scale = edge / max
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const blob = await new Promise(resolve => canvas.toBlob(resolve, file.type, 0.86))
        if (!blob) throw new Error()
        if (blob.size <= 400 * 1024) {
          const reader = new FileReader()
          return new Promise((resolve, reject) => {
            reader.onload = () => resolve(reader.result)
            reader.onerror = reject
            reader.readAsDataURL(blob)
          })
        }
      }
      throw new Error()
    } finally {
      bitmap.close()
    }
  }

  function captureDraft() {
    drafts[currentLanguage] = { title: title.value, content: content.value, imageAlt: alt.value }
  }

  function selectLanguage(locale) {
    currentLanguage = locale
    language.value = locale
    const draft = drafts[locale]
    title.value = draft?.title ?? ''
    content.value = draft?.content ?? ''
    alt.value = draft?.imageAlt ?? ''
    preview.alt = alt.value.trim() || drafts.ko.imageAlt
    for (const field of [title, content, alt]) field.lang = locale
    title.required = content.required = locale === 'ko' && !readOnly
    alt.required = title.required && !alt.disabled
    el('alt-hint').textContent = locale === 'ko' ? '필수 · 최대 100자' : '비우면 한국어 설명 · 최대 100자'
  }

  function prepareDrafts(item) {
    drafts = { ...item?.translations, ko: { title: item?.title ?? '', content: item?.content ?? '', imageAlt: item?.image?.alt ?? '' } }
    selectLanguage('ko')
    el('languages').hidden = readOnly && !Object.keys(item?.translations ?? {}).length
    el('language-hint').hidden = readOnly
  }

  function setImage(image) {
    const present = Boolean(image)
    el('image').hidden = readOnly && !present
    el('image-detail').hidden = !present
    attach.hidden = readOnly
    attach.textContent = present ? '바꾸기' : '이미지 첨부'
    remove.hidden = readOnly || !present
    if (present) preview.src = image.src
    else preview.removeAttribute('src')
    preview.alt = alt.value = image?.alt ?? ''
    alt.disabled = !present
    alt.required = present && !readOnly && currentLanguage === 'ko'
    alt.readOnly = readOnly
    message(imageHint, readOnly ? '' : imageHelp)
  }

  function replaceImage(image) {
    for (const locale of Object.keys(drafts)) drafts[locale] = { ...drafts[locale], imageAlt: '' }
    setImage(image)
  }

  function setPreparing(file) {
    preparing = file
    save.disabled = attach.disabled = remove.disabled = !!file
  }

  function resetEditor() {
    setPreparing(null)
    setImage(null)
    form.reset()
    prepareDrafts()
    editing = null
    message(el('feedback'), '')
  }

  function clearPrivate() {
    active?.abort()
    active = null
    if (dialog.open) dialog.close()
    resetEditor()
    list.replaceChildren()
    el('total').textContent = ''
    el('pager').hidden = true
    message(el('status'), '')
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
          : response.status === 400 ? '제목, 내용, 첨부 이미지와 설명을 확인해 주세요.'
          : response.status === 413 ? '이미지 용량이 너무 커요. 작은 이미지로 바꿔 주세요.'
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

  const listSize = globalThis.AdminLoading?.rows(80, 305, 10) ?? 10
  async function load(page, notice = '') {
    if (active) return
    globalThis.AdminLoading?.start(list, listSize)
    const data = await request(publicPreview ? '' : '?page=' + page + '&size=' + listSize)
    globalThis.AdminLoading?.finish(list)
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
    save.textContent = visible.checked ? '공개 저장' : '비공개 저장'
  }

  function openEditor(item) {
    if (active || !root.isConnected || AdminAuth.getState().status !== 'authenticated') return
    resetEditor()
    if (item?.image && !/^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(item.image.src)) {
      message(el('status'), '첨부 이미지를 확인할 수 없어 공지를 열지 못했어요.', true)
      return
    }
    editing = item
    el('editor-heading').textContent = readOnly ? '공지사항 보기' : item ? '공지 수정' : '새 공지'
    setImage(item?.image)
    prepareDrafts(item)
    el('content-hint').hidden = readOnly
    visible.checked = publicPreview || Boolean(item?.visible)
    title.readOnly = content.readOnly = visible.disabled = readOnly
    save.hidden = readOnly
    el('cancel').textContent = readOnly ? '닫기' : '취소'
    updateAction()
    message(el('feedback'), readOnly ? '프리뷰에서는 조회만 가능합니다.' : '')
    dialog.showModal()
    dialog.scrollTop = 0
  }

  language.addEventListener('change', () => {
    captureDraft()
    selectLanguage(language.value)
  })
  attach.addEventListener('click', () => fileInput.click())
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0]
    fileInput.value = ''
    if (!file || readOnly || active || preparing || !dialog.open) return
    if (file.size > 10 * 1024 * 1024) {
      message(imageHint, '10MB 이하의 이미지를 선택해 주세요.', true)
      return
    }
    setPreparing(file)
    message(imageHint, '이미지를 준비하고 있습니다.')
    try {
      const src = await prepareImage(file)
      if (preparing !== file || !dialog.open) return
      replaceImage({ src, alt: '' })
      alt.focus()
    } catch {
      if (preparing === file) message(imageHint, '이미지를 읽지 못했어요. 다른 JPG 또는 PNG 파일을 선택해 주세요.', true)
    } finally {
      if (preparing === file) setPreparing(null)
    }
  })
  alt.addEventListener('input', () => {
    preview.alt = alt.value.trim() || (currentLanguage === 'ko' ? '' : drafts.ko.imageAlt)
  })
  remove.addEventListener('click', () => {
    replaceImage(null)
    attach.focus()
  })

  function payload() {
    captureDraft()
    const translations = {}
    let changed = false
    for (const locale of locales) {
      const draft = drafts[locale]
      const text = { title: draft?.title?.trim() ?? '', content: draft?.content?.trim() ?? '' }
      const original = editing?.translations?.[locale]
      if (locale !== 'ko' && !text.title && !text.content) {
        if (original) changed = true
        continue
      }
      if (!text.title || !text.content) {
        selectLanguage(locale)
        message(el('feedback'), language.selectedOptions[0].text + ' 제목과 내용을 모두 입력해 주세요.', true)
        const missing = !text.title ? title : content
        missing.focus()
        return
      }
      if (locale === 'ko') continue
      const description = draft.imageAlt?.trim()
      if (description) text.imageAlt = description
      translations[locale] = text
      if (text.title !== original?.title || text.content !== original?.content ||
          text.imageAlt !== (original?.imageAlt ?? undefined)) changed = true
    }
    const body = { title: drafts.ko.title.trim(), content: drafts.ko.content.trim(), visible: visible.checked }
    if (changed) body.translations = translations
    const src = preview.getAttribute('src')
    const description = drafts.ko.imageAlt.trim()
    if (src && !description) {
      selectLanguage('ko')
      message(el('feedback'), '첨부한 이미지의 한국어 설명을 입력해 주세요.', true)
      alt.focus()
      return
    }
    if (src && (src !== editing?.image?.src || description !== editing?.image?.alt)) {
      body.image = { src, alt: description }
    } else if (!src && editing?.image) {
      body.image = null
    }
    if (editing) body.version = editing.version
    return body
  }

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (readOnly || active || preparing || !dialog.open) return
    const body = payload()
    if (!body) return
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
  dialog.addEventListener('close', () => { if (!dialog.open) resetEditor() })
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
