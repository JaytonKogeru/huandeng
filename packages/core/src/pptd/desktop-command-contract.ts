/** Data-only controls for the live Editor; no caller-supplied scripts or selectors. */
export type DesktopAction =
  | { action: 'state' | 'home' | 'close-window' | 'minimize' | 'restore' }
  | { action: 'open'; entryPath: string; readOnly?: boolean }
  | { action: 'create'; directory: string; title: string; template?: 'blank' | 'guide' }
  | { action: 'close-project' | 'activate-project'; projectId: string }
  | { action: 'move-project'; projectId: string; beforeId: string | null }
  | { action: 'bounds'; bounds: { x?: number; y?: number; width: number; height: number } }
  | { action: 'maximize' | 'fullscreen'; enabled: boolean }
  | { action: 'zoom'; zoom: number }
  | { action: 'reveal'; path?: string }
  | { action: 'identify-folder' };

export type VideoCommand = {
  type: 'video';
  pageId: string;
  elementId: string;
  scope?: 'preview' | 'presentation';
} & (
  | { action: 'open' | 'close' | 'state' | 'play' | 'pause' }
  | { action: 'seek'; timeMs: number }
  | { action: 'settings'; muted?: boolean; volume?: number; rate?: number; loop?: boolean }
  | { action: 'fullscreen'; enabled: boolean }
);

export type DesktopEditorCommand =
  | VideoCommand
  | { type: 'state.read' }
  | { type: 'fonts.read' }
  | { type: 'companion.read' }
  | {
      type: 'selection.set';
      pageId: string;
      presentationId?: string | null;
      occurrenceId?: string;
      elementIds?: string[];
    }
  | {
      type: 'workspace.set';
      view?: 'edit' | 'browse' | 'outline' | 'sections' | 'notes' | 'history';
      sidebar?: 'pages' | 'files' | 'project' | 'assets';
      inspector?: 'properties' | 'animation' | 'layers' | 'story' | 'checks';
      posture?: 'pages' | 'cut';
      navigationCollapsed?: boolean;
      inspectorCollapsed?: boolean;
      navigationWidth?: number;
      inspectorWidth?: number;
      scale?: number | 'fit';
      scroll?: { left: number; top: number };
      refresh?: boolean;
      file?: { path: string; pin?: boolean } | null;
      dialog?:
        | 'settings'
        | 'keyboard'
        | 'export'
        | 'activity'
        | 'proposals'
        | 'design'
        | 'tablet'
        | null;
      reset?: boolean;
      markup?: boolean;
      tool?: 'select' | 'text' | 'ink' | 'ink-eraser' | 'line' | 'arrow' | 'curve' | 'shape';
      shapeName?: string;
      ink?: { color?: string; width?: number; preset?: 'pen' | 'marker' };
      projectView?: 'overview' | 'organize' | 'rules';
    }
  | {
      type: 'preferences.set';
      theme?: 'system' | 'light' | 'dark';
      appearance?: 'glass' | 'classic';
      locale?: 'en' | 'zh-CN';
      snapping?: boolean;
      tabLayout?: { orientation?: 'horizontal' | 'vertical'; collapsed?: boolean };
    }
  | {
      type: 'presentation';
      action:
        | 'start'
        | 'stop'
        | 'next'
        | 'previous'
        | 'first'
        | 'last'
        | 'pause'
        | 'toggle'
        | 'seek'
        | 'blackout'
        | 'notes'
        | 'fullscreen';
      fromCurrent?: boolean;
      timeMs?: number;
      enabled?: boolean;
    }
  | { type: 'document.save' }
  | { type: 'document.history'; direction: 'undo' | 'redo' }
  | { type: 'clipboard'; action: 'read' | 'copy' | 'cut' | 'paste'; format?: 'rich' | 'json' }
  | ({ type: 'desktop' } & DesktopAction);

