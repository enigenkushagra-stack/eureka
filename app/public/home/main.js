const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

/* ---------- Motion switch: starts off for people who ask their system for less motion ---------- */
const toggle = $('motion');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let moving = !calm;
function setMotion(on) {
  moving = on;
  toggle.checked = on;
  root.classList.toggle('moving', on);
  root.classList.toggle('still', !on);
  onScroll();
}
toggle.addEventListener('change', () => setMotion(toggle.checked));

/* ---------- Hero: catch the bugs, fill the tub ---------- */
const hero = $('hero');
const TOTAL = 5;
const SHELLS = ['#FF5CC0', '#7C5CFF', '#A8E628', '#FF7A1A', '#FF5CC0'];
const STARTS = [[.2, .1], [.52, .2], [.84, .12], [.46, .5], [.04, .88]];
let bugs = [];
let caught = 0;

function setLevel() {
  const part = caught / TOTAL;
  $('water').style.transform = `translateY(${286 - part * 158}px)`;
  $('duck').style.transform = `translateY(${56 - part * 114}px)`;
  const left = TOTAL - caught;
  $('tally').textContent = left === TOTAL ? '5 bugs are loose. Catch them.' : left ? `${left} still loose.` : 'All caught. That is the feeling.';
  $('headline').textContent = left ? 'Something broke.' : 'Eureka!';
  hero.classList.toggle('full', !left);
  if (!left) {
    if (moving) $('headline').animate([{ transform: 'scale(.6) rotate(-6deg)' }, { transform: 'scale(1.06) rotate(1deg)', offset: .6 }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
    setTimeout(release, 9000);
  }
}
function release() {
  caught = 0;
  $('bugs').replaceChildren();
  bugs = STARTS.map(([x, y], i) => {
    const button = el('button', { type: 'button', ariaLabel: `Catch bug ${i + 1}` });
    button.innerHTML = '<svg aria-hidden="true"><use href="#bug"/></svg>';
    button.style.setProperty('--shell', SHELLS[i]);
    const size = innerWidth < 860 ? 64 : 84;
    const bug = { button, size, x: x * (hero.clientWidth - size), y: y * (hero.clientHeight - size), turn: Math.random() * 6.28, speed: 38 + i * 9 };
    button.addEventListener('click', () => grab(bug));
    $('bugs').append(button);
    place(bug);
    return bug;
  });
  setLevel();
}
function place(b) { b.button.style.transform = `translate(${b.x}px, ${b.y}px) rotate(${b.turn + 1.57}rad)`; }
async function grab(bug) {
  if (!bugs.includes(bug)) return;
  bugs = bugs.filter((b) => b !== bug);
  bug.button.disabled = true;
  const tub = hero.querySelector('.tub svg').getBoundingClientRect();
  const box = hero.getBoundingClientRect();
  const x = tub.left - box.left + tub.width * (.25 + Math.random() * .3);
  const y = tub.top - box.top + tub.height * .55;
  if (moving) {
    const from = bug.button.style.transform;
    await bug.button.animate([
      { transform: from }, { transform: `translate(${(bug.x + x) / 2}px, ${Math.min(bug.y, y) - 90}px) rotate(200deg) scale(1.25)`, offset: .45, easing: 'ease-in' },
      { transform: `translate(${x}px, ${y}px) rotate(420deg) scale(.3)` },
    ], { duration: 620, easing: 'ease-out' }).finished.catch(() => {});
  }
  bug.button.remove();
  caught += 1;
  setLevel();
}
let last = performance.now();
let heroSeen = true;
new IntersectionObserver(([e]) => { heroSeen = e.isIntersecting; }).observe(hero);
function crawl(now) {
  const dt = Math.min(.05, (now - last) / 1000);
  last = now;
  if (moving && heroSeen) {
    // Bugs walk around the two buttons, so they never sit on top of them.
    const box = hero.getBoundingClientRect();
    const keep = hero.querySelector('.pitch .row').getBoundingClientRect();
    for (const b of bugs) {
      // A bug that is focused holds still, so keyboard users can catch it.
      if (document.activeElement === b.button) continue;
      b.turn += (Math.random() - .5) * 5 * dt;
      b.x += Math.cos(b.turn) * b.speed * dt;
      b.y += Math.sin(b.turn) * b.speed * dt;
      const [w, h] = [hero.clientWidth - b.size, hero.clientHeight - b.size];
      if (b.x < 0 || b.x > w || b.y < 0 || b.y > h) {
        b.x = Math.max(0, Math.min(w, b.x)); b.y = Math.max(0, Math.min(h, b.y));
        b.turn = Math.atan2(h / 2 - b.y, w / 2 - b.x) + (Math.random() - .5);
      }
      const [cx, cy] = [b.x + b.size / 2 + box.left, b.y + b.size / 2 + box.top];
      const pad = b.size / 2 + 6;
      if (cx > keep.left - pad && cx < keep.right + pad && cy > keep.top - pad && cy < keep.bottom + pad) {
        const up = cy < (keep.top + keep.bottom) / 2;
        b.y = (up ? keep.top - pad : keep.bottom + pad) - b.size / 2 - box.top;
        b.turn = (up ? -1 : 1) * (Math.PI / 2 + (Math.random() - .5));
      }
      place(b);
    }
  }
  requestAnimationFrame(crawl);
}
addEventListener('pointermove', (e) => {
  if (!heroSeen) return;
  const p = $('duck').getBoundingClientRect();
  const a = Math.atan2(e.clientY - (p.top + p.height * .25), e.clientX - (p.left + p.width * .66));
  $('pupil').style.transform = `translate(${Math.cos(a) * 5}px, ${Math.sin(a) * 5}px)`;
}, { passive: true });

/* ---------- Demo: a pretend shop that throws real errors ---------- */
const BREAKS = {
  pay: { label: 'Pay now', said: 'Hmm, nothing happened. I will shop somewhere else.', meaning: 'The code tried to use something that was not there. The cart had not loaded yet.', code: ['function payNow(cart) {', '  const total = cart.total;', '  charge(total);'], bad: 1, run() { const cart = undefined; return cart.total; } },
  date: { label: 'Show delivery date', said: 'The date is just blank.', meaning: 'The code was given a date it cannot read.', code: ["const day = 'next Tuesday-ish';", 'label.textContent =', '  new Date(day).toISOString();'], bad: 2, run() { return new Date('next Tuesday-ish').toISOString(); } },
  reviews: { label: 'Load reviews', said: 'The reviews never show up.', meaning: 'The app expected data and got something else, often an error page.', code: ['const reply = await load(url);', 'const reviews = JSON.parse(reply);', 'show(reviews);'], bad: 1, run() { return JSON.parse('<!doctype html>'); } },
};
const trail = [{ at: Date.now(), text: 'Opened Duck Shop' }];
const issues = new Map();
let open = null;
let everBroke = false;

function drawList(fresh) {
  const n = issues.size;
  $('count').textContent = n ? `${n} ${n === 1 ? 'thing' : 'things'} to fix.` : everBroke ? 'Nothing left to fix.' : 'Nothing broken yet.';
  $('people').textContent = n ? 'Caught just now' : everBroke ? 'Break something else.' : 'Press a button in the shop.';
  $('issues').replaceChildren(...[...issues].reverse().map(([id, i]) => {
    const button = el('button', { type: 'button', onclick: () => show(id) }, el('b', { textContent: `${i.name}: ${i.message}` }), el('span', { textContent: i.times === 1 ? 'Once' : `${i.times} times` }));
    button.setAttribute('aria-pressed', String(id === open));
    return el('li', { className: id === fresh && moving ? 'new' : '' }, button);
  }));
}
function show(id, fresh) {
  open = id;
  drawList(fresh);
  const i = issues.get(id);
  $('detail').hidden = !i;
  if (!i) return;
  $('d-title').textContent = i.message;
  $('d-meaning').textContent = BREAKS[id].meaning;
  $('steps').replaceChildren(...i.steps.map((s) => el('li', {}, el('span', { textContent: s.last ? 'Then' : `${((i.at - s.at) / 1000).toFixed(1)} s before` }), s.text)));
  $('d-code').replaceChildren(...BREAKS[id].code.map((line, n) => n === BREAKS[id].bad ? el('mark', { textContent: line }) : `${line}\n`));
  $('scrub').max = i.steps.length - 1;
  $('scrub').value = i.steps.length - 1;
  scrub();
}
function scrub() {
  const at = Number($('scrub').value);
  [...$('steps').children].forEach((li, n) => { li.className = n > at ? 'later' : n === at ? 'here' : ''; });
  $('scrub').setAttribute('aria-valuetext', $('steps').children[at]?.textContent ?? '');
}
$('scrub').addEventListener('input', scrub);
$('fix').addEventListener('click', () => {
  issues.delete(open);
  show([...issues.keys()].at(-1) ?? null);
  $('said').textContent = 'You fixed it. The next customer never notices.';
});
document.querySelectorAll('[data-break]').forEach((button) => button.addEventListener('click', () => {
  const id = button.dataset.break;
  trail.push({ at: Date.now(), text: `Pressed "${button.textContent}"` });
  if (trail.length > 5) trail.shift();
  if (id === 'cart') { $('said').textContent = 'Added. This one works, so Eureka stays quiet.'; return; }
  try {
    BREAKS[id].run();
  } catch (error) {
    everBroke = true;
    $('said').textContent = BREAKS[id].said;
    const steps = [...trail, { last: true, text: 'It broke' }];
    const times = (issues.get(id)?.times ?? 0) + 1;
    issues.delete(id);
    issues.set(id, { name: error.name, message: error.message, at: Date.now(), times, steps });
    show(id, id);
    if (moving) { const shelf = document.querySelector('.shelf'); shelf.classList.remove('shake'); void shelf.offsetWidth; shelf.classList.add('shake'); }
  }
}));

/* ---------- River: each row is doubled so it loops without a gap ---------- */
document.querySelectorAll('.river div').forEach((row) => {
  const set = [...row.children];
  for (let n = 0; n < 3; n++) set.forEach((p) => { const copy = p.cloneNode(true); copy.setAttribute('aria-hidden', 'true'); row.append(copy); });
});

/* ---------- Scroll: the words slide past, the big bug drifts ---------- */
const words = $('words');
const lurker = document.querySelector('.lurker');
function onScroll() {
  const spans = [...words.children];
  if (!moving) { words.style.transform = ''; return; }
  const box = $('slide').getBoundingClientRect();
  const part = Math.max(0, Math.min(1, -box.top / (box.height - innerHeight)));
  const mid = (s) => s.offsetLeft + s.offsetWidth / 2 - innerWidth / 2;
  const [from, to] = [mid(spans[0]), mid(spans.at(-1))];
  const x = from + (to - from) * part;
  words.style.transform = `translateX(${-x}px)`;
  const near = spans.map((s) => Math.abs(mid(s) - x));
  spans.forEach((s, i) => s.classList.toggle('on', near[i] === Math.min(...near)));
  lurker.style.setProperty('--drift', `${lurker.parentElement.getBoundingClientRect().top * -.12}px`);
}
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', () => { onScroll(); if (caught < TOTAL) release(); });

/* ---------- Screens: arrows, dots, keys and dragging ---------- */
const SCREENS = [
  ['It explains the error.', 'What broke, in plain words, with the exact line of code and how many people it hit.'],
  ['It finds the slow bits.', 'Which pages and requests keep people waiting, measured from real visits.'],
  ['It checks your site is up.', 'Eureka visits your site around the clock and tells you when it stops answering.'],
];
const stage = $('stage');
const figures = [...stage.children];
let screen = 0;
function go(to) {
  screen = (to + SCREENS.length) % SCREENS.length;
  figures.forEach((f, i) => { f.style.setProperty('--at', i - screen); f.ariaHidden = String(i !== screen); });
  const box = $('said-screen');
  box.querySelector('h2').textContent = SCREENS[screen][0];
  box.querySelector('p').textContent = SCREENS[screen][1];
  [...$('dots').children].forEach((d, i) => d.setAttribute('aria-current', String(i === screen)));
}
SCREENS.forEach(([title], i) => $('dots').append(el('button', { type: 'button', ariaLabel: title, onclick: () => go(i) })));
$('prev').onclick = () => go(screen - 1);
$('next').onclick = () => go(screen + 1);
$('screens').addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') go(screen - 1); if (e.key === 'ArrowRight') go(screen + 1); });
let grip = null;
stage.addEventListener('pointerdown', (e) => { grip = e.clientX; stage.setPointerCapture(e.pointerId); stage.classList.add('drag'); });
stage.addEventListener('pointermove', (e) => { if (grip !== null) figures.forEach((f, i) => f.style.setProperty('--at', i - screen + (e.clientX - grip) / figures[0].offsetWidth)); });
const drop = (e) => {
  if (grip === null) return;
  const moved = e.type === 'pointerup' ? e.clientX - grip : 0;
  grip = null;
  stage.classList.remove('drag');
  go(Math.abs(moved) > 60 ? Math.max(0, Math.min(SCREENS.length - 1, screen - Math.sign(moved))) : screen);
};
stage.addEventListener('pointerup', drop);
stage.addEventListener('pointercancel', drop);

/* ---------- Install ---------- */
const at = location.origin;
const CODE = {
  'A website': `<script async src="${at}/sdk.js"\n  data-key="YOUR-KEY" data-release="1.0"></script>`,
  'Node.js': `process.on('uncaughtException', async (error) => {\n  console.error(error);\n  await fetch('${at}/ingest/YOUR-KEY/event', {\n    method: 'POST',\n    body: JSON.stringify({ type: error.name, message: error.message }),\n  }).catch(() => {});\n  process.exit(1);\n});`,
  Python: `import json, urllib.request\n\ndef report(error):\n    body = json.dumps({"type": type(error).__name__, "message": str(error)})\n    urllib.request.urlopen("${at}/ingest/YOUR-KEY/event", body.encode())`,
  PHP: `set_exception_handler(function ($e) {\n  file_get_contents('${at}/ingest/YOUR-KEY/event', false,\n    stream_context_create(['http' => ['method' => 'POST',\n      'content' => json_encode(['type' => get_class($e), 'message' => $e->getMessage()])]]));\n});`,
  'Something else': `curl -X POST ${at}/ingest/YOUR-KEY/event \\\n  -d '{"type":"TypeError","message":"x is null"}'`,
};
Object.keys(CODE).forEach((name) => $('lang').append(el('option', { textContent: name })));
const drawCode = () => { $('code').textContent = CODE[$('lang').value]; $('copy').textContent = 'Copy'; };
$('lang').addEventListener('change', drawCode);
$('copy').addEventListener('click', () => navigator.clipboard.writeText($('code').textContent).then(() => { $('copy').textContent = 'Copied'; }, () => { $('copy').textContent = 'Select the text to copy it'; }));

/* ---------- Pricing: read from the server, so it always matches the checkout ---------- */
let plans = [{ id: 'monthly', name: 'Monthly', cents: 499, note: 'Billed every month' }, { id: 'annual', name: 'Yearly', cents: 2999, note: 'Billed once a year' }, { id: 'lifetime', name: 'Forever', cents: 5999, note: 'Pay once, keep it' }];
function price(plan) {
  $('price').textContent = `$${(plan.cents / 100).toFixed(2)}`;
  $('per').textContent = plan.note;
  $('price').classList.remove('pop'); void $('price').offsetWidth; if (moving) $('price').classList.add('pop');
}
function drawPlans() {
  $('plans').querySelectorAll('label').forEach((l) => l.remove());
  plans.forEach((plan) => $('plans').append(el('label', {}, el('input', { type: 'radio', name: 'plan', checked: plan.id === 'annual', onchange: () => price(plan) }), el('span', { textContent: plan.name }))));
  price(plans.find((p) => p.id === 'annual') ?? plans[0]);
}
fetch('/v1/plans').then((r) => (r.ok ? r.json() : null)).then((d) => { if (d) { plans = d.plans; drawPlans(); } }).catch(() => {});

release(); drawList(); go(0); drawCode(); drawPlans(); setMotion(moving);
document.fonts.ready.then(onScroll);
requestAnimationFrame(crawl);
