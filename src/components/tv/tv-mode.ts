/** Remembered by the pairing page: this device opens the dashboard through the TV app. */
const KEY = 'ud.tv';

/**
 * Inline script in <head>, before anything else runs. Must be self-contained and in old syntax:
 *  - class "tv" on paired LG TVs (larger display, remote control, no controls that need an admin)
 *  - classes "no-cq" / "no-flexgap" / "no-grid" for the CSS fallbacks from postcss-legacy-tv.cjs
 */
export const TV_INIT_SCRIPT = `(function(){var c=document.documentElement.classList;
if(!CSS.supports('container-type','inline-size'))c.add('no-cq');
if(!CSS.supports('inset','0'))c.add('no-flexgap');
if(!CSS.supports('display','grid'))c.add('no-grid');
try{if(/Web0S/.test(navigator.userAgent)&&(location.pathname==='/tv'||localStorage.getItem('${KEY}')))c.add('tv')}catch(e){}
})();`;

export function enableTvMode() {
  // Only LG TVs: opening /tv in a normal browser must not change its display
  if (!/Web0S/.test(navigator.userAgent)) return;
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
  document.documentElement.classList.add('tv');
}

export const isTvMode = () => document.documentElement.classList.contains('tv');
