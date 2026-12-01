/* LingoWA 通话字幕识别引擎（与界面无关）
 * 供两处使用：字幕面板（共享标签页方式）与 WhatsApp 页面内的通话声音桥接。
 * Chrome 同一时间只能让一个语音识别会话收音，所以只用一个识别器：
 * remote = 客户，local = 我；双向模式按音量轮流，客户说话优先。
 * 事件：status / interim / final / level / notice / fatal / silent。 */
(function (root) {
    'use strict';
    if (root.__watCaptionEngine) return;
    const FATAL = {
        'not-allowed':'没有获得语音识别权限',
        'service-not-allowed':'浏览器语音识别服务不可用（需要能访问 Google 语音服务的网络）',
        'audio-capture':'无法读取通话音频',
        'language-not-supported':'当前识别语言不受支持，请换一种语言'
    };
    const NAME = {remote:'客户', local:'我'};

    function meter(ctx, track) {
        const source = ctx.createMediaStreamSource(new MediaStream([track]));
        const analyser = ctx.createAnalyser(); analyser.fftSize = 1024; source.connect(analyser);
        const buffer = new Float32Array(analyser.fftSize);
        return () => { analyser.getFloatTimeDomainData(buffer); let sum = 0; for (const v of buffer) sum += v * v; return Math.sqrt(sum / buffer.length); };
    }

    function create(opts) {
        const emit = event => { try { opts.on(event); } catch (_) {} };
        const s = {cancelled:false, timers:[], rec:null, side:null, wantSide:null, switching:false, quickFails:0,
            mode: opts.mode === 'both' && opts.micTrack ? 'both' : 'remote', vad:null, audio:null};
        const tracks = {remote: opts.remoteTrack, local: opts.micTrack};
        const lang = {remote: opts.theirs, local: opts.mine};

        function release() {
            s.cancelled = true;
            s.timers.forEach(clearTimeout);
            if (s.vad) clearInterval(s.vad);
            if (s.rec) { s.rec.onend = null; s.rec.onerror = null; try { s.rec.abort(); } catch (_) {} }
            try { s.audio?.close?.().catch?.(() => {}); } catch (_) {}
        }
        function fatal(text) { if (s.cancelled) return; release(); emit({type:'fatal', text}); }

        function listen(side) {
            if (s.cancelled) return;
            const track = tracks[side];
            if (!track || track.readyState !== 'live') return fatal(side === 'remote' ? '通话音频已断开（通话可能已结束）。' : '我的麦克风音频已断开。');
            if (s.rec) { const old = s.rec; old.onend = null; old.onerror = null; try { old.abort(); } catch (_) {} }   // 防止残留识别器
            const Recognition = root.SpeechRecognition || root.webkitSpeechRecognition;
            const r = new Recognition();
            s.rec = r; s.side = side;
            r.lang = lang[side]; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
            const startedAt = Date.now(); let gotResult = false;
            r.onstart = () => { if (!s.cancelled) emit({type:'status', side, text: s.mode === 'both' ? '正在识别 · ' + NAME[side] + '在说' : '正在识别客户'}); };
            r.onresult = event => {
                if (s.cancelled) return;
                gotResult = true; s.quickFails = 0;
                let interim = '';
                for (let i = event.resultIndex; i < event.results.length; i++) {
                    const result = event.results[i];
                    if (result.isFinal) emit({type:'final', side, text: result[0].transcript});
                    else interim += result[0].transcript;
                }
                emit({type:'interim', side, text: interim});
            };
            r.onerror = event => {
                if (s.cancelled) return;
                if (FATAL[event.error]) return fatal(NAME[side] + '这一路识别失败：' + FATAL[event.error] + '。');
                if (event.error === 'network') emit({type:'notice', text:'语音识别服务网络不稳定，正在自动重试…'});
                // no-speech / aborted / network：由 onend 自动续上
            };
            r.onend = () => {
                if (s.cancelled || s.rec !== r || r.__ended) return;
                r.__ended = true;
                emit({type:'interim', side, text:''});
                const quick = !gotResult && Date.now() - startedAt < 1500;
                s.quickFails = quick ? s.quickFails + 1 : 0;
                if (s.quickFails >= 6) return fatal('语音识别连续启动失败，请检查网络能否访问 Google 语音服务后重试。');
                const next = s.wantSide || side; s.wantSide = null; s.switching = false;
                s.rec = null; s.side = next;          // 空档期内不再对旧识别器做切换
                s.timers.push(setTimeout(() => listen(next), quick ? 600 * s.quickFails : 120));
            };
            try { r.start(track); } catch (error) { fatal('无法识别指定音轨：' + error.message); }
        }

        function switchTo(side) {
            if (s.cancelled || s.side === side || s.switching || !s.rec || !tracks[side]) return;
            s.wantSide = side; s.switching = true;
            try { s.rec.stop(); } catch (_) { s.switching = false; }   // stop() 先交付已说完的句子，再触发 onend
        }

        function startVad() {
            const AC = root.AudioContext || root.webkitAudioContext;
            if (!AC || typeof root.MediaStream === 'undefined') return false;
            const ctx = new AC(); s.audio = ctx;
            const level = {remote: meter(ctx, tracks.remote)};
            if (tracks.local) level.local = meter(ctx, tracks.local);
            const floor = {remote:0.004, local:0.004}, loud = {remote:0, local:0}, quiet = {remote:0, local:0};
            let heardRemote = false, tick = 0; const begun = Date.now();
            s.vad = setInterval(() => {
                if (s.cancelled) return;
                const values = {};
                for (const side of Object.keys(level)) {
                    const v = level[side](); values[side] = v;
                    const speaking = v > Math.max(0.012, floor[side] * 3);
                    if (!speaking) floor[side] = floor[side] * 0.97 + v * 0.03;
                    loud[side] = speaking ? loud[side] + 100 : 0;
                    quiet[side] = speaking ? 0 : quiet[side] + 100;
                    if (side === 'remote' && v > 0.003) heardRemote = true;
                }
                if (++tick % 2 === 0) emit({type:'level', values});
                if (!heardRemote && !s.warnedSilent && Date.now() - begun > 20000) { s.warnedSilent = true; emit({type:'silent'}); }
                if (s.mode !== 'both') return;
                if (s.side === 'local' && loud.remote >= 200) switchTo('remote');                       // 客户开口立即让给客户
                else if (s.side === 'remote' && loud.local >= 300 && quiet.remote >= 1000) switchTo('local');
            }, 100);
            return true;
        }

        let vad = false;
        try { vad = startVad(); } catch (_) { vad = false; }
        if (s.mode === 'both' && !vad) { s.mode = 'remote'; emit({type:'notice', text:'当前环境无法检测音量，已改为只识别客户。'}); }
        emit({type:'mode', mode: s.mode});
        listen('remote');
        return {
            stop: release,
            switchTo,
            get mode() { return s.mode; },
            get side() { return s.side; },
            get cancelled() { return s.cancelled; }
        };
    }

    Object.defineProperty(root, '__watCaptionEngine', {value:{create}, configurable:false, enumerable:false, writable:false});
})(typeof window !== 'undefined' ? window : globalThis);
