import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface PullToRefreshProps {
  onRefresh: () => void | Promise<void>;
  disabled?: boolean;
}

const MAX_PULL = 112;
const THRESHOLD = 68;

export function PullToRefresh({ onRefresh, disabled = false }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  const startYRef = useRef<number | null>(null);
  const pullingRef = useRef(false);
  const distanceRef = useRef(0);
  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);

  onRefreshRef.current = onRefresh;
  refreshingRef.current = refreshing;

  useEffect(() => {
    if (disabled) {
      startYRef.current = null;
      pullingRef.current = false;
      distanceRef.current = 0;
      setPullDistance(0);
      return;
    }

    const isBlockedTarget = (target: EventTarget | null) => {
      if (!(target instanceof Element)) return false;
      if (document.querySelector('[role="dialog"]')) return true;
      return Boolean(
        target.closest('input, textarea, select, [data-no-pull-refresh="true"]')
      );
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current) return;
      if (e.touches.length !== 1) return;
      if (window.scrollY > 2) return;
      if (isBlockedTarget(e.target)) return;
      startYRef.current = e.touches[0].clientY;
      pullingRef.current = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (refreshingRef.current || startYRef.current === null) return;
      if (e.touches.length !== 1) return;

      const deltaY = e.touches[0].clientY - startYRef.current;
      if (deltaY <= 0) {
        if (pullingRef.current) {
          pullingRef.current = false;
          distanceRef.current = 0;
          setPullDistance(0);
        }
        return;
      }

      if (window.scrollY > 2 && !pullingRef.current) {
        startYRef.current = null;
        return;
      }

      // Slight resistance curve so dragging feels native and tactile
      const resisted = Math.min(MAX_PULL, Math.round(deltaY * 0.55));
      if (resisted > 6) {
        pullingRef.current = true;
        if (e.cancelable) e.preventDefault();
        distanceRef.current = resisted;
        setPullDistance(resisted);
      }
    };

    const handleTouchEnd = () => {
      if (refreshingRef.current) return;
      const finalDistance = distanceRef.current;
      startYRef.current = null;
      pullingRef.current = false;

      if (finalDistance >= THRESHOLD) {
        refreshingRef.current = true;
        setRefreshing(true);
        setPullDistance(54);
        distanceRef.current = 54;

        Promise.resolve(onRefreshRef.current()).finally(() => {
          window.setTimeout(() => {
            refreshingRef.current = false;
            setRefreshing(false);
            setPullDistance(0);
            distanceRef.current = 0;
          }, 550);
        });
      } else {
        setPullDistance(0);
        distanceRef.current = 0;
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [disabled]);

  const visible = refreshing || pullDistance > 0;
  if (!visible) return null;

  const ready = pullDistance >= THRESHOLD;
  const progress = Math.min(1, pullDistance / THRESHOLD);
  const translateY = Math.min(72, Math.max(0, pullDistance - 40));

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[80] flex justify-center"
      aria-live="polite"
    >
      <div
        style={{
          transform: `translateY(${translateY}px)`,
          opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
        }}
        className={`mt-2 inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold shadow-lg backdrop-blur-md transition-[transform,opacity] ${
          refreshing || ready
            ? 'border-teal-600/40 bg-white/95 text-teal-900'
            : 'border-white/60 bg-white/85 text-slate-700'
        }`}
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-teal-700' : ''}`}
          style={
            refreshing
              ? undefined
              : { transform: `rotate(${Math.round(progress * 180)}deg)` }
          }
        />
        <span>
          {refreshing
            ? 'Memuat ulang...'
            : ready
            ? 'Lepas untuk memuat ulang'
            : 'Tarik ke bawah untuk refresh'}
        </span>
      </div>
    </div>
  );
}
