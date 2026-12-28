// Browser reporter. Add to a page: <script async src="https://YOUR-SERVER/sdk.js" data-key="KEY" data-release="1.0"></script>
// Records errors, what happened just before them, visits, page load time and request time.
// It never records typed text, query strings, request bodies, headers or cookies.
(function () {
  var tag = document.currentScript;
  var key = tag && tag.getAttribute('data-key');
  if (!key || window.eureka) return;
  var base = new URL(tag.src).origin + '/ingest/' + key + '/';
  var release = tag.getAttribute('data-release') || undefined;
  var environment = tag.getAttribute('data-environment') || 'production';
  var random = function () { return Math.random().toString(36).slice(2) + Date.now().toString(36); };
  var realFetch = window.fetch;
  var user;
  try {
    user = localStorage.getItem('eureka.user') || random();
    localStorage.setItem('eureka.user', user);
  } catch (e) { user = random(); }
  var session = random();
  var status = 'healthy';
  var sent = 0;
  var trail = [];
  var spans = [];

  function post(kind, body) {
    // A plain-text body avoids a preflight request; keepalive lets it finish as the page closes.
    try { realFetch.call(window, base + kind, { method: 'POST', body: JSON.stringify(body), keepalive: true }).catch(function () {}); } catch (e) {}
  }
  // Nothing here may ever break the page it is installed on.
  function safe(work) { return function () { try { return work.apply(this, arguments); } catch (e) {} }; }
  function clean(url) {
    try { var u = new URL(url, location.href); return (u.origin === location.origin ? '' : u.origin) + u.pathname; } catch (e) { return '?'; }
  }
  function step(kind, text) {
    trail.push({ at: Date.now(), kind: kind, text: String(text).slice(0, 200) });
    if (trail.length > 30) trail.shift();
  }
  function span(kind, name, ms, ok) {
    if (spans.length < 200) spans.push({ kind: kind, name: name, ms: Math.round(ms), ok: ok });
  }
  function flush() {
    if (spans.length) post('spans', { items: spans.splice(0, 100) });
  }
  function report() { post('session', { id: session, user: user, release: release, status: status }); }
  function agent() {
    var ua = navigator.userAgent;
    var browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox' : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Other';
    var os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'Other';
    return { browser: browser, system: os, device: /Mobi|Android|iPhone/.test(ua) ? 'Phone' : 'Computer' };
  }
  function frames(stack) {
    return String(stack || '').split('\n').map(function (line) {
      var m = line.match(/^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/) || line.match(/^(.*?)@(.+?):(\d+):\d+$/);
      return m && { function: m[1] || undefined, file: m[2].replace(/[?#].*$/, ''), line: Number(m[3]), inApp: !/node_modules|-extension:\/\//.test(m[2]) };
    }).filter(Boolean).slice(0, 50);
  }
  function capture(error, level) {
    if (sent++ >= 50) return;
    var e = error instanceof Error ? error : { message: String(error) };
    var tags = agent();
    tags.page = location.pathname;
    post('event', { type: e.name, message: String(e.message).slice(0, 1000), level: level || 'error', user: user, release: release, environment: environment, frames: frames(e.stack), tags: tags, trail: trail.slice() });
    step('error', e.message);
  }
  function crash(error) {
    capture(error, 'error');
    if (status !== 'crashed') { status = 'crashed'; report(); }
  }

  addEventListener('error', safe(function (e) { if (e.error || e.message) crash(e.error || e.message); }));
  addEventListener('unhandledrejection', safe(function (e) { crash(e.reason); }));
  addEventListener('click', safe(function (e) {
    var el = e.target.closest && e.target.closest('button, a, [role=button], input, select');
    if (!el) return;
    var name = /^(BUTTON|A)$/.test(el.tagName) ? (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40) : '';
    step('click', name ? 'Clicked "' + name + '"' : 'Clicked ' + el.tagName.toLowerCase() + (el.id ? ' #' + el.id : ''));
  }), true);

  step('page', 'Opened ' + location.pathname);
  ['pushState', 'replaceState'].forEach(function (name) {
    var real = history[name];
    history[name] = function () {
      var before = location.pathname;
      var out = real.apply(this, arguments);
      if (location.pathname !== before) step('page', 'Went to ' + location.pathname);
      return out;
    };
  });
  ['warn', 'error'].forEach(function (name) {
    var real = console[name];
    console[name] = function () {
      safe(function (args) { step('console', Array.prototype.map.call(args, String).join(' ')); })(arguments);
      return real.apply(this, arguments);
    };
  });

  var done = safe(function (method, url, started, code) {
    var path = clean(url);
    var ok = code > 0 && code < 400;
    step('request', method + ' ' + path + (code ? ' answered ' + code : ' failed'));
    span('request', method + ' ' + path, performance.now() - started, ok);
  });
  if (realFetch) {
    window.fetch = function (input, init) {
      var started = performance.now();
      var url = input && input.url ? input.url : String(input);
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      var out = realFetch.apply(this, arguments);
      out.then(function (r) { done(method, url, started, r.status); }, function () { done(method, url, started, 0); });
      return out;
    };
  }
  var realOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    var xhr = this;
    safe(function () {
      var started = performance.now();
      xhr.addEventListener('loadend', function () { done(String(method).toUpperCase(), url, started, xhr.status); }, { once: true });
    })();
    return realOpen.apply(this, arguments);
  };

  function measure() {
    var nav = performance.getEntriesByType('navigation')[0];
    if (nav && nav.loadEventEnd > 0) span('page', location.pathname, nav.loadEventEnd, true);
    flush();
  }
  if (document.readyState === 'complete') setTimeout(safe(measure), 0);
  else addEventListener('load', function () { setTimeout(safe(measure), 0); });
  setInterval(flush, 5000);
  addEventListener('pagehide', flush);

  window.eureka = {
    capture: safe(function (error, level) {
      capture(error, level);
      if (status === 'healthy') { status = 'errored'; report(); }
    }),
    log: safe(function (message, level) { post('log', { message: String(message).slice(0, 2000), level: level || 'info', release: release }); }),
  };
  report();
})();
