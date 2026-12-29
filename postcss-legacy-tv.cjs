/**
 * Fallbacks for the browsers of older LG TVs (webOS 4 = Chromium 53, webOS 5 = 68, webOS 22 = 87).
 *
 * For all browsers (same result, older notation):
 *  - rgb(1 2 3 / 0.5) and #rrggbbaa (Chromium 65 / 62): rgba(1, 2, 3, 0.5)
 *  - inset (Chromium 87): top/right/bottom/left
 *
 * Only below classes that tv-mode.ts sets when the browser lacks the feature:
 *  - html.no-cq, container queries (Chromium 105): the same rules below [data-cq~="<min-width>"],
 *    an attribute maintained by TvSupport.tsx
 *  - html.no-flexgap, gap in flex containers (Chromium 84): margins between the children
 *  - html.no-grid, CSS grid (Chromium 57): flex containers. Equal columns wrap, other column lists
 *    become a single row. The tile grid has its own rules in globals.css.
 */
const FLEX = ':-webkit-any(.flex,.inline-flex,.sm\\:flex,.md\\:flex,.md\\:inline-flex,.lg\\:flex,.lg\\:inline-flex,.\\@\\[15rem\\]\\:flex,.\\@md\\:flex)';
/** Column containers that turn into rows: always (TVs are wider than "sm") or from a container width */
const ROW_ALWAYS = '.sm\\:flex-row';
const ROW_FROM = { '15rem': '.\\@\\[15rem\\]\\:flex-row', '28rem': '.\\@md\\:flex-row' };

/** rgb(R G B / A) → rgba(R, G, B, A); the colour variables hold comma-separated triplets, too */
function legacyColors(value) {
  let out = value.replace(/#([0-9a-f]{4}|[0-9a-f]{8})\b/gi, (_, hex) => {
    const h = hex.length === 4 ? hex.replace(/./g, '$&$&') : hex;
    const n = [0, 2, 4, 6].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
    return `rgba(${n[0]}, ${n[1]}, ${n[2]}, ${Math.round((n[3] / 255) * 1000) / 1000})`;
  });
  let from = 0;
  for (let start = out.indexOf('rgb(', from); start >= 0; start = out.indexOf('rgb(', from)) {
    let depth = 0;
    let slash = -1;
    let end = start + 3;
    for (; end < out.length; end++) {
      if (out[end] === '(') depth++;
      else if (out[end] === ')' && --depth === 0) break;
      else if (out[end] === '/' && depth === 1) slash = end;
    }
    const color = out.slice(start + 4, slash < 0 ? end : slash).trim().replace(/^([\d.]+)\s+([\d.]+)\s+([\d.]+)$/, '$1, $2, $3');
    const next = slash < 0 ? `rgb(${color})` : `rgba(${color}, ${out.slice(slash + 1, end).trim()})`;
    out = out.slice(0, start) + next + out.slice(end + 1);
    from = start + next.length;
  }
  return out;
}

/** Splits a column list at spaces outside of parentheses */
const columnList = (v) => v.match(/(?:[^\s(]+(?:\([^)]*\))?)/g) ?? [];

function columnStyle(col) {
  const minmax = /^minmax\(([^,]+),\s*([^)]+)\)$/.exec(col);
  if (/fr\)?$/.test(col)) return { flex: '1 1 0%', 'min-width': '0' };
  if (minmax) return { flex: '0 0 auto', 'min-width': minmax[1] };
  if (col === 'auto') return { flex: '0 0 auto' };
  return { flex: `0 0 ${col}`, width: col };
}

// Tailwind writes a comma in a class name as "\2c "
const SINGLE_CLASS = /^\.(?:\\2c |\\.|[\w-])+$/;
const GRID = ':-webkit-any(.grid, .\\@md\\:grid)';

