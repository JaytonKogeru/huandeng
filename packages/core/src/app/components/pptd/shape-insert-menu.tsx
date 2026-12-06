import { Minus, Shapes, Smile, Spline } from 'lucide-react';
import { uiText as t, useHuandengLocale } from '@/lib/huandeng-locale';
import type { InsertionTool } from '@/lib/pptd-insertion';
import { presetShapePath, SHAPE_PRESETS } from '../../../pptd/shape-presets';
import { ToolbarButton } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function ShapeInsertMenu({
  disabled,
  active,
  onChoose,
  onInsertIcon,
}: {
  disabled: boolean;
  active: boolean;
  onChoose: (tool: InsertionTool) => void;
  onInsertIcon?: () => void;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <ToolbarButton
            size="sm"
            variant={active ? 'secondary' : 'ghost'}
            disabled={disabled}
            aria-label={t('选择形状')}
            title={t('选择形状')}
            aria-pressed={active}
          />
        }
      >
        <Shapes />
        <span className="hd-toolbar-label hd-toolbar-menu-label">{t('形状')}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="grid w-72 grid-cols-3 gap-1 p-2"
        aria-label={t('形状种类')}
      >
        <DropdownMenuItem
          onClick={() => onChoose({ kind: 'line' })}
          className="flex-col justify-center gap-1.5 py-2.5 text-[11px]"
        >
          <Minus />
          {zh ? '\u76f4\u7ebf' : 'Straight line'}
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => onChoose({ kind: 'line', curve: 'smooth' })}
          className="flex-col justify-center gap-1.5 py-2.5 text-[11px]"
        >
          <Spline />
          {zh ? '\u66f2\u7ebf' : 'Curve'}
        </DropdownMenuItem>
        {onInsertIcon && (
          <DropdownMenuItem
            onClick={onInsertIcon}
            className="flex-col justify-center gap-1.5 py-2.5 text-[11px]"
          >
            <Smile />
            {zh ? '\u56fe\u6807' : 'Icon'}
          </DropdownMenuItem>
        )}
        {SHAPE_PRESETS.map(([name, label]) => {
          const path = presetShapePath(name, 28, 24);
          return (
            <DropdownMenuItem
              key={name}
              onClick={() => onChoose({ kind: 'shape', shapeName: name })}
              className="flex-col justify-center gap-1.5 py-2.5 text-[11px]"
              aria-label={t(label)}
            >
              <svg
                width="28"
                height="24"
                viewBox="0 0 28 24"
                aria-hidden="true"
                className="size-7 fill-brand/10 stroke-current"
                strokeWidth="1.25"
              >
                {path ? (
                  <path d={path} />
                ) : name === 'ellipse' ? (
                  <ellipse cx="14" cy="12" rx="13" ry="11" />
                ) : (
                  <rect x="1" y="1" width="26" height="22" rx={name === 'roundRect' ? 5 : 0} />
                )}
              </svg>
              {t(label)}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
