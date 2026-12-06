import { path, point } from './geometry.js';

const el = (id) => document.getElementById(id);
const expiry = (value) => (typeof value === 'number' ? value : Date.parse(value));
const pairingKey = 'huandeng.tablet.pair.v1';
const svg = el('surface');
let session,
  loaded = false,
  state = { queue: [], entries: [] };
let armed = false,
  live = null,
  draft = null,
  storageOK = true,
  syncing = false;
let previewUrl,
  previewLoading = false,
  previewStale = false,
  nextPreviewAttempt = 0;
let initializing = false,
  nextScopeAttempt = 0,
  scopeFailures = 0;
try {
  const stored = JSON.parse(sessionStorage.getItem(pairingKey) ?? 'null');
  if (stored?.sessionToken && expiry(stored.expiresAt) > Date.now()) session = stored;
  else sessionStorage.removeItem(pairingKey);
} catch {}
const keyFor = (scope) => ['huandeng.tablet.outbox.v1', scope.deckId, scope.pageId].join(':');
const linkState = (text) => {
  el('connection').textContent = text;
};
function setSession(next) {
  if (next) sessionStorage.setItem(pairingKey, JSON.stringify(next));
  else sessionStorage.removeItem(pairingKey);
  session = next;
}
function setupScope() {
  if (!session?.scope) return;
  try {
    const persisted = JSON.parse(localStorage.getItem(keyFor(session.scope)) ?? '{"queue":[]}');
    if (!Array.isArray(persisted.queue)) throw new Error();
    state = { queue: persisted.queue, entries: [] };
    storageOK = true;
  } catch {
    storageOK = false;
    state = { queue: [], entries: [] };
  }
  loaded = true;
}
function clearPreview() {
  const img = el('slide-preview');
  img.removeAttribute('src');
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
}
function markPreviewStale() {
  if (previewStale) return;
  previewStale = true;
  clearPreview();
  armed = false;
  live = null;
  el('preview-status').textContent = 'Windows 已更新这页。请重新载入；旧批注仍保留。';
  render();
}
async function loadPreview() {
  if (
    !session?.scope ||
    previewUrl ||
    previewLoading ||
    previewStale ||
    Date.now() < nextPreviewAttempt
  )
    return;
  previewLoading = true;
  const identity = session;
  let candidate;
  try {
    const { pageRevision, renderRevision } = identity.scope;
    const request = new URLSearchParams({ pageRevision, renderRevision });
    const response = await authenticated('./preview.png?' + request, identity, {
      signal: AbortSignal.timeout(20000),
    });
    if (session !== identity || previewStale) return;
    if (response.status === 409) {
      markPreviewStale();
      return;
    }
    if (!response.ok || response.headers.get('content-type')?.split(';')[0].trim() !== 'image/png')
      throw new Error();
    const blob = await response.blob();
    if (!blob.size || blob.size > 32 * 1024 * 1024) throw new Error();
    candidate = URL.createObjectURL(blob);
    const decoded = new Image();
    decoded.src = candidate;
    await decoded.decode();
    if (session !== identity || previewStale) return;
    previewUrl = candidate;
    candidate = undefined;
    const img = el('slide-preview');
    img.src = previewUrl;
    img.width = decoded.naturalWidth;
    img.height = decoded.naturalHeight;
    el('slide').style.aspectRatio = decoded.naturalWidth + ' / ' + decoded.naturalHeight;
    el('preview-status').textContent = '当前页面快照';
    render();
  } catch {
    if (session === identity) {
      nextPreviewAttempt = Date.now() + 3500;
      el('preview-status').textContent =
        '页面快照不可用。已保存的本机批注仍保留；恢复连接后可继续圈画。';
    }
  } finally {
    if (candidate) URL.revokeObjectURL(candidate);
    previewLoading = false;
  }
}

