const captureTimeoutMs = 5000;
const errorText = (error) => String(error?.message ?? error);

async function boundedCapture(read) {
  let timer;
  try {
    return {
      data: await Promise.race([
        Promise.resolve().then(read),
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Failure diagnostics timed out after 5 seconds.')),
            captureTimeoutMs,
          );
        }),
      ]),
    };
  } catch (error) {
    return { captureError: errorText(error) };
  } finally {
    clearTimeout(timer);
  }
}

/** Read only after an acceptance failure; never change window, selection or document state. */
export async function captureAcceptanceFailure(application) {
  const capturedAt = new Date().toISOString();
  try {
    if (!application)
      return { capturedAt, captureError: 'The acceptance application is unavailable.' };
    const native = boundedCapture(() =>
      application.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().map((window) => {
          try {
            return {
              id: window.id,
              title: window.getTitle(),
              visible: window.isVisible(),
              minimized: window.isMinimized(),
              bounds: window.getBounds(),
              contentSize: window.getContentSize(),
              children: window.contentView.children.map((view) => {
                try {
                  return {
                    visible: view.getVisible(),
                    bounds: view.getBounds(),
                    contentsId: view.webContents?.id ?? null,
                    url: view.webContents?.getURL().split(/[?#]/, 1)[0] ?? null,
                  };
                } catch (error) {
                  return { captureError: String(error?.message ?? error) };
                }
              }),
            };
          } catch (error) {
            return { captureError: String(error?.message ?? error) };
          }
        }),
      ),
    );
    let pages = [];
    let pagesError;
    try {
      pages = application.context().pages();
    } catch (error) {
      pagesError = errorText(error);
    }
    const renderers = Promise.all(
      pages.map(async (page) => {
        let url;
        try {
          url = page.url().split(/[?#]/, 1)[0];
          if (!/^https?:\/\/[^/]+\/huandeng(?:\/|$)/.test(url)) return null;
          // Keep DOM evidence even if the main-process context request cannot complete.
          const [dom, desktop] = await Promise.all([
            boundedCapture(() =>
              page.evaluate(() => {
                const canvases = document.querySelectorAll('[data-hd-editor-canvas]');
                const ancestors = [];
                for (let element = canvases[0]; element; element = element.parentElement) {
                  const rect = element.getBoundingClientRect();
                  const css = getComputedStyle(element);
                  ancestors.push({
                    tag: element.tagName,
                    id: element.id,
                    class: element.className,
                    hidden: element.hidden,
                    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
                    display: css.display,
                    visibility: css.visibility,
                  });
                }
                return {
                  viewport: { width: innerWidth, height: innerHeight },
                  visibility: document.visibilityState,
                  focused: document.hasFocus(),
                  view:
                    document
                      .querySelector('[data-hd-current-workspace-view]')
                      ?.getAttribute('data-hd-current-workspace-view') ?? null,
                  canvasCount: canvases.length,
                  canvas: ancestors[0] ?? null,
                  ancestors,
                };
              }),
            ),
            boundedCapture(() =>
              page.evaluate(async () => {
                const host = window.huandengDesktop;
                const [context, workspace] = await Promise.all([
                  host?.getContext?.(),
                  host?.getWorkspace?.(),
                ]);
                return {
                  entryPath: context?.entryPath ?? null,
                  activeId: workspace?.activeId ?? null,
                  projects:
                    workspace?.projects?.map(({ id, entryPath }) => ({ id, entryPath })) ?? [],
                };
              }),
            ),
          ]);
          const failures = [
            dom.captureError && 'Renderer DOM: ' + dom.captureError,
            desktop.captureError && 'Desktop context: ' + desktop.captureError,
          ].filter(Boolean);
          return {
            url,
            ...dom.data,
            ...desktop.data,
            ...(failures.length ? { captureError: failures.join('; ') } : {}),
          };
        } catch (error) {
          return { url, captureError: errorText(error) };
        }
      }),
    );
    const [nativeResult, rendererResults] = await Promise.all([native, renderers]);
    return {
      capturedAt,
      nativeWindows: nativeResult.data ?? [],
      renderers: rendererResults.filter(Boolean),
      ...(nativeResult.captureError ? { nativeCaptureError: nativeResult.captureError } : {}),
      ...(pagesError ? { captureError: pagesError } : {}),
    };
  } catch (error) {
    return { capturedAt, captureError: errorText(error) };
  }
}
