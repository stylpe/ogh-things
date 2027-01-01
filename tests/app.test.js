import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import { LEVELS, VERIFIED_LEVELS, VERIFIED_MAX_LV } from '../public/js/data.js';
import { BREAKPOINTS, solve } from '../public/js/solver.js';
import { initApp, readPetLevel } from '../public/js/main.js';

const htmlPath = new URL('../public/index.html', import.meta.url);
const mainJsPath = new URL('../public/js/main.js', import.meta.url);
const html = fs.readFileSync(htmlPath, 'utf8');
const mainJs = fs.readFileSync(mainJsPath, 'utf8');

function boot(initialStorage = {}) {
  const defaults = {};
  for (const m of html.matchAll(/<input[^>]*\bid="([^"]+)"[^>]*>/g)) {
    const vm = m[0].match(/\bvalue="([^"]*)"/);
    defaults[m[1]] = vm ? vm[1] : '';
  }

  const elements = new Map();
  const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));

  const makeEl = (id) => {
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    let _innerHTML = '';
    const el = {
      id,
      value: defaults[id] ?? '',
      max: '',
      textContent: '',
      hidden: false,
      open: false,
      clientWidth: 720,
      clientHeight: id === 'chart-wrap' ? 270 : 480,
      offsetWidth: 260,
      style: {},
      className: '',
      classList: {
        add: (c) => classes.add(c),
        remove: (c) => classes.delete(c),
        toggle: (c, f) => (f === undefined ? (classes.has(c) ? classes.delete(c) : classes.add(c)) : f ? classes.add(c) : classes.delete(c)),
        contains: (c) => classes.has(c)
      },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) {
        _innerHTML = v;
        if (id === 'bp-body' || id === 'hull-body' || id === 'cmp-body') {
          children.length = 0;
          const rows = v.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) || [];
          for (let i = 0; i < rows.length; i++) {
            const rClasses = new Set();
            const cm = rows[i].match(/^<tr\s+class="([^"]+)"/);
            if (cm) for (const c of cm[1].split(/\s+/)) rClasses.add(c);
            children.push({
              html: rows[i],
              offsetTop: i * 32,
              offsetHeight: 32,
              classList: {
                add: (c) => rClasses.add(c),
                remove: (c) => rClasses.delete(c),
                contains: (c) => rClasses.has(c)
              }
            });
          }
        } else if (id === 'chart-legend' && v === '') {
          children.length = 0;
        }
      },
      children,
      appendChild: (ch) => children.push(ch),
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      dispatch: (ev) => {
        for (const fn of (listeners.get(ev) || [])) fn();
      },
      getContext: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 720, height: 270 }),
      scrollTo: (opts) => { el.lastScrollTo = opts; }
    };
    return el;
  };

  for (const id of htmlIds) elements.set(id, makeEl(id));
  const store = new Map(Object.entries(initialStorage));
  const fakeDoc = {
    getElementById: (id) => {
      if (!elements.has(id)) throw new Error(`Unknown element id: ${id}`);
      return elements.get(id);
    },
    createElement: (tag) => makeEl(tag),
    createTextNode: (t) => t
  };
  const fakeStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, v)
  };
  const fakeWin = { devicePixelRatio: 1, addEventListener: () => {} };
  const app = initApp(fakeDoc, fakeStorage, fakeWin);
  return { elements, store, ...app };
}

