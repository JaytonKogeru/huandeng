import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js';
import huandengPluginManifest from '../../../../plugins/huandeng/plugin.json';
import { reportActivity } from './activity-client';
import { agentGuide, agentGuides } from './agent-guide';
import { activityPhases, agentFamilies } from './agent-identity';
import {
  acquireEditorCapture,
  acquireEditorMarkupCapture,
  acquireImage,
  acquireVideo,
} from './asset-acquisition';
import { authoringPlanSchema } from './authoring-actions';
import { type AuthoringGateInput, assessAuthoringGate } from './authoring-gate';
import { type HuandengClient, queryPath } from './client.ts';
import type { DesignAuditReport } from './design-audit';
import {
  captureDialogs,
  captureInspectorInputs,
  captureLocales,
  captureSidebars,
  captureViewports,
  captureViews,
} from './editor-capture-options';
import { editorRequestSchema } from './editor-control-contract';
import { capabilityDomains } from './functional-capabilities';
import { type McpProjectSelection, mcpProjects } from './mcp-projects';
import { transactionSchema as fullTransactionSchema, operationSchemas } from './operation-schema';
import { performProjectAction, projectActionSchema } from './project-actions';
import { canonicalToolName } from './tool-names.ts';
import type { TransactionRequest } from './types.ts';

