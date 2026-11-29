'use client';

import { usePathname } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type NavigationPendingContextValue = {
  pending: boolean;
  start: (href: string) => void;
};

const NavigationPendingContext = createContext<NavigationPendingContextValue>({
  pending: false,
  start: () => {},
});

export function useNavigationPending() {
  return useContext(NavigationPendingContext);
}

function hrefParts(href: string) {
  const url = new URL(href, typeof window === 'undefined' ? 'http://localhost' : window.location.href);
  return { path: url.pathname, search: url.search.replace(/^\?/, '') };
}

function currentSearch() {
  if (typeof window === 'undefined') {
    return '';
  }
  return window.location.search.replace(/^\?/, '');
}

const PENDING_TIMEOUT_MS = 8000;

export function NavigationPendingProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [target, setTarget] = useState<{ path: string; search: string } | null>(null);
  const pathWhenStarted = useRef<string | null>(null);
  const searchWhenStarted = useRef<string | null>(null);

  const clear = useCallback(() => {
    pathWhenStarted.current = null;
    searchWhenStarted.current = null;
    setTarget(null);
  }, []);

  const start = useCallback(
    (href: string) => {
      const next = hrefParts(href);
      if (next.path === pathname && next.search === currentSearch()) {
        return;
      }
      pathWhenStarted.current = pathname;
      searchWhenStarted.current = currentSearch();
      setTarget(next);
    },
    [pathname],
  );

  // Clear when Next updates the path…
  useEffect(() => {
    if (!target || pathWhenStarted.current === null) {
      return;
    }
    if (pathname !== pathWhenStarted.current) {
      clear();
    }
  }, [pathname, target, clear]);

  // …or when only the query string changes (path stays the same).
  useEffect(() => {
    if (!target) {
      return;
    }
    function check() {
      if (pathWhenStarted.current === null) {
        return;
      }
      if (
        window.location.pathname !== pathWhenStarted.current ||
        currentSearch() !== (searchWhenStarted.current ?? '')
      ) {
        clear();
      }
    }
    const id = window.setInterval(check, 120);
    window.addEventListener('popstate', check);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('popstate', check);
    };
  }, [target, clear]);

  // Safety: never leave the bar spinning if the route never changes.
  useEffect(() => {
    if (!target) {
      return;
    }
    const timeout = window.setTimeout(clear, PENDING_TIMEOUT_MS);
    return () => window.clearTimeout(timeout);
  }, [target, clear]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor || !anchor.href || anchor.target === '_blank' || anchor.hasAttribute('download')) {
        return;
      }
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) {
        return;
      }
      start(`${url.pathname}${url.search}`);
    }
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [start]);

  const value = useMemo(() => ({ pending: Boolean(target), start }), [start, target]);

  return <NavigationPendingContext.Provider value={value}>{children}</NavigationPendingContext.Provider>;
}

export function NavigationPendingOverlay() {
  const { pending } = useNavigationPending();
  if (!pending) {
    return null;
  }
  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-1 overflow-hidden bg-emerald-100"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label="Opening page"
    >
      <div className="h-full w-1/3 animate-[navprogress_1s_ease-in-out_infinite] rounded-full bg-emerald-600" />
    </div>
  );
}