describe('public/index.html integrity', () => {
  test('every getElementById reference in main.js exists in public/index.html', () => {
    const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
    const jsIds = new Set([...mainJs.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]));
    for (const id of jsIds) {
      expect(htmlIds.has(id)).toBe(true);
    }
  });

  test('preserves editorial text updates verbatim', () => {
    expect(html).toContain('Overgeared Hero Pet Feed Optimizer');
    expect(html).toContain('52 etc');
    expect(html).toContain('./styles.css');
    expect(html).toContain('./js/main.js');
  });

  test('includes Fan Kit favicon, valid asset paths, and mandatory copyright notice', () => {
    expect(html).toContain('<link rel="icon" type="image/png" href="./assets/pet-feed.png">');
    expect(html).toContain('© 5minlab Corp. All rights reserved.');
    expect(html).toContain('Unofficial fan-made tool');

    const assetRefs = new Set([...html.matchAll(/\.\/assets\/([A-Za-z0-9._-]+\.png)/g)].map((m) => m[1]));
    expect(assetRefs.size).toBe(4);
    for (const file of assetRefs) {
      const assetPath = new URL(`../public/assets/${file}`, import.meta.url);
      expect(fs.existsSync(assetPath)).toBe(true);
    }
  });

  test('includes matching MIT license files, author credit, and package.json license', () => {
    const rootLicense = fs.readFileSync(new URL('../LICENSE', import.meta.url), 'utf8');
    const publicLicense = fs.readFileSync(new URL('../public/LICENSE.txt', import.meta.url), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

    expect(publicLicense).toBe(rootLicense);
    expect(rootLicense).toContain('MIT License');
    expect(rootLicense).toContain('Copyright (c) 2026 Mikal H Henriksen');
    expect(rootLicense).toContain('© 5minlab Corp. All rights reserved.');
    expect(html).toContain('Super Mikal');
    expect(html).toContain('href="./LICENSE.txt"');
    expect(pkg.license).toBe('MIT');
    expect(html).toContain('<link rel="canonical" href="https://ogh.supermikal.no/">');

    const headersPath = new URL('../public/_headers', import.meta.url);
    expect(fs.existsSync(headersPath)).toBe(true);
    expect(fs.readFileSync(headersPath, 'utf8')).toContain('Content-Security-Policy:');
  });
});

