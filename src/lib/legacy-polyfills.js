/**
 * Functions missing in the browsers of older LG TVs (webOS 4 = Chromium 53, webOS 5 = Chromium 68).
 * Runs first in the browser entry (see next.config.mjs); modern browsers skip every line.
 */
import ResizeObserverPolyfill from 'resize-observer-polyfill';

const w = window;
const oldFormatters = !('allSettled' in Promise);
const define = (target, name, value) => {
  if (!(name in target)) Object.defineProperty(target, name, { configurable: true, writable: true, value });
};

define(w, 'globalThis', w);
define(w, 'ResizeObserver', ResizeObserverPolyfill);
define(w, 'queueMicrotask', (f) => {
  Promise.resolve().then(f);
});

define(Object, 'values', (o) => Object.keys(o).map((k) => o[k]));
define(Object, 'entries', (o) => Object.keys(o).map((k) => [k, o[k]]));
define(Object, 'getOwnPropertyDescriptors', (o) => {
  const out = {};
  Reflect.ownKeys(o).forEach((k) => {
    out[k] = Object.getOwnPropertyDescriptor(o, k);
  });
  return out;
});
define(Object, 'fromEntries', (entries) => {
  const out = {};
  for (const [k, v] of entries) out[k] = v;
  return out;
});
define(Object, 'hasOwn', (o, k) => Object.prototype.hasOwnProperty.call(o, k));

define(Array.prototype, 'flat', function flat(depth = 1) {
  return depth < 1 ? this.slice() : this.reduce((a, x) => a.concat(Array.isArray(x) ? x.flat(depth - 1) : [x]), []);
});
define(Array.prototype, 'flatMap', function flatMap(f, self) {
  return this.map(f, self).flat();
});
function at(index) {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}
define(Array.prototype, 'at', at);
define(String.prototype, 'at', at);
define(Array.prototype, 'findLast', function findLast(f, self) {
  return this.slice().reverse().find(f, self);
});
define(Array.prototype, 'toSorted', function toSorted(f) {
  return this.slice().sort(f);
});

const pad = (s, length, fill) => fill.repeat(Math.max(0, length - s.length)).slice(0, Math.max(0, length - s.length));
define(String.prototype, 'padStart', function padStart(length, fill = ' ') {
  return pad(this, length, fill) + this;
});
define(String.prototype, 'padEnd', function padEnd(length, fill = ' ') {
  return this + pad(this, length, fill);
});
define(String.prototype, 'trimStart', String.prototype.trimLeft);
define(String.prototype, 'trimEnd', String.prototype.trimRight);
define(String.prototype, 'replaceAll', function replaceAll(search, value) {
  return search instanceof RegExp ? this.replace(search, value) : this.split(search).join(value);
});

define(Promise, 'allSettled', (list) =>
  Promise.all(
    Array.from(list).map((p) =>
      Promise.resolve(p).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason }),
      ),
    ),
  ),
);
define(Promise.prototype, 'finally', function onFinally(f) {
  return this.then(
    (v) => Promise.resolve(f()).then(() => v),
    (e) =>
      Promise.resolve(f()).then(() => {
        throw e;
      }),
  );
});

const inserted = (nodes) => {
  const fragment = document.createDocumentFragment();
  nodes.forEach((n) => fragment.appendChild(n instanceof Node ? n : document.createTextNode(String(n))));
  return fragment;
};
[Element.prototype, Document.prototype, DocumentFragment.prototype].forEach((proto) => {
  define(proto, 'append', function append(...nodes) {
    this.appendChild(inserted(nodes));
  });
  define(proto, 'prepend', function prepend(...nodes) {
    this.insertBefore(inserted(nodes), this.firstChild);
  });
});
define(Element.prototype, 'toggleAttribute', function toggleAttribute(name, force = !this.hasAttribute(name)) {
  if (force) this.setAttribute(name, '');
  else this.removeAttribute(name);
  return force;
});

// Requests cannot be cancelled there; callers only check signal.aborted and the error name
if (!('AbortController' in w)) {
  w.AbortController = class AbortController {
    constructor() {
      const target = document.createElement('i');
      const signal = {
        aborted: false,
        addEventListener: target.addEventListener.bind(target),
        removeEventListener: target.removeEventListener.bind(target),
      };
      this.signal = signal;
      this.abort = () => {
        if (signal.aborted) return;
        signal.aborted = true;
        target.dispatchEvent(new Event('abort'));
      };
    }
  };
}

// fetch() sent no cookies by default before Chromium 72
if (new Request('/').credentials === 'omit') {
  const nativeFetch = w.fetch;
  w.fetch = (input, init) =>
    nativeFetch.call(w, input, input instanceof Request ? init : Object.assign({ credentials: 'same-origin' }, init));
}

// MediaQueryList was no EventTarget yet
const mql = w.matchMedia('all');
if (!mql.addEventListener) {
  const proto = Object.getPrototypeOf(mql);
  define(proto, 'addEventListener', function addEventListener(_type, f) {
    this.addListener(f);
  });
  define(proto, 'removeEventListener', function removeEventListener(_type, f) {
    this.removeListener(f);
  });
}

// Before Chromium 76, every toLocaleString() call built a new formatter, which takes milliseconds on a TV
if (oldFormatters) {
  const cache = {};
  const cached = (Type, tag, options) => {
    const key = `${Type.name}|${tag}|${JSON.stringify(options)}`;
    return cache[key] || (cache[key] = new Type(tag, options));
  };
  const wrap = (proto, name, Type, needsOptions) => {
    const original = proto[name];
    proto[name] = function toLocale(tag, options) {
      // Without options, each date method has its own default fields
      if (needsOptions && !options) return original.call(this, tag);
      return cached(Type, tag, options).format(this);
    };
  };
  wrap(Number.prototype, 'toLocaleString', Intl.NumberFormat, false);
  ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'].forEach((name) => wrap(Date.prototype, name, Intl.DateTimeFormat, true));
}
