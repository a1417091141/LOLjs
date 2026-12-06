// ==PenguLoader==
// @name         Hex Auto Start (非房主强行开始游戏)
// @description  非房主解锁开始按钮；房主端在线才启用；流光沿按钮异形轮廓绕行
// @version      7.0.0
// ==/PenguLoader==

(function () {
    'use strict';

    const START_API_URL = 'https://140.245.73.30/yaofan/start_api.php';
    const POLL_INTERVAL = 1000;

    const state = {
        btn: null,
        handler: null,
        onClickSaved: null,
        hasOnClick: false,
        ring: null,
        hadDisabled: false,
        origHadDisabledClass: false
    };

    let partyId = null;
    let amIHost = false;
    let pollTimer = null;
    // 房主端插件是否在线（由服务器 host_status 查询得到）
    let hostPluginAlive = false;

    async function lcuGet(path) {
        try {
            const res = await fetch(path);
            if (!res.ok) return null;
            return await res.json();
        } catch (e) { return null; }
    }

    // ============ 描边流光 ============
    // 需求：只给按钮描一圈边、光沿边框流动，按钮内部纹理一点不动。
    //
    // 关键约束（都踩过坑）：
    //  1) 不能用伪元素压在按钮上 —— 按钮是三张背景图拼的
    //     (left-confirm / middle-confirm / right-confirm)，压上去纹理就没了。
    //  2) 不能用 mask-composite 挖空 —— CEF 认 -webkit-mask-composite:xor，
    //     但 box-sizing:border-box 会把 padding 算进 content-box，挖不出中空。
    //  3) 不能让 clip-path 和 rotate 落在同一个元素上 —— rotate 会把整个
    //     裁剪框一起转，描边会变成斜的菱形。
    //
    // 结论：外层 ring 负责"只留边框"（clip-path），内层 i 负责"转"（角度动画）。
    // 用 @property 定义角度变量做 conic-gradient 的起始角动画，
    // 这样只有渐变在转，裁剪框不动。CEF 108 支持 @property。
    const GLOW_ID = 'auto-start-glow-style';
    const GLOW_CLASS = 'as-glow-ring';


    function ensureGlowStyle() {
        if (document.getElementById(GLOW_ID)) return;
        const style = document.createElement('style');
        style.id = GLOW_ID;
        style.textContent = [
            '.' + GLOW_CLASS + ' {',
            '  position: absolute;',
            '  pointer-events: none;',
            '  z-index: 0;',
            '  overflow: visible;',
            // 🚨 兜底：父容器是 flex，装饰层绝不能参与排版
            '  margin: 0;',
            '  flex: 0 0 auto;',
            '  align-self: auto;',
            '}',
            '.' + GLOW_CLASS + ' svg {',
            '  display: block;',
            '  overflow: visible;',
            '}'
        ].join('\n');
        document.head.appendChild(style);
    }

    // 按钮轮廓（异形），按显示尺寸实测扫描得到：
    //   左 = 向左凹的月牙（两端收到 x≈1，中部鼓到 x≈7）
    //   右 = 向右的箭头尖角（中部最远 x≈168，上下收到 x≈153）
    // 🚨 必须是「一条闭合路径」，流光才能沿它绕行；
    //    用 clip-path 裁剪只能得到"框内可见"，做不到绕着边走。
    function buildOutlinePath(w, h) {
        const sx = w / 170;
        const f = function (n) { return n.toFixed(2); };
        const rw = 17 * sx;

        let d = 'M ' + f(w - rw) + ' 0';
        d += ' L ' + f(w) + ' ' + f(h / 2);        // 右尖角
        d += ' L ' + f(w - rw) + ' ' + f(h);       // 右下
        d += ' L ' + f(1) + ' ' + f(h);            // 左下

        // 月牙弧：从左下回到左上，用二次曲线串接保证平滑
        const ARC = [
            [0.00, 1], [0.09, 3], [0.18, 5], [0.26, 6], [0.35, 7],
            [0.44, 7], [0.53, 7], [0.62, 7], [0.71, 6], [0.79, 5],
            [0.88, 3], [0.97, 1], [1.00, 0]
        ];
        const pts = [];
        for (let i = ARC.length - 2; i >= 0; i--) {
            pts.push([ARC[i][1] * sx, ARC[i][0] * h]);
        }
        for (let i = 1; i < pts.length - 1; i++) {
            const midX = (pts[i][0] + pts[i + 1][0]) / 2;
            const midY = (pts[i][1] + pts[i + 1][1]) / 2;
            d += ' Q ' + f(pts[i][0]) + ' ' + f(pts[i][1]) + ' ' + f(midX) + ' ' + f(midY);
        }
        const last = pts[pts.length - 1];
        d += ' L ' + f(last[0]) + ' ' + f(last[1]);
        return d + ' Z';
    }

    function mountGlow(btn) {
        if (!btn || !btn.parentElement) return null;
        ensureGlowStyle();

        const w = btn.offsetWidth, h = btn.offsetHeight;
        const d = buildOutlinePath(w, h);
        const NS = 'http://www.w3.org/2000/svg';

        const ring = document.createElement('div');
        ring.className = GLOW_CLASS;

        const svg = document.createElementNS(NS, 'svg');
        svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('width', String(w));
        svg.setAttribute('height', String(h));
        svg.style.width = w + 'px';
        svg.style.height = h + 'px';

        // 渐变：光带用，沿 x 轴铺开
        const defs = document.createElementNS(NS, 'defs');
        const grad = document.createElementNS(NS, 'linearGradient');
        grad.setAttribute('id', 'asGlowGrad');
        grad.setAttribute('gradientUnits', 'userSpaceOnUse');
        grad.setAttribute('x1', '0');
        grad.setAttribute('y1', '0');
        grad.setAttribute('x2', String(w));
        grad.setAttribute('y2', '0');
        [['0%', '#00e5ff'], ['25%', '#4dff88'], ['50%', '#ffe600'],
         ['75%', '#ff8a00'], ['100%', '#ff2d95']].forEach(function (st) {
            const stop = document.createElementNS(NS, 'stop');
            stop.setAttribute('offset', st[0]);
            stop.setAttribute('stop-color', st[1]);
            grad.appendChild(stop);
        });
        defs.appendChild(grad);
        svg.appendChild(defs);

        // 🚨 探测体必须先挂进 DOM 才能量长度：
        //    脱离文档的 SVG path，getTotalLength() 在 CEF 里会返回 0。
        const probe = document.createElementNS(NS, 'path');
        probe.setAttribute('d', d);
        probe.setAttribute('fill', 'none');
        probe.setAttribute('stroke', 'none');
        ring.appendChild(svg);
        svg.appendChild(probe);

        // 🚨 关键：插入 DOM **之前**就把定位和尺寸写成内联样式。
        //    父容器是 display:flex，装饰层若在"已插入但还没定位"的那一帧存在，
        //    会被当成普通 flex 子项参与排版 —— 父容器宽度瞬间被撑大
        //    （实测 199 → 369），按钮因而左移，看起来就是"偏一下再复原"。
        ring.style.position = 'absolute';
        ring.style.left = btn.offsetLeft + 'px';
        ring.style.top = btn.offsetTop + 'px';
        ring.style.width = btn.offsetWidth + 'px';
        ring.style.height = btn.offsetHeight + 'px';
        ring.style.pointerEvents = 'none';
        ring.style.margin = '0';
        ring.style.flex = '0 0 auto';

        btn.parentElement.appendChild(ring);

        const total = probe.getTotalLength ? probe.getTotalLength() : 0;
        if (!total) { ring.remove(); return null; }

        // 🚨 预采样整条路径：位置 + 单位切线。
        //    这样每帧只查表，不用反复调 getPointAtLength（那个很慢）。
        const N = 260;
        const step = total / N;
        const smp = [];
        for (let i = 0; i < N; i++) {
            const p0 = probe.getPointAtLength(i * step);
            const p1 = probe.getPointAtLength(Math.min(total, (i + 1) * step));
            let tx = p1.x - p0.x, ty = p1.y - p0.y;
            const len = Math.sqrt(tx * tx + ty * ty) || 1;
            smp.push({ x: p0.x, y: p0.y, tx: tx / len, ty: ty / len });
        }

        // 🚨 光带是一个「实心锥形多边形」，不是描边：
        //    描边的宽度处处相同，做不出逐渐变细；
        //    多段描边拼起来又会有拼接感。所以按采样点算出左右两侧轮廓，
        //    连成一个闭合形状，尾巴宽度趋近 0，自然收尖。
        const ribbon = document.createElementNS(NS, 'path');
        ribbon.setAttribute('fill', 'url(#asGlowGrad)');
        ribbon.setAttribute('stroke', 'none');
        ribbon.style.filter = 'drop-shadow(0 0 3px rgba(170,245,255,.95)) drop-shadow(0 0 8px rgba(90,190,255,.6))';
        svg.appendChild(ribbon);

        // 内芯：一条更亮更细的锥形叠在上面，让光带中心发白、更有流光感
        const coreRibbon = document.createElementNS(NS, 'path');
        coreRibbon.setAttribute('fill', 'rgba(255,255,255,.75)');
        coreRibbon.setAttribute('stroke', 'none');
        svg.appendChild(coreRibbon);

        const BAND = total * 0.42;                      // 光带占周长比例
        const W_HEAD = 7.0;                             // 光头最宽处
        const M = Math.max(16, Math.round(BAND / step)); // 采样点数

        // 🚨 一条光带 = 一个光头 + 向后逐渐收细的尾巴。
        //    光头处宽度最大，往后按幂函数收窄，尾端宽度趋近 0。
        //    两侧轮廓（left/right）沿法线偏移，首尾收在同一点，形成封闭的锥形。
        function build(off) {
            const headIdx = (off / total) * N;
            const L = [];
            const R = [];
            for (let k = 0; k <= M; k++) {
                let idx = headIdx - k;                       // k=0 是光头，往后是尾巴
                idx = ((Math.round(idx) % N) + N) % N;
                const sp = smp[idx];
                const t = 1 - k / M;                         // 1 = 光头，0 = 尾端
                const hw = (W_HEAD * Math.pow(t, 0.75)) / 2;  // 幂次控制收细曲线
                const nx = -sp.ty, ny = sp.tx;
                L.push([sp.x + nx * hw, sp.y + ny * hw]);
                R.push([sp.x - nx * hw, sp.y - ny * hw]);
            }
            // 🚨 光头要圆：用一段半圆帽把左右两侧连起来。
            //    直接 L 连线是平口，看起来像被切断；
            //    绕光头端点扫 180° 才是圆头。
            const h0 = L[0];
            const hr = (W_HEAD) / 2;                    // 头部半径
            const sp0 = smp[((Math.round(headIdx) % N) + N) % N];
            const nx0 = -sp0.ty, ny0 = sp0.tx;          // 法线
            const tx0 = sp0.tx, ty0 = sp0.ty;           // 切线（指向光带前进方向）

            let d = 'M ' + L[0][0].toFixed(1) + ' ' + L[0][1].toFixed(1);
            for (let i = 1; i < L.length; i++) {
                d += ' L ' + L[i][0].toFixed(1) + ' ' + L[i][1].toFixed(1);
            }
            for (let i = R.length - 1; i >= 0; i--) {
                d += ' L ' + R[i][0].toFixed(1) + ' ' + R[i][1].toFixed(1);
            }
            // 半圆帽：从右侧光头点绕到左侧光头点
            const cx = sp0.x, cy = sp0.y;
            const SEG = 8;
            for (let a = 1; a <= SEG; a++) {
                const ang = Math.PI * (a / SEG);        // 0 → π
                // 以法线为对称轴，向切线方向凸出
                const px = cx + (nx0 * Math.cos(ang) + tx0 * Math.sin(ang)) * hr;
                const py = cy + (ny0 * Math.cos(ang) + ty0 * Math.sin(ang)) * hr;
                d += ' L ' + px.toFixed(1) + ' ' + py.toFixed(1);
            }
            ribbon.setAttribute('d', d + ' Z');

            // 内芯：同一条路径，但只用 45% 宽度，叠在中间形成白亮中心
            const cx0 = sp0.x, cy0 = sp0.y;
            let cd = 'M ' + (L[0][0]).toFixed(1) + ' ' + L[0][1].toFixed(1);
            for (let i = 1; i < L.length; i++) {
                const mx = (L[i][0] + R[i][0]) / 2;
                const my = (L[i][1] + R[i][1]) / 2;
                const cx = mx + (L[i][0] - mx) * 0.45;
                const cy = my + (L[i][1] - my) * 0.45;
                cd += ' L ' + cx.toFixed(1) + ' ' + cy.toFixed(1);
            }
            for (let i = R.length - 1; i >= 0; i--) {
                const mx = (L[i][0] + R[i][0]) / 2;
                const my = (L[i][1] + R[i][1]) / 2;
                const cx = mx + (R[i][0] - mx) * 0.45;
                const cy = my + (R[i][1] - my) * 0.45;
                cd += ' L ' + cx.toFixed(1) + ' ' + cy.toFixed(1);
            }
            // 内芯同样收圆头，半径按比例缩
            const cr = hr * 0.45;
            for (let a = 1; a <= SEG; a++) {
                const ang = Math.PI * (a / SEG);
                const px = cx0 + (nx0 * Math.cos(ang) + tx0 * Math.sin(ang)) * cr;
                const py = cy0 + (ny0 * Math.cos(ang) + ty0 * Math.sin(ang)) * cr;
                cd += ' L ' + px.toFixed(1) + ' ' + py.toFixed(1);
            }
            coreRibbon.setAttribute('d', cd + ' Z');
        }

        build(0);

        // 沿路径推进：每帧重建形状，形成绕行
        let start = null;
        const DURATION = 2400;
        function frame(ts) {
            // 尺寸变了：停在这里，交给外层重建（避免用旧几何继续画）
            if (ring.__needRebuild) return;
            if (start === null) start = ts;
            const prog = ((ts - start) % DURATION) / DURATION;
            build(prog * total);
            ring.__raf = requestAnimationFrame(frame);
        }
        ring.__raf = requestAnimationFrame(frame);

        // 🚨 从选人页退回房间时，按钮会先以旧尺寸渲染再变到新尺寸。
        //    这时候按 offsetWidth 建的路径是错的，视觉上就是"按钮偏一下再复原"。
        //    用 ResizeObserver 跟随真实尺寸重建，避免错帧。
        // 🚨 用防抖 + 只在尺寸真的稳定变化时才重建，
        //    避免"重建 → 触发 observer → 再重建"的自激循环。
        if (typeof ResizeObserver !== 'undefined') {
            const ro = new ResizeObserver(function () {
                if (!ring.isConnected || !btn.isConnected) return;
                if (ring.__rebuilding) return;
                const nw = btn.offsetWidth, nh = btn.offsetHeight;
                if (!nw || !nh) return;
                if (nw === ring.__w && nh === ring.__h) {
                    syncGlowRect(btn, ring);
                    return;
                }
                if (ring.__rt) clearTimeout(ring.__rt);
                ring.__rt = setTimeout(function () {
                    if (!ring.isConnected || !btn.isConnected) return;
                    const w2 = btn.offsetWidth, h2 = btn.offsetHeight;
                    if (w2 === ring.__w && h2 === ring.__h) return;
                    ring.__w = w2;
                    ring.__h = h2;
                    ring.__needRebuild = true;
                }, 120);
            });
            ro.observe(btn);
            ring.__ro = ro;
        }

        ring.__w = w;
        ring.__h = h;
        ring.__btn = btn;
        return ring;
    }

    // 尺寸变化时重建整层：
    // 🚨 只改 svg 的 viewBox 是不够的 —— 路径点和采样数据都是按旧尺寸算的，
    //    光带会走偏。直接销毁重建最稳，反正只在尺寸真的变化时触发。
    function rebuildGlow(btn, ring) {
        try {
            if (!btn || !btn.isConnected || !btn.parentElement) return;
            if (ring.__ro) ring.__ro.disconnect();
            if (ring.__raf) cancelAnimationFrame(ring.__raf);
            ring.remove();
            const fresh = mountGlow(btn);
            if (fresh) state.ring = fresh;
        } catch (e) {}
    }

    function syncGlowRect(btn, ring) {
        if (!btn || !ring) return;
        // 每次都确保定位属性在，避免被其它样式覆盖后又参与 flex 排版
        ring.style.position = 'absolute';
        ring.style.margin = '0';
        ring.style.flex = '0 0 auto';
        ring.style.pointerEvents = 'none';
        ring.style.left = btn.offsetLeft + 'px';
        ring.style.top = btn.offsetTop + 'px';
        ring.style.width = btn.offsetWidth + 'px';
        ring.style.height = btn.offsetHeight + 'px';
    }

    function unmountGlow() {
        document.querySelectorAll('.' + GLOW_CLASS).forEach(function (el) {
            if (el.__raf) cancelAnimationFrame(el.__raf);
            el.remove();
        });
    }


    function isLegacyHijack(fn) {
        try {
            return typeof fn === 'function' && String(fn).indexOf('[AutoStart] 确认按钮被点击') >= 0;
        } catch (e) { return false; }
    }

    // ============ 统一还原 ============
    // 退出房间 / 进选人 / 成为房主 都要走这里，否则点击拦截会残留，
    // 导致选人阶段的确认按钮无法使用。
    // 🚨 硬清场：装饰层、样式、state 一次清干净。
    //    restoreButton 带幂等短路，状态不完整时可能什么都不做，
    //    导致下一轮又被判定成"需要重建"，按钮反复重建（看起来就是闪烁）。
    // 🚨 硬清场：装饰层、样式、state 一次清干净，并且**必须真正解绑点击**。
    //    早期版本只清 state 不解绑 —— 监听器还挂在按钮上，
    //    于是房主看着按钮是"锁定"的样子，点下去却仍然走劫持逻辑。
    function hardClear() {
        const btn = state.btn || document.querySelector('.confirm-button-container .confirm');

        try {
            if (btn) {
                // 先摘监听（捕获阶段那个），再还原 onclick
                if (state.handler) btn.removeEventListener('click', state.handler, true);
                if (btn.onclick && (btn.onclick.__autoStartHijack || isLegacyHijack(btn.onclick) || btn.onclick === state.handler)) {
                    // 🚨 只有确实保存过原生 handler 才回填；
                    //    否则把 onclick 设成 null 会清掉客户端自己的处理（Ember 走的是事件委托，通常无妨，
                    //    但若真挂着原生处理就会被误删）。
                    btn.onclick = state.onClickSaved || null;
                }
                btn.style.opacity = '';
                // 🚨 还原成"挂载前那一副样子"，而不是无条件加 disabled。
                //    无条件加会在房主/非房主切换时让按钮外观来回跳（看起来像偏移）。
                if (state.origHadDisabledClass) {
                    btn.classList.add('disabled');
                } else {
                    btn.classList.remove('disabled');
                }
            }
        } catch (e) {}

        unmountGlow();
        const gs = document.getElementById(GLOW_ID);
        if (gs) gs.remove();

        state.btn = null;
        state.ring = null;
        state.handler = null;
        state.onClickSaved = null;
        state.hasOnClick = false;
        state.hadDisabled = false;
    }

    // 🚨 幂等：没有任何需要还原的东西时直接返回。
    //    否则每轮轮询都跑一遍"删类名 → 加类名 → 删样式 → 重建"，
    //    按钮外观会反复变化，看起来就是闪烁。
    function needsRestore() {
        if (state.btn || state.handler || state.ring) return true;
        if (document.querySelector('.' + GLOW_CLASS)) return true;
        if (document.getElementById(GLOW_ID)) return true;
        if (document.getElementById('green-start-style')) return true;
        if (document.querySelector('.confirm.force-hacked')) return true;
        const b = document.querySelector('.confirm-button-container .confirm');
        if (b && b.onclick && (b.onclick.__autoStartHijack || isLegacyHijack(b.onclick))) return true;
        return false;
    }

    function restoreButton() {
        if (!needsRestore()) return;
        const btn = state.btn;

        try {
            if (btn) {
                if (state.handler) btn.removeEventListener('click', state.handler, true);
                if (state.hasOnClick && btn.onclick === state.handler) {
                    btn.onclick = state.onClickSaved;
                } else if (btn.onclick === state.handler) {
                    btn.onclick = null;
                }
                if (btn.onclick && (btn.onclick.__autoStartHijack || isLegacyHijack(btn.onclick))) {
                    btn.onclick = null;
                }
                btn.classList.remove('force-hacked');
                btn.style.opacity = '';
                // 还原 disabled：原来就是禁用的要加回去，否则房主/退出后按钮会异常可点
                if (state.origHadDisabledClass) {
                    btn.classList.add('disabled');
                } else {
                    btn.classList.remove('disabled');
                }
                btn.disabled = false;
            }
        } catch (e) {}

        state.btn = null;
        state.handler = null;
        state.onClickSaved = null;
        state.hasOnClick = false;
        state.ring = null;
        state.hadDisabled = false;

        unmountGlow();
        const glowStyle = document.getElementById(GLOW_ID);
        if (glowStyle) glowStyle.remove();
        const legacyStyle = document.getElementById('green-start-style');
        if (legacyStyle) legacyStyle.remove();

        document.querySelectorAll('.confirm.force-hacked').forEach(function (el) {
            el.classList.remove('force-hacked');
            el.style.opacity = '';
        });
        document.querySelectorAll('.confirm-button-container .confirm').forEach(function (el) {
            if (el.onclick && (el.onclick.__autoStartHijack || isLegacyHijack(el.onclick))) el.onclick = null;
        });
    }

    // ============ 核心：精准劫持确认按钮 ============
    let hacking = false;
    async function hackStartButton() {
        if (hacking) return;
        hacking = true;
        try {
            await hackStartButtonInner();
        } finally {
            hacking = false;
        }
    }

    async function hackStartButtonInner() {
        const btn = document.querySelector('.confirm-button-container .confirm');
        if (!btn) return;

        const lobby = await lcuGet('/lol-lobby/v2/lobby');

        // 不在大厅（已退出房间 / 进选人 / 已开局）一律还原
        if (!lobby || !lobby.localMember) {
            restoreButton();
            return;
        }

        // 房主：按钮必须恢复原生能力。
        // 🚨 这里用 hardClear 而不是 restoreButton：
        //    restoreButton 带幂等短路，state 不完整时会直接返回什么都不做，
        //    监听器就留在按钮上 —— 表现就是"按钮看起来锁着，点下去却能开始"。
        if (lobby.localMember.isLeader) {
            hardClear();
            return;
        }

        // 🚨 非房主侧的开关：房主端插件必须在线，否则解锁了也没人能真正开局。
        //    这里必须再判一次 —— checkLobby 里判过，但 MutationObserver
        //    等其它入口也会直接调进来，不判就会绕过开关导致按钮反复闪烁。
        if (!hostPluginAlive) {
            hardClear();
            return;
        }

        // 🚨 幂等：只有「同一个按钮 + 同一个装饰层 + 装饰层确实还挂在它下面」
        //    才算已经处理好；否则一律重建。
        //    选人 → 退回大厅时按钮会被 Ember 重建，旧装饰层失去引用变成孤儿，
        //    只靠 state.ring 清不掉，会越积越多（实测能叠出两层）。
        const live = document.querySelectorAll('.' + GLOW_CLASS);
        // 🚨 尺寸变化（如选人页退回）时 __needRebuild 会置位，
        //    这里必须把它算进"需要重建"，否则旧几何会一直留着。
        const okExisting = state.btn === btn
            && state.handler
            && state.ring
            && !state.ring.__needRebuild
            && live.length === 1
            && live[0] === state.ring
            && state.ring.parentElement === btn.parentElement;

        if (okExisting) {
            syncGlowRect(btn, state.ring);
            return;
        }

        // 重建前先把所有残留层清干净（包括失去引用的孤儿层）
        unmountGlow();

        // 🚨 解锁按钮：非房主的"开始游戏"原生是 disabled，不解锁根本点不动。
        //    记住原状态，还原时按需加回（见 restoreButton）。
        if (!state.hadDisabled) {
            state.hadDisabled = btn.classList.contains('disabled');
        }
        btn.classList.remove('disabled');
        btn.removeAttribute('disabled');
        btn.disabled = false;

        const ring = mountGlow(btn);

        state.btn = btn;
        state.ring = ring;
        state.hasOnClick = true;
        state.onClickSaved = btn.onclick;
        // 记住"本来是否禁用"，还原时照原样还回去，避免外观来回跳
        state.origHadDisabledClass = btn.classList.contains('disabled');

        const handleStartClick = async (e) => {
            if (e) {
                e.preventDefault();
                e.stopPropagation();
            }

            if (!partyId) {
                console.warn('[AutoStart] partyId 为空，请稍等。');
                return;
            }

            btn.style.opacity = '0.55';

            const bodyData = new URLSearchParams();
            bodyData.append('action', 'request_start');
            bodyData.append('partyId', partyId);

            try {
                const res = await fetch(START_API_URL, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: bodyData
                });
                const text = await res.text();
                console.log('[AutoStart] 服务器返回:', text);
            } catch (err) {
                console.error('[AutoStart] 网络错误:', err);
            }

            setTimeout(function () { btn.style.opacity = ''; }, 1000);
        };

        handleStartClick.__autoStartHijack = true;

        state.handler = handleStartClick;
        btn.onclick = handleStartClick;
        btn.addEventListener('click', handleStartClick, true);
    }

    async function checkLobby() {
        const phase = await lcuGet('/lol-gameflow/v1/gameflow-phase');

        if (phase === 'Lobby' || phase === 'Matchmaking') {
            const lobby = await lcuGet('/lol-lobby/v2/lobby');
            if (lobby && lobby.partyId && lobby.localMember) {
                partyId = lobby.partyId;
                amIHost = !!lobby.localMember.isLeader;

                // 🚨 顺序很重要：先判断自己是不是房主。
                //    房主 → 上报心跳 + 处理队友请求，按钮保持原生（不解锁不发光）。
                //    非房主 → 先问服务器"房主端插件在线吗"，在线才接管按钮。
                if (amIHost) {
                    checkStartCommand();
                    // 房主端不需要接管按钮，确保干净
                    hardClear();
                } else {
                    hostPluginAlive = await fetchHostStatus();
                    if (hostPluginAlive) {
                        hackStartButton().catch(function () {});
                    } else {
                        // 房主端没装插件：解锁了也没人能真正开局，保持原状
                        hardClear();
                    }
                }
            } else {
                cleanup();
            }
        } else {
            // 退出大厅后必须还原，否则选人阶段的确认按钮会被劫持
            cleanup();
            restoreButton();
        }
    }

    // ============ 房主端在线心跳 ============
    // 只有房主才上报，用来告诉服务器"我这个房间的房主端装了插件且在跑"。
    // 非房主端据此决定要不要解锁按钮、要不要显示流光。
    async function reportHostAlive() {
        if (!amIHost || !partyId) return;
        try {
            const body = new URLSearchParams();
            body.append('action', 'host_alive');
            body.append('partyId', partyId);
            await fetch(START_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: body
            });
        } catch (e) {}
    }

    // 非房主端：查询房主端插件是否在线
    async function fetchHostStatus() {
        if (!partyId) return false;
        try {
            const body = new URLSearchParams();
            body.append('action', 'host_status');
            body.append('partyId', partyId);
            const res = await fetch(START_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: body
            });
            if (!res.ok) return false;
            const data = await res.json();
            return !!(data && data.alive);
        } catch (e) { return false; }
    }

    async function checkStartCommand() {
        if (!amIHost || !partyId) return;

        // 🚨 先确认自己是房主，才上报心跳：
        //    非房主绝不能上报，否则队友会误以为房主端插件在线。
        reportHostAlive();

        const bodyData = new URLSearchParams();
        bodyData.append('action', 'check_start');
        bodyData.append('partyId', partyId);

        try {
            const res = await fetch(START_API_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: bodyData
            });
            const data = await res.json();
            if (data.start) {
                console.log('[AutoStart] 收到队友开始请求，正在尝试发起...');
                for (let i = 0; i < 5; i++) {
                    const startRes = await fetch('/lol-lobby/v2/lobby/matchmaking/search', { method: 'POST' });
                    if (startRes.ok) {
                        console.log('[AutoStart] 开始游戏成功！');
                        break;
                    } else {
                        await new Promise(r => setTimeout(r, 1000));
                    }
                }
            }
        } catch (e) {}
    }

    function cleanup() {
        partyId = null;
        amIHost = false;
    }

    function start() {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(() => { checkLobby().catch(() => {}); }, POLL_INTERVAL);

        const observer = new MutationObserver(() => { hackStartButton().catch(() => {}); });
        observer.observe(document.body, { childList: true, subtree: true });

        checkLobby().catch(() => {});
    }

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        setTimeout(start, 1000);
    } else {
        window.addEventListener('DOMContentLoaded', () => setTimeout(start, 1000));
    }
})();
