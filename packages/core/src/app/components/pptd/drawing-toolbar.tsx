import { Eraser, Maximize2, Minimize2, MousePointer2, Pencil } from 'lucide-react';
import { ToolbarButton } from '@/components/ui/button';
import type { InsertionTool } from '@/lib/pptd-insertion';

type Props = {
  locale: string;
  insertionTool: InsertionTool | null;
  markupOpen: boolean;
  canvasFocus: boolean;
  editBlockReason?: string;
  canSelect: boolean;
  canDraw: boolean;
  onSelect: () => void;
  onTool: (tool: InsertionTool | null) => void;
  onFocus: () => void;
};

export function DrawingToolbar({
  locale,
  insertionTool,
  markupOpen,
  canvasFocus,
  editBlockReason,
  canSelect,
  canDraw,
  onSelect,
  onTool,
  onFocus,
}: Props) {
  const zh = locale.startsWith('zh');
  return (
    <fieldset
      className="hd-draw-toolbar hd-draw-toolbar-inline min-w-0"
      data-hd-draw-toolbar
      aria-label={zh ? '绘图' : 'Drawing'}
    >
      {editBlockReason ? (
        <span
          data-hd-drawing-block-reason
          className="shrink-0 text-xs font-medium"
          title={editBlockReason}
        >
          {editBlockReason}
        </span>
      ) : (
        <span className="hd-draw-heading">{zh ? '绘图' : 'Drawing'}</span>
      )}
      <div className="hd-primary-draw-tools">
        <ToolbarButton
          size="sm"
          variant={!insertionTool && !markupOpen ? 'secondary' : 'ghost'}
          aria-label={zh ? '选择' : 'Select'}
          title={zh ? '选择和编辑原生对象 (V)' : 'Select and edit slide objects (V)'}
          aria-keyshortcuts="V"
          aria-pressed={!insertionTool && !markupOpen}
          disabled={!canSelect}
          onClick={onSelect}
        >
          <MousePointer2 />
          <span className="hd-draw-label">{zh ? '选择' : 'Select'}</span>
        </ToolbarButton>
        <ToolbarButton
          size="sm"
          variant={insertionTool?.kind === 'ink' ? 'secondary' : 'ghost'}
          data-hd-freehand-tool
          aria-keyshortcuts="B"
          aria-label={zh ? '画笔' : 'Pen'}
          title={zh ? '在当前幻灯片上画可编辑笔迹 (B)' : 'Draw editable strokes on this slide (B)'}
          aria-pressed={insertionTool?.kind === 'ink'}
          disabled={!canDraw}
          onClick={() => onTool(insertionTool?.kind === 'ink' ? null : { kind: 'ink' })}
        >
          <Pencil />
          <span className="hd-draw-label">{zh ? '画笔' : 'Pen'}</span>
        </ToolbarButton>
        <ToolbarButton
          size="sm"
          variant={insertionTool?.kind === 'ink-eraser' ? 'secondary' : 'ghost'}
          data-hd-ink-eraser-tool
          aria-keyshortcuts="E"
          aria-label={zh ? '擦除笔迹' : 'Erase stroke'}
          title={
            zh
              ? '擦掉整条笔迹，不会擦除文字或图形 (E)'
              : 'Erase a whole stroke, not text or shapes (E)'
          }
          aria-pressed={insertionTool?.kind === 'ink-eraser'}
          disabled={!canDraw}
          onClick={() =>
            onTool(insertionTool?.kind === 'ink-eraser' ? null : { kind: 'ink-eraser' })
          }
        >
          <Eraser />
          <span className="hd-draw-label">{zh ? '橡皮' : 'Erase'}</span>
        </ToolbarButton>
      </div>
      <ToolbarButton
        size="sm"
        variant={canvasFocus ? 'secondary' : 'ghost'}
        className="ml-auto"
        data-hd-canvas-focus
        aria-pressed={canvasFocus}
        aria-label={zh ? '画布专注模式' : 'Canvas focus'}
        title={
          canvasFocus
            ? zh
              ? '恢复侧栏'
              : 'Restore side panels'
            : zh
              ? '暂时收起侧栏，放大画布'
              : 'Hide side panels for a larger canvas'
        }
        onClick={onFocus}
      >
        {canvasFocus ? <Minimize2 /> : <Maximize2 />}
      </ToolbarButton>
    </fieldset>
  );
}