describe('app integration', () => {
  test('readPetLevel clamps invalid, low, and high values up to Lv. 80', () => {
    expect(readPetLevel('')).toBe(1);
    expect(readPetLevel('0')).toBe(1);
    expect(readPetLevel('-5')).toBe(1);
    expect(readPetLevel('99')).toBe(80);
    expect(readPetLevel('72.9')).toBe(72);
  });

  test('fresh load uses 10,000 + 1/1/1 defaults with 6 strategy rows and est-box hidden', () => {
    const { elements, chart } = boot();
    expect(elements.get('total-feed').textContent).toBe('10,000');
    expect(elements.get('opt-levels').textContent).toBe('32 / 32 / 28');
    expect(elements.get('opt-cost').textContent).toBe('9,935 / 65');
    expect(elements.get('est-box').hidden).toBe(true);
    expect(chart.state.yMode).toBe('abs');
    expect(chart.state.smooth).toBe(false);
    expect(chart.state.logX).toBe(true);
    expect(chart.state.offsetLines).toBe(true);
    expect(elements.get('btn-offset').classList.contains('active')).toBe(true);
    expect(chart.state.xMin).toBe(8000);
    expect(chart.state.xMax).toBe(12000);
    expect(elements.get('chart-range').textContent).toBe('8,000 – 12,000 feed');
    expect(elements.get('btn-focus').classList.contains('active')).toBe(true);
    const cmpBody = elements.get('cmp-body');
    expect(cmpBody.children.length).toBe(6);
    expect(cmpBody.innerHTML).toContain('Two maxed');
    expect(cmpBody.innerHTML).toContain('35 / 34 / 14');
    expect(cmpBody.innerHTML).toContain('42 / 14 / 8');
  });

  test('est-box stays hidden at 10,000 and appears when Single maxed or Optimal uses Lv. 57+', () => {
    const { elements, render } = boot();
    elements.get('pet1').value = '1';
    elements.get('pet2').value = '1';
    elements.get('pet3').value = '1';

    elements.get('feed').value = '10000';
    render();
    expect(elements.get('est-box').hidden).toBe(true);

    elements.get('feed').value = '31000';
    render();
    expect(elements.get('est-box').hidden).toBe(false);
    expect(elements.get('cmp-body').innerHTML).toContain('57 / 9 / 5');

    elements.get('feed').value = '100000';
    render();
    expect(elements.get('est-box').hidden).toBe(false);
    expect(elements.get('est-box').textContent).toContain('Lv. 57–80');
  });

  test('editing pet levels updates total feed, optimal split, and localStorage', () => {
    const { elements, store } = boot();
    elements.get('feed').value = '0';
    elements.get('pet1').value = '50';
    elements.get('pet2').value = '50';
    elements.get('pet3').value = '50';
    elements.get('pet1').dispatch('input');
    expect(elements.get('total-feed').textContent).toBe('55,785');

    elements.get('feed').value = '1190';
    elements.get('feed').dispatch('input');
    expect(elements.get('total-feed').textContent).toBe('56,975');
    expect(elements.get('opt-levels').textContent).toBe('53 / 53 / 43');
    expect(store.get('ogh_pet_feed')).toBe('1190');
    expect(store.get('ogh_pet_levels')).toBe('50,50,50');
  });

  test('legacy localStorage preserves total budget by setting pets to Lv. 1', () => {
    const { elements } = boot({ ogh_pet_feed: '12345' });
    expect(elements.get('pet1').value).toBe('1');
    expect(elements.get('pet2').value).toBe('1');
    expect(elements.get('pet3').value).toBe('1');
    expect(elements.get('total-feed').textContent).toBe('12,345');
  });

  test('new localStorage preserves unspent feed of 0', () => {
    const { elements } = boot({ ogh_pet_feed: '0', ogh_pet_levels: '30,30,30' });
    expect(elements.get('feed').value).toBe('0');
    expect(elements.get('total-feed').textContent).toBe('9,135');
  });

  test('blank/0/99 inputs clamp on render to Lv. 1..80 and normalize on change', () => {
    const { elements, render } = boot();
    elements.get('feed').value = '';
    elements.get('pet1').value = '';
    elements.get('pet2').value = '0';
    elements.get('pet3').value = '99';
    render();
    expect(elements.get('total-feed').textContent).toBe(LEVELS[79].cumCost.toLocaleString('en-US'));
    expect(elements.get('total-feed').textContent).not.toBe(VERIFIED_LEVELS[55].cumCost.toLocaleString('en-US'));

    elements.get('pet1').dispatch('change');
    elements.get('pet2').dispatch('change');
    elements.get('pet3').dispatch('change');
    expect(elements.get('pet1').value).toBe('1');
    expect(elements.get('pet2').value).toBe('1');
    expect(elements.get('pet3').value).toBe('80');
  });

  test('breakpoints table renders lazily with est. badges and preserves uneven-bp', () => {
    const { elements, render } = boot();
    const bpDetails = elements.get('bp-details');
    const bpBody = elements.get('bp-body');

    expect(bpBody.children.length).toBe(0);
    const total = BREAKPOINTS.length;
    const unevenCount = BREAKPOINTS.filter((bp) => bp.spread > 1).length;
    expect(elements.get('bp-legend').innerHTML).toContain(`${unevenCount.toLocaleString('en-US')} / ${total.toLocaleString('en-US')}`);

    bpDetails.open = true;
    bpDetails.dispatch('toggle');
    expect(bpBody.children.length).toBe(total);
    expect(bpBody.innerHTML).toContain('est-tag');

    const estRows = BREAKPOINTS.filter((bp) => bp.lvs[0] > VERIFIED_MAX_LV).length;
    expect(estRows).toBeGreaterThan(0);

    const idx10000 = solve(10000).idx;
    const idx9045 = solve(9045).idx;
    expect(bpBody.children[idx10000].classList.contains('active-bp')).toBe(true);
    expect(bpBody.children[idx10000].classList.contains('uneven-bp')).toBe(true);

    elements.get('feed').value = '9045';
    elements.get('pet1').value = '1';
    elements.get('pet2').value = '1';
    elements.get('pet3').value = '1';
    render();

    expect(bpBody.children[idx10000].classList.contains('active-bp')).toBe(false);
    expect(bpBody.children[idx10000].classList.contains('uneven-bp')).toBe(true);
    expect(bpBody.children[idx9045].classList.contains('active-bp')).toBe(true);
    expect(bpBody.children[idx9045].classList.contains('uneven-bp')).toBe(true);

    elements.get('bp-jump').dispatch('click');
    expect(typeof elements.get('bp-scroll').lastScrollTo?.top).toBe('number');
  });
});