/** Same engine as Windows; this browser never receives the desktop writer credential. */
const paintArea = document.createElement('section');
paintArea.id = 'painting-workspace';
paintArea.setAttribute('aria-label', '幻灯绘画');
paintArea.hidden = true;
const paintToggle = document.createElement('button');
paintToggle.type = 'button';
paintToggle.className = 'secondary';
paintToggle.textContent = '绘画';
el('draw').after(paintToggle);
const backFromPaint = document.createElement('button');
backFromPaint.type = 'button';
backFromPaint.className = 'secondary';
backFromPaint.textContent = '返回圈注';
const paintFeedback = document.createElement('p');
paintFeedback.setAttribute('role', 'status');
const draftDownload = document.createElement('button');
draftDownload.type = 'button';
draftDownload.className = 'secondary';
draftDownload.textContent = '下载 PSD 草稿';
draftDownload.hidden = true;
paintArea.append(backFromPaint, draftDownload, paintFeedback);
el('workspace').after(paintArea);
let painting,
  nextMarkupPreview = 0;
function endPainting() {
  if (!painting || painting.saving) return;
  if (painting.dirty && !confirm('退出会丢弃这次尚未保存的绘画。要返回圈注吗？')) return;
  painting.frame?.remove();
  painting = undefined;
  paintArea.hidden = true;
  draftDownload.hidden = true;
  render();
  nextMarkupPreview = Date.now() + 1600;
  setTimeout(() => void resume(true), 1600);
  paintToggle.focus();
}
backFromPaint.onclick = endPainting;
draftDownload.onclick = () => {
  if (!painting?.backup) return;
  const url = URL.createObjectURL(
    new Blob([painting.backup], { type: 'image/vnd.adobe.photoshop' }),
  );
  const a = document.createElement('a');
  a.download = 'huandeng-paint-draft.psd';
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const paintQuery = (scope) =>
  new URLSearchParams({ pageRevision: scope.pageRevision, renderRevision: scope.renderRevision });
function packPaint(buffer) {
  const data = new Uint8Array(buffer);
  let text = '';
  for (let i = 0; i < data.length; i += 16384)
    text += String.fromCharCode(...data.subarray(i, i + 16384));
  return btoa(text);
}
function unpackPaint(text) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0)).buffer;
}
paintToggle.onclick = async () => {
  if (!session || !loaded || painting) return;
  const identity = session;
  const view = { identity, dirty: false, saving: false };
  painting = view;
  render();
  paintArea.hidden = false;
  paintFeedback.textContent = '正在载入同一页的画稿…';
  try {
    const scopeResponse = await authenticated('./scope.json', identity);
    if (!scopeResponse.ok) throw Error('请重新配对后再绘画。');
    view.scope = await scopeResponse.json();
    if (!view.scope.paint)
      throw Error('当前共享只开放圈注。请用 Windows Editor 发起支持绘画的配对。');
    const query = paintQuery(view.scope);
    const art = await authenticated('./paint/art?' + query, identity, {
      signal: AbortSignal.timeout(30000),
    });
    if (!art.ok) throw Error('绘画暂时无法打开。请确认 Windows 正在共享本页，再试一次。');
    const payload = await art.json();
    let ref;
    for (let retry = 0; retry < 24 && painting === view; retry++) {
      ref = await authenticated('./paint/reference.png?' + query, identity, {
        signal: AbortSignal.timeout(30000),
      });
      if (ref.status !== 503 || (await ref.json().catch(() => ({}))).code !== 'PREVIEW_BUSY') break;
      paintFeedback.textContent = 'Windows 正在生成预览，正在排队…';
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    if (painting !== view) return;
    if (!ref?.ok) throw Error('当前页底图载入失败。请返回后重试。');
    view.elementId = payload.artwork?.elementId;
    view.psd = payload.artwork ? unpackPaint(payload.artwork.psd) : undefined;
    view.reference = await ref.arrayBuffer();
    const dimensions = new DataView(view.reference);
    if (
      !Array.isArray(payload.size) ||
      payload.size.length !== 2 ||
      !payload.size.every((n) => Number.isInteger(n) && n >= 1 && n <= 2048)
    ) {
      throw Error('Windows 未返回有效的绘画尺寸。请重新打开绘画。');
    }
    [view.width, view.height] = payload.size;
    if (dimensions.getUint32(16) !== view.width || dimensions.getUint32(20) !== view.height) {
      const original = await createImageBitmap(new Blob([view.reference], { type: 'image/png' }));
      const raster = document.createElement('canvas');
      raster.width = view.width;
      raster.height = view.height;
      try {
        raster.getContext('2d').drawImage(original, 0, 0, raster.width, raster.height);
      } finally {
        original.close();
      }
      const scaled = await new Promise((resolve) => raster.toBlob(resolve, 'image/png'));
      if (!scaled) throw Error('当前页底图无法缩放至原画尺寸。');
      view.reference = await scaled.arrayBuffer();
    }
    if (painting !== view || session?.sessionToken !== identity.sessionToken)
      throw Error('配对已失效，请返回后重新连接。');
    const frame = document.createElement('iframe');
    frame.title = '同页绘画';
    frame.sandbox = 'allow-scripts allow-same-origin';
    frame.referrerPolicy = 'no-referrer';
    frame.style.cssText =
      'width:100%;height:max(480px,72dvh);display:block;border:1px solid #aabec8;border-radius:12px';
    view.frame = frame;
    frame.src = './paint/';
    paintArea.append(frame);
  } catch (error) {
    if (painting === view) paintFeedback.textContent = error.message;
  }
};
window.addEventListener('message', async (event) => {
  const view = painting;
  const target = view?.frame?.contentWindow;
  if (!target || event.source !== target || event.origin !== location.origin) return;
  const message = event.data;
  const send = (info, transfer = []) => target.postMessage(info, location.origin, transfer);
  if (message?.type === 'huandeng-paint:ready' && !view.started) {
    view.started = true;
    const dark = matchMedia('(prefers-color-scheme: dark)').matches;
    send({
      type: 'huandeng-paint:theme',
      appearance: 'glass',
      dark,
      colors: dark
        ? {
            background: '#2b3747',
            foreground: '#f2f5fa',
            muted: '#29384a',
            'muted-foreground': '#c9d3df',
            border: '#536782',
            primary: '#d9e8f8',
            'primary-foreground': '#182d44',
          }
        : {
            background: '#f7faff',
            foreground: '#182d44',
            muted: '#e1eaf4',
            'muted-foreground': '#4b6075',
            border: '#bdccdd',
            primary: '#254b70',
            'primary-foreground': '#fff',
          },
    });
    if (target.innerWidth <= 480) {
      const doc = target.document;
      const observer = new MutationObserver(() => {
        const panel = doc.querySelector('.kl-toolspace');
        const toggle = doc.querySelector('.kl-toolspace-toggle');
        if (!doc.querySelector('.hd-paint-slide-surface') || !panel || !toggle) return;
        observer.disconnect();
        if (
          panel.getBoundingClientRect().width > 200 &&
          getComputedStyle(toggle).visibility !== 'hidden'
        ) {
          toggle.click();
          target.requestAnimationFrame(() =>
            target.requestAnimationFrame(() => {
              doc.dispatchEvent(
                new target.KeyboardEvent('keydown', { key: 'Home', code: 'Home', bubbles: true }),
              );
              doc.dispatchEvent(
                new target.KeyboardEvent('keyup', { key: 'Home', code: 'Home', bubbles: true }),
              );
            }),
          );
        }
      });
      observer.observe(doc.body, { childList: true, subtree: true });
      setTimeout(() => observer.disconnect(), 14000);
    }
    const { width, height, reference, psd } = view;
    send(
      { type: 'huandeng-paint:open', width, height, reference, psd },
      psd ? [reference, psd] : [reference],
    );
    paintFeedback.textContent =
      target.innerWidth <= 480
        ? '在原页上画。展开画板工具可保存到 Windows。'
        : '在原页上画。保存后 Windows 可继续编辑图层。';
  } else if (message?.type === 'huandeng-paint:open-error') {
    paintFeedback.textContent = '绘画工具没有成功加载，请返回后重试。';
  } else if (message?.type === 'huandeng-paint:dirty') {
    view.dirty = message.dirty === true;
  } else if (
    view.started &&
    !view.saving &&
    message?.type === 'huandeng-paint:save' &&
    message.png instanceof ArrayBuffer &&
    message.psd instanceof ArrayBuffer
  ) {
    view.saving = true;
    view.dirty = true;
    view.backup = message.psd;
    draftDownload.hidden = false;
    backFromPaint.disabled = true;
    paintFeedback.textContent = '正在保存到 Windows…';
    try {
      const png = packPaint(message.png);
      const psd = packPaint(message.psd);
      const requestId =
        view.retry?.png === png && view.retry?.psd === psd ? view.retry.id : crypto.randomUUID();
      view.retry = { png, psd, id: requestId };
      const current = session;
      if (!current || current.sessionToken !== view.identity.sessionToken)
        throw Error('配对已过期。请先下载 PSD 草稿。');
      const result = await authenticated('./paint/art', current, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          pageRevision: view.scope.pageRevision,
          renderRevision: view.scope.renderRevision,
          elementId: view.elementId,
          requestId,
          png,
          psd,
        }),
      });
      if (!result.ok)
        throw Error(
          result.status === 409
            ? 'Windows 已修改本页。请先下载 PSD 草稿，再打开最新版。'
            : '暂未保存到 Windows。请保持页面打开后重试，或下载 PSD 草稿。',
        );
      const receipt = await result.json();
      view.elementId ??= 'paint-' + requestId;
      view.scope.pageRevision = receipt.newRevisions?.pages?.[view.scope.pageId];
      if (receipt.renderRevision) view.scope.renderRevision = receipt.renderRevision;
      else {
        const fresh = await authenticated('./scope.json', current);
        if (fresh.ok) {
          const scope = await fresh.json();
          if (scope.pageRevision === view.scope.pageRevision) view.scope = scope;
        }
      }
      if (session === current && view.scope.pageRevision && view.scope.renderRevision) {
        setSession({
          ...current,
          scope: {
            deckId: view.scope.deckId,
            pageId: view.scope.pageId,
            pageRevision: view.scope.pageRevision,
            renderRevision: view.scope.renderRevision,
          },
        });
        clearPreview();
        previewStale = false;
        nextPreviewAttempt = 0;
      }
      view.retry = undefined;
      view.dirty = false;
      view.backup = undefined;
      draftDownload.hidden = true;
      send({ type: 'huandeng-paint:saved', ok: true });
      paintFeedback.textContent = '已保存到同一页。Windows 可继续编辑。';
    } catch (error) {
      const detail = error.message || '暂未保存，请下载草稿或重试。';
      paintFeedback.textContent = detail;
      send({ type: 'huandeng-paint:saved', ok: false, error: detail });
    } finally {
      view.saving = false;
      backFromPaint.disabled = false;
    }
  }
});

