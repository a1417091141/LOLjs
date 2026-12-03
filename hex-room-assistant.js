// ==PenguLoader==
// @name        Hex Room Assistant
// @description 综合好友 / 10刚房间 / 人才市场，一键创建自定义房与匹配房
// @version     3.8.0
// @author      HexCoreAux
// ==/PenguLoader==

(function () {
  'use strict';

/* ================= 全局单例守卫（防重复注入） =================
   页面被重复 eval（云端加载器重载 / 手动注入）时，旧实例先自我销毁，
   新实例接管。否则每个实例都会新增一份 2 秒 tick 和 25/20 秒轮询，
   叠加后帧率会明显下降。 */
const GLOBAL_KEY = '__hexRoomAssistant';
let G = window[GLOBAL_KEY];
if (!G || typeof G !== 'object') {
  G = window[GLOBAL_KEY] = { seq: 0, instance: null };
}
const MY_SEQ = ++G.seq;
let destroyed = false;

function isStale() {
  return destroyed || G.seq !== MY_SEQ;
}

const CFG = {
  friend: { name: '风落酒醒', tag: '39985', fullName: '风落酒醒#39985' },
  SERVER_URL: 'https://xn--6rs793afrvxgh.cc.cd/yaofan/rooms.php',
  UPLOAD_URL: 'https://xn--6rs793afrvxgh.cc.cd/yaofan/upload_room.php',
  DELETE_URL: 'https://xn--6rs793afrvxgh.cc.cd/yaofan/delete_room.php',
  ROOMS_MS: 25000,
  SERVER_MS: 20000,
  TICK_MS: 2000,
  RENEW_MS: 60000,
  FETCH_TIMEOUT_MS: 12000,
  KEYWORDS: ['10刚', '十刚', '十钢', '10钢', '八角笼', '8角笼', '战斗刚', '战斗钢', '海克斯大乱斗'],

  /* ================= 地图皮肤（嚎哭深渊系） ===================
     数据来源：LCU 接口 GET /lol-maps/v2/maps 的 gameMutator 字段。
     该接口里 mapStringId='HA' 的条目（mapId 全都是 12）：
       随机地图 / ARAM / ''                     → 默认嚎哭深渊
       随机地图 / ARAM / MapSkin_HA_Crepe       → 嚎哭深渊皮肤
       屠夫之桥 / ARAM / MapSkin_HA_Bilgewater  → 屠夫之桥
       莲华栈桥 / ARAM / MapSkin_Map12_Bloom    → 莲华栈桥
       随机地图 / KIWI / ''                     → 海克斯大乱斗默认
     ⚠️ 皮肤必须放进 configuration.aramMapMutator 才生效：
        写成 gameMutator / mutators.mapSkin / 顶层字段都会被服务端丢弃
        （回读 gameConfig 时这些键根本不存在）。
     实测 3270（KIWI）配 aramMapMutator 建房返回 200，
     queueId=3270 / gameMode=KIWI / mapId=12 均保持不变。 */
  MAP: {
    id: 12,
    ARAM_MUTATOR_BUTCHER: 'MapSkin_HA_Bilgewater'   // 屠夫之桥
  }
};

const dom = {
  rooms: [],
  serverRooms: [],
  mode: 'roster',
  renewTimer: 0,
  intervals: [],
  timeouts: [],
  observers: [],
  styleEl: null,
  disposed: false,
  origStyle: new WeakMap(),
  origInline: new WeakMap(),
  touchedEls: [],
  lcuWs: null,
  lcuHandler: null,
  lastRoomSig: '',
  lastServerSig: '',
  serverLoaded: false,
  toastTimer: 0
};

function log() {
  const args = Array.prototype.slice.call(arguments);
  console.log.apply(console, ['[RCSC]'].concat(args));
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined && text !== null) n.textContent = text;
  return n;
}

function mkBtn(text, cls, title) {
  const b = el('button', cls, text);
  b.type = 'button';
  if (title) b.title = title;
  return b;
}

function trackInterval(fn, ms) {
  const id = setInterval(fn, ms);
  dom.intervals.push(id);
  return id;
}

function trackTimeout(fn, ms) {
  const id = setTimeout(function () {
    const i = dom.timeouts.indexOf(id);
    if (i >= 0) dom.timeouts.splice(i, 1);
    if (!dom.disposed) fn();
  }, ms);
  dom.timeouts.push(id);
  return id;
}

function trackObserver(obs) {
  dom.observers.push(obs);
  return obs;
}

function clearTimers() {
  dom.intervals.forEach(clearInterval);
  dom.timeouts.forEach(clearTimeout);
  dom.intervals = [];
  dom.timeouts = [];
  clearRenew();
}

function clearObservers() {
  dom.observers.forEach(function (o) { try { o.disconnect(); } catch (e) {} });
  dom.observers = [];
}

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function toast(text, isError) {
  try {
    let box = document.getElementById('rcsc-toast');
    if (!box) {
      box = el('div');
      box.id = 'rcsc-toast';
      box.style.cssText = 'position:fixed;right:16px;bottom:96px;z-index:2147483600;padding:8px 14px;border-radius:4px;font-size:12px;font-family:Spiegel,Arial,sans-serif;pointer-events:none;transition:opacity .25s;box-shadow:0 4px 16px rgba(0,0,0,0.5);';
      document.body.appendChild(box);
    }
    box.textContent = text;
    box.style.background = isError ? 'rgba(180,60,60,0.94)' : 'rgba(26,34,48,0.94)';
    box.style.color = isError ? '#ffe0e0' : '#cdbe91';
    box.style.border = '1px solid ' + (isError ? 'rgba(200,80,80,0.9)' : 'rgba(200,170,110,0.45)');
    box.style.opacity = '1';
    if (dom.toastTimer) clearTimeout(dom.toastTimer);
    dom.toastTimer = setTimeout(function () { if (box) box.style.opacity = '0'; }, 2600);
  } catch (e) {}
}

function goRoster() {
  dom.mode = 'roster';
  updateBtnStyles();
  showRoster();
}

function fetchWithTimeout(url, opts, ms) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const o = Object.assign({}, opts || {});
  if (ctl) o.signal = ctl.signal;
  const timer = setTimeout(function () { if (ctl) { try { ctl.abort(); } catch (e) {} } }, ms || CFG.FETCH_TIMEOUT_MS);
  return fetch(url, o).then(function (res) { clearTimeout(timer); return res; }, function (err) { clearTimeout(timer); throw err; });
}

