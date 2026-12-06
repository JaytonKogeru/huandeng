import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { authoringActionSchemas } from './authoring-actions';
import { authoringCapabilities, authoringCapabilityDocument } from './authoring-capabilities';
import { operationSchemas } from './operation-schema';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));

describe('Source-linked authoring capability inventory', () => {
  it('maps every actual writer operation and prepared action without inventing an implementation', async () => {
    const writer = await fs.readFile(
      path.join(repository, 'packages/core/src/pptd/store.ts'),
      'utf8',
    );
    const writerOperations = [...writer.matchAll(/case '([a-z]+\.[a-z.]+)':/g)]
      .map((match) => match[1])
      .filter((operation) => Object.hasOwn(operationSchemas, operation));
    expect(new Set(writerOperations)).toEqual(new Set(Object.keys(operationSchemas)));
    const transactions = authoringCapabilities.flatMap((entry) =>
      entry.interfaces.flatMap((item) => (item.kind === 'transaction' ? item.operations : [])),
    );
    expect(new Set(transactions)).toEqual(new Set(writerOperations));
    const actions = authoringCapabilities.flatMap((entry) =>
      entry.interfaces.flatMap((item) => (item.kind === 'authoring-plan' ? item.actions : [])),
    );
    const declaredActions = authoringActionSchemas.map(
      (schema) => (schema.properties as { kind: { const: string } }).kind.const,
    );
    expect(new Set(actions)).toEqual(new Set(declaredActions));
  });

  it('keeps every UI/backend anchor and test reference attached to existing source', async () => {
    expect(new Set(authoringCapabilities.map((entry) => entry.id)).size).toBe(
      authoringCapabilities.length,
    );
    for (const entry of authoringCapabilities) {
      expect(entry.interfaces.length, entry.id).toBeGreaterThan(0);
      expect(entry.requirements.length, entry.id).toBeGreaterThan(0);
      expect(entry.checks.length, entry.id).toBeGreaterThan(0);
      if (entry.authority !== 'api-only') expect(entry.ui.length, entry.id).toBeGreaterThan(0);
      const sources = [
        ...entry.ui,
        ...entry.interfaces.flatMap((item) => (item.kind === 'http' ? [item.source] : [])),
      ];
      for (const reference of sources) {
        const content = await fs.readFile(path.join(repository, reference.path), 'utf8');
        expect(reference.anchors.length, reference.path).toBeGreaterThan(0);
        for (const anchor of reference.anchors)
          expect(content, `${entry.id}: ${reference.path}`).toContain(anchor);
      }
      for (const check of entry.checks) {
        const content = await fs.readFile(path.join(repository, check), 'utf8');
        expect(content, `${entry.id}: ${check}`).toMatch(/\b(?:it|test)\(/);
      }
    }
  });

  it('does not let UI-emitted writer operations silently disappear from UI coverage', async () => {
    const app = path.join(repository, 'packages/core/src/app');
    const entries = await fs.readdir(app, { recursive: true, withFileTypes: true });
    const observed = new Set<string>();
    for (const entry of entries) {
      if (!entry.isFile() || !/\.tsx?$/.test(entry.name) || /\.test\./.test(entry.name)) continue;
      const text = await fs.readFile(path.join(entry.parentPath, entry.name), 'utf8');
      for (const match of text.matchAll(/\bop:\s*'([^']+)'/g)) {
        if (Object.hasOwn(operationSchemas, match[1])) observed.add(match[1]);
      }
    }
    const covered = new Set(
      authoringCapabilities
        .filter((entry) => entry.ui.length)
        .flatMap((entry) =>
          entry.interfaces.flatMap((item) => (item.kind === 'transaction' ? item.operations : [])),
        ),
    );
    expect(observed.size).toBeGreaterThan(10);
    expect([...observed].filter((operation) => !covered.has(operation as never))).toEqual([]);
  });

  it('publishes requirements and source evidence without manufacturing a parity score', () => {
    const document = authoringCapabilityDocument();
    expect(document.entries).toBe(authoringCapabilities);
    expect(document.scope).toContain('conversation is excluded');
    expect(document.schemas.operations).toBe('huandeng://schema/operations');
    expect(
      document.entries.some(
        (entry) => entry.id === 'pages.relink' && entry.authority === 'api-only',
      ),
    ).toBe(true);
    expect(document).not.toHaveProperty('passed');
    expect(document).not.toHaveProperty('parityPercent');
  });
});