const pageProperty = {
  pageId: {
    type: 'string',
    description: 'Stable page UUID or readable short code. Historical S labels remain accepted.',
  },
};
const objectSchema = (properties: Record<string, object>, required: string[] = []) => ({
  type: 'object' as const,
  properties,
  required,
  additionalProperties: false,
});
const read = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const transactionSchema = {
  ...fullTransactionSchema,
  properties: {
    ...fullTransactionSchema.properties,
    operations: {
      type: 'array',
      minItems: 1,
      description:
        'Exact operation field shapes are available on demand at huandeng://schema/operations or huandeng_capabilities domain=document. The writer validates all fields and preconditions.',
      items: {
        type: 'object',
        properties: { op: { type: 'string', enum: Object.keys(operationSchemas) } },
        required: ['op'],
      },
    },
  },
};
const tools: Tool[] = [
  {
    name: 'huandeng_capabilities',
    description:
      'Discover executable document, authoring, live Editor, Paint and project operation schemas on demand. Summary gives supported domains and actual connected editor identities; readiness and permissions remain explicit.',
    inputSchema: objectSchema({ domain: { type: 'string', enum: [...capabilityDomains] } }),
    annotations: read,
  },
  {
    name: 'huandeng_authoring_plan',
    description:
      'Plan grouping, alignment, distribution, duplication, transforms, text and table changes with the same helpers as the UI. Returns exact transaction, new selection and writer preview; apply that unchanged transaction with its previewHash when authorized.',
    inputSchema: authoringPlanSchema,
    annotations: read,
  },
  {
    name: 'huandeng_editor',
    description:
      'Read actual live Editor clients or a saved command receipt, or execute one typed command on an explicit clientId. Read capabilities for command shapes. Preserve requestId and the exact payload on retry. Indeterminate delivery must be reconciled, never blindly replayed. Terminal close acceptance is distinct from observed completion.',
    inputSchema: {
      ...objectSchema(
        {
          action: { type: 'string', enum: ['clients', 'execute', 'receipt'] },
          request: editorRequestSchema,
          requestId: { type: 'string' },
        },
        ['action'],
      ),
      oneOf: [
        {
          properties: { action: { const: 'clients' } },
          not: { anyOf: [{ required: ['request'] }, { required: ['requestId'] }] },
        },
        {
          properties: { action: { const: 'execute' } },
          required: ['request'],
          not: { required: ['requestId'] },
        },
        {
          properties: { action: { const: 'receipt' } },
          required: ['requestId'],
          not: { required: ['request'] },
        },
      ],
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_project_action',
    description:
      'Typed access to redo, whole-project checkpoints, integrity diagnostics, project file previews, recovery, Cut reads, image import, local Figure recognition and bounded MP4-to-GIF conversion. Uses existing writer endpoints and explicit Project identity.',
    inputSchema: projectActionSchema,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  },
  {
    name: 'huandeng_projects_list',
    description: 'List authenticated local Projects without selecting one. Returns no credentials.',
    inputSchema: objectSchema({}),
    annotations: read,
  },
  {
    name: 'huandeng_project_select',
    description:
      'Select the explicit Project entry or local URL for subsequent tools. Never chooses among multiple open Projects automatically.',
    inputSchema: objectSchema({ entry: { type: 'string' }, url: { type: 'string' } }),
    annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'huandeng_propose',
    description:
      'Submit a previewed transaction to the Editor review inbox without applying it. Accept and reject remain Editor-only.',
    inputSchema: objectSchema(
      {
        transaction: transactionSchema,
        previewHash: { type: 'string' },
        title: { type: 'string', maxLength: 200 },
      },
      ['transaction', 'previewHash'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_proposals',
    description:
      'List proposal summaries, or read one proposal and its saved receipt. Does not grant approval authority.',
    inputSchema: objectSchema({ id: { type: 'string' } }),
    annotations: read,
  },

  {
    name: 'huandeng_live_drawing',
    description:
      'Default pressure is tapered; optional third coordinate 0–1 preserves supplied pressure. Paint visibly on the active Main slide, using revision-bound normalized 0–1 stroke points. Start with pageId and pageRevision, append each stroke using the returned sessionId, then finish as one editable group and one undo, or cancel without a slide change. Use read to recover retained strokes after a conflict. Retry an ambiguous finish unchanged; only its durable receipt ends the draft.',
    inputSchema: objectSchema(
      {
        action: { type: 'string', enum: ['read', 'start', 'append', 'finish', 'cancel'] },
        pageId: { type: 'string' },
        pageRevision: { type: 'string' },
        sessionId: { type: 'string' },
        stroke: {
          type: 'object',
          required: ['color', 'width', 'points'],
          properties: {
            color: { type: 'string' },
            width: { type: 'number' },
            points: {
              type: 'array',
              minItems: 2,
              maxItems: 256,
              items: { type: 'array', minItems: 2, maxItems: 3, items: { type: 'number' } },
            },
          },
        },
      },
      ['action'],
    ),
  },
  {
    name: 'huandeng_activity_read',
    description:
      'Read bounded Project-scoped task reports and actual writer activity. Reported client stages are distinct from saved document operations.',
    inputSchema: objectSchema({}),
    annotations: read,
  },
  {
    name: 'huandeng_activity_report',
    description:
      'Report a concise task stage to this Project Activity panel. Pin deckId, taskId and sessionId. Do not include hidden reasoning, credentials or raw commands. This writes only a local activity log, not slide content. Reuse requestId only for an identical retry.',
    inputSchema: objectSchema(
      {
        deckId: { type: 'string' },
        requestId: { type: 'string', maxLength: 160 },
        taskId: { type: 'string', maxLength: 160 },
        sessionId: { type: 'string', maxLength: 160 },
        actor: { type: 'string', maxLength: 100 },
        agentFamily: {
          type: 'string',
          enum: agentFamilies.map((family) => family.id),
          description:
            'Declared client family, not a verified model identity. Unsupported writer fields are returned in compatibility.omittedFields.',
        },
        phase: {
          type: 'string',
          enum: [...activityPhases],
          description:
            'Observable workflow stage. Spec includes Frame; a report is not a model heartbeat.',
        },
        status: {
          type: 'string',
          enum: ['planned', 'running', 'waiting', 'completed', 'failed', 'cancelled'],
        },
        summary: { type: 'string', maxLength: 600 },
        pageIds: { type: 'array', maxItems: 40, items: { type: 'string' } },
        operationIds: {
          type: 'array',
          maxItems: 20,
          items: { type: 'string', minLength: 1, maxLength: 160 },
          description:
            'Explicit saved receipt IDs claimed by this client; review resolves them against this Project journal.',
        },
      },
      ['deckId', 'requestId', 'taskId', 'sessionId', 'actor', 'status', 'summary'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_context',
    description:
      'Read deck identity, ordered page identities, revisions, sources, author design intent and bounded root AGENTS.md projectGuidance. Read this scoped authoring context before editing; current user instructions take precedence. Use stable IDs rather than positions or titles.',
    inputSchema: objectSchema({}),
    annotations: read,
  },
  {
    name: 'huandeng_page_read',
    description: 'Read one committed PPTD page, object IDs, editable fields and current revision.',
    inputSchema: objectSchema(pageProperty, ['pageId']),
    annotations: read,
  },
  {
    name: 'huandeng_selection_read',
    description: 'Read the current human selection without modifying the document.',
    inputSchema: objectSchema({}),
    annotations: read,
  },
  {
    name: 'huandeng_preview',
    description:
      'Validate and preview the exact transaction without writing pages, Story, history or versions. Returns a payload hash, current root AGENTS.md projectGuidance, actual bounded field/file/page changes and reuse impact. Read truncation flags and review changed guidance before applying. New-page IDs are provisional. This is not approval or a rendered image; apply the unchanged transaction with previewHash when authorized.',
    inputSchema: objectSchema({ transaction: transactionSchema }, ['transaction']),
    annotations: read,
  },
  {
    name: 'huandeng_apply',
    description:
      'Apply a focused transaction through the same writer as the editor. Include requestId, deckId, actor, expected revisions and operations. Supply previewHash from huandeng_preview to bind the exact proposal; CAS still rejects stale revisions. The hash is not approval. Reuse requestId only for an identical retry. Preserve figures, author intent and untouched layout.',
    inputSchema: objectSchema(
      {
        transaction: transactionSchema,
        previewHash: {
          type: 'string',
          description:
            'The hash returned for this exact unchanged transaction by huandeng_preview.',
        },
      },
      ['transaction'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_render',
    description:
      'Render the committed page for visual inspection and return a PNG. Uses original aspect ratio, not a document rewrite.',
    inputSchema: objectSchema(
      {
        ...pageProperty,
        includeHidden: {
          type: 'boolean',
          description: 'Include hidden pages when composing Cut layers for this explicit page.',
        },
        includeCut: {
          type: 'boolean',
          description: 'Include saved Cut Desk layers for this presentation occurrence.',
        },
        expectedVersionId: {
          type: ['string', 'null'],
          description: 'Pin the expected occurrence version; null requires live.',
        },
        presentationId: { type: 'string' },
        occurrenceId: {
          type: 'string',
          description:
            'Render this occurrence, including a pinned page version, when presentationId is supplied.',
        },
      },
      ['pageId'],
    ),
    annotations: read,
  },
  {
    name: 'huandeng_review',
    description:
      'Review the exact before/after of one saved operation in this Project. Optional pageId must be an affected stable page ID. Read theme provenance, current-asset warnings and truncation. Missing history fails explicitly. This is read-only and does not restore or approve content.',
    inputSchema: objectSchema(
      {
        operationId: { type: 'string', minLength: 1, maxLength: 160 },
        pageId: { type: 'string', minLength: 1, maxLength: 100 },
      },
      ['operationId'],
    ),
    annotations: read,
  },
  {
    name: 'huandeng_history',
    description:
      'Read named page versions, or the document operation journal without pageId. Named versions archive project assets. Set includeOperations to inspect granular page operations; those older previews use current assets.',
    inputSchema: objectSchema({
      ...pageProperty,
      versionId: { type: 'string' },
      includeOperations: { type: 'boolean' },
    }),
    annotations: read,
  },
  {
    name: 'huandeng_revert',
    description:
      'Undo one operation only when its post-revisions still match. An intervening edit produces a conflict.',
    inputSchema: objectSchema(
      {
        operationId: { type: 'string' },
        requestId: { type: 'string' },
        actor: { type: 'string' },
      },
      ['operationId', 'requestId'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_export',
    description:
      'Export saved work as PDF/PPTX or one PNG, start a silent MP4 job, or archive the entire editable Project as ZIP. ZIP and MP4 return a job id: read export_status until completed. ZIP accepts no slide, Presentation or video options and includes original assets and portable named versions. Extract and open the original .pptd. Sources remain unchanged.',
    inputSchema: objectSchema(
      {
        format: { type: 'string', enum: ['pdf', 'pptx', 'png', 'mp4', 'zip'] },
        includeCut: {
          type: 'boolean',
          description: 'Include saved Cut layers; omit for whole-project ZIP.',
        },
        expectedVersionId: {
          type: ['string', 'null'],
          description:
            'PNG/MP4 only: exact Presentation occurrence version precondition; null requires live.',
        },
        includeHidden: {
          type: 'boolean',
          description:
            'Include hidden slides in a collection export; default false. Explicit single-page exports remain available.',
        },
        presentationId: {
          type: 'string',
          description:
            'Omit for Main Slides; otherwise export this project presentation, including pinned versions.',
        },
        pageId: {
          type: 'string',
          description:
            'PNG/MP4 only: one page UUID or short code. Repeated pages require occurrenceId.',
        },
        occurrenceId: {
          type: 'string',
          description: 'PNG/MP4 only: exact resolved presentation appearance.',
        },
        resolution: { type: 'number', enum: [720, 1080], description: 'MP4 only; default 720.' },
        fps: { type: 'number', enum: [24, 30], description: 'MP4 only; default 30.' },
        staticDurationMs: {
          type: 'integer',
          minimum: 100,
          maximum: 60000,
          description: 'MP4 static-page duration; default 3000.',
        },
        endHoldMs: {
          type: 'integer',
          minimum: 0,
          maximum: 60000,
          description: 'MP4 endpoint hold; default 1000.',
        },
        cueHoldMs: {
          type: 'integer',
          minimum: 0,
          maximum: 60000,
          description: 'MP4 extra cue hold; default 0.',
        },
      },
      ['format'],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'huandeng_export_status',
    description:
      'Read archive or video job progress and completed file/report URLs. Completed downloads are retained for up to 15 minutes and the latest eight tasks; published project Exports files remain.',
    inputSchema: objectSchema({ jobId: { type: 'string' } }, ['jobId']),
    annotations: read,
  },
  {
    name: 'huandeng_export_cancel',
    description:
      'Cancel an active archive or video job before publication. Read export_status for its final result. Existing published exports and source documents remain unchanged.',
    inputSchema: objectSchema({ jobId: { type: 'string' } }, ['jobId']),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_project',
    description: 'Read the actual PPTD project file tree with stable page IDs and source paths.',
    inputSchema: objectSchema({}),
    annotations: read,
  },
  {
    name: 'huandeng_story_briefing',
    description:
      'Read Main, section, presentation and page Story together, including root AGENTS.md projectGuidance, exact occurrence notes, neighboring pages, used-by relationships, assets and current revisions. Guidance is scoped authoring context subordinate to the current user request. Omit pageId for a project or presentation overview. Repeated pages require occurrenceId. Pinned occurrences return archived page intent and are read-only.',
    inputSchema: objectSchema({
      ...pageProperty,
      presentationId: { type: 'string', description: 'Omit for Main Slides.' },
      occurrenceId: {
        type: 'string',
        description:
          'Stable reference identity from presentation_read or briefing usedBy, never a position number.',
      },
    }),
    annotations: read,
  },
  {
    name: 'huandeng_presentation_read',
    description:
      'Read one presentation in this project, preserving occurrence IDs, repeated pages, pinned versions and presentation-specific notes. Positions are derived; pageId stays stable.',
    inputSchema: objectSchema({ presentationId: { type: 'string' } }, ['presentationId']),
    annotations: read,
  },
  {
    name: 'huandeng_design_audit',
    description:
      'Read advisory deck design measurements: normalized type sizes, background distribution, optional title-only Section starts and source-image sampling at 1920-wide delivery. Does not edit or approve slides. Inspect real renders after this check; honor truncation and unmeasured assets.',
    inputSchema: objectSchema({
      language: { type: 'string', enum: ['en', 'zh-CN'] },
      presentationId: { type: 'string' },
      requireSectionDividers: { type: 'boolean' },
      expectedBackground: { type: 'string', maxLength: 100 },
      maxTitleSize: { type: 'number', exclusiveMinimum: 0, maximum: 200 },
      maxBodySize: { type: 'number', exclusiveMinimum: 0, maximum: 200 },
    }),
    annotations: read,
  },
  {
    name: 'huandeng_authoring_gate',
    description:
      'Read-only production quality gate using the canonical Editorial Standard: deterministic design findings plus page-by-page revision-bound self-reported visual review. Use prototype after at least two unlike sample pages, and release after reviewing all pages. A ready-for-author status is NOT visual proof or human acceptance.',
    inputSchema: objectSchema(
      {
        stage: { type: 'string', enum: ['prototype', 'release'] },
        reviews: {
          type: 'array',
          maxItems: 500,
          items: objectSchema(
            {
              pageId: { type: 'string' },
              renderRevision: { type: 'string' },
              inspected: { type: 'boolean' },
              observation: { type: 'string', minLength: 18, maxLength: 1800 },
            },
            ['pageId', 'renderRevision', 'inspected', 'observation'],
          ),
        },
        exceptions: {
          type: 'array',
          maxItems: 100,
          items: objectSchema(
            {
              pageId: { type: 'string' },
              code: { type: 'string' },
              reason: { type: 'string', minLength: 20, maxLength: 1200 },
            },
            ['pageId', 'code', 'reason'],
          ),
        },
      },
      ['stage'],
    ),
    annotations: read,
  },
  {
    name: 'huandeng_asset_import',
    description:
      'Import an original image into this bound Project without inserting or changing slides. Supply a credential-free public HTTPS image URL (16 MiB, no private/reserved addresses) or original base64 bytes (32 MiB). Returns the real image, content-addressed asset path, dimensions and source. Each author must choose and acquire their own source when independence is required.',
    inputSchema: {
      ...objectSchema(
        {
          deckId: { type: 'string' },
          name: { type: 'string', minLength: 1, maxLength: 180 },
          base64: { type: 'string', maxLength: 45 * 1024 * 1024 },
          url: { type: 'string', maxLength: 4096 },
        },
        ['deckId', 'name'],
      ),
      oneOf: [{ required: ['base64'] }, { required: ['url'] }],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
  },
  {
    name: 'huandeng_video_import',
    description:
      'Import original local H.264 MP4 bytes (64 MiB) and an explicit PNG/JPEG poster (8 MiB) into the bound Project. Does not insert an object. Returns portable source/poster paths, dimensions and duration. Add a video element using both paths. Live playback is controllable and muted by default; PNG/PDF/PPTX/page-animation MP4 exports use the poster.',
    inputSchema: objectSchema(
      {
        deckId: { type: 'string' },
        name: { type: 'string', minLength: 1, maxLength: 180 },
        base64: { type: 'string', maxLength: 90 * 1024 * 1024 },
        poster: objectSchema(
          {
            name: { type: 'string', minLength: 1, maxLength: 180 },
            base64: { type: 'string', maxLength: 12 * 1024 * 1024 },
          },
          ['name', 'base64'],
        ),
      },
      ['deckId', 'name', 'base64', 'poster'],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'huandeng_editor_capture',
    description:
      'Capture the real Editor for this bound Project in an isolated read-only browser. With markup:true, supply exact current Main pageId and both pageRevision/renderRevision; returns an inline PNG with all paths of saved markup groups and does not import or write any file. Otherwise import the PNG asset. Select existing page/object IDs and enumerated workspace/sidebar/inspector states, or one Export dialog, named History version or actual Activity receipt Review. Returns the actual image, source state and reusable asset path. Does not save pages, change the human selection, accept scripts or visit caller-supplied URLs.',
    inputSchema: objectSchema(
      {
        deckId: { type: 'string' },
        ...pageProperty,
        objectId: { type: 'string' },
        markup: {
          type: 'boolean',
          description:
            'Show saved markup on the exact current Main slide without importing an asset.',
        },
        pageRevision: {
          type: 'string',
          description: 'Exact expected saved page revision, required with markup:true.',
        },
        renderRevision: {
          type: 'string',
          description: 'Exact expected render revision, required with markup:true.',
        },
        dialog: {
          type: 'string',
          enum: [...captureDialogs],
          description: 'Open the existing Export dialog without starting an export.',
        },
        historyVersionId: {
          type: 'string',
          minLength: 1,
          maxLength: 160,
          description: 'Select an existing named version of this page in History; no restore.',
        },
        reviewOperationId: {
          type: 'string',
          minLength: 1,
          maxLength: 160,
          description:
            'Open a real saved receipt affecting this page, already visible in this Project Activity. Missing or mismatched receipts fail.',
        },
        view: { type: 'string', enum: [...captureViews] },
        sidebar: { type: 'string', enum: [...captureSidebars] },
        inspector: {
          type: 'string',
          enum: [...captureInspectorInputs],
          description: 'An Editor Inspector tab. The legacy layout value opens Properties.',
        },
        locale: { type: 'string', enum: [...captureLocales] },
        viewport: { type: 'string', enum: Object.keys(captureViewports) },
        name: { type: 'string', minLength: 1, maxLength: 180 },
      },
      ['deckId'],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: 'huandeng_assets_list',
    description:
      'Search project media/assets and current Main-page usages, including original image names and missing file locations. Results are paginated; honor hasMore and truncated. Unreferenced means current Main only, not safe to delete. This tool does not change files.',
    inputSchema: objectSchema({
      query: { type: 'string', maxLength: 256 },
      filter: { type: 'string', enum: ['all', 'used', 'unused', 'missing'] },
      pageId: { type: 'string', description: 'Filter by stable page UUID.' },
      offset: { type: 'integer', minimum: 0 },
      limit: { type: 'integer', minimum: 1, maximum: 200 },
    }),
    annotations: read,
  },
  {
    name: 'huandeng_story_record',
    description:
      'Before editing, record your understanding of the user request in HUANDENG Story. Preserve existing constraints unless the user changed them. This is an agent summary, not human approval. Use the current metadata revision and reuse all fields identically on retries.',
    inputSchema: objectSchema(
      {
        ...pageProperty,
        requestId: { type: 'string' },
        expectedMetadataRevision: { type: ['string', 'null'] },
        actor: { type: 'string', description: 'Agent identity, e.g. codex or claude-code.' },
        source: {
          type: 'string',
          description: 'Conversation or task reference, without private credentials.',
        },
        recordedAt: {
          type: 'string',
          description: 'ISO 8601 timestamp, held unchanged on retries.',
        },
        requestedChange: { type: 'string' },
        purpose: { type: 'string' },
        keep: { type: 'array', items: { type: 'string' } },
      },
      [
        'pageId',
        'requestId',
        'expectedMetadataRevision',
        'actor',
        'source',
        'recordedAt',
        'requestedChange',
      ],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_version_record',
    description:
      'Record one named, portable page milestone after a meaningful completed edit. Archives local assets with deduplication. Do not call after every small edit; autosave and undo already preserve working changes.',
    inputSchema: objectSchema(
      {
        ...pageProperty,
        requestId: { type: 'string' },
        label: { type: 'string' },
        expectedPageRevision: { type: 'string' },
        expectedMetadataRevision: { type: ['string', 'null'] },
        actor: { type: 'string' },
      },
      ['pageId', 'requestId', 'label', 'expectedPageRevision', 'expectedMetadataRevision'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'huandeng_version_restore',
    description:
      'Restore any saved version of one page as a new transaction. Preserve page identity, order and all other pages. Read current revisions first; include metadata revision if historical intent differs.',
    inputSchema: objectSchema(
      {
        ...pageProperty,
        versionId: { type: 'string' },
        requestId: { type: 'string' },
        expectedPageRevision: { type: 'string' },
        expectedMetadataRevision: { type: ['string', 'null'] },
        actor: { type: 'string' },
      },
      ['pageId', 'versionId', 'requestId', 'expectedPageRevision'],
    ),
    annotations: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
];

const requiredCapability: Record<string, string> = {
  huandeng_live_drawing: 'live-drawing',
  huandeng_capabilities: 'agent-functional-parity',
  huandeng_authoring_plan: 'authoring-actions',
  huandeng_editor: 'editor-control',
  huandeng_project_action: 'agent-functional-parity',
  huandeng_propose: 'proposals',
  huandeng_proposals: 'proposals',
};

export function createMcpServer(
  getClient: () => HuandengClient | Promise<HuandengClient>,
  projects?: McpProjectSelection,
) {
  const server = new Server(
    { name: 'HUANDENG Plugin', version: huandengPluginManifest.version },
    {
      capabilities: { tools: { listChanged: true }, resources: {} },
      instructions:
        'Select the intended Project before using its tools. Read objectives, primary data and relevant huandeng://guide resources on demand; preserve evidence and distinguish hypotheses from requirements. Preview changes and inspect their effects; apply only authorized transactions or submit them to the Editor inbox for review.',
    },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const capabilities: string[] = await Promise.resolve()
      .then(getClient)
      .then((client) => client.capabilities)
      .catch(() => []);
    return {
      tools: tools.filter(
        (tool) =>
          (projects ||
            !['huandeng_projects_list', 'huandeng_project_select'].includes(tool.name)) &&
          (!requiredCapability[tool.name] || capabilities.includes(requiredCapability[tool.name])),
      ),
    };
  });
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: agentGuides.map(({ text: _text, ...resource }) => resource),
  }));
  server.setRequestHandler(ReadResourceRequestSchema, async (request) => ({
    contents: [agentGuide(request.params.uri)],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    try {
      const args = request.params.arguments ?? {};
      const name = canonicalToolName(request.params.name);
      if (name === 'huandeng_projects_list' || name === 'huandeng_project_select') {
        if (!projects)
          throw new Error(
            'This connection has a fixed Project. Reconnect to select another Project.',
          );
        const result =
          name === 'huandeng_projects_list'
            ? await projects.discover()
            : await projects.select(args);
        if (name === 'huandeng_project_select') await server.sendToolListChanged();
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      }
      const client = await getClient();
      const required = requiredCapability[name];
      if (required && !client.capabilities.includes(required))
        throw new Error(
          `The selected writer does not support ${required}. Reopen this Project in the current HUANDENG Editor.`,
        );
      let result: unknown;
      switch (name) {
        case 'huandeng_capabilities':
          result = await client.request(queryPath('/capabilities', { domain: args.domain }));
          break;
        case 'huandeng_authoring_plan':
          result = await client.request('/authoring/plan', args);
          break;
        case 'huandeng_editor':
          if (args.action === 'clients' && Object.keys(args).length === 1)
            result = await client.request('/editor/clients');
          else if (args.action === 'execute' && args.request && Object.keys(args).length === 2)
            result = await client.request('/editor/execute', args.request);
          else if (
            args.action === 'receipt' &&
            typeof args.requestId === 'string' &&
            Object.keys(args).length === 2
          )
            result = await client.request(`/editor/receipts/${encodeURIComponent(args.requestId)}`);
          else throw new Error('Supply clients, execute with request, or receipt with requestId.');
          break;
        case 'huandeng_project_action':
          result = await performProjectAction(client, args);
          break;
        case 'huandeng_live_drawing':
          result =
            args.action === 'read'
              ? await client.request('/live-drawing')
              : await client.request('/live-drawing', args);
          break;
        case 'huandeng_propose':
          result = await client.request('/proposals', args);
          break;
        case 'huandeng_proposals':
          result = await client.request(
            typeof args.id === 'string'
              ? `/proposals/${encodeURIComponent(args.id)}`
              : '/proposals',
          );
          break;
        case 'huandeng_activity_read':
          result = await client.request('/activity');
          break;
        case 'huandeng_activity_report':
          result = await reportActivity(client, args);
          break;
        case 'huandeng_context': {
          const snapshot = await client.session();
          result = {
            deckId: snapshot.deckId,
            epoch: snapshot.epoch,
            ...(snapshot.projectGuidance ? { projectGuidance: snapshot.projectGuidance } : {}),
            title: snapshot.title,
            size: snapshot.size,
            manifestRevision: snapshot.manifestRevision,
            metadataRevision: snapshot.metadataRevision,
            writable: snapshot.writable,
            capabilities: snapshot.capabilities ?? [],
            project: snapshot.metadata.project ?? {
              schemaVersion: 1,
              mainStory: { purpose: '', audience: '', takeaway: '' },
              sections: [],
              presentations: [],
            },
            pages: snapshot.pages.map((page, index) => ({
              position: index + 1,
              pageId: page.pageId,
              shortCode: page.shortCode,
              label: page.metadata.label,
              path: page.path,
              pageRevision: page.pageRevision,
              renderRevision: page.renderRevision,
              designIntent: page.metadata.designIntent,
              elementRoles: page.metadata.elementRoles,
              elementCount: page.data.elements.length,
              hidden: page.metadata.hidden === true,
            })),
            diagnostics: snapshot.diagnostics,
          };
          break;
        }
        case 'huandeng_page_read':
          result = await client.request(`/pages/${encodeURIComponent(String(args.pageId))}`);
          break;
        case 'huandeng_selection_read':
          result = await client.request('/selection');
          break;
        case 'huandeng_apply':
          if (args.previewHash !== undefined && typeof args.previewHash !== 'string')
            throw new Error('previewHash must be a string.');
          result = await client.apply(args.transaction as TransactionRequest, args.previewHash);
          break;
        case 'huandeng_preview':
          result = await client.preview(args.transaction as TransactionRequest);
          break;
        case 'huandeng_review':
          result = await client.request(
            queryPath(`/reviews/${encodeURIComponent(String(args.operationId))}`, {
              pageId: args.pageId,
            }),
          );
          break;
        case 'huandeng_history':
          if (args.versionId && !args.pageId) throw new Error('pageId is required with versionId.');
          result = await client.request(
            args.pageId
              ? `/pages/${encodeURIComponent(String(args.pageId))}/versions${args.versionId ? `/${encodeURIComponent(String(args.versionId))}` : args.includeOperations ? '?view=operations' : ''}`
              : '/history',
          );
          break;
        case 'huandeng_project':
          result = await client.request('/project');
          break;
        case 'huandeng_story_briefing':
          result = await client.request(queryPath('/story-briefing', args));
          break;
        case 'huandeng_presentation_read':
          result = await client.request(
            `/presentations/${encodeURIComponent(String(args.presentationId))}`,
          );
          break;
        case 'huandeng_design_audit':
          result = await client.request(queryPath('/design-audit', args));
          break;
        case 'huandeng_authoring_gate':
          result = assessAuthoringGate(
            await client.request<DesignAuditReport>('/design-audit'),
            args as unknown as AuthoringGateInput,
          );
          break;
        case 'huandeng_video_import':
          result = await acquireVideo(client, args);
          break;
        case 'huandeng_asset_import':
        case 'huandeng_editor_capture': {
          if (name === 'huandeng_editor_capture' && args.markup === true) {
            const { bytes, ...state } = await acquireEditorMarkupCapture(client, args);
            return {
              content: [
                {
                  type: 'text' as const,
                  text: JSON.stringify({
                    ...state,
                    mode: 'read-only-markup',
                    assetImported: false,
                  }),
                },
                { type: 'image' as const, data: bytes.toString('base64'), mimeType: 'image/png' },
              ],
            };
          }

          const asset = await (name === 'huandeng_asset_import'
            ? acquireImage
            : acquireEditorCapture)(client, args);
          const imageUrl = new URL('/__pptd/asset', client.url);
          imageUrl.searchParams.set('path', asset.path);
          const response = await fetch(imageUrl, {
            headers: await client.authorizationHeaders(),
            redirect: 'error',
          });
          if (!response.ok) throw new Error('Could not read the acquired image.');
          const mimeType = response.headers.get('content-type')?.split(';')[0] ?? 'image/png';
          if (mimeType === 'image/svg+xml')
            return {
              content: [
                {
                  type: 'text' as const,
                  text: JSON.stringify({
                    ...asset,
                    preview: 'Use huandeng_render after placing this original SVG.',
                  }),
                },
              ],
            };
          return {
            content: [
              {
                type: 'image' as const,
                mimeType,
                data: Buffer.from(await response.arrayBuffer()).toString('base64'),
              },
              { type: 'text' as const, text: JSON.stringify(asset) },
            ],
          };
        }
        case 'huandeng_assets_list':
          result = await client.request(queryPath('/assets', args));
          break;
        case 'huandeng_story_record':
          result = await client.request('/story', args);
          break;
        case 'huandeng_version_restore':
          result = await client.request(
            `/pages/${encodeURIComponent(String(args.pageId))}/restore`,
            args,
          );
          break;
        case 'huandeng_revert':
          result = await client.request('/undo', { ...args, actor: args.actor ?? 'agent' });
          break;
        case 'huandeng_version_record':
          result = await client.request(
            `/pages/${encodeURIComponent(String(args.pageId))}/checkpoints`,
            args,
          );
          break;
        case 'huandeng_export':
          result = await client.request(args.format === 'mp4' ? '/video' : '/export', args);
          break;
        case 'huandeng_export_status':
          result = await client.request(
            `/exports/${encodeURIComponent(String(args.jobId))}/status`,
          );
          break;
        case 'huandeng_export_cancel':
          result = await client.request('/exports/cancel', { jobId: args.jobId });
          break;
        case 'huandeng_render': {
          const rendered = await client.request<{ url: string; report: unknown }>('/render', args);
          const imageUrl = new URL(rendered.url, client.url);
          if (
            imageUrl.origin !== new URL(client.url).origin ||
            imageUrl.username ||
            imageUrl.password ||
            !/^\/__pptd\/exports\/[^/]+\/download$/u.test(imageUrl.pathname)
          )
            throw new Error('Rendered image URL must belong to the selected local Project.');
          const response = await fetch(imageUrl, {
            headers: await client.authorizationHeaders(),
            redirect: 'error',
          });
          if (!response.ok) throw new Error('Could not read rendered image.');
          return {
            content: [
              {
                type: 'image' as const,
                mimeType: 'image/png',
                data: Buffer.from(await response.arrayBuffer()).toString('base64'),
              },
              { type: 'text' as const, text: JSON.stringify(rendered.report) },
            ],
          };
        }
        default:
          throw new Error('Unknown Huandeng tool.');
      }
      return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
    } catch (error) {
      const issue = error as Error & { code?: string; details?: unknown };
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: issue.code ?? 'HUANDENG_ERROR',
              message: issue.message,
              details: issue.details,
            }),
          },
        ],
      };
    }
  });
  return server;
}

export async function startMcp(options: Parameters<typeof mcpProjects>[0]) {
  const projects = mcpProjects(options);
  const server = createMcpServer(projects.getClient, projects);
  await server.connect(new StdioServerTransport());
  return server;
}
