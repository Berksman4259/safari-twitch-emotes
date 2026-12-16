// ==UserScript==
// @name         Twitch Emotes for Safari (7TV, BTTV, FFZ)
// @namespace    safari-twitch-emotes
// @description  Shows 7TV, BetterTTV and FrankerFaceZ emotes in Twitch chat on Safari, with tooltips, tab completion and live 7TV updates. Unofficial.
// @version      2.1.0
// @homepageURL  https://github.com/Berksman4259/safari-twitch-emotes
// @supportURL   https://github.com/Berksman4259/safari-twitch-emotes/issues
// @updateURL    https://raw.githubusercontent.com/Berksman4259/safari-twitch-emotes/main/twitch-emotes-safari.user.js
// @downloadURL  https://raw.githubusercontent.com/Berksman4259/safari-twitch-emotes/main/twitch-emotes-safari.user.js
// @license      MIT
// @match        https://www.twitch.tv/*
// @match        https://twitch.tv/*
// @grant        GM.xmlHttpRequest
// @connect      7tv.io
// @connect      api.betterttv.net
// @connect      gql.twitch.tv
// @connect      api.ivr.fi
// @run-at       document-start
// @inject-into  content
// ==/UserScript==

(() => {
  'use strict';

  const LOG = (...a) => console.info('[Safari-Emotes]', ...a);

  // twitch.tv paths that are not channel names
  const RESERVED = new Set([
    'directory', 'settings', 'videos', 'search', 'downloads', 'following',
    'subscriptions', 'inventory', 'wallet', 'drops', 'turbo', 'prime', 'p',
    'jobs', 'store', 'friends', 'messages', 'payments', 'u', 'login', 'signup',
  ]);

  const FRAGMENT_SELECTOR = 'span.text-fragment, [data-a-target="chat-message-text"]';
  const INPUT_SELECTOR = '[data-a-target="chat-input"]';

  // BTTV emotes that overlay the previous emote (zero-width)
  const BTTV_ZERO_WIDTH = new Set(['SoSnowy', 'IceCold', 'SantaHat', 'TopHat', 'ReinDeer', 'CandyCane', 'cvMask', 'cvHazmat']);

  // Order = priority for equal names (channel before global, 7TV before BTTV before FFZ)
  const ORDER = ['7tv-channel', 'bttv-channel', 'ffz-channel', '7tv-global', 'bttv-global', 'ffz-global'];
  const stores = {};
  for (const k of ORDER) stores[k] = new Map();

  let currentKey = undefined;
  let loadToken = 0;

  // ---------- Network ----------

  function parseBody(r) {
    if (typeof r.responseText === 'string' && r.responseText.length) return JSON.parse(r.responseText);
    if (typeof r.response === 'string') return JSON.parse(r.response);
    return r.response;
  }

  function request(url, { method = 'GET', headers = {}, body } = {}) {
    if (typeof GM !== 'undefined' && GM && typeof GM.xmlHttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        GM.xmlHttpRequest({
          url, method, headers, data: body,
          onload: (r) => {
            if (r.status >= 200 && r.status < 300) {
              try { resolve(parseBody(r)); } catch (e) { reject(e); }
            } else {
              const err = new Error(`HTTP ${r.status} for ${url}`);
              err.status = r.status;
              reject(err);
            }
          },
          onerror: () => reject(new Error(`Network error for ${url}`)),
        });
      });
    }
    return fetch(url, { method, headers, body }).then((r) => {
      if (!r.ok) { const e = new Error(`HTTP ${r.status} for ${url}`); e.status = r.status; throw e; }
      return r.json();
    });
  }

  function twitchGql(query) {
    return request('https://gql.twitch.tv/gql', {
      method: 'POST',
      headers: { 'Client-Id': 'kimne78kx3ncx6brgo4mv6wki5h1ko', 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ query }),
    });
  }

  // ---------- Emote objects per provider ----------

  function from7tv(e, scope) {
    const host = e && e.data && e.data.host;
    if (!host || !host.url || !e.name) return null;
    const base = host.url.startsWith('//') ? 'https:' + host.url : host.url;
    return {
      name: e.name,
      src1: base + '/1x.webp',
      src2: base + '/2x.webp',
      big: base + '/4x.webp',
      zeroWidth: ((e.flags || 0) & 1) !== 0 || ((e.data.flags || 0) & 256) !== 0,
      provider: '7TV',
      scope,
    };
  }

  function fromBttv(e, scope) {
    if (!e || !e.id || !e.code) return null;
    const base = `https://cdn.betterttv.net/emote/${e.id}`;
    return {
      name: e.code,
      src1: base + '/1x.webp',
      src2: base + '/2x.webp',
      big: base + '/3x.webp',
      zeroWidth: BTTV_ZERO_WIDTH.has(e.code),
      provider: 'BTTV',
      scope,
    };
  }

  function fromFfz(e, scope) {
    if (!e || !e.code) return null;
    const img = e.images || {};
    const fallback = (n) => (e.id ? `https://cdn.frankerfacez.com/emote/${e.id}/${n}` : null);
    const src1 = img['1x'] || fallback(1);
    if (!src1) return null;
    return {
      name: e.code,
      src1,
      src2: img['2x'] || img['1x'] || fallback(2),
      big: img['4x'] || img['2x'] || src1,
      zeroWidth: false,
      provider: 'FFZ',
      scope,
    };
  }

  function fill(storeKey, list, convert, scope) {
    const map = new Map();
    for (const e of list || []) {
      const em = convert(e, scope);
      if (em) map.set(em.name, em);
    }
    stores[storeKey] = map;
    return map.size;
  }

  // ---------- Loading ----------

  async function loadGlobal() {
    const jobs = [
      request('https://7tv.io/v3/emote-sets/global')
        .then((set) => LOG(`7TV global: ${fill('7tv-global', set.emotes, from7tv, 'Global')}`)),
      request('https://api.betterttv.net/3/cached/emotes/global')
        .then((list) => LOG(`BTTV global: ${fill('bttv-global', list, fromBttv, 'Global')}`)),
      request('https://api.betterttv.net/3/cached/frankerfacez/emotes/global')
        .then((list) => LOG(`FFZ global: ${fill('ffz-global', list, fromFfz, 'Global')}`)),
    ].map((p) => p.then(rescanAll, (e) => LOG('Some global emotes failed to load:', e)));
    await Promise.all(jobs);
  }

  async function getTwitchId(login) {
    try {
      const res = await request(`https://api.ivr.fi/v2/twitch/user?login=${encodeURIComponent(login)}`);
      if (Array.isArray(res) && res[0] && res[0].id) return res[0].id;
    } catch (e) {
      LOG('ivr.fi lookup failed, trying Twitch GQL:', e);
    }
    const res = await twitchGql(`query{user(login:${JSON.stringify(login)}){id}}`);
    return res && res.data && res.data.user ? res.data.user.id : null;
  }

  async function getVodOwnerId(videoId) {
    const res = await twitchGql(`query{video(id:${JSON.stringify(videoId)}){owner{id login}}}`);
    const owner = res && res.data && res.data.video && res.data.video.owner;
    return owner ? owner : null;
  }

  async function loadChannel(ctx) {
    const token = ++loadToken;
    stores['7tv-channel'] = new Map();
    stores['bttv-channel'] = new Map();
    stores['ffz-channel'] = new Map();
    connectEvents(null);
    rescanAll();
    if (!ctx) return;

    let id = null;
    let label = ctx.login || `VOD ${ctx.vod}`;
    try {
      if (ctx.vod) {
        const owner = await getVodOwnerId(ctx.vod);
        if (owner) { id = owner.id; label = owner.login; }
      } else {
        id = await getTwitchId(ctx.login);
      }
    } catch (e) {
      LOG(`Could not resolve Twitch ID for ${label}:`, e);
    }
    if (token !== loadToken) return;
    if (!id) { LOG(`Channel ${label} not found`); return; }

    const still = () => token === loadToken;
    const note404 = (name) => (e) => {
      if (e && e.status === 404) LOG(`${label} has no ${name} emotes`);
      else LOG(`Failed to load ${name} emotes for ${label}:`, e);
    };

    const jobs = [
      request(`https://7tv.io/v3/users/twitch/${id}`).then((user) => {
        if (!still()) return;
        const set = user && user.emote_set;
        LOG(`7TV channel (${label}): ${fill('7tv-channel', set && set.emotes, from7tv, 'Channel')}`);
        if (set && set.id) connectEvents(set.id);
        rescanAll();
      }, note404('7TV')),
      request(`https://api.betterttv.net/3/cached/users/twitch/${id}`).then((data) => {
        if (!still()) return;
        const list = [...((data && data.channelEmotes) || []), ...((data && data.sharedEmotes) || [])];
        LOG(`BTTV channel (${label}): ${fill('bttv-channel', list, fromBttv, 'Channel')}`);
        rescanAll();
      }, note404('BTTV')),
      request(`https://api.betterttv.net/3/cached/frankerfacez/users/twitch/${id}`).then((list) => {
        if (!still()) return;
        LOG(`FFZ channel (${label}): ${fill('ffz-channel', list, fromFfz, 'Channel')}`);
        rescanAll();
      }, note404('FFZ')),
    ];
    await Promise.all(jobs);
  }

  // ---------- 7TV live updates (added/removed emotes without reload) ----------

  let ws = null;
  let wsSetId = null;
  let wsRetry = 0;

  function connectEvents(setId) {
    wsSetId = setId;
    if (ws) { const old = ws; ws = null; try { old.close(); } catch (_) { /* egal */ } }
    if (!setId) return;

    let sock;
    try { sock = new WebSocket('wss://events.7tv.io/v3'); } catch (e) { LOG('Live updates unavailable:', e); return; }
    ws = sock;

    sock.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch (_) { return; }
      if (msg.op === 1) {
        wsRetry = 0;
        sock.send(JSON.stringify({ op: 35, d: { type: 'emote_set.update', condition: { object_id: setId } } }));
        LOG('Live updates active');
        return;
      }
      if (msg.op !== 0 || !msg.d || msg.d.type !== 'emote_set.update') return;
      const body = msg.d.body;
      if (!body || body.id !== wsSetId) return;
      applySetUpdate(body);
    };

    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      const delay = Math.min(30000, 2000 * 2 ** wsRetry++);
      setTimeout(() => { if (wsSetId === setId && !ws) connectEvents(setId); }, delay);
    };
  }

  function applySetUpdate(body) {
    const map = new Map(stores['7tv-channel']);
    for (const p of body.pulled || []) {
      if (p.key === 'emotes' && p.old_value) { map.delete(p.old_value.name); LOG(`Emote removed: ${p.old_value.name}`); }
    }
    for (const u of body.updated || []) {
      if (u.key !== 'emotes') continue;
      if (u.old_value) map.delete(u.old_value.name);
      const em = from7tv(u.value, 'Channel');
      if (em) { map.set(em.name, em); LOG(`Emote updated: ${em.name}`); }
    }
    for (const p of body.pushed || []) {
      if (p.key !== 'emotes') continue;
      const em = from7tv(p.value, 'Channel');
      if (em) { map.set(em.name, em); LOG(`Emote added: ${em.name}`); }
    }
    stores['7tv-channel'] = map;
    rescanAll();
  }

  // ---------- Rendering in chat ----------

  function lookup(word) {
    for (const k of ORDER) {
      const em = stores[k].get(word);
      if (em) return em;
    }
    return null;
  }

  const wrapEmotes = new WeakMap();

  function makeImg(em, overlay) {
    const img = document.createElement('img');
    img.src = em.src1;
    if (em.src2) img.srcset = `${em.src1} 1x, ${em.src2} 2x`;
    img.alt = em.name;
    img.className = overlay ? 's7-emote s7-zw' : 's7-emote';
    img.decoding = 'async';
    return img;
  }

  function render(span) {
    if (span.dataset.s7orig === undefined) {
      // Only touch plain text fragments (no links, mentions etc.)
      if (span.children.length) return;
      span.dataset.s7orig = span.textContent;
    }
    const text = span.dataset.s7orig;
    const tokens = text.split(/(\s+)/);
    const hasEmote = tokens.some((t) => t && !/^\s+$/.test(t) && lookup(t));

    if (!hasEmote) {
      if (span.dataset.s7rendered) { span.textContent = text; delete span.dataset.s7rendered; }
      return;
    }

    const frag = document.createDocumentFragment();
    let buffer = '';
    let lastWrap = null;

    for (const tok of tokens) {
      if (!tok) continue;
      const isSpace = /^\s+$/.test(tok);
      const em = isSpace ? null : lookup(tok);
      if (!em) {
        buffer += tok;
        if (!isSpace) lastWrap = null;
        continue;
      }
      if (em.zeroWidth && lastWrap) {
        lastWrap.appendChild(makeImg(em, true));
        wrapEmotes.get(lastWrap).push(em);
        buffer = '';
        continue;
      }
      if (buffer) { frag.appendChild(document.createTextNode(buffer)); buffer = ''; }
      const wrap = document.createElement('span');
      wrap.className = 's7-wrap';
      wrap.appendChild(makeImg(em, false));
      wrapEmotes.set(wrap, [em]);
      frag.appendChild(wrap);
      lastWrap = wrap;
    }
    if (buffer) frag.appendChild(document.createTextNode(buffer));

    span.replaceChildren(frag);
    span.dataset.s7rendered = '1';
  }

  function rescanAll() {
    if (!document.body) return;
    hideTip();
    document.querySelectorAll(FRAGMENT_SELECTOR).forEach(render);
  }

  // ---------- Hover tooltip ----------

  let tipEl = null;
  let tipWrap = null;

  function ensureTip() {
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 's7-tip';
      tipEl.style.display = 'none';
    }
    if (!tipEl.isConnected && document.body) document.body.appendChild(tipEl);
    return tipEl;
  }

  function showTip(wrap) {
    const ems = wrapEmotes.get(wrap);
    if (!ems || !ems.length) return;
    const tip = ensureTip();
    tipWrap = wrap;
    tip.replaceChildren();

    const imgBox = document.createElement('div');
    imgBox.className = 's7-tip-img';
    ems.forEach((em, i) => {
      const img = document.createElement('img');
      img.src = em.big || em.src2 || em.src1;
      img.alt = em.name;
      if (i > 0) img.className = 's7-tip-zw';
      imgBox.appendChild(img);
    });
    tip.appendChild(imgBox);

    ems.forEach((em, i) => {
      const name = document.createElement('div');
      name.className = i === 0 ? 's7-tip-name' : 's7-tip-name s7-tip-sub';
      name.textContent = i === 0 ? em.name : `+ ${em.name}`;
      const meta = document.createElement('div');
      meta.className = 's7-tip-meta';
      meta.textContent = `${em.provider} · ${em.scope} emote${em.zeroWidth ? ' · Zero-width' : ''}`;
      tip.append(name, meta);
    });

    tip.style.display = 'block';
    const r = wrap.getBoundingClientRect();
    const h = tip.offsetHeight;
    const w = tip.offsetWidth;
    let left = r.left + r.width / 2 - w / 2;
    left = Math.max(6, Math.min(left, window.innerWidth - w - 6));
    let top = r.top - h - 8;
    if (top < 6) top = r.bottom + 8;
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function hideTip() {
    tipWrap = null;
    if (tipEl) tipEl.style.display = 'none';
  }

  document.addEventListener('mouseover', (e) => {
    const wrap = e.target && e.target.closest ? e.target.closest('.s7-wrap') : null;
    if (wrap && wrap !== tipWrap) showTip(wrap);
    else if (!wrap && tipWrap) hideTip();
  }, true);
  document.addEventListener('scroll', hideTip, true);

  // ---------- Tab completion in the chat input ----------

  const textareaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  let ac = null; // { input, matches, index, inserted }
  let popupEl = null;

  function getChatInput(el) {
    return el && el.closest ? el.closest(INPUT_SELECTOR) : null;
  }

  function isTextField(el) {
    return el.tagName === 'TEXTAREA' || el.tagName === 'INPUT';
  }

  function textBeforeCaret(input) {
    if (isTextField(input)) return input.value.slice(0, input.selectionStart);
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount) return null;
    const r = sel.getRangeAt(0);
    if (!input.contains(r.endContainer)) return null;
    const pre = document.createRange();
    pre.selectNodeContents(input);
    pre.setEnd(r.endContainer, r.endOffset);
    return pre.toString().replace(/\uFEFF/g, '');
  }

  function fireInput(el, inputType, data) {
    const ev = new InputEvent('beforeinput', { inputType, data, bubbles: true, cancelable: true, composed: true });
    const notHandled = el.dispatchEvent(ev);
    if (notHandled) {
      // No editor handled the event → classic fallback
      if (inputType === 'insertText') document.execCommand('insertText', false, data);
      else document.execCommand('delete', false);
    }
  }

  function replaceBeforeCaret(input, deleteCount, text) {
    if (isTextField(input)) {
      const end = input.selectionStart;
      const start = Math.max(0, end - deleteCount);
      const v = input.value;
      textareaSetter.call(input, v.slice(0, start) + text + v.slice(input.selectionEnd));
      input.selectionStart = input.selectionEnd = start + text.length;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    for (let i = 0; i < deleteCount; i++) fireInput(input, 'deleteContentBackward', null);
    if (text) fireInput(input, 'insertText', text);
  }

  function allEmotes() {
    const seen = new Map();
    ORDER.forEach((k, prio) => {
      for (const em of stores[k].values()) {
        if (!seen.has(em.name)) seen.set(em.name, { em, prio });
      }
    });
    return [...seen.values()];
  }

  function findMatches(prefix) {
    const lower = prefix.toLowerCase();
    return allEmotes()
      .filter(({ em }) => em.name.toLowerCase().startsWith(lower))
      .sort((a, b) => {
        const ca = a.em.name.startsWith(prefix) ? 0 : 1;
        const cb = b.em.name.startsWith(prefix) ? 0 : 1;
        if (ca !== cb) return ca - cb;
        const sa = a.em.scope === 'Channel' ? 0 : 1;
        const sb = b.em.scope === 'Channel' ? 0 : 1;
        if (sa !== sb) return sa - sb;
        if (a.em.name.length !== b.em.name.length) return a.em.name.length - b.em.name.length;
        return a.em.name.localeCompare(b.em.name);
      })
      .map(({ em }) => em);
  }

  function ensurePopup() {
    if (!popupEl) {
      popupEl = document.createElement('div');
      popupEl.className = 's7-ac';
      popupEl.style.display = 'none';
      popupEl.addEventListener('mousedown', (e) => e.preventDefault()); // keep focus in the input
      popupEl.addEventListener('click', (e) => {
        const item = e.target.closest('.s7-ac-item');
        if (!item || !ac) return;
        const idx = Number(item.dataset.idx);
        const em = ac.matches[idx];
        if (!em) return;
        ac.input.focus();
        replaceBeforeCaret(ac.input, ac.inserted.length, em.name + ' ');
        closeAutocomplete();
      });
    }
    if (!popupEl.isConnected && document.body) document.body.appendChild(popupEl);
    return popupEl;
  }

  function renderPopup() {
    if (!ac) return;
    const pop = ensurePopup();
    pop.replaceChildren();
    const max = 8;
    const start = Math.max(0, Math.min(ac.index - Math.floor(max / 2), ac.matches.length - max));
    const slice = ac.matches.slice(start, start + max);

    const head = document.createElement('div');
    head.className = 's7-ac-head';
    head.textContent = `${ac.index + 1}/${ac.matches.length} · Tab next, Shift+Tab back`;
    pop.appendChild(head);

    slice.forEach((em, i) => {
      const idx = start + i;
      const item = document.createElement('div');
      item.className = 's7-ac-item' + (idx === ac.index ? ' s7-ac-active' : '');
      item.dataset.idx = String(idx);
      const img = document.createElement('img');
      img.src = em.src1;
      if (em.src2) img.srcset = `${em.src1} 1x, ${em.src2} 2x`;
      const name = document.createElement('span');
      name.className = 's7-ac-name';
      name.textContent = em.name;
      const meta = document.createElement('span');
      meta.className = 's7-ac-meta';
      meta.textContent = `${em.provider} ${em.scope}`;
      item.append(img, name, meta);
      pop.appendChild(item);
    });

    const r = ac.input.getBoundingClientRect();
    pop.style.display = 'block';
    pop.style.left = `${r.left}px`;
    pop.style.width = `${Math.max(220, r.width)}px`;
    pop.style.bottom = `${window.innerHeight - r.top + 6}px`;
  }

  function closeAutocomplete() {
    ac = null;
    if (popupEl) popupEl.style.display = 'none';
  }

  document.addEventListener('keydown', (e) => {
    const input = getChatInput(e.target);
    if (!input) { if (ac) closeAutocomplete(); return; }

    if (e.key !== 'Tab') {
      if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) return;
      if (ac) closeAutocomplete();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    const before = textBeforeCaret(input);
    if (before == null) return;

    // Cycle through matches
    if (ac && ac.input === input && before.endsWith(ac.inserted)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const n = ac.matches.length;
      ac.index = (ac.index + (e.shiftKey ? -1 : 1) + n) % n;
      const next = ac.matches[ac.index].name + ' ';
      replaceBeforeCaret(input, ac.inserted.length, next);
      ac.inserted = next;
      renderPopup();
      return;
    }

    const m = /(\S+)$/.exec(before);
    if (!m) return;
    const word = m[1];
    const matches = findMatches(word);
    if (!matches.length) return; // let Twitch handle Tab normally

    e.preventDefault();
    e.stopImmediatePropagation();
    const first = matches[0].name + ' ';
    replaceBeforeCaret(input, word.length, first);
    ac = { input, matches, index: 0, inserted: first };
    if (matches.length > 1) renderPopup();
    else closeAutocomplete();
  }, true);

  document.addEventListener('focusout', (e) => {
    if (ac && e.target === ac.input) setTimeout(() => { if (ac && document.activeElement !== ac.input) closeAutocomplete(); }, 150);
  }, true);

  // ---------- Watch chat ----------

  let pending = new Set();
  let scheduled = false;

  function flush() {
    scheduled = false;
    const nodes = pending;
    pending = new Set();
    for (const node of nodes) {
      if (!node.isConnected) continue;
      if (node.matches && node.matches(FRAGMENT_SELECTOR)) render(node);
      if (node.querySelectorAll) node.querySelectorAll(FRAGMENT_SELECTOR).forEach(render);
    }
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const n of m.addedNodes) {
        if (n.nodeType === 1) pending.add(n);
      }
    }
    if (pending.size && !scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  });

  // ---------- Channel changes (Twitch is a single-page app) ----------

  function contextFromPath() {
    const parts = location.pathname.split('/').filter(Boolean).map((s) => s.toLowerCase());
    if (!parts.length) return null;
    if (parts[0] === 'videos' && /^\d+$/.test(parts[1] || '')) return { key: `vod:${parts[1]}`, vod: parts[1] };
    let login = null;
    if (['popout', 'embed', 'moderator'].includes(parts[0])) login = parts[1] || null;
    else if (!RESERVED.has(parts[0])) login = parts[0];
    if (!login || !/^[a-z0-9_]{1,25}$/.test(login)) return null;
    return { key: `ch:${login}`, login };
  }

  function checkChannel() {
    const ctx = contextFromPath();
    const key = ctx ? ctx.key : null;
    if (key !== currentKey) {
      currentKey = key;
      closeAutocomplete();
      loadChannel(ctx);
    }
  }

  // ---------- Start ----------

  function addStyle() {
    const style = document.createElement('style');
    style.textContent = `
      .s7-wrap { display: inline-flex; position: relative; vertical-align: middle; margin: -5px 0; }
      .s7-emote { height: 28px; width: auto; }
      .s7-wrap .s7-zw { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); pointer-events: none; }

      .s7-tip {
        position: fixed; z-index: 100000; pointer-events: none;
        background: #18181b; color: #efeff1; border: 1px solid #2f2f35; border-radius: 6px;
        padding: 8px 10px; text-align: center; max-width: 260px;
        font: 13px/1.35 Inter, Roobert, "Helvetica Neue", Arial, sans-serif;
        box-shadow: 0 4px 16px rgba(0,0,0,.5);
      }
      .s7-tip-img { position: relative; display: inline-flex; justify-content: center; margin-bottom: 6px; }
      .s7-tip-img img { height: 84px; width: auto; max-width: 240px; }
      .s7-tip-img .s7-tip-zw { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); }
      .s7-tip-name { font-weight: 600; word-break: break-all; }
      .s7-tip-sub { margin-top: 4px; }
      .s7-tip-meta { color: #adadb8; font-size: 12px; }

      .s7-ac {
        position: fixed; z-index: 100000;
        background: #18181b; color: #efeff1; border: 1px solid #2f2f35; border-radius: 6px;
        font: 13px/1.3 Inter, Roobert, "Helvetica Neue", Arial, sans-serif;
        box-shadow: 0 4px 16px rgba(0,0,0,.5); padding: 4px 0; box-sizing: border-box;
      }
      .s7-ac-head { color: #adadb8; font-size: 11px; padding: 2px 10px 4px; }
      .s7-ac-item { display: flex; align-items: center; gap: 8px; padding: 4px 10px; cursor: pointer; }
      .s7-ac-item:hover { background: #26262c; }
      .s7-ac-active, .s7-ac-active:hover { background: rgba(145, 71, 255, .35); }
      .s7-ac-item img { height: 24px; width: auto; max-width: 60px; }
      .s7-ac-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .s7-ac-meta { color: #adadb8; font-size: 11px; white-space: nowrap; }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  addStyle();
  observer.observe(document.documentElement, { childList: true, subtree: true });
  loadGlobal();
  checkChannel();
  setInterval(checkChannel, 1000);
})();
