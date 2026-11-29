// ==UserScript==
// @name         秒切备选英雄（点击版+去冷却动画+日志）
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      3.0.6
// ==/UserScript==

(function () {
    'use strict';

    let isSwapping = false;
    let logContainer = null;
    let hasBench = false;

    function createLogContainer() {
        if (logContainer) return;
        const bench = document.querySelector('.champion-bench');
        if (!bench) return;

        logContainer = document.createElement('div');
        logContainer.id = 'bench-swap-log';
        logContainer.style.cssText = `
            text-align: center;
            font-size: 11px;
            color: #cdbe91;
            padding: 8px 8px 4px;
            min-height: 18px;
            font-family: 'Spiegel', 'Arial', sans-serif;
        `;
        logContainer.style.display = 'none';
        bench.parentElement.appendChild(logContainer);
    }

    function showLog(msg) {
        if (!logContainer) return;
        logContainer.style.display = '';
        logContainer.textContent = msg;
        if (msg === '秒切已激活 点击头像可切换') return; // 默认提示不消失
        setTimeout(() => {
            if (logContainer && logContainer.textContent === msg) {
                logContainer.textContent = '秒切已激活 点击头像可切换';
            }
        }, 2000);
    }

    function hideLog() {
        if (!logContainer) return;
        logContainer.style.display = 'none';
    }

    function checkHasBench() {
        const items = document.querySelectorAll('.champion-bench-item');
        for (const item of items) {
            if (!item.classList.contains('empty-bench-item')) {
                if (!hasBench) {
                    hasBench = true;
                    createLogContainer();
                    showLog('秒切已激活 点击头像可切换');
                }
                return;
            }
        }
        if (hasBench) {
            hasBench = false;
            hideLog();
        }
    }

    async function swapBench(championId) {
        if (isSwapping) return;
        isSwapping = true;

        try {
            const res = await fetch(`/lol-champ-select/v1/session/bench/swap/${championId}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' }
            });
            if (res.ok) {
                showLog('✅ 切换成功');
            }
        } catch (e) {}

        setTimeout(() => { isSwapping = false; }, 200);
    }

    function getChampionId(item) {
        const bg = item.querySelector('.bench-champion-background');
        if (!bg) return 0;
        const url = bg.style.backgroundImage || '';
        const match = url.match(/champion-icons\/(\d+)\.png/);
        return match ? parseInt(match[1]) : 0;
    }

    function removeCooldown() {
        const masks = document.querySelectorAll('.cooldown-mask');
        for (const m of masks) {
            m.remove();
        }
        const locked = document.querySelectorAll('.champion-bench-item.locked-out');
        for (const item of locked) {
            item.classList.remove('locked-out');
        }
    }

    function setupClickHandler() {
        const bench = document.querySelector('.champion-bench');
        if (!bench || bench.dataset.ready) return;
        bench.dataset.ready = '1';

        bench.addEventListener('click', function(e) {
            const item = e.target.closest('.champion-bench-item');
            if (!item) return;
            if (item.classList.contains('empty-bench-item')) return;

            const championId = getChampionId(item);
            if (!championId) return;

            e.stopPropagation();
            e.stopImmediatePropagation();
            e.preventDefault();

            swapBench(championId);
        }, true);
    }

    setInterval(() => {
        removeCooldown();
        setupClickHandler();
        checkHasBench();
    }, 300);

    removeCooldown();
    setupClickHandler();
    checkHasBench();
})();