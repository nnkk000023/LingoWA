/* LingoWA 通话字幕面板 3.1.0
 * 声音来源优先级：
 * 1. WhatsApp 通话本身的两路声音（由页面内桥接提供，已消除回声，无需耳机、无需共享窗口）；
 * 2. 接不上时退回“共享当前标签页”方式。
 * 识别逻辑在 engine.js；这里只负责界面、翻译和记录。 */
'use strict';
const $ = id => document.getElementById(id);
const ALLOWED_ORIGINS = new Set(['https://web.whatsapp.com', 'https://web.telegram.org']);
const PARENT_ORIGIN = (() => {
    try {
        const paramOrigin = new URLSearchParams(location.search).get('origin');
        if (paramOrigin && ALLOWED_ORIGINS.has(paramOrigin)) return paramOrigin;
        if (document.referrer) {
            const refOrigin = new URL(document.referrer).origin;
            if (ALLOWED_ORIGINS.has(refOrigin)) return refOrigin;
        }
    } catch (_) {}
    return 'https://web.whatsapp.com';
})();
const PLATFORM_LABEL = PARENT_ORIGIN.includes('telegram') ? 'Telegram' : 'WhatsApp';
let session = null;
const records = [];
// 识别语言 → 翻译语言代码
const LANG = {
    'zh-CN':'zh-CN','zh-TW':'zh-TW','en-US':'en','en-GB':'en','en-IN':'en','es-ES':'es','es-MX':'es','pt-BR':'pt','pt-PT':'pt',
    'fr-FR':'fr','de-DE':'de','it-IT':'it','nl-NL':'nl','pl-PL':'pl','ru-RU':'ru','uk-UA':'uk','tr-TR':'tr','ar-SA':'ar','ar-AE':'ar',
    'fa-IR':'fa','ur-PK':'ur','hi-IN':'hi','bn-BD':'bn','id-ID':'id','ms-MY':'ms','vi-VN':'vi','th-TH':'th','fil-PH':'tl',
    'ja-JP':'ja','ko-KR':'ko','he-IL':'he','sw-KE':'sw'
};
const SIDE_NAME = {remote:'客户', local:'我'};

function notice(text) { $('notice').textContent = text; }
function setStatus(text) { $('status').textContent = text; }
function running(on, only) { document.body?.classList?.toggle('running', on); document.body?.classList?.toggle('remote-only', Boolean(on && only)); }
function mode() { return $('mode')?.value === 'both' ? 'both' : 'remote'; }
function embedded() { try { return window.parent && window.parent !== window; } catch (_) { return false; } }
function toParent(cmd) { try { window.parent.postMessage({type:'WAT_BRIDGE_CMD', cmd}, PARENT_ORIGIN); } catch (_) {} }

function release(s) {
    s.cancelled = true;
    s.timers.forEach(clearTimeout);
    s.engine?.stop();
    if (s.source === 'call') toParent({action:'stop', id:s.id});
    s.streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
    s.pending.splice(0).forEach(job => { job.output.textContent = '已停止，未请求翻译'; });
}
function stop(message = '已停止采集') {
    if (session) release(session);
    session = null;
    $('start').disabled = false; $('stop').disabled = true;
    $('mine').disabled = $('theirs').disabled = false;
    if ($('mode')) $('mode').disabled = false;
    setStatus('未采集'); notice(message); running(false);
    $('local-live').textContent = $('remote-live').textContent = '';
}

// ── 翻译队列：最多并发 2 条，积压超过 6 条只保留原文 ──
function translate(s, job) {
    if (s.cancelled) return;
    if (s.pending.length >= 6) { job.output.textContent = '翻译积压，已保留原文，请稍后导出核对'; return; }
    s.pending.push(job); pump(s);
}
function pump(s) {
    while (!s.cancelled && s.active < 2 && s.pending.length) {
        const job = s.pending.shift(); s.active++;
        const started = Date.now();
        chrome.runtime.sendMessage({type:'TRANSLATE',text:job.row.original,direction:'inbound',sourceLang:job.source,targetLang:job.target,priority:'interactive',maxQueueMs:12000}, response => {
            s.active--;
            const error = chrome.runtime.lastError?.message || response?.error;
            if (!s.cancelled) {
                job.row.elapsedMs = Date.now() - started;
                if (error || !response?.success) {
                    job.row.error = error || '翻译服务未返回结果';
                    job.output.textContent = '翻译失败：' + job.row.error; job.output.classList.add('error');
                } else { job.row.translation = String(response.result || ''); job.output.textContent = job.row.translation; }
                pump(s);
            } else { job.row.error = '停止后忽略返回结果'; job.output.textContent = '已停止，未显示后续译文'; }
        });
    }
}

