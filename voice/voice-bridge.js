/* LingoWA 语音消息桥接（运行在 WhatsApp 页面主环境，document_start）
 * 1. 非侵入式记录 WhatsApp Web 解密后创建的语音 Blob URL；
 * 2. 拦截主动触发的静默捕获（arm-capture）与解码缓冲，转为 16kHz 单声道 WAV；
 * 3. 用户手动播放语音时仅透传 blobUrl 事件，不阻断也不静音正常播放；
 * 4. 可选调用 Chrome 内置 SpeechRecognition 对解码后的音轨做本地离线/浏览器识别。 */
(function () {
    'use strict';
    if (window.__watVoiceBridge) return;
    Object.defineProperty(window, '__watVoiceBridge', { value: true, enumerable: false });

    const MAX_BLOB_ENTRIES = 60;
    const blobMap = new Map();
    let pendingCapture = null;

    function postVoiceEvent(payload, transferList) {
        try {
            window.postMessage({ __wat: 'voice-event', ...payload }, location.origin, transferList || []);
        } catch (_) {}
    }

    function rememberBlob(url, blob) {
        if (!url || !blob) return;
        if (blobMap.has(url)) blobMap.delete(url);
        blobMap.set(url, { blob, createdAt: Date.now() });
        while (blobMap.size > MAX_BLOB_ENTRIES) {
            const oldestKey = blobMap.keys().next().value;
            if (!oldestKey) break;
            blobMap.delete(oldestKey);
        }
    }

    function isCandidateAudioBlob(obj) {
        if (!(obj instanceof Blob)) return false;
        const type = String(obj.type || '').toLowerCase();
        if (type.startsWith('audio/') || type.includes('ogg') || type.includes('opus')) return true;
        if ((!type || type === 'application/octet-stream') && obj.size > 512 && obj.size < 25 * 1024 * 1024) {
            return true;
        }
        return false;
    }

    // ─── Hook 1: URL.createObjectURL ───────────────────────────────────
    const NativeCreateObjectURL = URL.createObjectURL;
    if (typeof NativeCreateObjectURL === 'function') {
        URL.createObjectURL = function (obj) {
            const url = NativeCreateObjectURL.apply(this, arguments);
            try {
                if (url && isCandidateAudioBlob(obj)) {
                    rememberBlob(url, obj);
                }
            } catch (_) {}
            return url;
        };
    }

    // ─── WAV 编码工具（16kHz 16-bit PCM 单声道）──────────────────────────
    function encodePcmWav(floatSamples, sampleRate) {
        const numSamples = floatSamples.length;
        const dataSize = numSamples * 2;
        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);

        const writeAscii = (offset, str) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset + i, str.charCodeAt(i));
            }
        };

        writeAscii(0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        writeAscii(8, 'WAVE');
        writeAscii(12, 'fmt ');
        view.setUint32(16, 16, true);           // PCM chunk size
        view.setUint16(20, 1, true);            // PCM format
        view.setUint16(22, 1, true);            // Mono
        view.setUint32(24, sampleRate, true);   // Sample rate
        view.setUint32(28, sampleRate * 2, true); // Byte rate
        view.setUint16(32, 2, true);            // Block align
        view.setUint16(34, 16, true);           // Bits per sample
        writeAscii(36, 'data');
        view.setUint32(40, dataSize, true);

        let offset = 44;
        for (let i = 0; i < numSamples; i++) {
            const s = Math.max(-1, Math.min(1, floatSamples[i]));
            view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
            offset += 2;
        }
        return buffer;
    }

    async function blobOrBufferToWav(input, fallbackMime = 'audio/ogg') {
        const rawBuffer = input instanceof Blob ? await input.arrayBuffer() : input.slice(0);
        const AC = window.AudioContext || window.webkitAudioContext;
        const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;

        if (!AC || !OAC) {
            return { buffer: rawBuffer, mimeType: fallbackMime, filename: 'voice.ogg', durationSec: 0 };
        }

        let ctx = null;
        try {
            ctx = new AC();
            const decoded = await ctx.decodeAudioData(rawBuffer.slice(0));
            const durationSec = Number(decoded.duration || 0);
            if (!durationSec || durationSec > 240) {
                return { buffer: rawBuffer, mimeType: fallbackMime, filename: 'voice.ogg', durationSec };
            }

            const targetRate = 16000;
            const frameCount = Math.max(1, Math.ceil(durationSec * targetRate));
            const offline = new OAC(1, frameCount, targetRate);
            const src = offline.createBufferSource();
            src.buffer = decoded;
            src.connect(offline.destination);
            src.start(0);
            const rendered = await offline.startRendering();
            const wavBuffer = encodePcmWav(rendered.getChannelData(0), targetRate);
            return { buffer: wavBuffer, mimeType: 'audio/wav', filename: 'voice.wav', durationSec };
        } catch (_) {
            return { buffer: rawBuffer, mimeType: fallbackMime, filename: 'voice.ogg', durationSec: 0 };
        } finally {
            try { ctx?.close?.().catch?.(() => {}); } catch (_) {}
        }
    }

    async function resolveAudioBlobByUrl(src) {
        if (!src) return null;
        const entry = blobMap.get(src);
        if (entry?.blob) return entry.blob;
        if (src.startsWith('blob:') || src.startsWith(location.origin + '/')) {
            try {
                const resp = await fetch(src);
                if (resp.ok) {
                    const blob = await resp.blob();
                    rememberBlob(src, blob);
                    return blob;
                }
            } catch (_) {}
        }
        return null;
    }

    function clearPendingCapture() {
        if (!pendingCapture) return null;
        const cap = pendingCapture;
        pendingCapture = null;
        if (cap.timer) clearTimeout(cap.timer);
        return cap;
    }

    async function fulfillCaptureWithInput(cap, input, blobUrl, fallbackMime) {
        if (!cap || cap.fulfilled) return;
        cap.fulfilled = true;
        try {
            const encoded = await blobOrBufferToWav(input, fallbackMime || 'audio/ogg');
            postVoiceEvent({
                type: 'captured',
                reqId: cap.reqId,
                buffer: encoded.buffer,
                mimeType: encoded.mimeType,
                filename: encoded.filename,
                durationSec: encoded.durationSec,
                blobUrl: blobUrl || ''
            }, [encoded.buffer]);
        } catch (err) {
            postVoiceEvent({
                type: 'capture-error',
                reqId: cap.reqId,
                error: err?.message || '语音数据转换失败'
            });
        }
    }

    // ─── Hook 2: HTMLMediaElement.prototype.play ──────────────────────
    const nativePlay = HTMLMediaElement.prototype.play;
    if (typeof nativePlay === 'function') {
        HTMLMediaElement.prototype.play = function () {
            const media = this;
            const src = media.currentSrc || media.getAttribute('src') || media.src || '';
            const isSameOriginAudio = media.tagName === 'AUDIO' && src.startsWith(location.origin + '/');
            const isAudioLike = media.tagName === 'AUDIO' || (media.tagName !== 'VIDEO' && src.startsWith('blob:'));

            if (isAudioLike && src && pendingCapture && !pendingCapture.fulfilled) {
                const cap = clearPendingCapture();
                const prevMuted = media.muted;
                media.muted = true;

                let playResult;
                try {
                    playResult = nativePlay.apply(media, arguments);
                } catch (err) {
                    media.muted = prevMuted;
                    postVoiceEvent({ type: 'capture-error', reqId: cap.reqId, error: err?.message || '播放触发失败' });
                    throw err;
                }

                const stopSilentPlay = () => {
                    try {
                        media.pause();
                        media.currentTime = 0;
                    } catch (_) {}
                    media.muted = prevMuted;
                };

                if (playResult && typeof playResult.then === 'function') {
                    playResult.then(stopSilentPlay, stopSilentPlay);
                } else {
                    setTimeout(stopSilentPlay, 0);
                }

                resolveAudioBlobByUrl(src).then(blob => {
                    if (blob) {
                        return fulfillCaptureWithInput(cap, blob, src, blob.type || 'audio/ogg');
                    }
                    postVoiceEvent({ type: 'capture-error', reqId: cap.reqId, error: '未能读取语音音频流' });
                });

                return playResult;
            }

            if (isAudioLike && (src.startsWith('blob:') || isSameOriginAudio)) {
                // 用户手动点击播放：先缓存 blob 并通知 content.js，不干扰正常播放。
                resolveAudioBlobByUrl(src).then(blob => {
                    if (blob) {
                        postVoiceEvent({ type: 'audio-played', blobUrl: src });
                    }
                });
            }

            return nativePlay.apply(media, arguments);
        };
    }

    // ─── Hook 3: AudioContext.prototype.decodeAudioData ───────────────
    function wrapDecodeAudioData(Proto) {
        if (!Proto || typeof Proto.decodeAudioData !== 'function') return;
        const nativeDecode = Proto.decodeAudioData;
        Proto.decodeAudioData = function (audioData) {
            let cloned = null;
            try {
                if (pendingCapture && !pendingCapture.fulfilled && audioData instanceof ArrayBuffer && audioData.byteLength > 1024) {
                    cloned = audioData.slice(0);
                }
            } catch (_) {}

            if (cloned && pendingCapture && !pendingCapture.fulfilled) {
                const cap = clearPendingCapture();
                fulfillCaptureWithInput(cap, cloned, '', 'audio/ogg');
            }

            return nativeDecode.apply(this, arguments);
        };
    }

    if (typeof window.AudioContext === 'function') {
        wrapDecodeAudioData(window.AudioContext.prototype);
    }
    if (typeof window.webkitAudioContext === 'function' && window.webkitAudioContext !== window.AudioContext) {
        wrapDecodeAudioData(window.webkitAudioContext.prototype);
    }

    // ─── 浏览器内置识别（Chrome 135+ SpeechRecognition.start(track)）──
    async function runBrowserTranscribe(cmd) {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!Recognition || !AC) {
            postVoiceEvent({
                type: 'browser-error',
                reqId: cmd.reqId,
                error: 'NO_SPEECH_API'
            });
            return;
        }

        let rawBuffer = cmd.buffer || null;
        if (!rawBuffer && cmd.blobUrl) {
            const blob = await resolveAudioBlobByUrl(cmd.blobUrl);
            if (blob) rawBuffer = await blob.arrayBuffer();
        }
        if (!rawBuffer) {
            postVoiceEvent({ type: 'browser-error', reqId: cmd.reqId, error: '未获取到音频数据' });
            return;
        }

        let ctx = null;
        let rec = null;
        let finished = false;
        let finalParts = [];
        let lastInterim = '';

        const finish = (ok, payload) => {
            if (finished) return;
            finished = true;
            try { rec?.stop?.(); } catch (_) {}
            try { ctx?.close?.().catch?.(() => {}); } catch (_) {}
            if (ok) {
                postVoiceEvent({ type: 'browser-transcribed', reqId: cmd.reqId, text: payload });
            } else {
                postVoiceEvent({ type: 'browser-error', reqId: cmd.reqId, error: payload });
            }
        };

        try {
            ctx = new AC();
            const audioBuffer = await ctx.decodeAudioData(rawBuffer.slice(0));
            const dest = ctx.createMediaStreamDestination();
            const track = dest.stream.getAudioTracks()[0];
            if (!track) throw new Error('无法创建音频识别轨道');

            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(dest);

            rec = new Recognition();
            rec.lang = cmd.lang || 'en-US';
            rec.continuous = true;
            rec.interimResults = true;
            rec.maxAlternatives = 1;

            rec.onresult = (ev) => {
                let interim = '';
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                    const r = ev.results[i];
                    if (r.isFinal) {
                        const seg = String(r[0]?.transcript || '').trim();
                        if (seg) finalParts.push(seg);
                    } else {
                        interim += String(r[0]?.transcript || '');
                    }
                }
                if (interim.trim()) lastInterim = interim.trim();
            };

            rec.onerror = (ev) => {
                if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed' || ev.error === 'language-not-supported') {
                    finish(false, '浏览器语音识别不可用（' + ev.error + '）');
                }
            };

            rec.onend = () => {
                const text = (finalParts.join(' ').trim() || lastInterim).trim();
                finish(true, text);
            };

            try {
                rec.start(track);
            } catch (_) {
                finish(false, 'NO_SPEECH_API');
                return;
            }

            source.onended = () => {
                setTimeout(() => {
                    try { rec.stop(); } catch (_) {
                        const text = (finalParts.join(' ').trim() || lastInterim).trim();
                        finish(true, text);
                    }
                }, 600);
            };
            source.start(0);

            const maxMs = Math.min(180000, Math.max(8000, Math.ceil((audioBuffer.duration || 10) * 1000) + 6000));
            setTimeout(() => {
                const text = (finalParts.join(' ').trim() || lastInterim).trim();
                finish(true, text);
            }, maxMs);
        } catch (err) {
            finish(false, err?.message || '浏览器语音识别失败');
        }
    }

    // ─── 来自 content.js 的指令监听 ───────────────────────────────────
    window.addEventListener('message', (event) => {
        if (event.source !== window || event.data?.__wat !== 'voice-cmd') return;
        const cmd = event.data.cmd || {};

        if (cmd.action === 'arm-capture' && cmd.reqId) {
            clearPendingCapture();
            const cap = {
                reqId: cmd.reqId,
                fulfilled: false,
                timer: setTimeout(() => {
                    if (pendingCapture && pendingCapture.reqId === cmd.reqId) {
                        pendingCapture = null;
                        postVoiceEvent({ type: 'capture-timeout', reqId: cmd.reqId });
                    }
                }, cmd.timeoutMs || 12000)
            };
            pendingCapture = cap;
        } else if (cmd.action === 'cancel-capture') {
            if (!cmd.reqId || pendingCapture?.reqId === cmd.reqId) {
                clearPendingCapture();
            }
        } else if (cmd.action === 'get-blob' && cmd.reqId && cmd.blobUrl) {
            resolveAudioBlobByUrl(cmd.blobUrl).then(blob => {
                if (!blob) {
                    postVoiceEvent({ type: 'capture-error', reqId: cmd.reqId, error: '未找到语音缓存，请点击重试' });
                    return;
                }
                return blobOrBufferToWav(blob, blob.type || 'audio/ogg').then(encoded => {
                    postVoiceEvent({
                        type: 'captured',
                        reqId: cmd.reqId,
                        buffer: encoded.buffer,
                        mimeType: encoded.mimeType,
                        filename: encoded.filename,
                        durationSec: encoded.durationSec,
                        blobUrl: cmd.blobUrl
                    }, [encoded.buffer]);
                });
            }).catch(err => {
                postVoiceEvent({ type: 'capture-error', reqId: cmd.reqId, error: err?.message || '读取语音失败' });
            });
        } else if (cmd.action === 'browser-transcribe' && cmd.reqId) {
            runBrowserTranscribe(cmd);
        }
    });
})();
