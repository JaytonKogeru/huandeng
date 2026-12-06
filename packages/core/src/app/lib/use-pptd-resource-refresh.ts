import { useSyncExternalStore } from 'react';
import { resourceRefreshRevision, subscribeResourceRefresh } from './pptd-resource-refresh';

export function usePptdResourceRefresh(): number {
  return useSyncExternalStore(subscribeResourceRefresh, resourceRefreshRevision, () => 0);
}
