const { contextBridge, ipcRenderer, webUtils } = require('electron');

const leaveHandlers = new Set();
let frozen = false;
let previousInert = false;
let previousFocus;
const blockedEvents = [
  'keydown',
  'keyup',
  'beforeinput',
  'input',
  'pointerdown',
  'pointerup',
  'pointermove',
  'click',
  'dblclick',
  'contextmenu',
  'drop',
  'paste',
  'cut',
  'wheel',
];
const blockInput = (event) => {
  if (!frozen) return;
  event.preventDefault();
  event.stopImmediatePropagation();
};
for (const type of blockedEvents)
  window.addEventListener(type, blockInput, { capture: true, passive: false });
function freezeInput(value) {
  if (value === frozen) return;
  if (value) {
    previousFocus = document.activeElement;
    previousInert = document.documentElement.inert;
    previousFocus?.blur();
    window.dispatchEvent(new Event('blur'));
    document.documentElement.inert = true;
  } else {
    document.documentElement.inert = previousInert;
  }
  frozen = value;
  if (!value && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
}
ipcRenderer.on('huandeng:closing-changed', (_event, value) => freezeInput(value === true));
ipcRenderer.on('huandeng:prepare-close', (_event, requestId) => {
  freezeInput(true);
  ipcRenderer.send('huandeng:before-leave-result', { requestId, ok: true });
});

ipcRenderer.on('huandeng:before-leave', async (_event, requestId) => {
  try {
    let workspaceLayout;
    for (const handler of leaveHandlers) {
      const result = await handler();
      if (result?.workspaceLayout) workspaceLayout = result.workspaceLayout;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    ipcRenderer.send('huandeng:before-leave-result', {
      requestId,
      ok: true,
      ...(workspaceLayout ? { workspaceLayout } : {}),
    });
  } catch (error) {
    ipcRenderer.send('huandeng:before-leave-result', {
      requestId,
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});

const subscribe = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('huandengDesktop', {
  platform: process.platform,
  session: () => ipcRenderer.invoke('huandeng:session'),
  workspaceTabs: true,
  getWorkspace: () => ipcRenderer.invoke('huandeng:get-workspace'),
  showApplicationMenu: () => ipcRenderer.invoke('huandeng:show-application-menu'),
  activateProject: (id, focus = true) => ipcRenderer.invoke('huandeng:activate-project', id, focus),
  moveProject: (id, beforeId) => ipcRenderer.invoke('huandeng:move-project', id, beforeId),
  showProjectTabMenu: (id) => ipcRenderer.invoke('huandeng:show-project-tab-menu', id),
  getTabLayout: () => ipcRenderer.invoke('huandeng:get-tab-layout'),
  setTabLayout: (value) => ipcRenderer.invoke('huandeng:set-tab-layout', value),
  onTabLayoutChanged: (callback) => subscribe('huandeng:tab-layout-changed', callback),
  closeProject: (id) => ipcRenderer.invoke('huandeng:close-project', id),
  reportProjectState: (value) => ipcRenderer.invoke('huandeng:project-state', value),
  onWorkspaceChanged: (callback) => subscribe('huandeng:workspace-changed', callback),
  onRecentsChanged: (callback) => subscribe('huandeng:recents-changed', callback),
  onCloseDocument: (callback) => subscribe('huandeng:close-document', callback),
  setPresentationMode: (active) => ipcRenderer.invoke('huandeng:set-presentation-mode', active),
  setFullscreen: (fullscreen) => ipcRenderer.invoke('huandeng:set-fullscreen', fullscreen),
  onFullscreenChanged: (callback) => subscribe('huandeng:fullscreen-changed', callback),
  getWorkspaceLayout: (clientId) => ipcRenderer.invoke('huandeng:get-workspace-layout', clientId),
  setWorkspaceLayout: (value) => ipcRenderer.invoke('huandeng:set-workspace-layout', value),
  onWorkspaceLayoutChanged: (callback) => subscribe('huandeng:workspace-layout-changed', callback),
  getLocale: () => ipcRenderer.invoke('huandeng:get-locale'),
  setLocale: (locale) => ipcRenderer.invoke('huandeng:set-locale', locale),
  onLocaleChanged: (callback) => subscribe('huandeng:locale-changed', callback),
  getTheme: () => ipcRenderer.invoke('huandeng:get-theme'),
  setTheme: (theme) => ipcRenderer.invoke('huandeng:set-theme', theme),
  onThemeChanged: (callback) => subscribe('huandeng:theme-changed', callback),
  getAppearance: () => ipcRenderer.invoke('huandeng:get-appearance'),
  setAppearance: (value) => ipcRenderer.invoke('huandeng:set-appearance', value),
  onAppearanceChanged: (callback) => subscribe('huandeng:appearance-changed', callback),
  getSnapping: () => ipcRenderer.invoke('huandeng:get-snapping'),
  setSnapping: (enabled) => ipcRenderer.invoke('huandeng:set-snapping', enabled),
  onSnappingChanged: (callback) => subscribe('huandeng:snapping-changed', callback),
  openProject: () => ipcRenderer.invoke('huandeng:open-project'),
  openProjectFolder: () => ipcRenderer.invoke('huandeng:open-project-folder'),
  identifyProjectFolder: () => ipcRenderer.invoke('huandeng:identify-project-folder'),
  openDroppedProjects: (files) => {
    if (!Array.isArray(files) || !files.length || files.length > 12)
      throw new Error('Drop up to 12 project folders or .pptd files on Home.');
    return ipcRenderer.invoke(
      'huandeng:open-dropped-projects',
      files.map((file) => webUtils.getPathForFile(file)),
    );
  },
  newProject: () => ipcRenderer.invoke('huandeng:new-project'),
  recentProjects: () => ipcRenderer.invoke('huandeng:recent-projects'),
  openRecent: (entryPath) => ipcRenderer.invoke('huandeng:open-recent', entryPath),
  revealPath: (relativePath) => ipcRenderer.invoke('huandeng:reveal-path', relativePath),
  getContext: () => ipcRenderer.invoke('huandeng:get-context'),
  getAgentConfiguration: (client) => ipcRenderer.invoke('huandeng:agent-configuration', client),
  onAgentConnection: (callback) => subscribe('huandeng:agent-connection', callback),
  showHome: () => ipcRenderer.invoke('huandeng:show-home'),
  onContextChanged: (callback) => subscribe('huandeng:context-changed', callback),
  onStatus: (callback) => subscribe('huandeng:status', callback),
  onEditCommand: (callback) => subscribe('huandeng:edit-command', callback),
  editNative: (command) => ipcRenderer.invoke('huandeng:edit-native', command),
  writeRichClipboard: (value) => ipcRenderer.invoke('huandeng:clipboard-rich-write', value),
  readRichClipboard: () => ipcRenderer.invoke('huandeng:clipboard-rich-read'),
  onBeforeLeave: (callback) => {
    leaveHandlers.add(callback);
    return () => leaveHandlers.delete(callback);
  },
});
