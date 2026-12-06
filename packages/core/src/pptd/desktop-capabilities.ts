import type { DesktopEditorCommand } from './desktop-command-contract';

export interface DesktopCapability {
  id: string;
  label: string;
  authority:
    | 'live-editor'
    | 'native-desktop'
    | 'writer-catalog'
    | 'human-authorization'
    | 'external-platform';
  ui: { path: string; anchors: string[] }[];
  interfaces: {
    kind: 'editor-command' | 'catalog' | 'cli' | 'human';
    type: string;
    fields?: Record<string, unknown>;
  }[];
  requirements: string[];
  checks: string[];
}
const core = 'packages/core/src/';
const editor = (...anchors: string[]) => ({ path: `${core}app/routes/huandeng.tsx`, anchors });
const component = (name: string, ...anchors: string[]) => ({
  path: `${core}app/components/pptd/${name}.tsx`,
  anchors,
});
const native = (...anchors: string[]) => ({ path: 'packages/desktop/main.cjs', anchors });
const command = (
  type: DesktopEditorCommand['type'] | 'paint' | 'paint.open',
  fields?: Record<string, unknown>,
) => ({ kind: 'editor-command' as const, type, ...(fields ? { fields } : {}) });
const catalog = (type: string) => ({ kind: 'catalog' as const, type });
const nativeChecks = ['packages/desktop/agent-control.test.ts'];
const liveChecks = [
  `${core}pptd/desktop-command-contract.test.ts`,
  `${core}app/lib/editor-control-commit.browser.test.ts`,
];
const mediaChecks = [`${core}app/lib/video-control.test.ts`];
const liveRequirements = [
  'Explicit live UI clientId, deckId and writer epoch; committed state acknowledgement; normal draft and close barriers.',
];

