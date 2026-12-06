import type { DesktopAction } from '../../pptd/desktop-command-contract';

export interface ProjectTabLayout {
  orientation: 'horizontal' | 'vertical';
  collapsed: boolean;
}

export interface WorkspaceLayout {
  notesDock: 'bottom' | 'right';
  notesHeight: number;
  notesWidth: number;
  navigationWidth: number;
  inspectorWidth: number;
  notesOpen: boolean;
  navigationCollapsed: boolean;
  inspectorCollapsed: boolean;
}

export interface WorkspaceLayoutUpdate {
  clientId: string;
  revision: number;
  layout: WorkspaceLayout;
  baseLayout?: WorkspaceLayout;
}

export interface DesktopLeaveData {
  workspaceLayout?: WorkspaceLayoutUpdate;
}

export type DesktopEditCommand = 'cut' | 'copy' | 'paste' | 'selectAll' | 'undo' | 'redo';

export interface HuandengDesktop {
  platform: string;
  session?(): Promise<{ token: string; epoch: string; expiresAt: number }>;
  workspaceTabs?: boolean;
  controlNative?(command: DesktopAction): Promise<unknown>;
  getTabLayout?(): Promise<ProjectTabLayout>;
  setTabLayout?(update: Partial<ProjectTabLayout>): Promise<ProjectTabLayout>;
  onTabLayoutChanged?(callback: (layout: ProjectTabLayout) => void): () => void;
  showHome?(): Promise<void>;
  closeProject?(id?: string): Promise<void>;
  onCloseDocument?(callback: () => void): () => void;
  reportProjectState?(value: {
    title?: string;
    dirty?: boolean;
    saving?: boolean;
    attention?: boolean;
    activity?: boolean;
    revision?: string;
  }): Promise<void>;
  setPresentationMode?(active: boolean): Promise<{ fullscreen: boolean }>;
  setFullscreen?(fullscreen: boolean): Promise<boolean>;
  onFullscreenChanged?(callback: (fullscreen: boolean) => void): () => void;
  getWorkspaceLayout?(clientId?: string): Promise<WorkspaceLayout>;
  setWorkspaceLayout?(value: WorkspaceLayoutUpdate): Promise<WorkspaceLayout>;
  onWorkspaceLayoutChanged?(callback: (layout: WorkspaceLayout) => void): () => void;
  getLocale?(): Promise<'en' | 'zh-CN'>;
  setLocale?(locale: 'en' | 'zh-CN'): Promise<'en' | 'zh-CN'>;
  onLocaleChanged?(callback: (locale: 'en' | 'zh-CN') => void): () => void;
  getAppearance?(): Promise<'glass' | 'classic' | null>;
  setAppearance?(value: 'glass' | 'classic'): Promise<'glass' | 'classic'>;
  onAppearanceChanged?(callback: (value: 'glass' | 'classic') => void): () => void;
  getTheme?(): Promise<'system' | 'light' | 'dark'>;
  setTheme?(theme: 'system' | 'light' | 'dark'): Promise<'system' | 'light' | 'dark'>;
  onThemeChanged?(callback: (theme: 'system' | 'light' | 'dark') => void): () => void;
  getSnapping?(): Promise<boolean>;
  setSnapping?(enabled: boolean): Promise<boolean>;
  onSnappingChanged?(callback: (enabled: boolean) => void): () => void;
  getAgentConfiguration?(
    client: 'deepseek' | 'deepseek-native' | 'codex' | 'claude' | 'chatgpt',
  ): Promise<{
    client: string;
    entryPath: string;
    pluginPath: string;
    configuration: string;
    route?: 'plugin' | 'direct';
  }>;
  onAgentConnection?(callback: () => void): () => void;
  openProject(): Promise<{ entryPath: string } | null>;
  openProjectFolder?(): Promise<{ entryPath: string } | null>;
  identifyProjectFolder?(): Promise<{ status: string; reason?: string; message?: string } | null>;
  newProject(): Promise<{ entryPath: string } | null>;
  recentProjects(): Promise<{ entryPath: string; title: string; openedAt: string }[]>;
  openRecent(entryPath: string): Promise<void>;
  revealPath(relativePath?: string): Promise<void>;
  getContext(): Promise<{
    entryPath: string | null;
    readOnly: boolean;
    serviceUrl: string | null;
    capabilities?: string[];
  }>;
  onContextChanged(callback: () => void): () => void;
  onBeforeLeave(
    callback: (request: { phase: 'flush' | 'seal' }) => Promise<void> | Promise<DesktopLeaveData>,
  ): () => void;
  onClosingChanged?(callback: (closing: boolean) => void): () => void;
  reportCloseState?(value: { generation: number; dirty: boolean }): void;
  onEditCommand?(callback: (command: DesktopEditCommand) => void): () => void;
  editNative?(command: DesktopEditCommand): Promise<void>;
  writeRichClipboard?(value: {
    mode: 'rich' | 'json';
    json: string;
    pngBase64?: string;
  }): Promise<void>;
  readRichClipboard?(): Promise<{ json: string | null; pngBase64: string | null }>;
}

declare global {
  interface Window {
    huandengDesktop?: HuandengDesktop;
  }
}

export function desktopHost(): HuandengDesktop | undefined {
  return window.huandengDesktop;
}