function forgetSession() {
  setSession(undefined);
  loaded = false;
  clearPreview();
  previewStale = false;
  nextPreviewAttempt = 0;
  nextScopeAttempt = 0;
  scopeFailures = 0;
  state = { queue: [], entries: [] };
  armed = false;
  live = null;
  draft = null;
  el('note').value = '';
  render();
  el('pair-status').textContent = '连接已失效。已保存的本机待同步批注仍保留。';
  linkState('需要重新配对');
}
function commit(next) {
  if (!storageOK || !session?.scope) return false;
  try {
    // Only pending packets remain on disk. Pulled content lives in memory.
    localStorage.setItem(keyFor(session.scope), JSON.stringify({ queue: next.queue }));
  } catch {
    status('本机保存失败，原记录仍保留。');
    return false;
  }
  state = next;
  render();
  return true;
}
function isCurrent(entry) {
  return (
    entry.pageRevision === session?.scope?.pageRevision &&
    entry.renderRevision === session?.scope?.renderRevision
  );
}
function allMarks() {
  const items = new Map(state.entries.map((entry) => [entry.id, { ...entry, status: 'received' }]));
  for (const op of state.queue) {
    for (const entry of op.packet.entries) items.set(entry.id, { ...entry, status: op.status });
  }
  return [...items.values()];
}
const svgNS = 'http://www.w3.org/2000/svg';
let hintPacketId;
const status = (value, packetId) => {
  el('hint').textContent = value;
  hintPacketId = packetId;
};
if (!storageOK) status('本机批注暂不可读，未覆盖原记录。');
function render() {
  const visible = !!session && loaded;
  el('workspace').hidden = !visible || !!painting;
  el('pairing').hidden = visible;
  el('pair-entry').hidden = !!session;
  el('pair-code').disabled = !!session;
  const marks = visible ? allMarks() : [];
  svg.dataset.armed = visible && armed;
  el('slide').hidden = !previewUrl;
  el('draw').disabled = !visible || !storageOK || !previewUrl || previewStale;
  el('draw').setAttribute('aria-pressed', String(armed));
  el('draw').textContent = armed ? '结束圈画' : '开始圈画';
  el('count').textContent = marks.length + ' 条';
  el('save').disabled = !storageOK || !draft || !el('note').value.trim();
  el('discard').disabled = !draft;
  el('export').disabled = !state.queue.length;
  svg.replaceChildren(
    ...[
      ...marks.filter(isCurrent),
      ...(draft ? [{ points: draft }] : []),
      ...(live ? [live] : []),
    ].map((mark) => {
      const p = document.createElementNS(svgNS, 'path');
      p.setAttribute('d', path(mark.points));
      p.setAttribute('class', mark.id ? 'region' : 'region draft');
      if (mark.id) p.dataset.markupId = mark.id;
      else p.dataset.draft = 'true';
      return p;
    }),
  );
  el('queue').replaceChildren(
    ...marks.map((mark) => {
      const li = document.createElement('li');
      li.dataset.syncStatus = mark.status;
      li.textContent =
        mark.note +
        ' · ' +
        { queued: '等待同步', conflict: '版本冲突 · 已保留', received: '已保存到 Windows' }[
          mark.status
        ];
      return li;
    }),
  );
}
async function authenticated(resource, identity, options) {
  const response = await fetch(resource, {
    cache: 'no-store',
    signal: AbortSignal.timeout(4000),
    ...options,
    headers: { ...options?.headers, Authorization: 'Bearer ' + identity.sessionToken },
  });
  if (response.status === 401) {
    if (session === identity) forgetSession();
    throw new Error('pairing-required');
  }
  return response;
}
async function sync() {
  if (syncing || !storageOK || !session || !loaded) return;
  if (expiry(session.expiresAt) <= Date.now()) {
    forgetSession();
    return;
  }
  syncing = true;
  const identity = session;
  const args = new URLSearchParams(identity.scope);
  try {
    for (const op of state.queue.filter((operation) => operation.status === 'queued')) {
      const response = await authenticated('./sync', identity, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.packet),
      });
      if (session !== identity) return;
      if (response.status === 409) {
        commit({
          ...state,
          queue: state.queue.map((candidate) =>
            candidate.packet.operationId === op.packet.operationId
              ? { ...candidate, status: 'conflict' }
              : candidate,
          ),
        });
        if (hintPacketId === op.packet.operationId)
          status('页面已更新。这条批注保留在待同步列表中。');
        continue;
      }
      if (!response.ok) throw new Error('push failed');
      const ack = await response.json();
      if (session !== identity) return;
      if (ack.operationId !== op.packet.operationId) throw new Error('ack mismatch');
      const entries = new Map(state.entries.map((entry) => [entry.id, entry]));
      for (const entry of op.packet.entries) entries.set(entry.id, entry);
      if (
        !commit({
          entries: [...entries.values()],
          queue: state.queue.filter(
            (candidate) => candidate.packet.operationId !== op.packet.operationId,
          ),
        })
      )
        throw new Error('commit failed');
      if (hintPacketId === op.packet.operationId) status('这条批注已保存到 Windows。');
    }
    const final = await authenticated('./sync?' + args, identity);
    if (session !== identity) return;
    if (final.status === 409) {
      markPreviewStale();
      linkState('在线 · 版本冲突');
      return;
    }
    if (!final.ok) throw new Error('pull failed');
    const pulled = await final.json();
    if (session !== identity) return;
    if (!Array.isArray(pulled.entries)) throw new Error('invalid pull response');
    state = { ...state, entries: pulled.entries };
    render();
    if (previewUrl) el('preview-status').textContent = '当前页面快照';
    linkState(
      state.queue.some((op) => op.status === 'conflict') ? '在线 · 有版本冲突' : '在线 · 已同步',
    );
  } catch {
    if (session === identity) {
      linkState('离线或暂不可用 · 本机保留');
      if (previewUrl)
        el('preview-status').textContent = '离线 · 上次载入的页面快照。新圈画会先保存在本机。';
    }
  } finally {
    syncing = false;
  }
}
async function resume(force = false) {
  if (!session || painting || Date.now() < nextMarkupPreview) return;
  if (expiry(session.expiresAt) <= Date.now()) {
    forgetSession();
    return;
  }
  if (loaded) {
    await sync();
    await loadPreview();
    return;
  }
  if (initializing || (!force && Date.now() < nextScopeAttempt)) return;
  initializing = true;
  const identity = session;
  const feedback = el('pair-status');
  linkState('已授权 · 等待载入页面');
  feedback.textContent = '配对已完成。正在等待 Windows 页面，无需重新输入配对码。';
  try {
    const scoped = await authenticated('./scope.json', identity);
    if (session !== identity) return;
    if (!scoped.ok) throw new Error();
    const { deckId, pageId, pageRevision, renderRevision } = await scoped.json();
    if (session !== identity) return;
    if (
      ![deckId, pageId, pageRevision, renderRevision].every(
        (value) => typeof value === 'string' && value,
      )
    )
      throw new Error();
    setSession({ ...identity, scope: { deckId, pageId, pageRevision, renderRevision } });
    nextScopeAttempt = 0;
    scopeFailures = 0;
    setupScope();
    feedback.textContent = '';
    render();
    await sync();
    await loadPreview();
  } catch {
    if (session !== identity) return;
    nextScopeAttempt = Date.now() + Math.min(12000, 700 * 2 ** scopeFailures++);
    feedback.textContent = '已保留授权。恢复连接后会自动载入页面。';
  } finally {
    initializing = false;
  }
}
el('pair-form').onsubmit = async (event) => {
  event.preventDefault();
  const field = el('pair-code'),
    feedback = el('pair-status'),
    submit = el('pair-submit');
  const code = field.value.trim();
  if (!code || submit.disabled || session) return;
  submit.disabled = true;
  feedback.textContent = '正在配对…';
  try {
    const response = await fetch('./pair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({ code }),
    });
    if (response.status === 401 || response.status === 400) {
      feedback.textContent = '配对码无效或已过期。';
      return;
    }
    if (!response.ok) throw new Error();
    const { sessionToken, expiresAt } = await response.json();
    if (typeof sessionToken !== 'string' || !sessionToken || !(expiry(expiresAt) > Date.now()))
      throw new Error();
    // The code is now consumed; persist the same-tab grant before requesting the scope.
    setSession({ sessionToken, expiresAt });
    field.value = '';
    render();
    void resume(true);
  } catch {
    feedback.textContent = '暂时连不上 Windows，请检查连接后重试。';
  } finally {
    submit.disabled = false;
  }
};
el('refresh-preview').onclick = () => {
  if (!session?.scope || initializing || previewLoading || draft || live) {
    if (draft || live) status('请先保存或取消当前圈线，再重新载入页面。');
    return;
  }
  clearPreview();
  previewStale = false;
  nextPreviewAttempt = 0;
  const { sessionToken, expiresAt } = session;
  setSession({ sessionToken, expiresAt });
  loaded = false;
  armed = false;
  render();
  void resume(true);
};
window.addEventListener('online', () => void resume(true));
window.addEventListener('focus', () => void resume(true));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) void resume(true);
});
setInterval(() => void resume(), 1800);
el('draw').onclick = () => {
  if (draft) {
    status('先提交或取消当前圈线。');
    return;
  }
  armed = !armed;
  status(armed ? '用笔或手指圈出要改的位置。' : '批注单独保存，不改动幻灯内容。');
  render();
};
svg.onpointerdown = (e) => {
  if (!previewUrl || previewStale || !armed || !e.isPrimary || e.button !== 0) return;
  const p = point(svg.getBoundingClientRect(), e.clientX, e.clientY);
  if (!p) return;
  svg.setPointerCapture(e.pointerId);
  live = { pointer: e.pointerId, points: [p] };
  e.preventDefault();
  render();
};
function track(e, final) {
  if (!live || live.pointer !== e.pointerId) return;
  const samples = (!final && e.getCoalescedEvents?.()) || [];
  for (const sample of samples.length ? samples : [e]) {
    const p = point(svg.getBoundingClientRect(), sample.clientX, sample.clientY);
    if (!p || Math.hypot(p[0] - live.points.at(-1)[0], p[1] - live.points.at(-1)[1]) < 0.0015)
      continue;
    if (live.points.length >= 512) live.points = live.points.filter((_, index) => index % 2 === 0);
    live.points.push(p);
  }
  if (final) {
    if (live.points.length >= 3) {
      draft = live.points;
      armed = false;
      status('圈线就绪。填入修改意见，再加入待交接。');
    }
    live = null;
  }
  render();
}
svg.onpointermove = (e) => track(e, false);
svg.onpointerup = (e) => track(e, true);
svg.onpointercancel = svg.onlostpointercapture = (e) => {
  if (live?.pointer !== e.pointerId) return;
  live = null;
  render();
};
el('note').oninput = render;
el('discard').onclick = () => {
  draft = null;
  el('note').value = '';
  status('已取消本次圈线。');
  render();
};
el('save').onclick = () => {
  if (!session?.scope || !draft || !el('note').value.trim() || !storageOK) return;
  const record = {
    id: crypto.randomUUID(),
    points: draft,
    note: el('note').value.trim(),
    pageRevision: session.scope.pageRevision,
    renderRevision: session.scope.renderRevision,
  };
  const packet = {
    schemaVersion: 1,
    operationId: crypto.randomUUID(),
    ...session.scope,
    entries: [record],
  };
  if (!commit({ ...state, queue: [...state.queue, { packet, status: 'queued' }] })) return;
  draft = null;
  el('note').value = '';
  status('已保存在本机，连接恢复后同步。', packet.operationId);
  render();
  void sync();
};
el('export').onclick = () => {
  const url = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { schemaVersion: 1, operations: state.queue.map((op) => op.packet) },
          null,
          2,
        ),
      ],
      { type: 'application/json' },
    ),
  );
  const a = document.createElement('a');
  a.download = 'huandeng-tablet-markup.json';
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status('已导出批注副本，待交接列表仍保留。');
};
setupScope();
linkState(session ? '恢复连接中…' : '等待配对');
render();
void resume(true);
navigator.serviceWorker?.register('./sw.js').catch(() => status('离线页面缓存未就绪。'));
