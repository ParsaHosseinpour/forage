import { useSyncExternalStore } from 'react'
import { getStoreRegion, setStoreRegion, subscribeStoreRegion } from '../lib/shoppingLinks'

/**
 * Shared CA / US store region preference, defaulted from browser locale and
 * persisted in localStorage across tabs and components.
 */
export function useStoreRegion() {
  const region = useSyncExternalStore(subscribeStoreRegion, getStoreRegion, () => 'US')
  return [region, setStoreRegion]
}
