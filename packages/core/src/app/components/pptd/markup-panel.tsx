import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import type { SlideReviewAnnotation } from '../../../pptd/types';
import type { CanvasHandoffScope } from './canvas-handoff';
import { markIsCurrent, markupHandoff } from './slide-markup';

export function MarkupPanel({
  marks,
  scope,
  selectedId,
  draft,
  note,
  onNote,
  onAttach,
  onSave,
  onCancel,
  onClose,
  onSelect,
  onResolve,
  onPaint,
  onRemove,
  busy,
}: {
  marks: readonly SlideReviewAnnotation[];
  scope: CanvasHandoffScope;
  selectedId?: string;
  draft?: {
    elementId?: string;
    stale: boolean;
    strokes: number;
    full: boolean;
    attachable: boolean;
  };
  note: string;
  onNote: (note: string) => void;
  onAttach: () => void;
  onSave: () => void;
  onCancel: () => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onResolve: (mark: SlideReviewAnnotation) => void;
  onRemove: (id: string) => void;
  onPaint?: (markId: string) => void;
  busy: boolean;
}) {
  const { locale } = useHuandengLocale();
  const local = (en: string, zh: string) => (locale === 'zh-CN' ? zh : en);
  const [status, setStatus] = useState('');
  const mark = marks.find((item) => item.id === selectedId);
  const stale = mark ? !markIsCurrent(mark, scope) : false;
  return (
    <section
      data-hd-markup-panel
      onKeyDown={(event) => {
        if (
          event.key !== 'Escape' ||
          event.nativeEvent.isComposing ||
          event.keyCode === 229 ||
          busy
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
      aria-label={local('Slide markup', '\u5e7b\u706f\u6279\u6ce8')}
      className="h-44 shrink-0 overflow-auto border-t border-border bg-background px-4 py-3 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <strong>{local('Slide markup', '\u5e7b\u706f\u6279\u6ce8')}</strong>
        <Button className="ml-auto" size="xs" variant="ghost" disabled={busy} onClick={onClose}>
          {local('Done', '\u5b8c\u6210')}
        </Button>
        <span className="text-muted-foreground">
          {local(
            'Draw one or more strokes, then save them together. Markup stays out of exports.',
            '\u53ef\u753b\u591a\u7b14\uff0c\u518d\u4e00\u8d77\u4fdd\u5b58\u3002\u6279\u6ce8\u4e0d\u4f1a\u5bfc\u51fa\u3002',
          )}
        </span>
      </div>
      {draft ? (
        <div className="mt-2 flex items-start gap-2">
          <Textarea
            aria-label={local('Markup instruction', '\u6279\u6ce8\u610f\u89c1')}
            maxLength={500}
            value={note}
            onChange={(event) => onNote(event.currentTarget.value)}
            placeholder={local(
              'What should change in this area? (optional)',
              '\u8fd9\u91cc\u5e0c\u671b\u600e\u4e48\u6539\uff1f\uff08\u53ef\u9009\uff09',
            )}
            className="min-h-14 flex-1 text-xs"
          />
          <div className="flex flex-col items-start gap-1">
            <div className="flex gap-2">
              <Button size="sm" disabled={busy || draft.stale} onClick={onSave}>
                {local('Save markup', '\u4fdd\u5b58\u6279\u6ce8')}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
                {local('Discard draft', '\u653e\u5f03\u8349\u7a3f')}
              </Button>
            </div>
            <span className="text-muted-foreground" data-hd-markup-draft-count>
              {draft.strokes} {local(draft.strokes === 1 ? 'stroke' : 'strokes', '\u7b14')}
              {draft.full && local(' (limit reached)', '\uff08\u5df2\u8fbe\u4e0a\u9650\uff09')}
            </span>
            {(draft.attachable || draft.elementId) && (
              <Button size="sm" variant="ghost" disabled={busy || draft.stale} onClick={onAttach}>
                {draft.elementId
                  ? local('Remove object link', '\u53d6\u6d88\u5bf9\u8c61\u5173\u8054')
                  : local('Attach to selected object', '\u5173\u8054\u9009\u4e2d\u5bf9\u8c61')}
              </Button>
            )}
            {draft.elementId && (
              <span className="text-muted-foreground">
                {local(
                  'Attached to selected object',
                  '\u5df2\u5173\u8054\u9009\u4e2d\u7684\u539f\u751f\u5bf9\u8c61',
                )}
              </span>
            )}
            {draft.stale && (
              <span role="alert">
                {local(
                  'Slide changed. Redraw the markup.',
                  '\u9875\u9762\u5df2\u53d8\u5316\uff0c\u8bf7\u91cd\u65b0\u5708\u753b\u3002',
                )}
              </span>
            )}
          </div>
        </div>
      ) : null}
      {!!marks.length && (
        <div className="mt-2 flex flex-wrap items-center gap-1">
          {marks.map((item, index) => (
            <Button
              key={item.id}
              size="sm"
              variant={item.id === selectedId ? 'secondary' : 'ghost'}
              aria-pressed={item.id === selectedId}
              aria-label={local('Markup', '\u6279\u6ce8') + ' ' + (index + 1)}
              data-hd-select-markup={item.id}
              onClick={() => {
                setStatus('');
                onSelect(item.id);
              }}
            >
              {index + 1}
              {item.resolved ? ' \u2713' : ''}
            </Button>
          ))}
        </div>
      )}
      {mark && !draft && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="max-w-[40ch] whitespace-pre-wrap break-words">
            {mark.note || local('Drawing only', '\u7eaf\u753b\u7ebf')}
          </span>
          {stale && (
            <span role="status" className="text-warning">
              {local(
                'Slide changed since this markup',
                '\u6279\u6ce8\u540e\u9875\u9762\u5df2\u53d8\u5316',
              )}
            </span>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={busy || mark.resolved || stale}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(markupHandoff(mark, scope));
                setStatus(
                  local('Drawing instruction copied', '\u753b\u4e2d\u6307\u4ee4\u5df2\u590d\u5236'),
                );
              } catch {
                setStatus(
                  local(
                    'Clipboard unavailable',
                    '\u6682\u65f6\u65e0\u6cd5\u4f7f\u7528\u526a\u8d34\u677f',
                  ),
                );
              }
            }}
          >
            {local('Copy drawing instruction', '\u590d\u5236\u753b\u4e2d\u6307\u4ee4')}
          </Button>
          {onPaint && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy || mark.resolved || stale}
              onClick={() => onPaint(mark.id)}
            >
              {local('Paint from this markup', '\u6839\u636e\u6279\u6ce8\u7eed\u753b')}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onResolve(mark)}>
            {mark.resolved
              ? local('Reopen markup', '\u91cd\u65b0\u6253\u5f00\u6279\u6ce8')
              : local('Resolve markup', '\u5b8c\u6210\u6279\u6ce8')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRemove(mark.id)}>
            {local('Remove markup', '\u79fb\u9664\u6279\u6ce8')}
          </Button>
          {!!status && <span role="status">{status}</span>}
        </div>
      )}
    </section>
  );
}
