// ==UserScript==
// @name         粒子特效
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      1.0.9
// ==/UserScript==

(function () {
    'use strict';

    var PARTICLES_KEY = 'particles_enabled';
    var canvas = null;
    var ctx = null;
    var particles = [];
    var animationId = null;
    var toggleBtn = null;
    var enabled = localStorage.getItem(PARTICLES_KEY) !== 'false';

    function createCanvas() {
        if (canvas) return;
        canvas = document.createElement('canvas');
        canvas.id = 'particles-canvas';
        canvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:1;pointer-events:none;';
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        resize();
        window.addEventListener('resize', resize);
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
        if (!enabled || !ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        for (var i = 0; i < particles.length; i++) {
            particles[i].update();
            particles[i].draw();
        }
        animationId = requestAnimationFrame(animate);
    }

    function start() {
        if (!enabled) return;
        stop();
        createCanvas();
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
        if (toggleBtn) return;
        var navBar = document.querySelector('.parties-game-navs');
        if (!navBar) return;
        toggleBtn = document.createElement('button');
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

    setInterval(createButton, 500);

    // ========== 延迟10秒启动 ==========
    setTimeout(function () {
        if (enabled) {
            start();
        }
    }, 10000);
})();