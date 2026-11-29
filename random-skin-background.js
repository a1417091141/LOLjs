// ==UserScript==
// @name         随机皮肤背景
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      2.1.0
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

    let currentSrc = '';
    let lastPage = '';
    let failedAttempts = 0;
    const MAX_FAILED_ATTEMPTS = 5;
    let isLoading = false;
    let enabled = localStorage.getItem(STORAGE_KEY) !== 'false';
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
        // 节点还在页面里就只刷新状态，绝不重复 append
        if (toggleBtn && document.body.contains(toggleBtn)) return;
        const navBar = document.querySelector('.parties-game-navs');
        if (!navBar) return;

        // 页面上已有本插件按钮（旧实例残留）：复用第一个，删掉其余
        const leftovers = navBar.querySelectorAll('.' + BG_BTN_CLASS);
        if (leftovers.length) {
            // 复用旧按钮会沿用旧实例（已 destroy）的闭包与监听，导致状态分叉；
            // 因此统一移除后由本实例重建。
            for (let k = 0; k < leftovers.length; k++) {
                try { leftovers[k].remove(); } catch (e) {}
            }
        }

        if (!toggleBtn) {
            toggleBtn = document.createElement('button');
            toggleBtn.className = BG_BTN_CLASS;
            toggleBtn.__fxOwner = MY_SEQ;
            toggleBtn.innerHTML = '🎨';
            toggleBtn.style.cssText = 'padding:4px 8px;background:transparent;border:none;cursor:pointer;font-size:20px;margin-left:6px;transition:all 0.3s ease;vertical-align:middle;';
            toggleBtn.addEventListener('click', () => {
                enabled = !enabled;
                localStorage.setItem(STORAGE_KEY, enabled.toString());
                if (enabled) { currentSrc = ''; replaceBackground(); } else { removeCustomBg(); }
                updateBgBtn();
            });
            updateBgBtn();
            navBar.appendChild(toggleBtn);
        }

        console.log('[随机背景] ✅ 按钮已创建');
        if (enabled) replaceBackground();
    }

    var btnTimer = setInterval(createButtons, 500);

    // ========== 启动 ==========
    replaceBackground();
    var bgTimer = setInterval(replaceBackground, 1000);

    const observer = new MutationObserver(() => {
        const pk = getPageKey();
        if (pk !== lastPage) replaceBackground();
    });

    observer.observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class']
    });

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

    var api = { destroy: destroy, version: '2.1.0' };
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