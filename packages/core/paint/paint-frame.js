// Thin host for upstream Klecks. The parent owns the page revision and every filesystem write.
const status = document.getElementById('paint-status');
const origin = window.location.origin;
const parentWindow = window.parent;
let editor;
let pending;
let opened = false;
let hostSize;
let checkingRecovery = false;
let lastDirty;
const emitDirty = (dirty) => {
  if (lastDirty === dirty) return;
  lastDirty = dirty;
  send({ type: 'huandeng-paint:dirty', dirty });
};
const send = (message, transfer = []) => parentWindow.postMessage(message, origin, transfer);
const dimensionsOK = (w, h) =>
  Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 2048 && h <= 2048;
const showError = (message) => {
  status.textContent = message;
  status.hidden = false;
};
const settle = (ok, error) => {
  if (!pending) return;
  const { succeed, fail, timer } = pending;
  pending = undefined;
  clearTimeout(timer);
  if (ok) {
    status.hidden = true;
    succeed();
  } else {
    showError(error || 'Save failed. Your work is still open.');
    fail();
  }
};
const applyHostTheme = (request) => {
  if (typeof request.dark !== 'boolean') return;
  const root = document.documentElement;
  const dark = request.dark;
  const enforce = () => {
    if (root.classList.contains('kl-theme-dark') !== dark)
      root.classList.toggle('kl-theme-dark', dark);
  };
  root.dataset.hdPaintTheme = dark ? 'dark' : 'light';
  root.dataset.hdPaintAppearance = request.appearance === 'classic' ? 'classic' : 'glass';
  for (const token of [
    'background',
    'foreground',
    'muted',
    'muted-foreground',
    'border',
    'primary',
    'primary-foreground',
    'at-palette',
    'at-line',
    'at-accent',
  ]) {
    const value = request.colors?.[token];
    if (typeof value === 'string' && CSS.supports('color', value))
      root.style.setProperty('--hd-paint-' + token, value);
  }
  // The pinned embed already listens for this preference. Drive its own renderer too,
  // rather than only changing the CSS class and leaving the pasteboard in the OS theme.
  const key = 'klecks-theme';
  try {
    if (localStorage.getItem(key) !== root.dataset.hdPaintTheme) {
      localStorage.setItem(key, root.dataset.hdPaintTheme);
      window.dispatchEvent(new StorageEvent('storage', { key }));
    }
  } catch {
    // Embedded browsers may disable storage; apply the host chrome anyway.
  }
  enforce();
};

const mountInspectorLabels = () => {
  const sidebar = document.querySelector('.kl-toolspace');
  const actions = sidebar?.querySelector('.kl-toolspace-row');
  const tabs = sidebar?.querySelector('.tabrow');
  if (!actions || !tabs || sidebar.dataset.hdInspector) return false;
  sidebar.dataset.hdInspector = 'true';
  const zh = navigator.language.startsWith('zh');
  const heading = document.createElement('h1');
  heading.className = 'hd-paint-inspector-title';
  heading.textContent = zh ? '\u7ed8\u753b' : 'Paint';
  actions.prepend(heading);
  tabs.classList.add('hd-paint-tool-tabs');
  const brush = tabs.children[0];
  const layers = tabs.children[7];
  const labelTab = (tab, label) => {
    if (!tab) return;
    tab.dataset.hdTextTab = label;
    const caption = document.createElement('span');
    caption.className = 'hd-paint-tab-label';
    caption.textContent = label;
    tab.append(caption);
  };
  labelTab(brush, zh ? '\u753b\u7b14' : 'Brush');
  labelTab(layers, zh ? '\u56fe\u5c42' : 'Layers');
  const group = document.createElement('h2');
  group.className = 'hd-paint-inspector-group';
  tabs.after(group);
  const updateGroup = () => {
    const active = tabs.querySelector('.tabrow__tab--opened, .tabrow__tab--opened-accented');
    group.textContent =
      active === brush
        ? zh
          ? '\u753b\u7b14\u4e0e\u989c\u8272'
          : 'Brush & color'
        : active === layers
          ? zh
            ? '\u56fe\u5c42'
            : 'Layers'
          : active?.title?.split(' [')[0] || (zh ? '\u7ed8\u753b\u5de5\u5177' : 'Paint tools');
  };
  new MutationObserver(updateGroup).observe(tabs, {
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
  });
  updateGroup();
  return true;
};

