import { Toolbar } from '@base-ui/react/toolbar';
import {
  AlertCircle,
  BookmarkPlus,
  Bot,
  Brush,
  Check,
  ChevronDown,
  Circle,
  Clapperboard,
  Copy,
  Download,
  FilePenLine,
  FilePlus2,
  FolderOpen,
  Group,
  History,
  Loader2,
  Minus,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightOpen,
  Pencil,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Settings2,
  Tablet,
  Type,
  Undo2,
  Ungroup,
} from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { HuandengMark } from '@/components/brand-mark';
import { PptdActivityPanel } from '@/components/pptd/activity-panel';
import { AgentConnectionDialog } from '@/components/pptd/agent-connection-dialog';
import { AssetLibrary } from '@/components/pptd/asset-library';
import {
  AuthoringWorkspace,
  type AuthoringWorkspaceControls,
} from '@/components/pptd/authoring-workspace';
import { type CanvasHandoffScope, sameCanvasHandoffScope } from '@/components/pptd/canvas-handoff';
import { ConflictReviewDialog } from '@/components/pptd/conflict-review-dialog';
import { CreateSectionDialog } from '@/components/pptd/create-section-dialog';
import { CutDesk, TrackRecovery } from '@/components/pptd/cut-desk';
import { type DesignIntentDraft, DesignIntentPanel } from '@/components/pptd/design-intent-panel';
import { DesignQualityDialog } from '@/components/pptd/design-quality-dialog';
import { DrawingToolbar } from '@/components/pptd/drawing-toolbar';
import { ExportDialog } from '@/components/pptd/export-dialog';
import { ProjectFilePreviewPanel } from '@/components/pptd/file-preview-panel';
import { InkSwatches } from '@/components/pptd/ink-swatches';
import { type InspectorTab, PptdInspector } from '@/components/pptd/inspector';
import { KeyboardHelpDialog } from '@/components/pptd/keyboard-help-dialog';
import { HuandengLanguageMenu } from '@/components/pptd/language-menu';
import {
  type LocalFigureCandidate,
  LocalFigureDialog,
} from '@/components/pptd/local-figure-dialog';
import type { MarkupPoint } from '@/components/pptd/markup-overlay';
import { MarkupPanel } from '@/components/pptd/markup-panel';
import { MediaInsertMenu } from '@/components/pptd/media-insert-menu';
import { NotesPageView } from '@/components/pptd/notes-page-view';
import { NotesEditor } from '@/components/pptd/notes-panel';
import { OperationReviewDialog } from '@/components/pptd/operation-review-dialog';
import { currentReviewTarget } from '@/components/pptd/operation-review-model';
import { PageAgentStatus } from '@/components/pptd/page-agent-status';
import { PageHistoryWorkspace } from '@/components/pptd/page-history-workspace';
import { PageScopeBar } from '@/components/pptd/page-scope-bar';
import { encodePaintBytes } from '@/components/pptd/paint-frame';
import { capturePaintReference } from '@/components/pptd/paint-reference';
import {
  type PaintSaveTarget,
  type PaintSession,
  PaintWorkspace,
} from '@/components/pptd/paint-workspace';
import { PanelResizeHandle } from '@/components/pptd/panel-resize-handle';
import { type PresentationControls, PresentationView } from '@/components/pptd/presentation-view';
import { ProjectOverview } from '@/components/pptd/project-overview';
import { ProjectPanel } from '@/components/pptd/project-panel';
import { ProjectRules } from '@/components/pptd/project-rules';
import { ProjectTitleDialog } from '@/components/pptd/project-title-dialog';
import { PptdProjectTree } from '@/components/pptd/project-tree';
import { ProposalInboxDialog } from '@/components/pptd/proposal-inbox-dialog';
import { RecipePanel } from '@/components/pptd/recipe-panel';
import type { PptdTheme } from '@/components/pptd/renderer';
import { ScienceInsertMenu } from '@/components/pptd/science-insert-menu';
import type { ChartDataDraft } from '@/components/pptd/science-inspector';
import { SectionBrowser, type SlideAction } from '@/components/pptd/section-browser';
import { ShapeInsertMenu } from '@/components/pptd/shape-insert-menu';
import { markIsCurrent, selectPaintMarkup } from '@/components/pptd/slide-markup';
import { TabletCompanionDialog } from '@/components/pptd/tablet-companion-dialog';
import { TechnicalQaPanel } from '@/components/pptd/technical-qa-panel';
import { PptdThumbnailRail } from '@/components/pptd/thumbnail-rail';
import { WorkspaceDocumentTabs } from '@/components/pptd/workspace-document-tabs';
import { WorkspaceSettings } from '@/components/pptd/workspace-settings';
import type { WorkspaceView } from '@/components/pptd/workspace-views';
import { Button, ToolbarButton } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import {
  executeDesktopEditorCommand,
  executeNativeEditorControl,
} from '@/lib/editor-control-handler';
import {
  closeFileDocument,
  emptyFileDocuments,
  fileDocumentPaths,
  openFileDocument,
} from '@/lib/file-documents';
import { useInterfaceAppearance } from '@/lib/huandeng-appearance';
import { type DesktopEditCommand, desktopHost } from '@/lib/huandeng-desktop';
import { useHuandengLocale } from '@/lib/huandeng-locale';
import { useInterfaceTheme } from '@/lib/huandeng-theme';
import type { Alignment } from '@/lib/inspector/geometry';
import { assetVersionUrl } from '@/lib/pptd-asset-revision';
import { PptdClientError, pptdAssetUrl } from '@/lib/pptd-backend';
import { type CutDraft, cutDraftKey, readCutDraft, saveCutDraft } from '@/lib/pptd-cut-draft';
import { cutIntentAllowed } from '@/lib/pptd-cut-workbench';
import { draftHasChanges } from '@/lib/pptd-document';
import {
  browserFontLibrarySource,
  FONT_PRESETS,
  fontAvailability,
  readFontLibrary,
} from '@/lib/pptd-font-catalog';
import {
  arrangeElementBounds,
  distributeElementBounds,
  rootSelectedElements,
} from '@/lib/pptd-geometry';
import { defaultInkStyle, type InkStyle } from '@/lib/pptd-ink';
import { canEraseCanvasInk } from '@/lib/pptd-ink-eraser';
import { type InsertionTool, insertionLabel } from '@/lib/pptd-insertion';
import {
  type EditorKeyboardCommand,
  editorKeyboardScope,
  focusEditorCanvas,
  focusWorkspaceRegion,
  isRefreshViewShortcut,
  resolveEditorKeyboardCommand,
  resolveWorkspaceDocumentClose,
  selectionRemovalIds,
  selectionRootIds,
  topLevelElementIds,
} from '@/lib/pptd-keyboard';
import { MAX_FIGURE_BYTES, readLocalFigure } from '@/lib/pptd-local-figure';
import { acknowledgeMarkupDraft } from '@/lib/pptd-markup-draft';
import {
  type LayerDirection,
  reorderElementIds,
  textFormatPatches,
  textPropertyPatch,
} from '@/lib/pptd-object-actions';
import { selectionAfterPageRemoval } from '@/lib/pptd-page-removal';
import {
  useSnappingPreference,
  useWorkspaceLayout,
  workspaceLayoutForLeave,
} from '@/lib/pptd-preferences';
import { presentationStartPage } from '@/lib/pptd-presentation-target';
import {
  readRichSelection,
  renderSelectionPng,
  writeRichSelection,
} from '@/lib/pptd-rich-clipboard';
import { sectionAtBoundary } from '@/lib/pptd-section-actions';
import { createStarterTitle } from '@/lib/pptd-starter-title';
import {
  insertionBoundaryIndex,
  type SlideInsertionBoundary,
  slideMoveAfterBoundary,
} from '@/lib/pptd-thumbnail-sections';
import {
  workspaceEditing,
  workspaceKeyboardCommandAllowed,
  workspaceViewSwitchBlocked,
} from '@/lib/pptd-workspace-views';
import { useAgentControl } from '@/lib/use-agent-control';
import { useDocumentTitle } from '@/lib/use-document-title';
import { useEditorControlCommit } from '@/lib/use-editor-control-commit';
import { usePageAgentActivity } from '@/lib/use-page-agent-activity';
import { usePptdDocument } from '@/lib/use-pptd-document';
import { useProjectActivity } from '@/lib/use-project-activity';
import { createVideoControlRegistry, VideoControlContext } from '@/lib/video-control';
import { type PageAnimation, validatePageAnimation } from '../../pptd/animation-model';
import {
  annotationPaths,
  MAX_ANNOTATION_PATHS,
  MAX_ANNOTATION_POINTS,
} from '../../pptd/annotation-paths';
import type { AssetLibraryItem, AssetLibraryOptions } from '../../pptd/asset-library';
import { composeCut, cutSheetFor } from '../../pptd/cut-sheet';
import { desktopCommandSchemas } from '../../pptd/desktop-command-contract';
import type { EditorControlCommand } from '../../pptd/editor-control-types';
import {
  buildGroup,
  duplicateElements,
  expandGroupIds,
  groupChildren,
  transformGroup,
  ungroupOperations,
} from '../../pptd/grouping';
import type { LiveDrawing, LiveDrawingReceipt } from '../../pptd/live-drawing';
import { type PaintCommandHandler, validatePaintCommand } from '../../pptd/paint-commands';
import {
  presentationOccurrenceId,
  readProjectModel,
  resolvePresentation,
  resolveProjectSections,
} from '../../pptd/project-model';
import { createScienceElement } from '../../pptd/science-model';
import { createSectionTitlePage } from '../../pptd/section-title';
import { SHAPE_PRESETS } from '../../pptd/shape-presets';
import {
  copiedTimelineTracks,
  knownTimeline,
  selectedTimelineTargets,
  timelineTargetIds,
} from '../../pptd/timeline-operations';
import type {
  DeckSnapshot,
  PageSnapshot,
  PptdElement,
  PptdOperation,
  SlideReviewAnnotation,
} from '../../pptd/types';

function pageForRoute(
  pages: readonly PageSnapshot[],
  pageId: string | null,
  occurrenceId: string | null,
) {
  return (
    pages.find((item) => item.occurrenceId === occurrenceId) ??
    pages.find(
      (item) =>
        item.pageId === pageId ||
        item.shortCode?.toLowerCase() === pageId?.toLowerCase() ||
        item.metadata.label?.toLowerCase() === pageId?.toLowerCase(),
    ) ??
    pages[0]
  );
}

export function HuandengEditor() {
  const videoControl = useMemo(createVideoControlRegistry, []);
  return (
    <VideoControlContext.Provider value={videoControl}>
      <HuandengEditorContent videoControl={videoControl} />
    </VideoControlContext.Provider>
  );
}

