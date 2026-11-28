import { useEffect, useRef } from 'react';

export type FocusZone = 'sidebar' | 'grid';

interface UseDpadNavigationOptions {
  enabled: boolean;
  zone: FocusZone;
  setZone: (zone: FocusZone) => void;
  sidebarCount: number;
  sidebarIndex: number;
  setSidebarIndex: (idx: number) => void;
  gridCount: number;
  gridIndex: number;
  setGridIndex: (idx: number) => void;
  columns: number;
  onActivateSidebar: (idx: number) => void;
  onLongPressSidebar: (idx: number) => void;
  onActivateGrid: (idx: number) => void;
  onBack: () => void;
}

export function useDpadNavigation({
  enabled,
  zone,
  setZone,
  sidebarCount,
  sidebarIndex,
  setSidebarIndex,
  gridCount,
  gridIndex,
  setGridIndex,
  columns,
  onActivateSidebar,
  onLongPressSidebar,
  onActivateGrid,
  onBack,
}: UseDpadNavigationOptions) {
  const holdTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    const clearHold = () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        if (e.key === 'Escape') {
          target.blur();
        }
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Escape') {
        e.preventDefault();
        onBack();
        return;
      }

      if (e.key === 'ContextMenu' || e.key === 'Delete') {
        if (zone === 'sidebar' && sidebarCount > 0) {
          e.preventDefault();
          onLongPressSidebar(sidebarIndex);
        }
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        if (zone === 'sidebar' && sidebarCount > 0) {
          if (!e.repeat) {
            longPressFiredRef.current = false;
            clearHold();
            holdTimerRef.current = window.setTimeout(() => {
              longPressFiredRef.current = true;
              onLongPressSidebar(sidebarIndex);
            }, 550);
          }
          e.preventDefault();
          return;
        }
        if (zone === 'grid' && gridCount > 0 && !e.repeat) {
          // Only intercept Enter if a native button/link doesn't already handle its own click,
          // or if focus is on the browser surface itself
          if (target === document.body || target?.dataset.dpadItem === 'true') {
            e.preventDefault();
            onActivateGrid(gridIndex);
          }
        }
        return;
      }

      const cols = Math.max(1, columns);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (zone === 'sidebar') {
          if (sidebarCount > 0) {
            setSidebarIndex(Math.min(sidebarCount - 1, sidebarIndex + 1));
          }
        } else if (gridCount > 0) {
          const next = gridIndex + cols;
          if (next < gridCount) setGridIndex(next);
        }
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (zone === 'sidebar') {
          setSidebarIndex(Math.max(0, sidebarIndex - 1));
        } else if (gridCount > 0) {
          const prev = gridIndex - cols;
          if (prev >= 0) setGridIndex(prev);
        }
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (zone === 'sidebar') {
          if (gridCount > 0) {
            setZone('grid');
          }
        } else if (gridCount > 0) {
          if (gridIndex + 1 < gridCount) {
            setGridIndex(gridIndex + 1);
          }
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (zone === 'grid') {
          if (gridIndex % cols === 0 || cols === 1) {
            setZone('sidebar');
          } else {
            setGridIndex(Math.max(0, gridIndex - 1));
          }
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        clearHold();
        if (zone === 'sidebar' && sidebarCount > 0 && !longPressFiredRef.current) {
          const target = e.target as HTMLElement | null;
          if (target === document.body || target?.dataset.dpadItem === 'true') {
            onActivateSidebar(sidebarIndex);
          }
        }
        longPressFiredRef.current = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      clearHold();
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    enabled,
    zone,
    setZone,
    sidebarCount,
    sidebarIndex,
    setSidebarIndex,
    gridCount,
    gridIndex,
    setGridIndex,
    columns,
    onActivateSidebar,
    onLongPressSidebar,
    onActivateGrid,
    onBack,
  ]);
}
