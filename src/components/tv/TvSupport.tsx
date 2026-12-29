'use client';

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

/** Remote control: the TV view fits on one screen, so only Back does something. */
function useRemoteControl() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isTvMode() || e.keyCode !== KEY_BACK) return;
      e.preventDefault();
      leaveApp();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export function TvSupport() {
  useContainerQueryFallback();
  useRemoteControl();
  return null;
}