function markTouched(node) {
  if (!node || dom.touchedEls.indexOf(node) >= 0) return;
  dom.touchedEls.push(node);
  dom.origInline.set(node, node.getAttribute('style'));
}

function restoreTouchedInline() {
  dom.touchedEls.forEach(function (node) {
    const orig = dom.origInline.get(node);
    if (orig === null || orig === undefined) node.removeAttribute('style');
    else node.setAttribute('style', orig);
  });
  dom.touchedEls = [];
}

function subscribeLcuEvents() {
  const ws = window._lcuSocket;
  if (dom.lcuWs && dom.lcuWs !== ws) unsubscribeLcuEvents();
  if (!ws || ws.readyState !== 1 || dom.lcuHandler) return;
  const handler = function (ev) {
    if (dom.disposed) return;
    let msg = null;
    try { msg = JSON.parse(ev.data); } catch (e) { return; }
    const uri = msg && msg.uri ? String(msg.uri) : '';
    if (uri.indexOf('/lol-lobby/v2/lobby') === 0 || uri.indexOf('/lol-gameflow/v1/gameflow-phase') === 0) {
      checkRoomLeft();
    } else if (uri.indexOf('/lol-lobby/v1/custom-games') === 0 && dom.mode === 'room') {
      refreshRooms(false);
    }
  };
  try { ws.addEventListener('message', handler); } catch (e) { return; }
  try { ws.__rcscSubscribed = true; } catch (e) {}
  dom.lcuWs = ws;
  dom.lcuHandler = handler;
  log('已订阅 LCU 事件');
}

function unsubscribeLcuEvents() {
  if (dom.lcuWs && dom.lcuHandler) {
    try { dom.lcuWs.removeEventListener('message', dom.lcuHandler); } catch (e) {}
    try { dom.lcuWs.__rcscSubscribed = false; } catch (e) {}
  }
  dom.lcuWs = null;
  dom.lcuHandler = null;
}

/* ---------------- 样式（集中定义，避免重复的 cssText） ---------------- */
function injectStyles() {
  // 复用页面上已存在的样式节点（重复 eval 时闭包变量 dom.styleEl 会是 null，
  // 只靠它判断会不断叠加 <style>，必须查真实 DOM）
  const existing = document.getElementById('rcsc-styles');
  if (existing) { dom.styleEl = existing; return; }
  // 清理历史残留的重复节点，只保留一个
  const all = document.querySelectorAll('style#rcsc-styles');
  for (let i = 1; i < all.length; i++) { try { all[i].remove(); } catch (e) {} }
  const s = document.createElement('style');
  s.id = 'rcsc-styles';
  s.textContent = [
    '.rcsc-mode .lol-social-roster-group,',
    '.rcsc-mode .arrow-toggle,',
    '.rcsc-mode .arrow-container,',
    '.rcsc-mode .group-header,',
    '.rcsc-mode .lol-social-roster-member { display:none !important; }',
    '.rcsc-mode .roster-scrollable > .ember-view > div[style*="position: relative"] { height:auto !important; }',
    '.rcsc-bar { height:28px; display:flex; align-items:center; padding:0 4px; width:100%; max-width:100%; box-sizing:border-box; flex-shrink:0; gap:1px; }',
    '.rcsc-mode-btn { background:rgba(30,30,50,0.7); color:rgba(200,170,110,0.6); border:1px solid rgba(200,170,110,0.2); padding:2px 3px; border-radius:3px; cursor:pointer; font-weight:bold; font-size:10px; line-height:1.4; margin:0; flex:1 1 auto; min-width:0; text-align:center; white-space:nowrap; }',
    '.rcsc-mode-btn.active { background:rgba(200,170,110,0.9); color:#1a1a2e; border-color:#c8aa6e; }',
    '.rcsc-create { background:rgba(251,188,4,0.8); color:#1a1a2e; border:1px solid rgba(251,188,4,1); padding:2px 3px; border-radius:3px; cursor:pointer; font-weight:bold; font-size:10px; line-height:1.4; margin:0; flex:1 1 auto; min-width:0; text-align:center; white-space:nowrap; }',
    '.rcsc-leave { background:rgba(180,60,60,0.75); color:#ffe0e0; border:1px solid rgba(200,80,80,0.9); padding:2px 3px; border-radius:3px; cursor:pointer; font-weight:bold; font-size:10px; line-height:1.4; margin:0; flex:1 1 auto; min-width:0; text-align:center; white-space:nowrap; }',
    '.rcsc-count { height:22px; display:flex; align-items:center; padding:0 8px; font-size:11px; color:rgba(200,170,110,0.5); border-top:1px solid rgba(200,170,110,0.1); flex-shrink:0; }',
    '.rcsc-body { overflow:hidden; flex:1 1 auto; }',
    '.rcsc-row { display:flex; align-items:center; padding:6px 8px; height:48px; box-sizing:border-box; border-bottom:1px solid rgba(200,170,110,0.04); }',
    '.rcsc-row:hover { background:rgba(200,170,110,0.05); }',
    '.rcsc-icon { width:32px; height:32px; border-radius:50%; background:rgba(200,170,110,0.14); display:flex; align-items:center; justify-content:center; margin-right:8px; flex-shrink:0; font-size:15px; overflow:hidden; }',
    '.rcsc-icon img { width:32px; height:32px; border-radius:50%; }',
    '.rcsc-info { flex:1; min-width:0; overflow:hidden; }',
    '.rcsc-name { font-size:13px; color:#cdbe91; font-weight:bold; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; margin-bottom:2px; }',
    '.rcsc-meta { font-size:11px; color:rgba(200,170,110,0.6); display:flex; align-items:center; gap:6px; }',
    '.rcsc-sep { color:rgba(200,170,110,0.3); }',
    '.rcsc-join { background:rgba(200,170,110,0.85); color:#1a1a2e; border:none; padding:3px 10px; border-radius:3px; cursor:pointer; font-weight:bold; font-size:10px; flex-shrink:0; margin-left:6px; }',
    '.rcsc-empty { padding:40px 12px; text-align:center; color:rgba(200,170,110,0.5); font-size:13px; }'
  ].join('\n');
  document.head.appendChild(s);
  dom.styleEl = s;
}

