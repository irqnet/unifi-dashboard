/** Remembered by the pairing page: this device opens the dashboard through the TV app. */
const KEY = 'ud.tv';

/**
 * Inline script in <head>, before anything else runs. Must be self-contained and in old syntax:
 *  - class "tv" in the TV apps (larger display, remote control, no controls that need an admin)
 *  - class "tv-android" and the zoom for the Android TV app: a WebView is 960 px wide on most TVs, whatever
 *    their resolution, so scale to the 1280 px the TV view is laid out for (LG: fixed zoom in globals.css)
 *  - classes "no-cq" / "no-flexgap" / "no-grid" for the CSS fallbacks from postcss-legacy-tv.cjs
 */
export const TV_INIT_SCRIPT = `(function(){var c=document.documentElement.classList;
if(!CSS.supports('container-type','inline-size'))c.add('no-cq');
if(!CSS.supports('inset','0'))c.add('no-flexgap');
if(!CSS.supports('display','grid'))c.add('no-grid');
if(/UnifiDashboardTV/.test(navigator.userAgent)){c.add('tv');c.add('tv-android');var z=function(){document.documentElement.style.setProperty('--tv-zoom',(innerWidth||960)/1280)};z();addEventListener('resize',z)}
try{if(/Web0S/.test(navigator.userAgent)&&(location.pathname==='/tv'||localStorage.getItem('${KEY}')))c.add('tv')}catch(e){}
})();`;

export function enableTvMode() {
  // Only LG TVs (the Android TV app always has the class): opening /tv in a normal browser must not change its display
  if (!/Web0S/.test(navigator.userAgent)) return;
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
  document.documentElement.classList.add('tv');
}

export const isTvMode = () => document.documentElement.classList.contains('tv');
