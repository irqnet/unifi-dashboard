'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { isTvMode } from './tv-mode';

/** Container widths used in the code (Tailwind @md, @3xl, @[15rem] …), in rem */
const STEPS = [11, 15, 18, 28, 32, 48, 56, 80];

/** Browsers without container queries: note the reached widths on each container (see postcss-legacy-tv.cjs). */
function useContainerQueryFallback() {
  useEffect(() => {
    if (!document.documentElement.classList.contains('no-cq')) return;
    const known = new Set<Element>();
    const sizes = new ResizeObserver((entries) => {
      for (const e of entries) {
        const rem = e.contentRect.width / 16;
        const value = STEPS.filter((s) => rem >= s).map((s) => `${s}rem`).join(' ');
        if (e.target.getAttribute('data-cq') !== value) e.target.setAttribute('data-cq', value);
      }
    });
    const scan = () => {
      known.forEach((el) => {
        if (el.isConnected) return;
        sizes.unobserve(el);
        known.delete(el);
      });
      document.querySelectorAll('.\\@container').forEach((el) => {
        if (known.has(el)) return;
        known.add(el);
        sizes.observe(el);
      });
    };
    scan();
    const dom = new MutationObserver(scan);
    dom.observe(document.body, { childList: true, subtree: true });
    return () => {
      dom.disconnect();
      sizes.disconnect();
    };
  }, []);
}

const KEY_BACK = 461;

type WebOsWindow = Window & { webOSSystem?: { platformBack?: () => void }; PalmSystem?: { platformBack?: () => void } };

function leaveApp() {
  const w = window as WebOsWindow;
  const sys = w.webOSSystem ?? w.PalmSystem;
  if (sys?.platformBack) sys.platformBack();
  else window.close();
}

/** Remote control: up/down scroll, left/right switch between networks and hardware, Back closes or leaves. */
function useRemoteControl() {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTvMode()) return;
      const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
      if (e.keyCode === KEY_BACK) {
        e.preventDefault();
        // The detail view closes on Escape
        if (dialog) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        else if (pathname === '/hardware') router.replace('/');
        else leaveApp();
        return;
      }
      if (e.target instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const scroller = dialog?.querySelector<HTMLElement>('.overflow-y-auto') ?? document.scrollingElement;
        if (!scroller) return;
        const top = (e.key === 'ArrowDown' ? 0.6 : -0.6) * window.innerHeight;
        // Chromium 53 has neither smooth scrolling nor Element.scrollBy
        if ('scrollBehavior' in document.documentElement.style) scroller.scrollBy({ top, behavior: 'smooth' });
        else scroller.scrollTop += top;
      } else if (!dialog && e.key === 'ArrowRight' && pathname === '/') {
        router.replace('/hardware');
      } else if (!dialog && e.key === 'ArrowLeft' && pathname === '/hardware') {
        router.replace('/');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router, pathname]);
}

export function TvSupport() {
  useContainerQueryFallback();
  useRemoteControl();
  return null;
}
