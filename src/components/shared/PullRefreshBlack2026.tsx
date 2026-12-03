import React, { useCallback, useRef, useState } from 'react';

/**
 * Shared touch pull-to-refresh gesture helper for full-viewport views (Pulse, Live, Chat list).
 * Skips dialogs/inputs so dragging inside sheets never triggers background refresh.
 */
export function usePullRefreshTouch<T extends HTMLElement = HTMLElement>({
  enabled,
  onRefresh,
  canPull,
}: {
  enabled: boolean;
  onRefresh: () => Promise<void> | void;
  canPull?: (el: T) => boolean;
}) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const startRef = useRef<{ y: number; x: number } | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<T>) => {
      const targetEl = e.target as HTMLElement | null;
      if (
        !enabled ||
        refreshing ||
        e.touches.length !== 1 ||
        targetEl?.closest('[role="dialog"], [aria-modal="true"], input, textarea, [data-no-pull-refresh]')
      ) {
        startRef.current = null;
        return;
      }
      if (canPull && !canPull(e.currentTarget)) {
        startRef.current = null;
        return;
      }
      startRef.current = { y: e.touches[0].clientY, x: e.touches[0].clientX };
    },
    [enabled, refreshing, canPull]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<T>) => {
      const start = startRef.current;
      if (!start || !enabled || refreshing || e.touches.length !== 1) return;
      if (canPull && !canPull(e.currentTarget)) {
        startRef.current = null;
        setPullDistance(prev => (prev > 0 ? 0 : prev));
        return;
      }
      const dy = e.touches[0].clientY - start.y;
      const dx = Math.abs(e.touches[0].clientX - start.x);
      if (dy > 12 && dy > dx * 1.15) {
        setPullDistance(Math.min(76, Math.round((dy - 12) * 0.45)));
      } else if (dy <= 0) {
        setPullDistance(prev => (prev > 0 ? 0 : prev));
      }
    },
    [enabled, refreshing, canPull]
  );

  const onTouchEnd = useCallback(() => {
    startRef.current = null;
    if (pullDistance >= 46 && !refreshing) {
      setRefreshing(true);
      setPullDistance(50);
      Promise.resolve(onRefresh()).finally(() => {
        setTimeout(() => {
          setRefreshing(false);
          setPullDistance(0);
        }, 240);
      });
    } else if (pullDistance > 0) {
      setPullDistance(0);
    }
  }, [pullDistance, refreshing, onRefresh]);

  return {
    pullDistance,
    refreshing,
    touchHandlers: {
      onTouchStart,
      onTouchMove,
      onTouchEnd,
      onTouchCancel: onTouchEnd,
    },
  };
}

/**
 * 2026 Pitch-Black Minimalist Pull-To-Refresh Orb:
 * Pure #000000 matte circle with monochrome tension hairline arc — zero bright colors or text pill boxes!
 */
export function PullRefreshBlack2026({
  pullDistance,
  refreshing,
}: {
  pullDistance: number;
  refreshing: boolean;
}) {
  if (pullDistance <= 8 && !refreshing) return null;
  const progress = Math.min(1, pullDistance / 46);
  const r = 10;
  const c = 2 * Math.PI * r;

  return (
    <div
      style={{
        transform: `translate3d(-50%, ${Math.max(10, pullDistance - 22)}px, 0)`,
        opacity: refreshing ? 1 : Math.min(1, pullDistance / 28),
      }}
      className="pointer-events-none fixed top-2 left-1/2 z-[120] w-10 h-10 rounded-full bg-black border border-white/[0.12] flex items-center justify-center shadow-[0_8px_24px_rgba(0,0,0,0.85)]"
    >
      <svg
        viewBox="0 0 28 28"
        className={`w-6 h-6 -rotate-90 ${refreshing ? 'animate-spin' : ''}`}
        fill="none"
      >
        <circle cx="14" cy="14" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth="2" />
        <circle
          cx="14"
          cy="14"
          r={r}
          stroke="#E4E4E7"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={refreshing ? c * 0.35 : c * (1 - progress * 0.85)}
        />
      </svg>
    </div>
  );
}