function normalize(text) { return String(text).toLowerCase().replace(/[\s\p{P}]+/gu, ''); }
function append(s, side, text) {
    if (!text.trim() || s.cancelled) return;
    const original = text.trim();
    const now = Date.now();
    if (s.last[side]?.text === original && now - s.last[side].at < 1500) return;
    // 共享标签页方式外放时，麦克风会录到客户声音：与客户最近几秒的话高度重合的，按回声丢弃。
    if (side === 'local' && s.last.remote && now - s.last.remote.at < 8000) {
        const a = normalize(original), b = normalize(s.last.remote.text);
        if (a.length >= 4 && (b.includes(a) || a.includes(b))) return;
    }
    s.last[side] = {text:original,at:now};
    const row = {side,time:new Date().toISOString(),original,translation:''};
    records.push(row); if (records.length > 300) records.shift();
    const container = $(side); container.querySelector('.empty')?.remove();
    const entry = document.createElement('section'); entry.className = 'entry';
    const time = document.createElement('time'); time.textContent = new Date().toLocaleTimeString();
    const source = document.createElement('div'); source.className = 'original'; source.textContent = original;
    const output = document.createElement('div'); output.className = 'translated'; output.textContent = '等待翻译…';
    entry.append(time, source, output); container.prepend(entry);
    while (container.children.length > 100) container.lastElementChild.remove();
    const sourceLang = side === 'remote' ? s.theirs : s.mine;
    const target = LANG[side === 'remote' ? s.mine : s.theirs];
    if (LANG[sourceLang] === target) { row.translation = original; output.textContent = original; }
    else translate(s, {row, output, source:LANG[sourceLang], target});
}

// ── 两种声音来源共用的事件处理 ──
function onEvent(s, e) {
    if (s.cancelled || !e) return;
    switch (e.type) {
        case 'status': setStatus(e.text); break;
        case 'interim': if (e.side && $(e.side + '-live')) $(e.side + '-live').textContent = e.text || ''; break;
        case 'final': append(s, e.side, e.text || ''); break;
        case 'level': for (const side of Object.keys(e.values || {})) { const bar = $(side + '-level'); if (bar?.style) bar.style.width = Math.min(100, Math.round(e.values[side] * 600)) + '%'; } break;
        case 'notice': notice(e.text); break;
        case 'mode': s.mode = e.mode; running(true, e.mode !== 'both'); break;
        case 'silent': notice(s.source === 'call'
            ? '20 秒内没有听到客户的声音：请确认通话已经接通，对方在说话。'
            : `20 秒内没有收到 ${PLATFORM_LABEL} 标签页的声音：请确认通话在这个标签页里进行，并在共享时打开了“同时共享标签页音频”。`); break;
        case 'fatal': stop(e.text + '已停止字幕。'); break;
        case 'ended': stop('通话已结束，字幕已停止。'); break;
    }
}
function readyNotice(s) {
    if (s.source === 'call') notice(s.mode === 'both'
        ? `已接入 ${PLATFORM_LABEL} 通话声音（无需耳机）。谁说话就识别谁，客户优先。字幕只在本机显示，不保存录音。`
        : `已接入 ${PLATFORM_LABEL} 通话声音，正在识别客户的话。字幕只在本机显示，不保存录音，可以点“收起”。`);
    else notice(s.mode === 'both'
        ? '共享标签页方式：谁说话就识别谁，客户优先。此方式外放时麦克风可能录到客户声音，已自动过滤重复内容。'
        : '正在识别客户的话。字幕只在本机显示，不保存录音，可以点“收起”。');
}

// ── 来源 1：WhatsApp 通话声音桥接 ──
function tryBridge(s) {
    return new Promise(resolve => {
        let done = false;
        const finish = ok => { if (!done) { done = true; resolve(ok); } };
        s.onBridge = e => {
            if (e.type === 'started') { s.source = 'call'; finish(true); return; }
            if (e.type === 'unavailable') { finish(false); return; }
            onEvent(s, e);
        };
        toParent({action:'start', id:s.id, mine:s.mine, theirs:s.theirs, mode:s.mode});
        s.timers.push(setTimeout(() => finish(false), 1200));
    });
}
window.addEventListener('message', event => {
    if (event.source !== window.parent || !ALLOWED_ORIGINS.has(event.origin)) return;
    const data = event.data;
    if (data?.type === 'STOP_CALL_CAPTIONS') return stop();
    if (data?.type === 'WAT_BRIDGE_EVENT' && session && data.id === session.id) session.onBridge?.(data.event);
});

