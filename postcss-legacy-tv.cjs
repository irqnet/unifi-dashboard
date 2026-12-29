/**
 * Fallbacks for the browsers of older LG TVs (webOS 5 = Chromium 68, webOS 22 = Chromium 87).
 * The added rules only apply below html.no-cq / html.no-flexgap, which legacy.ts sets when the
 * browser lacks the feature; other browsers keep using the original rules.
 *
 *  - container queries (Chromium 105): the same rules below [data-cq~="<min-width>"], an
 *    attribute maintained by LegacySupport.tsx
 *  - gap in flex containers (Chromium 84): margins between the children
 *  - inset (Chromium 87): top/right/bottom/left
 */
const FLEX = ':-webkit-any(.flex,.inline-flex,.sm\\:flex,.md\\:flex,.md\\:inline-flex,.lg\\:flex,.lg\\:inline-flex,.\\@\\[15rem\\]\\:flex,.\\@md\\:flex)';
/** Column containers that turn into rows: always (TVs are wider than "sm") or from a container width */
const ROW_ALWAYS = '.sm\\:flex-row';
const ROW_FROM = { '15rem': '.\\@\\[15rem\\]\\:flex-row', '28rem': '.\\@md\\:flex-row' };

const SINGLE_CLASS = /^\.(?:\\.|[\w-])+$/;

module.exports = () => ({
  postcssPlugin: 'legacy-tv',
  OnceExit(root, { Rule }) {
    root.walkDecls('inset', (d) => {
      for (const prop of ['top', 'right', 'bottom', 'left']) d.cloneBefore({ prop });
    });

    const gapFallback = (rule, prefix) => {
      if (!rule.selectors.every((s) => SINGLE_CLASS.test(s))) return [];
      let x;
      let y;
      rule.walkDecls(/^(gap|column-gap|row-gap)$/, (d) => {
        if (d.prop !== 'row-gap') x = d.value;
        if (d.prop !== 'column-gap') y = d.value;
      });
      const out = [];
      const add = (selector, decls) => {
        const r = new Rule({ selector, source: rule.source });
        for (const [prop, value] of Object.entries(decls)) if (value !== undefined) r.append({ prop, value });
        if (r.nodes.length) out.push(r);
      };
      for (const s of rule.selectors) {
        const row = '> * + *:not(.ml-auto):not(.mx-auto)';
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) ${row}`, { 'margin-left': x });
        // Text next to an icon is no element, so the icon carries the margin instead of its neighbour
        // (except in headings of the form icon, text, .font-normal suffix)
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > svg:first-child, html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > span:only-child`, { 'margin-right': x });
        add(`html.no-flexgap ${prefix}${s}${FLEX}:not(.flex-col) > svg:first-child + *:not(.ml-auto):not(.mx-auto):not(.font-normal)`, { 'margin-left': '0' });
        add(`html.no-flexgap ${prefix}${s}.flex-col:not(${ROW_ALWAYS}) > * + *:not(.mt-auto)`, { 'margin-top': y });
        add(`html.no-flexgap ${prefix}${s}.flex-col${ROW_ALWAYS} ${row}`, { 'margin-left': x });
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
      if (rule.some((n) => n.type === 'decl' && /^(gap|column-gap|row-gap)$/.test(n.prop))) plain.push(rule);
    });
    const containers = [];
    root.walkAtRules('container', (at) => {
      containers.push(at);
    });

    plain.forEach((rule) => insertAfter(rule, gapFallback(rule, '')));
    containers.forEach((at) => {
      const width = /^\(min-width:\s*([\d.]+rem)\)$/.exec(at.params)?.[1];
      if (!width) throw at.error('legacy-tv: only "(min-width: …rem)" container queries are supported');
      const scope = `[data-cq~="${width}"] `;
      const rules = [];
      at.each((rule) => {
        if (rule.type !== 'rule') return;
        const copy = rule.clone();
        copy.selectors = rule.selectors.map((s) => `html.no-cq ${scope}${s}`);
        rules.push(copy, ...gapFallback(rule, scope));
      });
      insertAfter(at, rules);
    });
  },
});
module.exports.postcss = true;