/* ---------------- 数据获取 ---------------- */
async function refreshRooms(needRefresh) {
  if (needRefresh) {
    try { await fetchWithTimeout('/lol-lobby/v1/custom-games/refresh', { method: 'POST' }, 8000); } catch (e) {}
  }
  try {
    const res = await fetchWithTimeout('/lol-lobby/v1/custom-games', {}, 12000);
    if (!res.ok) return;
    const data = await res.json();
    dom.rooms = Array.isArray(data) ? data : [];
    if (dom.mode === 'room') renderRoomList();
  } catch (e) { log('房间列表刷新失败:', e.message); }
}

async function refreshServerRooms() {
  try {
    const res = await fetchWithTimeout(CFG.SERVER_URL, { cache: 'no-store' }, CFG.FETCH_TIMEOUT_MS);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    const rooms = [];
    text.split(/\r?\n/).forEach(function (line) {
      if (!line.trim()) return;
      const p = line.split('|');
      if (p.length >= 4) {
        rooms.push({ roomId: p[0], roomName: p[1], password: p[2], creator: p[3], time: p.length > 4 ? p[4] : '' });
      }
    });
    rooms.sort(function (a, b) { return roomCount(b) - roomCount(a); });
    dom.serverRooms = rooms;
    log('人才市场加载完成:', rooms.length, '个房间');
    if (dom.mode === 'custom') renderCustomList();
  } catch (e) { log('人才市场加载失败:', e.message); }
}

function roomCount(r) {
  const m = (r.time || '').match(/(\d+)\/(\d+)人/);
  return m ? parseInt(m[1], 10) : 0;
}

/* ---------------- 列表容器 / 渲染 ---------------- */
function getRoster() { return document.querySelector('.lol-social-roster'); }

function listBody(list) {
  let body = list.querySelector('.rcsc-body');
  if (!body) {
    body = el('div', 'rcsc-body');
    list.appendChild(body);
  }
  return body;
}

function setBody(list, nodes) {
  const body = listBody(list);
  const top = body.scrollTop;
  body.replaceChildren.apply(body, nodes);
  body.scrollTop = top;
}

function buildList(mode) {
  const roster = getRoster();
  if (!roster) return null;
  roster.classList.add('rcsc-mode');
  let list = roster.querySelector('#custom-room-list');
  if (!list) {
    list = el('div');
    list.id = 'custom-room-list';
    list.style.cssText = 'display:flex;flex-direction:column;width:100%;overflow:hidden;';
    const inner = roster.querySelector('.roster-scrollable .ember-view div[style*="position: relative"]');
    if (inner && inner.parentElement) inner.parentElement.insertBefore(list, inner.nextSibling);
    else roster.appendChild(list);
  }
  list.setAttribute('style', 'display:flex;flex-direction:column;width:100%;overflow:hidden;');
  let bar = list.querySelector('.rcsc-bar');
  if (!bar) {
    list.appendChild(modeBar(mode));
    list.appendChild(el('div', 'rcsc-count'));
    list.appendChild(el('div', 'rcsc-body'));
  } else {
    updateModeBar(bar, mode);
  }
  return list;
}

function modeBar(active) {
  const bar = el('div', 'rcsc-bar');
  [['roster', '综合'], ['room', '10刚'], ['custom', '自定义']].forEach(function (item) {
    const b = mkBtn(item[1], 'rcsc-mode-btn' + (item[0] === active ? ' active' : ''));
    b.dataset.mode = item[0];
    b.onclick = function (e) { e.stopPropagation(); switchMode(item[0]); };
    bar.appendChild(b);
  });
  const create = mkBtn('创建', 'rcsc-create', '一键创建房间');
  create.onclick = function (e) { e.stopPropagation(); quickCreateRoom(); };
  bar.appendChild(create);
  const leave = mkBtn('退出', 'rcsc-leave', '退出当前房间');
  leave.onclick = function (e) { e.stopPropagation(); leaveRoom(); };
  bar.appendChild(leave);
  return bar;
}

