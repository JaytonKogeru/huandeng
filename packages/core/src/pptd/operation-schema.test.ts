import fs from 'node:fs/promises';
import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv-provider.js';
import type { JsonSchemaType } from '@modelcontextprotocol/sdk/validation/types.js';
import { describe, expect, it } from 'vitest';
import { validateCutSheet } from './cut-sheet';
import { nativeElementSchema, operationSchemas, transactionSchema } from './operation-schema';
import { validatePageTransition } from './page-transition';

const validator = new AjvJsonSchemaValidator();
const validate = validator.getValidator(transactionSchema as JsonSchemaType);
const envelope = (operation: unknown) => ({
  requestId: 'schema-test',
  deckId: 'actual-deck-id',
  actor: 'schema-test',
  expected: { pages: { 'page-uuid': 'sha256:current' } },
  operations: [operation],
});

describe('Discoverable writer operation shapes', () => {
  it('keeps advertised fields and required keys aligned with source operation interfaces', async () => {
    // These declarations use one top-level member per indented line. Drift fails loudly;
    // this check does not attempt to replace TypeScript or the writer's runtime validation.
    const interfaces = new Map<string, { base?: string; body: string }>();
    for (const file of ['types.ts', 'project-model.ts', 'cut-sheet.ts']) {
      const source = await fs.readFile(new URL(file, import.meta.url), 'utf8');
      for (const match of source.matchAll(
        /^export interface (\w+)(?: extends (\w+))? \{([\s\S]*?)^\}/gm,
      )) {
        interfaces.set(match[1], { base: match[2], body: match[3] });
      }
    }
    const properties = (name: string): Map<string, boolean> => {
      const definition = interfaces.get(name);
      if (!definition) throw new Error(`Missing source interface ${name}`);
      const result = definition.base ? properties(definition.base) : new Map<string, boolean>();
      for (const field of definition.body.matchAll(/^ {2}(\w+)(\?)?:/gm))
        result.set(field[1], field[2] !== '?');
      return result;
    };
    const compare = (fields: Map<string, boolean>, schema: Record<string, unknown>) => {
      expect(Object.keys(schema.properties as object).sort()).toEqual([...fields.keys()].sort());
      expect([...(schema.required as string[])].sort()).toEqual(
        [...fields]
          .filter(([, required]) => required)
          .map(([key]) => key)
          .sort(),
      );
    };
    const observed = new Set<string>();
    for (const [name, definition] of interfaces) {
      const operation = /^ {2}op: '([^']+)';$/m.exec(definition.body)?.[1];
      if (!operation) continue;
      const schema = operationSchemas[operation as keyof typeof operationSchemas];
      expect(schema, operation).toBeDefined();
      compare(properties(name), schema);
      observed.add(operation);
    }
    expect(observed).toEqual(new Set(Object.keys(operationSchemas)));
    compare(properties('TransactionRequest'), transactionSchema);
  });

  it('allows a null metadata baseline but requires string page baselines and the real notes field', () => {
    const request = envelope({ op: 'page.notes.set', pageId: 'page-uuid', text: 'Notes' });
    expect(validate({ ...request, expected: { ...request.expected, metadata: null } }).valid).toBe(
      true,
    );
    expect(validate({ ...request, expected: { pages: { 'page-uuid': null } } }).valid).toBe(false);
    expect(
      validate(envelope({ op: 'page.notes.set', pageId: 'page-uuid', notes: 'Wrong field' })).valid,
    ).toBe(false);
  });

  it('covers every operation case in the actual shared writer and compiles as JSON Schema', async () => {
    const source = await fs.readFile(new URL('./store.ts', import.meta.url), 'utf8');
    const operations = [
      ...new Set(
        [
          ...source.matchAll(
            /case '((?:project|cut|element|page|metadata|recipe|history)\.[^']+)':/g,
          ),
        ].map((match) => match[1]),
      ),
    ].sort();
    expect(Object.keys(operationSchemas).sort()).toEqual(operations);
    for (const [op, schema] of Object.entries(operationSchemas)) {
      const operation = validator.getValidator(schema as JsonSchemaType);
      expect(operation({ op: `${op}.unknown` }).valid).toBe(false);
    }
    expect(
      validate(envelope({ op: 'page.notes.set', pageId: 'page-uuid', text: 'Measured result' }))
        .valid,
    ).toBe(true);
    expect(validate(envelope({ op: 'page.notes.set', pageId: 'page-uuid', text: 123 })).valid).toBe(
      false,
    );
    expect(validate(envelope({ op: 'unknown' })).valid).toBe(false);
  });

  it('keeps native extension fields and source-specific object content available', () => {
    const element = validator.getValidator(nativeElementSchema as JsonSchemaType);
    expect(
      element({
        elementId: 'science-plot',
        elementType: 'chart',
        bounds: [20, 20, 400, 300],
        data: { cols: ['x', 'y'], rows: [[1, 2]] },
        series: [{ type: 'scatter', encode: { x: 'x', y: 'y' } }],
        citation: { doi: 'example' },
      }).valid,
    ).toBe(true);
    expect(
      validate(
        envelope({
          op: 'element.patch',
          pageId: 'page-uuid',
          elementId: 'science-plot',
          set: { 'data.rows': [[1, 3]], 'citation.note': 'Reanalysed' },
        }),
      ).valid,
    ).toBe(true);
    expect(
      validate(
        envelope({
          op: 'element.patch',
          pageId: 'page-uuid',
          elementId: 'science-plot',
          set: {},
          unknownMode: 'replace',
        }),
      ).valid,
    ).toBe(false);
  });

  it('matches the real transition limits instead of excluding valid five-second fades', () => {
    for (const transition of [
      null,
      { schemaVersion: 1, kind: 'none', durationMs: 0 },
      { schemaVersion: 1, kind: 'fade', durationMs: 5000 },
    ]) {
      if (transition) expect(() => validatePageTransition(transition)).not.toThrow();
      expect(
        validate(envelope({ op: 'page.transition.set', pageId: 'page-uuid', transition })).valid,
      ).toBe(true);
    }
    for (const transition of [
      { schemaVersion: 1, kind: 'none', durationMs: 1 },
      { schemaVersion: 1, kind: 'fade', durationMs: 5001 },
    ]) {
      expect(() => validatePageTransition(transition)).toThrow();
      expect(
        validate(envelope({ op: 'page.transition.set', pageId: 'page-uuid', transition })).valid,
      ).toBe(false);
    }
  });

  it('exposes complete Cut scopes and normalized layers at their actual resource bound', () => {
    const sheet = {
      schemaVersion: 1,
      sequenceId: null,
      groups: [
        {
          id: 'track',
          title: 'Header and data',
          scope: { kind: 'range', from: 'main:one', to: 'main:two' },
          layers: Array.from({ length: 24 }, (_, index) => ({
            id: `layer-${index}`,
            element: {
              elementId: `object-${index}`,
              elementType: 'chart',
              bounds: [0.1, 0.1, 0.4, 0.3],
            },
          })),
          spans: [
            {
              id: 'segment',
              from: 'main:one',
              to: 'main:two',
              layers: { 'layer-0': { properties: { opacity: 0.5 }, bounds: { x: 0.2 } } },
            },
          ],
          overrides: [{ occurrenceId: 'main:two', layers: { 'layer-0': { hidden: true } } }],
        },
      ],
    };
    expect(() => validateCutSheet(sheet)).not.toThrow();
    expect(validate(envelope({ op: 'cut.replace', sheet })).valid).toBe(true);
    const over = structuredClone(sheet);
    over.groups[0].layers.push({
      id: 'extra',
      element: { elementId: 'extra', elementType: 'shape', bounds: [0, 0, 0.1, 0.1] },
    });
    expect(() => validateCutSheet(over)).toThrow();
    expect(validate(envelope({ op: 'cut.replace', sheet: over })).valid).toBe(false);
    const group = structuredClone(sheet);
    group.groups[0].layers[0].element.elementType = 'group';
    expect(() => validateCutSheet(group)).toThrow();
    expect(validate(envelope({ op: 'cut.replace', sheet: group })).valid).toBe(false);
  });

  it('expresses both existing animation formats without requiring agreement with any aesthetic rule', () => {
    for (const timeline of [
      {
        schemaVersion: 1,
        durationMs: 1000,
        tracks: [
          {
            id: 'track',
            targetId: 'figure',
            property: 'x',
            keyframes: [{ id: 'key', timeMs: 0, value: 100, easing: 'linear' }],
          },
        ],
        cues: [],
      },
      {
        schemaVersion: 2,
        effects: [
          {
            id: 'first',
            targetId: 'figure',
            kind: 'appear',
            trigger: 'click',
            durationMs: 0,
            delayMs: 0,
          },
        ],
      },
      null,
    ])
      expect(
        validate(envelope({ op: 'page.timeline.set', pageId: 'page-uuid', timeline })).valid,
      ).toBe(true);
    expect(
      validate(
        envelope({ op: 'page.timeline.set', pageId: 'page-uuid', timeline: { schemaVersion: 3 } }),
      ).valid,
    ).toBe(false);
  });
});
