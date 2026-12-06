const listeners = new Set<() => void>();
let revision = 0;

export function resourceRefreshRevision(): number {
  return revision;
}

export function subscribeResourceRefresh(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function invalidateResourceUrls(): void {
  revision++;
  for (const listener of listeners) listener();
}

export function resourceRenewalDelay(expiresAt: Iterable<number>, now = Date.now()): number {
  let earliest = Number.POSITIVE_INFINITY;
  for (const expiry of expiresAt) earliest = Math.min(earliest, expiry);
  return Math.max(1000, Math.min(10 * 60 * 1000, earliest - now - 60_000));
}