/** Source-linked semantic controls. References identify checks; they do not assert a test run. */
export const desktopCapabilities: DesktopCapability[] = [
  {
    id: 'desktop.inspect',
    label:
      'Inspect open Projects, active tab, window geometry, preferences and application version',
    authority: 'native-desktop',
    ui: [native('workspaceState', 'editorVersion', 'executeNativeControl')],
    interfaces: [command('desktop', { action: 'state' }), command('state.read')],
    requirements: [
      ...liveRequirements,
      'Native host. The state contains no session tokens or pairing codes.',
    ],
    checks: nativeChecks,
  },
  {
    id: 'desktop.new',
    label: 'New blank Project or guide Project',
    authority: 'native-desktop',
    ui: [native('createProject', 'projectLocation')],
    interfaces: [
      command('desktop', {
        action: 'create',
        directory: '<absolute directory>',
        title: '<name>',
        template: 'blank|guide',
      }),
      { kind: 'cli', type: 'huandeng init' },
    ],
    requirements: [
      'Native command requires an attached UI; CLI initialization also works without an open Project.',
      'Explicit destination; ownership-safe project initializer; rejects during presentation.',
    ],
    checks: [...nativeChecks, `${core}pptd/project-initialize.test.ts`],
  },
  {
    id: 'desktop.open',
    label: 'Open PPTD file, Project folder or recent Project; open read-only',
    authority: 'native-desktop',
    ui: [native('loadProject', 'chooseProject')],
    interfaces: [
      command('desktop', { action: 'open', entryPath: '<absolute path>', readOnly: false }),
      { kind: 'cli', type: 'HUANDENG executable <absolute entry path>' },
    ],
    requirements: [
      'Existing Project and writer-lock checks; explicit path replaces the OS chooser; presentation navigation remains blocked.',
    ],
    checks: nativeChecks,
  },
  {
    id: 'desktop.tabs.activate',
    label: 'Activate previous, next or chosen Project tab',
    authority: 'native-desktop',
    ui: [native('activateProject', 'cycleProject')],
    interfaces: [command('desktop', { action: 'activate-project', projectId: '<state tab id>' })],
    requirements: [
      'Native host; exact currently open Project identity; presentation owner remains authoritative.',
    ],
    checks: nativeChecks,
  },
  {
    id: 'desktop.tabs.move',
    label: 'Reorder Project tabs using drag or tab context menu',
    authority: 'native-desktop',
    ui: [native('moveProject')],
    interfaces: [
      command('desktop', { action: 'move-project', projectId: '<id>', beforeId: '<id or null>' }),
    ],
    requirements: ['Native host; existing tab identities; null appends.'],
    checks: nativeChecks,
  },
  {
    id: 'desktop.tabs.layout',
    label: 'Horizontal or vertical Project tabs and collapse vertical tab bar',
    authority: 'native-desktop',
    ui: [native('changeTabLayout'), component('workspace-settings', 'WorkspaceSettings')],
    interfaces: [
      command('preferences.set', {
        tabLayout: { orientation: 'horizontal|vertical', collapsed: false },
      }),
    ],
    requirements: ['Native persisted preferences; explicit false is preserved.'],
    checks: [...nativeChecks, ...liveChecks],
  },
  {
    id: 'desktop.home',
    label: 'Return to Welcome while keeping open Project tabs',
    authority: 'native-desktop',
    ui: [native('showHome')],
    interfaces: [command('desktop', { action: 'home' })],
    requirements: ['Native host; normal presentation navigation guard.'],
    checks: nativeChecks,
  },
  {
    id: 'desktop.close',
    label: 'Close Project tab or whole workspace window',
    authority: 'native-desktop',
    ui: [native('closeProject', 'close-window')],
    interfaces: [
      command('desktop', { action: 'close-project', projectId: '<id>' }),
      command('desktop', { action: 'close-window' }),
    ],
    requirements: [
      'Closing this Editor Project or window acknowledges acceptance before disposal; it does not assert final closure. Closing another Project waits for actual completion and reports guard failures.',
      'Existing asynchronous-producer, Paint, Live Drawing and draft close guards run; discovery verifies eventual exit. No force-close option.',
    ],
    checks: [
      ...nativeChecks,
      'packages/desktop/close-barrier.test.ts',
      `${core}app/lib/native-editor-control.test.ts`,
    ],
  },
  {
    id: 'desktop.window',
    label: 'Move, resize, maximize, restore or minimize the window',
    authority: 'native-desktop',
    ui: [native('executeNativeControl', 'window.setBounds')],
    interfaces: [
      command('desktop', { action: 'bounds', bounds: { x: 0, y: 0, width: 1280, height: 900 } }),
      command('desktop', { action: 'maximize', enabled: true }),
      command('desktop', { action: 'minimize' }),
      command('desktop', { action: 'restore' }),
    ],
    requirements: ['Native host; bounded geometry; resizing fullscreen is rejected.'],
    checks: nativeChecks,
  },
  {
    id: 'desktop.fullscreen',
    label: 'F11 / View fullscreen',
    authority: 'native-desktop',
    ui: [native('setNativeFullscreen', "role: 'togglefullscreen'")],
    interfaces: [command('desktop', { action: 'fullscreen', enabled: true })],
    requirements: [
      'Only the active Project may change fullscreen; presentation restores remain intact.',
    ],
    checks: nativeChecks,
  },
  {
    id: 'desktop.zoom',
    label: 'Actual size, zoom in or zoom out the application interface',
    authority: 'native-desktop',
    ui: [native('setZoomLevel')],
    interfaces: [command('desktop', { action: 'zoom', zoom: 0 })],
    requirements: ['Native host; zoom level -3 through 4, separate from canvas scale.'],
    checks: nativeChecks,
  },
  {
    id: 'desktop.reveal',
    label: 'Reveal Project or scoped file in the file manager; identify Project folder',
    authority: 'native-desktop',
    ui: [native('revealPath', 'markProjectFolder')],
    interfaces: [
      command('desktop', { action: 'reveal', path: '<Project-scoped path>' }),
      command('desktop', { action: 'identify-folder' }),
    ],
    requirements: [
      'Native host and existing path scope checks; folder identification requires writable Project.',
    ],
    checks: nativeChecks,
  },
  {
    id: 'editor.state',
    label:
      'Inspect current selection, drafts, recovery blockers, workspace, preferences and playback',
    authority: 'live-editor',
    ui: [editor('readControlState')],
    interfaces: [command('state.read')],
    requirements: liveRequirements,
    checks: liveChecks,
  },
  {
    id: 'editor.selection',
    label: 'Choose Main slide, exact Presentation occurrence and object selection or select all',
    authority: 'live-editor',
    ui: [editor('selectMainPage', 'selectOccurrence', 'setSelectedIds')],
    interfaces: [
      command('selection.set', {
        pageId: '<id>',
        presentationId: '<id or null>',
        occurrenceId: '<for repeated page>',
        elementIds: ['<ids from page>'],
      }),
    ],
    requirements: [
      ...liveRequirements,
      'Stable target IDs; repeated pages require occurrence identity; validates object membership; waits for actual loaded target.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.views',
    label: 'Pages/Cut posture and Edit, Browse, Outline, Sections, Notes or History workspace',
    authority: 'live-editor',
    ui: [editor('changePosture', 'switchWorkspaceView')],
    interfaces: [
      command('workspace.set', {
        posture: 'pages|cut',
        view: 'edit|browse|outline|sections|notes|history',
      }),
    ],
    requirements: [
      ...liveRequirements,
      'Cut uses its own edit view; unresolved panel drafts prevent destructive view changes.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.navigation',
    label: 'Pages, Files, Project or Assets navigation and Project overview/organization/rules',
    authority: 'live-editor',
    ui: [editor('setLeftTab', 'setProjectView')],
    interfaces: [
      command('workspace.set', {
        sidebar: 'pages|files|project|assets',
        projectView: 'overview|organize|rules',
      }),
    ],
    requirements: liveRequirements,
    checks: liveChecks,
  },
  {
    id: 'editor.inspector',
    label: 'Properties, Animation, Layers, Story or Checks Inspector',
    authority: 'live-editor',
    ui: [component('inspector', 'PptdInspector'), editor('setInspectorTab')],
    interfaces: [
      command('workspace.set', { inspector: 'properties|animation|layers|story|checks' }),
    ],
    requirements: [
      ...liveRequirements,
      'An active animation draft/preview prevents leaving its panel.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.docks',
    label: 'Collapse, expand, resize or reset navigation and Inspector docks',
    authority: 'live-editor',
    ui: [
      editor(
        'setNavigationWidth',
        'setInspectorWidth',
        'setNavigationCollapsed',
        'setInspectorCollapsed',
      ),
    ],
    interfaces: [
      command('workspace.set', {
        navigationCollapsed: false,
        inspectorCollapsed: false,
        navigationWidth: 288,
        inspectorWidth: 300,
        reset: false,
      }),
    ],
    requirements: [
      ...liveRequirements,
      'Panel sizes remain within UI limits; returns committed state after preference persistence.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.viewport',
    label: 'Fit slide, canvas zoom and pan/scroll the authoring viewport',
    authority: 'live-editor',
    ui: [component('authoring-workspace', 'viewportRef', 'onZoom'), editor('setScale')],
    interfaces: [command('workspace.set', { scale: 'fit|0.15..3', scroll: { left: 0, top: 0 } })],
    requirements: [
      'Visible authoring canvas; actual viewport dimensions and clamped scroll positions are returned.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.file-preview',
    label: 'Open, pin or close a source/file preview',
    authority: 'live-editor',
    ui: [editor('openFilePreview', 'closeFilePreview')],
    interfaces: [
      command('workspace.set', { file: { path: '<Project-relative path>', pin: true } }),
      command('workspace.set', { file: null }),
    ],
    requirements: [
      'Project path/read checks; existing drafts remain guarded; source contents and file mutations are in the writer catalog.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.refresh',
    label: 'Refresh View / F5 without remounting active draft controls',
    authority: 'live-editor',
    ui: [editor('refreshView')],
    interfaces: [command('workspace.set', { refresh: true })],
    requirements: [
      'Same human refresh handler; rejects during save, history, Paint, composition, export or presentation.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.preferences',
    label: 'Interface theme, glass/classic appearance, language and snapping',
    authority: 'live-editor',
    ui: [
      component('workspace-settings', 'WorkspaceSettings'),
      editor('setInterfaceTheme', 'setInterfaceAppearance', 'setLocale', 'snapping.change'),
    ],
    interfaces: [
      command('preferences.set', {
        theme: 'system|light|dark',
        appearance: 'glass|classic',
        locale: 'en|zh-CN',
        snapping: true,
      }),
    ],
    requirements: [
      'Same persisted preference hooks and native/browser storage; no write before setting readiness.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.dialogs',
    label:
      'Open or close Settings, Keyboard help, Export, Activity, Proposals, Design check or Tablet panel',
    authority: 'live-editor',
    ui: [
      editor(
        'setSettingsOpen',
        'setKeyboardHelpOpen',
        'setExportOpen',
        'setActivityOpen',
        'setProposalsOpen',
        'setDesignQualityOpen',
        'setTabletCompanionOpen',
      ),
    ],
    interfaces: [
      command('workspace.set', {
        dialog: 'settings|keyboard|export|activity|proposals|design|tablet|null',
      }),
    ],
    requirements: [
      'Opening a panel grants no approval authority; tablet availability depends on the native capability.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.save-history',
    label: 'Save pending document/Cut edits, Undo and Redo',
    authority: 'live-editor',
    ui: [editor('cutSaveRef', 'client.flushAll', 'client.history')],
    interfaces: [command('document.save'), command('document.history', { direction: 'undo|redo' })],
    requirements: [
      'Writable document for mutation; composition/history/recovery/draft guards; no implicit discard of auxiliary human drafts.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.clipboard',
    label: 'Copy rich selection or JSON, cut, paste, and read the actual clipboard',
    authority: 'live-editor',
    ui: [editor('copyElements', 'pasteFromClipboard')],
    interfaces: [
      command('clipboard', { action: 'read|copy|cut|paste', format: '<copy only: rich|json>' }),
    ],
    requirements: [
      'Same-project identity rules and cross-Project PNG fallback; native or browser clipboard permission; target changes reject the paste.',
    ],
    checks: [...liveChecks, `${core}app/lib/pptd-rich-clipboard.browser.test.ts`],
  },
  {
    id: 'editor.tools',
    label:
      'Select, text, ink, eraser, line, arrow, curve and shape insertion tools; ink color/width/preset',
    authority: 'live-editor',
    ui: [editor('chooseTool', 'setInkStyle'), component('drawing-toolbar', 'DrawingToolbar')],
    interfaces: [
      command('workspace.set', {
        tool: 'select|text|ink|ink-eraser|line|arrow|curve|shape',
        shapeName: '<shape only>',
        ink: { color: '#253c36', width: 5, preset: 'pen|marker' },
      }),
      catalog('authoring.objects.create'),
    ],
    requirements: [
      'Editable canvas; valid shape preset and CSS color; object creation/geometry is available directly through writer operations.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.fonts',
    label: 'Font presets, local availability and font preview checks',
    authority: 'live-editor',
    ui: [component('font-library', 'FontPresetSelect', 'readFontLibrary')],
    interfaces: [command('fonts.read'), catalog('authoring.objects.properties')],
    requirements: [
      'Same font catalog and browser font query helper; OS permission denial is reported. The application has no font install/remove UI.',
    ],
    checks: liveChecks,
  },
  {
    id: 'editor.markup',
    label: 'Open/close Markup and create/update annotations and marked-up references',
    authority: 'live-editor',
    ui: [editor('setMarkupOpen')],
    interfaces: [command('workspace.set', { markup: true }), catalog('authoring.pages.markup')],
    requirements: [
      'Editable slide canvas for Markup; annotation data and revision guards remain in the writer catalog.',
    ],
    checks: liveChecks,
  },
  {
    id: 'presentation.start-stop',
    label: 'Present from beginning/current slide or end presentation',
    authority: 'live-editor',
    ui: [editor('launchPresentation', 'closePresentation')],
    interfaces: [
      command('presentation', { action: 'start', fromCurrent: false }),
      command('presentation', { action: 'stop' }),
    ],
    requirements: [
      'Saved source/sequence validation; existing draft and native presentation-mode guards; pending page load stays visible.',
    ],
    checks: liveChecks,
  },
  {
    id: 'presentation.steps',
    label: 'Next/previous animation step, next/previous slide, first/last, pause, resume or seek',
    authority: 'live-editor',
    ui: [component('presentation-view', 'PresentationView', 'controlsRef'), editor('stepPage')],
    interfaces: [
      command('presentation', {
        action: 'next|previous|first|last|pause|toggle|seek',
        timeMs: '<seek only>',
      }),
    ],
    requirements: [
      'Actual presentation controls; animation step precedes page transition; seek is bounded by compiled duration.',
    ],
    checks: liveChecks,
  },
  {
    id: 'presentation.display',
    label: 'Black screen, presenter notes and presentation fullscreen',
    authority: 'live-editor',
    ui: [
      component('presentation-view', 'setBlackout', 'changeFullscreen'),
      editor('setPresenterNotesOpen'),
    ],
    interfaces: [command('presentation', { action: 'blackout|notes|fullscreen', enabled: true })],
    requirements: ['Active presentation; native/browser fullscreen authority is preserved.'],
    checks: liveChecks,
  },
  {
    id: 'video.preview',
    label: 'Open or close selected video preview from Inspector',
    authority: 'live-editor',
    ui: [component('video-player', 'VideoPreview')],
    interfaces: [
      command('video', {
        pageId: '<id>',
        elementId: '<video id>',
        scope: 'preview',
        action: 'open|close|state',
      }),
    ],
    requirements: [
      'Exact selected video in Properties; component registration must exist; actual modal and native player are reused.',
    ],
    checks: mediaChecks,
  },
  {
    id: 'video.playback',
    label: 'Play, pause, seek, mute, volume, speed, loop or fullscreen preview/presentation media',
    authority: 'live-editor',
    ui: [component('video-player', 'VideoPlayer'), component('renderer', 'ElementContent')],
    interfaces: [
      command('video', {
        pageId: '<id>',
        elementId: '<video id>',
        scope: 'preview|presentation',
        action: 'state|play|pause|seek|settings|fullscreen',
      }),
    ],
    requirements: [
      'Exact active media registration; no arbitrary DOM lookup; waits for actual metadata/seek acknowledgement.',
      'Browser autoplay/fullscreen and hidden-page restrictions remain enforced; runtime settings do not rewrite saved defaults.',
    ],
    checks: mediaChecks,
  },
  {
    id: 'paint.workspace',
    label: 'Open exact Paint artwork and all native Paint operations',
    authority: 'live-editor',
    ui: [editor('openPaint', 'savePaint'), component('paint-workspace', 'PaintWorkspace')],
    interfaces: [
      command('paint.open', { pageId: '<id>', elementId: '<optional saved artwork id>' }),
      command('paint', { command: '<Paint command catalog>' }),
    ],
    requirements: [
      'Writable Main canvas and captured page/render scope; actual engine readiness; expectedPaintRevision for draft mutations; all async commands participate in close guards.',
    ],
    checks: [`${core}pptd/paint-commands.test.ts`],
  },
  {
    id: 'writer.authoring',
    label:
      'Native object editing, grouping, geometry, arrangements, science content and media import',
    authority: 'writer-catalog',
    ui: [component('inspector', 'PptdInspector'), editor('patchElement')],
    interfaces: [catalog('authoringCapabilities')],
    requirements: [
      'See source-linked authoring catalog for per-action transaction/planner contracts and tests.',
    ],
    checks: [`${core}pptd/authoring-actions.test.ts`],
  },
  {
    id: 'writer.structure',
    label: 'Main/Presentation organization, files, versions/checkpoints, notes, story and rules',
    authority: 'writer-catalog',
    ui: [editor('projectView', 'workspaceView')],
    interfaces: [catalog('authoringCapabilities')],
    requirements: [
      'See writer catalog; programmatic saved-data changes do not synthesize keystrokes in an active human text draft.',
    ],
    checks: [`${core}pptd/authoring-actions.test.ts`],
  },
  {
    id: 'writer.build-cut-export',
    label:
      'Build/timeline/transition data, Cut tracks/spans/styles, design checks and render/export jobs',
    authority: 'writer-catalog',
    ui: [
      component('animation-panel', 'AnimationPanel'),
      component('cut-desk', 'CutDesk'),
      component('export-dialog', 'ExportDialog'),
    ],
    interfaces: [
      catalog('authoringCapabilities'),
      command('presentation', { action: 'start|next|previous|seek' }),
    ],
    requirements: [
      'Saved animation data can be previewed through the actual presentation engine; transient human field drafts must be committed or discarded by their owner.',
      'Exports preserve renderer/encoder capability errors and asynchronous job receipts.',
    ],
    checks: [`${core}pptd/authoring-actions.test.ts`, `${core}pptd/cut-export.test.ts`],
  },
  {
    id: 'tablet.status',
    label: 'Read companion session status and paired-device count',
    authority: 'live-editor',
    ui: [component('tablet-companion-dialog', "tabletCompanion('status')")],
    interfaces: [command('companion.read')],
    requirements: [
      'Native tablet-companion capability; never exposes one-time codes or grants a device.',
    ],
    checks: liveChecks,
  },
  {
    id: 'human.security',
    label:
      'Approve Agent proposals, pair/invite tablet devices, grant Agent credentials or OS permissions',
    authority: 'human-authorization',
    ui: [component('tablet-companion-dialog', 'perform'), editor('setProposalsOpen')],
    interfaces: [{ kind: 'human', type: 'Existing approval/pairing/OS permission UI' }],
    requirements: [
      'These controls change authority. A normal Agent capability cannot approve its own proposal, mint its own authority or bypass an OS prompt.',
    ],
    checks: [`${core}pptd/desktop-command-contract.test.ts`],
  },
  {
    id: 'platform.integration',
    label:
      'Operating-system chooser, titlebar shell menus, file association and application installation',
    authority: 'external-platform',
    ui: [native('chooseProject', 'buildMenu')],
    interfaces: [
      { kind: 'cli', type: 'Explicit paths / native executable / existing installer scripts' },
      command('desktop', { action: 'open' }),
    ],
    requirements: [
      'Explicit paths replace choosing a path interactively. OS integration requires a native host and the host permissions; a headless writer has no window or media device.',
    ],
    checks: nativeChecks,
  },
];

export function desktopCapabilityDocument() {
  return {
    schemaVersion: 1,
    scope:
      'Live Editor and native desktop semantic actions; chat is excluded. Writer authoring and Paint have separate catalogs.',
    authority:
      'Agent commands reuse existing application services and guards. Human authorization, OS permission and package/environment constraints remain explicit.',
    receipt:
      'Ordinary commands resolve after committed state. Terminal close acknowledges acceptance before disposal and must be observed through project discovery.',
    coverage:
      'A source-linked implementation inventory, not a percentage claim or a statement that every referenced test ran. Transient text-field editing and cosmetic DOM focus are represented by their saved-data operations.',
    entries: desktopCapabilities,
  };
}
