import type { AuthoringAction } from './authoring-actions';
import type { PptdOperation } from './types';

export interface CapabilitySource {
  path: string;
  anchors: string[];
}

export type AuthoringInterface =
  | { kind: 'transaction'; operations: PptdOperation['op'][] }
  | { kind: 'authoring-plan'; actions: AuthoringAction['kind'][] }
  | {
      kind: 'http';
      method: 'GET' | 'POST';
      path: string;
      source: CapabilitySource;
      projectAction?: string;
    };

export interface AuthoringCapability {
  id: string;
  label: string;
  authority: 'writer' | 'writer-service' | 'api-only';
  ui: CapabilitySource[];
  interfaces: AuthoringInterface[];
  requirements: string[];
  checks: string[];
}

const core = 'packages/core/src/';
const source = (path: string, ...anchors: string[]): CapabilitySource => ({
  path: core + path,
  anchors,
});
const editor = (...anchors: string[]) => source('app/routes/huandeng.tsx', ...anchors);
const component = (name: string, ...anchors: string[]) =>
  source(`app/components/pptd/${name}.tsx`, ...anchors);
const tests = (...names: string[]) => names.map((name) => `${core}pptd/${name}.test.ts`);
const transaction = (...operations: PptdOperation['op'][]): AuthoringInterface => ({
  kind: 'transaction',
  operations,
});
const plan = (...actions: AuthoringAction['kind'][]): AuthoringInterface => ({
  kind: 'authoring-plan',
  actions,
});
const http = (
  method: 'GET' | 'POST',
  path: string,
  backendAnchor: string,
  projectAction?: string,
): AuthoringInterface => ({
  kind: 'http',
  method,
  path,
  source: source('app/lib/pptd-backend.ts', backendAnchor),
  ...(projectAction ? { projectAction } : {}),
});

