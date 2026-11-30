/**
 * Hex Loading Screen — 海克斯风格客户端载入界面
 *
 * 原理（实测自 index.html）：
 *   客户端 index.html 里硬编码了一个载入层：
 *     <body data-loading-div-id='index_loading_div_20210908'>
 *       <div id='index_loading_div_20210908' style='position:fixed;...'>
 *         <img src='/lol-game-data/assets/ASSETS/SplashScreens/lol_icon.png'>
 *       </div>
 *   客户端启动完成后会自己把这个 div 移除。
 *
 * 本插件不改原 HTML（客户端更新会覆盖、改坏可能白屏），
 * 而是插件一加载就盖一层自己的载入界面，等客户端就绪后淡出。
 * 零风险：即使本插件失效，原生载入层照常工作。
 *
 * @name Hex Loading Screen
 * @description 用海克斯风格的载入界面替换客户端启动动画
 * @author 风落酒醒
 * @version 1.0.0
 */

(function () {
  'use strict';

  // 单例守卫：重复 eval 只保留一份
  var REG = '__hexLoadingScreen';
  if (window[REG] && typeof window[REG].destroy === 'function') {
    try { window[REG].destroy(); } catch (e) { /* 旧实例已坏，直接接管 */ }
  }
  var MY_SEQ = (window[REG] && window[REG].seq ? window[REG].seq : 0) + 1;

  var ID_LAYER = 'hex-loading-layer';
  var ID_STYLE = 'hex-loading-style';

  // 海克斯配色
  var GOLD = '#C8AA6E';
  var GOLD_BRIGHT = '#F0E6D2';
  var GOLD_DIM = '#785A28';
  var DEEP = '#010A13';
  var DEEP2 = '#0A1428';
  var HEX_TEAL = '#0AC8B9';

  // 最长存活时间。踩坑：太长会让自定义界面盖在原生载入层上「多待一会儿」，
  // 用户看到的是 100% 却迟迟不走。原生载入一般 5~8 秒内结束，这里取 9 秒。
  var MAX_LIFE_MS = 9000;

  var state = {
    seq: MY_SEQ,
    layer: null,
    styleEl: null,
    tickTimer: null,     // 进度推进专用
    watchTimer: null,    // 就绪轮询专用（与 tick 分开，避免互相覆盖句柄）
    nativeTimer: null,   // 原生载入层监听
    progress: 0,
    destroyed: false,
    startedAt: 0,
  };

  // ---------- 样式 ----------
  function injectStyle() {
    var old = document.getElementById(ID_STYLE);
    if (old) old.remove();

    var st = document.createElement('style');
    st.id = ID_STYLE;
    st.textContent = [
      '#' + ID_LAYER + '{',
      '  position:fixed; inset:0; z-index:2147483000;',
      '  display:flex; flex-direction:column;',
      '  align-items:center; justify-content:center;',
      '  background:radial-gradient(circle at 50% 42%, ' + DEEP2 + ' 0%, ' + DEEP + ' 62%, #000 100%);',
      '  direction:ltr; pointer-events:all;',
      '  opacity:1; transition:opacity .3s ease;',
      '  font-family:"Microsoft YaHei",system-ui,sans-serif;',
      '  overflow:hidden;',
      '}',
      '#' + ID_LAYER + '.hex-out{opacity:0!important;}',

      // 背景装饰光晕
      '#hex-loading-glow{',
      '  position:absolute; width:520px; height:520px; border-radius:50%;',
      '  background:radial-gradient(circle, rgba(200,170,110,.10) 0%, rgba(200,170,110,0) 68%);',
      '  pointer-events:none;',
      '}',

      // 六边形徽记
      '#hex-loading-mark{',
      '  position:relative; width:132px; height:132px;',
      '  display:flex; align-items:center; justify-content:center;',
      '  margin-bottom:30px;',
      '}',
      '#hex-loading-ring{',
      '  position:absolute; inset:0; border-radius:50%;',
      '  border:2px solid rgba(200,170,110,.18);',
      '  border-top-color:' + GOLD + ';',
      '  border-right-color:rgba(200,170,110,.55);',
      '  animation:hex-spin 1.15s linear infinite;',
      '}',
      '#hex-loading-ring2{',
      '  position:absolute; inset:13px; border-radius:50%;',
      '  border:1px solid rgba(10,200,185,.28);',
      '  border-bottom-color:' + HEX_TEAL + ';',
      '  animation:hex-spin 1.9s linear infinite reverse;',
      '}',
      '@keyframes hex-spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}',

      // 中心图标
      '#hex-loading-icon{',
      '  width:56px; height:56px; object-fit:contain;',
      '  filter:drop-shadow(0 0 10px rgba(200,170,110,.65));',
      '  animation:hex-breathe 2.1s ease-in-out infinite;',
      '}',
      '@keyframes hex-breathe{0%,100%{opacity:.82;transform:scale(1)}50%{opacity:1;transform:scale(1.06)}}',

      // 标题
      '#hex-loading-title{',
      '  font-size:19px; letter-spacing:7px; font-weight:600;',
      '  color:' + GOLD + '; text-shadow:0 0 16px rgba(200,170,110,.42);',
      '  margin-bottom:9px;',
      '}',
      '#hex-loading-sub{',
      '  font-size:11px; letter-spacing:2.4px;',
      '  color:rgba(240,230,210,.42); margin-bottom:34px;',
      '}',

      // 进度条
      '#hex-loading-bar-wrap{',
      '  position:relative; width:264px; height:3px;',
      '  background:rgba(200,170,110,.13); border-radius:2px; overflow:hidden;',
      '}',
      '#hex-loading-bar{',
      '  position:absolute; left:0; top:0; height:100%; width:0%;',
      '  background:linear-gradient(90deg,' + GOLD_DIM + ' 0%,' + GOLD + ' 62%,' + GOLD_BRIGHT + ' 100%);',
      '  box-shadow:0 0 12px rgba(200,170,110,.75);',
      '  transition:width .34s ease-out;',
      '}',
      '#hex-loading-pct{',
      '  margin-top:11px; font-size:10px; letter-spacing:1.8px;',
      '  color:rgba(200,170,110,.62); min-height:13px;',
      '}',

    ].join('\n');
    document.head.appendChild(st);
    state.styleEl = st;
  }

  // ---------- DOM ----------
  function buildLayer() {
    var old = document.getElementById(ID_LAYER);
    if (old) old.remove();

    var layer = document.createElement('div');
    layer.id = ID_LAYER;
    layer.setAttribute('data-hex-loading-owner', String(MY_SEQ));
    layer.innerHTML = [
      '<div id="hex-loading-glow"></div>',
      '<div id="hex-loading-mark">',
      '  <div id="hex-loading-ring"></div>',
      '  <div id="hex-loading-ring2"></div>',
      '  <img id="hex-loading-icon" src="/lol-game-data/assets/ASSETS/SplashScreens/lol_icon.png" alt="">',
      '</div>',
      '<div id="hex-loading-title">海克斯核心</div>',
      '<div id="hex-loading-sub">HEXCORE AUXILIARY</div>',
      '<div id="hex-loading-bar-wrap"><div id="hex-loading-bar"></div></div>',
      '<div id="hex-loading-pct">正在连接客户端 · 0%</div>',
    ].join('');

    (document.body || document.documentElement).appendChild(layer);
    state.layer = layer;
  }

  // ---------- 进度模拟 ----------
  // 客户端没有对外暴露载入进度，这里做「假进度」：
  // 前 70% 由定时器平滑推进，真正就绪时直接跳到 100% 再淡出。
  function setPct(p) {
    if (state.destroyed) return;
    state.progress = p;
    var bar = document.getElementById('hex-loading-bar');
    var txt = document.getElementById('hex-loading-pct');
    if (bar) bar.style.width = p + '%';
    if (txt) {
      var label = p >= 100 ? '载入完成' : (p >= 70 ? '正在渲染界面' : '正在连接客户端');
      txt.textContent = label + ' · ' + Math.round(p) + '%';
    }
  }

  function tick() {
    if (state.destroyed) return;
    if (state.progress < 70) {
      // 越接近 70 越慢，避免跑满后长时间卡住
      var remain = 70 - state.progress;
      setPct(state.progress + Math.max(0.35, remain * 0.055));
    }
    state.tickTimer = setTimeout(tick, 240);
  }

  // ---------- 客户端是否就绪 ----------
  // ⚠️ 判据必须宽松 + 必须有超时兜底。
  //    踩坑：早先只认 .rcp-fe-viewport-main，客户端启动早期该元素可能长时间
  //    不存在，watchReady 会一直等下去，进度条停在 100% 却永不消失。
  function isClientReady() {
    try {
      // 任一条成立即视作就绪，宁可早退也不能卡住
      // ① 原生载入层已被客户端移除
      if (!document.getElementById('index_loading_div_20210908')) {
        var root = document.getElementById('rcp-fe-viewport-root');
        if (root) return true;
      }
      // ② 视口任一栏位已经渲染出内容
      if (document.querySelector('.rcp-fe-viewport-main, .rcp-fe-viewport-sidebar, .rcp-fe-viewport-full-screen')) {
        return true;
      }
      // ③ 已经出现任一导航/主页骨架（不同版本类名不同，宽松匹配）
      if (document.querySelector('[class*=navigation], [class*=lol-nav], #lol-uikit-layer-manager')) {
        return !!document.getElementById('rcp-fe-viewport-root');
      }
      return false;
    } catch (e) {
      return true;   // 判断本身出错时选择退出，绝不卡住
    }
  }

  function fadeOut() {
    if (state.destroyed || !state.layer) return;
    // 两个定时器都要停，否则 tick 会继续推进度文字
    if (state.tickTimer) { clearTimeout(state.tickTimer); state.tickTimer = null; }
    if (state.watchTimer) { clearTimeout(state.watchTimer); state.watchTimer = null; }
    setPct(100);
    var layer = state.layer;
    layer.classList.add('hex-out');
    setTimeout(function () {
      if (layer && layer.parentNode) layer.parentNode.removeChild(layer);
      if (state.layer === layer) state.layer = null;
    }, 320);
  }

  function watchReady() {
    if (state.destroyed) return;

    // 🚨 硬性兜底：无论检测结果如何，超过 MAX_LIFE_MS 一定淡出。
    //    没有这条时，若 client 一直不满足就绪判据，进度条会停在 100%
    //    而界面永不消失（实测踩过）。载入界面卡住比早退危害大得多。
    if (Date.now() - state.startedAt > MAX_LIFE_MS) {
      console.log('[HexLoading] 超过最长等待 ' + MAX_LIFE_MS + 'ms，强制淡出');
      fadeOut();
      return;
    }

    if (isClientReady()) {
      // 就绪后再等一下，让主界面先画出来，避免闪白
      setPct(92);
      setTimeout(function () {
        if (!state.destroyed) fadeOut();
      }, 200);
      return;
    }
    state.watchTimer = setTimeout(watchReady, 220);
  }

  // ==========================================================================
  // 接管原生载入层
  //
  // 实测（重启客户端后探针数据）：启动完成后还有一层
  //   .lol-loading-screen-container.lol-loading-screen-default-state   z-index:9999
  // 文字「正在载入…… rcp-fe-lol-champ-select」，由 rcp-fe-lol-navigation 渲染，
  // 在模块切换/进入选人阶段时出现，持续时间可达十几秒（探针记录 11.5s → 24s+）。
  // 它出现的时间晚于本插件的启动层，所以只在启动层上做文章是不够的。
  //
  // 办法：监听它的出现，把它自己的子元素隐藏，塞入海克斯风格的等价内容。
  // 保留它原有的 class 与 DOM 骨架 —— 原生逻辑要靠这些节点工作，不能整个删掉。
  // ==========================================================================

  var ID_TAKEOVER_STYLE = 'hex-loading-takeover-style';
  var nativeMo = null;
  var nativeTouched = [];

  function injectTakeoverStyle() {
    if (document.getElementById(ID_TAKEOVER_STYLE)) return;
    var st = document.createElement('style');
    st.id = ID_TAKEOVER_STYLE;
    st.textContent = [
      // 把原生层整体换成海克斯底色
      '.lol-loading-screen-container{',
      '  background:radial-gradient(circle at 50% 42%, ' + DEEP2 + ' 0%, ' + DEEP + ' 62%, #000 100%) !important;',
      '}',
      // 隐藏原生自带的图标与转圈，改由我们注入的节点代替
      '.lol-loading-screen-container .lol-loading-screen-lol-icon{ display:none !important; }',
      '.lol-loading-screen-container .lol-loading-screen-spinner{ display:none !important; }',
      // 状态文字换成金色
      '.lol-loading-screen-container .lol-loading-screen-status-text{',
      '  color:' + GOLD + ' !important; letter-spacing:5px !important;',
      '  font-size:16px !important; text-shadow:0 0 14px rgba(200,170,110,.45) !important;',
      '}',
      // 进度条改金色渐变
      '.lol-loading-screen-container .lol-loading-screen-progress-bar-frame{',
      '  background:rgba(200,170,110,.16) !important; border-color:' + GOLD_DIM + ' !important;',
      '}',
      '.lol-loading-screen-container .lol-loading-screen-progress-bar-progress{',
      '  background:linear-gradient(90deg,' + GOLD_DIM + ' 0%,' + GOLD + ' 62%,' + GOLD_BRIGHT + ' 100%) !important;',
      '  box-shadow:0 0 12px rgba(200,170,110,.7) !important;',
      '}',
      '.lol-loading-screen-container .lol-loading-screen-progress-bar-text{',
      '  color:rgba(200,170,110,.68) !important;',
      '}',
      // 我们注入的徽记
      '#hex-native-mark{',
      '  position:relative; width:132px; height:132px; margin:0 auto 26px;',
      '  display:flex; align-items:center; justify-content:center;',
      '}',
      '#hex-native-ring{',
      '  position:absolute; inset:0; border-radius:50%;',
      '  border:2px solid rgba(200,170,110,.18); border-top-color:' + GOLD + ';',
      '  border-right-color:rgba(200,170,110,.55);',
      '  animation:hex-spin 1.15s linear infinite;',
      '}',
      '#hex-native-ring2{',
      '  position:absolute; inset:13px; border-radius:50%;',
      '  border:1px solid rgba(10,200,185,.28); border-bottom-color:' + HEX_TEAL + ';',
      '  animation:hex-spin 1.9s linear infinite reverse;',
      '}',
      '#hex-native-icon{',
      '  width:56px; height:56px; object-fit:contain;',
      '  filter:drop-shadow(0 0 10px rgba(200,170,110,.65));',
      '  animation:hex-breathe 2.1s ease-in-out infinite;',
      '}',
    ].join('\n');
    document.head.appendChild(st);
  }

  /** 找到原生载入层的根节点，没有则返回 null */
  function findNativeLoader() {
    return document.querySelector('.lol-loading-screen-container');
  }

  /** 把海克斯徽记插进原生层的状态容器里（只插一次） */
  function decorateNative(root) {
    if (!root || root.querySelector('#hex-native-mark')) return;

    // 优先放在状态文字之前，落点与原生图标位置一致
    var host = root.querySelector('.lol-loading-screen-status-container') || root;
    var mark = document.createElement('div');
    mark.id = 'hex-native-mark';
    mark.setAttribute('data-hex-takeover', String(MY_SEQ));
    mark.innerHTML = '<div id="hex-native-ring"></div><div id="hex-native-ring2"></div>'
      + '<img id="hex-native-icon" src="/lol-game-data/assets/ASSETS/SplashScreens/lol_icon.png" alt="">';

    if (host.firstChild) host.insertBefore(mark, host.firstChild);
    else host.appendChild(mark);

    if (nativeTouched.indexOf(root) === -1) nativeTouched.push(root);
  }

  function scanNative() {
    if (state.destroyed) return;
    var root = findNativeLoader();
    if (root) {
      injectTakeoverStyle();
      decorateNative(root);
    }
  }

  function watchNative() {
    if (state.destroyed) return;
    scanNative();

    // 原生层是 Ember 随时重建的，MutationObserver 比轮询可靠
    if (!nativeMo) {
      nativeMo = new MutationObserver(function () { scanNative(); });
      nativeMo.observe(document.body, { childList: true, subtree: true });
    }
    state.nativeTimer = setTimeout(watchNative, 1500);
  }

  function stopNativeWatch() {
    if (nativeMo) { try { nativeMo.disconnect(); } catch (e) {} nativeMo = null; }
    if (state.nativeTimer) { clearTimeout(state.nativeTimer); state.nativeTimer = null; }
    var st = document.getElementById(ID_TAKEOVER_STYLE);
    if (st) st.remove();
    nativeTouched.forEach(function (root) {
      var m = root && root.querySelector('#hex-native-mark');
      if (m) m.remove();
    });
    nativeTouched = [];
  }

  // ---------- 生命周期 ----------
  function destroy() {
    state.destroyed = true;
    if (state.tickTimer) { clearTimeout(state.tickTimer); state.tickTimer = null; }
    if (state.watchTimer) { clearTimeout(state.watchTimer); state.watchTimer = null; }
    stopNativeWatch();
    var layer = document.getElementById(ID_LAYER);
    if (layer) layer.remove();
    var st = document.getElementById(ID_STYLE);
    if (st) st.remove();
    state.layer = null;
    state.styleEl = null;
    if (window[REG] && window[REG].seq === MY_SEQ) delete window[REG];
  }

  function start() {
    state.startedAt = Date.now();
    injectStyle();
    buildLayer();
    setPct(0);

    window[REG] = { seq: MY_SEQ, destroy: destroy, version: '1.0.0' };
    window.__hexLoadingScreenUnload = destroy;

    tick();
    watchReady();
    // 启动层退场后，原生层还会再出现（实测 11.5s→24s+），必须一直接管
    watchNative();

    // 🚨 最后一道保险：独立于 tick / watchReady 的绝对兜底。
    //    即使上面两条逻辑因为任何异常同时失效，这个定时器也一定会摘掉界面。
    setTimeout(function () {
      if (window[REG] && window[REG].seq === MY_SEQ && !state.destroyed) {
        var l = document.getElementById(ID_LAYER);
        if (l) { l.classList.add('hex-out'); }
        setTimeout(function () {
          var l2 = document.getElementById(ID_LAYER);
          if (l2 && l2.getAttribute('data-hex-loading-owner') === String(MY_SEQ)) l2.remove();
          if (window[REG] && window[REG].seq === MY_SEQ) delete window[REG];
        }, 520);
      }
    }, MAX_LIFE_MS + 800);

    console.log('[HexLoading] 载入界面已注入, seq=' + MY_SEQ);
  }

  if (document.body) {
    start();
  } else {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  }
})();
