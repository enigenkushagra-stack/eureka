import { DAY } from './logic.mjs';

/** Small seeded generator, so every example looks the same. */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const f = (fn, file, line, inApp = true) => ({ function: fn, file, line, inApp });
const step = (kind, text) => ({ kind, text });
const PROBLEMS = [
  {
    count: 190, from: 2.1, crash: true, page: '/checkout', release: '2.4.0', type: 'TypeError', message: "Cannot read properties of undefined (reading 'total')",
    frames: [f('showTotal', 'src/checkout/summary.js', 48), f('renderCheckout', 'src/checkout/index.js', 112), f('commitRoot', 'node_modules/react-dom/index.js', 2401, false)],
    trail: [step('page', 'Opened /cart'), step('click', 'Clicked "Checkout"'), step('page', 'Went to /checkout'), step('request', 'GET /api/cart answered 500')],
  },
  {
    count: 74, from: 6, crash: true, page: '/checkout', release: '2.3.1', type: 'PaymentError', message: 'Card was declined but the order was still created',
    frames: [f('placeOrder', 'src/checkout/pay.js', 87), f('onSubmit', 'src/checkout/form.js', 31)],
    trail: [step('page', 'Went to /checkout'), step('click', 'Clicked "Pay now"'), step('request', 'POST /api/pay answered 402'), step('request', 'POST /api/orders answered 201')],
  },
  {
    count: 41, from: 8.5, crash: false, page: '/search', release: '2.3.1', type: 'TimeoutError', message: 'Search did not answer within 8000 ms',
    frames: [f('search', 'src/search/api.js', 22), f('onType', 'src/search/box.js', 15)],
    trail: [step('page', 'Opened /'), step('click', 'Clicked "Search"'), step('page', 'Went to /search'), step('request', 'GET /api/search failed')],
  },
  {
    count: 23, from: 5, crash: true, page: '/product/18', release: '2.4.0', only: 'Safari', type: 'RangeError', message: 'Invalid time value',
    frames: [f('formatDelivery', 'src/product/delivery.js', 9), f('ProductPage', 'src/product/index.js', 64)],
    trail: [step('page', 'Opened /'), step('click', 'Clicked "Blue jacket"'), step('page', 'Went to /product/18')],
  },
  {
    count: 12, from: 8, crash: false, level: 'warning', page: '/', release: '2.3.1', type: 'ImageWarning', message: 'Banner image is 4.2 MB and slows the page',
    frames: [f('loadBanner', 'src/home/banner.js', 17)], trail: [step('page', 'Opened /')],
  },
];
const AGENTS = [['Chrome', 'Android', 'Phone', 0.42], ['Safari', 'iOS', 'Phone', 0.3], ['Chrome', 'Windows', 'Computer', 0.18], ['Firefox', 'Windows', 'Computer', 0.06], ['Safari', 'macOS', 'Computer', 0.04]];
const TIMES = [['page', '/', 1500, 0], ['page', '/checkout', 4300, 0], ['page', '/product/:id', 1900, 0], ['request', 'GET /api/cart', 240, 0.09], ['request', 'GET /api/search', 2600, 0.12], ['request', 'POST /api/pay', 900, 0.04], ['request', 'GET /api/products', 130, 0]];
const LOGS = [['info', 'Order 48213 placed'], ['info', 'User signed in'], ['warning', 'Stock is low for "Blue jacket"'], ['error', 'Cart service answered 500'], ['info', 'Discount code SPRING applied'], ['error', 'Payment provider declined the card'], ['warning', 'Search took longer than 5000 ms']];

/** Fills a project with nine days of believable activity for a made-up shop. */
export function fillExample(store, project, now) {
  const next = random(7);
  const pickAgent = (only) => {
    const list = only ? AGENTS.filter((a) => a[0] === only) : AGENTS;
    let roll = next() * list.reduce((sum, a) => sum + a[3], 0);
    return list.find((a) => (roll -= a[3]) <= 0) ?? list[0];
  };
  const events = PROBLEMS.flatMap((p) =>
    Array.from({ length: p.count }, (_, i) => {
      const [browser, system, device] = pickAgent(p.only);
      // The first event marks the start; later ones lean towards the present.
      const at = Math.round(now - p.from * DAY * (i ? 1 - next() ** 0.7 : 1) - 60_000);
      const trail = p.trail.map((s, n) => ({ ...s, at: at - (p.trail.length - n) * 2300 }));
      return { at, crash: p.crash, event: { type: p.type, message: p.message, level: p.level ?? 'error', user: `shopper-${Math.floor(next() * 400)}`, release: p.release, environment: 'production', frames: p.frames, trail, tags: { browser, system, device, page: p.page } } };
    }),
  ).sort((a, b) => a.at - b.at);
  store.batch(() => {
    for (const { at, event } of events) store.fileEvent(project, event, at, true);
    let n = 0;
    for (const { at, event, crash } of events) {
      if (crash) store.ingestSession(project, { id: `c${n++}`, user: event.user, release: event.release, status: 'crashed' }, at);
    }
    for (let i = 0; i < 6200; i++) {
      const age = next() * 7 * DAY;
      store.ingestSession(project, { id: `h${i}`, user: `shopper-${Math.floor(next() * 2600)}`, release: age < 2.2 * DAY ? '2.4.0' : '2.3.1', status: 'healthy' }, Math.round(now - age));
    }
    for (let i = 0; i < 1400; i++) {
      const [kind, name, typical, bad] = TIMES[Math.floor(next() * TIMES.length)];
      store.ingestSpans(project, [{ kind, name, ms: typical * (0.55 + next() ** 3 * 2.4), ok: next() >= bad }], Math.round(now - next() * 7 * DAY));
    }
    for (let i = 0; i < 120; i++) {
      const [level, message] = LOGS[Math.floor(next() * LOGS.length)];
      store.ingestLog(project, { level, message }, Math.round(now - next() * 2 * DAY));
    }
  });
}