// ── 来源 2：共享当前标签页（回退方式） ──
async function startShareTab(s) {
    // 优先让用户一键共享“当前标签页”，不提供整个屏幕或窗口。
    const remote = await navigator.mediaDevices.getDisplayMedia({
        video:{displaySurface:'browser', width:{max:640}, height:{max:360}, frameRate:{max:5}},
        audio:{echoCancellation:false, noiseSuppression:false, autoGainControl:false, suppressLocalAudioPlayback:false},
        preferCurrentTab:true, selfBrowserSurface:'include', surfaceSwitching:'exclude', systemAudio:'exclude', monitorTypeSurfaces:'exclude'
    });
    if (s.cancelled) { remote.getTracks().forEach(t => t.stop()); return; }
    s.streams.push(remote);
    if (remote.getVideoTracks()[0]?.getSettings().displaySurface !== 'browser') throw Error(`请选择 ${PLATFORM_LABEL} 所在的浏览器标签页，而不是整个屏幕或窗口`);
    const remoteTrack = remote.getAudioTracks()[0];
    if (!remoteTrack) throw Error('未获得标签页音频，请重新开始并打开“同时共享标签页音频”');
    let micTrack = null;
    if (s.mode === 'both') {
        const mic = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
        if (s.cancelled) { mic.getTracks().forEach(t => t.stop()); return; }
        s.streams.push(mic); micTrack = mic.getAudioTracks()[0];
    }
    s.streams.forEach(stream => stream.getTracks().forEach(t => t.addEventListener('ended', () => { if (!s.cancelled) stop('已停止共享或设备断开，字幕已停止。'); })));
    s.source = 'tab';
    s.engine = window.__watCaptionEngine.create({remoteTrack, micTrack, mine:s.mine, theirs:s.theirs, mode:s.mode, on: e => onEvent(s, e)});
}

function savePrefs() {
    try { chrome.storage?.local?.set({captionPrefs:{mine:$('mine').value, theirs:$('theirs').value, mode:mode()}}); } catch (_) {}
}
function loadPrefs() {
    try {
        chrome.storage?.local?.get('captionPrefs', data => {
            const p = data?.captionPrefs; if (!p || session) return;
            for (const id of ['mine','theirs','mode']) if (p[id] && $(id)) $(id).value = p[id];
        });
    } catch (_) {}
}

async function start() {
    if (session) return;
    if (!$('consent').checked) return notice('请先阅读并勾选音频处理提示，告知通话对方后开始。');
    const version = Number(navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] || 0);
    if (version < 135 || !(window.SpeechRecognition || window.webkitSpeechRecognition)) return notice('此功能需要 Chrome 135 或更新版本（Edge 等其他浏览器暂不支持）。');
    const s = {cancelled:false,streams:[],timers:[],pending:[],active:0,last:{},source:'',engine:null,
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        mine:$('mine').value, theirs:$('theirs').value, mode:mode()};
    session = s; savePrefs();
    $('start').disabled = true; $('stop').disabled = false;
    $('mine').disabled = $('theirs').disabled = true; if ($('mode')) $('mode').disabled = true;
    running(true, s.mode !== 'both');
    try {
        if (embedded()) {
            setStatus('正在接入通话声音');
            const ok = await tryBridge(s);
            if (s.cancelled) return;
            if (ok) { readyNotice(s); return; }
        }
        setStatus('等待共享标签页');
        notice(`没有接入到 ${PLATFORM_LABEL} 通话声音，请在弹窗中选择当前标签页并打开“同时共享标签页音频”。`);
        await startShareTab(s);
        if (s.cancelled) return;
        readyNotice(s);
    } catch (error) { if (!s.cancelled) stop('无法开始：' + error.message); }
}

$('start').addEventListener('click', start);
$('stop').addEventListener('click', () => stop());
$('clear').addEventListener('click', () => {
    if (session) return notice('请先停止采集，再清空本次记录。');
    records.length = 0; $('remote').replaceChildren(); $('local').replaceChildren();
});
$('export').addEventListener('click', () => {
    if (!records.length) return notice('还没有可导出的字幕。');
    const lines = records.map(r => `[${new Date(r.time).toLocaleString()}] ${SIDE_NAME[r.side]}：${r.original}\n    译文：${r.translation || r.error || '（无）'}`);
    const blob = new Blob(['LingoWA 通话字幕记录（请核对价格、数量和交期）\n\n' + lines.join('\n\n') + '\n'], {type:'text/plain;charset=utf-8'});
    const url = URL.createObjectURL(blob); const link = document.createElement('a');
    link.href = url; link.download = 'LingoWA-通话字幕-' + new Date().toISOString().slice(0,16).replace(/[:T]/g,'-') + '.txt';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
});
window.addEventListener('pagehide', () => { if (session) release(session); });
loadPrefs();
