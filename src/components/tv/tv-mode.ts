/** Remembered by the pairing page: this device opens the dashboard through the TV app. */
const KEY = 'ud.tv';

/**
 * Inline script in <head>, before anything else runs. Must be self-contained and in old syntax:
 *  - class "tv" on paired LG TVs (larger display, remote control, no controls that need an admin)
 *  - classes "no-cq" / "no-flexgap" for the CSS fallbacks from postcss-legacy-tv.cjs
 *  - globals that webOS 5 (Chromium 68) does not have yet
 */
export const TV_INIT_SCRIPT = `(function(){var w=window,c=document.documentElement.classList;
if(!('globalThis' in w))w.globalThis=w;
if(!w.queueMicrotask)w.queueMicrotask=function(f){Promise.resolve().then(f)};
if(!Object.fromEntries)Object.fromEntries=function(it){var o={};Array.from(it).forEach(function(e){o[e[0]]=e[1]});return o};
if(!Array.prototype.flat)Object.defineProperty(Array.prototype,'flat',{configurable:true,writable:true,value:function(d){d=d===undefined?1:Math.floor(d);return d<1?this.slice():this.reduce(function(a,x){return a.concat(Array.isArray(x)?x.flat(d-1):[x])},[])}});
if(!Array.prototype.flatMap)Object.defineProperty(Array.prototype,'flatMap',{configurable:true,writable:true,value:function(f,t){return this.map(f,t).flat()}});
if(!Array.prototype.at)Object.defineProperty(Array.prototype,'at',{configurable:true,writable:true,value:function(i){i=Math.trunc(i)||0;return this[i<0?this.length+i:i]}});
if(!Promise.allSettled)Promise.allSettled=function(l){return Promise.all(Array.from(l).map(function(p){return Promise.resolve(p).then(function(v){return{status:'fulfilled',value:v}},function(r){return{status:'rejected',reason:r}})}))};
if(!String.prototype.replaceAll)Object.defineProperty(String.prototype,'replaceAll',{configurable:true,writable:true,value:function(s,r){return s instanceof RegExp?this.replace(s,r):this.split(s).join(r)}});
var s=w.CSS&&CSS.supports;
if(!s||!CSS.supports('container-type','inline-size'))c.add('no-cq');
if(!s||!CSS.supports('inset','0'))c.add('no-flexgap');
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
