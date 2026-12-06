import { useState } from 'react';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { Button } from '../ui/button';
import { Textarea } from '../ui/textarea';
import {
  type CanvasHandoffScope,
  canCopyCanvasHandoff,
  canvasHandoffPrompt,
  directPaintHandoffPrompt,
  sameCanvasHandoffScope,
} from './canvas-handoff';

export function CanvasHandoffSection({
  scope,
  onOpenPaint,
  onMarkup,
  markupOpen,
  initiallyOpen,
}: {
  scope?: CanvasHandoffScope;
  initiallyOpen?: boolean;
  onMarkup?: () => void;
  markupOpen?: boolean;
  onOpenPaint?: (target: CanvasHandoffScope) => void;
}) {
  const { locale, t } = useHuandengLocale();
  const [target, setTarget] = useState(scope);
  const [brief, setBrief] = useState('');
  const [state, setState] = useState<'draft' | 'copied' | 'stopped' | 'failed'>('draft');
  const current = sameCanvasHandoffScope(target, scope);
  const canCopy = canCopyCanvasHandoff(target, scope, brief, state === 'stopped');
  const copy = async (painting = false) => {
    if (!target || !canCopy) return;
    try {
      await navigator.clipboard.writeText(
        painting ? directPaintHandoffPrompt(target, brief) : canvasHandoffPrompt(target, brief),
      );
      setState((latest) => (latest === 'stopped' ? latest : 'copied'));
    } catch {
      setState((latest) => (latest === 'stopped' ? latest : 'failed'));
    }
  };
  return (
    <details
      open={initiallyOpen || undefined}
      data-hd-canvas-handoff
      className="space-y-3 rounded-md border border-border p-3"
    >
      <summary className="cursor-pointer text-sm font-medium">{t('Canvas Agent handoff')}</summary>
      {onMarkup && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {locale.startsWith('zh')
              ? '先在本页圈注并保存，AI 可按圈注位置和说明修改。'
              : 'Mark and save an area on this slide to guide the Agent’s edits.'}
          </p>
          <Button size="sm" variant="outline" data-hd-toggle-markup onClick={onMarkup}>
            {markupOpen
              ? locale.startsWith('zh')
                ? '结束圈注'
                : 'Exit markup'
              : locale.startsWith('zh')
                ? '圈注本页'
                : 'Mark up this slide'}
          </Button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t('Copy a drawing brief to your connected agent. Editor does not launch an agent.')}
      </p>
      {target && (
        <p className="break-all font-mono text-xs" data-hd-canvas-handoff-target>
          {target.pageLabel ?? target.pageId} · {target.pageId} · {target.pageRevision.slice(0, 19)}
        </p>
      )}
      <Textarea
        value={brief}
        maxLength={4000}
        onChange={(event) => {
          setBrief(event.currentTarget.value);
          if (state !== 'stopped') setState('draft');
        }}
        aria-label={t('Drawing brief')}
        placeholder={t('Describe the drawing or the change to propose')}
        className="min-h-24 resize-y text-sm"
      />
      {target && (!!target.referenceElementIds?.length || !!target.referenceAnnotationId) && (
        <p className="text-xs text-muted-foreground">
          {locale.startsWith('zh')
            ? `参考：${target.referenceElementIds?.length ?? 0} 个选中对象${target.referenceAnnotationId ? '，包括当前圈注' : ''}`
            : `References: ${target.referenceElementIds?.length ?? 0} selected objects${target.referenceAnnotationId ? ' and the current markup' : ''}`}
        </p>
      )}
      <p role="status" className="text-xs text-muted-foreground" data-hd-canvas-handoff-state>
        {state === 'stopped'
          ? t(
              'Handoff stopped here. This does not cancel an external agent or retract a copied prompt.',
            )
          : !target && !scope
            ? t('Select a page and finish saving to prepare a handoff.')
            : !current
              ? t('Page or revision changed. Refresh the target before copying.')
              : state === 'copied'
                ? t('Prompt copied. Paste it into your connected agent.')
                : state === 'failed'
                  ? t('Clipboard unavailable. The prompt was not copied.')
                  : t('Preview only. Changes remain pending your review.')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={!scope}
          onClick={() => {
            setTarget(scope);
            setState('draft');
          }}
        >
          {t('Refresh Canvas target')}
        </Button>
        <Button size="sm" disabled={!canCopy} onClick={() => void copy()}>
          {t('Copy Canvas prompt')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={!target || state === 'stopped'}
          onClick={() => setState('stopped')}
        >
          {t('Stop handoff here')}
        </Button>
      </div>
      {onOpenPaint && (
        <div className="space-y-2 border-t border-border pt-2">
          <p className="text-xs text-muted-foreground">
            {locale === 'zh-CN'
              ? '\u5728\u540c\u4e00\u5f20\u5e7b\u706f\u7247\u4e0a\u7eed\u753b\uff0c\u4fdd\u7559\u7b14\u5237\u753b\u7a3f\u53ca\u56fe\u5c42\u3002'
              : 'Continue drawing directly on this slide and keep the brushwork and layers editable.'}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!canCopy} onClick={() => void copy(true)}>
              {locale === 'zh-CN'
                ? '\u590d\u5236\u76f4\u63a5\u7ed8\u753b\u4efb\u52a1'
                : 'Copy direct painting brief'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!target || !current || state === 'stopped'}
              data-hd-open-paint-handoff
              onClick={() => {
                if (target) onOpenPaint(target);
              }}
            >
              {locale === 'zh-CN'
                ? '\u6253\u5f00\u7ed8\u753b\u5de5\u4f5c\u533a'
                : 'Open painting workspace'}
            </Button>
          </div>
        </div>
      )}
    </details>
  );
}
