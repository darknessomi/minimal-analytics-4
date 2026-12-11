/*!
MIT License

Copyright (c) 2026 Dariusz Więckiewicz

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
 */
// Self-hosted GA4 Web collection, adapted from idarek/minimal-analytics-4.
// react-ga4: initialize(id, { gtagUrl: "/gtag.js", gtagOptions: { ... } }).
// For manual SPA pageviews, set both send_page_view and track_history to false.
(function () {
  'use strict';

  const layer = window.dataLayer = window.dataLayer || [];
  const installed = Symbol.for('minimal-analytics-4.gtag');
  if (layer[installed]) return;

  const defaultEndpoint = '/g/collect';
  const sessionTimeout = 30 * 60 * 1000;
  const searchKeys = new Set(['q', 's', 'search', 'query', 'keyword']);
  const downloadExtensions = /\.(pdf|xlsx?|docx?|txt|rtf|csv|exe|key|pps|pptx?|7z|pkg|rar|gz|zip|avi|mov|mp4|mpe?g|wmv|midi?|mp3|wav|wma)$/i;
  const pageId = Date.now();
  const streams = new Map();
  const defaults = Object.create(null);
  const memory = new Map();
  const memoryOnly = new Set();
  let clientId;
  let previousUrl = pageUrl();
  let referrer = document.referrer;

  function pageUrl() {
    return location.href.split('#')[0];
  }

  function read(key) {
    if (memoryOnly.has(key)) return memory.get(key);
    try {
      return localStorage.getItem(key);
    } catch {
      return memory.get(key);
    }
  }

  function save(key, value) {
    memory.set(key, value);
    try {
      localStorage.setItem(key, value);
      memoryOnly.delete(key);
    } catch {
      memoryOnly.add(key);
      // Keep the identifiers stable for this document when storage is blocked.
    }
  }

  function getClientId() {
    if (clientId) return clientId;
    let cookieId;
    try {
      const cookieIds = Array.from(document.cookie.matchAll(/(?:^|;\s*)_ga=GA1\.(\d+)\.(\d+\.\d+)(?=;|$)/g));
      cookieIds.sort((a, b) => Number(a[1]) - Number(b[1]));
      cookieId = cookieIds[0]?.[2];
    } catch {
      // Sandboxed documents may forbid reading cookies.
    }
    clientId = cookieId || read('cid_v4') ||
      (Math.floor(Math.random() * 2147483647) + 1) + '.' + Math.floor(Date.now() / 1000);
    save('cid_v4', clientId);
    return clientId;
  }

  function endpointFor(base) {
    try {
      const url = base == null || base === ''
        ? new URL(defaultEndpoint, location.href)
        : new URL(base);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return;
      let path = url.pathname.replace(/\/+$/, '');
      if (!path.endsWith('/g/collect')) path += '/g/collect';
      url.pathname = path;
      url.hash = '';
      return url;
    } catch {
      // An invalid explicitly configured destination must not reroute this stream.
    }
  }

  function readSession(id) {
    try {
      return JSON.parse(read('minimal-ga4.session.' + id) || 'null');
    } catch {
      return null;
    }
  }

  function sessionFor(stream, eventName) {
    let state = readSession(stream.id);
    const now = Date.now();
    const firstVisit = !state?.sid;
    const start = firstVisit || now - state.last >= sessionTimeout;
    if (start) {
      const query = new URL(location.href).searchParams;
      state = {
        sid: Math.floor(now / 1000), count: (Number(state?.count) || 0) + 1,
        hits: 0, views: 0, engaged: false,
        source: query.get('utm_source'), medium: query.get('utm_medium'),
        campaign: query.get('utm_campaign'),
      };
    }
    state.last = now;
    state.hits++;
    if (eventName === 'page_view') state.views++;
    state.engaged ||= state.views >= 2 || eventName === 'purchase' || now - state.sid * 1000 >= 10000;
    save('minimal-ga4.session.' + stream.id, JSON.stringify(state));
    return { state, firstVisit, start };
  }

  // The wire format escapes literal tildes before joining item fields with "~".
  const itemKeys = new Map(Object.entries({
    item_id: 'id', item_name: 'nm', item_brand: 'br', item_variant: 'va',
    item_category: 'ca', item_category2: 'c2', item_category3: 'c3',
    item_category4: 'c4', item_category5: 'c5', item_list_id: 'li', item_list_name: 'ln',
    index: 'lp', price: 'pr', quantity: 'qt', discount: 'ds', coupon: 'cp',
    affiliation: 'af', location_id: 'lo', promotion_id: 'pi', promotion_name: 'pn',
    creative_name: 'cn', creative_slot: 'cs',
  }));

  function encodeItem(item) {
    const parts = [];
    for (const [name, value] of Object.entries(item || {})) {
      const code = itemKeys.get(name);
      if (code && (typeof value === 'string' || Number.isFinite(value))) {
        parts.push(code + String(value).replace(/~/g, '~~'));
      }
    }
    return parts.join('~');
  }

  const reserved = new Set([
    'send_to', 'send_page_view', 'track_history', 'server_container_url', 'groups',
    'event_callback', 'event_timeout', 'transport_type', 'allow_google_signals',
    'allow_ad_personalization_signals', 'user_id', 'client_id', 'currency', 'items',
    'page_location', 'page_path', 'page_title', 'page_referrer', 'debug_mode',
    'language', 'screen_resolution', 'engagement_time_msec',
  ]);

  function redactEmail(value) {
    return value.replace(/[\w.+%-]+(?:@|%40)[\w.-]+\.[a-z]{2,}/gi, '(redacted)');
  }

  function put(query, key, value) {
    if (value == null || value === '') return;
    query.set(key, typeof value === 'string' ? redactEmail(value) : String(value));
  }

  function addEventParams(query, params) {
    for (const [key, value] of Object.entries(params)) {
      if (reserved.has(key)) continue;
      if (key === 'transaction_id') put(query, 'ep.transaction_id', value);
      else if (Number.isFinite(value)) put(query, 'epn.' + key, value);
      else if (typeof value === 'boolean' || typeof value === 'string') put(query, 'ep.' + key, value);
    }
    if (Array.isArray(params.items)) {
      params.items.forEach((item, i) => put(query, 'pr' + (i + 1), encodeItem(item)));
    }
  }

  function post(url) {
    try {
      if (navigator.sendBeacon?.(url)) return;
    } catch {
      // Some browsers expose Beacon but reject it during delivery.
    }
    try {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.send();
    } catch {
      // Analytics transport must not interrupt the host application's event handler.
    }
  }

  function emit(stream, name, fields) {
    const options = stream.options;
    const url = endpointFor(options.server_container_url ?? defaults.server_container_url);
    if (!url) return;
    const params = { ...defaults, ...options, ...fields };
    const { state, firstVisit, start } = sessionFor(stream, name);
    const now = performance.now();
    const elapsed = stream.visibleSince === null ? 0 : Math.max(0, Math.round(now - stream.visibleSince));
    if (stream.visibleSince !== null) stream.visibleSince = now;
    const query = url.searchParams;
    const common = {
      v: 2, tid: stream.id, cid: params.client_id || getClientId(), uid: params.user_id,
      sid: state.sid, sct: state.count, _p: pageId, _s: state.hits,
      _fv: firstVisit ? 1 : undefined, _ss: start ? 1 : undefined, seg: state.engaged ? 1 : 0,
      _et: params.engagement_time_msec ?? (elapsed || undefined), en: name,
      dl: params.page_location ?? pageUrl(), dp: params.page_path,
      dt: params.page_title ?? document.title, dr: params.page_referrer ?? referrer,
      ul: params.language ?? navigator.language?.toLowerCase(),
      sr: params.screen_resolution ?? (screen.width + 'x' + screen.height),
      cs: state.source, cm: state.medium, cn: state.campaign, cu: params.currency,
      _dbg: params.debug_mode ? 1 : undefined,
    };
    for (const [key, value] of Object.entries(common)) put(query, key, value);
    addEventParams(query, params);
    post(url.href);
  }

  function track(stream, name, fields = {}) {
    const href = pageUrl();
    if (stream.href !== href) {
      stream.href = href;
      stream.page = {};
      stream.searchView = null;
      stream.scrolled = false;
    }
    if (name === 'page_view') {
      const page = {};
      for (const key of ['page_path', 'page_key', 'page_location', 'page_title', 'page_referrer']) {
        if (Object.prototype.hasOwnProperty.call(fields, key)) page[key] = fields[key];
      }
      stream.page = page;
      stream.scrolled = false;
    }
    const context = { ...stream.page, ...fields };
    emit(stream, name, context);

    // A virtual view/dialog on the same search results URL is not another search.
    if (name === 'page_view') {
      const locationValue = context.page_location ?? stream.options.page_location ?? defaults.page_location ?? href;
      let viewed;
      try { viewed = new URL(locationValue, href); } catch { return; }
      viewed.hash = '';
      if (stream.searchView === viewed.href) return;
      stream.searchView = viewed.href;
      for (const [key, term] of viewed.searchParams) {
        if (term && searchKeys.has(key.toLowerCase())) {
          emit(stream, 'view_search_results', { ...stream.page, search_term: term });
          break;
        }
      }
    }
  }

  function configure(id, options) {
    if (typeof id !== 'string' || !/^G-[\w-]+$/.test(id)) return;
    let stream = streams.get(id);
    if (stream) {
      Object.assign(stream.options, options);
      return;
    }
    stream = {
      id, options: { ...options }, href: pageUrl(), page: {}, searchView: null,
      scrolled: false, visibleSince: document.hidden ? null : performance.now(),
    };
    streams.set(id, stream);
    if ((stream.options.send_page_view ?? defaults.send_page_view) !== false) track(stream, 'page_view');
  }

  function dispatch(entry) {
    if (!entry || typeof entry[0] !== 'string') return;
    const [action, name, value, callback] = Array.from(entry);
    switch (action) {
      case 'config':
        configure(name, value);
        break;
      case 'set':
        if (typeof name === 'string') defaults[name] = value;
        else Object.assign(defaults, name);
        break;
      case 'event': {
        if (typeof name !== 'string' || !name) return;
        const fields = value || {};
        const targets = fields.send_to ?? defaults.send_to;
        const ids = targets == null ? [...streams.keys()] : [].concat(targets).flatMap(id => String(id).split(','));
        for (const id of new Set(ids.map(id => id.trim()))) {
          const stream = streams.get(id);
          if (stream) track(stream, name, fields);
        }
        if (typeof fields.event_callback === 'function') setTimeout(fields.event_callback, 0);
        break;
      }
      case 'get': {
        const stream = streams.get(name);
        if (stream && typeof callback === 'function') {
          let result = { ...defaults, ...stream.options }[value];
          if (value === 'client_id') result ??= getClientId();
          if (value === 'session_id') result = readSession(name)?.sid;
          if (value === 'session_number') result = readSession(name)?.count;
          setTimeout(() => callback(result), 0);
        }
        break;
      }
      // "js" marks initialization. "config" supplies the destination and starts measurement.
    }
  }

  function navigated() {
    const href = pageUrl();
    if (href === previousUrl) return;
    referrer = previousUrl;
    previousUrl = href;
    for (const stream of streams.values()) {
      stream.page = {};
      stream.searchView = null;
      stream.scrolled = false;
      stream.href = href;
      if ((stream.options.track_history ?? defaults.track_history) !== false) track(stream, 'page_view');
    }
  }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      navigated();
      return result;
    };
  }
  window.addEventListener('popstate', navigated);

  let pendingScroll = false;
  document.addEventListener('scroll', () => {
    if (pendingScroll) return;
    pendingScroll = true;
    requestAnimationFrame(() => {
      pendingScroll = false;
      const root = document.scrollingElement || document.documentElement;
      if (root.scrollHeight <= innerHeight || (root.scrollTop + innerHeight) < root.scrollHeight * 0.9) return;
      for (const stream of streams.values()) {
        if (stream.scrolled) continue;
        stream.scrolled = true;
        track(stream, 'scroll', { percent_scrolled: 90 });
      }
    });
  }, { passive: true });

  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || !/^https?:$/.test(link.protocol)) return;
    const file = link.pathname.split('/').pop();
    const match = downloadExtensions.exec(file);
    const download = link.hasAttribute('download') || !!match;
    if (!download && link.hostname === location.hostname) return;
    const fields = { link_url: link.href, link_domain: link.hostname, link_text: link.textContent.trim().slice(0, 100) };
    if (download) {
      fields.file_name = file;
      fields.file_extension = file.includes('.') ? file.split('.').pop().toLowerCase() : '';
    } else {
      fields.outbound = true;
    }
    for (const stream of streams.values()) track(stream, download ? 'file_download' : 'click', fields);
  }, true);

  document.addEventListener('visibilitychange', () => {
    for (const stream of streams.values()) {
      if (document.hidden && stream.visibleSince !== null) {
        track(stream, 'user_engagement');
        stream.visibleSince = null;
      } else if (!document.hidden && stream.visibleSince === null) {
        stream.visibleSince = performance.now();
      }
    }
  });

  // Preserve other consumers and the return value of dataLayer.push. Commands queued
  // during dispatch follow commands that were already waiting, including the initial backlog.
  const queue = layer.slice();
  const previousPush = layer.push;
  let draining = false;
  function drain() {
    if (draining) return;
    draining = true;
    try {
      for (let i = 0; i < queue.length; i++) dispatch(queue[i]);
    } finally {
      queue.length = 0;
      draining = false;
    }
  }
  layer[installed] = true;
  layer.push = function (...entries) {
    queue.push(...entries);
    const result = previousPush.apply(this, entries);
    drain();
    return result;
  };
  if (typeof window.gtag !== 'function') window.gtag = function () { layer.push(arguments); };
  drain();
})();
