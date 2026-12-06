import { useHuandengLocale } from '@/lib/huandeng-locale';
import { projectSlideTitle } from '@/lib/pptd-project-source';
import { cutOccurrenceId } from '../../../pptd/cut-sheet';
import type { PageSnapshot } from '../../../pptd/types';

export function CutOccurrenceSelect({
  name,
  value,
  pages,
  onChange,
  className,
}: {
  name: string;
  value: string;
  pages: PageSnapshot[];
  onChange: (value: string) => void;
  className: string;
}) {
  const { t } = useHuandengLocale();
  return (
    <select
      aria-label={name}
      title={name}
      className={className}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {!pages.some((page) => cutOccurrenceId(page) === value) && (
        <option value={value}>{t('Missing page anchor')}</option>
      )}
      {pages.map((page, index) => (
        <option key={cutOccurrenceId(page)} value={cutOccurrenceId(page)}>
          {index + 1}. {projectSlideTitle(page, t('Untitled slide'))}
        </option>
      ))}
    </select>
  );
}
