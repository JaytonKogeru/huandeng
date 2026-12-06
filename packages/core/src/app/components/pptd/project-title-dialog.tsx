import { useState } from 'react';
import { uiText as t, useHuandengLocale } from '@/lib/huandeng-locale';
import { projectTitle } from '../../../pptd/project-title';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

export function ProjectTitleDialog({
  title,
  onSave,
  onClose,
}: {
  title: string;
  onSave: (title: string) => Promise<unknown>;
  onClose: () => void;
}) {
  useHuandengLocale();
  const [value, setValue] = useState(title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('重命名项目')}</DialogTitle>
          <DialogDescription>
            {t('修改编辑器与导出文件显示的项目标题。项目文件夹位置保持不变。')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            setError(null);
            setSaving(true);
            try {
              const next = projectTitle(value);
              if (next !== title) await onSave(next);
              onClose();
            } catch (failure) {
              setError(failure instanceof Error ? failure.message : String(failure));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Input
            aria-label={t('项目标题')}
            value={value}
            maxLength={240}
            disabled={saving}
            onChange={(event) => setValue(event.target.value)}
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {t(error)}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
              {t('取消')}
            </Button>
            <Button type="submit" disabled={saving || !value.trim()}>
              {t(saving ? '保存中…' : '保存')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
