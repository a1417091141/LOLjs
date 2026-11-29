// ==UserScript==
// @name         粒子特效
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      1.1.0
// ==/UserScript==

(function () {
    'use strict';

    /* ================= 全局单例守卫（防重复注入） =================
       页面被重复 eval（云端加载器重载 / 插件重复加载 / 手动注入）时，
       旧实例先自我销毁，新实例接管；保证 DOM 节点、定时器、监听器
       永远只有一份。所有"已存在则跳过"的判断都基于真实 DOM 查询，
       不依赖闭包内变量，因为每次 eval 都是全新闭包。 */
    var GLOBAL_KEY = '__lolParticleFx';
    var G = window[GLOBAL_KEY];
    if (!G || typeof G !== 'object') {
        G = window[GLOBAL_KEY] = { seq: 0, instance: null };
    }
    var MY_SEQ = ++G.seq;
    var destroyed = false;

    function isStale() {
        return destroyed || G.seq !== MY_SEQ;
    }

    var PARTICLES_KEY = 'particles_enabled';
    var CANVAS_ID = 'particles-canvas';       // 唯一归属本插件的 canvas id
    var BTN_CLASS = 'particle-fx-btn';        // 按钮用 class 标识，便于精确去重

    var canvas = null;
    var ctx = null;
    var particles = [];
    var animationId = null;
    var toggleBtn = null;
    var createTimer = null;
    var resizeHandler = null;
    var enabled = localStorage.getItem(PARTICLES_KEY) !== 'false';

    /* ---------- 清理本插件遗留的 DOM（处理上一次异常残留） ---------- */
    function purgeStaleDom() {
        // 只清理"不是本实例"的残留节点（旧实例已 destroy，正常不会有）
        var canvases = document.querySelectorAll('#' + CANVAS_ID);
        for (var i = 0; i < canvases.length; i++) {
            if (canvases[i].__fxOwner !== MY_SEQ) {
                try { canvases[i].remove(); } catch (e) {}
            }
        }
        var btns = document.querySelectorAll('.' + BTN_CLASS);
        for (var j = 0; j < btns.length; j++) {
            if (btns[j].__fxOwner !== MY_SEQ) {
                try { btns[j].remove(); } catch (e) {}
            }
        }
    }

    function createCanvas() {
        if (isStale()) return;
        if (canvas && document.body.contains(canvas)) return;
        // 已存在同名 canvas（可能来自旧实例）则复用，不新建
        var existing = document.getElementById(CANVAS_ID);
        if (existing) {
            canvas = existing;
            canvas.__fxOwner = MY_SEQ;
            ctx = canvas.getContext('2d');
            resize();
            return;
        }
        canvas = document.createElement('canvas');
        canvas.id = CANVAS_ID;
        canvas.__fxOwner = MY_SEQ;
        canvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:1;pointer-events:none;';
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        resize();
        if (!resizeHandler) {
            resizeHandler = function () { resize(); };
            window.addEventListener('resize', resizeHandler);
        }
    }

    function resize() {
        if (!canvas) return;
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    function stop() {
        if (animationId) { cancelAnimationFrame(animationId); animationId = null; }
        if (canvas) { canvas.remove(); canvas = null; ctx = null; }
        particles = [];
    }

    function Particle() {
        this.x = Math.random() * canvas.width;
        this.y = canvas.height + 20;
        this.size = Math.random() * 3 + 1;
        this.speedY = -(Math.random() * 1.5 + 0.5);
        this.speedX = (Math.random() - 0.5) * 0.8;
        this.opacity = Math.random() * 0.6 + 0.2;
        this.hue = Math.random() * 60 + 180;
        this.twinkle = Math.random() * Math.PI * 2;
        this.twinkleSpeed = Math.random() * 0.03 + 0.01;
    }

    Particle.prototype.update = function () {
        this.y += this.speedY;
        this.x += this.speedX;
        this.twinkle += this.twinkleSpeed;
        if (this.y < -10 || this.x < -10 || this.x > canvas.width + 10) {
            this.x = Math.random() * canvas.width;
            this.y = canvas.height + 20;
        }
    };

    Particle.prototype.draw = function () {
        var alpha = this.opacity * (0.6 + 0.4 * Math.sin(this.twinkle));
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx.fillStyle = 'hsla(' + this.hue + ', 80%, 70%, ' + alpha + ')';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(this.x, this.y, this.size * 2, 0, Math.PI * 2);
        ctx.fillStyle = 'hsla(' + this.hue + ', 80%, 70%, ' + (alpha * 0.3) + ')';
        ctx.fill();
    };

    function animate() {
        if (isStale()) return;
        if (!enabled || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (var i = 0; i < particles.length; i++) {
            particles[i].update();
            particles[i].draw();
        }
        animationId = requestAnimationFrame(animate);
    }

    function start() {
        if (isStale()) return;
        if (!enabled) return;
        stop();
        createCanvas();
        if (!canvas) return;
        particles = [];
        for (var i = 0; i < 60; i++) {
            var p = new Particle();
            p.y = Math.random() * canvas.height;
            particles.push(p);
        }
        animate();
    }

    function updateBtn() {
        if (!toggleBtn) return;
        if (enabled) {
            toggleBtn.style.filter = 'grayscale(0)';
            toggleBtn.style.opacity = '1';
            toggleBtn.title = '粒子特效: 开';
        } else {
            toggleBtn.style.filter = 'grayscale(1)';
            toggleBtn.style.opacity = '0.5';
            toggleBtn.title = '粒子特效: 关';
        }
    }

    function createButton() {
        if (isStale()) return;
        // 节点还在页面里就只刷新状态，绝不重复 append
        if (toggleBtn && document.body.contains(toggleBtn)) return;

        var navBar = document.querySelector('.parties-game-navs');
        if (!navBar) return;

        // 页面上已有本插件按钮（例如旧实例残留）：复用第一个，删掉其余
        var existing = navBar.querySelectorAll('.' + BTN_CLASS);
        if (existing.length) {
            // 复用旧按钮：必须接管所有权并重绑监听。
            // 旧实例已 destroy，其闭包里的 enabled 与新实例不同步，
            // 沿用旧监听会导致状态分叉，因此这里重建节点。
            for (var k = 0; k < existing.length; k++) {
                try { existing[k].remove(); } catch (e) {}
            }
        }

        toggleBtn = document.createElement('button');
        toggleBtn.className = BTN_CLASS;
        toggleBtn.__fxOwner = MY_SEQ;
        toggleBtn.innerHTML = '✨';
        toggleBtn.style.cssText = 'padding:4px 8px;background:transparent;border:none;cursor:pointer;font-size:20px;margin-left:2px;transition:all 0.3s ease;vertical-align:middle;';
        toggleBtn.addEventListener('click', function () {
            enabled = !enabled;
            localStorage.setItem(PARTICLES_KEY, enabled.toString());
            if (enabled) { start(); } else { stop(); }
            updateBtn();
        });
        updateBtn();
        navBar.appendChild(toggleBtn);
        console.log('[粒子] ✅ 按钮已创建');
    }

    /* ---------- 销毁：被新实例取代或页面卸载时调用 ---------- */
    function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (createTimer) { clearInterval(createTimer); createTimer = null; }
        stop();
        // 只移除本实例拥有的按钮；新实例的按钮（__fxOwner 不同）保持不动
        if (toggleBtn && toggleBtn.__fxOwner === MY_SEQ) {
            try { toggleBtn.remove(); } catch (e) {}
        }
        toggleBtn = null;
        if (resizeHandler) {
            window.removeEventListener('resize', resizeHandler);
            resizeHandler = null;
        }
        if (G.instance === api) G.instance = null;
    }

    var api = { destroy: destroy, version: '1.1.0' };
    G.instance = api;

    purgeStaleDom();
    createTimer = setInterval(createButton, 500);

    // ========== 延迟 10 秒启动 ==========
    setTimeout(function () {
        if (isStale()) return;
        if (enabled) start();
    }, 10000);
})();