type Schema = Record<string, unknown>;
const text = (maxLength = 256): Schema => ({ type: 'string', minLength: 1, maxLength });
const choice = (...values: unknown[]): Schema => ({ enum: values });
const number = (minimum: number, maximum: number): Schema => ({ type: 'number', minimum, maximum });
const boolean: Schema = { type: 'boolean' };
const object = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const command = (
  type: string,
  description: string,
  properties: Record<string, Schema> = {},
  required: string[] = [],
) => ({
  type,
  description,
  inputSchema: object({ type: { const: type }, ...properties }, ['type', ...required]),
});
const desktopCases = [
  object(
    {
      type: { const: 'desktop' },
      action: choice('state', 'home', 'close-window', 'minimize', 'restore', 'identify-folder'),
    },
    ['type', 'action'],
  ),
  object(
    {
      type: { const: 'desktop' },
      action: { const: 'open' },
      entryPath: text(4096),
      readOnly: boolean,
    },
    ['type', 'action', 'entryPath'],
  ),
  object(
    {
      type: { const: 'desktop' },
      action: { const: 'create' },
      directory: text(4096),
      title: text(100),
      template: choice('blank', 'guide'),
    },
    ['type', 'action', 'directory', 'title'],
  ),
  object(
    {
      type: { const: 'desktop' },
      action: choice('close-project', 'activate-project'),
      projectId: text(),
    },
    ['type', 'action', 'projectId'],
  ),
  object(
    {
      type: { const: 'desktop' },
      action: { const: 'move-project' },
      projectId: text(),
      beforeId: { anyOf: [text(), { type: 'null' }] },
    },
    ['type', 'action', 'projectId', 'beforeId'],
  ),
  object(
    {
      type: { const: 'desktop' },
      action: { const: 'bounds' },
      bounds: object(
        {
          x: number(-100000, 100000),
          y: number(-100000, 100000),
          width: number(1040, 16384),
          height: number(680, 16384),
        },
        ['width', 'height'],
      ),
    },
    ['type', 'action', 'bounds'],
  ),
  object(
    { type: { const: 'desktop' }, action: choice('maximize', 'fullscreen'), enabled: boolean },
    ['type', 'action', 'enabled'],
  ),
  object({ type: { const: 'desktop' }, action: { const: 'zoom' }, zoom: number(-3, 4) }, [
    'type',
    'action',
    'zoom',
  ]),
  object({ type: { const: 'desktop' }, action: { const: 'reveal' }, path: text(4096) }, [
    'type',
    'action',
  ]),
];
export const desktopCommandSchemas = [
  command(
    'state.read',
    'Read fresh committed Editor state, draft blockers, selection and playback.',
  ),
  command(
    'fonts.read',
    'Read the same font presets and local availability as Font check. Permission denial remains explicit.',
  ),
  command(
    'companion.read',
    'Read tablet session status without pairing codes or authority to approve, invite or grant a device.',
  ),
  command(
    'selection.set',
    'Select exact saved page/occurrence and object identities in this Editor.',
    {
      pageId: text(),
      presentationId: { anyOf: [text(), { type: 'null' }] },
      occurrenceId: text(),
      elementIds: { type: 'array', items: text(), maxItems: 256, uniqueItems: true },
    },
    ['pageId'],
  ),
  command(
    'workspace.set',
    'Change existing views, docks, canvas zoom, file previews or dialogs without discarding drafts.',
    {
      view: choice('edit', 'browse', 'outline', 'sections', 'notes', 'history'),
      sidebar: choice('pages', 'files', 'project', 'assets'),
      inspector: choice('properties', 'animation', 'layers', 'story', 'checks'),
      posture: choice('pages', 'cut'),
      navigationCollapsed: boolean,
      inspectorCollapsed: boolean,
      navigationWidth: number(240, 440),
      inspectorWidth: number(260, 460),
      scale: { anyOf: [number(0.15, 3), { const: 'fit' }] },
      scroll: object({ left: number(0, 1000000), top: number(0, 1000000) }, ['left', 'top']),
      refresh: boolean,
      file: { anyOf: [object({ path: text(4096), pin: boolean }, ['path']), { type: 'null' }] },
      dialog: choice(
        'settings',
        'keyboard',
        'export',
        'activity',
        'proposals',
        'design',
        'tablet',
        null,
      ),
      reset: boolean,
      markup: boolean,
      tool: choice('select', 'text', 'ink', 'ink-eraser', 'line', 'arrow', 'curve', 'shape'),
      shapeName: text(80),
      ink: object({ color: text(64), width: number(1, 64), preset: choice('pen', 'marker') }),
      projectView: choice('overview', 'organize', 'rules'),
    },
  ),
  command(
    'preferences.set',
    'Change persisted application preferences using the human settings handlers.',
    {
      theme: choice('system', 'light', 'dark'),
      appearance: choice('glass', 'classic'),
      locale: choice('en', 'zh-CN'),
      snapping: boolean,
      tabLayout: object({ orientation: choice('horizontal', 'vertical'), collapsed: boolean }),
    },
  ),
  command(
    'presentation',
    'Control the actual presentation and its animation steps. Start preserves draft barriers.',
    {
      action: choice(
        'start',
        'stop',
        'next',
        'previous',
        'first',
        'last',
        'pause',
        'toggle',
        'seek',
        'blackout',
        'notes',
        'fullscreen',
      ),
      fromCurrent: boolean,
      timeMs: number(0, 86400000),
      enabled: boolean,
    },
    ['action'],
  ),
  command(
    'video',
    'Open the selected Inspector video preview or control the actual preview/presentation media player. Browser media permissions still apply.',
    {
      pageId: text(),
      elementId: text(),
      scope: choice('preview', 'presentation'),
      action: choice('open', 'close', 'state', 'play', 'pause', 'seek', 'settings', 'fullscreen'),
      timeMs: number(0, 86400000),
      enabled: boolean,
      muted: boolean,
      volume: number(0, 1),
      rate: number(0.25, 4),
      loop: boolean,
    },
    ['pageId', 'elementId', 'action'],
  ),
  command(
    'document.save',
    'Flush admitted document drafts; report unresolved auxiliary drafts instead of discarding them.',
  ),
  command(
    'document.history',
    'Undo or redo through this Editor document client and existing history guards.',
    {
      direction: choice('undo', 'redo'),
    },
    ['direction'],
  ),
  command(
    'clipboard',
    'Read or copy/cut/paste the actual rich clipboard through the existing same-project and image fallback rules.',
    {
      action: choice('read', 'copy', 'cut', 'paste'),
      format: choice('rich', 'json'),
    },
    ['action'],
  ),
  {
    type: 'desktop',
    description:
      'Operate native project tabs, window, files and interface zoom through guarded Electron handlers. Terminal close returns accepted, not completed.',
    inputSchema: { oneOf: desktopCases },
  },
];

