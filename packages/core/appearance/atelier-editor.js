function markPalettes() {
  for (const menu of document.querySelectorAll('[data-slot="dropdown-menu-content"].grid')) {
    if (
      menu.closest('body') &&
      menu.querySelectorAll(':scope > [data-slot="dropdown-menu-item"]').length >= 15 &&
      !menu.hasAttribute('data-hd-atelier-palette')
    )
      menu.setAttribute('data-hd-atelier-palette', '');
  }
}

function installGlassWindowOptics() {
  const agNamespace = 'http://www.w3.org/2000/svg';
  const agPaneSelector = '.hd-navigation, .hd-inspector-container [data-hd-inspector]';
  const agSvg = document.createElementNS(agNamespace, 'svg');
  agSvg.setAttribute('width', '0');
  agSvg.setAttribute('height', '0');
  agSvg.setAttribute('aria-hidden', 'true');
  agSvg.classList.add('atelier-optical-definitions');
  const agDefs = document.createElementNS(agNamespace, 'defs');
  agSvg.append(agDefs);

  function agMap(width, height) {
    const canvas = document.createElement('canvas');
    const cols = Math.min(160, width);
    const rows = Math.min(330, height);
    canvas.width = cols;
    canvas.height = rows;
    const context = canvas.getContext('2d');
    if (!context) return null;
    const data = context.createImageData(cols, rows);
    const radius = 12;
    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        const x = ((col + 0.5) * width) / cols;
        const y = ((row + 0.5) * height) / rows;
        const vx = x - Math.max(radius, Math.min(width - radius, x));
        const vy = y - Math.max(radius, Math.min(height - radius, y));
        const length = Math.hypot(vx, vy);
        const factor = Math.min(1, length / radius) ** 2.4;
        const o = (row * cols + col) * 4;
        data.data[o] = 128 + (112 * factor * vx) / (length || 1);
        data.data[o + 1] = 128 + (112 * factor * vy) / (length || 1);
        data.data[o + 2] = 128;
        data.data[o + 3] = 255;
      }
    }
    context.putImageData(data, 0, 0);
    return canvas.toDataURL('image/png');
  }

  const agLenses = new Map();
  const agMotionPref = matchMedia('(prefers-reduced-transparency: reduce)');
  let agResizeTimer = 0;
  let agCount = 0;
  let agEnabled;
  function agLens(pane) {
    let state = agLenses.get(pane);
    if (state) return state;
    const filter = document.createElementNS(agNamespace, 'filter');
    const image = document.createElementNS(agNamespace, 'feImage');
    const displacement = document.createElementNS(agNamespace, 'feDisplacementMap');
    const id = `atelier-rim-${++agCount}`;
    filter.id = id;
    filter.setAttribute('color-interpolation-filters', 'sRGB');
    for (const axis of ['x', 'y']) filter.setAttribute(axis, '0%');
    for (const axis of ['width', 'height']) filter.setAttribute(axis, '100%');
    image.setAttribute('preserveAspectRatio', 'none');
    image.setAttribute('result', 'rim-map');
    displacement.setAttribute('in', 'SourceGraphic');
    displacement.setAttribute('in2', 'rim-map');
    displacement.setAttribute('scale', '15');
    displacement.setAttribute('xChannelSelector', 'R');
    displacement.setAttribute('yChannelSelector', 'G');
    filter.append(image, displacement);
    agDefs.append(filter);
    state = { filter, image, id, width: 0, height: 0 };
    agLenses.set(pane, state);
    return state;
  }
  function agRefresh() {
    for (const [pane, state] of agLenses) {
      if (!pane.isConnected) {
        state.filter.remove();
        agResize.unobserve(pane);
        agLenses.delete(pane);
        continue;
      }
      const width = pane.offsetWidth - pane.clientLeft * 2;
      const height = pane.offsetHeight - pane.clientTop * 2;
      if (agMotionPref.matches || width < 28 || height < 28) continue;
      if (width === state.width && height === state.height) continue;
      const map = agMap(width, height);
      if (!map) continue;
      state.image.setAttribute('href', map);
      state.image.setAttribute('width', `${width}`);
      state.image.setAttribute('height', `${height}`);
      state.width = width;
      state.height = height;
      pane.style.setProperty('--ag-edge-filter', `url(#${state.id}) saturate(1.11)`);
    }
  }
  function agQueue() {
    if (!agEnabled) return;
    window.clearTimeout(agResizeTimer);
    agResizeTimer = window.setTimeout(agRefresh, 65);
  }
  const agResize = new ResizeObserver(agQueue);
  function agObserve() {
    let updated = false;
    for (const pane of document.querySelectorAll(agPaneSelector)) {
      if (!agLenses.has(pane)) {
        agLens(pane);
        agResize.observe(pane);
        updated = true;
      }
    }
    if (updated || [...agLenses.keys()].some((pane) => !pane.isConnected)) agQueue();
  }
  const agRoot = document.getElementById('root');
  const appearance = document.documentElement;
  const agWatch = new MutationObserver(syncOptics);
  function syncOptics() {
    const enabled = appearance.dataset.hdAppearance !== 'classic';
    if (enabled !== agEnabled) {
      agEnabled = enabled;
      agWatch.disconnect();
      agWatch.observe(appearance, { attributes: true, attributeFilter: ['data-hd-appearance'] });
      if (enabled) {
        document.body.append(agSvg);
        if (agRoot) agWatch.observe(agRoot, { childList: true, subtree: true });
      } else {
        window.clearTimeout(agResizeTimer);
        agResize.disconnect();
        for (const pane of agLenses.keys()) pane.style.removeProperty('--ag-edge-filter');
        agLenses.clear();
        agDefs.replaceChildren();
        agSvg.remove();
      }
    }
    if (enabled) agObserve();
  }
  agMotionPref.addEventListener('change', agQueue);
  syncOptics();

  function agTabGeometry(value) {
    const width = value?.orientation === 'vertical' ? (value.collapsed ? 52 : 224) : 0;
    document.documentElement.style.setProperty('--ag-rail-w', `${width}px`);
  }
  const agHost = window.huandengDesktop;
  if (agHost?.getTabLayout) {
    void agHost.getTabLayout().then(agTabGeometry, () => {});
    agHost.onTabLayoutChanged?.(agTabGeometry);
  }
}

