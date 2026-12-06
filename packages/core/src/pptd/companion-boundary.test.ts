import { describe, expect, it } from 'vitest';
import { createCompanionBoundary } from './companion-boundary.ts';

const key = 'A'.repeat(43);
const external = 'https://tablet.example.test';
describe('private companion origin boundary', () => {
  it('requires exact HTTPS origin and an independent private upstream credential', () => {
    expect(() =>
      createCompanionBoundary({ browserOrigin: 'http://tablet.example.test', credential: key }),
    ).toThrow();
    expect(() =>
      createCompanionBoundary({ browserOrigin: external + '/foo', credential: key }),
    ).toThrow();
    expect(() => createCompanionBoundary({ browserOrigin: external, credential: 'abc' })).toThrow();
    const b = createCompanionBoundary({ browserOrigin: external, credential: key });
    const auth = {
      host: 'tablet.example.test',
      'x-huandeng-companion-proxy': key,
      origin: external,
    };
    expect(b.accept('POST', auth)).toBe(true);
    expect(b.accept('POST', { ...auth, host: 'evil.example.test' })).toBe(false);
    expect(b.accept('POST', { ...auth, origin: 'https://other.example.test' })).toBe(false);
    expect(b.accept('GET', { ...auth, 'x-forwarded-host': 'tablet.example.test' })).toBe(false);
    expect(b.accept('GET', { ...auth, forwarded: 'host=tablet.example.test;proto=https' })).toBe(
      false,
    );
    expect(b.accept('GET', { ...auth, 'x-huandeng-companion-proxy': 'B'.repeat(43) })).toBe(false);
  });
});
