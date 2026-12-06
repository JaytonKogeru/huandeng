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
