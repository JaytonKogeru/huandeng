import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

type Scope = { deckId: string; pageId: string; pageRevision: string; renderRevision: string };
type Grant = { scope: Scope; expiresAt: number };
export function createPairing(
  options: { now?: () => number; codeMs?: number; sessionMs?: number } = {},
) {
  const now = options.now ?? Date.now,
    codeMs = options.codeMs ?? 3 * 60_000,
    sessionMs = options.sessionMs ?? 8 * 60 * 60_000;
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  let pending: (Grant & { hash: string }) | undefined;
  const sessions = new Map<string, Grant>();
  const expired = (grant: Grant) => grant.expiresAt <= now();
  function activeCount() {
    for (const [id, grant] of sessions) if (expired(grant)) sessions.delete(id);
    return sessions.size;
  }
  function valid(input: unknown, length: number): input is string {
    return typeof input === 'string' && input.length === length && /^[A-Za-z0-9_-]+$/.test(input);
  }
  function eligible(code: unknown) {
    return (
      !!pending &&
      !expired(pending) &&
      valid(code, 22) &&
      timingSafeEqual(Buffer.from(digest(code), 'hex'), Buffer.from(pending.hash, 'hex'))
    );
  }
  return {
    eligible,
    issue(scope: Scope) {
      const code = randomBytes(16).toString('base64url');
      pending = { hash: digest(code), scope: { ...scope }, expiresAt: now() + codeMs };
      return { code, expiresAt: pending.expiresAt };
    },
    exchange(code: unknown, current: Scope) {
      if (!pending || !eligible(code)) return null;
      if (
        current.deckId !== pending.scope.deckId ||
        current.pageId !== pending.scope.pageId ||
        current.pageRevision !== pending.scope.pageRevision ||
        current.renderRevision !== pending.scope.renderRevision
      )
        return null;
      if (activeCount() >= 4) return null;
      const sessionToken = randomBytes(32).toString('base64url');
      const grant = { scope: pending.scope, expiresAt: now() + sessionMs };
      pending = undefined;
      sessions.set(digest(sessionToken), grant);
      return { sessionToken, expiresAt: grant.expiresAt };
    },
    active(header: unknown) {
      const token =
        typeof header === 'string' && header.startsWith('Bearer ') ? header.slice(7) : null;
      if (!valid(token, 43)) return null;
      const id = digest(token);
      const grant = sessions.get(id);
      if (!grant) return null;
      if (expired(grant)) {
        sessions.delete(id);
        return null;
      }
      return { id, scope: { ...grant.scope } };
    },
    revoke(id?: string) {
      if (id) sessions.delete(id);
      else {
        pending = undefined;
        sessions.clear();
      }
    },
    activeCount,
  };
}
