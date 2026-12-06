import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { desktopCapabilities, desktopCapabilityDocument } from './desktop-capabilities';
import { desktopCommandSchemas } from './desktop-command-contract';

const repository = fileURLToPath(new URL('../../../../', import.meta.url));

describe('Source-linked desktop capability inventory', () => {
  it('keeps every live command attached to a source-backed human action family', () => {
    const covered = desktopCapabilities.flatMap((entry) =>
      entry.interfaces.filter((item) => item.kind === 'editor-command').map((item) => item.type),
    );
    expect(new Set(covered)).toEqual(
      new Set([...desktopCommandSchemas.map((entry) => entry.type), 'paint.open', 'paint']),
    );
    expect(new Set(desktopCapabilities.map((entry) => entry.id)).size).toBe(
      desktopCapabilities.length,
    );
    const authority = desktopCapabilities.filter(
      (entry) => entry.authority === 'human-authorization',
    );
    expect(authority.length).toBeGreaterThan(0);
    expect(
      authority.every((entry) => entry.interfaces.every((item) => item.kind === 'human')),
    ).toBe(true);
    expect(desktopCapabilityDocument()).not.toHaveProperty('parityPercent');
  });

  it('validates all actual UI anchors and named checks instead of trusting inventory prose', async () => {
    for (const entry of desktopCapabilities) {
      expect(entry.ui.length, entry.id).toBeGreaterThan(0);
      expect(entry.requirements.length, entry.id).toBeGreaterThan(0);
      expect(entry.checks.length, entry.id).toBeGreaterThan(0);
      for (const reference of entry.ui) {
        const content = await fs.readFile(path.join(repository, reference.path), 'utf8');
        expect(reference.anchors.length, entry.id).toBeGreaterThan(0);
        for (const anchor of reference.anchors)
          expect(content, `${entry.id}: ${reference.path}`).toContain(anchor);
      }
      for (const check of entry.checks) {
        const content = await fs.readFile(path.join(repository, check), 'utf8');
        expect(content, `${entry.id}: ${check}`).toMatch(/\b(?:it|test)\(/);
      }
    }
  });
});
