import { useEffect, useState } from 'react';

// See `MOBILE_SPEC.md` §2 ("Definitions"): compact is viewport width < 768px, the complement of
// regular. SSR-safe: `matchMedia` isn't available during server rendering, so the initial value is
// `false` (regular) and the real value is read after mount.

const COMPACT_QUERY = '(max-width: 767px)';

export interface UseLayoutResult {
  compact: boolean;
}

function getCompact(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(COMPACT_QUERY).matches;
}

/** `{ compact: boolean }`, backed by `matchMedia('(max-width: 767px)')`, updating on change. */
export function useLayout(): UseLayoutResult {
  const [compact, setCompact] = useState(getCompact);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQueryList = window.matchMedia(COMPACT_QUERY);

    function handleChange() {
      setCompact(mediaQueryList.matches);
    }

    handleChange();

    mediaQueryList.addEventListener('change', handleChange);
    return () => mediaQueryList.removeEventListener('change', handleChange);
  }, []);

  return { compact };
}

export default useLayout;
