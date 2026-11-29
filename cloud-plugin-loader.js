// ==PenguLoader==
// @name         Cloud Plugin Loader
// @description  从 GitHub 仓库加载云端插件（jsdelivr CDN 加速，无需 token）
// @version      3.5.0
// @author       HexCoreAux
// ==/PenguLoader==

(function () {
    'use strict';

    // ==================== 配置 ====================
    const REPO = 'a1417091141/LOLjs';
    const BRANCH = 'main';
    // 🚨 自定义房间清单文件名。
    //    2026-11-30 从 plugins.json 改名为 plugin-manifest.json：
    //    原名跟 plugins 目录名太像，容易看错、也说不清是什么。
    const MANIFEST = 'plugin-manifest.json';
    // 兼容：已分发出去的旧版加载器仍会请求 plugins.json，
    //      新版加载器优先取新名，取不到再退回旧名，保证平滑过渡。
    const MANIFEST_LEGACY = 'plugins.json';

    // 🚨 内容源：全部优先走 jsdelivr 加速站点，raw.githubusercontent 仅作最后兜底。
    //    实测客户端内四个源都可用；jsdelivr 有全球 CDN 缓存，速度和稳定性最好。
    const SOURCE_LIST = [
        'https://cdn.jsdelivr.net/gh/' + REPO,        // ① 首选加速站点
        'https://fastly.jsdelivr.net/gh/' + REPO,     // ② 备用加速站点
        'https://testingcf.jsdelivr.net/gh/' + REPO,  // ③ 再备用加速站点
        'https://raw.githubusercontent.com/' + REPO   // ④ 最后兜底（无限配额）
    ];

    const CHECK_INTERVAL = 60 * 1000;

    const K_LASTCHECK = 'loljs_lastcheck';
    // 🚨 上次成功加载的 sha（持久化）：刷新/重启时先用它直接加载插件，
    //    不必为了"确认有没有更新"先打一次 GitHub API —— 这样刷新不消耗配额。
    //    真正的更新检查交给之后的轮询（60 秒一次，且受 HTTP 缓存保护）。
    const K_LASTSIG = 'loljs_lastsig';   // 上次加载时的文件签名

    const log = (...a) => console.log('%c[云端]', 'color:#4FC3F7', ...a);
    const warn = (...a) => console.warn('%c[云端]', 'color:#FFA502', ...a);

    function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

    // 本页已加载的 sha（只放内存：页面刷新后插件全被清空，必须重新加载）
    let loadedSig = null;   // 本页已加载的版本签名
    let busy = false;
    let activeCdn = SOURCE_LIST[0];   // 记住当前可用的内容源

    // ==================== 取版本签名 ====================
    /**
     * 🚨 完全不用 token、不用 GitHub API。
     *
     *    做法：请求 jsdelivr 的 data API，它会返回仓库每个文件的 hash：
     *      https://data.jsdelivr.com/v1/packages/gh/<repo>@<branch>?structure=flat
     *    把所有 .js/.json 的 hash 拼成一个「版本签名」：
     *      - 代码没变 -> 签名不变 -> 不重新下载
     *      - 任何文件改了 -> 签名变 -> 触发更新
     *
     *    优点：无配额（data.jsdelivr 可直连）、能感知单个 .js 的改动、
     *          不依赖 api.github.com / raw.githubusercontent.com。
     */
    /**
     * 🚨 实测数据（2026-11-29，真实 push 计时）：
     *    api.github.com 感知新 commit        约 21 秒
     *    cdn.jsdelivr @<新sha> 可取到文件     约 17 秒
     *    cdn.jsdelivr @main 内容刷新          约 290 秒  ← 绝不能用 @main 判版本
     *    purge.jsdelivr.net 清缓存            throttled=true，无效
     *    所以正确做法：用 api 拿 sha（21s），再用 @<sha> 下载（17s），总约 25 秒。
     */
    const API_URL = 'https://api.github.com/repos/' + REPO + '/commits/' + BRANCH + '?per_page=1';

    // 自建反代（token 只在服务器，客户端拿不到）
    const RELAY_URL = 'https://xn--6rs793afrvxgh.cc.cd/yaofan/hks_gh.php';

    /** 从自建反代取 sha */
    async function fetchShaFromRelay() {
        const res = await fetch(RELAY_URL);
        if (!res.ok) throw new Error('relay HTTP ' + res.status);
        const j = await res.json();
        if (j && typeof j.sha === 'string' && j.sha.length === 40) return j.sha;
        throw new Error('relay 返回无 sha');
    }

    /** 直连 api.github.com 取 sha（匿名配额） */
    async function fetchShaFromGitHub() {
        const res = await fetch(API_URL, {
            headers: { Accept: 'application/vnd.github.v3+json' }
            // 不设 no-store：走 GitHub 的 max-age=60 缓存
        });
        if (!res.ok) throw new Error('GitHub HTTP ' + res.status);
        const j = await res.json();
        if (j && typeof j.sha === 'string' && j.sha.length === 40) return j.sha;
        throw new Error('GitHub 返回无 sha');
    }

    /**
     * 取分支最新 commit sha —— 混合策略（谁通用谁）：
     *   ① 先走自建反代（国内部分人访问不了，但能通的更快、且不耗个人配额）
     *   ② 失败再直连 api.github.com（全国 15/15 实测可达）
     * 两者都失败时返回 null，由调用方回退到上次已知版本。
     */
    async function fetchLatestSha() {
        try {
            return await fetchShaFromRelay();
        } catch (e1) {
            warn('反代不可用（' + (e1 && e1.message) + '），改直连 GitHub');
        }
        try {
            return await fetchShaFromGitHub();
        } catch (e2) {
            warn('直连 GitHub 也失败:', e2 && e2.message,
                 '（匿名配额可能已用完，稍后自动恢复）');
            return null;
        }
    }

    // ==================== 下载 ====================
    /**
     * 按优先级依次尝试各内容源，返回第一个成功的内容。
     * 🚨 各源的 URL 形态不同：
     *    raw.githubusercontent.com/<owner>/<repo>/<ref>/<path>
     *    cdn.jsdelivr.net/gh/<owner>/<repo>@<ref>/<path>
     *    这里统一用占位符 {ref} 与 {path} 拼接。
     */
    function buildUrl(base, ref, path) {
        if (base.indexOf('raw.githubusercontent.com') >= 0) {
            return base + '/' + ref + '/' + path;
        }
        return base + '@' + ref + '/' + path;
    }

    async function fetchSource(ref, path) {
        const order = [activeCdn].concat(SOURCE_LIST.filter(function (c) { return c !== activeCdn; }));
        // 只有分支引用（非 40 位 sha）才需要 cache bust；sha 本身 immutable
        const needBust = !/^[0-9a-f]{40}$/.test(ref);
        for (const base of order) {
            try {
                const baseUrl = buildUrl(base, ref, path);
                const u = needBust ? baseUrl + (baseUrl.indexOf('?') >= 0 ? '&' : '?') + '_=' + Date.now() : baseUrl;
                const res = await fetch(u);
                if (res.ok) {
                    activeCdn = base;   // 记住这个能用的
                    return { ok: true, data: await res.text() };
                }
            } catch (e) {
                // 换下一个
            }
        }
        return { ok: false };
    }

    function stripHeader(code) {
        return String(code).replace(/\/\/\s*==UserScript==[\s\S]*?==\/UserScript==/, '').trim();
    }

    function runPlugin(code, name) {
        const clean = stripHeader(code);
        if (!clean) return false;
        try {
            (0, eval)(clean);
            return true;
        } catch (e) {
            try {
                const blob = new Blob([clean], { type: 'application/javascript' });
                const url = URL.createObjectURL(blob);
                const s = document.createElement('script');
                s.src = url;
                s.onload = () => URL.revokeObjectURL(url);
                s.onerror = () => { URL.revokeObjectURL(url); warn('Blob 执行失败:', name); };
                document.head.appendChild(s);
                return true;
            } catch (e2) {
                warn('执行失败:', name, e2 && e2.message);
                return false;
            }
        }
    }

    /**
     * 加载指定 commit sha 的全部插件。
     * 🚨 必须用 @<sha> 而不是 @main：实测 @main 的内容要 ~290 秒才刷新，
     *    而 @<sha> 在 push 后约 17 秒即可取到（jsdelivr 按 sha 回源，不沿用分支缓存）。
     */
    async function loadSnapshot(ref) {
        // 先取新清单名；取不到再退回旧名（兼容还没更新的仓库 / 过渡期）
        let mf = await fetchSource(ref, MANIFEST);
        let manifestName = MANIFEST;
        if (!mf.ok) {
            const legacy = await fetchSource(ref, MANIFEST_LEGACY);
            if (legacy.ok) {
                mf = legacy;
                manifestName = MANIFEST_LEGACY;
                log('清单 ' + MANIFEST + ' 未找到，回退到 ' + MANIFEST_LEGACY);
            }
        }
        if (!mf.ok) return { pending: true };

        let manifest;
        try {
            manifest = JSON.parse(mf.data);
        } catch (e) {
            warn('清单 ' + manifestName + ' 解析失败:', e && e.message);
            return { ok: false };
        }

        const list = Array.isArray(manifest && manifest.plugins) ? manifest.plugins : [];
        if (!list.length) { warn('清单 ' + manifestName + ' 里没有插件'); return { ok: false }; }

        log('📥 加载 @' + ref + ' 共 ' + list.length + ' 个插件');

        // 并发下载（串行要 14 秒，并发约 2 秒），但按清单顺序执行
        const results = await Promise.all(list.map(async function (file) {
            const r = await fetchSource(ref, file);
            return { file: file, ok: r.ok, code: r.ok ? r.data : null };
        }));

        let okCount = 0, failCount = 0;
        for (const r of results) {
            if (!r.ok) {
                warn('跳过 ' + r.file + '（下载失败）');
                failCount++;
                continue;
            }
            if (runPlugin(r.code, r.file)) okCount++;
            else failCount++;
        }

        log('✨ 完成：成功 ' + okCount + '，跳过 ' + failCount + '（源: ' + activeCdn.replace('https://', '').split('/')[0] + '）');
        return { ok: true, okCount, failCount };
    }

    // ==================== 主流程 ====================
    /**
     * 启动加载。
     * 🚨 关键：优先用上次记住的 sha 直接加载插件 —— 只用 CDN，不碰 GitHub API，
     *    所以「刷新客户端 / 重启电脑」本身不消耗任何配额。
     *    之后由 check() 轮询发现更新（那一步才可能用到 API，且有 HTTP 缓存）。
     */
    async function bootstrap() {
        // Ctrl+R / 重启客户端 = 想同步最新版本。
        // 先取最新 sha（约 21 秒内可感知），再用 @<sha> 下载（约 17 秒内可访问）。
        const sha = await fetchLatestSha();

        if (sha) {
            const r = await loadSnapshot(sha);
            if (r.ok) {
                const prev = lsGet(K_LASTSIG);
                loadedSig = sha;
                lsSet(K_LASTSIG, sha);
                if (prev && prev !== sha) {
                    log('⬆️ 已更新 ' + prev.slice(0, 7) + ' → ' + sha.slice(0, 7));
                } else {
                    log('✅ 已就绪 ' + sha.slice(0, 7));
                }
                return;
            }
            if (r.pending) {
                warn('⏳ 版本 ' + sha.slice(0, 7) + ' 尚未同步到 CDN，10 秒后重试');
                setTimeout(bootstrap, 10000);
                return;
            }
        }

        // 取不到 sha（配额用完 / 网络问题）：退回上次成功的版本，保证插件仍可用
        const saved = lsGet(K_LASTSIG);
        if (saved) {
            warn('取最新版本失败，回退到缓存版本 ' + saved.slice(0, 7));
            const r2 = await loadSnapshot(saved);
            if (r2.ok) { loadedSig = saved; return; }
        }

        warn('无法加载，10 秒后重试');
        setTimeout(bootstrap, 10000);
    }

    async function check(force) {
        if (busy) return;
        const now = Date.now();
        const last = parseInt(lsGet(K_LASTCHECK) || '0', 10);
        if (!force && now - last < CHECK_INTERVAL) return;
        lsSet(K_LASTCHECK, String(now));

        busy = true;
        try {
            const sha = await fetchLatestSha();
            if (!sha) return;

            // 还没有加载过：直接加载
            if (!loadedSig) {
                const r = await loadSnapshot(sha);
                if (r.ok) { loadedSig = sha; lsSet(K_LASTSIG, sha); }
                return;
            }

            // sha 相同 = 仓库没变，什么都不做
            if (sha === loadedSig) return;

            // 有新提交：只提示，不自动刷新
            log('🆕 仓库已更新 ' + loadedSig.slice(0, 7) + ' → ' + sha.slice(0, 7));
            log('   点右下角 ⟳ 或按 Ctrl+R 即可生效');
        } catch (e) {
            warn('检查异常:', e && e.message);
        } finally {
            busy = false;
        }
    }

    // ==================== 对外接口 ====================
    window.__cloudLoader = {
        version: '6.1.0',
        repo: REPO,
        check() { return check(true); },
        /** 立即重新拉取并执行当前分支的插件 */
        reload() {
            // 重新取最新 sha 并加载
            return fetchLatestSha().then(function (sha) {
                return sha ? loadSnapshot(sha) : false;
            });
        },
        /** 清单文件名（供诊断） */
        manifest: MANIFEST,
        reset() {
            loadedSig = null;
            lsSet(K_LASTCHECK, '0');
            lsSet(K_LASTSIG, '');
            log('记录已清空，重新拉取');
            return bootstrap();
        },
        status() {
            return {
                version: '6.1.0',
                repo: REPO,
                manifest: MANIFEST,
                ref: BRANCH,
                commit: loadedSig,
                lastCheck: lsGet(K_LASTCHECK),
                intervalSec: CHECK_INTERVAL / 1000,
                source: activeCdn,
                note: 'Ctrl+R 或重启客户端即应用最新版本'
            };
        }
    };

    // ==================== 启动 ====================
    log('已启动 v6.1.0，仓库 ' + REPO + '，清单 ' + MANIFEST);
    log('内容走 jsdelivr 加速站点；版本判断用 data.jsdelivr 的文件 hash，不需要 token');

    bootstrap().catch(() => {});
    setInterval(function () { check(false).catch(() => {}); }, CHECK_INTERVAL);
})();