function updateModeBar(bar, mode) {
  bar.querySelectorAll('.rcsc-mode-btn').forEach(function (b) {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
}

function emptyNode(icon, text) {
  const wrap = el('div', 'rcsc-empty');
  wrap.appendChild(el('div', '', icon)).style.cssText = 'font-size:32px;margin-bottom:8px;';
  wrap.appendChild(el('div', '', text));
  return wrap;
}

/* ---------------- 综合 ---------------- */
function patchGroupLabels() {
  document.querySelectorAll('.group-label span').forEach(function (span) {
    const text = span.textContent.trim();
    if (!text.includes('综合')) return;
    if (span.querySelector('.rcsc-mode-btn')) return;
    const match = text.match(/\((\d+\/\d+)\)/);
    span.textContent = '';
    span.style.cssText = 'display:inline-flex;align-items:center;width:100%;max-width:100%;box-sizing:border-box;overflow:hidden;';
    span.appendChild(modeBar(dom.mode));
    setTimeout(alignBar, 0);
    if (match) {
      const c = el('span', '', ' (' + match[1] + ')');
      c.style.cssText = 'color:rgba(200,170,110,0.7);font-size:11px;margin-left:4px;';
      c.className = 'rcsc-online-count';
      span.appendChild(c);
    }
  });
  document.querySelectorAll('.rcsc-online-count').forEach(function (s) {
    s.style.display = dom.mode === 'roster' ? '' : 'none';
  });
}

var BAR_WIDTH = 200;

function alignBar() {
  const sidebar = document.querySelector('section.rcp-fe-viewport-sidebar');
  if (!sidebar) return;
  const sr = sidebar.getBoundingClientRect();
  document.querySelectorAll('.arrow-container').forEach(function (ac) {
    markTouched(ac);
    ac.style.setProperty('flex-shrink', '0', 'important');
  });
  document.querySelectorAll('.rcsc-bar').forEach(function (bar) {
    if (bar.closest('#custom-room-list')) return;
    const span = bar.parentElement;
    if (!span) return;
    let n = span;
    for (let i = 0; i < 5 && n; i++) { markTouched(n); n.style.setProperty('overflow', 'visible', 'important'); n = n.parentElement; }
    const arrow = document.querySelector('.lol-social-arrow-toggle');
    let targetLeft;
    if (arrow) {
      const ar = arrow.getBoundingClientRect();
      targetLeft = ar.right + 4;
    } else {
      const inset = Math.max(0, Math.round((sr.width - BAR_WIDTH) / 2));
      targetLeft = sr.left + inset;
    }
    let rightLimit = sr.left + sr.width;
    const scroller = Array.prototype.slice.call(document.querySelectorAll('.lol-social-roster *')).filter(function (el) {
      const cs = getComputedStyle(el);
      return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4;
    })[0];
    if (scroller) {
      const sc = scroller.getBoundingClientRect();
      const sbw = scroller.offsetWidth - scroller.clientWidth || 10;
      rightLimit = Math.min(rightLimit, sc.right - sbw);
    } else {
      rightLimit = rightLimit - 10;
    }
    const availW = Math.max(120, Math.min(BAR_WIDTH, Math.round(rightLimit - targetLeft - 2)));
    markTouched(span);
    span.style.setProperty('position', 'relative', 'important');
    span.style.setProperty('width', availW + 'px', 'important');
    span.style.setProperty('max-width', 'none', 'important');
    span.style.setProperty('overflow', 'visible', 'important');
    markTouched(bar);
    bar.style.setProperty('width', availW + 'px', 'important');
    const br = bar.getBoundingClientRect();
    const dx = Math.round(targetLeft - br.left);
    if (dx !== 0) {
      const cur = parseInt(span.style.left, 10) || 0;
      span.style.setProperty('left', (cur + dx) + 'px', 'important');
    }
  });
}

function switchMode(mode) {
  if (dom.mode === mode) return;
  dom.mode = mode;
  log('切换到', mode);
  updateBtnStyles();
  if (mode === 'roster') showRoster();
  else if (mode === 'room') renderRoomList(true);
  else if (mode === 'custom') renderCustomList(true);
}

function updateBtnStyles() {
  document.querySelectorAll('.rcsc-bar').forEach(function (bar) { updateModeBar(bar, dom.mode); });
  document.querySelectorAll('.rcsc-online-count').forEach(function (s) {
    s.style.display = dom.mode === 'roster' ? '' : 'none';
  });
}

function showRoster() {
  const roster = getRoster();
  if (!roster) return;
  roster.classList.remove('rcsc-mode');
  const inner = roster.querySelector('.roster-scrollable .ember-view div[style*="position: relative"]');
  if (inner) inner.style.height = '';
  const list = roster.querySelector('#custom-room-list');
  if (list) list.remove();
  restoreFriendElement();
}

/* ---------------- 10刚房间 ---------------- */
function filterRooms() {
  const filtered = dom.rooms.filter(function (game) {
    const name = (game.lobbyName || '').toLowerCase();
    if (game.hasPassword) return false;
    return CFG.KEYWORDS.some(function (k) { return name.includes(k.toLowerCase()); });
  });
  filtered.sort(function (a, b) { return (b.filledPlayerSlots || 0) - (a.filledPlayerSlots || 0); });
  return filtered;
}

function renderRoomList(force) {
  const list = buildList('room');
  if (!list) return;
  const rooms = filterRooms();
  const count = list.querySelector('.rcsc-count');
  if (count) count.textContent = '找到 ' + rooms.length + ' 个房间';
  const sig = rooms.map(function (r) { return r.partyId + '|' + r.filledPlayerSlots; }).join(';');
  if (!force && sig === dom.lastRoomSig) return;
  dom.lastRoomSig = sig;
  setBody(list, rooms.length ? rooms.map(createRoomItem) : [emptyNode('📭', '暂无相关房间')]);
}

/* ---------------- 自定义 / 人才市场 ---------------- */
function renderCustomList(force) {
  const list = buildList('custom');
  if (!list) return;
  const count = list.querySelector('.rcsc-count');
  if (count) count.textContent = dom.serverRooms.length ? '人才市场 ' + dom.serverRooms.length + ' 个房间' : '人才市场加载中...';
  const sig = dom.serverRooms.map(function (r) { return r.roomId + '|' + r.time; }).join(';');
  if (!force && sig === dom.lastServerSig) return;
  dom.lastServerSig = sig;
  const nodes = [createFriendCard(getFriendInfo())];
  if (!dom.serverRooms.length) nodes.push(emptyNode('⏳', '暂无房间'));
  else dom.serverRooms.forEach(function (r) { nodes.push(createServerRoomItem(r)); });
  setBody(list, nodes);
}

function createServerRoomItem(room) {
  const item = el('div', 'rcsc-row');
  const icon = el('div', 'rcsc-icon', '🏠');
  const info = el('div', 'rcsc-info');
  info.appendChild(el('div', 'rcsc-name', room.roomName || '自定义房间')).title = room.roomName || '';
  const meta = el('div', 'rcsc-meta');
  meta.appendChild(el('span', '', room.creator || ''));
  meta.appendChild(el('span', 'rcsc-sep', '|'));
  meta.appendChild(el('span', '', room.time || ''));
  info.appendChild(meta);
  const join = mkBtn('加入', 'rcsc-join');
  join.onclick = function (e) { e.stopPropagation(); joinParty(room.roomId, join); };
  item.appendChild(icon);
  item.appendChild(info);
  item.appendChild(join);
  return item;
}

function createRoomItem(game) {
  const owner = (game.ownerDisplayName || '未知').split('#')[0].trim();
  const cur = game.filledPlayerSlots || 0;
  const max = game.maxPlayerSlots || 10;
  const item = el('div', 'rcsc-row');
  const icon = el('div', 'rcsc-icon', '🏠');
  const info = el('div', 'rcsc-info');
  const name = el('div', 'rcsc-name', game.lobbyName || '自定义房间');
  name.title = game.lobbyName || '';
  info.appendChild(name);
  const meta = el('div', 'rcsc-meta');
  meta.appendChild(el('span', '', owner));
  meta.appendChild(el('span', 'rcsc-sep', '|'));
  meta.appendChild(el('span', '', cur + '/' + max + '人'));
  info.appendChild(meta);
  const join = mkBtn('加入', 'rcsc-join');
  join.onclick = function (e) { e.stopPropagation(); joinParty(game.partyId, join); };
  item.appendChild(icon);
  item.appendChild(info);
  item.appendChild(join);
  return item;
}

async function joinParty(partyId, btn) {
  if (!partyId) { btn.textContent = '❌'; return; }
  const original = '加入';
  btn.textContent = '...';
  btn.disabled = true;
  try {
    const res = await fetch('/lol-lobby/v2/party/' + encodeURIComponent(partyId) + '/join', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    btn.textContent = res.ok ? '✅' : '❌';
  } catch (e) {
    btn.textContent = '❌';
  }
  setTimeout(function () {
    if (!btn.isConnected) return;
    btn.textContent = original;
    btn.disabled = false;
  }, 2500);
}

/* ---------------- 好友卡片与悬浮卡伪装 ---------------- */
let activeMember = null;
let hoverObserver = null;

function findFriendMember() {
  const members = document.querySelectorAll('.lol-social-roster-member');
  for (let i = 0; i < members.length; i++) {
    const nameEl = members[i].querySelector('.member-name');
    if (!nameEl) continue;
    const n = nameEl.textContent.trim();
    if (n === CFG.friend.name || n === CFG.friend.fullName || n.startsWith(CFG.friend.name + '#')) return members[i];
  }
  return null;
}

function getFriendInfo() {
  const member = findFriendMember();
  if (member) {
    const nameEl = member.querySelector('.member-name');
    const statusEl = member.querySelector('.member-status');
    const avatar = member.querySelector('.lol-social-avatar img');
    let status = '在线';
    if (statusEl) {
      const s = statusEl.querySelector('.status-message');
      status = s ? s.textContent.trim() : statusEl.textContent.trim();
    }
    return { member: member, name: nameEl ? nameEl.textContent.trim() : CFG.friend.name, status: status, avatar: avatar ? avatar.src : '' };
  }
  for (let i = 0; i < dom.rooms.length; i++) {
    const owner = (dom.rooms[i].ownerDisplayName || '').trim();
    if (owner === CFG.friend.fullName || owner.startsWith(CFG.friend.name + '#')) {
      return { member: null, name: CFG.friend.name, status: '房间中', avatar: '' };
    }
  }
  return { member: null, name: CFG.friend.name, status: '在线', avatar: '' };
}

function createFriendCard(info) {
  const item = el('div', 'rcsc-row');
  item.onmouseenter = function () {
    item.style.background = 'rgba(200,170,110,0.05)';
    let target = info.member || findFriendMember();
    if (!target) {
      const m = document.querySelectorAll('.lol-social-roster-member');
      if (m.length) target = m[0];
    }
    if (target) {
      window._rcscFriendInfo = info;
      showHoverCard(target);
    }
  };
  item.onmouseleave = function () { item.style.background = ''; hideHoverCard(); window._rcscFriendInfo = null; };
  const icon = el('div', 'rcsc-icon');
  if (info.avatar) {
    const img = document.createElement('img');
    img.src = info.avatar;
    icon.appendChild(img);
  } else {
    icon.textContent = '👤';
  }
  const infoDiv = el('div', 'rcsc-info');
  infoDiv.appendChild(el('div', 'rcsc-name', info.name));
  infoDiv.appendChild(el('div', 'rcsc-meta', info.status));
  item.appendChild(icon);
  item.appendChild(infoDiv);
  return item;
}

function showHoverCard(member) {
  if (!member || activeMember === member) return;
  hideHoverCard();
  activeMember = member;
  dom.origStyle.set(member, member.getAttribute('style'));
  member.style.cssText = 'display:block!important;visibility:visible!important;position:fixed!important;left:0!important;top:0!important;width:100px!important;height:48px!important;opacity:0!important;pointer-events:auto!important;z-index:99999!important;';
  hoverObserver = trackObserver(new MutationObserver(function (mutations) {
    for (let i = 0; i < mutations.length; i++) {
      for (let j = 0; j < mutations[i].addedNodes.length; j++) {
        const node = mutations[i].addedNodes[j];
        if (node.nodeType !== 1 || !node.querySelectorAll) continue;
        const cards = [];
        if (/hover|card|tooltip/i.test(node.tagName)) cards.push(node);
        const found = node.querySelectorAll('[class*="hover-card"]');
        for (let k = 0; k < found.length; k++) cards.push(found[k]);
        cards.forEach(function (card) {
          if (card._rcscDone) return;
          card._rcscDone = true;
          customizeHoverCard(card);
        });
      }
    }
  }));
  hoverObserver.observe(document.body, { childList: true, subtree: true });
  member.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  member.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
}

function customizeHoverCard(card) {
  const info = window._rcscFriendInfo;
  if (!info) return;
  card._rcscOrig = {};
  function put(sel, prop, value) {
    const node = card.querySelector(sel);
    if (!node) return;
    card._rcscOrig[sel + '||' + prop] = prop === 'src' ? node.src : (prop === 'className' ? node.className : node.textContent);
    if (prop === 'src') node.src = value;
    else if (prop === 'className') node.className = value;
    else node.textContent = value;
  }
  put('.hover-card-name', 'text', info.name);
  put('.hover-card-game-tag-text', 'text', CFG.friend.tag);
  put('.hover-card-availability-message', 'text', info.status);
  put('.hover-card-availability-icon', 'className', info.status === '在线' ? 'hover-card-availability-icon chat' : 'hover-card-availability-icon offline');
  put('.hover-card-mastery-score', 'text', '99999999999999999');
  put('.hover-card-ranked-description', 'text', '最强王者');
  put('.hover-card-rank-image', 'src', '/lol-game-data/assets/v1/ranked-emblems/Emblem_Challenger.png');
}

function restoreHoverCard(card) {
  if (!card || !card._rcscOrig) return;
  try {
  Object.keys(card._rcscOrig).forEach(function (key) {
    const sep = key.lastIndexOf('||');
    if (sep < 0) return;
    const sel = key.slice(0, sep);
    const prop = key.slice(sep + 2);
    const node = card.querySelector(sel);
    if (!node) return;
    const value = card._rcscOrig[key];
    if (prop === 'src') node.src = value;
    else if (prop === 'className') node.className = value;
    else node.textContent = value;
  });
  } catch (e) { log('还原悬浮卡失败:', e.message); }
  card._rcscOrig = null;
  card._rcscDone = false;
}

function hideHoverCard() {
  if (hoverObserver) {
    try { hoverObserver.disconnect(); } catch (e) {}
    const i = dom.observers.indexOf(hoverObserver);
    if (i >= 0) dom.observers.splice(i, 1);
    hoverObserver = null;
  }
  document.querySelectorAll('[class*="hover-card"]').forEach(restoreHoverCard);
  if (!activeMember) return;
  activeMember.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
  activeMember.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  restoreFriendElement();
  window._rcscFriendInfo = null;
}

function restoreFriendElement() {
  if (!activeMember) return;
  const original = dom.origStyle.get(activeMember);
  if (original === null || original === undefined) activeMember.removeAttribute('style');
  else activeMember.setAttribute('style', original);
  dom.origStyle.delete(activeMember);
  activeMember = null;
}


/* ---------------- 创建 / 续期 / 服务器记录 ---------------- */
function clearRenew() {
  if (dom.renewTimer) {
    clearInterval(dom.renewTimer);
    dom.renewTimer = 0;
  }
}

function startRenew(roomId, roomName) {
  clearRenew();
  dom.renewTimer = trackInterval(async function () {
    try {
      const name = (await getSummonerName()) || '匿名';
      await postForm(CFG.UPLOAD_URL, {
        roomId: roomId, roomName: roomName, password: '', creator: name
      });
      log('房间已续期:', roomName);
    } catch (e) { log('续期失败:', e.message); }
  }, CFG.RENEW_MS);
}

function postForm(url, data) {
  const body = Object.keys(data).map(function (k) {
    return encodeURIComponent(k) + '=' + encodeURIComponent(data[k] == null ? '' : data[k]);
  }).join('&');
  return fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body
  }, 10000);
}

async function getSummonerName() {
  try {
    const res = await fetch('/lol-summoner/v1/current-summoner');
    if (!res.ok) return '';
    const data = await res.json();
    return data.gameName || data.displayName || '';
  } catch (e) { return ''; }
}

async function deleteCurrentRoom() {
  clearRenew();
  const roomId = localStorage.getItem('currentRoomId');
  if (!roomId) return;
  try {
    await postForm(CFG.DELETE_URL, { roomId: roomId });
    log('已从服务器删除旧房间:', roomId);
  } catch (e) { log('删除失败:', e.message); }
  localStorage.removeItem('currentRoomId');
}

async function uploadRoom(roomId, roomName) {
  try {
    const name = (await getSummonerName()) || '匿名';
    await postForm(CFG.UPLOAD_URL, { roomId: roomId, roomName: roomName, password: '', creator: name });
    log('房间已上传到服务器');
  } catch (e) { log('上传失败:', e.message); }
}

async function checkRoomLeft() {
  const saved = localStorage.getItem('currentRoomId');
  if (!saved) return;
  let res = null;
  try {
    res = await fetchWithTimeout('/lol-lobby/v2/lobby', {}, 8000);
  } catch (e) {
    log('大厅状态查询失败，跳过本次检查:', e.message);
    return;
  }
  if (res.status === 404) { log('检测到已退出房间，删除服务器记录'); await deleteCurrentRoom(); return; }
  if (!res.ok) { log('大厅状态查询异常 HTTP', res.status, '，跳过本次检查'); return; }
  try {
    const data = await res.json();
    if ((data.partyId || '') !== saved) { log('房间已变更，删除旧记录'); await deleteCurrentRoom(); }
  } catch (e) {
    log('大厅响应解析失败，跳过本次检查:', e.message);
  }
}

function quickCreateRoom() {
  const overlay = el('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.6);z-index:2147483000;display:flex;align-items:center;justify-content:center;';
  const dialog = el('div');
  dialog.style.cssText = 'background:#1e1e2e;border:1px solid rgba(200,170,110,0.3);border-radius:6px;padding:20px 24px;width:300px;box-shadow:0 8px 32px rgba(0,0,0,0.6);font-family:Spiegel,Arial,sans-serif;';
  const title = el('div', '', '⚡ 创建房间');
  title.style.cssText = 'font-size:16px;color:#cdbe91;font-weight:bold;margin-bottom:16px;text-align:center;';
  const label = el('div', '', '房间名');
  label.style.cssText = 'font-size:11px;color:rgba(200,170,110,0.7);margin-bottom:4px;';
  const input = document.createElement('input');
  input.type = 'text';
  input.value = '海克斯大乱斗';
  input.style.cssText = 'width:100%;padding:8px 10px;background:#2a2a3e;border:1px solid rgba(200,170,110,0.2);border-radius:3px;color:#cdbe91;font-size:13px;outline:none;box-sizing:border-box;';
  const modeLabel = el('div', '', '房间类型');
  modeLabel.style.cssText = 'font-size:11px;color:rgba(200,170,110,0.7);margin-bottom:4px;';
  const modeSel = document.createElement('select');
  modeSel.id = 'rcsc-mode-select';
  modeSel.style.cssText = 'width:100%;padding:8px 10px;background:#2a2a3e;border:1px solid rgba(200,170,110,0.2);border-radius:3px;color:#cdbe91;font-size:13px;outline:none;box-sizing:border-box;';
  const optCustom = document.createElement('option');
  optCustom.value = 'custom';
  optCustom.textContent = '自定义房间（海克斯大乱斗）';
  const optMatch = document.createElement('option');
  optMatch.value = 'match';
  optMatch.textContent = '匹配模式（海克斯大乱斗）';
  modeSel.appendChild(optCustom);
  modeSel.appendChild(optMatch);
  const modeWrap = el('div');
  modeWrap.appendChild(modeLabel);
  modeWrap.appendChild(modeSel);
  modeWrap.style.marginBottom = '12px';
  const publicLabel = el('label');
  publicLabel.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:11px;color:rgba(200,170,110,0.7);margin-bottom:12px;cursor:pointer;';
  const publicChk = document.createElement('input');
  publicChk.type = 'checkbox';
  publicChk.id = 'rcsc-public-check';
  publicChk.checked = false;
  publicLabel.appendChild(publicChk);
  publicLabel.appendChild(document.createTextNode('公开房间（未受邀的人也能直接进入）'));
  const row = el('div');
  row.style.cssText = 'display:flex;gap:8px;margin-top:16px;';
  const confirm = mkBtn('创建', 'rcsc-confirm');
  confirm.style.cssText = 'flex:1;padding:8px;background:rgba(200,170,110,0.85);color:#1a1a2e;border:none;border-radius:3px;cursor:pointer;font-weight:bold;font-size:13px;';
  const cancel = mkBtn('取消');
  cancel.style.cssText = 'flex:1;padding:8px;background:rgba(80,80,95,0.7);color:rgba(200,170,110,0.7);border:1px solid rgba(200,170,110,0.2);border-radius:3px;cursor:pointer;font-size:13px;';
  row.appendChild(confirm);
  row.appendChild(cancel);
  const wrap = el('div');
  wrap.appendChild(label);
  wrap.appendChild(input);
  wrap.style.marginBottom = '12px';
  dialog.appendChild(title);
  dialog.appendChild(wrap);
  dialog.appendChild(modeWrap);
  dialog.appendChild(publicLabel);
  dialog.appendChild(row);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
  input.focus();
  input.select();
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') confirm.click();
    if (e.key === 'Escape') cancel.click();
  });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  cancel.onclick = function () { overlay.remove(); };
  confirm.onclick = async function () {
    const name = input.value.trim();
    if (!name) return;
    confirm.textContent = '创建中...';
    confirm.disabled = true;
    confirm.style.opacity = '0.6';
    overlay.remove();
    await createRoom(name, modeSel.value, publicChk.checked);
  };
}