module.exports = () => ({
  postcssPlugin: 'legacy-tv',
  OnceExit(root, { Rule }) {
    root.walkDecls((d) => {
      if (d.prop.startsWith('--')) d.value = d.value.replace(/^\s*(\d+) (\d+) (\d+)\s*$/, '$1, $2, $3');
      if (/rgb\(|#/.test(d.value)) d.value = legacyColors(d.value);
    });
    root.walkDecls('inset', (d) => {
      for (const prop of ['top', 'right', 'bottom', 'left']) d.cloneBefore({ prop });
    });

    const make = (rule, out, selector, decls) => {
      const r = new Rule({ selector, source: rule.source });
      for (const [prop, value] of Object.entries(decls)) if (value !== undefined) r.append({ prop, value });
      if (r.nodes.length) out.push(r);
    };

    const gridFallback = (rule, prefix) => {
      const out = [];
      if (!rule.selectors.every((s) => SINGLE_CLASS.test(s) && !s.startsWith('.tile-'))) return out;
      const sel = (suffix) => rule.selectors.map((s) => `html.no-grid ${prefix}${s}${suffix}`).join(', ');
      rule.walkDecls((d) => {
        if (d.prop === 'display' && d.value === 'grid') {
          make(rule, out, sel(''), { display: 'flex', 'flex-wrap': 'wrap' });
          // From a container width on (@md:grid), the columns are already set on the children
          make(rule, out, sel(' > *'), { flex: prefix ? undefined : '1 1 100%', 'min-width': '0' });
        } else if (d.prop === 'grid-template-columns') {
          const n = /^repeat\((\d+),/.exec(d.value)?.[1];
          if (n) {
            // A little less than the share, the rest is distributed; up to 1.5rem of gap fits in between
            make(rule, out, sel(' > *'), { flex: `1 1 calc(100% / ${n} - 1.5rem)`, 'max-width': `calc(100% / ${n})` });
          } else {
            // One row: no need for the negative margin of wrapping grids (see gapFallback)
            make(rule, out, sel(''), { 'flex-wrap': 'nowrap', 'margin-right': '0 !important' });
            make(rule, out, sel(' > *'), { 'margin-bottom': '0 !important' });
            make(rule, out, sel(' > :last-child'), { 'margin-right': '0 !important' });
            columnList(d.value).forEach((col, i) => make(rule, out, sel(` > :nth-child(${i + 1})`), { 'max-width': 'none', ...columnStyle(col) }));
          }
        }
      });
      return out;
    };

    const gapFallback = (rule, prefix) => {
      if (!rule.selectors.every((s) => SINGLE_CLASS.test(s))) return [];
      let x;
      let y;
      rule.walkDecls(/^(gap|column-gap|row-gap)$/, (d) => {
        if (d.prop !== 'row-gap') x = d.value;
        if (d.prop !== 'column-gap') y = d.value;
      });
      const out = [];
      const add = (selector, decls) => make(rule, out, selector, decls);
      for (const s of rule.selectors) {
        const row = '> * + *:not(.ml-auto):not(.mx-auto)';
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) ${row}`, { 'margin-left': x });
        // Text next to an icon is no element, so the icon carries the margin instead of its neighbour
        // (except in headings of the form icon, text, .font-normal suffix)
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > svg:first-child, html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > span:only-child`, { 'margin-right': x });
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > svg:first-child + *:not(.ml-auto):not(.mx-auto):not(.font-normal)`, { 'margin-left': '0' });
        add(`html.no-flexgap ${prefix}${s}.flex-col:not(${ROW_ALWAYS}) > * + *:not(.mt-auto)`, { 'margin-top': y });
        add(`html.no-flexgap ${prefix}${s}.flex-col${ROW_ALWAYS} ${row}`, { 'margin-left': x });
        // The negative margin hides the gap after the last column
        add(`html.no-grid ${prefix}${s}${GRID}`, { 'margin-right': x && `-${x}` });
        add(`html.no-grid ${prefix}${s}${GRID} > *`, { 'margin-right': x, 'margin-bottom': y });
        if (!prefix) {
          for (const [width, cls] of Object.entries(ROW_FROM)) {
            add(`html.no-flexgap [data-cq~="${width}"] ${s}.flex-col${cls} ${row}`, { 'margin-left': x, 'margin-top': '0' });
          }
        }
      }
      return out;
    };

    const insertAfter = (node, rules) => rules.reverse().forEach((r) => node.after(r));

    // Collect first: the tree is changed afterwards
    const plain = [];
    root.walkRules((rule) => {
      const parent = rule.parent;
      if (parent.type === 'atrule' && parent.name === 'container') return;
      if (rule.some((n) => n.type === 'decl' && (/^(gap|column-gap|row-gap|grid-template-columns)$/.test(n.prop) || (n.prop === 'display' && n.value === 'grid')))) plain.push(rule);
    });
    const containers = [];
    root.walkAtRules('container', (at) => {
      containers.push(at);
    });

    plain.forEach((rule) => insertAfter(rule, [...gridFallback(rule, ''), ...gapFallback(rule, '')]));
    containers.forEach((at) => {
      const width = /^\(min-width:\s*([\d.]+rem)\)$/.exec(at.params)?.[1];
      if (!width) throw at.error('legacy-tv: only "(min-width: …rem)" container queries are supported');
      const scope = `[data-cq~="${width}"] `;
      const rules = [];
      at.each((rule) => {
        if (rule.type !== 'rule') return;
        const copy = rule.clone();
        copy.selectors = rule.selectors.map((s) => `html.no-cq ${scope}${s}`);
        rules.push(copy, ...gridFallback(rule, scope), ...gapFallback(rule, scope));
      });
      insertAfter(at, rules);
    });
  },
});
module.exports.postcss = true;
