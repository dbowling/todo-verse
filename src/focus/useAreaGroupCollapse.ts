import { useCallback, useEffect, useRef, useState } from 'react';
import { loadCollapsedAreaGroups, saveCollapsedAreaGroups, useDeviceState } from './deviceState';

// AF4 (AREAS_AND_OKRS.md §3.2, AO8): which sidebar area groups are collapsed. Per device, through the
// `DeviceState` seam AF3 introduced (`toverse.areaGroups.v1.<userId>`), never synced and never in
// `ThingsData`. Without a device state (Storybook, tests) the choice only lasts as long as the sidebar.

export interface AreaGroupCollapse {
  isCollapsed(areaId: string): boolean;
  toggle(areaId: string): void;
}

export function useAreaGroupCollapse(): AreaGroupCollapse {
  const device = useDeviceState();
  const deviceState = device?.state;
  const deviceUserId = device?.userId;
  const [collapsed, setCollapsed] = useState<string[]>([]);
  // Set once a group is toggled, so a slow load of the stored value never overrides what was just chosen.
  const touchedRef = useRef(false);

  useEffect(() => {
    if (!deviceState || deviceUserId === undefined) {
      return;
    }
    let cancelled = false;
    void loadCollapsedAreaGroups({ state: deviceState, userId: deviceUserId }).then(stored => {
      if (!cancelled && !touchedRef.current) {
        setCollapsed(stored);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [deviceState, deviceUserId]);

  const isCollapsed = useCallback((areaId: string) => collapsed.includes(areaId), [collapsed]);

  const toggle = useCallback(
    (areaId: string) => {
      touchedRef.current = true;
      const next = collapsed.includes(areaId)
        ? collapsed.filter(id => id !== areaId)
        : [...collapsed, areaId];
      setCollapsed(next);
      if (deviceState && deviceUserId !== undefined) {
        void saveCollapsedAreaGroups({ state: deviceState, userId: deviceUserId }, next);
      }
    },
    [collapsed, deviceState, deviceUserId]
  );

  return { isCollapsed, toggle };
}
