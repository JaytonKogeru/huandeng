import type { UiValues } from '../../locale/huandeng';
import { type CutGroup, cutAnchorMessage } from '../../pptd/cut-sheet';
import type { Diagnostic, PageSnapshot } from '../../pptd/types';
import type { EditorKeyboardCommand } from './pptd-keyboard';

export function uniqueCutTrackTitle(
  suggested: string,
  fallback: string,
  groups: readonly Pick<CutGroup, 'title'>[],
): string {
  const key = (title: string) => title.trim().normalize().toLowerCase();
  const taken = new Set(groups.map(({ title }) => key(title)));
  const base = suggested.trim() || fallback;
  const withSuffix = (suffix: string) =>
    base
      .slice(0, 160 - suffix.length)
      .replace(/[\uD800-\uDBFF]$/u, '')
      .trimEnd() + suffix;
  let title = withSuffix('');
  for (let number = 2; taken.has(key(title)); number++) title = withSuffix(` ${number}`);
  return title;
}

export function cutWarningText(
  diagnostic: Diagnostic,
  t: (message: string, values?: UiValues) => string,
) {
  if (diagnostic.code === 'CUT_ANCHOR_MISSING' && diagnostic.cutAnchor) {
    return t(cutAnchorMessage[diagnostic.cutAnchor.kind], { track: diagnostic.cutAnchor.track });
  }
  if (diagnostic.code === 'CUT_ASSET_UNAVAILABLE' && diagnostic.path) {
    return t('Track asset {asset} is unavailable. Restore or replace it.', {
      asset: diagnostic.path,
    });
  }
  return diagnostic.message;
}

export function cutRouteKey(page: Pick<PageSnapshot, 'pageId' | 'occurrenceId'>): string {
  return page.occurrenceId ?? page.pageId;
}

export function cutAxisDestination(
  keys: readonly string[],
  current: string | undefined,
  key: string,
  queued?: string,
) {
  if (!keys.length) return null;
  if (key === 'Home') return keys[0];
  if (key === 'End') return keys[keys.length - 1];
  const direction =
    key === 'ArrowLeft' || key === 'PageUp'
      ? -1
      : key === 'ArrowRight' || key === 'PageDown'
        ? 1
        : 0;
  if (!direction) return null;
  const queuedIndex = queued ? keys.indexOf(queued) : -1;
  const index = queuedIndex >= 0 ? queuedIndex : current ? keys.indexOf(current) : -1;
  if (index < 0) return keys[0];
  return keys[Math.max(0, Math.min(keys.length - 1, index + direction))];
}

export function cutIntentAllowed(command: EditorKeyboardCommand): boolean {
  return [
    'help',
    'save',
    'focus-region',
    'cancel',
    'undo',
    'redo',
    'present',
    'page-step',
    'page-boundary',
    'presentation-blackout',
    'presentation-fullscreen',
  ].includes(command.type);
}

export function cutColumnWindow(
  count: number,
  scrollLeft: number,
  width: number,
  columnWidth: number,
  sidebarWidth: number,
) {
  if (count <= 0 || columnWidth <= 0) return { start: 0, end: 0 };
  const start = Math.max(
    0,
    Math.min(count, Math.floor((scrollLeft - sidebarWidth) / columnWidth) - 2),
  );
  const end = Math.max(
    start,
    Math.min(count, Math.ceil((scrollLeft + width - sidebarWidth) / columnWidth) + 2),
  );
  return { start, end };
}