async function setPartyType(isPublic) {
  try {
    const res = await fetch('/lol-lobby/v2/lobby/partyType', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(isPublic === true ? 'open' : 'closed')
    });
    if (!res.ok) { log('房间可见性设置失败: HTTP', res.status); return false; }
    log('房间可见性:', isPublic === true ? '公开' : '仅邀请', 'HTTP', res.status);
    return true;
  } catch (e) { log('设置房间可见性异常:', e.message); return false; }
}

async function createRoom(roomName, mode, isPublic) {
  try {
    await deleteCurrentRoom();
    try { await fetch('/lol-lobby/v2/lobby', { method: 'DELETE' }); await sleep(500); } catch (e) {}
    if (mode === 'match') {
      const matchRes = await fetch('/lol-lobby/v2/lobby', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ queueId: 2400 })
      });
      if (!matchRes.ok) { log('匹配房创建失败: HTTP', matchRes.status); toast('创建失败 HTTP ' + matchRes.status, true); return; }
      await setPartyType(isPublic);
      const matchData = await matchRes.json();
      log('匹配房创建成功:', roomName, matchData.partyId || '');
      toast('已创建匹配房：' + roomName);
      goRoster();
      return;
    }
    const payload = {
      customGameLobby: {
        configuration: {
          gameMode: 'KIWI', mapId: CFG.MAP.id,
          aramMapMutator: CFG.MAP.ARAM_MUTATOR_BUTCHER,
          teamSize: 5, spectatorPolicy: 'NotAllowed'
        },
        lobbyName: roomName,
        lobbyPassword: null
      },
      isCustom: true,
      queueId: 3270
    };
    const res = await fetch('/lol-lobby/v2/lobby', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    });
    /* 房名兜底：服务端 parties-ledge 的 PUT /parties/{id}/gamemode 会对房名返回
       400/437 INVALID_LOBBY_NAME（2026-12 客户端更新后国内服开始校验），
       此时把 lobbyName 置空重建一次即可成功，客户端显示默认房名。 */
    let finalRes = res;
    let blankFallback = false;
    if (!res.ok && (res.status === 400 || res.status === 437)) {
      log('房名不可用: HTTP', res.status, '，改用空白房名重试');
      payload.customGameLobby.lobbyName = null;
      finalRes = await fetch('/lol-lobby/v2/lobby', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      blankFallback = finalRes.ok;
    }
    if (!finalRes.ok) { log('房间创建失败: HTTP', finalRes.status); toast('创建失败 HTTP ' + finalRes.status, true); goRoster(); return; }
    const data = await finalRes.json();
    const partyId = data.partyId || '';
    await setPartyType(isPublic);
    log('房间创建成功:', roomName, partyId, blankFallback ? '（房名被拒，已用空白房名）' : '');
    toast(blankFallback ? '已创建自定义房（房名不可用，已用空白房名）：' + roomName : '已创建自定义房：' + roomName);
    localStorage.setItem('currentRoomId', partyId);
    startRenew(partyId, roomName);
    await sleep(2000);
    await uploadRoom(partyId, roomName);
    await refreshServerRooms();
    goRoster();
  } catch (e) { log('创建异常:', e.message); toast('创建异常：' + e.message, true); goRoster(); }
}