/** Source-linked semantic actions. Check references describe coverage, not test outcomes. */
export const authoringCapabilities: AuthoringCapability[] = [
  {
    id: 'objects.create',
    label: 'Insert text, shapes, lines, paths, images, video, charts, tables, formulas and icons',
    authority: 'writer',
    ui: [
      editor("op: 'element.add'"),
      component('science-insert-menu', 'ScienceInsertMenu', 'createScienceElement'),
      component('shape-insert-menu', 'ShapeInsertMenu'),
      component('media-insert-menu', 'MediaInsertMenu'),
      component('drawing-toolbar', 'DrawingToolbar'),
    ],
    interfaces: [transaction('element.add')],
    requirements: [
      'Target page revision; unique element ID; import local assets before referencing them.',
    ],
    checks: tests('store', 'science-objects', 'export-science'),
  },
  {
    id: 'objects.properties',
    label:
      'Edit native object content, chart data/series, formula, icon, image crop, video and appearance',
    authority: 'writer',
    ui: [
      editor('const patchElement = useCallback'),
      component('inspector', 'PptdInspector', 'onPatch'),
      component('science-inspector', 'ChartProperties', 'IconProperties', 'onPatch'),
    ],
    interfaces: [transaction('element.patch')],
    requirements: ['Target page revision; focused dotted paths preserve unrelated source fields.'],
    checks: tests('store', 'science-objects', 'export-science'),
  },
  {
    id: 'objects.geometry',
    label: 'Move, resize, rotate, align to selection/slide and distribute',
    authority: 'writer',
    ui: [editor('const arrange =', 'const align =', 'const distribute =')],
    interfaces: [transaction('element.patch'), plan('transform', 'align', 'distribute')],
    requirements: [
      'Planner requires current page, metadata and manifest revisions; groups use writer geometry expansion.',
    ],
    checks: tests('authoring-actions', 'grouping-store'),
  },
  {
    id: 'objects.group',
    label: 'Group and ungroup selections while preserving flat member structure',
    authority: 'writer',
    ui: [editor('const groupSelection = useCallback')],
    interfaces: [
      transaction('element.add', 'element.patch', 'element.remove'),
      plan('group', 'ungroup'),
    ],
    requirements: [
      'Remove animations targeting the group itself before ungrouping; member animations remain.',
    ],
    checks: tests('authoring-actions', 'grouping-store'),
  },
  {
    id: 'objects.remove',
    label: 'Delete selections including group descendants',
    authority: 'writer',
    ui: [editor('const removeElements = useCallback')],
    interfaces: [transaction('element.remove'), plan('remove')],
    requirements: [
      'Target page revision; planner expands selection and orders group/member deletion.',
    ],
    checks: tests('authoring-actions', 'grouping-store', 'timeline-store'),
  },
  {
    id: 'objects.duplicate',
    label: 'Duplicate objects and groups with remapped animation targets',
    authority: 'writer',
    ui: [editor('duplicateElements', 'copiedTimelineTracks')],
    interfaces: [transaction('element.add', 'page.timeline.set'), plan('duplicate')],
    requirements: [
      'Target page revision; stable request ID gives deterministic planned element IDs.',
    ],
    checks: tests('authoring-actions', 'timeline-build-operations'),
  },
  {
    id: 'objects.copy-move',
    label: 'Copy or move native selections between pages in the same Project',
    authority: 'writer',
    ui: [editor('const copyElements = useCallback', 'copiedTimelineTracks')],
    interfaces: [transaction('element.add', 'element.remove', 'page.timeline.set'), plan('copy')],
    requirements: [
      'Source and destination page revisions; removeSource moves atomically; system clipboard state is a separate editor command.',
    ],
    checks: tests('authoring-actions', 'grouping-store'),
  },
  {
    id: 'objects.order',
    label: 'Move objects/groups forward, backward, to front or to back',
    authority: 'writer',
    ui: [editor('const layer = useCallback', "op: 'element.reorder'")],
    interfaces: [transaction('element.reorder'), plan('order')],
    requirements: [
      'Complete current element order is required by the raw operation; planner preserves group subtrees.',
    ],
    checks: tests('authoring-actions', 'grouping-store'),
  },
  {
    id: 'text.format',
    label: 'Rich text formatting and baseline font/color property changes',
    authority: 'writer',
    ui: [
      source('app/lib/pptd-object-actions.ts', 'textFormatPatches', 'textPropertyPatch'),
      component('object-context-menu', 'format-text', 'font-size', 'text-color'),
      component('inspector', 'PptdInspector'),
    ],
    interfaces: [transaction('element.patch'), plan('text.format', 'text.patch')],
    requirements: [
      'Use text.patch for baseline changes that also clear conflicting rich-text inline styles.',
    ],
    checks: tests('authoring-actions', 'export-text-format'),
  },
  {
    id: 'table.structure',
    label: 'Edit table cells, insert/remove rows or columns, merge and split cells',
    authority: 'writer',
    ui: [
      component(
        'science-inspector',
        'TableProperties',
        'changeTableSize',
        'mergeTableCells',
        'splitTableCell',
      ),
    ],
    interfaces: [
      transaction('element.patch'),
      plan('table.resize', 'table.cell', 'table.merge', 'table.split'),
    ],
    requirements: [
      'Canonical table element ID and page revision; edits preserve covered-cell and merged-span invariants.',
    ],
    checks: tests('authoring-actions', 'science-objects'),
  },
  {
    id: 'pages.structure',
    label: 'Create, duplicate, reorder, archive and restore Main pages',
    authority: 'writer',
    ui: [
      editor(
        "op: 'page.add'",
        "op: 'page.duplicate'",
        "op: 'page.move'",
        "op: 'page.remove'",
        "op: 'page.restore'",
      ),
    ],
    interfaces: [
      transaction('page.add', 'page.duplicate', 'page.move', 'page.remove', 'page.restore'),
    ],
    requirements: [
      'Current manifest/metadata and affected page revisions as required by the writer; created IDs come from the apply receipt.',
    ],
    checks: tests('store', 'project-model', 'page-history'),
  },
  {
    id: 'pages.relink',
    label: 'Repair a page file link (API operation; no dedicated editor control)',
    authority: 'api-only',
    ui: [],
    interfaces: [transaction('page.relink')],
    requirements: ['Project-relative existing page path and writer revision checks.'],
    checks: tests('store'),
  },
  {
    id: 'pages.metadata',
    label: 'Page Story/design intent, semantic roles, components and page theme overrides',
    authority: 'writer',
    ui: [
      component('design-intent-panel', 'DesignIntentPanel', 'designIntent.purpose'),
      component('inspector', 'themeOverride'),
    ],
    interfaces: [transaction('metadata.patch')],
    requirements: [
      'Metadata revision plus page or manifest revisions for the fields being changed; author review/identity fields are read-only.',
    ],
    checks: tests('agent-guide', 'store'),
  },
  {
    id: 'pages.visibility',
    label: 'Hide or show Main pages in presentation/export scope',
    authority: 'writer',
    ui: [editor('set: { hidden }')],
    interfaces: [transaction('metadata.patch')],
    requirements: [
      'Set metadata.hidden with metadata and manifest CAS; explicit includeHidden controls rendering/export.',
    ],
    checks: tests('page-visibility', 'render-scope'),
  },
  {
    id: 'pages.notes',
    label: 'Read/write Main page speaker notes',
    authority: 'writer',
    ui: [
      component('notes-panel', 'NotesEditor'),
      source('app/lib/pptd-document.ts', "op: 'page.notes.set'"),
    ],
    interfaces: [transaction('page.notes.set')],
    requirements: [
      'Target page revision; presentation occurrence notes use project.replace instead.',
    ],
    checks: tests('store', 'page-history'),
  },
  {
    id: 'project.story-sections-presentations',
    label:
      'Main/Presentation Story, Sections, presentation composition/order, pinned versions and occurrence notes',
    authority: 'writer',
    ui: [
      component('project-panel', 'StoryFields', "op: 'project.replace'", 'versionId:'),
      component('project-section-editor', 'ProjectSectionEditor', 'onSetFrontMatter'),
    ],
    interfaces: [transaction('project.replace')],
    requirements: [
      'Read and preserve the complete current Project model; metadata and manifest CAS; occurrence IDs distinguish repeated pages.',
    ],
    checks: tests('project-model', 'project-insights', 'render-scope'),
  },
  {
    id: 'project.title',
    label: 'Rename the Project while preserving its directory',
    authority: 'writer',
    ui: [editor("op: 'project.title.set'")],
    interfaces: [transaction('project.title.set')],
    requirements: ['Current manifest revision.'],
    checks: tests('project-title'),
  },
  {
    id: 'pages.markup',
    label: 'Create, edit, resolve and remove annotation strokes and notes',
    authority: 'writer',
    ui: [editor('const persistMarkup = async', 'reviewAnnotations')],
    interfaces: [transaction('metadata.patch')],
    requirements: [
      'Complete reviewAnnotations list; metadata and target page CAS; new marks bind to current page/render revisions. Annotations do not grant author approval.',
    ],
    checks: tests('agent-guide', 'operation-review'),
  },
  {
    id: 'pages.animation',
    label: 'Click builds, free timeline tracks/keyframes/cues and page transitions',
    authority: 'writer',
    ui: [
      component('animation-panel', 'AnimationPanel'),
      component('timeline-panel', 'TimelinePanel'),
      editor("op: 'page.timeline.set'", "op: 'page.transition.set'"),
    ],
    interfaces: [transaction('page.timeline.set', 'page.transition.set')],
    requirements: [
      'Target page revision; schema 1 free timeline or schema 2 click builds; target IDs must exist.',
    ],
    checks: tests('timeline-store', 'timeline-build-operations', 'operation-schema'),
  },
  {
    id: 'pages.recipe',
    label: 'Apply a recipe and selectively reset edited slots/property groups',
    authority: 'writer',
    ui: [component('recipe-panel', 'RecipePanel', "op: 'recipe.apply'", "op: 'recipe.reset'")],
    interfaces: [transaction('recipe.apply', 'recipe.reset')],
    requirements: ['Target page revision and existing recipe instance; reset scope is explicit.'],
    checks: tests('recipes'),
  },
  {
    id: 'cut.compose',
    label: 'Cut tracks/layers, scope, spans, per-occurrence overrides and number/progress bindings',
    authority: 'writer',
    ui: [
      component('cut-desk', 'CutDesk'),
      source('app/lib/pptd-cut-draft.ts', "op: 'cut.replace'"),
    ],
    interfaces: [transaction('cut.replace')],
    requirements: [
      'Complete selected sequence sheet; metadata and manifest CAS; normalized bounds and real occurrence IDs; includeCut enables composed exports.',
    ],
    checks: tests('cut-sheet', 'cut-orphans', 'cut-export', 'operation-schema'),
  },
  {
    id: 'history.restore',
    label: 'Restore a historical page version',
    authority: 'writer',
    ui: [
      component('page-history-workspace', 'PageHistoryWorkspace', 'onRestore'),
      editor("op: 'page.version.restore'"),
    ],
    interfaces: [transaction('page.version.restore')],
    requirements: [
      'Canonical Main page revision and immutable version ID; unavailable or corrupt versions are reported.',
    ],
    checks: tests('page-history', 'page-checkpoints'),
  },
  {
    id: 'history.undo-redo',
    label: 'Undo or redo a committed operation',
    authority: 'writer-service',
    ui: [source('app/lib/pptd-document.ts', "'undo'", "'redo'")],
    interfaces: [
      transaction('history.revert'),
      http('POST', '/undo', 'revert('),
      http('POST', '/redo', 'revert(', 'redo'),
    ],
    requirements: [
      'Explicit operation and request IDs; unchanged operation post-revisions; raw history.revert must be the only operation.',
    ],
    checks: tests('store', 'authoring-actions'),
  },
  {
    id: 'history.checkpoints',
    label: 'Create page/Project checkpoints and inspect per-version diagnostics',
    authority: 'writer-service',
    ui: [
      component('page-history-workspace', 'onRecord', 'checkpointDiagnostics'),
      editor('recordProjectCheckpoints'),
    ],
    interfaces: [
      http('POST', '/pages/:pageId/checkpoints', 'recordPageVersion('),
      http('POST', '/checkpoints', 'recordProjectCheckpoints(', 'checkpoints.create'),
      http(
        'GET',
        '/pages/:pageId/versions?view=diagnostics',
        'checkpointDiagnostics(',
        'checkpoints.diagnostics',
      ),
    ],
    requirements: [
      'Expected current revisions and unique checkpoint request ID; diagnostics retain corrupt-version failures separately.',
    ],
    checks: tests('page-checkpoints', 'page-history'),
  },
  {
    id: 'assets.acquire',
    label: 'Search Project assets and import local images/video or convert MP4 to GIF',
    authority: 'writer-service',
    ui: [
      component('asset-library', 'AssetLibrary'),
      component('media-insert-menu', 'MediaInsertMenu'),
    ],
    interfaces: [
      http('GET', '/assets', 'assets('),
      http('POST', '/assets/import', 'async importImage(', 'image.import'),
      http('POST', '/assets/import-video', 'async importVideo('),
      http('POST', '/assets/convert-gif', 'async convertVideoToGif(', 'video.convert-gif'),
    ],
    requirements: [
      'Use returned Project-local paths; file-type/size limits and available media encoders are validated by the service.',
    ],
    checks: tests('asset-import', 'asset-library', 'asset-acquisition', 'video-import'),
  },
  {
    id: 'assets.figure-recognition',
    label: 'Recognize a local figure and review the editable replacement before applying it',
    authority: 'writer-service',
    ui: [editor('const reviewLocalFigure = async', 'const acceptLocalFigure =')],
    interfaces: [
      http(
        'POST',
        '/assets/recognize-local-figure',
        'async recognizeLocalFigure(',
        'figure.recognize',
      ),
      transaction('element.add', 'element.remove'),
    ],
    requirements: [
      'Configured local recognizer; retain the original image until replacement validation succeeds; recognition output is provisional.',
    ],
    checks: tests('science-objects', 'asset-import'),
  },
  {
    id: 'project.preview-recovery',
    label: 'Inspect project tree/files and recover a pending writer transaction',
    authority: 'writer-service',
    ui: [
      component('file-preview-panel', 'ProjectFilePreviewPanel'),
      source('app/lib/pptd-document.ts', 'recoverPending'),
    ],
    interfaces: [
      http('GET', '/project', 'project()'),
      http('GET', '/project-file-preview', 'filePreview(', 'file.preview'),
      http('POST', '/recover', 'async recoverPending(', 'recover'),
    ],
    requirements: [
      'Project-relative preview path; recovery obeys writer locking and pending-transaction invariants.',
    ],
    checks: tests('project-file-preview', 'store-recovery'),
  },
  {
    id: 'output.render-export',
    label: 'Render images, export PDF/PPTX/video/archive, inspect progress and cancel',
    authority: 'writer-service',
    ui: [component('export-dialog', 'ExportDialog', 'includeCut', 'backend.cancelExport')],
    interfaces: [
      http('POST', '/render', 'render('),
      http('POST', '/export', 'export('),
      http('POST', '/video', 'startVideo('),
      http('GET', '/exports/:id/status', 'exportStatus('),
      http('POST', '/exports/cancel', 'cancelExport('),
    ],
    requirements: [
      'Explicit Main/Presentation scope and occurrence; includeCut/includeHidden are opt-ins; expectedVersionId pins version-sensitive renders; output availability depends on renderer/encoder capabilities.',
    ],
    checks: tests('render-scope', 'cut-export', 'export', 'project-archive', 'video-plan'),
  },
];

export function authoringCapabilityDocument() {
  return {
    schemaVersion: 1,
    scope:
      'Native document authoring and writer-backed project services. Desktop/session controls and Paint have separate command catalogs; conversation is excluded.',
    authority:
      'The writer validates current data and revisions. Source anchors and check references are an auditable implementation inventory, not a claim that every UI state or external tool is available or that all referenced tests ran.',
    schemas: { operations: 'huandeng://schema/operations', capabilities: '/capabilities' },
    entries: authoringCapabilities,
  };
}
