/**
 * @name Team Card Viewer
 * @description 只读显示插件：把装了「Team Card Plus」的人广播的自定义内容渲染出来。
 *              不提供任何编辑入口，不修改任何原生显示；没有广播的卡片一律不碰。
 * @version 1.1.0
 */
(() => {
  'use strict';

  const VERSION = '1.1.0';
  const TAG = 'TCP2';
  const POLL_MS = 2000;
  const CACHE_MS = 1200;

  // ---------- base64 ----------
  function fromB64(b) {
    try {
      const bin = atob(b);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    } catch (e) { return ''; }
  }

  // ---------- 安全清洗（内容来自别人，必须清） ----------
  const BAD_TAGS = 'script,style,iframe,object,embed,link,meta,form,input,textarea,button,select,base';
  function sanitize(html) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(html || '');
    tpl.content.querySelectorAll(BAD_TAGS).forEach((n) => n.remove());
    tpl.content.querySelectorAll('*').forEach((el) => {
      for (const a of Array.from(el.attributes)) {
        const n = a.name.toLowerCase();
        if (n.indexOf('on') === 0) { el.removeAttribute(a.name); continue; }
        if ((n === 'href' || n === 'src' || n === 'xlink:href' || n === 'action') &&
            /^\s*(javascript|data):/i.test(a.value)) {
          el.removeAttribute(a.name);
        }
      }
    });
    return tpl.innerHTML;
  }

  // ---------- 数据 ----------
  async function getJSON(url) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      if (!res.ok) return null;
      return await res.json();
    } catch (e) { return null; } finally { clearTimeout(t); }
  }

  const cache = { at: 0, members: [] };
  let inflight = null;

  function refresh() {
    if (inflight) return inflight;
    inflight = (async () => {
      const members = await getJSON('/lol-lobby/v2/lobby/members');
      cache.members = members || [];
      cache.at = Date.now();
      return cache.members;
    })().finally(() => { inflight = null; });
    return inflight;
  }

  // 读别人广播（回读时在 memberData.memberData；也兼容直接是字符串）
  function parsePeer(m) {
    const md = m && m.memberData;
    let raw = null;
    if (md && typeof md === 'object' && typeof md.memberData === 'string') raw = md.memberData;
    else if (typeof md === 'string') raw = md;
    if (!raw || raw.indexOf(TAG + '|') !== 0) return '';
    return fromB64(raw.slice(TAG.length + 1));
  }

  // ---------- 渲染（纯只读） ----------
  function renderAll() {
    if (Date.now() - cache.at > CACHE_MS) refresh().catch(() => {});

    for (const card of document.querySelectorAll('.custom-game-team-member')) {
      if (card.getAttribute('data-custom-member-type') !== 'player') continue;
      // 跳过自己那张卡：由 team-card-plus（可编辑版）单独负责，避免两插件各画一遍
      if (card.classList.contains('is-current-custom-player')) continue;
      const sid = card.getAttribute('data-custom-member-summoner-id');
      const host = card.querySelector('.custom-member-info-stats');
      if (!sid || !host) continue;

      const m = (cache.members || []).find((x) => String(x.summonerId) === String(sid));
      const html = m ? parsePeer(m) : '';

      // 没有广播就完全不碰这张卡（保持原生）
      const box = host.querySelector('[data-tcpv]');
      const sig = html || '';
      if (box && box.getAttribute('data-sig') === sig) continue;  // 无变化不写 DOM
      if (box) box.remove();
      if (!html) continue;

      const el = document.createElement('div');
      el.className = 'tcpv-box';
      el.setAttribute('data-tcpv', '1');
      el.setAttribute('data-sig', sig);
      el.innerHTML = sanitize(html);
      host.appendChild(el);
    }
  }

  // ---------- 样式 ----------
  function injectStyle() {
    if (document.getElementById('tcpv-style')) return;
    const st = document.createElement('style');
    st.id = 'tcpv-style';
    st.textContent =
      '[data-tcpv].tcpv-box{display:block;line-height:1.35;max-width:100%;overflow:hidden;}' +
      '[data-tcpv] *{max-width:100%;}';
    (document.head || document.documentElement).appendChild(st);
  }

  // ---------- 生命周期 ----------
  let timer = null, obs = null;

  function unload() {
    if (timer) { clearInterval(timer); timer = null; }
    if (obs) { obs.disconnect(); obs = null; }
    document.querySelectorAll('[data-tcpv]').forEach((n) => n.remove());
    const st = document.getElementById('tcpv-style');
    if (st) st.remove();
  }

  function start() {
    injectStyle();
    refresh().then(renderAll).catch(() => {});
    timer = setInterval(renderAll, POLL_MS);
    // 只观察 body 直接子节点 + 400ms 防抖；渲染只往 stats 容器加子节点，
    // 不落在被观察层级，配合 data-sig 去重不会自激。
    let t = null;
    obs = new MutationObserver(() => {
      if (t) clearTimeout(t);
      t = setTimeout(() => { t = null; renderAll(); }, 400);
    });
    obs.observe(document.body, { childList: true });
  }

  const prev = window.__teamCardViewer;
  if (prev && typeof prev.unload === 'function') { try { prev.unload(); } catch (e) {} }
  window.__teamCardViewer = {
    version: VERSION,
    unload,
    render: renderAll,
    __injectMembers: (list) => { cache.members = list || []; cache.at = Date.now(); renderAll(); },
    status: () => ({
      peers: (cache.members || []).filter((m) => parsePeer(m)).length,
      boxes: document.querySelectorAll('[data-tcpv]').length,
      at: cache.at,
    }),
  };

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);
  console.log('[TeamCardViewer] loaded v' + VERSION);
})();
