// ==UserScript==
// @name         随机皮肤背景
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      2.0.0
// ==/UserScript==

(function () {
    'use strict';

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
    const PARTICLES_KEY = 'particles_enabled';

    let currentSrc = '';
    let lastPage = '';
    let failedAttempts = 0;
    const MAX_FAILED_ATTEMPTS = 5;
    let isLoading = false;
    let enabled = localStorage.getItem(STORAGE_KEY) !== 'false';
    let particlesEnabled = localStorage.getItem(PARTICLES_KEY) !== 'false';
    let toggleBtn = null;
    let particlesToggleBtn = null;
    let particlesCanvas = null;
    let particlesCtx = null;
    let particles = [];
    let particlesAnimationId = null;

    // ========== 粒子特效 ==========
    function createParticlesCanvas() {
        if (particlesCanvas) return;
        particlesCanvas = document.createElement('canvas');
        particlesCanvas.id = 'particles-canvas';
        particlesCanvas.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;z-index:1;pointer-events:none;';
        document.body.appendChild(particlesCanvas);
        particlesCtx = particlesCanvas.getContext('2d');
        resizeParticles();
        window.addEventListener('resize', resizeParticles);
    }

    function resizeParticles() {
        if (!particlesCanvas) return;
        particlesCanvas.width = window.innerWidth;
        particlesCanvas.height = window.innerHeight;
    }

    function stopParticles() {
        if (particlesAnimationId) { cancelAnimationFrame(particlesAnimationId); particlesAnimationId = null; }
        if (particlesCanvas) { particlesCanvas.remove(); particlesCanvas = null; particlesCtx = null; }
        particles = [];
    }

    function Particle() {
        this.x = Math.random() * particlesCanvas.width;
        this.y = particlesCanvas.height + 20;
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
        if (this.y < -10 || this.x < -10 || this.x > particlesCanvas.width + 10) {
            this.x = Math.random() * particlesCanvas.width;
            this.y = particlesCanvas.height + 20;
        }
    };

    Particle.prototype.draw = function () {
        var alpha = this.opacity * (0.6 + 0.4 * Math.sin(this.twinkle));
        particlesCtx.beginPath();
        particlesCtx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        particlesCtx.fillStyle = 'hsla(' + this.hue + ', 80%, 70%, ' + alpha + ')';
        particlesCtx.fill();
        particlesCtx.beginPath();
        particlesCtx.arc(this.x, this.y, this.size * 2, 0, Math.PI * 2);
        particlesCtx.fillStyle = 'hsla(' + this.hue + ', 80%, 70%, ' + (alpha * 0.3) + ')';
        particlesCtx.fill();
    };

    function animateParticles() {
        if (!particlesEnabled || !particlesCtx) return;
        particlesCtx.clearRect(0, 0, particlesCanvas.width, particlesCanvas.height);
        for (var i = 0; i < particles.length; i++) {
            particles[i].update();
            particles[i].draw();
        }
        particlesAnimationId = requestAnimationFrame(animateParticles);
    }

    function startParticles() {
        if (!particlesEnabled) return;
        stopParticles();
        createParticlesCanvas();
        particles = [];
        for (var i = 0; i < 60; i++) {
            var p = new Particle();
            p.y = Math.random() * particlesCanvas.height;
            particles.push(p);
        }
        animateParticles();
    }

    function updateParticlesBtn() {
        if (!particlesToggleBtn) return;
        if (particlesEnabled) {
            particlesToggleBtn.style.filter = 'grayscale(0)';
            particlesToggleBtn.style.opacity = '1';
            particlesToggleBtn.title = '粒子特效: 开';
        } else {
            particlesToggleBtn.style.filter = 'grayscale(1)';
            particlesToggleBtn.style.opacity = '0.5';
            particlesToggleBtn.title = '粒子特效: 关';
        }
    }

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
        let b = document.getElementById('custom-skin-bg');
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
        if (toggleBtn && particlesToggleBtn) return;
        const navBar = document.querySelector('.parties-game-navs');
        if (!navBar) return;

        if (!toggleBtn) {
            toggleBtn = document.createElement('button');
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

        if (!particlesToggleBtn) {
            particlesToggleBtn = document.createElement('button');
            particlesToggleBtn.innerHTML = '✨';
            particlesToggleBtn.style.cssText = 'padding:4px 8px;background:transparent;border:none;cursor:pointer;font-size:20px;margin-left:2px;transition:all 0.3s ease;vertical-align:middle;';
            particlesToggleBtn.addEventListener('click', function () {
                particlesEnabled = !particlesEnabled;
                localStorage.setItem(PARTICLES_KEY, particlesEnabled.toString());
                if (particlesEnabled) { startParticles(); } else { stopParticles(); }
                updateParticlesBtn();
            });
            updateParticlesBtn();
            navBar.appendChild(particlesToggleBtn);
        }

        console.log('[随机背景] ✅ 按钮已创建');
        if (enabled) replaceBackground();
    }

    setInterval(createButtons, 500);

    // ========== 启动 ==========
    replaceBackground();
    setInterval(replaceBackground, 1000);

    setTimeout(function () {
        if (particlesEnabled) startParticles();
    }, 10000);

    const observer = new MutationObserver(() => {
        const pk = getPageKey();
        if (pk !== lastPage) replaceBackground();
    });

    observer.observe(document.body, {
        childList: true, subtree: true, attributes: true, attributeFilter: ['class']
    });
})();