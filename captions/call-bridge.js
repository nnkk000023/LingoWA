/* LingoWA 通话声音桥接（运行在 WhatsApp 页面主环境，document_start）
 * 只做一件事：记住 WhatsApp 自己建立的通话连接，在用户点“开始字幕”时，
 * 取出其中的客户音轨（接收）和我的音轨（发送，WhatsApp 已消除回声），交给识别引擎。
 * 不修改、不阻断任何通话数据；没有字幕请求时不读取音频。
 * 通话若在同源的弹出窗口或子框架中，通过 BroadcastChannel 协作。 */
(function () {
    'use strict';
    if (window.__watCallBridge) return;
    Object.defineProperty(window, '__watCallBridge', {value:true, enumerable:false});

    const peers = new Set();
    const NativePC = window.RTCPeerConnection;
    if (typeof NativePC === 'function') {
        const watch = pc => {
            peers.add(pc);
            pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'closed') peers.delete(pc); });
        };
        const Wrapped = new Proxy(NativePC, {
            construct(target, args, newTarget) {
                const pc = Reflect.construct(target, args, newTarget === Wrapped ? target : newTarget);
                try { watch(pc); } catch (_) {}
                return pc;
            }
        });
        try {
            window.RTCPeerConnection = Wrapped;
            if (window.webkitRTCPeerConnection === NativePC) window.webkitRTCPeerConnection = Wrapped;
        } catch (_) {}
    }

    // 当前通话：最近建立、仍在连接、且有正在接收的音轨的连接
    function findCall() {
        const list = [...peers].reverse();
        for (const pc of list) {
            if (pc.connectionState === 'closed' || pc.signalingState === 'closed') { peers.delete(pc); continue; }
            let remote = null, local = null;
            try { remote = pc.getReceivers().map(r => r.track).find(t => t && t.kind === 'audio' && t.readyState === 'live') || null; } catch (_) {}
            try { local = pc.getSenders().map(s => s.track).find(t => t && t.kind === 'audio' && t.readyState === 'live') || null; } catch (_) {}
            if (remote) return {pc, remote, local};
        }
        return null;
    }

    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('lingowa-call-bridge-v1') : null;
    let active = null;              // 本窗口正在运行的识别 {id, engine, pc, relay}
    const relays = new Set();       // 本窗口负责转发给字幕面板的会话 id

    const toPanel = (id, event) => window.postMessage({__wat:'bridge-event', id, event}, location.origin);
    function deliver(id, event) {
        if (relays.has(id)) toPanel(id, event);
        else channel?.postMessage({kind:'event', id, event});
    }

    function stopActive(reason) {
        if (!active) return;
        const a = active; active = null;
        try { a.engine.stop(); } catch (_) {}
        clearInterval(a.watch);
        if (reason) deliver(a.id, {type: reason});
    }

    function startHere(cmd) {
        const call = findCall();
        if (!call || !window.__watCaptionEngine) return false;
        stopActive();
        const id = cmd.id;
        const engine = window.__watCaptionEngine.create({
            remoteTrack: call.remote, micTrack: cmd.mode === 'both' ? call.local : null,
            mine: cmd.mine, theirs: cmd.theirs, mode: cmd.mode,
            on: event => {
                if (event.type === 'fatal' && active?.id === id) { clearInterval(active.watch); active = null; }
                deliver(id, event);
            }
        });
        active = {id, engine, pc: call.pc};
        // 通话挂断：连接关闭或客户音轨结束
        active.watch = setInterval(() => {
            if (!active || active.id !== id) return;
            const st = call.pc.connectionState;
            if (st === 'closed' || st === 'failed' || call.remote.readyState !== 'live') stopActive('ended');
        }, 1000);
        deliver(id, {type:'started', source:'call', mode: engine.mode, micAvailable: Boolean(call.local)});
        return true;
    }

    // 来自本窗口字幕面板（经 content.js 转发）的指令
    window.addEventListener('message', event => {
        if (event.source !== window || event.data?.__wat !== 'bridge-cmd') return;
        const cmd = event.data.cmd || {};
        if (cmd.action === 'start' && cmd.id) {
            relays.add(cmd.id);
            if (startHere(cmd)) return;
            if (!channel) return toPanel(cmd.id, {type:'unavailable', reason:'no-call'});
            // 询问同源的其他窗口/框架是否有通话
            let claimed = false;
            const onClaim = e => { if (e.data?.kind === 'claimed' && e.data.id === cmd.id) claimed = true; };
            channel.addEventListener('message', onClaim);
            channel.postMessage({kind:'start', cmd});
            setTimeout(() => {
                channel.removeEventListener('message', onClaim);
                if (!claimed) { relays.delete(cmd.id); toPanel(cmd.id, {type:'unavailable', reason:'no-call'}); }
            }, 700);
        } else if (cmd.action === 'stop' && cmd.id) {
            if (active?.id === cmd.id) stopActive();
            else channel?.postMessage({kind:'stop', id: cmd.id});
            relays.delete(cmd.id);
        }
    });

    channel?.addEventListener('message', event => {
        const msg = event.data || {};
        if (msg.kind === 'start' && msg.cmd && !relays.has(msg.cmd.id)) {
            if (findCall() && startHere(msg.cmd)) channel.postMessage({kind:'claimed', id: msg.cmd.id});
        } else if (msg.kind === 'stop') {
            if (active?.id === msg.id) stopActive();
        } else if (msg.kind === 'event' && relays.has(msg.id)) {
            toPanel(msg.id, msg.event);
            if (msg.event?.type === 'ended' || msg.event?.type === 'fatal') relays.delete(msg.id);
        }
    });

    window.addEventListener('pagehide', () => stopActive('ended'));
})();