function HuandengEditorContent({
  videoControl,
}: {
  videoControl: ReturnType<typeof createVideoControlRegistry>;
}) {
  const { locale, t, setLocale } = useHuandengLocale();
  const { theme: interfaceTheme, setTheme: setInterfaceTheme } = useInterfaceTheme();
  const { appearance: interfaceAppearance, setAppearance: setInterfaceAppearance } =
    useInterfaceAppearance();
  const controlCommit = useEditorControlCommit();
  const paintCommandRef = useRef<PaintCommandHandler | null>(null);
  const canvasControlRef = useRef<AuthoringWorkspaceControls | null>(null);
  const paintScopeLocked = useRef(false);
  const paintPageRef = useRef<PageSnapshot | null>(null);
  const [paintSession, setPaintSession] = useState<PaintSession | null>(null);
  const [markupOpen, setMarkupOpen] = useState(false);
  const [markupDrafts, setMarkupDrafts] = useState<Record<string, SlideReviewAnnotation>>({});
  const [selectedMark, setSelectedMark] = useState<string>();
  const [paintLaunching, setPaintLaunching] = useState(false);
  const [paintFailure, setPaintFailure] = useState<string>();
  const snapping = useSnappingPreference();
  const [agentConnectionOpen, setAgentConnectionOpen] = useState(false);
  const [tabletCompanionOpen, setTabletCompanionOpen] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [proposalsOpen, setProposalsOpen] = useState(false);
  const [activityPageId, setActivityPageId] = useState<string | null>(null);
  const [designQualityOpen, setDesignQualityOpen] = useState(false);
  const [sectionEditorRequest, setSectionEditorRequest] = useState<{
    key: number;
    sectionId?: string;
  } | null>(null);
  const [sectionBoundary, setSectionBoundary] = useState<SlideInsertionBoundary | null>(null);
  const [projectDirty, setProjectDirty] = useState(false);
  const [timelineDirty, setTimelineDirty] = useState(false);
  const [previewActive, setPreviewActive] = useState(false);
  const [previewResetKey, setPreviewResetKey] = useState(0);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('edit');
  const [posture, setPosture] = useState<'pages' | 'cut'>('pages');
  const cutMode = posture === 'cut';
  const [cutReturn, setCutReturn] = useState<{
    presentationId: string | null;
    pageId: string;
    occurrenceId?: string;
  } | null>(null);
  const cutNavigate = useRef<((key: string) => void) | null>(null);
  const cutSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const [compactDock, setCompactDock] = useState<'navigation' | 'inspector'>('navigation');
  const editingWorkspace = !cutMode && workspaceEditing(workspaceView);
  const [sectionsTarget, setSectionsTarget] = useState<HTMLDivElement | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);
  const [cutHistoryOpen, setCutHistoryOpen] = useState(false);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const [checkpointRefresh, setCheckpointRefresh] = useState(0);
  const [checkpointNotice, setCheckpointNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!checkpointNotice) return;
    const timer = window.setTimeout(() => setCheckpointNotice(null), 10000);
    return () => window.clearTimeout(timer);
  }, [checkpointNotice]);
  const historyMutation = useRef(false);
  const onHistoryBusyChange = useCallback((value: boolean) => {
    historyMutation.current = value;
    setHistoryBusy(value);
    if (!value)
      setUiError((error) =>
        error === 'A page version operation is running. Wait before switching.' ? null : error,
      );
  }, []);
  const [textComposing, setTextComposing] = useState(false);
  const timelinePageRef = useRef<PageSnapshot | null>(null);
  const presentationControls = useRef<PresentationControls | null>(null);
  const [storyDrafts, setStoryDrafts] = useState<Record<string, DesignIntentDraft>>({});
  const [chartDrafts, setChartDrafts] = useState<Record<string, Record<string, ChartDataDraft>>>(
    {},
  );
  const [pendingDraftsOpen, setPendingDraftsOpen] = useState(false);
  const [conflictReviewPageId, setConflictReviewPageId] = useState<string | null>(null);
  const [draftResetKey, setDraftResetKey] = useState(0);
  const [importingImages, setImportingImages] = useState(false);
  const storyDirty = Object.values(storyDrafts).some((draft) => draft.dirty);
  const chartDirty = Object.values(chartDrafts).some((drafts) => Object.keys(drafts).length > 0);
  const [cutDraft, setCutDraft] = useState<CutDraft | null>(null);
  const [cutStorageWarning, setCutStorageWarning] = useState(false);
  const [liveReceipt, setLiveReceipt] = useState<LiveDrawingReceipt | null>(null);
  const [liveDrawing, setLiveDrawing] = useState<LiveDrawing | null>(null);
  const [figureCandidate, setFigureCandidate] = useState<LocalFigureCandidate | null>(null);
  // A Paint session owns its private draft until its own Save/Discard.
  const paintActive = !!paintSession || paintLaunching;
  const markupDirty = Object.keys(markupDrafts).length > 0;
  const auxiliaryDirty =
    projectDirty ||
    storyDirty ||
    chartDirty ||
    timelineDirty ||
    !!cutDraft ||
    paintActive ||
    markupDirty ||
    !!figureCandidate ||
    !!liveDrawing?.strokes.length ||
    liveDrawing?.status === 'finishing' ||
    liveDrawing?.status === 'unresolved';
  const auxiliaryDirtyRef = useRef(auxiliaryDirty);
  auxiliaryDirtyRef.current = auxiliaryDirty;
  const { client, backend, state, closeTasks } = usePptdDocument(
    auxiliaryDirty || historyBusy,
    importingImages || textComposing,
  );
  useEffect(() => {
    setLiveDrawing(null);
    setLiveReceipt(null);
    return backend.subscribeLiveDrawing(setLiveDrawing, (receipt) => {
      setLiveReceipt(receipt);
      if (receipt.transaction)
        void client.recordExternalCommit(receipt.transaction).catch(() => {});
      else void client.refresh().catch(() => {});
    });
  }, [backend, client]);
  useEffect(() => {
    if (!liveDrawing || liveDrawing.strokes.length) return;
    const timer = setTimeout(
      () => setLiveDrawing((current) => (current === liveDrawing ? null : current)),
      Math.max(0, liveDrawing.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [liveDrawing]);
  const [operationReview, setOperationReview] = useState<{
    operationId: string;
    backend: typeof backend;
  } | null>(null);
  const retainChartDraft = useCallback(
    (pageId: string, elementId: string, draft: ChartDataDraft | null) => {
      setChartDrafts((current) => {
        if (JSON.stringify(current[pageId]?.[elementId] ?? null) === JSON.stringify(draft))
          return current;
        const pageDrafts = { ...current[pageId] };
        if (draft) pageDrafts[elementId] = draft;
        else delete pageDrafts[elementId];
        const next = { ...current, [pageId]: pageDrafts };
        if (!Object.keys(pageDrafts).length) delete next[pageId];
        return next;
      });
    },
    [],
  );
  const retainStoryDraft = useCallback((pageId: string, draft: DesignIntentDraft | null) => {
    setStoryDrafts((current) => {
      if (JSON.stringify(current[pageId] ?? null) === JSON.stringify(draft)) return current;
      const next = { ...current };
      if (draft) next[pageId] = draft;
      else delete next[pageId];
      return next;
    });
  }, []);
  const [searchParams, setSearchParams] = useSearchParams();
  const markupCapture =
    searchParams.get('captureMarkup') === '1' &&
    window.__HUANDENG_EXPORT_AUTH__?.role === 'capture';
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [insertionTool, setInsertionTool] = useState<InsertionTool | null>(null);
  const [inkStyle, setInkStyle] = useState<InkStyle>(defaultInkStyle);
  const [autoEditId, setAutoEditId] = useState<string | null>(null);
  const [scale, setScale] = useState<number | undefined>();
  const [actualScale, setActualScale] = useState(1);
  const [canvasFocus, setCanvasFocus] = useState(false);
  const [navigationWidth, setNavigationWidth] = useState(288);
  const [inspectorWidth, setInspectorWidth] = useState(300);
  const [fileDocuments, setFileDocuments] = useState(emptyFileDocuments);
  const filePreviewPath = fileDocuments.active;
  const openFilePreviews = fileDocumentPaths(fileDocuments);
  const setFilePreviewPath = useCallback((path: string | null) => {
    if (paintScopeLocked.current && path) return;
    setFileDocuments((current) => ({ ...current, active: path }));
  }, []);
  const openFilePreview = useCallback((path: string, pin = true) => {
    if (paintScopeLocked.current) return;
    setFileDocuments((current) => openFileDocument(current, path, pin));
  }, []);
  const restoreDocumentFocus = useRef(false);
  const closeFilePreview = useCallback((path: string) => {
    restoreDocumentFocus.current = true;
    setFileDocuments((current) => closeFileDocument(current, path));
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Restore focus after the updated tabs are in the DOM.
  useLayoutEffect(() => {
    if (!restoreDocumentFocus.current) return;
    restoreDocumentFocus.current = false;
    const tab = document.querySelector<HTMLElement>(
      '[data-hd-document-tabs] [role="tab"][aria-selected="true"]',
    );
    if (tab?.getClientRects().length) tab.focus();
    else focusEditorCanvas();
  }, [fileDocuments]);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('properties');
  const [timelineTarget, setTimelineTarget] = useState<HTMLDivElement | null>(null);
  const inspectorTabRequest = useRef(0);
  const timelineOpen = inspectorTab === 'animation';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [navigationCollapsed, setNavigationCollapsed] = useState(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const notesOpen = inspectorTab === 'story' && !inspectorCollapsed;
  const [keyboardHelpOpen, setKeyboardHelpOpen] = useState(false);
  const workspaceError = useWorkspaceLayout(
    {
      notesDock: 'right',
      notesHeight: 160,
      notesWidth: 320,
      navigationWidth,
      inspectorWidth,
      notesOpen,
      navigationCollapsed,
      inspectorCollapsed,
    },
    (value) => {
      const bounded = (number: number, fallback: number, min: number, max: number) =>
        typeof number === 'number' && Number.isFinite(number)
          ? Math.max(min, Math.min(max, number))
          : fallback;
      setNavigationWidth(bounded(value.navigationWidth, 288, 240, 440));
      setInspectorWidth(bounded(value.inspectorWidth, 300, 260, 460));
      setInspectorTab((tab) => {
        if (tab === 'animation') return tab;
        if (value.notesOpen) return 'story';
        return tab === 'story' ? 'properties' : tab;
      });
      if (value.notesOpen && !value.inspectorCollapsed) setCompactDock('inspector');
      setNavigationCollapsed(value.navigationCollapsed === true);
      if (!timelineDirty && !previewActive)
        setInspectorCollapsed(value.inspectorCollapsed === true);
    },
  );
  const pageFocusRef = useRef<{
    pageId: string;
    occurrenceId?: string;
    scope: 'canvas' | 'thumbnails';
  } | null>(null);
  const presenterReturnFocus = useRef<HTMLElement | null>(null);
  const [presentationRun, setPresentationRun] = useState<DeckSnapshot | null>(null);
  const presenting = presentationRun !== null;
  const presentationRequest = useRef(0);
  const closePresentation = useCallback(() => {
    presentationRequest.current++;
    setPresentationRun(null);
  }, []);
  const [presentationSession, setPresentationSession] = useState(0);
  const [presenterNotesOpen, setPresenterNotesOpen] = useState(false);
  const presentationEntries = useRef(new Map<string, 'start' | 'end'>());
  const pendingPresentationPage = useRef<string | null>(null);
  const convertInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const figureInputRef = useRef<HTMLInputElement | null>(null);
  const figureRecognition = useRef<AbortController | null>(null);
  useEffect(() => () => figureRecognition.current?.abort(), []);
  const [leftTab, setLeftTabState] = useState<'pages' | 'files' | 'project' | 'assets'>('pages');
  const [projectView, setProjectView] = useState<'overview' | 'organize' | 'rules'>('overview');
  const setLeftTab = useCallback((tab: 'pages' | 'files' | 'project' | 'assets') => {
    setLeftTabState(tab);
    setCompactDock('navigation');
    setNavigationCollapsed(false);
  }, []);
  const [occurrenceNotesRequest, setOccurrenceNotesRequest] = useState<{
    presentationId: string;
    itemId: string;
  } | null>(null);
  const openProjectOrganization = useCallback(() => {
    setProjectView('organize');
    setLeftTab('project');
  }, [setLeftTab]);
  const showProjectEditor = useCallback(() => {
    setOccurrenceNotesRequest(null);
    openProjectOrganization();
    requestAnimationFrame(() => {
      const editor = document.querySelector<HTMLElement>('[data-hd-project-editor]');
      editor?.scrollIntoView({ block: 'start', behavior: 'instant' });
      editor
        ?.querySelector<HTMLElement>('select, button:not(:disabled)')
        ?.focus({ preventScroll: true });
    });
  }, [openProjectOrganization]);
  useEffect(() => desktopHost()?.onAgentConnection?.(() => setAgentConnectionOpen(true)), []);
  const [presentationView, setPresentationView] = useState<DeckSnapshot | null>(null);
  const [presentationLoading, setPresentationLoading] = useState(false);
  const [presentationError, setPresentationError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportReport, setExportReport] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<{
    title: string;
    revision: DeckSnapshot['manifestRevision'];
  } | null>(null);
  const [uiError, setUiError] = useState<string | null>(null);
  const snapshot = state.snapshot;
  const draftStorageKey = snapshot ? cutDraftKey(snapshot) : null;
  const restoredKey = useRef<string | null>(null);
  const showDraftSequence = useCallback(
    (draft: CutDraft) => {
      setPosture('cut');
      setWorkspaceView('edit');
      setFilePreviewPath(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if ((next.get('presentation') ?? null) !== draft.next.sequenceId) {
            next.delete('page');
            next.delete('occurrence');
          }
          if (draft.next.sequenceId) next.set('presentation', draft.next.sequenceId);
          else next.delete('presentation');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams, setFilePreviewPath],
  );
  useLayoutEffect(() => {
    if (!snapshot || !draftStorageKey || restoredKey.current === draftStorageKey) return;
    restoredKey.current = draftStorageKey;
    try {
      const restored = readCutDraft(draftStorageKey, snapshot);
      if (restored) closeTasks.awaitRender();
      setCutDraft(restored);
      if (restored) showDraftSequence(restored);
    } catch {
      setCutStorageWarning(true);
    }
  }, [snapshot, draftStorageKey, showDraftSequence, closeTasks]);
  const retainCutDraft = (draft: CutDraft | null) => {
    setCutDraft(draft);
    try {
      if (!draftStorageKey) return;
      if (draft) sessionStorage.setItem(draftStorageKey, JSON.stringify(draft));
      else sessionStorage.removeItem(draftStorageKey);
      setCutStorageWarning(false);
    } catch {
      setCutStorageWarning(true);
    }
  };
  const projectActivity = useProjectActivity(backend, snapshot?.deckId);
  const activePageIds = useMemo(() => snapshot?.pages.map((item) => item.pageId) ?? [], [snapshot]);
  const pageActivity = usePageAgentActivity(projectActivity.snapshot, activePageIds);
  const openPageActivity = (pageId: string) => {
    setActivityPageId(pageId);
    setActivityOpen(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: A different Project must not retain a file path from the previous Project.
  useEffect(() => {
    setFileDocuments(emptyFileDocuments);
  }, [snapshot?.entry]);
  useEffect(() => {
    if (snapping.error || workspaceError) setUiError(snapping.error || workspaceError);
  }, [snapping.error, workspaceError]);
  const selectedPresentationId = searchParams.get('presentation');
  const requestedOccurrence = searchParams.get('occurrence');
  const project = useMemo(
    () => (snapshot ? readProjectModel(snapshot.metadata) : null),
    [snapshot],
  );
  const projectSections = useMemo(
    () => (snapshot ? resolveProjectSections(snapshot) : []),
    [snapshot],
  );
  const sectionsNeedRepair = projectSections.some((item) => item.diagnostics.length > 0);
  const thumbnailSections = useMemo(
    () =>
      projectSections
        .filter((item) => !item.diagnostics.length && item.contiguous && item.pageIds.length)
        .map((item) => ({
          id: item.section.id,
          title: item.section.title,
          pageIds: item.pageIds,
          startPageId: item.section.startPageId,
          sectionPosition: item.sectionPosition,
        })),
    [projectSections],
  );
  const emptyPresentation = useMemo(() => {
    if (
      !snapshot ||
      !selectedPresentationId ||
      !project?.presentations.some((item) => item.id === selectedPresentationId)
    )
      return false;
    const resolved = resolvePresentation(snapshot, selectedPresentationId);
    return (
      resolved.pages.length === 0 &&
      resolved.diagnostics.every((item) => item.code === 'PRESENTATION_EMPTY')
    );
  }, [project, selectedPresentationId, snapshot]);
  const presentationIssue = emptyPresentation ? null : presentationError;
  const activePresentation =
    presentationView?.presentationId === selectedPresentationId &&
    presentationView?.deckId === snapshot?.deckId
      ? presentationView
      : undefined;
  const sequence = selectedPresentationId ? activePresentation : snapshot;
  const allViewPages = sequence?.pages ?? [];
  const outputSequence =
    sequence &&
    sequence.metadataRevision === snapshot?.metadataRevision &&
    sequence.manifestRevision === snapshot?.manifestRevision
      ? sequence
      : undefined;
  const hasOutputTracks =
    !!outputSequence &&
    !!cutSheetFor(outputSequence.metadata, outputSequence.presentationId ?? null)?.groups.length;
  const cutSource = useMemo<DeckSnapshot | undefined>(() => {
    if (!cutMode || !snapshot) return undefined;
    if (!selectedPresentationId) return snapshot;
    return {
      ...snapshot,
      presentationId: selectedPresentationId,
      pages: activePresentation?.pages ?? [],
    };
  }, [cutMode, snapshot, selectedPresentationId, activePresentation]);
  const cutSequenceRefreshing = !!selectedPresentationId && !outputSequence && !emptyPresentation;
  const cutSheet = cutSource
    ? cutSheetFor(cutSource.metadata, cutSource.presentationId ?? null)
    : undefined;
  const playbackPages = useMemo(
    () => (presentationRun?.pages ?? allViewPages).filter((item) => item.metadata.hidden !== true),
    [presentationRun, allViewPages],
  );
  const viewPages = presenting ? playbackPages : allViewPages;
  const requestedId = searchParams.get('page');
  const selectedView = pageForRoute(allViewPages, requestedId, requestedOccurrence);
  const playbackPage = presentationRun
    ? pageForRoute(playbackPages, requestedId, requestedOccurrence)
    : undefined;
  const selectedPageId =
    selectedView?.pageId ??
    (!selectedPresentationId && requestedId && state.drafts[requestedId] ? requestedId : null);
  const livePage = selectedPageId ? client.page(selectedPageId) : undefined;
  const page: PageSnapshot | undefined = useMemo(
    () =>
      selectedView?.versionId
        ? selectedView
        : livePage
          ? {
              ...livePage,
              occurrenceId: selectedView?.occurrenceId,
              ...(selectedView?.presentationNotes !== undefined
                ? { data: { ...livePage.data, notes: selectedView.presentationNotes } }
                : {}),
            }
          : undefined,
    [livePage, selectedView],
  );
  const theme = useMemo(
    () => (snapshot?.manifest.theme ?? {}) as PptdTheme,
    [snapshot?.manifest.theme],
  );
  const editingIndex = selectedView ? allViewPages.indexOf(selectedView) : -1;
  const pageIndex = playbackPage ? playbackPages.indexOf(playbackPage) : editingIndex;
  const selectedElements =
    page?.data.elements.filter((element) => selectedIds.includes(element.elementId)) ?? [];
  const drafts = Object.values(state.drafts).filter(draftHasChanges);
  const documentRevision = useMemo(
    () =>
      snapshot
        ? [
            snapshot.manifestRevision,
            snapshot.metadataRevision,
            ...snapshot.pages.map(
              (item) => `${item.pageId}:${item.pageRevision}:${item.renderRevision}`,
            ),
          ].join('|')
        : '',
    [snapshot],
  );
  const projectHasDrafts = auxiliaryDirty || importingImages || drafts.length > 0;
  const projectHasConflicts = drafts.some((draft) => !!draft.conflict);
  useEffect(() => {
    if (!snapshot) return;
    void desktopHost()
      ?.reportProjectState?.({
        title: snapshot.title,
        dirty: projectHasDrafts,
        saving: state.saving || state.recovering,
        attention: state.canRetry || state.recoveryRequired || !!state.error || projectHasConflicts,
        activity:
          pageActivity.activeTaskCount > 0 ||
          liveDrawing?.status === 'drawing' ||
          liveDrawing?.status === 'finishing',
        revision: documentRevision,
      })
      .catch(() => {});
  }, [
    snapshot,
    projectHasDrafts,
    state.saving,
    state.recovering,
    state.canRetry,
    state.recoveryRequired,
    state.error,
    documentRevision,
    projectHasConflicts,
    pageActivity.activeTaskCount,
    liveDrawing?.status,
  ]);
  useEffect(
    () =>
      desktopHost()?.onCloseDocument?.(() => {
        const action = resolveWorkspaceDocumentClose(filePreviewPath);
        if (action) closeFilePreview(action.path);
      }),
    [filePreviewPath, closeFilePreview],
  );
  const conflict = selectedPageId ? state.drafts[selectedPageId]?.conflict : undefined;
  const conflictDetails = conflictReviewPageId
    ? client.conflictDetails(conflictReviewPageId)
    : null;
  const pageReadonly = !snapshot?.writable || !!selectedView?.versionId;
  const sourceEditBlocked = pageReadonly || previewActive || timelineDirty || paintActive;
  const readonly = cutMode || sourceEditBlocked;
  const showOccurrenceNotes = () => {
    if (!selectedPresentationId || !selectedView || readonly) return;
    const item = project?.presentations
      .find((presentation) => presentation.id === selectedPresentationId)
      ?.items.find(
        (item) =>
          presentationOccurrenceId(selectedPresentationId, item.id, selectedView.pageId) ===
          selectedView.occurrenceId,
      );
    if (!item) return showProjectEditor();
    openProjectOrganization();
    setOccurrenceNotesRequest({ presentationId: selectedPresentationId, itemId: item.id });
  };
  const paintLabel = locale.startsWith('zh')
    ? '\u7ed8\u753b\u5de5\u4f5c\u533a'
    : 'Painting workspace';
  const openPaint = async (expected?: CanvasHandoffScope, markupId?: string, propagate = false) => {
    if (
      !page ||
      readonly ||
      paintScopeLocked.current ||
      !snapshot ||
      workspaceView !== 'edit' ||
      filePreviewPath ||
      closeTasks.isClosing()
    )
      return;
    paintScopeLocked.current = true;
    const finishTask = closeTasks.begin();
    let mounted = false;
    const pageId = page.pageId;
    setPaintLaunching(true);
    setPaintFailure(undefined);
    try {
      await client.flushAll();
      const current = client.getState();
      if (current.canRetry || current.recoveryRequired || current.drafts[pageId])
        throw new Error(
          locale.startsWith('zh')
            ? '\u8bf7\u5148\u4fdd\u5b58\u5f53\u524d\u9875\u3002'
            : 'Save pending slide edits before opening painting.',
        );
      if (expected) {
        const savedPage = current.snapshot?.pages.find((item) => item.pageId === pageId);
        if (
          !savedPage ||
          !current.snapshot ||
          !sameCanvasHandoffScope(expected, {
            deckId: current.snapshot.deckId,
            pageId,
            pageRevision: savedPage.pageRevision,
            renderRevision: savedPage.renderRevision,
          })
        )
          throw new Error(
            locale.startsWith('zh')
              ? '\u9875\u9762\u5df2\u66f4\u65b0\uff0c\u8bf7\u5237\u65b0\u7ed8\u753b\u76ee\u6807\u3002'
              : 'The slide changed. Refresh the painting target.',
          );
      }
      const { artwork, pageRevision } = await backend.rasterArt(pageId);
      let nativePage = client.getState().snapshot?.pages.find((item) => item.pageId === pageId);
      if (!expected && nativePage?.pageRevision !== pageRevision) {
        await client.refresh();
        nativePage = client.getState().snapshot?.pages.find((item) => item.pageId === pageId);
      }
      if (
        !nativePage ||
        nativePage.pageRevision !== pageRevision ||
        (expected &&
          (expected.pageRevision !== pageRevision ||
            expected.renderRevision !== nativePage.renderRevision))
      )
        throw new Error(
          locale.startsWith('zh')
            ? '\u9875\u9762\u5df2\u66f4\u65b0\uff0c\u8bf7\u91cd\u65b0\u6253\u5f00\u753b\u677f\u3002'
            : 'The slide changed. Open painting again.',
        );
      const guide =
        markupId && expected
          ? selectPaintMarkup(nativePage.metadata.reviewAnnotations ?? [], expected, markupId)
          : undefined;
      if (markupId && !guide)
        throw new Error(
          locale.startsWith('zh')
            ? '\u6279\u6ce8\u5df2\u53d8\u5316\uff0c\u8bf7\u91cd\u65b0\u9009\u62e9\u3002'
            : 'The markup changed. Select it again.',
        );
      const reference = await capturePaintReference(
        nativePage,
        snapshot.size,
        theme,
        artwork?.elementId,
        guide?.marks,
        guide?.selected.id,
      );
      const livePage = client.getState().snapshot?.pages.find((item) => item.pageId === pageId);
      if (
        guide &&
        (!livePage ||
          livePage.pageRevision !== nativePage.pageRevision ||
          livePage.renderRevision !== nativePage.renderRevision ||
          JSON.stringify(livePage.metadata.reviewAnnotations) !==
            JSON.stringify(nativePage.metadata.reviewAnnotations))
      )
        throw new Error(
          locale.startsWith('zh')
            ? '\u9875\u9762\u5df2\u66f4\u65b0\uff0c\u8bf7\u91cd\u65b0\u6253\u5f00\u753b\u677f\u3002'
            : 'The slide changed. Open painting again.',
        );
      if (
        currentPageIdRef.current !== pageId ||
        client.getState().snapshot?.deckId !== snapshot.deckId
      )
        return;
      paintPageRef.current = nativePage;
      closeTasks.awaitRender();
      setPaintSession({
        deckId: snapshot.deckId,
        pageId,
        pageRevision,
        artwork,
        reference,
        size: snapshot.size,
        markupNote: guide?.selected.note,
      });
      setInsertionTool(null);
      setAutoEditId(null);
      mounted = true;
    } catch (error) {
      setPaintFailure(error instanceof Error ? error.message : String(error));
      if (propagate) throw error;
    } finally {
      if (!mounted) paintScopeLocked.current = false;
      setPaintLaunching(false);
      finishTask();
    }
  };
  const savePaint = async (
    session: PaintSession,
    target: PaintSaveTarget,
    png: ArrayBuffer,
    psd: ArrayBuffer,
    requestId: string,
  ): Promise<PaintSaveTarget> => {
    if (client.getState().snapshot?.deckId !== session.deckId)
      throw new PptdClientError(
        'REVISION_CONFLICT',
        locale.startsWith('zh')
          ? '\u9875\u9762\u5df2\u5207\u6362\u3002'
          : 'The current slide changed.',
        409,
      );
    return closeTasks.run(async () => {
      const result = await backend.saveRasterArt({
        pageId: session.pageId,
        pageRevision: target.pageRevision,
        elementId: target.elementId,
        requestId,
        originClientId: client.clientId,
        png: encodePaintBytes(png),
        psd: encodePaintBytes(psd),
      });
      try {
        await client.recordExternalCommit(result);
      } catch (error) {
        // A durable save receipt is already known; a later refresh error cannot reject it.
        throw new Error(
          'Drawing was saved, but refreshing the Project failed. Retry this save to recover its receipt.',
          { cause: error },
        );
      }
      return {
        pageRevision: result.newRevisions.pages[session.pageId] ?? target.pageRevision,
        elementId: target.elementId ?? `paint-${requestId}`,
        operationId: result.operationId,
      };
    });
  };
  if (
    page &&
    (!timelineDirty ||
      (timelinePageRef.current?.pageId === page.pageId &&
        timelinePageRef.current?.occurrenceId === page.occurrenceId &&
        timelinePageRef.current?.versionId === page.versionId))
  )
    timelinePageRef.current = page;
  const authoringPage = paintSession
    ? (paintPageRef.current ?? page)
    : timelineDirty
      ? (timelinePageRef.current ?? page)
      : page;
  const markupScope =
    authoringPage && snapshot && !authoringPage.versionId && !selectedPresentationId
      ? {
          deckId: snapshot.deckId,
          pageId: authoringPage.pageId,
          pageRevision: authoringPage.pageRevision,
          renderRevision: authoringPage.renderRevision,
          pageLabel: authoringPage.shortCode ?? undefined,
        }
      : undefined;
  const markupLabel = locale === 'zh-CN' ? '\u5e7b\u706f\u6279\u6ce8' : 'Slide markup';
  const currentMarks = authoringPage?.metadata.reviewAnnotations ?? [];
  const markupDraft = markupScope ? markupDrafts[markupScope.pageId] : undefined;
  const markupPaths = markupDraft ? annotationPaths(markupDraft) : [];
  const markupStrokeFull =
    markupPaths.length >= MAX_ANNOTATION_PATHS ||
    markupPaths.reduce((n, path) => n + path.length, 0) > MAX_ANNOTATION_POINTS - 3;
  const markupAttachable =
    selectedIds.length === 1 &&
    authoringPage?.data.elements.some((item) => item.elementId === selectedIds[0])
      ? selectedIds[0]
      : undefined;
  const activeMark =
    currentMarks.find((item) => item.id === selectedMark)?.id ?? currentMarks.at(-1)?.id;
  const handoffMark = markupScope
    ? currentMarks.find((mark) => mark.id === activeMark && markIsCurrent(mark, markupScope))
    : undefined;
  const setMarkupDraft = (draft?: SlideReviewAnnotation) => {
    if (!markupScope) return;
    setMarkupDrafts((before) => {
      const next = { ...before };
      if (draft) next[markupScope.pageId] = draft;
      else delete next[markupScope.pageId];
      return next;
    });
  };
  const drawMarkup = (points: MarkupPoint[]) => {
    if (!markupScope || readonly) return;
    const { pageId, pageRevision, renderRevision } = markupScope;
    setMarkupDrafts((before) => {
      const draft = before[pageId];
      if (draft && !markIsCurrent(draft, markupScope)) return before;
      const existing = draft ? annotationPaths(draft) : [];
      const remaining = MAX_ANNOTATION_POINTS - existing.reduce((n, path) => n + path.length, 0);
      if (existing.length >= MAX_ANNOTATION_PATHS || remaining < 3) return before;
      const stroke: [number, number][] = Array.from(
        { length: Math.min(remaining, points.length) },
        (_, i) => {
          const length = Math.min(remaining, points.length);
          const [x, y] = points[Math.round((i * (points.length - 1)) / (length - 1))];
          return [x, y];
        },
      );
      return {
        ...before,
        [pageId]: draft
          ? { ...draft, strokes: [...(draft.strokes ?? []), stroke] }
          : { id: crypto.randomUUID(), points: stroke, note: '', pageRevision, renderRevision },
      };
    });
  };
  const persistMarkup = async (
    update: (marks: SlideReviewAnnotation[]) => SlideReviewAnnotation[],
  ) => {
    if (!markupScope || readonly) return;
    const current = client.getState().snapshot;
    const target = current?.pages.find((item) => item.pageId === markupScope.pageId);
    if (!current || !target || current.deckId !== markupScope.deckId)
      throw new Error('The target slide is no longer available.');
    await client.apply(
      [
        {
          op: 'metadata.patch',
          pageId: target.pageId,
          set: { reviewAnnotations: update(target.metadata.reviewAnnotations ?? []) },
        },
      ],
      { pages: { [target.pageId]: target.pageRevision }, metadata: current.metadataRevision },
    );
  };
  const busy = state.saving || exporting || importingImages || historyBusy;
  const outputBusy =
    exporting || importingImages || historyBusy || (state.saving && !client.isSavingPage());
  const historyCommandBlocked =
    outputBusy ||
    paintActive ||
    markupDirty ||
    !!cutDraft ||
    state.canRetry ||
    state.recoveryRequired;
  const drawingHandoffScope =
    markupScope &&
    !readonly &&
    !busy &&
    !auxiliaryDirty &&
    !filePreviewPath &&
    !markupDraft &&
    !state.saving &&
    !state.drafts[markupScope.pageId]
      ? {
          ...markupScope,
          referenceElementIds: selectedElements.map(({ elementId }) => elementId),
          referenceAnnotationId: handoffMark?.id,
        }
      : undefined;
  const archiveBlocked = state.canRetry || state.recoveryRequired || auxiliaryDirty || historyBusy;
  const presentationBlocked =
    state.canRetry ||
    state.recoveryRequired ||
    auxiliaryDirty ||
    historyBusy ||
    presentationLoading ||
    !!presentationError ||
    emptyPresentation ||
    !outputSequence;
  const nextPage = pageIndex >= 0 ? viewPages[pageIndex + 1] : undefined;
  const presentationSelection = playbackPage ?? page;
  const presentationPageKey = `${presentationSelection?.pageId ?? ''}:${presentationSelection?.occurrenceId ?? ''}:${presentationSelection?.versionId ?? ''}`;
  useLayoutEffect(() => {
    if (pendingPresentationPage.current === presentationPageKey)
      pendingPresentationPage.current = null;
  }, [presentationPageKey]);
  const historyPage = snapshot?.pages.find((item) => item.pageId === selectedPageId);
  const currentPageIdRef = useRef(selectedPageId);
  currentPageIdRef.current = selectedPageId;
  const pendingCopyRef = useRef<Promise<void> | null>(null);

  useDocumentTitle(snapshot ? `${snapshot.title} · HUANDENG Editor` : 'HUANDENG Editor');

  const run = useCallback(
    async (task: () => Promise<unknown>) => {
      setUiError(null);
      try {
        await closeTasks.run(task);
      } catch (error) {
        setUiError(error instanceof Error ? error.message : String(error));
      }
    },
    [closeTasks],
  );

  const saveProjectCheckpoint = async () => {
    if (historyMutation.current || textComposing) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && editorKeyboardScope(focused) === 'input') focused.blur();
    setCheckpointNotice(null);
    onHistoryBusyChange(true);
    try {
      await run(async () => {
        if (auxiliaryDirtyRef.current || paintScopeLocked.current) {
          setPendingDraftsOpen(true);
          throw new Error(t('Finish the open slide drafts before saving a project checkpoint.'));
        }
        // Inline text can finish on the next frame after leaving its input.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        if (auxiliaryDirtyRef.current || paintScopeLocked.current)
          throw new Error(t('Finish the open slide drafts before saving a project checkpoint.'));
        const current = await client.checkpointSnapshot();
        if (auxiliaryDirtyRef.current || paintScopeLocked.current)
          throw new Error(t('Finish the open slide drafts before saving a project checkpoint.'));
        const result = await backend.recordProjectCheckpoints({
          requestId: crypto.randomUUID(),
          deckId: current.deckId,
          epoch: current.epoch,
          label: t('Project checkpoint {time}', {
            time: new Date().toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'medium' }),
          }),
          actor: `huandeng-ui:${client.clientId}`,
          expected: {
            manifest: current.manifestRevision,
            metadata: current.metadataRevision,
            pages: Object.fromEntries(
              current.pages.map((item) => [item.pageId, item.renderRevision]),
            ),
          },
        });
        if (result.saved.length) setCheckpointRefresh((value) => value + 1);
        const message =
          t('Checkpoint: {saved} saved, {unchanged} unchanged', {
            saved: result.saved.length,
            unchanged: result.unchanged,
          }) +
          (result.baselines ? t(' ({count} first checkpoints)', { count: result.baselines }) : '');
        setCheckpointNotice(message);
        if (result.failed.length)
          setUiError(
            `${message}. ${t('Could not checkpoint {count} slides', { count: result.failed.length })}: ${result.failed
              .map((failure) => `${failure.shortCode ?? failure.pageId}: ${t(failure.message)}`)
              .join('; ')}`,
          );
      });
    } finally {
      onHistoryBusyChange(false);
    }
  };

  const refreshInProgress = useRef(false);
  const [refreshingView, setRefreshingView] = useState(false);
  const refreshView = useCallback(
    async (propagate = false) => {
      if (
        refreshInProgress.current ||
        client.getState().saving ||
        historyMutation.current ||
        paintScopeLocked.current ||
        textComposing ||
        presenting ||
        exporting
      ) {
        if (propagate) throw new Error('Refresh View is blocked by an active operation.');
        return;
      }
      refreshInProgress.current = true;
      setRefreshingView(true);
      try {
        await (propagate ? closeTasks.run.bind(closeTasks) : run)(async () => {
          await client.refresh();
          await backend.refreshResources();
        });
      } finally {
        refreshInProgress.current = false;
        setRefreshingView(false);
      }
    },
    [backend, client, run, closeTasks, textComposing, presenting, exporting],
  );

  const switchWorkspaceView = useCallback(
    (view: WorkspaceView) => {
      if (view === workspaceView || paintScopeLocked.current) return false;
      if (historyMutation.current) {
        setUiError('A page version operation is running. Wait before switching.');
        return false;
      }
      if (
        workspaceViewSwitchBlocked(
          view === 'sections' ? storyDirty || chartDirty || timelineDirty : auxiliaryDirty,
          textComposing,
        )
      ) {
        setUiError(
          'Save or discard panel drafts and finish text composition before switching views.',
        );
        return false;
      }
      setInsertionTool(null);
      setAutoEditId(null);
      setPreviewActive(false);
      setPreviewResetKey((key) => key + 1);
      setWorkspaceView(view);
      return true;
    },
    [workspaceView, auxiliaryDirty, textComposing, storyDirty, chartDirty, timelineDirty],
  );

  const onNotesChange = (value: string) => {
    if (page && !readonly && !selectedPresentationId) client.setNotes(page.pageId, value);
  };
  const onNotesComposition = (value: boolean) => {
    setTextComposing(value);
    if (page) client.setComposing(page.pageId, value);
  };

  const selectPage = useCallback(
    (id: string, occurrenceId?: string, focusTarget?: 'canvas' | 'thumbnails') => {
      if (paintScopeLocked.current) return;
      if (historyMutation.current || textComposing) {
        setUiError(
          textComposing
            ? 'Finish text composition before switching views.'
            : 'A page version operation is running. Wait before switching.',
        );
        return;
      }
      if (timelineDirty) {
        setUiError('动画还有未保存的修改，请在时间线中重试保存或还原后再切换页面。');
        return;
      }
      const scope = focusTarget ?? editorKeyboardScope(document.activeElement);
      pageFocusRef.current =
        scope === 'canvas' || scope === 'thumbnails' ? { pageId: id, occurrenceId, scope } : null;
      setFilePreviewPath(null);
      setSelectedIds([]);
      setInsertionTool(null);
      setAutoEditId(null);
      setSearchParams(
        () => {
          const next = new URLSearchParams(window.location.search);
          next.set('page', id);
          if (occurrenceId) next.set('occurrence', occurrenceId);
          else next.delete('occurrence');
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams, timelineDirty, textComposing, setFilePreviewPath],
  );

  useLayoutEffect(() => {
    if (presenting) {
      // F5 changes the selected Slide through the router. Its delayed canvas focus must
      // not take focus back from the presenter after the presentation has mounted.
      pageFocusRef.current = null;
      return;
    }
    const intent = pageFocusRef.current;
    // An older router transition must not consume a newer keyboard navigation's focus intent.
    if (
      !intent ||
      intent.pageId !== selectedPageId ||
      intent.occurrenceId !== selectedView?.occurrenceId
    )
      return;
    pageFocusRef.current = null;
    if (intent.scope === 'canvas') {
      if (editingWorkspace) focusEditorCanvas();
    } else
      document
        .querySelector<HTMLElement>(
          `[data-hd-thumbnail-key="${CSS.escape(selectedView?.occurrenceId ?? selectedPageId ?? '')}"]`,
        )
        ?.focus({ preventScroll: true });
  }, [selectedPageId, selectedView?.occurrenceId, presenting, editingWorkspace]);

  useLayoutEffect(() => {
    if (presenting) {
      presenterReturnFocus.current = document.activeElement as HTMLElement;
      document.querySelector<HTMLElement>('[data-hd-presenter]')?.focus({ preventScroll: true });
    } else if (presenterReturnFocus.current) {
      const target = presenterReturnFocus.current;
      presenterReturnFocus.current = null;
      if (target.isConnected) target.focus({ preventScroll: true });
      else focusEditorCanvas();
    }
  }, [presenting]);

  const selectPresentation = useCallback(
    (id: string | null) => {
      if (paintScopeLocked.current) return;
      if (historyMutation.current || textComposing) {
        setUiError(
          textComposing
            ? 'Finish text composition before switching views.'
            : 'A page version operation is running. Wait before switching.',
        );
        return;
      }
      if (new URLSearchParams(window.location.search).get('presentation') === id) return;
      if (timelineDirty) {
        setUiError('请先保存或还原时间线中的修改，再切换演讲。');
        return;
      }
      setFilePreviewPath(null);
      setSelectedIds([]);
      setInsertionTool(null);
      setAutoEditId(null);
      closePresentation();
      setPresentationError(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (id) next.set('presentation', id);
          else next.delete('presentation');
          next.delete('page');
          next.delete('occurrence');
          return next;
        },
        { replace: true },
      );
    },
    [closePresentation, setSearchParams, timelineDirty, textComposing, setFilePreviewPath],
  );

  const selectMainPage = useCallback(
    (id: string) => {
      if (paintScopeLocked.current) return;
      if (historyMutation.current || textComposing) {
        setUiError(
          textComposing
            ? 'Finish text composition before switching views.'
            : 'A page version operation is running. Wait before switching.',
        );
        return;
      }
      if (timelineDirty) {
        setUiError('请先保存或还原时间线中的修改，再切换页面。');
        return;
      }
      setFilePreviewPath(null);
      setSelectedIds([]);
      setInsertionTool(null);
      setAutoEditId(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('presentation');
          next.delete('occurrence');
          next.set('page', id);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams, timelineDirty, textComposing, setFilePreviewPath],
  );

  const selectOccurrence = useCallback(
    (presentationId: string | null, pageId: string, occurrenceId: string) => {
      if (paintScopeLocked.current) return;
      if (historyMutation.current || textComposing) {
        setUiError(
          textComposing
            ? 'Finish text composition before switching views.'
            : 'A page version operation is running. Wait before switching.',
        );
        return;
      }
      if (timelineDirty) {
        setUiError('请先保存或还原时间线中的修改，再切换引用。');
        return;
      }
      setFilePreviewPath(null);
      setSelectedIds([]);
      setInsertionTool(null);
      setAutoEditId(null);
      setPresentationError(null);
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current);
          if (presentationId) next.set('presentation', presentationId);
          else next.delete('presentation');
          next.set('page', pageId);
          next.set('occurrence', occurrenceId);
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams, timelineDirty, textComposing, setFilePreviewPath],
  );

  const postureBlocked = () => {
    if (
      paintScopeLocked.current ||
      historyMutation.current ||
      workspaceViewSwitchBlocked(auxiliaryDirty, textComposing)
    ) {
      setUiError(
        'Save or discard panel drafts and finish text composition before switching views.',
      );
      return true;
    }
    return false;
  };
  const changePosture = (next: 'pages' | 'cut') => {
    if (posture === next) {
      if (next === 'pages' && workspaceView !== 'edit') switchWorkspaceView('edit');
      return;
    }
    if (postureBlocked()) return;
    setFilePreviewPath(null);
    setWorkspaceView('edit');
    setInsertionTool(null);
    setAutoEditId(null);
    setSelectedIds([]);
    setPreviewActive(false);
    setPreviewResetKey((key) => key + 1);
    setPosture(next);
    if (next === 'cut' && cutReturn) {
      if (cutReturn.occurrenceId)
        selectOccurrence(cutReturn.presentationId, cutReturn.pageId, cutReturn.occurrenceId);
      else selectMainPage(cutReturn.pageId);
      setCutReturn(null);
    }
  };
  const editCutOriginal = () => {
    if (postureBlocked() || !selectedView) return;
    setCutReturn({
      presentationId: selectedPresentationId,
      pageId: selectedView.pageId,
      occurrenceId: selectedView.occurrenceId,
    });
    changePosture('pages');
    pageFocusRef.current = { pageId: selectedView.pageId, scope: 'canvas' };
    selectMainPage(selectedView.pageId);
  };

  const openSections = (sectionId?: string) => {
    if (workspaceView !== 'sections' && !switchWorkspaceView('sections')) return;
    setFilePreviewPath(null);
    setSectionEditorRequest({ key: Date.now(), sectionId });
  };
  const openHistory = (id: string | null, occurrenceId?: string) => {
    if (!id || historyMutation.current || auxiliaryDirty || textComposing) return;
    if (workspaceView !== 'history' && !switchWorkspaceView('history')) return;
    selectPage(
      id,
      occurrenceId ?? (id === selectedPageId ? selectedView?.occurrenceId : undefined),
    );
  };
  const renderPageHistory = (inDialog = false) =>
    historyPage ? (
      <PageHistoryWorkspace
        key={`${historyPage.pageId}:${selectedView?.occurrenceId ?? ''}:${selectedView?.versionId ?? ''}`}
        page={historyPage}
        backend={backend}
        theme={theme}
        disabled={
          sourceEditBlocked || busy || auxiliaryDirty || state.canRetry || state.recoveryRequired
        }
        projectReadonly={!snapshot?.writable}
        pinned={!!selectedView?.versionId}
        initialVersionId={selectedView?.versionId ?? undefined}
        inDialog={inDialog}
        checkpointRefresh={checkpointRefresh}
        onBack={() => switchWorkspaceView('edit')}
        onBusyChange={onHistoryBusyChange}
        onCompositionChange={setTextComposing}
        onRecord={async (label) => {
          const current = await client.checkpointSnapshot();
          const currentPage = current?.pages.find((item) => item.pageId === historyPage.pageId);
          if (!current || !currentPage) throw new Error('页面已改变，请重新打开版本窗口。');
          await backend.recordPageVersion({
            pageId: currentPage.pageId,
            requestId: crypto.randomUUID(),
            label,
            expectedPageRevision: currentPage.pageRevision,
            expectedMetadataRevision: current.metadataRevision,
            actor: `huandeng-ui:${client.clientId}`,
          });
        }}
        onRestore={async (versionId) => {
          await client.flushAll();
          const current = client.getState().snapshot;
          const currentPage = current?.pages.find((item) => item.pageId === historyPage.pageId);
          if (!current || !currentPage) throw new Error('页面状态已改变，请重新打开历史版本。');
          await client.apply(
            [{ op: 'page.version.restore', pageId: currentPage.pageId, versionId }],
            {
              pages: { [currentPage.pageId]: currentPage.pageRevision },
              metadata: current.metadataRevision,
            },
          );
        }}
      />
    ) : (
      <p className="p-8 text-sm text-muted-foreground">
        {t('Select a Slide to view its history.')}
      </p>
    );

  const insertLibraryAsset = useCallback(
    async (
      asset: AssetLibraryItem,
      dimensions: { width: number; height: number },
      point?: { x: number; y: number },
    ) => {
      if (!page || !snapshot || readonly || busy) throw new Error('请先选择可编辑的主页面。');
      if (
        asset.kind !== 'image' ||
        asset.status !== 'available' ||
        dimensions.width <= 0 ||
        dimensions.height <= 0
      )
        throw new Error('Choose an available image to place.');
      const targetId = page.pageId;
      const ratio = Math.min(
        (snapshot.size[0] * 0.7) / dimensions.width,
        (snapshot.size[1] * 0.7) / dimensions.height,
        1,
      );
      const width = dimensions.width * ratio,
        height = dimensions.height * ratio;
      const element: PptdElement = {
        elementId: `image-${crypto.randomUUID()}`,
        elementType: 'image',
        src: asset.path,
        sourceName: asset.displayName,
        bounds: [
          Math.max(
            0,
            Math.min(snapshot.size[0] - width, (point?.x ?? snapshot.size[0] / 2) - width / 2),
          ),
          Math.max(
            0,
            Math.min(snapshot.size[1] - height, (point?.y ?? snapshot.size[1] / 2) - height / 2),
          ),
          width,
          height,
        ],
        fit: { mode: 'contain' },
      };
      await closeTasks.run(() => client.apply([{ op: 'element.add', pageId: targetId, element }]));
      if (currentPageIdRef.current === targetId) setSelectedIds([element.elementId]);
    },
    [busy, client, closeTasks, page, readonly, snapshot],
  );

  const loadAssets = useCallback(
    (options: AssetLibraryOptions) => backend.assets(options),
    [backend],
  );

  useEffect(() => {
    if (!selectedPresentationId || !snapshot) {
      setPresentationView(null);
      setPresentationLoading(false);
      setPresentationError(null);
      return;
    }
    let active = true;
    setPresentationLoading(true);
    void backend
      .presentation(selectedPresentationId)
      .then((result) => {
        if (active) {
          setPresentationView(result);
          setPresentationError(null);
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setPresentationView(null);
          setPresentationError(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (active) setPresentationLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backend, selectedPresentationId, snapshot]);

  useEffect(() => {
    if (!page) return;
    setSelectedIds((ids) => {
      const next = ids.filter((id) =>
        page.data.elements.some((element) => element.elementId === id),
      );
      return next.length === ids.length ? ids : next;
    });
  }, [page]);

  const selectionSequence = useRef(0);
  useEffect(() => {
    if (!snapshot) return;
    const publish = () => {
      void backend
        .selection(
          selectedPageId,
          selectedIds,
          client.clientId,
          selectedPresentationId && selectedView
            ? {
                presentationId: selectedPresentationId,
                occurrenceId: selectedView.occurrenceId,
                versionId: selectedView.versionId,
              }
            : undefined,
          {
            sequence: ++selectionSequence.current,
            foreground: document.visibilityState === 'visible' && document.hasFocus(),
          },
        )
        .catch(() => {});
    };
    publish();
    const heartbeat = window.setInterval(publish, 10000);
    window.addEventListener('focus', publish);
    window.addEventListener('blur', publish);
    document.addEventListener('visibilitychange', publish);
    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('focus', publish);
      window.removeEventListener('blur', publish);
      document.removeEventListener('visibilitychange', publish);
    };
  }, [
    backend,
    client.clientId,
    selectedPageId,
    selectedIds,
    snapshot,
    selectedPresentationId,
    selectedView,
  ]);

  useEffect(
    () => () => {
      void backend
        .selection(null, [], client.clientId, undefined, {
          sequence: ++selectionSequence.current,
          foreground: false,
        })
        .catch(() => {});
    },
    [backend, client.clientId],
  );

  const apply = useCallback(
    (operations: PptdOperation[]) =>
      run(async () => {
        const removal =
          operations.length === 1 && operations[0].op === 'page.remove'
            ? operations[0].pageId
            : null;
        const before = client.getState().snapshot;
        const nextSelection =
          removal && before
            ? selectionAfterPageRemoval(before.pages, removal, selectedPageId)
            : undefined;
        const result = await client.apply(operations);
        if (result.createdPages[0]) selectMainPage(result.createdPages[0].pageId);
        else if (nextSelection !== undefined) {
          if (nextSelection) selectMainPage(nextSelection);
          else
            setSearchParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.delete('page');
                next.delete('occurrence');
                return next;
              },
              { replace: true },
            );
        }
      }),
    [client, run, selectMainPage, selectedPageId, setSearchParams],
  );

  const insertAtBoundary = useCallback(
    (boundary: SlideInsertionBoundary) => {
      if (readonly || busy || selectedPresentationId) return;
      void run(async () => {
        await client.flushAll();
        const current = client.getState().snapshot;
        if (!current || insertionBoundaryIndex(current.pages, boundary) === null)
          throw new Error('Slide order changed. Choose the insertion point again.');
        const result = await client.apply(
          [
            {
              op: 'page.add',
              afterPageId: boundary.afterPageId,
              page: { pageType: 'content', elements: [], notes: '' },
            },
          ],
          { manifest: current.manifestRevision, metadata: current.metadataRevision },
        );
        if (result.createdPages[0]) selectMainPage(result.createdPages[0].pageId);
      });
    },
    [busy, client, readonly, run, selectedPresentationId, selectMainPage],
  );

  const moveAtBoundary = useCallback(
    (pageId: string, boundary: SlideInsertionBoundary) => {
      if (readonly || busy || selectedPresentationId) return;
      void run(async () => {
        await client.flushAll();
        const current = client.getState().snapshot;
        if (!current) return;
        const placement = slideMoveAfterBoundary(current.pages, pageId, boundary);
        if (!placement) return;
        await client.apply([{ op: 'page.move', pageId, afterPageId: placement.afterPageId }], {
          manifest: current.manifestRevision,
          metadata: current.metadataRevision,
        });
        selectMainPage(pageId);
      });
    },
    [busy, client, readonly, run, selectedPresentationId, selectMainPage],
  );

  const removeElements = useCallback(() => {
    if (!page || !selectedIds.length) return;
    void run(async () => {
      const ordered = selectionRemovalIds(page.data.elements, selectedIds);
      await client.apply(
        ordered.map((elementId) => ({ op: 'element.remove', pageId: page.pageId, elementId })),
      );
      if (currentPageIdRef.current === page.pageId) {
        setSelectedIds([]);
        requestAnimationFrame(() => focusEditorCanvas());
      }
    });
  }, [client, page, run, selectedIds]);

  const copyElements = useCallback(
    (mode: 'rich' | 'json' | 'cut' = 'rich', propagate = false) => {
      if (!page || !snapshot || !selectedIds.length) {
        if (propagate) return Promise.reject(new Error('Select objects before copying.'));
        setUiError('请先选中需要复制的对象。');
        return;
      }
      const previous = pendingCopyRef.current;
      const task = (propagate ? closeTasks.run.bind(closeTasks) : run)(async () => {
        // Serialize successive copies and make an immediate Ctrl+V await the latest write.
        if (previous) await previous.catch(() => {});
        if (mode === 'cut') await client.flushAll();
        const source = page.versionId ? page : client.page(page.pageId);
        if (!source) throw new Error('所选对象已不可用，请重新选择。');
        const ids = new Set(expandGroupIds(source.data.elements, selectedIds));
        const animation = knownTimeline(source.data);
        const json = JSON.stringify({
          kind: 'huandeng-elements',
          deckId: snapshot.deckId,
          elements: source.data.elements.filter((element) => ids.has(element.elementId)),
          selectedIds,
          ...(animation ? { timeline: selectedTimelineTargets(animation, ids) } : {}),
        });
        const png =
          mode === 'json'
            ? undefined
            : await renderSelectionPng(source.pageId, source.data.elements, ids, snapshot.size);
        await writeRichSelection(json, png);
        if (mode !== 'cut') return;
        await client.apply(
          selectionRemovalIds(source.data.elements, selectedIds).map((elementId) => ({
            op: 'element.remove',
            pageId: source.pageId,
            elementId,
          })),
          { pages: { [source.pageId]: source.pageRevision } },
        );
        if (currentPageIdRef.current === source.pageId) {
          setSelectedIds([]);
          requestAnimationFrame(() => focusEditorCanvas());
        }
      });
      pendingCopyRef.current = task;
      void task
        .finally(() => {
          if (pendingCopyRef.current === task) pendingCopyRef.current = null;
        })
        .catch(() => {});
      return task;
    },
    [client, closeTasks, page, run, selectedIds, snapshot],
  );

  const patchElement = useCallback(
    (elementId: string, fields: Record<string, unknown>, autosave = true) => {
      if (!selectedPageId) return;
      const current = client.page(selectedPageId);
      const element = current?.data.elements.find((item) => item.elementId === elementId);
      if (!current || !element) return;
      try {
        if (element.elementType === 'group' && (fields.bounds || fields.rotation !== undefined)) {
          for (const patch of transformGroup(current.data.elements, elementId, fields))
            client.patchElement(selectedPageId, patch.elementId, patch.fields, autosave);
          const other = Object.fromEntries(
            Object.entries(fields).filter(([key]) => !['bounds', 'rotation'].includes(key)),
          );
          if (Object.keys(other).length)
            client.patchElement(selectedPageId, elementId, other, autosave);
        } else
          client.patchElement(
            selectedPageId,
            elementId,
            textPropertyPatch(element, fields),
            autosave,
          );
      } catch (error) {
        setUiError(error instanceof Error ? error.message : String(error));
      }
    },
    [client, selectedPageId],
  );

  const groupSelection = useCallback(
    (ungroup = false) => {
      if (!page) return;
      void run(async () => {
        if (ungroup) {
          const groups = selectedElements.filter((item) => item.elementType === 'group');
          const groupIds = new Set(groups.map((item) => item.elementId));
          const groupAnimation = knownTimeline(page.data);
          if (groupAnimation && timelineTargetIds(groupAnimation).some((id) => groupIds.has(id)))
            throw new Error(
              '此组合带有动画。请先移除组合本身的动画，再取消组合；成员自身的动画会保留。',
            );
          await client.apply(
            ungroupOperations(
              page.pageId,
              page.data.elements,
              groups.map((item) => item.elementId),
            ),
          );
          setSelectedIds(groups.flatMap(groupChildren));
        } else {
          const group = buildGroup(page.data.elements, selectedIds, `group-${crypto.randomUUID()}`);
          await client.apply([{ op: 'element.add', pageId: page.pageId, element: group }]);
          setSelectedIds([group.elementId]);
        }
      });
    },
    [client, page, run, selectedElements, selectedIds],
  );

  const importLocalVideo = useCallback(
    async (file: File) => {
      if (!page || !snapshot || readonly || busy) return;
      await run(async () => {
        setImportingImages(true);
        try {
          const asset = await backend.importVideo(file);
          const ratio = Math.min(
            (snapshot.size[0] * 0.7) / asset.width,
            (snapshot.size[1] * 0.7) / asset.height,
            1,
          );
          const width = asset.width * ratio;
          const height = asset.height * ratio;
          const element: PptdElement = {
            elementId: `video-${crypto.randomUUID()}`,
            elementType: 'video',
            src: asset.path,
            sourceName: asset.name,
            poster: { src: asset.poster.path, sourceName: asset.poster.name },
            bounds: [
              (snapshot.size[0] - width) / 2,
              (snapshot.size[1] - height) / 2,
              width,
              height,
            ],
            fit: { mode: 'contain' },
            playback: { muted: true, loop: false },
          };
          await client.apply([{ op: 'element.add', pageId: page.pageId, element }]);
          if (currentPageIdRef.current === page.pageId) {
            setSelectedIds([element.elementId]);
            setInspectorCollapsed(false);
            setInspectorTab('properties');
          }
        } finally {
          setImportingImages(false);
        }
      });
    },
    [backend, busy, client, page, readonly, run, snapshot],
  );

  const reviewLocalFigure = async (file: File) => {
    if (!page || !snapshot || readonly || busy || importingImages) return;
    const pageId = page.pageId;
    const saved = /\.cell\.json$/i.test(file.name);
    const controller = new AbortController();
    figureRecognition.current?.abort();
    figureRecognition.current = controller;
    const fallback: LocalFigureCandidate = {
      pageId,
      source: saved ? undefined : file,
      elements: [],
      textCount: 0,
      warnings: [],
      needsReview: true,
      previewBounds: [0, 0, ...snapshot.size],
    };
    if (!saved) setFigureCandidate({ ...fallback, recognizing: true });
    await run(async () => {
      setImportingImages(true);
      try {
        if (file.size > MAX_FIGURE_BYTES)
          throw new Error('Choose a local figure no larger than 8 MiB.');
        const raw = saved
          ? await file.text()
          : (await backend.recognizeLocalFigure(file, controller.signal)).raw;
        if (currentPageIdRef.current === pageId && figureRecognition.current === controller) {
          closeTasks.awaitRender();
          setFigureCandidate({
            ...readLocalFigure(raw, snapshot.size),
            pageId,
            source: saved ? undefined : file,
          });
        }
      } catch (error) {
        if (saved) throw error;
        if (currentPageIdRef.current === pageId && figureRecognition.current === controller) {
          closeTasks.awaitRender();
          setFigureCandidate({
            ...fallback,
            warnings: [
              controller.signal.aborted
                ? locale.startsWith('zh')
                  ? '识别已停止，可以插入原图。'
                  : 'Recognition stopped. You can insert the original.'
                : error instanceof Error
                  ? error.message
                  : String(error),
            ],
          });
        }
      } finally {
        setImportingImages(false);
      }
    });
  };

  const acceptLocalFigure = () => {
    const candidate = figureCandidate;
    if (!candidate?.elements.length || candidate.pageId !== page?.pageId || readonly || busy)
      return;
    setFigureCandidate(null);
    setInsertionTool(null);
    void run(async () => {
      await client.apply(
        candidate.elements.map((element) => ({
          op: 'element.add',
          pageId: candidate.pageId,
          element,
        })),
      );
      if (currentPageIdRef.current === candidate.pageId) {
        setSelectedIds(candidate.elements.map((element) => element.elementId));
        requestAnimationFrame(() => focusEditorCanvas());
      }
    });
  };

  const importImages = useCallback(
    async (files: File[], convertMp4 = false, propagate = false) => {
      if (!page || !snapshot || readonly || busy || !files.length) return;
      await (propagate ? closeTasks.run.bind(closeTasks) : run)(async () => {
        setImportingImages(true);
        try {
          const elements: PptdElement[] = [];
          for (const [index, file] of files.slice(0, 20).entries()) {
            const asset = convertMp4
              ? await backend.convertVideoToGif(file)
              : await backend.importImage(file);
            const ratio = Math.min(
              (snapshot.size[0] * 0.7) / asset.width,
              (snapshot.size[1] * 0.7) / asset.height,
              1,
            );
            const width = asset.width * ratio;
            const height = asset.height * ratio;
            elements.push({
              elementId: `image-${crypto.randomUUID()}`,
              elementType: 'image',
              src: asset.path,
              bounds: [
                (snapshot.size[0] - width) / 2 + index * 12,
                (snapshot.size[1] - height) / 2 + index * 12,
                width,
                height,
              ],
              fit: { mode: 'contain' },
              sourceName: asset.name,
            });
          }
          await client.apply(
            elements.map((element) => ({ op: 'element.add', pageId: page.pageId, element })),
          );
          if (currentPageIdRef.current === page.pageId)
            setSelectedIds(elements.map((element) => element.elementId));
        } finally {
          setImportingImages(false);
        }
      });
    },
    [backend, busy, client, closeTasks, page, readonly, run, snapshot],
  );

  const pasteFromClipboard = useCallback(
    async (pastedFiles: File[] = [], plainText = '', propagate = false) => {
      if (
        !page ||
        !snapshot ||
        readonly ||
        busy ||
        presenting ||
        !editingWorkspace ||
        filePreviewPath !== null
      ) {
        if (propagate) throw new Error('Open an editable slide canvas before pasting.');
        return;
      }
      await (propagate ? closeTasks.run.bind(closeTasks) : run)(async () => {
        // A rapid Ctrl+C / Ctrl+V on the same Editor must never read the previous clipboard.
        if (pendingCopyRef.current) await pendingCopyRef.current.catch(() => {});
        const rich = await readRichSelection();
        const raw = rich.json ?? plainText;
        let copied: {
          kind?: string;
          deckId?: string;
          elements?: PptdElement[];
          selectedIds?: string[];
          timeline?: PageAnimation;
        } | null = null;
        try {
          copied = JSON.parse(raw);
        } catch {
          // A normal external image has no HUANDENG metadata.
        }
        if (
          copied?.kind === 'huandeng-elements' &&
          copied.deckId === snapshot.deckId &&
          Array.isArray(copied.elements) &&
          Array.isArray(copied.selectedIds)
        ) {
          if (copied.timeline)
            validatePageAnimation(copied.timeline, { elements: copied.elements });
          await client.flushAll();
          if (currentPageIdRef.current !== page.pageId)
            throw new Error('The paste target changed.');
          const destination = client.page(page.pageId);
          if (!destination) throw new Error('目标页面已不可用。');
          const duplicated = duplicateElements(
            copied.elements,
            copied.selectedIds,
            () => `node-${crypto.randomUUID()}`,
          );
          const animation = copiedTimelineTracks(
            copied.timeline ?? null,
            knownTimeline(destination.data),
            duplicated.idMap,
            () => crypto.randomUUID(),
            20,
          );
          const operations: PptdOperation[] = duplicated.copies.map((element) => ({
            op: 'element.add',
            pageId: page.pageId,
            element,
          }));
          if (animation !== knownTimeline(destination.data))
            operations.push({ op: 'page.timeline.set', pageId: page.pageId, timeline: animation });
          await client.apply(operations, { pages: { [page.pageId]: destination.pageRevision } });
          setSelectedIds(duplicated.selectedIds);
          requestAnimationFrame(() => focusEditorCanvas(duplicated.selectedIds[0]));
          return;
        }
        // In another Project (or from RustDesk) only standard PNG can travel safely:
        // relative media paths inside HUANDENG JSON must never be reused there.
        const image = rich.image
          ? new File([rich.image], 'Clipboard.png', { type: 'image/png' })
          : null;
        const images = image ? [image] : pastedFiles;
        if (images.length) {
          if (currentPageIdRef.current !== page.pageId)
            throw new Error('The paste target changed.');
          await importImages(images, false, propagate);
          return;
        }
        if (copied?.kind === 'huandeng-elements')
          throw new Error('跨项目复制对象需要图片格式。请使用 Ctrl+C 重新复制后粘贴。');
        throw new Error('剪贴板里没有可粘贴的图片或 HUANDENG 对象。');
      });
    },
    [
      busy,
      client,
      closeTasks,
      editingWorkspace,
      filePreviewPath,
      importImages,
      page,
      presenting,
      readonly,
      run,
      snapshot,
    ],
  );

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (
        !page ||
        !snapshot ||
        readonly ||
        busy ||
        presenting ||
        !editingWorkspace ||
        filePreviewPath !== null ||
        event.defaultPrevented ||
        (event.target instanceof Element && event.target.closest('[data-hd-file-preview]')) ||
        !['canvas', 'layers', 'workspace'].includes(editorKeyboardScope(event.target))
      )
        return;
      const pastedFiles = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith('image/'),
      );
      const plainText = event.clipboardData?.getData('text/plain') ?? '';
      event.preventDefault();
      void pasteFromClipboard(pastedFiles, plainText);
    };
    window.addEventListener('paste', paste);
    return () => window.removeEventListener('paste', paste);
  }, [
    filePreviewPath,
    busy,
    page,
    presenting,
    readonly,
    snapshot,
    editingWorkspace,
    pasteFromClipboard,
  ]);

  const chooseTool = (tool: InsertionTool | null) => {
    setMarkupOpen(false);
    setInsertionTool(tool);
    setSelectedIds([]);
    setAutoEditId(null);
  };

  const eraseCanvasInk = (elementId: string) => {
    if (!page || readonly || busy || !canEraseCanvasInk(page, elementId)) return;
    void run(async () => {
      await client.apply([{ op: 'element.remove', pageId: page.pageId, elementId }]);
      if (currentPageIdRef.current === page.pageId) focusEditorCanvas();
    });
  };

  const placeElement = (element: PptdElement) => {
    if (!page || readonly || busy) return;
    const ink = element.inkStroke === true;
    if (!ink) setInsertionTool(null);
    const targetId = page.pageId;
    void run(async () => {
      await closeTasks.run(() => client.apply([{ op: 'element.add', pageId: targetId, element }]));
      if (!ink) setSelectedIds([element.elementId]);
      if (element.elementType === 'text') setAutoEditId(element.elementId);
      else
        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>('[data-hd-editor-canvas]')?.focus(),
        );
    });
  };

  const addStarterTitle = () => {
    if (!page || readonly || busy || selectedPresentationId) return;
    const targetId = page.pageId;
    void run(async () => {
      await client.flushAll();
      const current = client.getState().snapshot;
      const target = current?.pages.find((item) => item.pageId === targetId);
      if (!current?.writable || !target || target.data.elements.length) return;
      const element = createStarterTitle(
        current.size,
        `title-${crypto.randomUUID()}`,
        typeof theme.textStyles?.title?.fontFamily === 'string'
          ? theme.textStyles.title.fontFamily
          : undefined,
      );
      await client.apply(
        [
          { op: 'element.add', pageId: targetId, element },
          {
            op: 'metadata.patch',
            pageId: targetId,
            set: { [`elementRoles.${element.elementId}`]: 'title' },
          },
        ],
        { pages: { [targetId]: target.pageRevision }, metadata: current.metadataRevision },
      );
      if (currentPageIdRef.current !== targetId) return;
      setInsertionTool(null);
      setSelectedIds([element.elementId]);
      setAutoEditId(element.elementId);
    });
  };

  const arrange = (items: { elementId: string; bounds: [number, number, number, number] }[]) => {
    if (!page || readonly || busy || !items.length) return;
    const movedIds = new Set(
      expandGroupIds(
        page.data.elements,
        items.map((item) => item.elementId),
      ),
    );
    const originals = page.data.elements
      .filter((element) => movedIds.has(element.elementId))
      .map((element) => ({
        elementId: element.elementId,
        fields: { bounds: element.bounds, rotation: element.rotation },
      }));
    try {
      const source = client.page(page.pageId);
      if (!source) return;
      const patches = items.flatMap((item) => {
        const element = source.data.elements.find((entry) => entry.elementId === item.elementId);
        return element?.elementType === 'group'
          ? transformGroup(source.data.elements, item.elementId, { bounds: item.bounds })
          : [{ elementId: item.elementId, fields: { bounds: item.bounds } }];
      });
      client.beginInteraction(page.pageId);
      for (const patch of patches)
        client.patchElement(page.pageId, patch.elementId, patch.fields, false);
      void run(() => client.endInteraction(page.pageId));
    } catch (error) {
      client.cancelInteraction(page.pageId, originals);
      setUiError(error instanceof Error ? error.message : String(error));
    }
  };

  const align = (alignment: Alignment, reference: 'selection' | 'slide') => {
    if (!page || !snapshot) return;
    arrange(
      arrangeElementBounds(
        rootSelectedElements(page.data.elements, selectedIds),
        alignment,
        snapshot.size,
        reference,
      ),
    );
  };

  const distribute = (axis: 'x' | 'y') => {
    if (!page) return;
    arrange(distributeElementBounds(rootSelectedElements(page.data.elements, selectedIds), axis));
  };

  const layer = useCallback(
    (direction: LayerDirection) => {
      if (!page || readonly || busy) return;
      const elementIds = reorderElementIds(page.data.elements, selectedIds, direction);
      if (elementIds.every((id, index) => id === page.data.elements[index].elementId)) return;
      void apply([{ op: 'element.reorder', pageId: page.pageId, elementIds }]);
    },
    [apply, busy, page, readonly, selectedIds],
  );

  const stepPage = useCallback(
    (delta: number) => {
      if (!viewPages.length || (presenting && pendingPresentationPage.current)) return;
      // Router transitions may not have committed a preceding Home/End or repeat yet.
      // Its URL is synchronous; use that latest requested identity for the next step.
      const requested = new URLSearchParams(window.location.search);
      if (requested.get('presentation') !== selectedPresentationId) return;
      const occurrence = requested.get('occurrence');
      const id = requested.get('page');
      const requestedIndex = occurrence
        ? viewPages.findIndex((item) => item.occurrenceId === occurrence)
        : viewPages.findIndex((item) => item.pageId === id);
      const current = requestedIndex < 0 ? pageIndex : requestedIndex;
      const next = Math.max(0, Math.min(viewPages.length - 1, current + delta));
      if (next === current) return;
      if (presenting) {
        const destination = viewPages[next];
        const key = `${destination.pageId}:${destination.occurrenceId ?? ''}:${destination.versionId ?? ''}`;
        presentationEntries.current.set(key, delta < 0 ? 'end' : 'start');
        pendingPresentationPage.current = key;
      }
      selectPage(viewPages[next].pageId, viewPages[next].occurrenceId);
    },
    [viewPages, pageIndex, selectPage, selectedPresentationId, presenting],
  );

  const launchPresentation = useCallback(
    (
      fromCurrent: boolean,
      target?: PageSnapshot,
      includeTracks = hasOutputTracks,
      propagate = false,
    ) => {
      if (historyMutation.current || textComposing || auxiliaryDirty) {
        if (propagate)
          return Promise.reject(new Error('Save or discard panel drafts before presenting.'));
        setUiError(
          'Save or discard panel drafts and finish text composition before switching views.',
        );
        return;
      }
      if (presentationBlocked) {
        if (propagate)
          return Promise.reject(new Error('The current sequence cannot be presented.'));
        return;
      }
      const request = ++presentationRequest.current;
      const stillCurrent = () =>
        presentationRequest.current === request &&
        new URLSearchParams(window.location.search).get('presentation') === selectedPresentationId;
      return (propagate ? closeTasks.run.bind(closeTasks) : run)(async () => {
        let source: DeckSnapshot | null = null;
        try {
          await client.waitForPageSave();
          await client.flushAll();
          if (!stillCurrent()) return;
          source = selectedPresentationId
            ? await backend.presentation(selectedPresentationId)
            : client.getState().snapshot;
        } catch (error) {
          if (stillCurrent()) throw error;
        }
        if (!stillCurrent()) return;
        if (
          !source ||
          (source.presentationId ?? null) !== selectedPresentationId ||
          source.deckId !== client.getState().snapshot?.deckId
        )
          throw new Error('The selected sequence changed. Open the output again.');
        const destination = presentationStartPage(
          source.pages,
          fromCurrent ? (target ?? playbackPage ?? selectedView ?? page) : undefined,
        );
        if (!destination)
          throw new Error('The selected appearance is unavailable. Choose a visible slide again.');
        const key = `${destination.pageId}:${destination.occurrenceId ?? ''}:${destination.versionId ?? ''}`;
        if (presenting && key === presentationPageKey)
          presentationControls.current?.seekBoundary(false);
        presentationEntries.current.clear();
        pendingPresentationPage.current = key === presentationPageKey ? null : key;
        setPresentationSession((session) => session + 1);
        selectPage(destination.pageId, destination.occurrenceId);
        setPresenterNotesOpen(false);
        setPresentationRun(includeTracks ? composeCut(source) : source);
      });
    },
    [
      auxiliaryDirty,
      backend,
      client,
      closeTasks,
      page,
      playbackPage,
      hasOutputTracks,
      presentationBlocked,
      presentationPageKey,
      presenting,
      run,
      selectedPresentationId,
      selectedView,
      selectPage,
      textComposing,
    ],
  );

  const pageAction = (target: PageSnapshot, action: SlideAction) => {
    if (historyMutation.current || busy || auxiliaryDirty || textComposing || previewActive) {
      setUiError(
        'Save or discard panel drafts and finish text composition before switching views.',
      );
      return;
    }
    if (action === 'present') {
      launchPresentation(true, target);
      return;
    }
    if (action === 'history') {
      openHistory(target.pageId, target.occurrenceId);
      return;
    }
    if (action === 'go-main') {
      selectMainPage(target.pageId);
      return;
    }
    if (action === 'arrange') {
      showProjectEditor();
      return;
    }
    if (action === 'show-file') {
      selectPage(target.pageId, target.occurrenceId);
      setLeftTab('files');
      const main = snapshot?.pages.find((item) => item.pageId === target.pageId);
      if (main) openFilePreview(main.path);
      return;
    }
    if (action === 'open' || action === 'notes' || action === 'story') {
      const view = action === 'notes' ? 'notes' : 'edit';
      if (workspaceView !== view && !switchWorkspaceView(view)) return;
      selectPage(target.pageId, target.occurrenceId, action === 'open' ? 'canvas' : undefined);
      if (action === 'story') {
        setInspectorTab('story');
        setInspectorCollapsed(false);
      }
      return;
    }
    if (!snapshot?.writable || target.versionId || selectedPresentationId) return;
    if (action === 'duplicate') {
      void apply([{ op: 'page.duplicate', pageId: target.pageId }]);
      return;
    }
    if (action === 'remove') {
      void apply([{ op: 'page.remove', pageId: target.pageId }]);
      return;
    }
    if (action === 'toggle-hidden') {
      void apply([
        {
          op: 'metadata.patch',
          pageId: target.pageId,
          set: { hidden: target.metadata.hidden !== true },
        },
      ]);
      return;
    }
    const index = snapshot.pages.findIndex((item) => item.pageId === target.pageId);
    if (index < 0) return;
    const before = action === 'insert-before';
    insertAtBoundary({
      afterPageId: before ? (snapshot.pages[index - 1]?.pageId ?? null) : target.pageId,
      beforePageId: before ? target.pageId : (snapshot.pages[index + 1]?.pageId ?? null),
    });
  };

  const executeKeyboardCommand = useCallback(
    (command: EditorKeyboardCommand, target: EventTarget | null) => {
      // Never mutate the source page from a Paint session's shortcuts.
      if (paintScopeLocked.current) return;
      if (historyMutation.current && command.type !== 'help' && command.type !== 'focus-region')
        return;
      if (
        cutMode
          ? !cutIntentAllowed(command)
          : !workspaceKeyboardCommandAllowed(workspaceView, command)
      )
        return;
      if (command.type === 'help') {
        if (presenting) presentationControls.current?.pause();
        if (document.fullscreenElement) {
          void document
            .exitFullscreen()
            .then(() => setKeyboardHelpOpen(true))
            .catch(() => {
              closePresentation();
              setKeyboardHelpOpen(true);
            });
        } else setKeyboardHelpOpen(true);
        return;
      }
      if (command.type === 'focus-region') {
        focusWorkspaceRegion(command.direction);
        return;
      }
      if (command.type === 'save') {
        if (cutMode) {
          void run(async () => {
            if (!(await cutSaveRef.current?.()) && cutDraft) setPendingDraftsOpen(true);
          });
          return;
        }
        if (auxiliaryDirty) setPendingDraftsOpen(true);
        if (editorKeyboardScope(target) === 'input' && target instanceof HTMLElement) target.blur();
        void run(async () => {
          await Promise.resolve();
          const current = client.getState();
          if (current.saving) {
            for (const id of Object.keys(current.drafts)) await client.flushPage(id);
          } else await client.flushAll();
        });
        return;
      }
      if (command.type === 'presentation-blackout') {
        presentationControls.current?.toggleBlackout();
        return;
      }
      if (command.type === 'presentation-fullscreen') {
        presentationControls.current?.toggleFullscreen();
        return;
      }
      if (command.type === 'cancel') {
        if (markupOpen && !presenting) {
          setMarkupOpen(false);
          if (markupDirty) setPendingDraftsOpen(true);
          return;
        }
        if (presenting && document.fullscreenElement)
          void document.exitFullscreen().catch(() => {});
        setInsertionTool(null);
        setAutoEditId(null);
        closePresentation();
        setSelectedIds([]);
        if (!presenting && editingWorkspace) requestAnimationFrame(() => focusEditorCanvas());
        return;
      }
      if (command.type === 'present') {
        launchPresentation(command.fromCurrent);
        return;
      }
      if (command.type === 'page-step') {
        if (cutMode && !presenting) {
          cutNavigate.current?.(command.direction > 0 ? 'PageDown' : 'PageUp');
          return;
        }
        if (presenting && pendingPresentationPage.current) return;
        if (
          presenting &&
          (command.direction > 0
            ? presentationControls.current?.next()
            : presentationControls.current?.previous())
        )
          return;
        stepPage(command.direction);
        return;
      }
      if (command.type === 'page-boundary') {
        if (cutMode && !presenting) {
          cutNavigate.current?.(command.end ? 'End' : 'Home');
          return;
        }
        const next = command.end ? viewPages[viewPages.length - 1] : viewPages[0];
        if (next) {
          if (presenting) {
            const key = `${next.pageId}:${next.occurrenceId ?? ''}:${next.versionId ?? ''}`;
            const pending = pendingPresentationPage.current;
            if (key === presentationPageKey) {
              // An absolute Home/End command supersedes an in-flight page request.
              pendingPresentationPage.current = null;
              presentationControls.current?.seekBoundary(command.end);
              if (!pending) return;
            } else {
              presentationEntries.current.set(key, command.end ? 'end' : 'start');
              pendingPresentationPage.current = key;
            }
          }
          selectPage(next.pageId, next.occurrenceId);
        }
        return;
      }
      if (command.type === 'show-properties') {
        setFilePreviewPath(null);
        setCompactDock('inspector');
        setInspectorCollapsed(false);
        setInspectorTab('properties');

        requestAnimationFrame(() =>
          document.querySelector<HTMLElement>('[data-hd-inspector-tab="properties"]')?.focus(),
        );
        return;
      }
      if (command.type === 'copy' || command.type === 'copy-json') {
        copyElements(command.type === 'copy-json' ? 'json' : 'rich');
        return;
      }
      if (command.type === 'select-all') {
        if (page) setSelectedIds(topLevelElementIds(page.data.elements));
        return;
      }
      if (command.type === 'undo' || command.type === 'redo') {
        if (
          (cutMode ? !snapshot?.writable : pageReadonly) ||
          timelineDirty ||
          historyCommandBlocked
        )
          return;
        const direction = command.type;
        setPreviewResetKey((key) => key + 1);
        void run(async () => {
          await client.waitForPageSave();
          await client.history(direction);
        });
        return;
      }
      if (readonly || exporting || importingImages) return;
      if (command.type === 'nudge') {
        if (!selectedPageId) return;
        const current = client.page(selectedPageId);
        if (!current) return;
        const roots = new Set(selectionRootIds(current.data.elements, selectedIds));
        for (const element of current.data.elements) {
          if (!roots.has(element.elementId) || !element.bounds) continue;
          const [x, y, width, height] = element.bounds;
          patchElement(element.elementId, {
            bounds: [x + command.dx, y + command.dy, width, height],
          });
        }
        return;
      }
      if (busy) return;
      if (command.type === 'layer') {
        layer(command.direction);
        return;
      }
      if (
        command.type === 'format-text' ||
        command.type === 'font-size' ||
        command.type === 'text-color'
      ) {
        if (!page) return;
        try {
          const patches = textFormatPatches(
            page.data.elements,
            selectedIds,
            command,
            page.metadata.themeOverride &&
              typeof page.metadata.themeOverride === 'object' &&
              !Array.isArray(page.metadata.themeOverride)
              ? (page.metadata.themeOverride as PptdTheme)
              : theme,
          );
          if (patches.length)
            void apply(
              patches.map((patch) => ({
                op: 'element.patch',
                pageId: page.pageId,
                elementId: patch.elementId,
                set: patch.fields,
              })),
            );
        } catch (error) {
          setUiError(error instanceof Error ? error.message : String(error));
        }
        return;
      }
      if (command.type === 'paste') {
        requestAnimationFrame(() => {
          focusEditorCanvas();
          const host = desktopHost();
          if (host?.editNative) void run(() => host.editNative?.('paste') ?? Promise.resolve());
          else
            void run(async () => {
              const clipboardData = new DataTransfer();
              clipboardData.setData('text/plain', await navigator.clipboard.readText());
              document
                .querySelector('[data-hd-editor-canvas]')
                ?.dispatchEvent(
                  new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
                );
            });
        });
        return;
      }
      const railPageId =
        target instanceof Element
          ? target.closest<HTMLElement>('[data-hd-thumbnail]')?.dataset.hdThumbnail
          : undefined;
      if (command.type === 'cut') {
        copyElements('cut');
      } else if (command.type === 'add-page') {
        if (selectedPresentationId) setLeftTab('project');
        else void apply([{ op: 'page.add', afterPageId: selectedPageId }]);
      } else if (command.type === 'duplicate') {
        if (railPageId || !selectedElements.length) {
          if (selectedPresentationId) setLeftTab('project');
          else {
            const pageId = railPageId ?? selectedPageId;
            if (pageId) void apply([{ op: 'page.duplicate', pageId }]);
          }
        } else if (page) {
          void run(async () => {
            await client.flushAll();
            const source = client.page(page.pageId);
            if (!source) throw new Error('目标页面已不可用。');
            const {
              copies,
              selectedIds: selection,
              idMap,
            } = duplicateElements(
              source.data.elements,
              selectedIds,
              () => `node-${crypto.randomUUID()}`,
              16,
            );
            const baseTimeline = knownTimeline(source.data);
            const animation = copiedTimelineTracks(
              baseTimeline,
              baseTimeline,
              idMap,
              () => crypto.randomUUID(),
              16,
            );
            const operations: PptdOperation[] = copies.map((element) => ({
              op: 'element.add',
              pageId: page.pageId,
              element,
            }));
            if (animation !== baseTimeline)
              operations.push({
                op: 'page.timeline.set',
                pageId: page.pageId,
                timeline: animation,
              });
            await client.apply(operations, { pages: { [page.pageId]: source.pageRevision } });
            if (currentPageIdRef.current === page.pageId) {
              setSelectedIds(selection);
              requestAnimationFrame(() => focusEditorCanvas(selection[0]));
            }
          });
        }
      } else if (command.type === 'group') {
        if (selectedIds.length) groupSelection(command.ungroup);
      } else if (command.type === 'remove-page') {
        if (selectedPresentationId) setLeftTab('project');
        else if (railPageId) void apply([{ op: 'page.remove', pageId: railPageId }]);
      } else if (command.type === 'remove-elements') {
        removeElements();
      } else if (command.type === 'tool' && page && !busy) {
        setMarkupOpen(false);
        setSelectedIds([]);
        setAutoEditId(null);
        setInsertionTool(
          command.key === 'v'
            ? null
            : command.key === 't'
              ? { kind: 'text' }
              : command.key === 'b'
                ? { kind: 'ink' }
                : command.key === 'e'
                  ? { kind: 'ink-eraser' }
                  : command.key === 'l'
                    ? { kind: 'line' }
                    : { kind: 'shape', shapeName: 'rect' },
        );
        focusEditorCanvas();
      }
    },
    [
      apply,
      auxiliaryDirty,
      markupOpen,
      markupDirty,
      busy,
      client,
      copyElements,
      historyCommandBlocked,
      cutMode,
      cutDraft,
      exporting,
      groupSelection,
      layer,
      closePresentation,
      launchPresentation,
      theme,
      importingImages,
      page,
      pageReadonly,
      patchElement,
      presentationPageKey,
      presenting,
      readonly,
      removeElements,
      run,
      selectedElements.length,
      selectedIds,
      selectedPageId,
      selectedPresentationId,
      selectPage,
      setLeftTab,
      snapshot?.writable,
      stepPage,
      timelineDirty,
      viewPages,
      editingWorkspace,
      workspaceView,
      setFilePreviewPath,
    ],
  );

  useEffect(() => {
    if (!editingWorkspace || paintSession || filePreviewPath) setCanvasFocus(false);
  }, [editingWorkspace, paintSession, filePreviewPath]);

  useEffect(() => {
    const capture = (event: KeyboardEvent) => {
      if (isRefreshViewShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat && !event.isComposing && event.keyCode !== 229) void refreshView();
        return;
      }
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === 'w'
      ) {
        event.preventDefault();
        event.stopPropagation();
        const action = resolveWorkspaceDocumentClose(filePreviewPath);
        if (action) closeFilePreview(action.path);
        return;
      }
      const command = resolveEditorKeyboardCommand(
        event,
        editorKeyboardScope(event.target),
        presenting,
      );
      if (filePreviewPath && command?.type !== 'help' && command?.type !== 'focus-region') {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's')
          event.preventDefault();
        return;
      }
      if (
        presenting &&
        !(event.target instanceof Element && event.target.closest('video')) &&
        event.key === 'Tab' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.isComposing &&
        !document.querySelector('[role="dialog"], [role="alertdialog"]')
      ) {
        event.preventDefault();
        event.stopPropagation();
        focusWorkspaceRegion(event.shiftKey ? -1 : 1);
        return;
      }
      if (
        !command ||
        (!['save', 'focus-region', 'help'].includes(command.type) &&
          !(presenting && command.type === 'cancel'))
      )
        return;
      if (
        command.type === 'save' &&
        event.target instanceof Element &&
        event.target.closest('[data-hd-inline-editor]')
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      executeKeyboardCommand(command, event.target);
    };
    const keydown = (event: KeyboardEvent) => {
      if (filePreviewPath) return;
      const command = resolveEditorKeyboardCommand(
        event,
        editorKeyboardScope(event.target),
        presenting,
      );
      if (!command) return;
      event.preventDefault();
      executeKeyboardCommand(command, event.target);
    };
    window.addEventListener('keydown', capture, true);
    window.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('keydown', capture, true);
      window.removeEventListener('keydown', keydown);
    };
  }, [executeKeyboardCommand, presenting, filePreviewPath, closeFilePreview, refreshView]);

  useEffect(() => {
    const host = desktopHost();
    return host?.onEditCommand?.((nativeCommand: DesktopEditCommand) => {
      const target = document.activeElement;
      if (paintScopeLocked.current) {
        if (target instanceof HTMLIFrameElement && target.closest('[data-hd-inline-paint]'))
          void host.editNative?.(nativeCommand);
        else if (editorKeyboardScope(target) === 'input') void host.editNative?.(nativeCommand);
        return;
      }
      if (filePreviewPath || target?.closest('[data-hd-file-preview]')) {
        if (
          nativeCommand === 'copy' ||
          (nativeCommand === 'selectAll' && target instanceof HTMLTextAreaElement)
        )
          void host.editNative?.(nativeCommand);
        return;
      }
      const keys = { cut: 'x', copy: 'c', paste: 'v', selectAll: 'a', undo: 'z', redo: 'y' };
      const command =
        nativeCommand === 'paste'
          ? null
          : resolveEditorKeyboardCommand(
              {
                key: keys[nativeCommand],
                ctrlKey: true,
                metaKey: false,
                shiftKey: false,
                altKey: false,
              },
              editorKeyboardScope(target),
              presenting,
            );
      if (command) executeKeyboardCommand(command, target);
      else void host.editNative?.(nativeCommand);
    });
  }, [executeKeyboardCommand, presenting, filePreviewPath]);

  const readControlState = () => ({
    clientId: client.clientId,
    deckId: snapshot?.deckId ?? null,
    pageId: selectedPageId ?? null,
    pageRevision: page?.pageRevision ?? null,
    presentationId: selectedPresentationId,
    occurrenceId: selectedView?.occurrenceId ?? null,
    selectedIds: [...selectedIds],
    writable: snapshot?.writable === true,
    loading: state.loading,
    ready: !state.loading && !!snapshot,
    uiError: uiError ?? null,
    selectionLoading: presentationLoading,
    busy,
    closing: closeTasks.isClosing(),
    dirty: projectHasDrafts,
    blockers: {
      panelDrafts: auxiliaryDirty,
      timelineDraft: timelineDirty,
      textComposing,
      history: historyBusy,
      recovery: state.recoveryRequired,
      retry: state.canRetry,
      paint: paintActive,
    },
    workspace: {
      view: workspaceView,
      posture,
      sidebar: leftTab,
      inspector: inspectorTab,
      projectView,
      navigationCollapsed,
      inspectorCollapsed,
      navigationWidth,
      inspectorWidth,
      scale: scale ?? 'fit',
      actualScale,
      viewport: canvasControlRef.current?.getState() ?? null,
      refreshing: refreshingView,
      file: filePreviewPath,
      openFiles: openFilePreviews,
      markup: markupOpen,
      tool: insertionTool,
      ink: inkStyle,
      dialogs: {
        settings: settingsOpen,
        keyboard: keyboardHelpOpen,
        export: exportOpen,
        activity: activityOpen,
        proposals: proposalsOpen,
        design: designQualityOpen,
        tablet: tabletCompanionOpen,
      },
    },
    preferences: {
      theme: interfaceTheme,
      appearance: interfaceAppearance,
      locale,
      snapping: snapping.enabled,
    },
    presentation: {
      active: presenting,
      notes: presenterNotesOpen,
      ...(presentationControls.current?.getState() ?? {}),
    },
    paint: {
      open: paintSession !== null,
      ready: paintCommandRef.current !== null,
      pageId: paintSession?.pageId ?? null,
    },
    native: desktopHost()?.controlNative !== undefined,
    renderGeneration: controlCommit.generation,
  });
  const controlStateReader = useRef(readControlState);
  // Receipt snapshots must describe the committed render, including child imperative handles.
  useLayoutEffect(() => {
    controlStateReader.current = readControlState;
  });

  const executeControl = async (input: EditorControlCommand): Promise<unknown> => {
    if (closeTasks.isClosing() && input.type !== 'state.read')
      throw new Error('The workspace is preparing to close.');
    const assertNavigation = (panels = false) => {
      if (
        paintScopeLocked.current ||
        historyMutation.current ||
        textComposing ||
        timelineDirty ||
        (panels && auxiliaryDirty)
      )
        throw new Error('Finish the active edit or resolve its draft before changing this view.');
    };
    const commit = async () => {
      await controlCommit.commit();
      return controlStateReader.current();
    };
    if (input.type === 'paint.open') {
      if (input.pageId !== selectedPageId)
        throw new Error('Select the exact Main page before opening Paint.');
      assertNavigation(true);
      if (
        !page ||
        !snapshot?.writable ||
        selectedPresentationId ||
        readonly ||
        workspaceView !== 'edit' ||
        filePreviewPath
      )
        throw new Error('Open an editable Main slide canvas before opening Paint.');
      const expectedPaintScope: CanvasHandoffScope = {
        deckId: snapshot.deckId,
        pageId: page.pageId,
        pageRevision: page.pageRevision,
        renderRevision: page.renderRevision,
      };
      if (input.elementId !== undefined) {
        const target = await backend.rasterArt(page.pageId);
        if (target.artwork?.elementId !== input.elementId)
          throw new Error('The requested Paint element is not the current artwork.');
      }
      await openPaint(expectedPaintScope, undefined, true);
      await commit();
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline && !closeTasks.isClosing()) {
        if (paintCommandRef.current) {
          try {
            const paint = await paintCommandRef.current({ op: 'state' });
            await commit();
            return paint;
          } catch (error) {
            if ((error as { code?: string }).code !== 'NOT_READY') throw error;
          }
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Paint did not become ready.');
    }
    if (input.type === 'paint') {
      if (!paintCommandRef.current)
        throw Object.assign(new Error('Open Paint before sending a Paint command.'), {
          code: 'PAINT_NOT_OPEN',
        });
      const result = await paintCommandRef.current(validatePaintCommand(input.command));
      await commit();
      return result;
    }
    return executeDesktopEditorCommand(input, {
      'state.read': async () => {
        const native = desktopHost()?.controlNative
          ? await desktopHost()?.controlNative?.({ action: 'state' })
          : null;
        return { ...controlStateReader.current(), desktop: native };
      },
      'fonts.read': async () => {
        const fonts = await readFontLibrary(browserFontLibrarySource());
        return {
          ...fonts,
          presets: FONT_PRESETS.map((font) => ({
            ...font,
            availability: fontAvailability(font, fonts),
          })),
        };
      },
      'companion.read': async () => {
        if (!snapshot?.capabilities?.includes('tablet-companion'))
          throw new Error('Tablet companion is unavailable in this Editor.');
        const status = await backend.tabletCompanion('status');
        return {
          running: status.running,
          paired: status.paired,
          mode: status.mode,
          privateConfigured: status.privateConfigured,
          origin: status.origin,
          pageId: status.pageId,
          pageLabel: status.pageLabel,
        };
      },
      'selection.set': async (command) => {
        assertNavigation();
        if (presenting || previewActive)
          throw new Error('Stop presentation or preview before changing the edit selection.');
        const source = command.presentationId
          ? await backend.presentation(command.presentationId)
          : client.getState().snapshot;
        if (!source || source.deckId !== snapshot?.deckId)
          throw new Error('The requested Project is unavailable.');
        const candidates = source.pages.filter(
          (item) =>
            item.pageId === command.pageId &&
            (!command.occurrenceId || item.occurrenceId === command.occurrenceId),
        );
        if (candidates.length !== 1)
          throw new Error('Select one exact page occurrence; repeated pages require occurrenceId.');
        const target = candidates[0];
        const ids = command.elementIds ?? [];
        if (ids.some((id) => !target.data.elements.some((element) => element.elementId === id)))
          throw new Error('A selected object does not belong to the requested page.');
        if (command.presentationId && target.occurrenceId)
          selectOccurrence(command.presentationId, target.pageId, target.occurrenceId);
        else selectMainPage(target.pageId);
        await commit();
        const selectionDeadline = Date.now() + 10000;
        const targetReady = () => {
          const latest = controlStateReader.current();
          return (
            !latest.selectionLoading &&
            latest.pageId === target.pageId &&
            latest.presentationId === (command.presentationId ?? null) &&
            (!command.presentationId || latest.occurrenceId === target.occurrenceId)
          );
        };
        while (!targetReady() && Date.now() < selectionDeadline && !closeTasks.isClosing())
          await new Promise<void>((resolve) => setTimeout(resolve, 20));
        if (!targetReady())
          throw new Error('The exact requested page occurrence did not become active.');
        setSelectedIds(ids);
        return commit();
      },
      'workspace.set': async (command) => {
        const switches =
          command.view !== undefined || command.posture !== undefined || command.file !== undefined;
        if (switches) assertNavigation(true);
        if (presenting) throw new Error('Stop presenting before changing the editing workspace.');
        if (
          command.dialog === 'tablet' &&
          (!desktopHost() || !snapshot?.capabilities?.includes('tablet-companion'))
        )
          throw new Error('Tablet companion is unavailable in this Editor.');
        if (
          (command.posture ?? posture) === 'cut' &&
          command.view !== undefined &&
          command.view !== 'edit'
        )
          throw new Error('Cut uses its own editing workspace; switch to pages for this view.');
        if (
          (timelineDirty || previewActive) &&
          ((command.inspector !== undefined && command.inspector !== inspectorTab) ||
            command.inspectorCollapsed === true ||
            command.reset)
        )
          throw new Error('Finish the animation edit before changing Inspector.');
        if (command.markup && (readonly || workspaceView !== 'edit' || filePreviewPath))
          throw new Error('Open an editable slide canvas before Markup.');
        if (
          command.tool !== undefined &&
          (readonly || busy || workspaceView !== 'edit' || filePreviewPath)
        )
          throw new Error('The canvas tool is unavailable in this view.');
        if (
          command.tool === 'shape' &&
          !SHAPE_PRESETS.some(([name]) => name === (command.shapeName ?? 'rect'))
        )
          throw new Error('Unknown shape preset.');
        if (command.ink?.color && !CSS.supports('color', command.ink.color))
          throw new Error('Invalid ink color.');
        if (
          command.scroll &&
          (!canvasControlRef.current || paintActive || filePreviewPath || workspaceView !== 'edit')
        )
          throw new Error('Open the slide canvas before scrolling its viewport.');
        if (command.refresh) await refreshView(true);
        if (command.file) await backend.filePreview(command.file.path);
        if (command.posture !== undefined && command.posture !== posture)
          changePosture(command.posture);
        if (
          command.view !== undefined &&
          command.view !== workspaceView &&
          !switchWorkspaceView(command.view)
        )
          throw new Error('The workspace view is blocked by an active draft.');
        if (
          command.posture !== undefined &&
          command.posture !== posture &&
          command.view !== undefined
        )
          setWorkspaceView(command.view);
        if (command.file) {
          openFilePreview(command.file.path, command.file.pin !== false);
        } else if (command.file === null && filePreviewPath) closeFilePreview(filePreviewPath);
        if (command.sidebar !== undefined) setLeftTab(command.sidebar);
        if (command.projectView !== undefined) {
          setProjectView(command.projectView);
          setLeftTab('project');
        }
        if (command.inspector !== undefined) {
          if ((timelineDirty || previewActive) && command.inspector !== inspectorTab)
            throw new Error('Save or cancel the animation preview before switching Inspector.');
          setInspectorTab(command.inspector);
          setInspectorCollapsed(false);
          setCompactDock('inspector');
        }
        if (command.reset) {
          if (timelineDirty || previewActive)
            throw new Error('Finish the animation edit before resetting the workspace.');
          setNavigationWidth(288);
          setInspectorWidth(300);
          setNavigationCollapsed(false);
          setInspectorCollapsed(false);
          setInspectorTab('properties');
          setScale(undefined);
        }
        if (command.navigationCollapsed !== undefined)
          setNavigationCollapsed(command.navigationCollapsed);
        if (command.inspectorCollapsed !== undefined) {
          if (command.inspectorCollapsed && (timelineDirty || previewActive))
            throw new Error('Finish the animation edit before hiding Inspector.');
          setInspectorCollapsed(command.inspectorCollapsed);
        }
        if (command.navigationWidth !== undefined) setNavigationWidth(command.navigationWidth);
        if (command.inspectorWidth !== undefined) setInspectorWidth(command.inspectorWidth);
        if (command.scale !== undefined)
          setScale(command.scale === 'fit' ? undefined : command.scale);
        if (command.dialog !== undefined) {
          setSettingsOpen(command.dialog === 'settings');
          setKeyboardHelpOpen(command.dialog === 'keyboard');
          setExportOpen(command.dialog === 'export');
          setActivityOpen(command.dialog === 'activity');
          setProposalsOpen(command.dialog === 'proposals');
          setDesignQualityOpen(command.dialog === 'design');
          setTabletCompanionOpen(command.dialog === 'tablet');
        }
        if (command.markup !== undefined) {
          if (command.markup && (readonly || workspaceView !== 'edit' || filePreviewPath))
            throw new Error('Open an editable slide canvas before Markup.');
          setMarkupOpen(command.markup);
        }
        if (command.tool !== undefined) {
          if (readonly || busy || workspaceView !== 'edit' || filePreviewPath)
            throw new Error('The canvas tool is unavailable in this view.');
          if (
            command.tool === 'shape' &&
            !SHAPE_PRESETS.some(([name]) => name === (command.shapeName ?? 'rect'))
          )
            throw new Error('Unknown shape preset.');
          chooseTool(
            command.tool === 'select'
              ? null
              : command.tool === 'shape'
                ? { kind: 'shape', shapeName: command.shapeName ?? 'rect' }
                : command.tool === 'arrow'
                  ? { kind: 'line', arrow: true }
                  : command.tool === 'curve'
                    ? { kind: 'line', curve: 'smooth' }
                    : { kind: command.tool },
          );
        }
        if (command.ink) {
          if (command.ink.color && !CSS.supports('color', command.ink.color))
            throw new Error('Invalid ink color.');
          setInkStyle((current) => ({ ...current, ...command.ink }));
        }
        await commit();
        if (command.scroll)
          canvasControlRef.current?.scrollTo(command.scroll.left, command.scroll.top);
        const layout = workspaceLayoutForLeave();
        if (layout) {
          const host = desktopHost();
          if (host?.setWorkspaceLayout) await host.setWorkspaceLayout(layout);
          else localStorage.setItem('huandeng:workspace-layout', JSON.stringify(layout.layout));
        }
        return commit();
      },
      'preferences.set': async (command) => {
        const host = desktopHost();
        if (command.tabLayout && !host?.setTabLayout)
          throw new Error('Project tab preferences require the native desktop.');
        if (command.snapping !== undefined && (!snapping.ready || snapping.saving))
          throw new Error('Snapping preferences are still loading or saving.');
        if (command.theme !== undefined) await setInterfaceTheme(command.theme);
        if (command.appearance !== undefined) await setInterfaceAppearance(command.appearance);
        if (command.locale !== undefined) await setLocale(command.locale);
        if (command.snapping !== undefined) await snapping.change(command.snapping);
        const tabLayout = command.tabLayout
          ? await host?.setTabLayout?.(command.tabLayout)
          : undefined;
        return { ...(await commit()), ...(tabLayout ? { tabLayout } : {}) };
      },
      presentation: async (command) => {
        if (command.action === 'start') {
          assertNavigation(true);
          await launchPresentation(command.fromCurrent ?? false, undefined, hasOutputTracks, true);
        } else if (command.action === 'stop') {
          closePresentation();
        } else {
          const controls = presentationControls.current;
          if (!presenting || !controls)
            throw new Error('Start a presentation before controlling playback.');
          if (command.action === 'next' || command.action === 'previous') {
            if (pendingPresentationPage.current)
              throw new Error('The previous presentation page is still loading.');
            const direction = command.action === 'next' ? 1 : -1;
            if (!(direction > 0 ? controls.next() : controls.previous())) stepPage(direction);
          } else if (command.action === 'first' || command.action === 'last') {
            const end = command.action === 'last';
            const target = end ? viewPages.at(-1) : viewPages[0];
            if (!target) throw new Error('The presentation has no visible slide.');
            const key = `${target.pageId}:${target.occurrenceId ?? ''}:${target.versionId ?? ''}`;
            if (key === presentationPageKey) controls.seekBoundary(end);
            else {
              presentationEntries.current.set(key, end ? 'end' : 'start');
              pendingPresentationPage.current = key;
              selectPage(target.pageId, target.occurrenceId);
            }
          } else if (command.action === 'pause') controls.pause();
          else if (command.action === 'toggle') controls.toggle();
          else if (command.action === 'seek') {
            if ((command.timeMs ?? 0) > controls.getState().durationMs)
              throw new Error('Seek exceeds this slide animation duration.');
            controls.seek(command.timeMs ?? 0);
          } else if (command.action === 'blackout') controls.setBlackout(command.enabled === true);
          else if (command.action === 'notes') setPresenterNotesOpen(command.enabled === true);
          else if (command.action === 'fullscreen')
            await controls.setFullscreen(command.enabled === true);
        }
        return commit();
      },
      video: async (command) => {
        if (command.pageId !== selectedPageId)
          throw new Error('Select the exact video page before controlling it.');
        if (command.scope === 'presentation' && !presenting)
          throw new Error('Start a presentation before controlling its video.');
        if (command.action === 'open') {
          assertNavigation(true);
          if (
            presenting ||
            workspaceView !== 'edit' ||
            inspectorTab !== 'properties' ||
            selectedIds.length !== 1 ||
            selectedIds[0] !== command.elementId
          )
            throw new Error(
              'Select this video in Inspector Properties before opening its preview.',
            );
        }
        const result = await videoControl.execute(command);
        await commit();
        if (command.action !== 'open') return result;
        const videoDeadline = Date.now() + 10000;
        while (Date.now() < videoDeadline && !closeTasks.isClosing()) {
          const video = await videoControl.execute({ ...command, action: 'state' });
          if ('mounted' in video && video.mounted) return video;
          await new Promise<void>((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('The video preview did not mount its player.');
      },
      'document.save': async () => {
        if (textComposing || historyMutation.current)
          throw new Error('Finish text composition or history operations before saving.');
        if (cutMode && cutDraft) {
          if (!(await cutSaveRef.current?.())) throw new Error('Cut has an unresolved draft.');
        } else if (auxiliaryDirty)
          throw new Error('Resolve the open panel or Paint draft using its own save operation.');
        await client.waitForPageSave();
        await client.flushAll();
        const saved = client.getState();
        if (saved.canRetry || saved.recoveryRequired || Object.keys(saved.drafts).length)
          throw new Error('The document still has unresolved drafts.');
        await commit();
        return {
          saved: true,
          deckId: saved.snapshot?.deckId,
          manifestRevision: saved.snapshot?.manifestRevision,
        };
      },
      'document.history': async (command) => {
        if (
          (cutMode ? !snapshot?.writable : pageReadonly) ||
          timelineDirty ||
          historyCommandBlocked
        )
          throw new Error(
            'Undo/redo is unavailable while the current edit or recovery is unresolved.',
          );
        setPreviewResetKey((key) => key + 1);
        await client.waitForPageSave();
        const result = await client.history(command.direction);
        await commit();
        return result ?? { direction: command.direction, state: controlStateReader.current() };
      },
      clipboard: async (command) => {
        if (command.action === 'read') {
          const host = desktopHost();
          if (host?.readRichClipboard) return host.readRichClipboard();
          const value = await readRichSelection();
          return {
            json: value.json,
            pngBase64: value.image ? encodePaintBytes(await value.image.arrayBuffer()) : null,
          };
        }
        if (paintScopeLocked.current || presenting || !editingWorkspace || filePreviewPath)
          throw new Error('Open a slide canvas before using its clipboard.');
        if (command.action === 'copy') await copyElements(command.format ?? 'rich', true);
        else {
          if (readonly || busy) throw new Error('The target slide is not editable.');
          if (command.action === 'cut') await copyElements('cut', true);
          else await pasteFromClipboard([], '', true);
        }
        return commit();
      },
      desktop: async (command) => {
        const host = desktopHost();
        if (!host?.controlNative) throw new Error('This command requires HUANDENG Desktop.');
        const execution = await executeNativeEditorControl(command, host.controlNative, setUiError);
        if (execution.afterAcknowledged) return execution;
        await commit();
        return execution.result;
      },
    });
  };
  useAgentControl({
    api: `${(import.meta.env.BASE_URL ?? '/').replace(/\/$/, '')}/__pptd`,
    clientId: client.clientId,
    deckId: snapshot?.deckId ?? '',
    getState: () => controlStateReader.current(),
    execute: (command) =>
      command.type === 'state.read' ||
      (command.type === 'desktop' &&
        ['close-project', 'close-window'].includes(String(command.action)))
        ? executeControl(command)
        : closeTasks.run(() => executeControl(command)),
    commands: [...desktopCommandSchemas.map(({ type }) => type), 'paint.open', 'paint'],
  });

  const beforeExport = async (format: 'pptx' | 'pdf' | 'png' | 'mp4' | 'zip') => {
    if (archiveBlocked || (format !== 'zip' && (presentationBlocked || !outputSequence)))
      throw new Error('请先保存草稿并解决演讲引用问题。');
    await client.waitForPageSave();
    await client.flushAll();
    const saved = client.getState().snapshot;
    if (format === 'zip') {
      if (!saved || saved.deckId !== snapshot?.deckId)
        throw new Error('The Project changed. Open the output again.');
      return { hasTracks: false };
    }
    if (!outputSequence) throw new Error('The selected sequence is unavailable.');
    if (
      new URLSearchParams(window.location.search).get('presentation') !==
        (outputSequence.presentationId ?? null) ||
      !saved ||
      saved.deckId !== outputSequence.deckId
    )
      throw new Error('The selected sequence changed. Open the output again.');
    return {
      hasTracks: !!cutSheetFor(saved.metadata, outputSequence.presentationId ?? null)?.groups
        .length,
    };
  };

  const copyDraft = () =>
    void run(async () => {
      if (!selectedPageId) return;
      const draft = state.drafts[selectedPageId];
      if (!draft) return;
      await navigator.clipboard.writeText(
        JSON.stringify(
          {
            pageId: selectedPageId,
            baseRevision: draft.base.pageRevision,
            fields: draft.fields,
            notes: draft.notes,
          },
          null,
          2,
        ),
      );
    });

  const recoveryState = state.recovering
    ? 'recovering'
    : state.recoveryRequired
      ? 'required'
      : undefined;
  const recoverPending = () => {
    setUiError(null);
    void client.recoverPending().catch(() => {});
  };
  const copyPendingWork = () =>
    void run(() => navigator.clipboard.writeText(JSON.stringify(client.pendingWork(), null, 2)));

  if (!snapshot)
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas p-8">
        <div className="w-full max-w-xl rounded-lg border bg-background p-9 shadow-floating">
          <div className="mb-7 flex items-center gap-3">
            <HuandengMark className="size-10 shrink-0" />
            <div>
              <h1 className="text-lg font-semibold">HUANDENG Editor</h1>
              <p className="text-xs text-muted-foreground">{t('独立页面 · 自由编辑 · 持续演进')}</p>
            </div>
          </div>
          <div className="mb-4 flex justify-end">
            <HuandengLanguageMenu />
          </div>
          {state.loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t('正在连接本地项目…')}
            </p>
          ) : (
            <>
              <h2 className="mb-3 text-xl font-medium">{t('打开一个 PPTD 项目')}</h2>
              <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
                {desktopHost()
                  ? t('选择项目中的 .pptd 文件，或者新建一个空白项目。')
                  : t(
                      '这是浏览器开发预览。日常使用请启动桌面版 HUANDENG Editor，或从终端连接已有项目。',
                    )}
              </p>
              {!desktopHost() && (
                <pre className="overflow-x-auto rounded-md border bg-muted/50 p-4 text-xs">
                  huandeng open /path/to/deck.pptd
                </pre>
              )}
              {state.error && (
                <p className="mt-4 text-xs text-muted-foreground">{t(state.error.message)}</p>
              )}
              <div className="mt-6 flex gap-2">
                {recoveryState && (
                  <Button
                    aria-label={t('恢复未完成保存')}
                    data-hd-recovery={recoveryState}
                    disabled={state.saving}
                    onClick={recoverPending}
                  >
                    <RefreshCw className={state.recovering ? 'animate-spin' : undefined} />
                    {state.recovering ? t('正在恢复保存…') : t('恢复未完成保存')}
                  </Button>
                )}
                <Button onClick={() => void client.refresh()}>
                  <RefreshCw />
                  {t('重新连接')}
                </Button>
                {desktopHost() && (
                  <>
                    <Button
                      variant="outline"
                      onClick={() => void run(async () => desktopHost()?.openProject())}
                    >
                      <FolderOpen />
                      {t('打开项目')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => void run(async () => desktopHost()?.newProject())}
                    >
                      <FilePlus2 />
                      {t('新建项目')}
                    </Button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    );

  const status =
    cutDraft && !state.saving
      ? t('Unsaved track draft')
      : state.recovering
        ? t('正在恢复保存…')
        : state.recoveryRequired
          ? t('保存待恢复')
          : drafts.some((draft) => draft.conflict)
            ? t('草稿冲突 · 已保留')
            : state.error
              ? t('保存需检查')
              : state.saving
                ? t('正在保存…')
                : drafts.length
                  ? t(drafts.length === 1 ? '待保存 · 1 页' : '待保存 · {count} 页', {
                      count: drafts.length,
                    })
                  : (cutMode ? !snapshot.writable : pageReadonly)
                    ? t('只读模式')
                    : t(cutMode ? 'Tracks saved' : '页面已保存');
  const saveNeedsAttention =
    !!recoveryState || !!state.error || drafts.some((draft) => draft.conflict);
  const draftKinds = [
    paintActive && paintLabel,
    markupDirty && markupLabel,
    cutDraft && t('Cut Desk'),
    projectDirty && t('项目编排'),
    storyDirty && 'Story',
    chartDirty && t('图表数据'),
    timelineDirty && t('动画'),
  ].filter(Boolean);
  const collectionTitle = selectedPresentationId
    ? (project?.presentations.find((item) => item.id === selectedPresentationId)?.title ??
      t('当前演讲'))
    : t(snapshot.pages.length === 1 ? '主幻灯片 · 1 页' : '主幻灯片 · {count} 页', {
        count: snapshot.pages.length,
      });
  return (
    <div
      className="hd-editor flex h-dvh min-w-[760px] flex-col overflow-hidden bg-canvas text-foreground"
      data-hd-editor
      data-hd-workbench={posture}
      data-hd-compact-dock={compactDock}
      data-hd-preview-active={previewActive || undefined}
    >
      <header
        className="hd-titlebar flex shrink-0 items-center border-b border-border bg-background"
        data-hd-focus-region="header"
        tabIndex={-1}
      >
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={desktopHost() ? t('打开项目') : t('显示项目文件')}
            title={desktopHost() ? t('打开项目 Ctrl+O') : t('显示项目文件')}
            onClick={() =>
              void run(async () => {
                if (desktopHost()) await desktopHost()?.openProject();
                else setLeftTab('files');
              })
            }
          >
            <FolderOpen />
          </Button>
          {desktopHost() && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('新建项目')}
              title={t('新建项目 Ctrl+N')}
              onClick={() =>
                void run(async () => {
                  await desktopHost()?.newProject();
                })
              }
            >
              <FilePlus2 />
            </Button>
          )}
        </div>
        <div className="hd-product-mark flex shrink-0 items-center gap-2" title="HUANDENG Editor">
          <HuandengMark className="size-6 shrink-0" />
          <span className="hd-product-name text-xs font-semibold tracking-wide">HUANDENG</span>
        </div>
        <span className="h-5 w-px shrink-0 bg-border" />
        <div className="hd-document-context">
          <div className="flex min-w-0 items-center gap-1">
            <h1
              className="min-w-0 truncate font-medium"
              title={snapshot.title || t('未命名演示')}
              data-hd-document-title
            >
              {snapshot.title || t('未命名演示')}
            </h1>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('重命名项目')}
              title={t('重命名项目')}
              disabled={readonly || busy}
              onClick={() =>
                setRenamingProject({ title: snapshot.title, revision: snapshot.manifestRevision })
              }
              data-hd-rename-project
            >
              <Pencil />
            </Button>
          </div>
          <select
            aria-label={t('当前演讲集合')}
            className="hd-collection-select"
            disabled={!!cutDraft}
            title={collectionTitle}
            value={selectedPresentationId ?? ''}
            onChange={(event) => selectPresentation(event.target.value || null)}
          >
            <option value="">
              {t(snapshot.pages.length === 1 ? '主幻灯片 · 1 页' : '主幻灯片 · {count} 页', {
                count: snapshot.pages.length,
              })}
            </option>
            {project?.presentations.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </select>
        </div>
        <div className="hd-titlebar-actions">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('刷新视图')}
            title={t('刷新视图 Ctrl+R；重新读取图片并保留未保存的编辑')}
            disabled={refreshingView || busy || textComposing || paintActive || presenting}
            onClick={() => void refreshView()}
            data-hd-refresh-view
            aria-busy={refreshingView}
          >
            <RefreshCw className={refreshingView ? 'animate-spin' : undefined} />
          </Button>
          {desktopHost() && snapshot.capabilities?.includes('tablet-companion') && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('Tablet companion')}
              title={t('Tablet companion')}
              data-hd-open-tablet-companion
              onClick={() => setTabletCompanionOpen(true)}
            >
              <Tablet />
            </Button>
          )}
          <Button
            variant={agentConnectionOpen ? 'secondary' : 'ghost'}
            size="sm"
            aria-label="Agent"
            aria-haspopup="dialog"
            onClick={() => setAgentConnectionOpen(true)}
            data-hd-agent-entry
          >
            <Bot />
            Agent
          </Button>
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('撤销')}
              title={t('撤销 Ctrl+Z')}
              disabled={
                (!cutMode && !!filePreviewPath) ||
                (cutMode ? !snapshot.writable : pageReadonly) ||
                timelineDirty ||
                historyCommandBlocked ||
                !state.undoStack.length
              }
              onClick={() => {
                setPreviewResetKey((key) => key + 1);
                void run(async () => {
                  await client.waitForPageSave();
                  await client.history('undo');
                });
              }}
            >
              <Undo2 />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('重做')}
              title={t('重做 Ctrl+Shift+Z')}
              disabled={
                (!cutMode && !!filePreviewPath) ||
                (cutMode ? !snapshot.writable : pageReadonly) ||
                timelineDirty ||
                historyCommandBlocked ||
                !state.redoStack.length
              }
              onClick={() => {
                setPreviewResetKey((key) => key + 1);
                void run(async () => {
                  await client.waitForPageSave();
                  await client.history('redo');
                });
              }}
            >
              <Redo2 />
            </Button>
            <Button
              ref={historyTrigger}
              variant="ghost"
              size="icon-sm"
              aria-label={t('当前页历史版本')}
              title={t('当前页历史版本')}
              aria-haspopup={cutMode ? 'dialog' : undefined}
              aria-expanded={cutMode ? cutHistoryOpen : undefined}
              data-hd-slide-history-trigger
              disabled={!page || (cutMode && !historyPage)}
              onClick={() => {
                if (cutMode) {
                  if (postureBlocked()) return;
                  setCutHistoryOpen(true);
                } else openHistory(selectedPageId);
              }}
            >
              <History />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={t('Save Project checkpoint')}
              title={t('Save Project checkpoint')}
              disabled={
                !snapshot?.writable ||
                busy ||
                textComposing ||
                previewActive ||
                auxiliaryDirty ||
                historyBusy
              }
              data-hd-project-checkpoint
              onClick={() => void saveProjectCheckpoint()}
            >
              <BookmarkPlus />
              <span className="hidden min-[1101px]:inline">{t('Checkpoint')}</span>
            </Button>
          </div>
          <div className="hd-page-save">
            <div
              className={`hd-save-status ${saveNeedsAttention ? 'text-warning' : 'text-muted-foreground'}`}
              aria-live="polite"
              data-hd-save-status
              data-hd-recovery-state={recoveryState}
              title={`${status}${auxiliaryDirty ? t('；{drafts}草稿请在对应面板保存', { drafts: draftKinds.join(locale === 'en' ? ', ' : '、') }) : ''}`}
            >
              {state.saving || state.recovering ? (
                <Loader2 className="size-3 shrink-0 animate-spin" />
              ) : saveNeedsAttention ? (
                <AlertCircle className="size-3 shrink-0" />
              ) : drafts.length ? (
                <Circle className="size-3 shrink-0" />
              ) : (
                <Check className="size-3 shrink-0" />
              )}
              <span className="truncate">{status}</span>
            </div>
            {auxiliaryDirty && (
              <Button
                variant="ghost"
                size="xs"
                className="shrink-0 text-warning"
                aria-label={t('Review unsaved drafts')}
                title={draftKinds.join(locale === 'en' ? ', ' : '、')}
                data-hd-pending-drafts
                onClick={() => setPendingDraftsOpen(true)}
              >
                {t('Drafts ({count})', { count: draftKinds.length })}
              </Button>
            )}
            {!cutMode && (
              <Button
                variant="outline"
                size="sm"
                aria-label={t('保存页面')}
                title={t('Ctrl+S 保存所有页面修改；其他草稿请在对应面板保存')}
                disabled={readonly || busy}
                onClick={() => executeKeyboardCommand({ type: 'save' }, null)}
              >
                <Save />
                {t('保存页面')}
              </Button>
            )}
          </div>
          {!state.connected && (
            <span
              className="hd-connection-status text-warning"
              role="status"
              data-hd-connection-state="reconnecting"
              title={t('正在重新连接文档服务，本地草稿会保留')}
            >
              <RefreshCw className="size-3 shrink-0" />
              {t('正在重连')}
            </span>
          )}
          <span className="h-5 w-px shrink-0 bg-border" />
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="sm"
              aria-label={t('导出')}
              data-hd-export
              title={
                emptyPresentation
                  ? t('Add slides before exporting this Presentation.')
                  : auxiliaryDirty
                    ? t('Save or discard the pending drafts before exporting.')
                    : undefined
              }
              disabled={outputBusy || archiveBlocked}
              onClick={() => setExportOpen(true)}
            >
              {exporting ? <Loader2 className="animate-spin" /> : <Download />}
              {t('导出')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="default"
                    size="sm"
                    aria-label={t('Presentation menu')}
                    data-hd-presentation-menu
                    disabled={!page || !playbackPages.length || outputBusy || presentationBlocked}
                    title={
                      emptyPresentation
                        ? t('Add slides before presenting.')
                        : auxiliaryDirty
                          ? t('Save or discard the pending drafts before presenting.')
                          : undefined
                    }
                  />
                }
              >
                <Play />
                {t(hasOutputTracks ? 'Present with tracks' : '演示')}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  {hasOutputTracks && <DropdownMenuLabel>{t('With tracks')}</DropdownMenuLabel>}
                  <DropdownMenuItem
                    data-hd-present-from="beginning"
                    onClick={() =>
                      executeKeyboardCommand({ type: 'present', fromCurrent: false }, null)
                    }
                  >
                    {t('From beginning')}
                    <DropdownMenuShortcut>F5</DropdownMenuShortcut>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-hd-present-from="current"
                    onClick={() =>
                      executeKeyboardCommand({ type: 'present', fromCurrent: true }, null)
                    }
                  >
                    {t('From current slide')}
                    <DropdownMenuShortcut>Shift+F5</DropdownMenuShortcut>
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                {hasOutputTracks && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>{t('Source slides only')}</DropdownMenuLabel>
                      <DropdownMenuItem
                        data-hd-present-source-from="beginning"
                        onClick={() => launchPresentation(false, undefined, false)}
                      >
                        {t('From beginning')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-hd-present-source-from="current"
                        onClick={() => launchPresentation(true, undefined, false)}
                      >
                        {t('From current slide')}
                      </DropdownMenuItem>
                    </DropdownMenuGroup>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('Workspace settings')}
              title={t('Workspace settings')}
              onClick={() => setSettingsOpen(true)}
            >
              <Settings2 />
            </Button>
          </div>
        </div>
      </header>
      <div
        role="status"
        data-hd-checkpoint-result
        className="pointer-events-none absolute right-4 bottom-10 z-40 max-w-[calc(100%-2rem)] rounded-md border bg-card px-3 py-2 text-xs font-medium shadow-sm empty:hidden"
      >
        {checkpointNotice}
      </div>
      {!paintSession && liveDrawing && (
        <div
          data-hd-live-drawing-status
          role="status"
          className="flex items-center justify-between gap-2 border-b border-border bg-brand-soft px-3 py-1 text-xs"
        >
          <span>
            {liveDrawing.status === 'unresolved'
              ? locale.startsWith('zh')
                ? `AI 绘画保存尚未确认 · ${liveDrawing.strokes.length} 笔 · 可重试或下载草稿`
                : `Agent drawing save unconfirmed · ${liveDrawing.strokes.length} strokes · retry or download the draft`
              : liveDrawing.status === 'conflicted' ||
                  liveDrawing.pageId !== page?.pageId ||
                  liveDrawing.pageRevision !== page?.pageRevision
                ? locale.startsWith('zh')
                  ? `AI 绘画草稿已保留 · ${liveDrawing.strokes.length} 笔 · 原页面已变化`
                  : `Agent drawing draft retained · ${liveDrawing.strokes.length} strokes · original slide changed`
                : locale.startsWith('zh')
                  ? `AI 正在画 · ${liveDrawing.strokes.length} 笔`
                  : `Agent is drawing · ${liveDrawing.strokes.length} strokes`}
          </span>
          <div className="flex shrink-0 gap-1">
            {liveDrawing.status === 'unresolved' && (
              <Button
                size="xs"
                variant="outline"
                onClick={() =>
                  void run(async () => {
                    const receipt = await backend.retryLiveDrawing(liveDrawing.sessionId);
                    await client.recordExternalCommit(receipt);
                  })
                }
              >
                {locale.startsWith('zh') ? '重试保存' : 'Retry save'}
              </Button>
            )}
            {liveDrawing.strokes.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  const url = URL.createObjectURL(
                    new Blob([JSON.stringify(liveDrawing, null, 2)], {
                      type: 'application/json',
                    }),
                  );
                  const link = document.createElement('a');
                  link.href = url;
                  link.download = `drawing-${liveDrawing.sessionId}.json`;
                  link.click();
                  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                }}
              >
                {locale.startsWith('zh') ? '下载草稿' : 'Download draft'}
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              disabled={liveDrawing.status === 'finishing'}
              onClick={() => void run(() => backend.stopLiveDrawing(liveDrawing.sessionId))}
            >
              {liveDrawing.strokes.length
                ? locale.startsWith('zh')
                  ? '丢弃绘画'
                  : 'Discard drawing'
                : locale.startsWith('zh')
                  ? '停止'
                  : 'Stop drawing'}
            </Button>
          </div>
        </div>
      )}

      {(recoveryState || uiError || state.error || presentationIssue) && (
        <div
          className="flex shrink-0 flex-wrap items-start gap-2 border-b border-amber-300/50 bg-amber-50 px-4 py-2 text-xs text-amber-900 dark:bg-amber-950/35 dark:text-amber-100"
          role="alert"
          data-hd-recovery={recoveryState}
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <div className="min-w-48 flex-1">
            {recoveryState ? (
              <>
                <p>
                  {state.recovering
                    ? t('正在核对并恢复这次保存，本地草稿会保留。')
                    : state.error?.code === 'RECOVERY_REQUIRED'
                      ? t(
                          '文件或保存记录与预期不一致，恢复已停止。请先复制待保存页面，再检查文件冲突与恢复详情。',
                        )
                      : t(
                          '有一次保存尚未完成，本地草稿已保留。若文件仍被其他程序占用，请先关闭占用，再恢复保存。完成后即可关闭或切换项目。',
                        )}
                </p>
                {(uiError || state.error) && (
                  <details className="mt-1 break-words">
                    <summary className="cursor-pointer">{t('查看恢复详情')}</summary>
                    <p className="mt-1 whitespace-pre-wrap">
                      {t(uiError || state.error?.message || '')}
                    </p>
                  </details>
                )}
              </>
            ) : (
              t(uiError || state.error?.message || presentationIssue || '')
            )}
          </div>
          {recoveryState && (
            <>
              <Button
                size="xs"
                variant="outline"
                aria-label={t('恢复未完成保存')}
                disabled={state.saving}
                onClick={recoverPending}
              >
                <RefreshCw className={state.recovering ? 'animate-spin' : undefined} />
                {state.recovering ? t('正在恢复保存…') : t('恢复未完成保存')}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={!drafts.length && !state.canRetry}
                title={t('复制本地页面草稿与原始保存请求，保留未确认的内容')}
                onClick={copyPendingWork}
              >
                <Copy />
                {t('复制待保存页面')}
              </Button>
            </>
          )}
          {state.canRetry && !recoveryState && (
            <Button
              size="xs"
              variant="outline"
              disabled={state.saving}
              onClick={() => void run(() => client.retryPending())}
            >
              {t('重试同一次保存')}
            </Button>
          )}
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              setUiError(null);
              void client.refresh();
            }}
          >
            {t('检查最新状态')}
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        <aside
          className={`hd-navigation relative ${cutMode || ((workspaceView === 'browse' || workspaceView === 'outline') && leftTab === 'pages') || navigationCollapsed || canvasFocus ? 'hidden' : 'flex'} shrink-0 flex-col border-r border-border bg-sidebar`}
          style={{ width: navigationWidth }}
          aria-label={t('项目导航')}
          data-hd-sidebar-state={leftTab}
          data-hd-focus-region="navigation"
          tabIndex={-1}
        >
          <div className="hd-navigation-tabs flex h-10 shrink-0 items-center gap-1 border-b border-border px-2">
            <Button
              variant={leftTab === 'pages' ? 'secondary' : 'ghost'}
              size="xs"
              className="min-w-0 px-2"
              aria-label={t('页面缩略图')}
              data-hd-editor-sidebar="pages"
              aria-pressed={leftTab === 'pages'}
              onClick={() => {
                setFilePreviewPath(null);
                setLeftTab('pages');
              }}
            >
              {t('页面')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    size="xs"
                    variant={leftTab === 'pages' ? 'ghost' : 'secondary'}
                    data-hd-resource-menu
                    aria-pressed={leftTab !== 'pages'}
                  />
                }
              >
                {leftTab === 'files' ? t('文件') : leftTab === 'assets' ? t('素材') : t('项目')}
                <ChevronDown className="size-3 shrink-0 opacity-70" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {(
                  [
                    ['project', '项目'],
                    ['assets', '素材'],
                    ['files', '文件'],
                  ] as const
                ).map(([tab, label]) => (
                  <DropdownMenuItem
                    key={tab}
                    data-hd-editor-sidebar={tab}
                    aria-current={leftTab === tab ? 'page' : undefined}
                    onClick={() => {
                      if (tab === 'assets') setFilePreviewPath(null);
                      setLeftTab(tab);
                    }}
                  >
                    {t(label)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              aria-label={t('收起项目导航')}
              title={t('收起项目导航')}
              onClick={() => setNavigationCollapsed(true)}
            >
              <PanelLeftClose />
            </Button>
          </div>
          <div className={leftTab === 'project' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
            <fieldset
              aria-label={locale.startsWith('zh') ? '项目面板' : 'Project views'}
              className="grid min-w-0 shrink-0 grid-cols-3 gap-1 border-b border-border px-2 py-1.5 text-xs"
            >
              {(
                [
                  ['overview', locale.startsWith('zh') ? '概览' : 'Overview'],
                  ['organize', locale.startsWith('zh') ? '编排' : 'Organize'],
                  ['rules', locale.startsWith('zh') ? '规则' : 'Rules'],
                ] as const
              ).map(([view, label]) => (
                <Button
                  key={view}
                  size="xs"
                  variant={projectView === view ? 'secondary' : 'ghost'}
                  aria-pressed={projectView === view}
                  onClick={() => setProjectView(view)}
                  data-hd-project-view-button={view}
                >
                  {label}
                  {view === 'organize' && projectDirty ? (
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-500" />
                  ) : null}
                </Button>
              ))}
            </fieldset>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div hidden={projectView !== 'rules'} data-hd-project-view="rules">
                <ProjectRules
                  guidance={snapshot.projectGuidance}
                  onOpenFile={openFilePreview}
                  refreshing={busy}
                  onRefresh={() => void run(async () => client.refresh())}
                />
              </div>
              <div hidden={projectView !== 'overview'} data-hd-project-view="overview">
                <ProjectOverview
                  snapshot={snapshot}
                  selectedPageId={selectedPageId}
                  selectedPresentationId={selectedPresentationId}
                  selectedOccurrenceId={selectedView?.occurrenceId}
                  onSelectPresentation={selectPresentation}
                  onSelectOccurrence={selectOccurrence}
                  onEditProject={showProjectEditor}
                />
              </div>
              <div hidden={projectView !== 'organize'} data-hd-project-view="organize">
                <ProjectPanel
                  snapshot={snapshot}
                  currentPageId={selectedPageId}
                  selectedPresentationId={selectedPresentationId}
                  onSelectPresentation={selectPresentation}
                  onSelectPage={(id) => {
                    selectMainPage(id);
                    if (workspaceView !== 'sections') setLeftTab('pages');
                  }}
                  onSelectOccurrence={selectOccurrence}
                  onApply={(operations, expected) => {
                    if (
                      paintScopeLocked.current ||
                      historyMutation.current ||
                      textComposing ||
                      timelineDirty ||
                      cutDraft
                    )
                      return Promise.reject(
                        new Error(
                          t(
                            'Save or discard the pending drafts before changing Project organization.',
                          ),
                        ),
                      );
                    return client.apply(operations, expected);
                  }}
                  sectionEditorRequest={sectionEditorRequest}
                  occurrenceNotesRequest={occurrenceNotesRequest}
                  sectionsTarget={sectionsTarget}
                  onManageSections={() => openSections()}
                  onCloseSections={() => switchWorkspaceView('edit')}
                  onInsertSectionTitle={(sectionId) =>
                    run(async () => {
                      if (readonly || busy || projectDirty || historyBusy)
                        throw new Error('Save or discard the Section draft first.');
                      await client.flushAll();
                      const current = client.getState().snapshot;
                      if (!current) throw new Error('The Project is no longer available.');
                      const section = resolveProjectSections(current).find(
                        (item) => item.section.id === sectionId,
                      );
                      const index = current.pages.findIndex(
                        (item) => item.pageId === section?.section.startPageId,
                      );
                      if (!section || index < 0)
                        throw new Error('The Section first Slide is unavailable.');
                      const result = await client.apply(
                        [
                          {
                            op: 'page.add',
                            afterPageId: current.pages[index - 1]?.pageId ?? null,
                            sectionId,
                            page: createSectionTitlePage(
                              current.size,
                              section.section.title,
                              `title-${crypto.randomUUID()}`,
                              typeof theme.textStyles?.title?.fontFamily === 'string'
                                ? theme.textStyles.title.fontFamily
                                : 'Arial',
                            ),
                          },
                        ],
                        { manifest: current.manifestRevision, metadata: current.metadataRevision },
                      );
                      if (result.createdPages[0]) selectMainPage(result.createdPages[0].pageId);
                    })
                  }
                  onDirtyChange={setProjectDirty}
                  loadVersions={(id) => backend.pageHistory(id)}
                  disabled={
                    !snapshot.writable ||
                    busy ||
                    paintActive ||
                    historyBusy ||
                    textComposing ||
                    timelineDirty ||
                    !!cutDraft
                  }
                />
              </div>
            </div>
          </div>
          {leftTab === 'assets' && (
            <AssetLibrary
              loadAssets={loadAssets}
              refreshKey={`${snapshot.epoch}:${snapshot.sequence}`}
              selectedPageId={selectedPageId}
              disabled={readonly || busy || !page}
              onSelectUsage={(usage) => {
                if (timelineDirty) {
                  setUiError('请先保存或还原时间线中的修改。');
                  return;
                }
                selectMainPage(usage.pageId);
                if (usage.elementId) setSelectedIds([usage.elementId]);
              }}
              onImport={importImages}
              onInsert={insertLibraryAsset}
              onReplace={async (usage, file) => {
                if (readonly || busy || !usage.elementId) throw new Error('当前引用暂不可修改。');
                setImportingImages(true);
                try {
                  const asset = await backend.importImage(file);
                  await client.apply(
                    [
                      {
                        op: 'element.patch',
                        pageId: usage.pageId,
                        elementId: usage.elementId,
                        set: { src: asset.path, sourceName: asset.name },
                      },
                    ],
                    { pages: { [usage.pageId]: usage.pageRevision } },
                  );
                } finally {
                  setImportingImages(false);
                }
              }}
            />
          )}
          {leftTab === 'pages' && !selectedPresentationId && sectionsNeedRepair && (
            <div
              className="space-y-1 border-b border-amber-300/40 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:bg-amber-950/25 dark:text-amber-100"
              role="status"
              data-hd-section-issue
            >
              <p>{t('Section boundaries need attention. Slides are still available below.')}</p>
              <Button
                size="xs"
                variant="outline"
                onClick={() => {
                  openSections();
                }}
              >
                {t('Review Sections')}
              </Button>
            </div>
          )}
          {leftTab === 'files' ? (
            <PptdProjectTree
              backend={backend}
              snapshot={snapshot}
              currentPageId={selectedPageId}
              onSelectPage={selectMainPage}
              onPreviewFile={(node, pin) => openFilePreview(node.path, pin)}
            />
          ) : leftTab === 'pages' ? (
            <PptdThumbnailRail
              onEditSection={selectedPresentationId ? undefined : (id) => openSections(id)}
              onManageSections={selectedPresentationId ? undefined : () => openSections()}
              pages={allViewPages}
              sections={selectedPresentationId ? [] : thumbnailSections}
              size={snapshot.size}
              theme={theme}
              currentPageId={selectedPageId}
              currentOccurrenceId={selectedView?.occurrenceId}
              disabled={readonly || busy || !!selectedPresentationId}
              tombstones={
                selectedPresentationId
                  ? []
                  : Object.entries(snapshot.metadata.slides).filter(
                      ([, item]) => item.state === 'tombstone',
                    )
              }
              onSelect={selectPage}
              renderPageActivity={(item) => (
                <PageAgentStatus
                  items={pageActivity.byPage[item.pageId] ?? []}
                  compact
                  pinned={!!item.versionId}
                  onOpen={() => openPageActivity(item.pageId)}
                />
              )}
              onAdd={() =>
                void apply([
                  {
                    op: 'page.add',
                    afterPageId: selectedPageId,
                    page: { pageType: 'content', elements: [], notes: '' },
                  },
                ])
              }
              onInsert={selectedPresentationId ? undefined : insertAtBoundary}
              onCreateSection={
                selectedPresentationId
                  ? undefined
                  : (boundary) => {
                      if (projectDirty) {
                        setUiError(
                          'Save or discard the Project organization draft before creating a Section here.',
                        );
                        showProjectEditor();
                      } else setSectionBoundary(boundary);
                    }
              }
              onDuplicate={(pageId) => void apply([{ op: 'page.duplicate', pageId }])}
              onRemove={(pageId) => void apply([{ op: 'page.remove', pageId }])}
              onVisibility={
                selectedPresentationId
                  ? undefined
                  : (pageId, hidden) =>
                      void apply([{ op: 'metadata.patch', pageId, set: { hidden } }])
              }
              onHistory={(id) => openHistory(id)}
              onShowFile={(pageId) => {
                selectPage(pageId);
                setLeftTab('files');
              }}
              onMove={moveAtBoundary}
              onRestore={(pageId) =>
                void run(async () => {
                  await client.apply([{ op: 'page.restore', pageId, afterPageId: selectedPageId }]);
                  selectPage(pageId);
                })
              }
            />
          ) : null}
          <PanelResizeHandle
            label="Resize Project navigation"
            value={navigationWidth}
            min={240}
            max={440}
            axis="x"
            onChange={setNavigationWidth}
          />
        </aside>
        {!cutMode && navigationCollapsed && !canvasFocus && (
          <div className="hd-collapsed-panel border-r">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('展开项目导航')}
              title={t('展开项目导航')}
              onClick={() => {
                setCompactDock('navigation');
                setNavigationCollapsed(false);
              }}
            >
              <PanelLeftOpen />
            </Button>
          </div>
        )}
        <main
          className="flex min-w-0 flex-1 flex-col"
          onDragOver={(event) => {
            if (filePreviewPath || !editingWorkspace) {
              event.preventDefault();
              return;
            }
            if (
              event.dataTransfer.types.includes('Files') ||
              event.dataTransfer.types.includes('application/x-huandeng-asset')
            ) {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(event) => {
            if (filePreviewPath || !editingWorkspace) {
              event.preventDefault();
              return;
            }
            const internal = event.dataTransfer.getData('application/x-huandeng-asset');
            if (internal) {
              event.preventDefault();
              if (!page || readonly || busy || importingImages) return;
              setImportingImages(true);
              const rect = document
                .querySelector('[data-hd-editor-canvas] [data-pptd-page]')
                ?.getBoundingClientRect();
              const point =
                rect && rect.width > 0 && rect.height > 0
                  ? {
                      x: ((event.clientX - rect.left) * snapshot.size[0]) / rect.width,
                      y: ((event.clientY - rect.top) * snapshot.size[1]) / rect.height,
                    }
                  : undefined;
              void run(async () => {
                try {
                  const payload = JSON.parse(internal) as { path?: unknown };
                  if (typeof payload.path !== 'string' || payload.path.length > 512)
                    throw new Error('Choose an available image to place.');
                  const result = await backend.assets({
                    query: payload.path,
                    kind: 'image',
                    limit: 200,
                  });
                  const asset = result.items.find(
                    (item) => item.path === payload.path && item.status === 'available',
                  );
                  if (!asset) throw new Error('Choose an available image to place.');
                  const dimensions = await new Promise<{ width: number; height: number }>(
                    (resolve, reject) => {
                      const image = new Image();
                      const timer = setTimeout(
                        () => reject(new Error('Unable to load this image.')),
                        30000,
                      );
                      image.onload = () => {
                        clearTimeout(timer);
                        resolve({ width: image.naturalWidth, height: image.naturalHeight });
                      };
                      image.onerror = () => {
                        clearTimeout(timer);
                        reject(new Error('Unable to load this image.'));
                      };
                      image.src = assetVersionUrl(pptdAssetUrl(asset.path), asset.previewRevision);
                    },
                  );
                  await insertLibraryAsset(asset, dimensions, point);
                } finally {
                  setImportingImages(false);
                }
              });
              return;
            }
            const files = Array.from(event.dataTransfer.files);
            if (files.length) {
              event.preventDefault();
              importImages(files);
            }
          }}
        >
          <WorkspaceDocumentTabs
            files={openFilePreviews}
            temporaryPath={fileDocuments.temporary}
            onPin={(path) => openFilePreview(path)}
            activePath={filePreviewPath}
            onSelect={setFilePreviewPath}
            onClose={closeFilePreview}
          />
          <div
            className={filePreviewPath ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}
            data-hd-slide-document
            data-hd-current-workspace-view={workspaceView}
          >
            <div className="hd-workbench-bar flex h-9 shrink-0 items-center gap-1 border-b border-border bg-background px-2">
              <Button
                size="xs"
                variant={!cutMode ? 'secondary' : 'ghost'}
                aria-pressed={!cutMode}
                data-hd-workbench-mode="pages"
                disabled={cutMode && busy}
                onClick={() => changePosture('pages')}
              >
                {t(hasOutputTracks ? 'Source canvas' : 'Author slides')}
              </Button>
              <Button
                size="xs"
                variant={cutMode ? 'secondary' : 'ghost'}
                aria-pressed={cutMode}
                data-hd-workbench-mode="cut"
                onClick={() => changePosture('cut')}
              >
                {t('Cut Desk')}
              </Button>
              {cutMode ? (
                <div className="ml-auto flex min-w-0 items-center gap-2">
                  {selectedView?.versionId && (
                    <span
                      data-hd-cut-pinned-source
                      className="truncate text-xs text-muted-foreground"
                    >
                      {t('Pinned source version')}
                    </span>
                  )}
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={!selectedView || busy}
                    onClick={editCutOriginal}
                  >
                    <FilePenLine />
                    {t('Edit source slide')}
                  </Button>
                </div>
              ) : (
                <>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={<Button size="xs" variant="ghost" data-hd-page-tools />}
                    >
                      {t('Page tools')}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start">
                      {(
                        [
                          ['edit', 'Normal'],
                          ['browse', 'Browse'],
                          ['outline', 'Outline'],
                          ['sections', 'Sections'],
                          ['notes', 'Notes page'],
                          ['history', 'History'],
                        ] as const
                      ).map(([view, label]) => (
                        <DropdownMenuItem
                          key={view}
                          data-hd-workspace-view={view}
                          aria-current={workspaceView === view ? 'page' : undefined}
                          onClick={() =>
                            view === 'sections' ? openSections() : switchWorkspaceView(view)
                          }
                          disabled={
                            view !== workspaceView &&
                            (historyBusy ||
                              workspaceViewSwitchBlocked(
                                view === 'sections'
                                  ? storyDirty || chartDirty || timelineDirty
                                  : auxiliaryDirty,
                                textComposing,
                              ))
                          }
                        >
                          {t(label)}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <div className="ml-auto flex items-center gap-1">
                    <div className="hd-compact-dock-switch">
                      <Button
                        size="xs"
                        variant="ghost"
                        title={t('展开项目导航')}
                        aria-label={t('展开项目导航')}
                        data-hd-show-dock="navigation"
                        onClick={() => {
                          setCompactDock('navigation');
                          setNavigationCollapsed(false);
                        }}
                      >
                        <PanelLeftOpen />
                      </Button>
                      {editingWorkspace && (
                        <Button
                          size="xs"
                          variant="ghost"
                          title={t('展开对象属性')}
                          aria-label={t('展开对象属性')}
                          data-hd-show-dock="inspector"
                          onClick={() => {
                            setCompactDock('inspector');
                            setInspectorCollapsed(false);
                          }}
                        >
                          <PanelRightOpen />
                        </Button>
                      )}
                    </div>
                    <Button
                      size="xs"
                      variant="ghost"
                      className="shrink-0"
                      data-hd-design-quality
                      onClick={() => setDesignQualityOpen(true)}
                    >
                      {t('Design check')}
                    </Button>
                  </div>
                </>
              )}
            </div>
            {cutMode && cutSequenceRefreshing && !activePresentation ? (
              <div
                className="grid min-h-0 flex-1 place-items-center p-4 text-sm text-muted-foreground"
                role="status"
              >
                {presentationIssue
                  ? t(presentationIssue)
                  : locale.startsWith('zh')
                    ? '\u6b63\u5728\u52a0\u8f7d\u6f14\u8bb2\u2026'
                    : 'Loading presentation...'}
              </div>
            ) : cutSource ? (
              <CutDesk
                key={cutSource.presentationId ?? 'main'}
                source={cutSource}
                page={selectedView}
                sheet={cutSheet}
                draft={
                  cutDraft?.deckId === snapshot.deckId &&
                  cutDraft?.next.sequenceId === (cutSource.presentationId ?? null)
                    ? cutDraft
                    : null
                }
                onDraft={retainCutDraft}
                storageWarning={cutStorageWarning}
                canRetryDraft={
                  snapshot.writable &&
                  !cutSequenceRefreshing &&
                  !state.recoveryRequired &&
                  (!state.canRetry || (!!cutDraft && client.pendingFor(cutDraft.id)))
                }
                canDiscardDraft={!state.canRetry && !state.recoveryRequired && !state.saving}
                theme={theme}
                backend={backend}
                readonly={!snapshot.writable || state.canRetry || state.recoveryRequired}
                refreshing={cutSequenceRefreshing}
                externalBusy={busy}
                navigateRef={cutNavigate}
                saveRef={cutSaveRef}
                onSelect={(entry) => selectPage(entry.pageId, entry.occurrenceId)}
                undoOperationId={state.undoStack.at(-1)}
                onUndo={async (operationId) => !!(await client.history('undo', operationId))}
                onSave={(draft) => saveCutDraft(client, draft)}
              />
            ) : (
              <>
                {editingWorkspace &&
                  !paintSession &&
                  !liveDrawing &&
                  liveReceipt &&
                  liveReceipt.pageId === page?.pageId &&
                  !selectedView?.versionId && (
                    <div
                      data-hd-live-drawing-receipt
                      className="flex items-center justify-between gap-2 border-b border-border bg-brand-soft px-3 py-1 text-xs"
                    >
                      <span>
                        {locale.startsWith('zh') ? 'AI 绘画已保存' : 'Agent drawing saved'}
                      </span>
                      <Button
                        size="xs"
                        variant="ghost"
                        disabled={
                          busy || readonly || state.undoStack.at(-1) !== liveReceipt.operationId
                        }
                        onClick={() =>
                          void run(async () => {
                            if (await client.history('undo', liveReceipt.operationId))
                              setLiveReceipt(null);
                          })
                        }
                      >
                        {locale.startsWith('zh') ? '撤销 AI 绘画' : 'Undo Agent drawing'}
                      </Button>
                    </div>
                  )}
                {editingWorkspace && !paintSession && (
                  <Toolbar.Root
                    className="hd-editor-toolbar hd-toolbar-responsive hd-workbench-editor-tools flex min-h-10 min-w-0 shrink-0 flex-nowrap items-center gap-x-2 gap-y-1 border-b border-border bg-background px-2 py-1"
                    data-hd-focus-region="tools"
                    aria-label={locale.startsWith('zh') ? '幻灯片工具栏' : 'Slide tools'}
                  >
                    <DrawingToolbar
                      locale={locale}
                      insertionTool={insertionTool}
                      markupOpen={markupOpen}
                      canvasFocus={canvasFocus}
                      editBlockReason={
                        page && !snapshot.writable
                          ? t('只读模式')
                          : selectedView?.versionId
                            ? locale.startsWith('zh')
                              ? '历史版本'
                              : 'Saved version'
                            : timelineDirty
                              ? locale.startsWith('zh')
                                ? '先保存动画'
                                : 'Save animation first'
                              : undefined
                      }
                      canSelect={!readonly && !!page}
                      canDraw={!readonly && !busy && !!page}
                      onSelect={() => {
                        setInsertionTool(null);
                        setMarkupOpen(false);
                        focusEditorCanvas();
                      }}
                      onTool={chooseTool}
                      onFocus={() => setCanvasFocus((value) => !value)}
                    />
                    <ToolbarButton
                      variant="ghost"
                      size="sm"
                      data-hd-start-paint
                      aria-label={paintLabel}
                      title={paintLabel}
                      disabled={readonly || busy || !page || auxiliaryDirty}
                      onClick={() => void openPaint()}
                    >
                      <Brush />
                      <span className="hd-toolbar-label">
                        {locale.startsWith('zh') ? '绘画' : 'Paint'}
                      </span>
                    </ToolbarButton>
                    <div className="hd-toolbar-group" data-hd-toolbar-group="insert">
                      <ToolbarButton
                        variant="ghost"
                        size="sm"
                        aria-label={t('添加文本')}
                        title={t('文字 T · 在画布点击或拖拽放置')}
                        aria-pressed={insertionTool?.kind === 'text'}
                        disabled={readonly || busy || !page}
                        onClick={() =>
                          chooseTool(insertionTool?.kind === 'text' ? null : { kind: 'text' })
                        }
                      >
                        <Type />
                        <span className="hd-toolbar-label">{t('文字')}</span>
                      </ToolbarButton>
                      <MediaInsertMenu
                        disabled={readonly || busy || importingImages || !page}
                        onImage={() => imageInputRef.current?.click()}
                        onFigure={() => figureInputRef.current?.click()}
                        onVideo={() => videoInputRef.current?.click()}
                        onConvert={() => convertInputRef.current?.click()}
                      />
                      <ShapeInsertMenu
                        disabled={readonly || busy || !page}
                        active={insertionTool?.kind === 'shape' || insertionTool?.kind === 'line'}
                        onChoose={(tool) =>
                          chooseTool(
                            tool.kind === 'line' &&
                              insertionTool?.kind === 'line' &&
                              tool.curve === insertionTool.curve
                              ? null
                              : tool,
                          )
                        }
                        onInsertIcon={() => {
                          if (!page) return;
                          const element = createScienceElement(
                            'icon',
                            `node-${crypto.randomUUID()}`,
                            snapshot.size,
                          );
                          void run(async () => {
                            await client.apply([
                              { op: 'element.add', pageId: page.pageId, element },
                            ]);
                            setSelectedIds([element.elementId]);
                          });
                        }}
                      />
                    </div>
                    <div className="hd-toolbar-group" data-hd-toolbar-group="data">
                      <ScienceInsertMenu
                        size={snapshot.size}
                        disabled={readonly || busy || !page}
                        onInsert={(element) => {
                          if (!page) return;
                          void run(async () => {
                            await client.apply([
                              { op: 'element.add', pageId: page.pageId, element },
                            ]);
                            setSelectedIds([element.elementId]);
                          });
                        }}
                      />
                    </div>
                    <div
                      className="hd-toolbar-group hd-toolbar-selection"
                      data-hd-toolbar-group="selection"
                      hidden={
                        selectedElements.length < 2 &&
                        !selectedElements.some((item) => item.elementType === 'group')
                      }
                    >
                      <ToolbarButton
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('组合对象')}
                        title={t('组合 Ctrl+G')}
                        disabled={readonly || busy || selectedElements.length < 2}
                        onClick={() => groupSelection()}
                      >
                        <Group />
                      </ToolbarButton>
                      <ToolbarButton
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t('取消组合')}
                        title={t('取消组合 Ctrl+Shift+G')}
                        disabled={
                          readonly ||
                          busy ||
                          !selectedElements.some((item) => item.elementType === 'group')
                        }
                        onClick={() => groupSelection(true)}
                      >
                        <Ungroup />
                      </ToolbarButton>
                    </div>
                  </Toolbar.Root>
                )}
                {page && (
                  <PageScopeBar
                    snapshot={snapshot}
                    page={page}
                    presentationId={selectedPresentationId}
                    onMain={selectMainPage}
                    onOccurrence={selectOccurrence}
                    onOrganize={showProjectEditor}
                  />
                )}
                {page && (
                  <div className="hd-selected-page-agents" data-hd-selected-page-agents>
                    <PageAgentStatus
                      items={pageActivity.byPage[page.pageId] ?? []}
                      pinned={!!page.versionId}
                      onOpen={() => openPageActivity(page.pageId)}
                    />
                  </div>
                )}
                {conflict && (
                  <div
                    className="shrink-0 border-b border-warning-border bg-warning-soft px-4 py-3 text-warning"
                    data-hd-conflict
                  >
                    <p className="mb-2 text-xs">
                      {t('{message} 自动保存已暂停。', { message: t(conflict) })}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() => setConflictReviewPageId(selectedPageId)}
                      >
                        {t('Review differences')}
                      </Button>
                      <Button size="xs" variant="outline" onClick={copyDraft}>
                        <Copy />
                        {t('复制本地草稿')}
                      </Button>
                    </div>
                  </div>
                )}
                {selectedPageId && !conflict && client.hasDiscardedDraft(selectedPageId) && (
                  <div
                    className="flex shrink-0 items-center gap-3 border-b bg-muted/50 px-4 py-2 text-xs"
                    data-hd-recover-draft
                  >
                    <span>{t('A copy of your previous draft is available in this session.')}</span>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={state.saving || state.canRetry || state.recoveryRequired}
                      onClick={() =>
                        void run(async () => {
                          await client.restoreDiscardedDraft(selectedPageId);
                        })
                      }
                    >
                      {t('Recover draft')}
                    </Button>
                  </div>
                )}
                {insertionTool && (
                  <div
                    className={`flex shrink-0 items-center gap-2 border-b border-brand/15 bg-muted/40 px-3 text-xs text-muted-foreground ${insertionTool.kind === 'ink' ? 'min-h-8 flex-wrap py-1' : 'h-8'}`}
                    data-hd-insertion-hint
                  >
                    <MousePointer2 className="size-3.5" />
                    <span role="status">
                      {insertionTool.kind === 'ink'
                        ? t('按住鼠标绘制自由笔迹')
                        : insertionTool.kind === 'ink-eraser'
                          ? t('点击一笔以擦除，撤销可恢复')
                          : t('{tool}：点击放置，拖拽设置大小', {
                              tool: insertionLabel(insertionTool),
                            })}
                    </span>
                    {insertionTool.kind === 'ink' && (
                      <fieldset
                        className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-1.5"
                        data-hd-ink-options
                      >
                        <legend className="sr-only">{t('画笔设置')}</legend>
                        <select
                          className="h-7 bg-transparent px-1 text-xs"
                          aria-label={t('笔型')}
                          data-hd-ink-preset
                          value={inkStyle.preset}
                          onChange={(event) => {
                            const marker = event.currentTarget.value === 'marker';
                            setInkStyle({
                              preset: marker ? 'marker' : 'pen',
                              width: marker ? 18 : 5,
                              color: marker ? '#e4b524' : '#253c36',
                            });
                          }}
                        >
                          <option value="pen">{t('绘图笔')}</option>
                          <option value="marker">{t('荧光笔')}</option>
                        </select>
                        <InkSwatches
                          color={inkStyle.color}
                          onColor={(color) => setInkStyle({ ...inkStyle, color })}
                        />
                        <input
                          type="color"
                          aria-label={t('画笔颜色')}
                          title={t('画笔颜色')}
                          data-hd-ink-color
                          className="hd-ink-custom-color size-6 cursor-pointer rounded-md bg-transparent p-0"
                          value={inkStyle.color}
                          onChange={(event) =>
                            setInkStyle({ ...inkStyle, color: event.currentTarget.value })
                          }
                        />
                        <select
                          className="h-7 bg-transparent px-1 text-xs"
                          aria-label={t('画笔粗细')}
                          data-hd-ink-width
                          value={inkStyle.width}
                          onChange={(event) =>
                            setInkStyle({ ...inkStyle, width: Number(event.currentTarget.value) })
                          }
                        >
                          {[3, 5, 9, 12, 18, 26, 36].map((width) => (
                            <option key={width} value={width}>
                              {width} px
                            </option>
                          ))}
                        </select>
                      </fieldset>
                    )}
                    <span className="ml-auto text-[11px]">
                      {insertionTool.kind === 'ink-eraser'
                        ? t('Esc 退出橡皮擦')
                        : insertionTool.kind === 'ink'
                          ? t('Esc 退出绘图')
                          : t('Shift 约束 · Esc 取消')}
                    </span>
                  </div>
                )}
                {previewActive && (
                  <div
                    className="hd-preview-context flex shrink-0 items-center gap-3 border-b border-brand/15 bg-brand-soft px-4 py-1.5 text-xs"
                    data-hd-preview-context
                  >
                    <span className="flex shrink-0 items-center gap-1.5 font-medium text-brand">
                      <Clapperboard className="size-3.5" />
                      {t('动画预览')}
                    </span>
                    <span
                      className="min-w-0 flex-1 truncate text-muted-foreground"
                      title={
                        selectedIds.length
                          ? selectedIds.join(locale === 'en' ? ', ' : '、')
                          : t('当前页面')
                      }
                    >
                      {selectedIds.length === 1
                        ? t('对象 · {id}', { id: selectedIds[0] })
                        : selectedIds.length
                          ? t('已选 {count} 个对象', { count: selectedIds.length })
                          : t('当前页面')}
                    </span>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        setPreviewResetKey((key) => key + 1);
                        requestAnimationFrame(() => focusEditorCanvas(selectedIds[0]));
                      }}
                    >
                      {t('返回基础编辑')}
                    </Button>
                  </div>
                )}
                <div className="relative flex min-h-0 flex-1 flex-col">
                  {workspaceView === 'browse' || workspaceView === 'outline' ? (
                    <SectionBrowser
                      key={selectedPresentationId ?? 'main'}
                      display={workspaceView === 'outline' ? 'outline' : 'thumbnails'}
                      pages={allViewPages}
                      sections={thumbnailSections}
                      size={snapshot.size}
                      theme={theme}
                      currentPageId={selectedPageId}
                      currentOccurrenceId={selectedView?.occurrenceId}
                      presentation={!!selectedPresentationId}
                      disabled={busy || auxiliaryDirty || textComposing || previewActive}
                      readOnly={!snapshot.writable}
                      onAction={pageAction}
                      renderPageActivity={(item) => (
                        <PageAgentStatus
                          items={pageActivity.byPage[item.pageId] ?? []}
                          pinned={!!item.versionId}
                          onOpen={() => openPageActivity(item.pageId)}
                        />
                      )}
                      onSelect={selectPage}
                      onEdit={(id, occurrenceId) => {
                        if (switchWorkspaceView('edit')) selectPage(id, occurrenceId, 'canvas');
                      }}
                      onMove={moveAtBoundary}
                      onHistory={openHistory}
                      onManageSections={() => openSections()}
                    />
                  ) : workspaceView === 'sections' ? (
                    <div
                      ref={setSectionsTarget}
                      className="flex min-h-0 min-w-0 flex-1"
                      data-hd-sections-host
                      data-hd-focus-region="sections"
                      tabIndex={-1}
                    />
                  ) : workspaceView === 'history' ? (
                    renderPageHistory()
                  ) : workspaceView === 'notes' ? (
                    <NotesPageView
                      page={page}
                      size={snapshot.size}
                      theme={theme}
                      position={editingIndex + 1}
                      count={allViewPages.length}
                      navigatingDisabled={timelineDirty || textComposing}
                      onPrevious={() => stepPage(-1)}
                      onNext={() => stepPage(1)}
                      value={page?.data.notes ?? ''}
                      disabled={readonly}
                      presentation={!!selectedPresentationId}
                      onChange={onNotesChange}
                      onComposition={onNotesComposition}
                      onEditOccurrence={showOccurrenceNotes}
                    />
                  ) : authoringPage ? (
                    <AuthoringWorkspace
                      controlsRef={canvasControlRef}
                      paint={
                        paintSession ? (
                          <PaintWorkspace
                            commandRef={paintCommandRef}
                            session={paintSession}
                            onClose={() => {
                              paintScopeLocked.current = false;
                              paintPageRef.current = null;
                              setPaintSession(null);
                            }}
                            onSave={savePaint}
                          />
                        ) : undefined
                      }
                      onZoom={setScale}
                      footer={
                        markupOpen && markupScope ? (
                          <MarkupPanel
                            key={markupScope.pageId}
                            marks={currentMarks}
                            scope={markupScope}
                            selectedId={activeMark}
                            draft={
                              markupDraft
                                ? {
                                    elementId: markupDraft.elementId,
                                    stale: !markIsCurrent(markupDraft, markupScope),
                                    strokes: markupPaths.length,
                                    full: markupStrokeFull,
                                    attachable: !!markupAttachable,
                                  }
                                : undefined
                            }
                            note={markupDraft?.note ?? ''}
                            busy={busy || readonly}
                            onAttach={() => {
                              if (markupDraft)
                                setMarkupDraft({
                                  ...markupDraft,
                                  elementId: markupDraft.elementId ? undefined : markupAttachable,
                                });
                            }}
                            onNote={(note) => {
                              if (markupDraft) setMarkupDraft({ ...markupDraft, note });
                            }}
                            onSave={() =>
                              void run(async () => {
                                if (!markupDraft) return;
                                await persistMarkup((marks) => {
                                  const target = client
                                    .getState()
                                    .snapshot?.pages.find(
                                      (item) => item.pageId === markupScope.pageId,
                                    );
                                  if (
                                    !target ||
                                    target.pageRevision !== markupDraft.pageRevision ||
                                    target.renderRevision !== markupDraft.renderRevision
                                  )
                                    throw new Error('The saved slide changed. Redraw the markup.');
                                  return [
                                    ...marks.filter((mark) => mark.id !== markupDraft.id),
                                    markupDraft,
                                  ];
                                });
                                setSelectedMark(markupDraft.id);
                                setMarkupDrafts((current) =>
                                  acknowledgeMarkupDraft(current, markupScope.pageId, markupDraft),
                                );
                              })
                            }
                            onCancel={() => setMarkupDraft()}
                            onClose={() => {
                              setMarkupOpen(false);
                              if (markupDirty) setPendingDraftsOpen(true);
                            }}
                            onSelect={setSelectedMark}
                            onPaint={(id) => void openPaint(markupScope, id)}
                            onResolve={(mark) =>
                              void run(() =>
                                persistMarkup((marks) =>
                                  marks.map((item) =>
                                    item.id === mark.id
                                      ? { ...item, resolved: !item.resolved }
                                      : item,
                                  ),
                                ),
                              )
                            }
                            onRemove={(id) =>
                              void run(() =>
                                persistMarkup((marks) => marks.filter((item) => item.id !== id)),
                              )
                            }
                          />
                        ) : undefined
                      }
                      emptySlideActions={
                        selectedPresentationId || busy
                          ? undefined
                          : {
                              onAddTitle: addStarterTitle,
                              onStory: () => {
                                setInspectorCollapsed(false);
                                setInspectorTab('story');
                              },
                              onConnect: () => setAgentConnectionOpen(true),
                            }
                      }
                      canvas={{
                        page: authoringPage,
                        size: snapshot.size,
                        theme,
                        selectedIds,
                        onSelect: setSelectedIds,
                        onCommand: (command) =>
                          executeKeyboardCommand(
                            command,
                            document.querySelector('[data-hd-editor-canvas]'),
                          ),
                        disabled: readonly,
                        insertionTool,
                        inkStyle,
                        inkSaving: busy,
                        liveDrawing:
                          liveDrawing &&
                          liveDrawing.pageId === page?.pageId &&
                          liveDrawing.pageRevision === page?.pageRevision &&
                          !presenting &&
                          !paintSession &&
                          !selectedView?.versionId
                            ? liveDrawing
                            : undefined,
                        markup:
                          (markupOpen || markupCapture) && markupScope
                            ? {
                                marks: markupCapture
                                  ? currentMarks.filter(
                                      (mark) => !mark.resolved && markIsCurrent(mark, markupScope),
                                    )
                                  : currentMarks,
                                selectedId: activeMark,
                                draft: markupPaths,
                                armed:
                                  !markupCapture &&
                                  !busy &&
                                  !readonly &&
                                  !markupStrokeFull &&
                                  (!markupDraft || markIsCurrent(markupDraft, markupScope)),
                                onDraw: drawMarkup,
                                label: markupLabel,
                              }
                            : undefined,
                        onEraseInk: eraseCanvasInk,
                        onPlace: placeElement,
                        autoEditId,
                        scale,
                        snapEnabled: snapping.enabled,
                        onScaleChange: setActualScale,
                        onPatch: patchElement,
                        onBegin: () => client.beginInteraction(authoringPage.pageId),
                        onEnd: () => void run(() => client.endInteraction(authoringPage.pageId)),
                        onCancel: (originals) =>
                          client.cancelInteraction(authoringPage.pageId, originals),
                        onFlush: () => void run(() => client.flushPage(authoringPage.pageId)),
                        onComposition: (composing) => {
                          setTextComposing(composing);
                          client.setComposing(authoringPage.pageId, composing);
                        },
                      }}
                      timelineOpen={timelineOpen}
                      timelineTarget={timelineTarget}
                      previewResetKey={previewResetKey}
                      timelineDisabled={
                        !snapshot.writable ||
                        !!authoringPage.versionId ||
                        busy ||
                        !snapshot.pages.some((item) => item.pageId === authoringPage.pageId)
                      }
                      onSelectTargets={setSelectedIds}
                      onTransitionChange={async (transition, expectedPageRevision) => {
                        const current = client
                          .getState()
                          .snapshot?.pages.find((item) => item.pageId === authoringPage.pageId);
                        if (!current || current.pageRevision !== expectedPageRevision)
                          throw new Error('页面已在别处改变，转场修改已保留，请还原后重试。');
                        return client.apply(
                          [{ op: 'page.transition.set', pageId: authoringPage.pageId, transition }],
                          { pages: { [authoringPage.pageId]: current.pageRevision } },
                        );
                      }}
                      onTimelineDirty={setTimelineDirty}
                      onPreviewModeChange={setPreviewActive}
                      onTimelineChange={async (timeline, expectedPageRevision) => {
                        const current = client
                          .getState()
                          .snapshot?.pages.find((item) => item.pageId === authoringPage.pageId);
                        if (!current)
                          throw new Error(
                            '来源主页面已被移除；动画草稿仍保留在此处，可复制或还原。',
                          );
                        if (current.pageRevision !== expectedPageRevision)
                          throw new Error(
                            '页面已在别处改变，当前动画草稿已保留。请先复制草稿，再还原到最新页面继续编辑。',
                          );
                        return client.apply(
                          [{ op: 'page.timeline.set', pageId: authoringPage.pageId, timeline }],
                          { pages: { [authoringPage.pageId]: current.pageRevision } },
                        );
                      }}
                    />
                  ) : (
                    <div className="grid h-full place-items-center">
                      <div className="max-w-sm px-6 text-center" data-hd-empty-collection>
                        {emptyPresentation && (
                          <h2 className="mb-2 text-base font-medium">
                            {
                              project?.presentations.find(
                                (item) => item.id === selectedPresentationId,
                              )?.title
                            }
                          </h2>
                        )}
                        <p className="mb-4 text-sm text-muted-foreground">
                          {selectedPresentationId
                            ? presentationLoading
                              ? t('正在读取演讲引用与固定版本…')
                              : t('在项目面板中为这份演讲添加章节或页面。')
                            : t('从一张空白页开始。')}
                        </p>
                        <Button
                          disabled={readonly || busy}
                          onClick={() =>
                            selectedPresentationId
                              ? showProjectEditor()
                              : void apply([{ op: 'page.add' }])
                          }
                        >
                          <Plus />
                          {selectedPresentationId ? t('编排演讲') : t('新增页面')}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
                <div className="hd-statusbar flex shrink-0 items-center gap-2 border-t border-border bg-background px-3 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate" title={page?.pageId} data-hd-slide-identity>
                    {page
                      ? `${t('Position')} ${editingIndex + 1} / ${allViewPages.length} · ${t('Slide ID')} ${page.shortCode ?? page.pageId}`
                      : t('No slide selected')}
                  </span>
                  {exportReport && (
                    <a
                      href={exportReport}
                      download
                      className="shrink-0 underline underline-offset-2"
                    >
                      {t('导出说明')}
                    </a>
                  )}
                  <span className="flex-1" />
                  {editingWorkspace && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('缩小画布')}
                        onClick={() => setScale(Math.max(0.15, (scale ?? actualScale) - 0.1))}
                      >
                        <Minus />
                      </Button>
                      <button
                        type="button"
                        className="min-w-12 font-mono text-[11px]"
                        title={t('点击适合窗口')}
                        onClick={() => setScale(undefined)}
                      >
                        {Math.round(actualScale * 100)}%
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t('放大画布')}
                        onClick={() => setScale(Math.min(3, (scale ?? actualScale) + 0.1))}
                      >
                        <Plus />
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        aria-label={t('适合窗口')}
                        title={t('Fit slide to available canvas space')}
                        onClick={() => setScale(undefined)}
                      >
                        {t('Fit')}
                      </Button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
          {openFilePreviews.map((path) => (
            <div
              key={path}
              className={filePreviewPath === path ? 'flex min-h-0 flex-1' : 'hidden'}
              data-hd-file-document={path}
            >
              <ProjectFilePreviewPanel
                backend={backend}
                path={path}
                active={filePreviewPath === path}
                refreshKey={
                  path === 'AGENTS.md'
                    ? (snapshot.projectGuidance?.revision ?? snapshot.projectGuidance?.status)
                    : undefined
                }
                onClose={() => closeFilePreview(path)}
                onShowProperties={() => setFilePreviewPath(null)}
              />
            </div>
          ))}
          {activityOpen && !presenting && !paintSession && (
            <PptdActivityPanel
              activity={projectActivity}
              currentReports={pageActivity.byPage}
              onSetup={() => setAgentConnectionOpen(true)}
              pageId={activityPageId}
              onClearPage={() => setActivityPageId(null)}
              pageLabels={Object.fromEntries(
                snapshot.pages
                  .filter((item) => item.state === 'active')
                  .map((item) => [
                    item.pageId,
                    item.shortCode ?? item.metadata.label ?? item.pageId,
                  ]),
              )}
              onSelectPage={(id) => {
                if (currentReviewTarget(snapshot, id)) selectMainPage(id);
              }}
              onReview={(operationId) => setOperationReview({ operationId, backend })}
              onProposals={() => setProposalsOpen(true)}
              onClose={() => setActivityOpen(false)}
            />
          )}
        </main>
        {page && (
          <div
            className={`hd-inspector-container relative shrink-0 ${!editingWorkspace || inspectorCollapsed || canvasFocus || paintSession || filePreviewPath ? 'hidden' : 'flex'}`}
            style={{ width: inspectorWidth }}
          >
            <PanelResizeHandle
              label="Resize Inspector"
              value={inspectorWidth}
              min={260}
              max={460}
              axis="x"
              direction={-1}
              onChange={setInspectorWidth}
            />
            <PptdInspector
              key={`${page.pageId}:${draftResetKey}`}
              tab={inspectorTab}
              onTabChange={(tab) => {
                if (timelineDirty && tab !== 'animation') {
                  setUiError(t('Apply or discard the animation draft first.'));
                  return;
                }
                const request = ++inspectorTabRequest.current;
                if (tab !== 'animation') {
                  setInspectorTab(tab);
                  return;
                }
                if (timelineOpen) return;
                void run(async () => {
                  await client.flushAll();
                  if (inspectorTabRequest.current !== request) return;
                  setInsertionTool(null);
                  setAutoEditId(null);
                  setInspectorTab(tab);
                });
              }}
              animationContent={
                <div ref={setTimelineTarget} data-hd-inspector-animation className="min-w-0" />
              }
              onCommand={(command) =>
                executeKeyboardCommand(command, document.querySelector('[data-hd-editor-canvas]'))
              }
              onCollapse={() => {
                if (timelineDirty || previewActive) {
                  setUiError(
                    t(
                      'Stop the preview or finish the animation draft before hiding the Inspector.',
                    ),
                  );
                  return;
                }
                setInspectorCollapsed(true);
              }}
              page={page}
              chartDrafts={chartDrafts[page.pageId]}
              onChartDraftChange={retainChartDraft}
              theme={theme}
              selectedIds={selectedIds}
              disabled={readonly}
              onSelect={setSelectedIds}
              onActivate={(id) => requestAnimationFrame(() => focusEditorCanvas(id))}
              onPatch={patchElement}
              onBegin={() => client.beginInteraction(page.pageId)}
              onEnd={() => void run(() => client.endInteraction(page.pageId))}
              onComposition={(composing) => {
                setTextComposing(composing);
                client.setComposing(page.pageId, composing);
              }}
              onAlign={align}
              onDistribute={distribute}
              onLayer={layer}
              onRemove={removeElements}
              storyContent={
                <>
                  <section
                    className="flex min-h-36 flex-col border-b"
                    data-hd-focus-region="notes"
                    tabIndex={-1}
                    aria-label={t('Speaker notes')}
                  >
                    <h2 className="px-3 pt-3 text-xs font-semibold">{t('Speaker notes')}</h2>
                    <NotesEditor
                      key={`${page.pageId}:${page.occurrenceId ?? ''}:${page.versionId ?? ''}`}
                      value={page.data.notes ?? ''}
                      disabled={readonly}
                      presentation={!!selectedPresentationId}
                      onChange={onNotesChange}
                      onComposition={onNotesComposition}
                      onEditOccurrence={showOccurrenceNotes}
                    />
                  </section>
                  <DesignIntentPanel
                    page={page}
                    draft={storyDrafts[page.pageId]}
                    onDraftChange={retainStoryDraft}
                    metadataRevision={snapshot.metadataRevision}
                    onApply={(operations, expected) => client.apply(operations, expected)}
                    disabled={readonly || busy}
                  />
                </>
              }
              checksContent={
                <TechnicalQaPanel
                  page={page}
                  projected={!page.versionId && client.pageIsProjected(page.pageId)}
                  size={snapshot.size}
                  diagnostics={snapshot.diagnostics}
                  onSelect={(id) => {
                    setSelectedIds([id]);
                    setInspectorTab('properties');
                  }}
                />
              }
            >
              <RecipePanel
                backend={backend}
                snapshot={snapshot}
                page={page}
                selectedIds={selectedIds}
                onSelectTitle={(id) => setSelectedIds([id])}
                onApply={(operations, expected) => client.apply(operations, expected)}
                disabled={readonly || busy}
              />
            </PptdInspector>
          </div>
        )}
        {page && editingWorkspace && !canvasFocus && inspectorCollapsed && !filePreviewPath && (
          <div className="hd-collapsed-panel border-l">
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={t('展开对象属性')}
              title={t('展开对象属性')}
              onClick={() => {
                setCompactDock('inspector');
                setInspectorCollapsed(false);
              }}
            >
              <PanelRightOpen />
            </Button>
          </div>
        )}
      </div>
      {sectionBoundary && (
        <CreateSectionDialog
          snapshot={snapshot}
          boundary={sectionBoundary}
          disabled={readonly || busy || projectDirty}
          onClose={() => setSectionBoundary(null)}
          onCreate={async (definition) => {
            if (readonly || busy || projectDirty)
              throw new Error(
                'Save or discard the Project organization draft before creating a Section here.',
              );
            await client.flushAll();
            const current = client.getState().snapshot;
            if (!current) throw new Error('The Project is no longer available.');
            if (insertionBoundaryIndex(current.pages, sectionBoundary) === null)
              throw new Error('Slide order changed. Choose the insertion point again.');
            const section = {
              id: definition.id,
              title: definition.title,
              frontMatter: definition.frontMatter,
            };
            const operations: PptdOperation[] = definition.insertCover
              ? [
                  {
                    op: 'page.add',
                    afterPageId: sectionBoundary.afterPageId,
                    section,
                    page: createSectionTitlePage(
                      current.size,
                      definition.title,
                      `title-${crypto.randomUUID()}`,
                      typeof theme.textStyles?.title?.fontFamily === 'string'
                        ? theme.textStyles.title.fontFamily
                        : 'Arial',
                    ),
                  },
                ]
              : [
                  {
                    op: 'project.replace',
                    project: sectionAtBoundary(current, sectionBoundary, section),
                  },
                ];
            const result = await client.apply(operations, {
              manifest: current.manifestRevision,
              metadata: current.metadataRevision,
            });
            if (result.createdPages[0]) selectPage(result.createdPages[0].pageId);
          }}
        />
      )}
      <DesignQualityDialog
        open={designQualityOpen}
        onOpenChange={setDesignQualityOpen}
        backend={backend}
        snapshot={snapshot}
        onSelectPage={selectMainPage}
      />
      <WorkspaceSettings
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        navigation={!navigationCollapsed}
        inspector={!filePreviewPath && !inspectorCollapsed}
        notes={notesOpen}
        onNavigation={(value) => setNavigationCollapsed(!value)}
        onInspector={(value) => {
          if (!value && (timelineDirty || previewActive)) return;
          setInspectorCollapsed(!value);
          if (value) {
            setFilePreviewPath(null);
          }
        }}
        onNotes={(value) => {
          if (timelineDirty) return;
          if (value) {
            setFilePreviewPath(null);
            setInspectorCollapsed(false);
            setInspectorTab('story');
          } else if (inspectorTab === 'story') {
            setInspectorTab('properties');
          }
        }}
        onKeyboard={() => {
          setSettingsOpen(false);
          setKeyboardHelpOpen(true);
        }}
        onReset={() => {
          setNavigationWidth(288);
          setInspectorWidth(300);
          setFileDocuments(emptyFileDocuments);
          setNavigationCollapsed(false);
          setInspectorCollapsed(false);
          if (!timelineDirty) setInspectorTab('properties');
          setScale(undefined);
        }}
        snapping={{
          enabled: snapping.enabled,
          disabled: !snapping.ready || snapping.saving || previewActive,
          onChange: (next) => void run(() => snapping.change(next)),
        }}
      />
      {desktopHost() && snapshot.capabilities?.includes('tablet-companion') && (
        <TabletCompanionDialog
          open={tabletCompanionOpen}
          onOpenChange={setTabletCompanionOpen}
          backend={backend}
          pageLabel={page?.shortCode ?? undefined}
          scope={
            page &&
            !readonly &&
            !filePreviewPath &&
            !busy &&
            !auxiliaryDirty &&
            !state.drafts[page.pageId] &&
            !state.saving &&
            snapshot.identityPersisted
              ? {
                  deckId: snapshot.deckId,
                  pageId: page.pageId,
                  pageRevision: page.pageRevision,
                  renderRevision: page.renderRevision,
                }
              : undefined
          }
        />
      )}
      <AgentConnectionDialog
        open={agentConnectionOpen}
        onOpenChange={(open) => {
          setAgentConnectionOpen(open);
        }}
        activity={projectActivity}
        deckId={snapshot.deckId}
        startWithCanvas
        markupOpen={markupOpen}
        onMarkup={
          markupScope && !readonly && !busy && !filePreviewPath
            ? () => {
                setAgentConnectionOpen(false);
                setInsertionTool(null);
                setMarkupOpen((value) => !value);
                requestAnimationFrame(() => focusEditorCanvas());
              }
            : undefined
        }
        projectTitle={snapshot.title}
        onOpenPaint={
          page && !readonly && !busy && !filePreviewPath && !auxiliaryDirty && !paintLaunching
            ? (target) => {
                setAgentConnectionOpen(false);
                void openPaint(target);
              }
            : undefined
        }
        canvasScope={drawingHandoffScope}
        pageLabels={Object.fromEntries(
          snapshot.pages.map((item) => [item.pageId, item.shortCode ?? item.pageId]),
        )}
        onReview={(operationId) => setOperationReview({ operationId, backend })}
        onOpenActivity={() => {
          setActivityPageId(null);
          setActivityOpen(true);
        }}
      />
      <Dialog
        open={cutMode && cutHistoryOpen}
        onOpenChange={(open, details) => {
          if (!open && (historyMutation.current || textComposing)) details.cancel();
          else setCutHistoryOpen(open);
        }}
      >
        <DialogContent
          data-hd-cut-history
          aria-describedby={undefined}
          showCloseButton={!historyPage}
          finalFocus={historyTrigger}
          className="flex h-[min(780px,calc(100dvh-3rem))] max-w-[min(960px,calc(100%-2rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(960px,calc(100%-2rem))]"
        >
          <DialogTitle className="sr-only">{t('当前页历史版本')}</DialogTitle>
          {renderPageHistory(true)}
        </DialogContent>
      </Dialog>
      <KeyboardHelpDialog open={keyboardHelpOpen} onOpenChange={setKeyboardHelpOpen} />
      <Dialog open={pendingDraftsOpen} onOpenChange={setPendingDraftsOpen}>
        <DialogContent className="max-h-[85dvh] overflow-auto">
          <DialogHeader>
            <DialogTitle>{t('未保存的编辑草稿')}</DialogTitle>
            <DialogDescription>
              {t('草稿在切页时保留。返回原对象完成编辑，或先复制文字；放弃只删除这份待保存草稿。')}
            </DialogDescription>
          </DialogHeader>
          {liveDrawing &&
            (liveDrawing.strokes.length > 0 || liveDrawing.status === 'finishing') && (
              <section className="space-y-2 border-t pt-3">
                <h3 className="text-sm">
                  {locale.startsWith('zh') ? 'AI 绘画草稿' : 'Agent drawing draft'}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {locale.startsWith('zh')
                    ? '绘画草稿已保留。关闭此面板后，可在顶部下载、重试或明确丢弃。'
                    : 'The drawing draft is retained. Close this panel to download, retry, or explicitly discard it from the drawing bar.'}
                </p>
                <Button size="xs" onClick={() => setPendingDraftsOpen(false)}>
                  {locale.startsWith('zh') ? '查看绘画草稿' : 'Review drawing draft'}
                </Button>
              </section>
            )}
          {figureCandidate && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-sm">
                {locale.startsWith('zh') ? '待审阅的图形' : 'Figure awaiting review'}
              </h3>
              <Button
                size="xs"
                disabled={importingImages}
                onClick={() => {
                  selectMainPage(figureCandidate.pageId);
                  setPendingDraftsOpen(false);
                }}
              >
                {locale.startsWith('zh') ? '返回图形审阅' : 'Return to figure review'}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={importingImages}
                onClick={() => setFigureCandidate(null)}
              >
                {locale.startsWith('zh') ? '放弃图形预览' : 'Discard figure preview'}
              </Button>
            </section>
          )}
          {paintActive && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-sm">{paintLabel}</h3>
              <p className="text-xs text-muted-foreground">
                {locale.startsWith('zh')
                  ? '\u8bf7\u8fd4\u56de\u753b\u677f\u4fdd\u5b58\u6216\u653e\u5f03\u753b\u7a3f\uff0c\u518d\u79bb\u5f00\u7ed8\u753b\u3002'
                  : 'Return to painting, save or discard its draft, then leave painting.'}
              </p>
              <Button size="xs" onClick={() => setPendingDraftsOpen(false)}>
                {locale.startsWith('zh') ? '\u8fd4\u56de\u7ed8\u753b' : 'Return to painting'}
              </Button>
            </section>
          )}
          {Object.entries(markupDrafts).map(([id, draft]) => (
            <section key={`markup:${id}`} className="space-y-2 border-t pt-3">
              <h3 className="text-sm">
                {snapshot.metadata.slides[id]?.label ?? id} · {markupLabel}
              </h3>
              <Textarea readOnly value={draft.note ?? ''} aria-label={markupLabel} />
              <Button
                size="xs"
                disabled={
                  paintActive || timelineDirty || textComposing || historyBusy || !!cutDraft
                }
                onClick={() => {
                  selectMainPage(id);
                  setPosture('pages');
                  setWorkspaceView('edit');
                  setMarkupOpen(true);
                  setInsertionTool(null);
                  setPendingDraftsOpen(false);
                }}
              >
                {locale.startsWith('zh') ? '\u8fd4\u56de\u9875\u9762' : 'Return to slide'}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                disabled={paintActive}
                onClick={() =>
                  setMarkupDrafts((before) => {
                    const next = { ...before };
                    delete next[id];
                    return next;
                  })
                }
              >
                {locale.startsWith('zh')
                  ? '\u653e\u5f03\u6279\u6ce8\u8349\u7a3f'
                  : 'Discard markup draft'}
              </Button>
            </section>
          ))}
          {cutDraft && (
            <section className="space-y-2 border-t pt-3">
              <TrackRecovery
                draft={cutDraft}
                reason={presentationIssue ? t(presentationIssue) : null}
                canRetry={false}
                canDiscard={!state.saving && !state.canRetry && !state.recoveryRequired}
                storageWarning={cutStorageWarning}
                onRetry={async () => {}}
                onDiscard={() => retainCutDraft(null)}
              />
              <Button
                size="xs"
                onClick={() => {
                  setPendingDraftsOpen(false);
                  showDraftSequence(cutDraft);
                }}
              >
                {t('Review track draft')}
              </Button>
            </section>
          )}
          {projectDirty && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-sm">{t('Project organization')}</h3>
              <p className="text-xs text-muted-foreground">
                {t('Review Sections and Presentations, then save or discard the Project draft.')}
              </p>
              <Button
                size="xs"
                onClick={() => {
                  setPendingDraftsOpen(false);
                  showProjectEditor();
                }}
              >
                {t('查看项目草稿')}
              </Button>
            </section>
          )}
          {timelineDirty && (
            <section className="space-y-2 border-t pt-3">
              <h3 className="text-sm">{t('Animation')}</h3>
              <Button
                size="xs"
                onClick={() => {
                  setPendingDraftsOpen(false);
                  setInspectorCollapsed(false);
                  setInspectorTab('animation');
                  requestAnimationFrame(() => {
                    const region = document.querySelector('[data-hd-keyboard-region="timeline"]');
                    region
                      ?.querySelector<HTMLElement>('button:not(:disabled)')
                      ?.focus({ preventScroll: true });
                  });
                }}
              >
                {t('查看动画草稿')}
              </Button>
            </section>
          )}
          {Object.entries(storyDrafts)
            .filter(([, draft]) => draft.dirty)
            .map(([id, draft]) => (
              <section key={`story:${id}`} className="space-y-2 border-t pt-3">
                <h3 className="text-sm">{snapshot.metadata.slides[id]?.label ?? id} · Story</h3>
                <Textarea
                  readOnly
                  aria-label={t('保留的 故事草稿')}
                  value={`${draft.purpose}\n\n${draft.keep}`}
                />
                <Button
                  size="xs"
                  disabled={
                    timelineDirty || paintActive || historyBusy || textComposing || !!cutDraft
                  }
                  onClick={() => {
                    if (
                      paintScopeLocked.current ||
                      historyMutation.current ||
                      timelineDirty ||
                      textComposing ||
                      cutDraft
                    )
                      return;
                    selectMainPage(id);
                    setFilePreviewPath(null);
                    setInspectorCollapsed(false);
                    setInspectorTab('story');

                    setPendingDraftsOpen(false);
                  }}
                >
                  {t('返回页面')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    retainStoryDraft(id, null);
                    setDraftResetKey((key) => key + 1);
                  }}
                >
                  {t('放弃这份 故事草稿')}
                </Button>
              </section>
            ))}
          {Object.entries(chartDrafts).flatMap(([id, entries]) =>
            Object.entries(entries).map(([elementId, draft]) => (
              <section key={`${id}:${elementId}`} className="space-y-2 border-t pt-3">
                <h3 className="text-sm">
                  {snapshot.metadata.slides[id]?.label ?? id} · {elementId}
                </h3>
                <Textarea readOnly aria-label={t('保留的图表数据草稿')} value={draft.value} />
                <Button
                  size="xs"
                  disabled={
                    timelineDirty || paintActive || historyBusy || textComposing || !!cutDraft
                  }
                  onClick={() => {
                    if (
                      paintScopeLocked.current ||
                      historyMutation.current ||
                      timelineDirty ||
                      textComposing ||
                      cutDraft
                    )
                      return;
                    selectMainPage(id);
                    setSelectedIds([elementId]);
                    setFilePreviewPath(null);
                    setInspectorCollapsed(false);
                    setInspectorTab('properties');

                    setPendingDraftsOpen(false);
                  }}
                >
                  {t('返回图表')}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    retainChartDraft(id, elementId, null);
                    setDraftResetKey((key) => key + 1);
                  }}
                >
                  {t('放弃这份图表草稿')}
                </Button>
              </section>
            )),
          )}
        </DialogContent>
      </Dialog>
      {renamingProject && (
        <ProjectTitleDialog
          title={renamingProject.title}
          onClose={() => setRenamingProject(null)}
          onSave={(title) =>
            client.apply([{ op: 'project.title.set', title }], {
              manifest: renamingProject.revision,
            })
          }
        />
      )}
      <input
        ref={convertInputRef}
        type="file"
        accept="video/mp4,.mp4"
        hidden
        aria-label="Convert MP4 to GIF"
        disabled={readonly || busy || !page}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importImages([file], true);
        }}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/mp4,.mp4"
        hidden
        aria-label={t('从设备导入视频')}
        disabled={readonly || busy || !page}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void importLocalVideo(file);
        }}
      />
      {figureCandidate && page && snapshot && figureCandidate.pageId === page.pageId && (
        <LocalFigureDialog
          candidate={figureCandidate}
          page={page}
          close={() => {
            figureRecognition.current?.abort();
            figureRecognition.current = null;
            setFigureCandidate(null);
          }}
          stop={() => figureRecognition.current?.abort()}
          insert={acceptLocalFigure}
          useOriginal={() => {
            const source = figureCandidate.source;
            setFigureCandidate(null);
            if (source) void importImages([source]);
          }}
        />
      )}
      <input
        ref={figureInputRef}
        type="file"
        accept=".cell.json,image/png,image/jpeg,image/webp"
        className="hidden"
        data-hd-local-figure-file
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void reviewLocalFigure(file);
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/svg+xml,image/webp"
        multiple
        hidden
        aria-label={t('从设备导入图片')}
        disabled={readonly || busy || !page}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = '';
          void importImages(files);
        }}
      />

      {paintFailure && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPaintFailure(undefined);
          }}
        >
          <DialogContent>
            <DialogTitle>{paintLabel}</DialogTitle>
            <DialogDescription role="alert">{paintFailure}</DialogDescription>
          </DialogContent>
        </Dialog>
      )}
      {operationReview?.backend === backend && (
        <OperationReviewDialog
          key={`${snapshot.deckId}:${operationReview.operationId}`}
          backend={backend}
          snapshot={snapshot}
          operationId={operationReview.operationId}
          open
          onOpenChange={(open) => {
            if (!open) setOperationReview(null);
          }}
          onNavigate={(id, elementId) => {
            if (timelineDirty) {
              setUiError('请先保存或还原时间线中的修改，再切换页面。');
              return;
            }
            const current = client.getState().snapshot;
            const target = current && currentReviewTarget(current, id, elementId);
            if (!target) return;
            selectMainPage(target.pageId);
            if (target.elementId) setSelectedIds([target.elementId]);
            setOperationReview(null);
          }}
        />
      )}

      {conflictReviewPageId && conflictDetails && (
        <ConflictReviewDialog
          key={`${conflictReviewPageId}:${conflictDetails.remote?.pageRevision}:${snapshot.metadataRevision}`}
          snapshot={snapshot}
          details={conflictDetails}
          blocked={state.saving || state.canRetry || state.recoveryRequired || !snapshot.writable}
          onClose={() => setConflictReviewPageId(null)}
          onCopy={async () => {
            await navigator.clipboard.writeText(
              JSON.stringify(conflictDetails.local.data, null, 2),
            );
          }}
          onDiscard={() => {
            client.discardDraft(conflictReviewPageId);
            setConflictReviewPageId(null);
            setUiError(null);
          }}
          onKeep={async (keepConflictingFields) => {
            if (!conflictDetails.remote) return;
            await client.rebaseDraftLatest(conflictReviewPageId, {
              expectedPageRevision: conflictDetails.remote.pageRevision,
              expectedMetadataRevision: snapshot.metadataRevision,
              keepConflictingFields,
            });
            setConflictReviewPageId(null);
          }}
        />
      )}
      {proposalsOpen && (
        <ProposalInboxDialog
          backend={backend}
          sequence={snapshot.sequence}
          blocked={
            projectHasDrafts ||
            state.saving ||
            state.canRetry ||
            state.recoveryRequired ||
            !snapshot.writable
          }
          onClose={() => setProposalsOpen(false)}
          onSaved={async (receipt) => {
            await client.recordExternalCommit(receipt);
            setProposalsOpen(false);
            setOperationReview({ operationId: receipt.operationId, backend });
          }}
        />
      )}
      <ExportDialog
        open={exportOpen}
        onOpenChange={setExportOpen}
        backend={backend}
        snapshot={outputSequence}
        projectSnapshot={snapshot}
        archiveBlocked={archiveBlocked}
        hasTracks={hasOutputTracks}
        page={page}
        blocked={presentationBlocked}
        beforeExport={beforeExport}
        onReport={setExportReport}
        onBusyChange={setExporting}
      />
      {presentationRun && playbackPage && (
        <PresentationView
          page={playbackPage}
          nextPage={nextPage}
          size={presentationRun.size}
          theme={(presentationRun.manifest.theme ?? {}) as PptdTheme}
          pageIndex={pageIndex}
          pageCount={viewPages.length}
          notesOpen={presenterNotesOpen}
          initialPosition={presentationEntries.current.get(presentationPageKey) ?? 'start'}
          sessionId={presentationSession}
          canStep={() => !pendingPresentationPage.current}
          onNotesToggle={() => setPresenterNotesOpen((open) => !open)}
          onStep={stepPage}
          onClose={closePresentation}
          controlsRef={presentationControls}
        />
      )}
      {snapshot.diagnostics.some((item) => item.severity === 'error') && (
        <div
          className="shrink-0 border-t bg-background px-4 py-1.5 text-[11px] text-muted-foreground"
          role="status"
        >
          {snapshot.diagnostics
            .filter((item) => item.severity === 'error')
            .map((item) => t(item.message))
            .join(' · ')}
        </div>
      )}
    </div>
  );
}