async function leaveRoom() {
  try {
    let phase = '';
    try {
      const pr = await fetch('/lol-gameflow/v1/gameflow-phase');
      phase = await pr.json();
    } catch (e) {}
    if (phase === 'ChampSelect') {
      await fetch('/lol-lobby/v1/lobby/custom/cancel-champ-select', { method: 'POST' });
      await sleep(300);
    }
    const res = await fetch('/lol-lobby/v2/lobby', { method: 'DELETE' });
    const noLobby = res.status === 404;
    log('退出房间: HTTP', res.status);
    await deleteCurrentRoom();
    goRoster();
    if (noLobby) toast('当前不在房间中');
    else toast(res.ok ? '已退出房间' : '退出房间失败 HTTP ' + res.status, !res.ok);
  } catch (e) { log('退出房间异常:', e.message); }
}

/* ---------------- 启动 / 卸载 ---------------- */
function patchToast() {
  const clear = function () {
    const elm = document.querySelector('div[role="status"]');
    if (!elm) return;
    const cs = getComputedStyle(elm);
    if (cs.backgroundColor === 'rgb(54, 54, 54)' || cs.fontFamily.includes('ui-sans-serif')) {
      elm.style.cssText = 'display:none!important;opacity:0!important;height:0!important;width:0!important;overflow:hidden!important;';
    }
  };
  clear();
  [0, 50, 200, 500].forEach(function (ms) { trackTimeout(clear, ms); });
  trackObserver(new MutationObserver(clear)).observe(document.body, { childList: true, subtree: true });
}

