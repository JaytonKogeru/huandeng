import { ChartNoAxesCombined, Grid2X2, Sigma } from 'lucide-react';
import { uiText as t, useHuandengLocale } from '@/lib/huandeng-locale';
import {
  CHART_LABELS,
  CHART_TYPES,
  createScienceElement,
  type ScienceObject,
} from '../../../pptd/science-model';
import type { PageSize, PptdElement } from '../../../pptd/types';
import { ToolbarButton } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function ScienceInsertMenu({
  size,
  disabled,
  onInsert,
}: {
  size: PageSize;
  disabled?: boolean;
  onInsert: (element: PptdElement) => void;
}) {
  const { locale } = useHuandengLocale();
  const zh = locale.startsWith('zh');
  const insert = (kind: ScienceObject, variant?: string) =>
    onInsert(createScienceElement(kind, 'node-' + crypto.randomUUID(), size, variant));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <ToolbarButton
              size="sm"
              variant="ghost"
              disabled={disabled}
              aria-label={zh ? '\u63d2\u5165\u56fe\u8868' : 'Insert chart'}
              title={zh ? '插入图表' : 'Insert chart'}
            />
          }
        >
          <ChartNoAxesCombined />
          <span className="hd-toolbar-label">{zh ? '\u6570\u636e' : 'Data'}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {CHART_TYPES.map((type) => (
            <DropdownMenuItem key={type} onClick={() => insert('chart', type)}>
              <ChartNoAxesCombined />
              {t(CHART_LABELS[type])}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <ToolbarButton
        size="sm"
        variant="ghost"
        disabled={disabled}
        aria-label={zh ? '\u8868\u683c' : 'Table'}
        title={zh ? '\u8868\u683c' : 'Table'}
        onClick={() => insert('table')}
      >
        <Grid2X2 />
        <span className="hd-toolbar-label">{zh ? '\u8868\u683c' : 'Table'}</span>
      </ToolbarButton>
      <ToolbarButton
        size="sm"
        variant="ghost"
        disabled={disabled}
        aria-label={zh ? '\u516c\u5f0f' : 'Formula'}
        title={zh ? '\u516c\u5f0f' : 'Formula'}
        onClick={() => insert('equation')}
      >
        <Sigma />
        <span className="hd-toolbar-label">{zh ? '\u516c\u5f0f' : 'Formula'}</span>
      </ToolbarButton>
    </>
  );
}
