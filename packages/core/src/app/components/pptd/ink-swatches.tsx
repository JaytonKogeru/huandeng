import { useHuandengLocale } from '@/lib/huandeng-locale';

const swatches = [
  ['#253c36', '墨黑'],
  ['#245bca', '蓝色'],
  ['#168277', '青色'],
  ['#e4b524', '琥珀色'],
  ['#bd514f', '红色'],
] as const;

export function InkSwatches({
  color,
  disabled,
  onColor,
}: {
  color: string;
  disabled?: boolean;
  onColor: (color: string) => void;
}) {
  const { t } = useHuandengLocale();
  return (
    <fieldset className="flex flex-wrap items-center gap-1">
      <legend className="sr-only">{t('常用画笔颜色')}</legend>
      {swatches.map(([hex, label]) => {
        const active = color.toLowerCase() === hex;
        return (
          <button
            type="button"
            key={hex}
            data-hd-ink-swatch={hex}
            className="size-4 shrink-0 rounded-full border border-foreground/25 outline-offset-2 aria-pressed:outline aria-pressed:outline-1 disabled:opacity-50"
            style={{ backgroundColor: hex }}
            title={t(label)}
            aria-label={t(label)}
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onColor(hex);
            }}
          />
        );
      })}
    </fieldset>
  );
}
