// ==UserScript==
// @name         邀请上局好友
// @namespace    pengu
// @match        https://riot:*
// @grant        none
// @version      2.0.8
// ==/UserScript==

(function () {
    'use strict';

    let isInviting = false;

    function log(msg) {
        try { console.log(`[邀请上局好友] ${msg}`); } catch (e) {}
    }

    async function lcuRequest(method, path, body) {
        const opts = { method, headers: { 'Content-Type': 'application/json' } };
        if (body) opts.body = JSON.stringify(body);
        const resp = await fetch(path, opts);
        if (resp.status === 204) return null;
        if (!resp.ok) throw new Error(`${resp.status}: ${await resp.text()}`);
        return resp.json();
    }

    function isChatReady() {
        try {
            const input = document.querySelector('.chat-room-input');
            if (!input || input.hasAttribute('disabled')) return false;
            const ta = input.querySelector('.chat-input');
            return ta && !ta.hasAttribute('disabled');
        } catch (e) { return false; }
    }

    function sendChatViaDOM(message) {
        return new Promise((resolve) => {
            if (!isChatReady()) { resolve(false); return; }
            try {
                const textarea = document.querySelector('.chat-input');
                textarea.focus();
                const nativeSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
                nativeSetter.call(textarea, message);
                textarea.dispatchEvent(new Event('input', { bubbles: true }));
                setTimeout(() => {
                    textarea.dispatchEvent(new KeyboardEvent('keydown', {
                        key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
                    }));
                    resolve(true);
                }, 100);
            } catch (e) { resolve(false); }
        });
    }

    async function waitForChatReady(timeoutMs = 30000) {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
            if (isChatReady()) return true;
            await new Promise(r => setTimeout(r, 300));
        }
        return false;
    }

    async function doInvite() {
        if (isInviting) return;
        isInviting = true;

        const pendingLogs = [];

        async function sendOrQueue(msg) {
            log(msg);
            const sent = await sendChatViaDOM(msg);
            if (!sent) pendingLogs.push(msg);
        }

        try {
            let lobby;
            try { lobby = await lcuRequest('GET', '/lol-lobby/v2/lobby'); }
            catch (e) { await sendOrQueue('❌ 请先创建或加入房间'); return; }
            if (!lobby || !lobby.partyId) { await sendOrQueue('❌ 未在房间中'); return; }

            let games;
            try {
                const matches = await lcuRequest('GET', '/lol-match-history/v1/products/lol/current-summoner/matches?begIndex=0&endIndex=1');
                games = matches?.games?.games;
            } catch (e) { await sendOrQueue('❌ 获取对局记录失败'); return; }
            if (!games || games.length === 0) { await sendOrQueue('❌ 没有上一局记录'); return; }

            await sendOrQueue('🔍 正在扫描上一局好友...');

            const detail = await lcuRequest('GET', `/lol-match-history/v1/games/${games[0].gameId}`);
            const lastGamePuuids = (detail?.participantIdentities || []).map(p => p?.player?.puuid).filter(Boolean);

            const me = await lcuRequest('GET', '/lol-summoner/v1/current-summoner');
            const myPuuid = me?.puuid;

            const friends = await lcuRequest('GET', '/lol-chat/v1/friends');
            if (!Array.isArray(friends)) { await sendOrQueue('❌ 获取好友列表失败'); return; }

            let ok = 0, skip = 0, total = 0;
            for (const f of friends) {
                if (!f?.puuid || f.puuid === myPuuid || !lastGamePuuids.includes(f.puuid)) continue;
                total++;

                const name = f.gameName || f.name || '?';
                if (['offline', 'mobile', 'dnd'].includes(f.availability)) {
                    skip++;
                    await sendOrQueue(`⏭ 跳过 ${name} (${f.availability})`);
                    continue;
                }
                if (!f.summonerId) continue;

                try {
                    await lcuRequest('POST', '/lol-lobby/v2/lobby/invitations', [{ toSummonerId: f.summonerId }]);
                    ok++;
                    await sendOrQueue(`✅ 已邀请: ${name}`);
                } catch (e) {
                    await sendOrQueue(`❌ 邀请失败: ${name}`);
                }
                await new Promise(r => setTimeout(r, 400));
            }

            if (total === 0) await sendOrQueue('⚠ 好友列表中没有上一局玩家');
            else await sendOrQueue(`📊 邀请完成 ✅${ok} ⏭${skip}`);

        } catch (err) {
            await sendOrQueue(`❌ ${err.message}`);
        } finally {
            isInviting = false;

            if (pendingLogs.length > 0) {
                const ready = await waitForChatReady();
                if (ready) {
                    for (const msg of pendingLogs) {
                        await sendChatViaDOM(msg);
                        await new Promise(r => setTimeout(r, 400));
                    }
                }
            }
        }
    }

    function patchInviteButton(container) {
        if (container.querySelector('.invite-lastgame-btn')) return;

        const originalBtn = container.querySelector('.parties-invite-button');
        if (!originalBtn) return;
        if (originalBtn.textContent === '邀请') return;

        const inviteBtn = document.createElement('lol-uikit-flat-button');
        inviteBtn.className = 'parties-invite-button';
        inviteBtn.textContent = '邀请';

        const lastGameBtn = document.createElement('lol-uikit-flat-button');
        lastGameBtn.className = 'parties-invite-button invite-lastgame-btn';
        lastGameBtn.textContent = '邀请上局好友';
        lastGameBtn.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            doInvite();
        });

        originalBtn.parentNode.replaceChild(inviteBtn, originalBtn);
        inviteBtn.parentNode.insertBefore(lastGameBtn, inviteBtn.nextSibling);

        const originalClick = originalBtn.onclick;
        if (originalClick) {
            inviteBtn.addEventListener('click', function(e) {
                originalClick.call(inviteBtn, e);
            });
        }
    }

    function scanInviteContainer() {
        try {
            const containers = document.querySelectorAll('.parties-invite-button');
            for (let i = 0; i < containers.length; i++) {
                const parent = containers[i].parentElement;
                if (parent && parent.classList.contains('ember-view')) {
                    patchInviteButton(parent);
                    return;
                }
            }
        } catch (e) {}
    }

    // ========== 每2秒自动扫描（跟 room-test 一致） ==========
    setInterval(scanInviteContainer, 2000);

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            scanInviteContainer();
            log('✅ 插件已启动（2秒轮询）');
        });
    } else {
        scanInviteContainer();
        log('✅ 插件已启动（2秒轮询）');
    }
})();