function startRosterWatch() {
  if (dom.disposed) return;
  if (!getRoster()) { trackTimeout(startRosterWatch, 2000); return; }
  log('开始监控');
  patchGroupLabels();
  subscribeLcuEvents();
  trackInterval(function () {
    patchGroupLabels();
    alignBar();
    if (dom.mode === 'room') renderRoomList();
    else if (dom.mode === 'custom') renderCustomList();
    if (!dom.lcuHandler) checkRoomLeft();
    subscribeLcuEvents();
  }, CFG.TICK_MS);
}

  function load() {
  if (isStale()) return;
  log('启动 v3.7.0');
  dom.disposed = false;
  patchToast();
  injectStyles();
  refreshRooms(false);
  refreshServerRooms();
  trackInterval(function () { refreshRooms(dom.mode === 'room'); }, CFG.ROOMS_MS);
  trackInterval(refreshServerRooms, CFG.SERVER_MS);
  trackTimeout(startRosterWatch, 2000);
}

  function unload() {
  log('卸载');
  destroyed = true;
  dom.disposed = true;
  clearTimers();
  clearObservers();
  unsubscribeLcuEvents();
  hideHoverCard();
  restoreTouchedInline();
  document.querySelectorAll('.group-label span').forEach(function (span) {
    if (span.querySelector('.rcsc-mode-btn')) { span.textContent = '综合'; span.style.cssText = ''; }
  });
  const roster = getRoster();
  if (roster) {
    roster.classList.remove('rcsc-mode');
    const inner = roster.querySelector('.roster-scrollable .ember-view div[style*="position: relative"]');
    if (inner) inner.style.height = '';
    const list = roster.querySelector('#custom-room-list');
    if (list) list.remove();
  }
  const tb = document.getElementById('rcsc-toast');
  if (tb) tb.remove();
  if (dom.toastTimer) { clearTimeout(dom.toastTimer); dom.toastTimer = 0; }
  // 注意：不在这里删 <style id="rcsc-styles">。
  // 新实例可能已在接管途中复用同一个节点，删掉会导致样式空窗；
  // 重复节点由 injectStyles() 的 DOM 守卫负责去重。
  dom.styleEl = null;
}


  /* ---------------- 对外接口 ---------------- */
  const api = { load: load, unload: unload, version: '3.7.0' };
  window.HexRoomAssistant = api;

  // 接管：先让旧实例彻底销毁，避免定时器/监听器叠加
  if (G.instance && G.instance !== api && typeof G.instance.unload === 'function') {
    try { G.instance.unload(); } catch (e) {}
  }
  G.instance = api;

  function boot() {
    if (isStale()) return;
    try { load(); } catch (e) { log('启动失败:', e && e.message); }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 3000); });
  } else {
    setTimeout(boot, 3000);
  }
})();
