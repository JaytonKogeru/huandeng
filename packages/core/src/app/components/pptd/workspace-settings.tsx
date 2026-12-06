import { Keyboard, PanelLeft, PanelTop, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import { useInterfaceAppearance } from '@/lib/huandeng-appearance';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { useInterfaceTheme } from '@/lib/huandeng-theme';
import { useWorkspaceTabLayout } from '@/lib/use-workspace-tab-layout';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { FontLibrary } from './font-library';
import { SnappingToggle } from './snapping-toggle';

const selectClass =
  'h-9 min-w-0 w-full rounded border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function WorkspaceSettings({
  open,
  onOpenChange,
  navigation,
  inspector,
  notes,
  onNavigation,
  onInspector,
  onNotes,
  onKeyboard,
  onReset,
  snapping,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  navigation: boolean;
  inspector: boolean;
  notes: boolean;
  onNavigation: (open: boolean) => void;
  onInspector: (open: boolean) => void;
  onNotes: (open: boolean) => void;
  onKeyboard: () => void;
  onReset: () => void;
  snapping: { enabled: boolean; disabled: boolean; onChange: (value: boolean) => void };
}) {
  const { locale, t, setLocale } = useHuandengLocale();
  const { theme, setTheme } = useInterfaceTheme();
  const { appearance, setAppearance } = useInterfaceAppearance();
  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [appearanceError, setAppearanceError] = useState(false);
  const [themeSaving, setThemeSaving] = useState(false);
  const [themeError, setThemeError] = useState(false);
  const tabs = useWorkspaceTabLayout(open);
  const [languageSaving, setLanguageSaving] = useState(false);
  const [languageError, setLanguageError] = useState(false);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="h-[min(680px,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)] gap-4 overflow-hidden p-5 sm:max-w-[680px]"
        showCloseButton={false}
        data-hd-workspace-settings
      >
        <DialogHeader className="pr-8">
          <DialogTitle>{t('Workspace settings')}</DialogTitle>
          <DialogDescription>
            {t('Choose a setting group. Changes apply immediately.')}
          </DialogDescription>
        </DialogHeader>
        <DialogClose
          aria-label={t('关闭')}
          className="absolute top-3.5 right-3.5 inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
        >
          <X className="size-4" />
        </DialogClose>
        <Tabs defaultValue="workspace" className="min-h-0 gap-4">
          <TabsList aria-label={t('Workspace setting groups')} className="w-full shrink-0">
            <TabsTrigger value="workspace">{t('Workspace')}</TabsTrigger>
            <TabsTrigger value="editing">{t('Editing')}</TabsTrigger>
            <TabsTrigger value="fonts">{t('Font check')}</TabsTrigger>
          </TabsList>
          <TabsContent
            value="workspace"
            keepMounted
            className="min-h-0 space-y-5 overflow-y-auto pr-1"
          >
            <section className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <h3 className="text-sm font-semibold">{t('Application preferences')}</h3>
                <p className="text-xs text-muted-foreground">
                  {t('Appearance, theme and language apply to every open project.')}
                </p>
              </div>
              <label className="space-y-1.5 text-sm">
                <span className="block font-medium">{t('Appearance')}</span>
                <select
                  className={selectClass}
                  aria-label={t('Appearance')}
                  value={appearance}
                  disabled={appearanceSaving}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next !== 'glass' && next !== 'classic') return;
                    setAppearanceSaving(true);
                    setAppearanceError(false);
                    void setAppearance(next)
                      .catch(() => setAppearanceError(true))
                      .finally(() => setAppearanceSaving(false));
                  }}
                >
                  <option value="glass">{t('Liquid Glass')}</option>
                  <option value="classic">{t('Classic')}</option>
                </select>
              </label>
              {appearanceError && (
                <p role="alert" className="sm:col-span-2 text-xs text-destructive">
                  {t('Appearance could not be saved.')}
                </p>
              )}

              <label className="space-y-1.5 text-sm">
                <span className="block font-medium">{t('Interface theme')}</span>
                <select
                  className={selectClass}
                  aria-label={t('Interface theme')}
                  value={theme ?? 'system'}
                  disabled={themeSaving}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next !== 'system' && next !== 'light' && next !== 'dark') return;
                    setThemeSaving(true);
                    setThemeError(false);
                    void setTheme(next)
                      .catch(() => setThemeError(true))
                      .finally(() => setThemeSaving(false));
                  }}
                >
                  <option value="system">{t('Follow system')}</option>
                  <option value="light">{t('Light theme')}</option>
                  <option value="dark">{t('Dark theme')}</option>
                </select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="block font-medium">{t('界面语言')}</span>
                <select
                  className={selectClass}
                  aria-label={t('界面语言')}
                  value={locale}
                  disabled={languageSaving}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (next !== 'en' && next !== 'zh-CN') return;
                    setLanguageSaving(true);
                    setLanguageError(false);
                    void setLocale(next)
                      .catch(() => setLanguageError(true))
                      .finally(() => setLanguageSaving(false));
                  }}
                >
                  <option value="en">English</option>
                  <option value="zh-CN">简体中文</option>
                </select>
              </label>
              {themeError && (
                <p className="text-xs text-destructive sm:col-span-2" role="alert">
                  {t('Interface theme could not be saved.')}
                </p>
              )}
              {languageError && (
                <p className="text-xs text-destructive sm:col-span-2" role="alert">
                  {t('界面语言未能保存。')}
                </p>
              )}
            </section>
            {tabs.supported && (
              <section className="space-y-3 border-t pt-4" data-hd-tab-settings>
                <h3 className="text-sm font-semibold">{t('Project tabs')}</h3>
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    variant={tabs.layout?.orientation === 'horizontal' ? 'secondary' : 'outline'}
                    aria-pressed={tabs.layout?.orientation === 'horizontal'}
                    disabled={!tabs.layout || tabs.saving}
                    onClick={() => void tabs.change({ orientation: 'horizontal' })}
                  >
                    <PanelTop />
                    {t('Across the top')}
                  </Button>
                  <Button
                    variant={tabs.layout?.orientation === 'vertical' ? 'secondary' : 'outline'}
                    aria-pressed={tabs.layout?.orientation === 'vertical'}
                    disabled={!tabs.layout || tabs.saving}
                    onClick={() => void tabs.change({ orientation: 'vertical' })}
                  >
                    <PanelLeft />
                    {t('Down the left')}
                  </Button>
                </div>
                {!tabs.layout && !tabs.error && (
                  <p className="text-xs text-muted-foreground" role="status">
                    {t('Loading tab preferences…')}
                  </p>
                )}
                {tabs.layout?.orientation === 'vertical' && (
                  <label className="flex items-center justify-between gap-3 text-sm">
                    <span>{t('Collapse vertical tabs')}</span>
                    <input
                      type="checkbox"
                      checked={tabs.layout.collapsed}
                      disabled={tabs.saving}
                      onChange={(event) => void tabs.change({ collapsed: event.target.checked })}
                    />
                  </label>
                )}
                {tabs.error && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-destructive" role="alert">
                      {t(tabs.error)}
                    </p>
                    <Button variant="outline" size="sm" onClick={tabs.retry}>
                      {t('Retry')}
                    </Button>
                  </div>
                )}
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t('Drag tabs to reorder. The layout applies to all open Projects.')}
                </p>
              </section>
            )}
            <section className="space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{t('Window layout')}</h3>
              <p className="text-xs text-muted-foreground">
                {t('Panel visibility and sizes apply to every project in this window.')}
              </p>
              {[
                { label: 'Project navigation', checked: navigation, change: onNavigation },
                { label: 'Inspector', checked: inspector, change: onInspector },
                { label: 'Speaker notes', checked: notes, change: onNotes },
              ].map(({ label, checked, change }) => (
                <label key={label} className="flex items-center justify-between gap-3 text-sm">
                  <span>{t(label)}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(event) => change(event.target.checked)}
                  />
                </label>
              ))}
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={onReset}>
                  <RotateCcw />
                  {t('Reset workspace layout')}
                </Button>
                <span className="text-xs text-muted-foreground">
                  {t('Reset panel sizes and visibility.')}
                </span>
              </div>
            </section>
          </TabsContent>
          <TabsContent
            value="editing"
            keepMounted
            className="min-h-0 space-y-5 overflow-y-auto pr-1"
          >
            <section className="space-y-3">
              <h3 className="text-sm font-semibold">{t('Editing')}</h3>
              <SnappingToggle {...snapping} />
              <p className="text-xs text-muted-foreground">
                {t('Snapping applies to all open projects.')}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('Hold Alt to temporarily bypass snapping.')}
              </p>
            </section>
            <section className="space-y-3 border-t pt-4">
              <h3 className="text-sm font-semibold">{t('Keyboard shortcuts')}</h3>
              <Button variant="outline" size="sm" onClick={onKeyboard}>
                <Keyboard />
                {t('Keyboard shortcuts')}
                <kbd className="ml-2 text-xs text-muted-foreground">F1</kbd>
              </Button>
            </section>
          </TabsContent>
          <TabsContent value="fonts" keepMounted className="min-h-0 overflow-y-auto pr-1">
            <FontLibrary />
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
