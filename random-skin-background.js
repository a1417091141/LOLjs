// ==UserScript==
// @name         随机皮肤背景
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      2.4.0
// ==/UserScript==

(function () {
    'use strict';

    /* ================= 全局单例守卫（防重复注入） =================
       页面被重复 eval 时旧实例先自我销毁，新实例接管，
       保证按钮/背景图/定时器/Observer 永远只有一份。 */
    var GLOBAL_KEY = '__lolRandomSkinBg';
    var G = window[GLOBAL_KEY];
    if (!G || typeof G !== 'object') {
        G = window[GLOBAL_KEY] = { seq: 0, instance: null };
    }
    var MY_SEQ = ++G.seq;
    var destroyed = false;

    function isStale() {
        return destroyed || G.seq !== MY_SEQ;
    }

    var BG_BTN_CLASS = 'random-skin-bg-btn';
    var BG_ID = 'custom-skin-bg';

    // ========== 随机背景 ==========
    const CHAMPION_NAMES = [
        "Aatrox", "Ahri", "Akali", "Akshan", "Alistar", "Amumu", "Anivia", "Annie", "Aphelios", "Ashe",
        "AurelionSol", "Azir", "Bard", "Belveth", "Blitzcrank", "Brand", "Braum", "Briar", "Caitlyn", "Camille",
        "Chogath", "Corki", "Darius", "Diana", "Draven", "DrMundo", "Ekko", "Elise", "Evelynn", "Ezreal",
        "Fiddlesticks", "Fiora", "Fizz", "Galio", "Gangplank", "Garen", "Gnar", "Gragas", "Graves", "Gwen",
        "Hecarim", "Heimerdinger", "Illaoi", "Irelia", "Ivern", "Janna", "JarvanIV", "Jax", "Jayce", "Jhin",
        "Jinx", "Kaisa", "Kalista", "Karma", "Karthus", "Kassadin", "Katarina", "Kayle", "Kayn", "Kennen",
        "Khazix", "Kindred", "Kled", "KogMaw", "KSante", "Leblanc", "LeeSin", "Leona", "Lillia", "Lissandra",
        "Lucian", "Lulu", "Lux", "Malphite", "Malzahar", "Maokai", "MasterYi", "Milio", "MissFortune", "Wukong",
        "Mordekaiser", "Morgana", "Nami", "Nasus", "Nautilus", "Neeko", "Nidalee", "Nilah", "Nocturne", "Nunu",
        "Olaf", "Orianna", "Ornn", "Pantheon", "Poppy", "Pyke", "Qiyana", "Quinn", "Rakan", "Rammus",
        "RekSai", "Rell", "Renata", "Renekton", "Rengar", "Riven", "Rumble", "Ryze", "Samira", "Sejuani",
        "Senna", "Seraphine", "Sett", "Shaco", "Shen", "Shyvana", "Singed", "Sion", "Sivir", "Skarner",
        "Sona", "Soraka", "Swain", "Sylas", "Syndra", "TahmKench", "Taliyah", "Talon", "Taric", "Teemo",
        "Thresh", "Tristana", "Trundle", "Tryndamere", "TwistedFate", "Twitch", "Udyr", "Urgot", "Varus", "Vayne",
        "Veigar", "Velkoz", "Vex", "Vi", "Viego", "Viktor", "Vladimir", "Volibear", "Warwick", "Xayah",
        "Xerath", "XinZhao", "Yasuo", "Yone", "Yorick", "Yuumi", "Zac", "Zed", "Zeri", "Ziggs",
        "Zilean", "Zoe", "Zyra"
    ];

    const STORAGE_KEY = 'random_skin_bg_enabled';

    /* ---------- 跨端口持久化（关键） ----------
       🚨 客户端每次重启都会换一个 --app-port，而 localStorage 按 origin（含端口）隔离，
       每个端口一份独立存储 —— 这就是「刷新正常、重启客户端开关变回默认」的根因。
       cookie 的 host_key 只有 127.0.0.1、不含端口，可跨端口共享，故持久化改走 cookie。 */
    function readFlag(key, dflt) {
        try {
            var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + key + '=([^;]*)'));
            if (m) return decodeURIComponent(m[1]) !== 'false';
        } catch (e) {}
        try {
            var ls = localStorage.getItem(key);
            if (ls !== null) { writeFlag(key, ls !== 'false'); return ls !== 'false'; }
        } catch (e) {}
        return dflt;
    }
    function writeFlag(key, val) {
        var v = val ? 'true' : 'false';
        try { document.cookie = key + '=' + v + '; path=/; max-age=31536000; SameSite=Lax'; } catch (e) {}
        try { localStorage.setItem(key, v); } catch (e) {}
    }

    let currentSrc = '';
    let lastPage = '';
    let failedAttempts = 0;
    const MAX_FAILED_ATTEMPTS = 5;
    let isLoading = false;
    let enabled = readFlag(STORAGE_KEY, true);
    let toggleBtn = null;

    // ========== 背景 ==========
    function getSkinPaths() {
        const shuffled = [...CHAMPION_NAMES].sort(() => Math.random() - 0.5);
        const name = shuffled[0];
        const nameLower = name.toLowerCase();
        const maxSkins = 20;
        const skinNum = Math.floor(Math.random() * maxSkins);
        const basePath = `/lol-game-data/assets/ASSETS/Characters/${name}/Skins/`;
        const paddedNum = skinNum.toString().padStart(2, '0');
        return [
            `${basePath}Skin${paddedNum}/Images/${nameLower}_splash_centered_${skinNum}.jpg`,
            `${basePath}Skin${paddedNum}/Images/${nameLower}_splash_tile_${skinNum}.jpg`,
            `${basePath}Skin${skinNum}/Images/${nameLower}_splash_centered_${skinNum}.jpg`,
            `${basePath}Skin${skinNum}/Images/${nameLower}_splash_tile_${skinNum}.jpg`,
            `${basePath}base/Images/${nameLower}_splash_centered_${skinNum}.jpg`,
        ];
    }

    function loadImage(src) {
        return new Promise((resolve) => {
            const img = new Image();
            let resolved = false;
            const timeout = setTimeout(() => {
                if (!resolved) { resolved = true; img.src = ''; resolve(null); }
            }, 3000);
            img.onload = () => { if (!resolved) { resolved = true; clearTimeout(timeout); resolve(src); } };
            img.onerror = () => { if (!resolved) { resolved = true; clearTimeout(timeout); resolve(null); } };
            img.src = src;
        });
    }

    async function findValidSkin() {
        for (let attempt = 0; attempt < 30; attempt++) {
            const paths = getSkinPaths();
            for (const src of paths) {
                if (await loadImage(src)) {
                    failedAttempts = 0;
                    return src;
                }
            }
        }
        failedAttempts++;
        return null;
    }

    function hideOriginalBg() {
        const o = document.querySelector('.bg-current .lol-uikit-background-switcher-image');
        if (o) o.style.display = 'none';
        const d = document.querySelector('.bg-current');
        if (d) d.style.backgroundImage = 'none';
    }

    function showOriginalBg() {
        const o = document.querySelector('.bg-current .lol-uikit-background-switcher-image');
        if (o) o.style.display = '';
        const d = document.querySelector('.bg-current');
        if (d) d.style.backgroundImage = '';
    }

    function removeCustomBg() {
        const b = document.getElementById('custom-skin-bg');
        if (b) b.remove();
        currentSrc = '';
        showOriginalBg();
    }

    function createBackground() {
        // 已有节点直接复用；多余的副本清掉，保证只有一张背景
        const existing = document.querySelectorAll('#' + BG_ID);
        if (existing.length > 1) {
            for (let i = 1; i < existing.length; i++) {
                try { existing[i].remove(); } catch (e) {}
            }
        }
        let b = existing[0] || null;
        if (b) return b;
        const p = document.querySelector('.parties-background');
        if (!p) return null;
        p.style.position = 'relative';
        p.style.overflow = 'hidden';
        b = document.createElement('img');
        b.id = 'custom-skin-bg';
        b.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;object-fit:cover;z-index:0;pointer-events:none;opacity:0;transition:opacity 0.8s ease-in-out;';
        p.insertBefore(b, p.firstChild);
        return b;
    }

    function applyBackground(src) {
        if (!src) return;
        hideOriginalBg();
        const b = createBackground();
        if (!b) return;
        if (b.src !== src) {
            b.src = src;
            b.onload = () => { b.style.opacity = '1'; };
            if (b.complete) b.style.opacity = '1';
        }
        const m = document.querySelector('.parties-background-mask');
        if (m) m.style.opacity = '0.05';
    }

    function getPageKey() {
        const g = document.querySelector('.parties-game-select-screen');
        const c = document.querySelector('.custom-root');
        return [
            g && !g.classList.contains('game-select-hide') ? 'select' : 'lobby',
            c && c.classList.contains('custom-lobby-show') ? 'custom' : 'normal'
        ].join('-');
    }

    async function replaceBackground() {
        if (!enabled) return;
        if (failedAttempts >= MAX_FAILED_ATTEMPTS) return;
        if (isLoading) return;
        
        const pk = getPageKey();
        if (pk !== lastPage) {
            lastPage = pk;
            currentSrc = '';
            const o = document.getElementById('custom-skin-bg');
            if (o) {
                o.style.opacity = '0';
                setTimeout(() => o.remove(), 800);
            }
        }

        if (currentSrc) {
            applyBackground(currentSrc);
            return;
        }

        isLoading = true;
        const src = await findValidSkin();
        if (src) {
            currentSrc = src;
            applyBackground(src);
            console.log('[随机背景] ✅', src.split('/').pop());
        }
        isLoading = false;
    }

    // ========== 按钮 ==========
    function updateBgBtn() {
        if (!toggleBtn) return;
        toggleBtn.style.filter = enabled ? 'grayscale(0)' : 'grayscale(1)';
        toggleBtn.style.opacity = enabled ? '1' : '0.5';
        toggleBtn.title = '随机背景: ' + (enabled ? '开' : '关');
    }

    function createButtons() {
        if (isStale()) return;

        // 本实例的按钮还在页面里：只刷新状态，绝不重复 append
        if (toggleBtn && toggleBtn.isConnected) {
            updateBgBtn();
            return;
        }

        // 本实例的按钮已被客户端重绘移除（或尚未创建）。
        // 🚨 必须丢弃旧引用：否则下面的 !toggleBtn 恒为假，按钮永远不再重建。
        toggleBtn = null;

        const navBar = document.querySelector('.parties-game-navs');
        if (!navBar) return;

        // 清掉其它实例 / 上一次异常残留的同名按钮，保证全局只有本实例这一个
        const leftovers = navBar.querySelectorAll('.' + BG_BTN_CLASS);
        for (let k = 0; k < leftovers.length; k++) {
            try { leftovers[k].remove(); } catch (e) {}
        }

        toggleBtn = document.createElement('button');
        toggleBtn.className = BG_BTN_CLASS;
        toggleBtn.__fxOwner = MY_SEQ;
        toggleBtn.innerHTML = '🎨';
        toggleBtn.style.cssText = 'padding:4px 8px;background:transparent;border:none;cursor:pointer;font-size:20px;margin-left:6px;transition:all 0.3s ease;vertical-align:middle;';
        toggleBtn.addEventListener('click', () => {
            enabled = !enabled;
            writeFlag(STORAGE_KEY, enabled);
            if (enabled) { currentSrc = ''; replaceBackground(); } else { removeCustomBg(); }
            updateBgBtn();
        });
        updateBgBtn();
        navBar.appendChild(toggleBtn);
        console.log('[随机背景] ✅ 按钮已创建');
    }

    var btnTimer = setInterval(createButtons, 500);

    // ========== 启动 ==========
    // 接管已有实例（seq > 1）时页面早已就绪，立即恢复背景；
    // 首次加载则等 body 就绪后再跑，避免早期查询落空。
    if (document.body) {
        replaceBackground();
    } else {
        var bootTimer = setInterval(function () {
            if (isStale()) { clearInterval(bootTimer); return; }
            if (document.body) { clearInterval(bootTimer); replaceBackground(); }
        }, 200);
    }
    var bgTimer = setInterval(replaceBackground, 1000);

    const observer = new MutationObserver(() => {
        const pk = getPageKey();
        if (pk !== lastPage) replaceBackground();
    });

    // 🚨 document.body 在插件被过早执行时可能还不存在，
    //    直接 observe 会抛 TypeError 并让整个初始化中断（instance 注册不上、按钮永不创建）。
    function startObserver() {
        if (isStale()) return;
        if (!document.body) { setTimeout(startObserver, 200); return; }
        observer.observe(document.body, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['class']
        });
    }
    startObserver();

    /* ---------- 销毁：被新实例取代或页面卸载时调用 ---------- */
    function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (btnTimer) { clearInterval(btnTimer); btnTimer = null; }
        if (bgTimer) { clearInterval(bgTimer); bgTimer = null; }
        try { observer.disconnect(); } catch (e) {}
        // 只移除本实例拥有的按钮；新实例的按钮（__fxOwner 不同）保持不动
        if (toggleBtn && toggleBtn.__fxOwner === MY_SEQ) {
            try { toggleBtn.remove(); } catch (e) {}
        }
        toggleBtn = null;
        removeCustomBg();
        if (G.instance === api) G.instance = null;
    }

    var api = { destroy: destroy, version: '2.4.0' };

    // 接管：先让旧实例彻底销毁（清定时器/Observer/DOM），再登记新实例。
    // 只覆盖 G.instance 不够——旧实例的 btnTimer/bgTimer 仍在跑，
    // 加载器重试或重载时会叠加，表现为"有时重复注入"。
    if (G.instance && G.instance !== api && typeof G.instance.destroy === 'function') {
        try { G.instance.destroy(); } catch (e) {}
    }
    G.instance = api;

    // 清理上一次异常残留的重复按钮
    (function purgeStaleBtns() {
        var nav = document.querySelector('.parties-game-navs');
        if (!nav) return;
        var list = nav.querySelectorAll('.' + BG_BTN_CLASS);
        for (var i = 1; i < list.length; i++) {
            try { list[i].remove(); } catch (e) {}
        }
    })();
})();