if (location.pathname === '/huandeng') installGlassWindowOptics();

function installAtelierSelection() {
  const root = document.getElementById('root');
  const projectTrack = document.getElementById('project-tabs');
  const shells = projectTrack
    ? [['#project-tabs', '.project-tab', '[aria-selected="true"]', 'project']]
    : [];
  const tracks = [
    ['.hd-navigation-tabs', ':scope > button[aria-pressed]', '[aria-pressed="true"]', 'pill'],
    [
      '.hd-workspace-view-switch',
      ':scope > [data-hd-workspace-view]',
      '[aria-pressed="true"]',
      'pill',
    ],
    [
      '[data-hd-inspector] > [role="tablist"]',
      ':scope > [data-hd-inspector-tab]',
      '[aria-selected="true"]',
      'pill',
    ],
    ['[data-hd-document-tabs]', '[data-hd-document-tab]', '[aria-selected="true"]', 'document'],
    [
      '[data-slot="tabs-list"]:not(.hd-navigation-tabs)',
      '[data-slot="tabs-trigger"]',
      '[aria-selected="true"]',
      'pill',
    ],
    [
      '[data-hd-tab-settings] .grid',
      ':scope > button[aria-pressed]',
      '[aria-pressed="true"]',
      'pill',
    ],
    [
      '[data-hd-asset-library] fieldset',
      ':scope > button[aria-pressed]',
      '[aria-pressed="true"]',
      'pill',
    ],
    [
      '[data-testid="project-activity"] fieldset',
      ':scope > button[aria-pressed]',
      '[aria-pressed="true"]',
      'pill',
    ],
    ['[data-hd-thumbnail-scroll]', '[data-hd-thumbnail-key]', '[aria-pressed="true"]', 'card'],
    ['[data-hd-browser-scroll]', '[data-hd-browser-card]', '[data-selected]', 'browser'],
    [
      '[data-hd-section-manager] nav',
      '[data-hd-section-manager-item]',
      '[aria-current="true"]',
      'row',
    ],
    [
      '[data-hd-section-manager] .grid:has(> [data-hd-section-member])',
      ':scope > [data-hd-section-member]',
      '[aria-pressed="true"]',
      'card',
    ],
  ];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const current = new WeakMap();
  const watched = new Set();
  let requested = 0;
  let enabled = false;
  const appearanceRoot = document.documentElement;

  function findTracks() {
    if (projectTrack) return shells;
    if (!root?.querySelector('.hd-editor')) return [];
    return tracks;
  }

  function queue() {
    if (enabled && !requested) requested = requestAnimationFrame(update);
  }

  const sizes = new ResizeObserver(queue);
  function trackSize(element) {
    if (!watched.has(element)) {
      watched.add(element);
      sizes.observe(element);
    }
  }

  function clear(track, state) {
    track.removeAttribute('data-hd-shared-selection');
    track.removeAttribute('data-hd-selection-moving');
    if (state) {
      window.clearTimeout(state.timer);
      current.delete(track);
    }
  }

  function property(track, key, number) {
    const value = `${Math.round(number * 4) / 4}px`;
    if (track.style.getPropertyValue(key) !== value) track.style.setProperty(key, value);
  }

  function draw(track, items, active, kind) {
    let state = current.get(track);
    if (items.length < 2 || active.length !== 1) {
      if (state) clear(track, state);
      return;
    }
    const selected = active[0];
    const target = kind === 'document' ? selected.parentElement : selected;
    const origin = track.getBoundingClientRect();
    const box = target?.getBoundingClientRect();
    if (!target || !origin.width || !origin.height || !box?.width || !box.height) {
      if (state) clear(track, state);
      return;
    }
    trackSize(track);
    trackSize(target);
    const shape =
      kind === 'browser'
        ? track.closest('[data-hd-browser-display]')?.getAttribute('data-hd-browser-display') ===
          'outline'
          ? 'row'
          : 'card'
        : kind;
    const orientation = projectTrack ? document.body.dataset.orientation : '';
    const previous = state;
    const canMove =
      previous &&
      previous.target !== target &&
      previous.target.isConnected &&
      previous.shape === shape &&
      previous.orientation === orientation &&
      !reduced.matches;
    if (!state) {
      state = { target, shape, orientation, timer: 0 };
      current.set(track, state);
    } else if (canMove) {
      window.clearTimeout(state.timer);
      track.setAttribute('data-hd-selection-moving', '');
      state.timer = window.setTimeout(() => track.removeAttribute('data-hd-selection-moving'), 340);
    } else if (state.orientation !== orientation || state.shape !== shape || reduced.matches) {
      window.clearTimeout(state.timer);
      track.removeAttribute('data-hd-selection-moving');
    }

    const sx = origin.width / track.offsetWidth;
    const sy = origin.height / track.offsetHeight;
    property(track, '--al-x', (box.left - origin.left) / sx + track.scrollLeft - track.clientLeft);
    property(track, '--al-y', (box.top - origin.top) / sy + track.scrollTop - track.clientTop);
    property(track, '--al-width', box.width / sx);
    property(track, '--al-height', box.height / sy);
    if (track.getAttribute('data-hd-shared-selection') !== shape)
      track.setAttribute('data-hd-shared-selection', shape);
    state.target = target;
    state.shape = shape;
    state.orientation = orientation;
  }

  function update() {
    requested = 0;
    if (!enabled) return;
    if (!projectTrack) {
      const editor = root?.querySelector('.hd-editor');
      const board = editor?.querySelector('.hd-navigation')?.parentElement;
      if (board?.parentElement === editor && !board.hasAttribute('data-hd-atelier-board'))
        board.setAttribute('data-hd-atelier-board', '');
      markPalettes();
    }
    for (const element of watched) {
      if (!element.isConnected) {
        sizes.unobserve(element);
        watched.delete(element);
      }
    }
    for (const [selector, itemSelector, activeSelector, kind] of findTracks()) {
      for (const track of document.querySelectorAll(selector)) {
        const items = [...track.querySelectorAll(itemSelector)];
        draw(
          track,
          items,
          items.filter((item) => item.matches(activeSelector)),
          kind,
        );
      }
    }
    if (!projectTrack) {
      const reviewTrack = document.querySelector('[data-hd-review-side]')?.parentElement;
      if (reviewTrack) {
        const items = [...reviewTrack.querySelectorAll(':scope > [data-hd-review-side]')];
        draw(
          reviewTrack,
          items,
          items.filter((item) => item.matches('[aria-pressed="true"]')),
          'pill',
        );
      }
    }
  }

  const watch = new MutationObserver((changes) => {
    if (
      changes.some(
        (change) =>
          change.target === appearanceRoot && change.attributeName === 'data-hd-appearance',
      )
    )
      syncSelection();
    if (!enabled) return;
    for (const change of changes) {
      if (change.target instanceof Element && !change.target.closest('[data-pptd-page]')) {
        queue();
        return;
      }
    }
  });
  function syncSelection() {
    enabled = appearanceRoot.dataset.hdAppearance !== 'classic';
    watch.disconnect();
    watch.observe(appearanceRoot, { attributes: true, attributeFilter: ['data-hd-appearance'] });
    if (enabled) {
      watch.observe(document.body, {
        attributes: true,
        attributeFilter: [
          'aria-pressed',
          'aria-selected',
          'aria-current',
          'data-selected',
          'data-orientation',
          'data-collapsed',
          'class',
          'hidden',
        ],
        childList: true,
        subtree: true,
      });
      queue();
    } else {
      if (requested) cancelAnimationFrame(requested);
      requested = 0;
      sizes.disconnect();
      watched.clear();
      for (const track of document.querySelectorAll('[data-hd-shared-selection]'))
        clear(track, current.get(track));
    }
  }
  syncSelection();
  reduced.addEventListener('change', queue);
  window.addEventListener('resize', queue, { passive: true });
  queue();
}

if (document.getElementById('project-tabs') || location.pathname === '/huandeng')
  installAtelierSelection();