/** Small strict validator for the JSON Schema subset used by these public commands. */
function validate(value: unknown, schema: Schema, at: string): void {
  if (schema.anyOf || schema.oneOf) {
    const options = (schema.anyOf ?? schema.oneOf) as Schema[];
    const matches = options.filter((option) => {
      try {
        validate(value, option, at);
        return true;
      } catch {
        return false;
      }
    }).length;
    if (schema.oneOf ? matches !== 1 : matches === 0)
      throw new Error(`${at} does not match a supported command shape.`);
    return;
  }
  if ('const' in schema && value !== schema.const)
    throw new Error(`${at} has an unsupported value.`);
  if (Array.isArray(schema.enum) && !schema.enum.includes(value))
    throw new Error(`${at} has an unsupported value.`);
  if (!schema.type) return;
  if (schema.type === 'null') {
    if (value !== null) throw new Error(`${at} must be null.`);
  } else if (schema.type === 'string') {
    if (
      typeof value !== 'string' ||
      value.length < Number(schema.minLength ?? 0) ||
      value.length > Number(schema.maxLength ?? Infinity) ||
      value.includes('\0')
    )
      throw new Error(`${at} must be a bounded string.`);
  } else if (schema.type === 'number') {
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < Number(schema.minimum ?? -Infinity) ||
      value > Number(schema.maximum ?? Infinity)
    )
      throw new Error(`${at} is outside its numeric bounds.`);
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${at} must be boolean.`);
  } else if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length > Number(schema.maxItems ?? Infinity))
      throw new Error(`${at} must be a bounded array.`);
    if (schema.uniqueItems && new Set(value).size !== value.length)
      throw new Error(`${at} must contain distinct values.`);
    for (const [index, item] of value.entries())
      validate(item, schema.items as Schema, `${at}[${index}]`);
  } else if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Error(`${at} must be an object.`);
    const record = value as Record<string, unknown>;
    const properties = schema.properties as Record<string, Schema>;
    for (const key of schema.required as string[])
      if (!Object.hasOwn(record, key)) throw new Error(`${at}.${key} is required.`);
    for (const [key, item] of Object.entries(record)) {
      if (!Object.hasOwn(properties, key)) throw new Error(`${at}.${key} is not supported.`);
      validate(item, properties[key], `${at}.${key}`);
    }
  }
}

export function validateDesktopCommand(value: unknown): DesktopEditorCommand {
  const type =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as { type?: unknown }).type
      : undefined;
  const entry = desktopCommandSchemas.find((item) => item.type === type);
  if (!entry) throw new Error('Unsupported Editor command.');
  validate(value, entry.inputSchema, 'command');
  const result = value as DesktopEditorCommand;
  if (result.type === 'presentation') {
    if (result.action === 'seek' && result.timeMs === undefined)
      throw new Error('timeMs is required for seek.');
    if (['blackout', 'notes', 'fullscreen'].includes(result.action) && result.enabled === undefined)
      throw new Error('enabled is required for this presentation action.');
    if (result.timeMs !== undefined && result.action !== 'seek')
      throw new Error('timeMs only applies to seek.');
    if (result.fromCurrent !== undefined && result.action !== 'start')
      throw new Error('fromCurrent only applies to start.');
    if (
      result.enabled !== undefined &&
      !['blackout', 'notes', 'fullscreen'].includes(result.action)
    )
      throw new Error('enabled does not apply to this presentation action.');
  }
  if (result.type === 'video') {
    const record = result as unknown as Record<string, unknown>;
    if (result.action === 'seek' && record.timeMs === undefined)
      throw new Error('timeMs is required for video seek.');
    if (result.action === 'fullscreen' && record.enabled === undefined)
      throw new Error('enabled is required for video fullscreen.');
    if (record.timeMs !== undefined && result.action !== 'seek')
      throw new Error('timeMs only applies to video seek.');
    if (record.enabled !== undefined && result.action !== 'fullscreen')
      throw new Error('enabled only applies to video fullscreen.');
    if (
      ['muted', 'volume', 'rate', 'loop'].some((field) => record[field] !== undefined) &&
      result.action !== 'settings'
    )
      throw new Error('Video runtime settings require the settings action.');
    if (result.scope === 'presentation' && (result.action === 'open' || result.action === 'close'))
      throw new Error('A presentation video is controlled by the presentation lifecycle.');
  }
  if (result.type === 'workspace.set' && result.shapeName !== undefined && result.tool !== 'shape')
    throw new Error('shapeName only applies to the shape tool.');
  if (result.type === 'clipboard' && result.format && result.action !== 'copy')
    throw new Error('format only applies to copy.');
  return structuredClone(result);
}
