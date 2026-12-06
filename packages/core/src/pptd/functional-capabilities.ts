import { authoringActionSchemas, authoringPlanSchema } from './authoring-actions';
import { authoringCapabilityDocument } from './authoring-capabilities';
import { desktopCapabilityDocument } from './desktop-capabilities';
import { editorCommandSchemas, editorRequestSchema } from './editor-control-contract';
import type { EditorControlClient } from './editor-control-types';
import { operationSchemaDocument, operationSchemas } from './operation-schema';
import { paintCommandSchemas } from './paint-commands';
import { projectActionSchema, projectActionSchemas } from './project-actions';
import { PptdError } from './types';

export const capabilityDomains = [
  'summary',
  'document',
  'authoring',
  'editor',
  'paint',
  'project',
  'coverage',
  'all',
] as const;
export function functionalCapabilities(domain = 'summary', clients: EditorControlClient[] = []) {
  if (!(capabilityDomains as readonly string[]).includes(domain))
    throw new PptdError('INVALID_REQUEST', 'Unknown capability domain.');
  const summary = {
    schemaVersion: 1,
    excludes: ['natural-language conversation'],
    projectApi:
      'Authenticated selected Project writer; document actions also work without a visible editor.',
    editorApi: {
      clients: '/editor/clients',
      execute: '/editor/execute',
      receipt: '/editor/receipts/:requestId',
      requires: ['explicit clientId', 'deckId', 'current writer epoch', 'requestId'],
      retry:
        'Reuse the entire identical request. Running or indeterminate delivery never automatically executes a second time. Receipts live for this writer epoch; large result bodies can expire while their identity/status remain.',
      terminal:
        'Closing the calling Project or window acknowledges acceptance before destruction; confirm completion using discovery and read uiError if it remains open. Closing another Project waits for the actual guarded result.',
    },
    domains: capabilityDomains,
    counts: {
      documentOperations: Object.keys(operationSchemas).length,
      authoringActions: Object.keys(authoringActionSchemas).length,
      editorCommandFamilies: editorCommandSchemas.length,
      paintOperationFamilies: Array.isArray(paintCommandSchemas)
        ? paintCommandSchemas.length
        : Object.keys(paintCommandSchemas).length,
      projectActions: projectActionSchemas.length,
    },
    connectedEditors: clients.map(({ clientId, commands, expiresAt, state }) => ({
      clientId,
      commands,
      expiresAt,
      state,
    })),
    authority: [
      'Writer permissions, revision preconditions, read-only sessions, undo and close barriers remain in force.',
      'Proposal approval and device pairing do not gain human approval authority from an agent command.',
      'Native desktop and live Paint operations require their actual connected renderer; capability support does not imply current readiness.',
      'Operating-system permission prompts remain observable prerequisites.',
    ],
  };
  if (domain === 'summary') return summary;
  const domains = {
    document: operationSchemaDocument(),
    authoring: {
      plan: authoringPlanSchema,
      actions: authoringActionSchemas,
      endpoint: '/authoring/plan',
      apply: '/transactions',
    },
    editor: { request: editorRequestSchema, commands: editorCommandSchemas },
    paint: {
      operations: paintCommandSchemas,
      wrapper: { type: 'paint', command: 'one operation shape below' },
      requires: 'Open exact Main page with paint.open; read paint revision before mutations.',
    },
    project: { schema: projectActionSchema, actions: projectActionSchemas },
    coverage: {
      authoring: authoringCapabilityDocument(),
      desktop: desktopCapabilityDocument(),
      paint: {
        operations: Object.keys(paintCommandSchemas),
        checks: [
          'packages/core/scripts/verify-paint-commands.mjs',
          'scripts/verify-agent-parity.mjs',
        ],
      },
      interpretation:
        'Source-linked implementation and verification entry points. Shared categories overlap; counts are not a coverage percentage or a claim that every interaction combination has been tested.',
    },
  };
  return domain === 'all'
    ? { ...summary, ...domains }
    : { schemaVersion: 1, domain, ...domains[domain as keyof typeof domains] };
}