window.addEventListener('message', async (event) => {
  if (event.source !== parentWindow || event.origin !== origin) return;
  const request = event.data;
  if (request?.type === 'huandeng-paint:theme') {
    applyHostTheme(request);
    return;
  }
  if (request?.type === 'huandeng-paint:saved') {
    settle(request.ok === true, typeof request.error === 'string' ? request.error : undefined);
    return;
  }
  if (request?.type === 'huandeng-paint:validate-recovery') {
    if (!editor || !hostSize || pending || !Number.isSafeInteger(request.id)) return;
    if (checkingRecovery) {
      send({
        type: 'huandeng-paint:recovery-validated',
        id: request.id,
        error: 'Paint is still reading another file.',
      });
      return;
    }
    checkingRecovery = true;
    let error;
    try {
      if (
        !(request.psd instanceof ArrayBuffer) ||
        request.psd.byteLength > 16 * 1024 * 1024 ||
        request.psd.byteLength < 26
      ) {
        throw new Error('Choose a PSD file up to 16 MiB.');
      }
      const header = new DataView(request.psd);
      if (
        header.getUint32(0) !== 0x38425053 ||
        header.getUint16(4) !== 1 ||
        ![3, 4].includes(header.getUint16(12)) ||
        header.getUint16(22) !== 8 ||
        header.getUint16(24) !== 3
      ) {
        throw new Error('Choose an 8-bit RGB Photoshop PSD.');
      }
      const [width, height] = hostSize;
      const dimensionsError =
        'PSD dimensions must match this slide canvas (' + width + ' × ' + height + ' pixels).';
      if (header.getUint32(18) !== width || header.getUint32(14) !== height)
        throw new Error(dimensionsError);
      const project = await editor.readPSD(request.psd);
      if (
        !project ||
        project.width !== width ||
        project.height !== height ||
        !Array.isArray(project.layers) ||
        !project.layers.length ||
        project.layers.length > 16
      )
        throw new Error('Choose a readable PSD with 1 to 16 editable layers.');
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Unable to read this PSD.';
    } finally {
      checkingRecovery = false;
    }
    send({ type: 'huandeng-paint:recovery-validated', id: request.id, error });
    return;
  }
  if (request?.type !== 'huandeng-paint:open' || opened) return;
  if (
    !dimensionsOK(request.width, request.height) ||
    (request.psd !== undefined && !(request.psd instanceof ArrayBuffer)) ||
    (request.reference !== undefined && !(request.reference instanceof ArrayBuffer))
  ) {
    const error = 'Paint supports page dimensions up to 2048 × 2048 pixels.';
    showError(error);
    send({ type: 'huandeng-paint:open-error', error });
    return;
  }
  opened = true;
  try {
    const slideReference =
      request.reference === undefined
        ? undefined
        : await createImageBitmap(new Blob([request.reference], { type: 'image/png' }));
    if (
      slideReference &&
      (slideReference.width !== request.width || slideReference.height !== request.height)
    ) {
      slideReference.close();
      throw new Error('The slide reference dimensions do not match the drawing canvas.');
    }
    let bottomBar;
    if (slideReference) {
      bottomBar = document.createElement('label');
      bottomBar.style.cssText =
        'display:flex;align-items:center;gap:8px;padding:8px 12px;font:12px system-ui';
      const toggle = document.createElement('input');
      toggle.id = 'paint-reference-visible';
      toggle.type = 'checkbox';
      toggle.checked = true;
      toggle.addEventListener('change', () =>
        window.dispatchEvent(
          new CustomEvent('huandeng-paint:reference-visibility', { detail: toggle.checked }),
        ),
      );
      bottomBar.append(
        toggle,
        navigator.language.startsWith('zh') ? '幻灯参考' : 'Slide reference',
      );
    }
    editor = new window.Klecks({
      slideReference,
      bottomBar,
      onPaintDirtyChange: emitDirty,
      embedUrl: new URL('/paint/', origin).href,
      logoImg: new URL('/paint/huandeng-paint.svg', origin).href,
      enableImageDropperImport: false,
      onSubmit: async (succeed, fail) => {
        if (pending) return;
        const current = {
          succeed,
          fail,
          timer: setTimeout(
            () => settle(false, 'Save did not respond. Your work is still open.'),
            60000,
          ),
        };
        pending = current;
        try {
          const png = await (await editor.getPNG()).arrayBuffer();
          const psd = await (await editor.getPSD()).arrayBuffer();
          if (pending !== current) return;
          send({ type: 'huandeng-paint:save', png, psd }, [png, psd]);
        } catch {
          settle(false, 'Paint could not prepare the artwork for saving.');
        }
      },
    });
    const blank = {
      width: request.width,
      height: request.height,
      layers: [
        {
          name: 'Painting',
          isVisible: true,
          opacity: 1,
          mixModeStr: 'source-over',
          image: { fill: 'transparent' },
        },
      ],
    };
    const project = request.psd === undefined ? blank : await editor.readPSD(request.psd);
    if (!project || project.width !== request.width || project.height !== request.height)
      throw new Error('The stored artwork dimensions do not match the slide.');
    if (request.newLayerName !== undefined) {
      const base = typeof request.newLayerName === 'string' ? request.newLayerName.trim() : '';
      if (!base || base.length > 64) throw new Error('The continuation layer name is invalid.');
      // MAX_LAYERS at the pinned Klecks revision. Refuse instead of editing an existing layer.
      if (project.layers.length >= 16) {
        throw new Error(
          'This painting already has 16 layers. Open normal Paint and free a layer before starting a separate continuation.',
        );
      }
      const names = new Set(project.layers.map((layer) => layer.name));
      let name = base;
      for (let index = 2; names.has(name); index++) name = `${base} (${index})`;
      project.layers = [
        ...project.layers,
        {
          name,
          isVisible: true,
          opacity: 1,
          mixModeStr: 'source-over',
          image: { fill: 'transparent' },
        },
      ];
    }
    editor.openProject(project);
    hostSize = [request.width, request.height];
    if (typeof MutationObserver === 'function' && !mountInspectorLabels()) {
      const observer = new MutationObserver(() => {
        if (mountInspectorLabels()) observer.disconnect();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => observer.disconnect(), 15000);
    }
    status.hidden = true;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to open artwork';
    showError(message);
    send({ type: 'huandeng-paint:open-error', error: message });
  }
});
if (parentWindow !== window) send({ type: 'huandeng-paint:ready' });
