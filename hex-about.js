// ==PenguLoader==
// @name         海克斯核心 - 关于与支持
// @description  右侧图标栏新增一个入口，弹窗展示作者署名、免责声明与支持作者（赞赏码）
// @author       风落酒醒
// @match        https://riot:*
// @grant        none
// @version      1.0.0
// ==/PenguLoader==

(function () {
    'use strict';

    // 单例守卫：重复注入时先让上一个实例清理自己的轮询与 DOM
    if (window.__hexAbout && typeof window.__hexAbout.dispose === 'function') {
        try { window.__hexAbout.dispose(); } catch (e) {}
    }
    const MY_SEQ = (window.__hexAboutSeq || 0) + 1;
    window.__hexAboutSeq = MY_SEQ;

    const BTN_ID = 'hex-about-btn';
    const PANEL_ID = 'hex-about-panel';
    // 直接使用 gitee 原图。gitee 对图片启用了 Referer 防盗链：带 Referer 的请求会被拒，
    // 因此下面的 <img> 必须带 referrerpolicy="no-referrer"（实测加了这个属性即可正常加载，
    // 去掉则 onerror）。注意这与 CORS 无关——<img> 加载跨域图片本来就不需要 ACAO 头。
    const QR_URL = 'https://gitee.com/xacg/hks-verify/raw/master/vx.png';
    const AUTHOR = '@风落酒醒';

    const DISCLAIMER = [
        '1. 本工具仅供学习交流使用，请勿用于商业用途。',
        '2. 使用本工具可能违反游戏用户协议，可能导致账号被封禁，请自行承担风险。',
        '3. 作者不对使用本工具产生的任何后果负责。',
        '4. 使用即表示同意以上条款。'
    ];

    // ============================================================
    // 顶部图标
    // ============================================================
    function injectBtn() {
        if (document.getElementById(BTN_ID)) return;

        // 插在宠物图标之前，正好填掉 3 个原生按钮与宠物图标之间的空位
        const petBtn = document.getElementById('pet-manager-btn');
        const bugBtn = document.querySelector('.bug-report-button-always-top');
        const anchor = petBtn || bugBtn;
        if (!anchor || !anchor.parentNode) return;

        const btn = document.createElement('button');
        btn.id = BTN_ID;
        btn.dataset.hexAboutOwner = String(MY_SEQ);
        btn.title = '关于与支持';
        btn.style.cssText = [
            'display:inline-flex', 'align-items:center', 'justify-content:center',
            'width:30px', 'height:30px',
            'margin-left:1px', 'margin-right:1px',
            'background:rgba(10,15,20,0.8)',
            'border:1px solid #785A28',
            'border-radius:2px',
            'cursor:pointer', 'padding:0', 'outline:none',
            'transition:all 0.2s ease', 'flex:0 0 auto'
        ].join(';');

        // 问号图标（内联 SVG，避免额外网络请求）
        btn.innerHTML =
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" ' +
            'stroke="#C8AA6E" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<circle cx="12" cy="12" r="9"></circle>' +
            '<path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"></path>' +
            '<line x1="12" y1="17" x2="12.01" y2="17"></line></svg>';

        btn.onmouseenter = () => { btn.style.borderColor = '#C8AA6E'; btn.style.background = 'rgba(30,35,40,0.95)'; };
        btn.onmouseleave = () => { btn.style.borderColor = '#785A28'; btn.style.background = 'rgba(10,15,20,0.8)'; };
        btn.onclick = (e) => { e.stopPropagation(); openPanel(); };

        anchor.parentNode.insertBefore(btn, anchor);
    }

    // ============================================================
    // 弹窗
    // ============================================================
    function openPanel() {
        let overlay = document.getElementById(PANEL_ID);
        if (overlay) { overlay.style.display = 'flex'; switchTab('about'); return; }

        overlay = document.createElement('div');
        overlay.id = PANEL_ID;
        overlay.dataset.hexAboutOwner = String(MY_SEQ);
        overlay.style.cssText = [
            'position:fixed', 'inset:0', 'background:rgba(0,0,0,0.6)',
            'z-index:2147483646', 'display:flex',
            'align-items:center', 'justify-content:center'
        ].join(';');
        overlay.onclick = (e) => { if (e.target === overlay) overlay.style.display = 'none'; };

        const panel = document.createElement('div');
        panel.style.cssText = [
            'width:380px', 'max-height:88vh',
            'background:#1e2328', 'border:2px solid #785A28', 'border-radius:4px',
            'padding:18px 20px', 'box-shadow:0 0 20px rgba(0,0,0,0.8)',
            "font-family:'Friz Quadrata',Arial,sans-serif", 'color:#A09B8C',
            'overflow-y:auto', 'overflow-x:hidden',
            'scrollbar-width:none', '-ms-overflow-style:none',
            'box-sizing:border-box'
        ].join(';');

        panel.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;border-bottom:1px solid #3c3c41;padding-bottom:8px;">
                <h2 style="color:#F0E6D2;font-size:17px;margin:0;">关于与支持</h2>
                <span id="hex-about-close" style="cursor:pointer;color:#C8AA6E;font-size:16px;">✕</span>
            </div>

            <div style="display:flex;gap:6px;margin-bottom:12px;">
                <button id="hex-tab-about" style="flex:1;padding:6px;background:#785A28;color:#F0E6D2;border:1px solid #785A28;border-radius:3px;cursor:pointer;font-weight:bold;font-size:12px;">声明</button>
                <button id="hex-tab-support" style="flex:1;padding:6px;background:#3c3c41;color:#A09B8C;border:1px solid #3c3c41;border-radius:3px;cursor:pointer;font-weight:bold;font-size:12px;">支持</button>
            </div>

            <div style="font-size:12px;color:#86868B;margin-bottom:10px;text-align:center;">
                <span style="color:#C8AA6E;font-weight:bold;">${AUTHOR}</span>
            </div>

            <div id="hex-about-body" style="display:none;">
                <div style="font-size:11px;color:#C8AA6E;margin-bottom:6px;">▶ 声明</div>
                <div style="font-size:12px;line-height:1.7;color:#A09B8C;">
                    ${DISCLAIMER.map(t => '<p style="margin:0 0 8px;">' + t + '</p>').join('')}
                </div>
                <div style="margin-top:12px;padding:8px;background:#111;border:1px solid #3c3c41;border-radius:3px;font-size:11px;color:#86868B;line-height:1.6;">
                    本插件属于海克斯核心（HexCoreAux）客户端扩展，与拳头游戏、腾讯游戏无关。
                </div>
            </div>

            <div id="hex-support-body" style="display:none;">
                <div style="font-size:11px;color:#C8AA6E;margin-bottom:8px;">▶ 支持</div>
                <div style="display:flex;justify-content:center;align-items:center;min-height:200px;background:#111;border:1px solid #3c3c41;border-radius:3px;padding:10px;">
                    <img id="hex-qr" alt="赞赏码" referrerpolicy="no-referrer" style="width:200px;height:200px;object-fit:contain;display:none;">
                    <span id="hex-qr-tip" style="font-size:12px;color:#86868B;">二维码加载中…</span>
                </div>
                <div style="margin-top:10px;font-size:12px;color:#A09B8C;line-height:1.7;text-align:center;">
                    如果这个工具帮到了你，<br>可以扫码请作者喝杯奶茶 ~
                </div>
            </div>

            <button id="hex-about-ok" style="width:100%;margin-top:14px;padding:9px;background:#3c3c41;color:#C8AA6E;border:1px solid #785A28;border-radius:4px;cursor:pointer;font-weight:bold;">我已知晓</button>
        `;

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        // 隐藏滚动条外观（CEF 只认 ::-webkit-scrollbar）
        if (!document.getElementById('hex-about-scrollbar-style')) {
            const st = document.createElement('style');
            st.id = 'hex-about-scrollbar-style';
            st.textContent = '#' + PANEL_ID + ' > div::-webkit-scrollbar{width:0!important;height:0!important;display:none!important}';
            document.head.appendChild(st);
        }

        document.getElementById('hex-about-close').onclick = () => { overlay.style.display = 'none'; };
        document.getElementById('hex-about-ok').onclick = () => { overlay.style.display = 'none'; };
        document.getElementById('hex-tab-about').onclick = () => switchTab('about');
        document.getElementById('hex-tab-support').onclick = () => switchTab('support');

        switchTab('about');
        document.addEventListener('keydown', onKey);
    }

    function switchTab(which) {
        const bodies = {
            about: document.getElementById('hex-about-body'),
            support: document.getElementById('hex-support-body')
        };
        const tabs = {
            about: document.getElementById('hex-tab-about'),
            support: document.getElementById('hex-tab-support')
        };
        if (!bodies.about || !bodies.support) return;
        if (!tabs.about || !tabs.support) return;

        const onStyle = 'flex:1;padding:6px;background:#785A28;color:#F0E6D2;border:1px solid #785A28;border-radius:3px;cursor:pointer;font-weight:bold;font-size:12px;';
        const offStyle = 'flex:1;padding:6px;background:#3c3c41;color:#A09B8C;border:1px solid #3c3c41;border-radius:3px;cursor:pointer;font-weight:bold;font-size:12px;';

        Object.keys(bodies).forEach(k => {
            bodies[k].style.display = (k === which) ? 'block' : 'none';
            tabs[k].style.cssText = (k === which) ? onStyle : offStyle;
        });

        if (which === 'support') loadQr();
    }

    let qrLoaded = false;
    function loadQr() {
        if (qrLoaded) return;
        const img = document.getElementById('hex-qr');
        const tip = document.getElementById('hex-qr-tip');
        if (!img || !tip) return;

        const show = () => { img.style.display = 'block'; tip.style.display = 'none'; qrLoaded = true; };
        img.onload = show;
        img.onerror = () => { tip.textContent = '二维码加载失败，请检查网络'; };

        // 直接给 img.src：<img> 不受 CORS 限制，最稳
        img.src = QR_URL + '?_=' + Date.now();
        if (img.complete && img.naturalWidth > 0) show();
    }

    function onKey(e) {
        if (e.key === 'Escape') {
            const overlay = document.getElementById(PANEL_ID);
            if (overlay) overlay.style.display = 'none';
        }
    }

    // ============================================================
    // 启动
    // ============================================================
    function init() {
        injectBtn();
    }

    let pollTimer = null;

    window.__hexAbout = {
        seq: MY_SEQ,
        dispose: function () {
            try { if (pollTimer) clearInterval(pollTimer); } catch (e) {}
            pollTimer = null;
            document.removeEventListener('keydown', onKey);
            const btn = document.getElementById(BTN_ID);
            if (btn && btn.dataset.hexAboutOwner === String(MY_SEQ)) btn.remove();
            const panel = document.getElementById(PANEL_ID);
            if (panel && panel.dataset.hexAboutOwner === String(MY_SEQ)) panel.remove();
        }
    };
    window.__hexAboutUnload = function () {
        if (window.__hexAbout) window.__hexAbout.dispose();
        window.__hexAbout = null;
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    // 客户端重绘会重建图标行，每秒补一次（幂等：已存在直接返回）
    pollTimer = setInterval(injectBtn, 1000);
})();
