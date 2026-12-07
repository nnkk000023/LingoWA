/**
 * background.js
 * Service Worker：处理来自 content.js 的翻译与语音识别请求
 * 翻译引擎：DeepSeek AI（直连官方接口）、Google、DeepL、Bing、Yandex
 */

// ═══ DeepSeek 直连（本地密钥）═══
// 使用用户自己的 API Key 直接调用 DeepSeek 官方接口。
// 密钥只写入 chrome.storage.local（本机磁盘，不参与 Chrome 账号同步），
// 不会下发给 WhatsApp 页面的内容脚本。
const DEEPSEEK_API_URL = 'https://api.deepseek.com/chat/completions';
const DEEPSEEK_MODELS = ['deepseek-chat', 'deepseek-reasoner'];
const DEEPSEEK_DEFAULT_MODEL = 'deepseek-chat';
const SUPPORTED_TAB_URLS = ['https://web.whatsapp.com/*', 'https://web.telegram.org/*'];
function isSupportedPageUrl(url) {
    return Boolean(url && (url.startsWith('https://web.whatsapp.com/') || url.startsWith('https://web.telegram.org/')));
}

// 三路有限并发：发送和字幕优先，历史消息后处理；仅遇到真实 429 时退避。
let managedQueue = [];
let managedActive = 0;
let managedCooldownUntil = 0;
let managedWakeTimer = null;
function enqueueManagedTranslation(task, options = {}) {
    if (managedQueue.length + managedActive >= 12) return Promise.reject(new Error('翻译队列已满，请稍后再试'));
    return new Promise((resolve, reject) => {
        managedQueue.push({task,resolve,reject,priority:options.priority === 'interactive' ? 1 : 0,queuedAt:Date.now(),maxQueueMs:options.maxQueueMs || 120000,retries:0});
        managedQueue.sort((a,b) => b.priority - a.priority || a.queuedAt - b.queuedAt);
        pumpManagedTranslations();
    });
}
function pumpManagedTranslations() {
    if (!managedQueue.length) return;
    const now = Date.now();
    managedQueue = managedQueue.filter(job => {
        if (now - job.queuedAt <= job.maxQueueMs) return true;
        job.reject(new Error('翻译排队时间过长，请重新翻译')); return false;
    });
    if (managedCooldownUntil > now) {
        if (!managedWakeTimer) managedWakeTimer = setTimeout(() => { managedWakeTimer = null; pumpManagedTranslations(); }, managedCooldownUntil - now);
        return;
    }
    while (managedActive < 3 && managedQueue.length) {
        const job = managedQueue.shift(); managedActive++;
        const started = Date.now();
        Promise.resolve().then(job.task).then(job.resolve).catch(error => {
            if (error.status === 429) {
                managedCooldownUntil = Math.max(managedCooldownUntil, Date.now() + Math.max(20000, error.retryAfterMs || 0));
                if (job.retries++ === 0) { managedQueue.push(job); managedQueue.sort((a,b) => b.priority - a.priority || a.queuedAt - b.queuedAt); return; }
            }
            job.reject(error);
        }).finally(() => {
            managedActive--;
            // 只记录性能，不记录聊天内容、令牌或账号信息。
            console.info('[LingoWA] 翻译耗时', {queueMs:started-job.queuedAt,requestMs:Date.now()-started});
            pumpManagedTranslations();
        });
    }
}

// ═══ Storage helpers ═══

function getLocalStorage(keys) {
    return new Promise(resolve => chrome.storage.local.get(keys, resolve));
}

function setLocalStorage(values) {
    return new Promise(resolve => chrome.storage.local.set(values, resolve));
}

function removeLocalStorage(keys) {
    return new Promise(resolve => chrome.storage.local.remove(keys, resolve));
}

// ═══ DeepSeek 本地密钥 ═══
// 只读写 local 区；绝不用 storage.sync（同步区会跟随 Chrome 账号上传到云端）。
async function getDeepSeekConfig() {
    const data = await getLocalStorage(['deepseekApiKey', 'deepseekModel']);
    const apiKey = String(data.deepseekApiKey || '').trim();
    const model = DEEPSEEK_MODELS.includes(data.deepseekModel) ? data.deepseekModel : DEEPSEEK_DEFAULT_MODEL;
    return { apiKey, model };
}

function maskApiKey(apiKey) {
    const key = String(apiKey || '');
    if (key.length <= 8) return key ? 'sk-****' : '';
    return key.slice(0, 5) + '****' + key.slice(-4);
}

async function saveDeepSeekConfig(apiKey, model) {
    // apiKey 未提供 = 只更新模型；提供空串 = 删除密钥。
    const provided = apiKey !== undefined && apiKey !== null;
    const key = provided ? String(apiKey).trim() : null;
    if (provided && key && !/^[\x21-\x7e]{10,200}$/.test(key)) {
        throw new Error('API Key 格式不正确：应为 sk- 开头的 ASCII 字符串，且不含空格');
    }
    const current = await getDeepSeekConfig();
    const nextModel = DEEPSEEK_MODELS.includes(model) ? model : current.model;
    if (provided && !key) await removeLocalStorage(['deepseekApiKey']);
    await setLocalStorage({ deepseekModel: nextModel, ...(provided && key ? { deepseekApiKey: key } : {}) });
    const storedKey = provided ? key : current.apiKey;
    return { hasKey: Boolean(storedKey), model: nextModel, masked: maskApiKey(storedKey) };
}

// ═══ 语音转文字（STT）本地配置与直连服务 ═══
const STT_PROVIDERS = {
    groq: {
        url: 'https://api.groq.com/openai/v1/audio/transcriptions',
        defaultModel: 'whisper-large-v3-turbo'
    },
    siliconflow: {
        url: 'https://api.siliconflow.cn/v1/audio/transcriptions',
        defaultModel: 'FunAudioLLM/SenseVoiceSmall'
    },
    openai: {
        url: 'https://api.openai.com/v1/audio/transcriptions',
        defaultModel: 'whisper-1'
    },
    custom: {
        url: '',
        defaultModel: 'whisper-1'
    },
    browser: {
        url: '',
        defaultModel: ''
    }
};
const STT_DEFAULT_PROVIDER = 'groq';

async function getSttConfig() {
    const data = await getLocalStorage(['sttProvider', 'sttApiKey', 'sttModel', 'sttApiUrl']);
    const provider = STT_PROVIDERS[data.sttProvider] ? data.sttProvider : STT_DEFAULT_PROVIDER;
    const preset = STT_PROVIDERS[provider];
    const apiKey = String(data.sttApiKey || '').trim();
    const model = String(data.sttModel || '').trim() || preset.defaultModel;
    const apiUrl = provider === 'custom'
        ? String(data.sttApiUrl || '').trim()
        : preset.url;
    return { provider, apiKey, model, apiUrl };
}

async function saveSttConfig({ provider, apiKey, model, apiUrl } = {}) {
    const current = await getSttConfig();
    const nextProvider = STT_PROVIDERS[provider] ? provider : current.provider;
    const preset = STT_PROVIDERS[nextProvider];

    const keyProvided = apiKey !== undefined && apiKey !== null;
    const trimmedKey = keyProvided ? String(apiKey).trim() : null;
    if (keyProvided && trimmedKey && !/^[\x21-\x7e]{6,300}$/.test(trimmedKey)) {
        throw new Error('语音识别 API Key 格式不正确：应为不含空格的 ASCII 字符串');
    }

    const nextModel = model !== undefined && model !== null
        ? (String(model).trim() || preset.defaultModel)
        : (provider && provider !== current.provider ? preset.defaultModel : current.model);

    let nextApiUrl = current.apiUrl;
    if (nextProvider === 'custom') {
        if (apiUrl !== undefined && apiUrl !== null) {
            const candidate = String(apiUrl).trim();
            if (candidate && !/^https?:\/\/.+/i.test(candidate)) {
                throw new Error('自定义接口地址必须以 http:// 或 https:// 开头');
            }
            nextApiUrl = candidate;
        }
    } else {
        nextApiUrl = preset.url;
    }

    const toStore = { sttProvider: nextProvider, sttModel: nextModel };
    if (nextProvider === 'custom') toStore.sttApiUrl = nextApiUrl;
    if (keyProvided && !trimmedKey) {
        await removeLocalStorage(['sttApiKey']);
    } else if (keyProvided && trimmedKey) {
        toStore.sttApiKey = trimmedKey;
    }
    await setLocalStorage(toStore);

    const storedKey = keyProvided ? trimmedKey : current.apiKey;
    return {
        provider: nextProvider,
        model: nextModel,
        apiUrl: nextApiUrl,
        hasKey: Boolean(storedKey),
        masked: maskApiKey(storedKey)
    };
}

function base64ToUint8Array(base64) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

function createSilentTestWavBytes() {
    const sampleRate = 16000;
    const numSamples = 8000; // 0.5 秒静音 WAV
    const dataSize = numSamples * 2;
    const buf = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buf);
    const writeAscii = (offset, str) => {
        for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };
    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeAscii(36, 'data');
    view.setUint32(40, dataSize, true);
    return new Uint8Array(buf);
}

function sttErrorMessage(status, detail) {
    const hint = {
        400: '语音识别请求参数错误',
        401: '语音识别 API Key 无效或已失效，请在设置页检查',
        402: '语音识别账户余额不足',
        403: '无权访问该语音识别接口或模型',
        404: '语音识别接口地址不存在（404）',
        413: '语音文件过大，超出接口限制',
        429: '语音识别请求过于频繁，请稍后重试',
        500: '语音识别服务端错误，请稍后重试',
        503: '语音识别服务繁忙，请稍后重试'
    }[status] || ('语音识别失败（HTTP ' + status + '）');
    const text = typeof detail === 'string' ? detail.trim() : '';
    return text ? hint + '：' + text.slice(0, 200) : hint;
}

async function transcribeAudioBytes(bytes, mimeType = 'audio/wav', filename = 'voice.wav', language = '', overrideConfig = null) {
    const stored = await getSttConfig();
    const cfg = {
        provider: overrideConfig?.provider && STT_PROVIDERS[overrideConfig.provider] ? overrideConfig.provider : stored.provider,
        apiKey: String(overrideConfig?.apiKey || stored.apiKey || '').trim(),
        model: String(overrideConfig?.model || stored.model || '').trim(),
        apiUrl: String(overrideConfig?.apiUrl || stored.apiUrl || '').trim()
    };
    const preset = STT_PROVIDERS[cfg.provider] || STT_PROVIDERS[STT_DEFAULT_PROVIDER];
    const endpoint = cfg.provider === 'custom' ? cfg.apiUrl : preset.url;
    const model = cfg.model || preset.defaultModel;

    if (cfg.provider === 'browser') {
        throw new Error('当前语音识别模式为浏览器内置识别，请改用 API 服务或由页面直接识别');
    }
    if (!endpoint) {
        throw new Error('请先在设置页填写语音识别接口地址 (URL)');
    }
    if (!cfg.apiKey) {
        throw new Error('未配置语音识别 API Key：请在扩展设置页填写（推荐 Groq 或硅基流动）');
    }

    const form = new FormData();
    const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
    form.append('file', blob, filename || 'voice.wav');
    if (model) form.append('model', model);
    if (language && language !== 'auto' && /^[a-z]{2}$/i.test(language)) {
        form.append('language', language.toLowerCase());
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    let resp;
    let respText = '';
    try {
        resp = await fetch(endpoint, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Authorization': 'Bearer ' + cfg.apiKey
            },
            body: form
        });
        respText = await resp.text();
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error('语音识别请求超时（60 秒），请稍后重试');
        }
        throw new Error('无法连接语音识别服务：' + (error.message || '网络错误'));
    } finally {
        clearTimeout(timer);
    }

    let data = {};
    try { data = respText ? JSON.parse(respText) : {}; } catch (_) { data = { text: respText }; }

    if (!resp.ok) {
        const detail = typeof data.error === 'string' ? data.error : (data.error?.message || data.message || '');
        throw new Error(sttErrorMessage(resp.status, detail));
    }

    const rawText = typeof data.text === 'string' ? data.text : (typeof data.result === 'string' ? data.result : '');
    const cleaned = rawText.replace(/<\|[^|]*\|>/g, '').trim();
    return { text: cleaned, provider: cfg.provider, model };
}

async function testSttConfig(request = {}) {
    const started = Date.now();
    const wavBytes = createSilentTestWavBytes();
    const res = await transcribeAudioBytes(wavBytes, 'audio/wav', 'test.wav', '', {
        provider: request.provider,
        apiKey: request.apiKey,
        model: request.model,
        apiUrl: request.apiUrl
    });
    return { ok: true, provider: res.provider, model: res.model, ms: Date.now() - started };
}

// ═══ Default settings ═══

const defaultSettings = {
    enabled: false,
    uiLang: "zh-CN",
    engine: "google",
    sourceLang: "auto",
    targetLang: "zh-CN",
    outboundLang: "en",
    autoTranslateOutbound: false,
    translateOwnMessages: false,
    autoTranscribeVoice: true,
    lazyTranslateViewport: true,
    contextAwareTranslation: true,
    deeplApiKey: "",
    showOriginal: true,
    showCountryBar: true,
    transColor: "#0f766e",
    transFontSize: 13.5,
    addTranslateButton: false,
    autoSendTranslation: true,
    // 精简静态提示词（约 35 tokens），配合固定系统前缀最大化命中 DeepSeek 缓存
    aiSystemPrompt: 'Translate into ${toCode}. Output ONLY the translation. Keep line breaks, names, numbers, URLs, and emoji. If already in ${toCode}, return unchanged.',
};

// ═══ Service Worker 内存 LRU 缓存、并发去重与 Token 统计 ═══
const SW_CACHE_MAX = 500;
const swTranslationCache = new Map();
const swInflightMap = new Map();

let tokenStatsState = null;
let tokenStatsFlushTimer = null;

async function ensureTokenStatsLoaded() {
    if (tokenStatsState) return tokenStatsState;
    const data = await getLocalStorage(['tokenStats']);
    const s = data.tokenStats || {};
    tokenStatsState = {
        apiCalls: Number(s.apiCalls || 0),
        cacheHits: Number(s.cacheHits || 0),
        promptTokens: Number(s.promptTokens || 0),
        cachedPromptTokens: Number(s.cachedPromptTokens || 0),
        completionTokens: Number(s.completionTokens || 0),
        updatedAt: Number(s.updatedAt || 0)
    };
    return tokenStatsState;
}

function scheduleTokenStatsFlush() {
    if (tokenStatsFlushTimer) return;
    tokenStatsFlushTimer = setTimeout(async () => {
        tokenStatsFlushTimer = null;
        if (tokenStatsState) {
            await setLocalStorage({ tokenStats: tokenStatsState });
        }
    }, 2000);
}

async function recordCacheHit() {
    const stats = await ensureTokenStatsLoaded();
    stats.cacheHits += 1;
    stats.updatedAt = Date.now();
    scheduleTokenStatsFlush();
}

async function recordApiUsage(usage) {
    const stats = await ensureTokenStatsLoaded();
    stats.apiCalls += 1;
    if (usage) {
        stats.promptTokens += Number(usage.prompt_tokens || 0);
        stats.cachedPromptTokens += Number(usage.prompt_cache_hit_tokens || 0);
        stats.completionTokens += Number(usage.completion_tokens || 0);
    }
    stats.updatedAt = Date.now();
    scheduleTokenStatsFlush();
}

function setSwCache(key, value) {
    if (!key || !value) return;
    if (swTranslationCache.has(key)) swTranslationCache.delete(key);
    swTranslationCache.set(key, value);
    while (swTranslationCache.size > SW_CACHE_MAX) {
        const oldest = swTranslationCache.keys().next().value;
        if (!oldest) break;
        swTranslationCache.delete(oldest);
    }
}

function getSwCache(key) {
    if (!swTranslationCache.has(key)) return null;
    const val = swTranslationCache.get(key);
    swTranslationCache.delete(key);
    swTranslationCache.set(key, val);
    return val;
}

chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
        chrome.storage.sync.get(['uiLang'], (stored) => {
            if (!stored.uiLang || stored.uiLang === 'auto') {
                chrome.storage.sync.set({ uiLang: 'zh-CN' });
            }
        });
    }
});

function getSettings() {
    return new Promise(resolve => {
        chrome.storage.sync.get(defaultSettings, stored => {
            // 密钥不放进 settings：该对象会通过 GET_SETTINGS 发给 WhatsApp 内容脚本。
            const { deeplApiKey, deepseekApiKey, sttApiKey, ...safe } = stored;
            resolve(safe);
        });
    });
}

// ═══ Message handlers ═══

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === "OPEN_CAPTIONS") {
        chrome.tabs.query({url: SUPPORTED_TAB_URLS}, tabs => {
            const tab = tabs.find(t => t.active) || tabs[0];
            if (!tab) { sendResponse({error:'请先打开 WhatsApp 或 Telegram 网页，并在通话页面启动字幕'}); return; }
            chrome.tabs.sendMessage(tab.id, {type:'SHOW_CALL_CAPTIONS'}, response => {
                const error = chrome.runtime.lastError;
                sendResponse(error ? {error:'请刷新 WhatsApp / Telegram 网页后重试'} : response);
                if (!error) chrome.tabs.update(tab.id, {active:true});
            });
        });
        return true;
    }
    if (request.type === "TRANSLATE") {
        handleTranslation(request)
            .then(result => sendResponse({ success: true, result }))
            .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
    }

    if (request.type === "GET_SETTINGS") {
        // 统一走 getSettings()：密钥字段不会随设置下发到网页。
        getSettings().then(sendResponse);
        return true;
    }
});

// Local key & translation bridge
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    const type = request.type;
    // ── 本地 DeepSeek 密钥 ──
    // 只接受插件自身页面（popup / 设置页）的请求，绝不响应 WhatsApp 网页内容脚本，
    // 以免密钥被注入到客户网页的环境里读取。
    if (['deepseek_key_status', 'deepseek_key_save', 'deepseek_key_clear', 'deepseek_key_test'].includes(type)) {
        if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ error: 'DeepSeek 密钥只能在插件设置页管理' });
            return false;
        }
        if (type === 'deepseek_key_status') {
            getDeepSeekConfig().then(cfg => sendResponse({
                hasKey: Boolean(cfg.apiKey), model: cfg.model, masked: maskApiKey(cfg.apiKey), apiUrl: DEEPSEEK_API_URL
            }));
            return true;
        }
        if (type === 'deepseek_key_save') {
            saveDeepSeekConfig(request.apiKey, request.model)
                .then(result => sendResponse({ ok: true, ...result }))
                .catch(error => sendResponse({ ok: false, error: error.message }));
            return true;
        }
        if (type === 'deepseek_key_clear') {
            removeLocalStorage(['deepseekApiKey']).then(async () => {
                const cfg = await getDeepSeekConfig();
                sendResponse({ ok: true, hasKey: false, model: cfg.model, masked: '' });
            });
            return true;
        }
        if (type === 'deepseek_key_test') {
            testDeepSeekKey(request)
                .then(result => sendResponse(result))
                .catch(error => sendResponse({ ok: false, error: error.message }));
            return true;
        }
    }
    // ── 本地语音识别（STT）密钥与配置 ──
    if (['stt_config_status', 'stt_config_save', 'stt_config_clear', 'stt_config_test'].includes(type)) {
        if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ error: '语音识别密钥只能在插件设置页管理' });
            return false;
        }
        if (type === 'stt_config_status') {
            getSttConfig().then(cfg => sendResponse({
                provider: cfg.provider,
                model: cfg.model,
                apiUrl: cfg.apiUrl,
                hasKey: Boolean(cfg.apiKey),
                masked: maskApiKey(cfg.apiKey)
            }));
            return true;
        }
        if (type === 'stt_config_save') {
            saveSttConfig(request)
                .then(result => sendResponse({ ok: true, ...result }))
                .catch(error => sendResponse({ ok: false, error: error.message }));
            return true;
        }
        if (type === 'stt_config_clear') {
            removeLocalStorage(['sttApiKey']).then(async () => {
                const cfg = await getSttConfig();
                sendResponse({
                    ok: true,
                    provider: cfg.provider,
                    model: cfg.model,
                    apiUrl: cfg.apiUrl,
                    hasKey: false,
                    masked: ''
                });
            });
            return true;
        }
        if (type === 'stt_config_test') {
            testSttConfig(request)
                .then(result => sendResponse(result))
                .catch(error => sendResponse({ ok: false, error: error.message }));
            return true;
        }
    }
    if (type === 'GET_STT_MODE') {
        getSttConfig().then(cfg => sendResponse({
            provider: cfg.provider,
            model: cfg.model,
            hasKey: Boolean(cfg.apiKey)
        }));
        return true;
    }
    if (type === 'TRANSCRIBE_AUDIO') {
        if (!isSupportedPageUrl(sender.url) && !sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ success: false, error: '非法来源请求' });
            return false;
        }
        try {
            const bytes = base64ToUint8Array(request.audioBase64);
            transcribeAudioBytes(bytes, request.mimeType || 'audio/wav', request.filename || 'voice.wav', request.language || '')
                .then(res => sendResponse({ success: true, text: res.text, provider: res.provider, model: res.model }))
                .catch(error => sendResponse({ success: false, error: error.message }));
        } catch (err) {
            sendResponse({ success: false, error: err?.message || '音频解码失败' });
        }
        return true;
    }
    if (type === 'get_token_stats') {
        if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ error: '仅限扩展页面访问' });
            return false;
        }
        ensureTokenStatsLoaded().then(stats => sendResponse({ ok: true, stats: { ...stats } }));
        return true;
    }
    if (type === 'reset_token_stats') {
        if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ error: '仅限扩展页面访问' });
            return false;
        }
        tokenStatsState = {
            apiCalls: 0,
            cacheHits: 0,
            promptTokens: 0,
            cachedPromptTokens: 0,
            completionTokens: 0,
            updatedAt: Date.now()
        };
        setLocalStorage({ tokenStats: tokenStatsState }).then(() => {
            sendResponse({ ok: true, stats: { ...tokenStatsState } });
        });
        return true;
    }
    if (type === 'clear_translation_cache') {
        if (!sender.url?.startsWith(chrome.runtime.getURL(''))) {
            sendResponse({ error: '仅限扩展页面访问' });
            return false;
        }
        swTranslationCache.clear();
        removeLocalStorage(['persistent_trans_cache']).then(() => {
            chrome.tabs.query({ url: SUPPORTED_TAB_URLS }, tabs => {
                tabs.forEach(tab => chrome.tabs.sendMessage(tab.id, { type: 'CLEAR_CACHE' }).catch(() => {}));
            });
            sendResponse({ ok: true });
        });
        return true;
    }
    if (type === 'translate' || type === 'TRANSLATE_TEXT') {
        handleTranslation({ ...request, type: 'TRANSLATE' })
            .then(translated => sendResponse({ ok: true, translated, result: translated }))
            .catch(error => sendResponse({ ok: false, error: error.message }));
        return true;
    }
    return false;
});

// ═══ Translation engine orchestration ═══

/**
 * 根据当前设置调用对应翻译引擎（支持自动多级降级兜底）
 */
async function handleTranslation(request) {
    const settings = await getSettings();
    const { text, direction, targetLang: overrideTargetLang } = request;
    const normalizedText = String(text || '').replace(/\r\n?/g, '\n').trim();
    if (!normalizedText) return '';

    const sourceLang = direction === "inbound" ? (settings.sourceLang || "auto") : "auto";
    const targetLang = overrideTargetLang || (direction === "inbound" ? (settings.targetLang || "zh-CN") : (settings.outboundLang || "en"));
    const activeEngine = settings.engine || "google";
    const context = (settings.contextAwareTranslation !== false && activeEngine === "deepseek")
        ? String(request.context || '').trim().slice(0, 900)
        : '';

    const deepseek = activeEngine === "deepseek" ? await getDeepSeekConfig() : null;
    const modelTag = deepseek ? deepseek.model : '';
    const swKey = [activeEngine, modelTag, sourceLang, targetLang, settings.aiSystemPrompt || '', context, normalizedText].join('\u0000');

    const cached = getSwCache(swKey);
    if (cached !== null) {
        void recordCacheHit();
        return cached;
    }

    if (swInflightMap.has(swKey)) {
        return await swInflightMap.get(swKey);
    }

    const promise = executeTranslationWithFallback(
        normalizedText,
        sourceLang,
        targetLang,
        activeEngine,
        settings,
        {
            priority: request.priority || (direction === "outbound" ? "interactive" : "background"),
            maxQueueMs: request.maxQueueMs,
            context,
            orderHint: typeof request.orderHint === 'number' ? request.orderHint : null
        },
        deepseek
    ).then(result => {
        if (result) setSwCache(swKey, result);
        return result;
    }).finally(() => {
        swInflightMap.delete(swKey);
    });

    swInflightMap.set(swKey, promise);
    return await promise;
}

/**
 * 执行翻译并在异常时自动降级
 * 降级链：Google → Bing → Yandex；DeepSeek / DeepL 直连对应接口
 */
async function executeTranslationWithFallback(text, sourceLang, targetLang, engine, settings, queueOptions = {}, preloadedDeepSeek = null) {
    const deepseek = preloadedDeepSeek || (engine === "deepseek" ? await getDeepSeekConfig() : null);
    try {
        if (engine === "deepseek") {
            if (!deepseek.apiKey) {
                throw new Error('未配置 DeepSeek API Key：请打开扩展设置页填写你自己的密钥，或切换为 Google 免费翻译引擎');
            }
            // 直连 DeepSeek 官方接口；后台批量场景合批，用户点发送/字幕保持单条低延迟。
            const interactive = queueOptions?.priority === 'interactive';
            return await enqueueManagedTranslation(
                () => translateWithDeepSeekDirect(text, sourceLang, targetLang, settings.aiSystemPrompt, deepseek, {
                    interactive,
                    context: queueOptions?.context || '',
                    orderHint: queueOptions?.orderHint
                }),
                queueOptions
            );
        } else if (engine === "deepl") {
            const deeplApiKey = settings.deeplApiKey || (await getLocalStorage(['deeplApiKey'])).deeplApiKey || '';
            if (!deeplApiKey) return await translateWithGoogle(text, sourceLang, targetLang);
            return await translateWithDeepL(text, sourceLang, targetLang, deeplApiKey);
        } else if (engine === "bing") {
            return await translateWithBing(text, sourceLang, targetLang);
        } else if (engine === "yandex") {
            return await translateWithYandex(text, sourceLang, targetLang);
        } else {
            // google or any unrecognized engine
            return await translateWithGoogle(text, sourceLang, targetLang);
        }
    } catch (primaryErr) {
        if (engine === 'deepseek') throw primaryErr;
        console.warn(`[LingoWA] 引擎 ${engine} 翻译失败 (${primaryErr.message})，启动降级...`);

        // 降级链: 若主引擎非 Google 则先尝 Google → Bing → Yandex
        const fallbackChain = [];
        if (engine !== "google") fallbackChain.push(() => translateWithGoogle(text, sourceLang, targetLang));
        if (engine !== "bing") fallbackChain.push(() => translateWithBing(text, sourceLang, targetLang));
        if (engine !== "yandex") fallbackChain.push(() => translateWithYandex(text, sourceLang, targetLang));

        for (const fallback of fallbackChain) {
            try {
                return await fallback();
            } catch (e) {
                console.warn(`[LingoWA] 降级引擎失败:`, e.message);
            }
        }
        throw primaryErr;
    }
}

// ═══ Translation engines ═══

function getLanguageDisplayName(langCode) {
    // 只用英文语言名：括号里的中文注释每条消息都要重新计费，且对模型没有额外帮助。
    const map = {
        "zh-CN": "Simplified Chinese",
        "zh-TW": "Traditional Chinese",
        "zh": "Chinese",
        "en": "English",
        "ja": "Japanese",
        "ko": "Korean",
        "de": "German",
        "fr": "French",
        "es": "Spanish",
        "ru": "Russian",
        "pt": "Portuguese",
        "ar": "Arabic",
        "it": "Italian",
        "vi": "Vietnamese",
        "th": "Thai",
        "id": "Indonesian",
        "ms": "Malay",
        "tr": "Turkish",
        "hi": "Hindi",
        "bn": "Bengali",
        "pl": "Polish",
        "uk": "Ukrainian",
        "nl": "Dutch",
    };
    return map[langCode] || langCode;
}

// ═══ DeepSeek 直连翻译（本地密钥 / 无需登录）═══

function deepSeekErrorMessage(status, detail) {
    const hint = {
        400: '请求格式错误',
        401: 'API Key 无效或已失效，请在设置页重新填写',
        402: 'DeepSeek 账户余额不足，请到 platform.deepseek.com 充值后重试',
        403: '该 API Key 无权访问所选模型',
        404: '接口地址不可用（404）',
        422: '请求参数错误',
        429: '请求过于频繁，请稍后重试',
        500: 'DeepSeek 服务端错误，请稍后重试',
        503: 'DeepSeek 服务繁忙，请稍后重试'
    }[status] || ('DeepSeek 请求失败（HTTP ' + status + '）');
    const text = typeof detail === 'string' ? detail.trim() : '';
    return text ? hint + '：' + text.slice(0, 300) : hint;
}

function parseRetryAfterHeader(resp) {
    const retryAfter = resp?.headers?.get?.('retry-after');
    if (!retryAfter) return 0;
    if (/^\d+$/.test(retryAfter)) return Math.min(60000, Number(retryAfter) * 1000);
    return Math.min(60000, Math.max(0, Date.parse(retryAfter) - Date.now()) || 0);
}

/**
 * 调用 DeepSeek 官方 /chat/completions。
 * 密钥只出现在本函数的 Authorization 头里，不写日志、不回传网页。
 */
async function callDeepSeek(messages, config, timeoutMs = 120000, options = {}) {
    const model = config.model || DEEPSEEK_DEFAULT_MODEL;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let resp;
    let respText = '';
    // deepseek-reasoner 不接受采样参数，否则可能被拒；只有 chat 模型带 temperature。
    const payload = {
        model,
        messages,
        stream: false,
        max_tokens: options.maxTokens || 4096
    };
    if (model !== 'deepseek-reasoner') payload.temperature = options.temperature ?? 0.3;
    try {
        resp = await fetch(DEEPSEEK_API_URL, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json',
                'Authorization': 'Bearer ' + config.apiKey
            },
            body: JSON.stringify(payload)
        });
        respText = await resp.text();
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error(`DeepSeek 响应超时（${Math.round(timeoutMs / 1000)} 秒），请检查网络或稍后重试`);
        }
        throw new Error('无法连接 DeepSeek 接口：' + (error.message || '网络错误'));
    } finally {
        clearTimeout(timer);
    }

    let data = {};
    try { data = respText ? JSON.parse(respText) : {}; } catch (_) { data = {}; }

    if (!resp.ok) {
        const detail = typeof data.error === 'string' ? data.error : (data.error?.message || data.message || '');
        const error = new Error(deepSeekErrorMessage(resp.status, detail));
        error.status = resp.status;
        error.code = resp.status === 401 || resp.status === 403 ? 'AUTH'
            : resp.status === 402 ? 'BALANCE'
            : resp.status === 429 ? 'RATE_LIMIT' : 'UPSTREAM';
        error.retryAfterMs = parseRetryAfterHeader(resp);
        throw error;
    }

    const choice = data.choices?.[0];
    const content = choice?.message?.content;
    if (!content || !String(content).trim()) {
        throw new Error(choice?.finish_reason === 'length'
            ? 'DeepSeek 返回内容被截断（max_tokens 不足），请缩短文本后重试'
            : 'DeepSeek 未返回翻译内容');
    }
    if (data.usage) {
        void recordApiUsage(data.usage);
    } else {
        void recordApiUsage(null);
    }
    return String(content).trim();
}

/**
 * DeepSeek 上下文有 64K，但单条 WhatsApp 消息通常很短；
 * 超长文本按行优先切块，避免超出 max_tokens 被截断。
 */
const DEEPSEEK_CHUNK_CHARS = 3000;

function chunkTextForDeepSeek(text, limit = DEEPSEEK_CHUNK_CHARS) {
    const chunks = [];
    let current = '';
    const flush = () => {
        if (current.trim()) chunks.push(current);
        current = '';
    };
    for (const line of String(text).split('\n')) {
        if (line.length > limit) {
            flush();
            for (let i = 0; i < line.length; i += limit) {
                const slice = line.slice(i, i + limit);
                if (slice.trim()) chunks.push(slice);
            }
            continue;
        }
        if (current && current.length + 1 + line.length > limit) flush();
        current = current ? `${current}\n${line}` : line;
    }
    flush();
    return chunks.length ? chunks : [String(text)];
}

function buildDeepSeekSystemPrompt(customPrompt, sourceLang, targetName) {
    const base = String(customPrompt || defaultSettings.aiSystemPrompt).replace(/\$\{toCode\}/g, targetName);
    if (sourceLang && sourceLang !== 'auto') {
        return `${base}\nSource: ${getLanguageDisplayName(sourceLang)}.`;
    }
    return base;
}

// ═══ 合批：同一提示词下短时间内多条消息合成一次请求 ═══
const DEEPSEEK_BATCH_MAX_ITEMS = 12;     // 一批最多几段
const DEEPSEEK_BATCH_MAX_CHARS = 3000;   // 一批总字符上限，避免输出被截断
const DEEPSEEK_BATCH_SEG_MAX = 800;      // 单段过长就不合批（质量优先）
const DEEPSEEK_BATCH_WINDOW_MS = 300;    // 成批到达时的攒批窗口
const DEEPSEEK_BATCH_QUIET_MS = 80;      // 队列空（单条消息）时只等一小会儿，别拖慢回复
const DEEPSEEK_CONTEXT_SINGLE_SUFFIX =
    '\n\nLines inside <context>...</context> are prior chat history for reference only. Translate ONLY the content inside <text>...</text>. Never translate, explain, or repeat <context>.';
const DEEPSEEK_BATCH_STATIC_SUFFIX =
    '\n\nInput has segments prefixed with [[1]], [[2]], etc. from the same chat in chronological order. If <context>...</context> appears above [[1]], use it and earlier segments as reference only—never translate or output <context>. Translate each segment separately, preserving its exact [[n]] prefix on its own line in original order. Output nothing else.';

const deepseekBatch = { items: [], timer: null };

function batchGroupKey(item) {
    return (item.config.apiKey || '') + '\u0000' + (item.config.model || '') + '\u0000' + item.systemPrompt;
}

async function callSingleDeepSeek(systemPrompt, text, config, context = '') {
    const maxTokens = Math.min(8192, Math.max(256, Math.ceil(String(text).length * 2.5)));
    const hasCtx = Boolean(context && String(context).trim());
    const sys = hasCtx ? systemPrompt + DEEPSEEK_CONTEXT_SINGLE_SUFFIX : systemPrompt;
    const usr = hasCtx ? `<context>\n${String(context).trim()}\n</context>\n<text>\n${text}\n</text>` : text;
    const result = await callDeepSeek([
        { role: 'system', content: sys },
        { role: 'user', content: usr }
    ], config, 120000, { maxTokens });
    if (!hasCtx) return result;
    return String(result || '').replace(/^<text>\s*/i, '').replace(/\s*<\/text>$/i, '').trim();
}

/**
 * 入队一段待翻译文本。interactive（用户点发送 / 通话字幕）不合批，优先保证延迟。
 */
function queueDeepSeekSegment(systemPrompt, text, config, batchEligible, context = '', orderHint = null) {
    const single = () => callSingleDeepSeek(systemPrompt, text, config, context);
    if (!batchEligible || text.length > DEEPSEEK_BATCH_SEG_MAX) return single();

    const queuedChars = deepseekBatch.items.reduce((sum, item) => sum + item.text.length, 0);
    // 先把攒着的一批发出去，保证本批不超限
    if (deepseekBatch.items.length && (deepseekBatch.items.length >= DEEPSEEK_BATCH_MAX_ITEMS
        || queuedChars + text.length > DEEPSEEK_BATCH_MAX_CHARS)) {
        flushDeepSeekBatch();
    }

    return new Promise((resolve, reject) => {
        deepseekBatch.items.push({ systemPrompt, text, config, context, orderHint, resolve, reject });
        if (deepseekBatch.items.length >= DEEPSEEK_BATCH_MAX_ITEMS) {
            flushDeepSeekBatch();
            return;
        }
        if (!deepseekBatch.timer) {
            // 队列里还有活 → 说明是历史消息批量翻译，值得多等一会儿凑一批；
            // 队列已空 → 就是单条消息，短等即可，避免每条回复都多 300ms。
            const delay = managedQueue.length > 0 ? DEEPSEEK_BATCH_WINDOW_MS : DEEPSEEK_BATCH_QUIET_MS;
            deepseekBatch.timer = setTimeout(() => { deepseekBatch.timer = null; flushDeepSeekBatch(); }, delay);
        }
    });
}

function flushDeepSeekBatch() {
    if (deepseekBatch.timer) {
        clearTimeout(deepseekBatch.timer);
        deepseekBatch.timer = null;
    }
    if (!deepseekBatch.items.length) return;
    const items = deepseekBatch.items.splice(0, deepseekBatch.items.length);

    const groups = new Map();
    for (const item of items) {
        const key = batchGroupKey(item);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
    }
    for (const group of groups.values()) {
        if (group.length === 1) {
            const only = group[0];
            callSingleDeepSeek(only.systemPrompt, only.text, only.config, only.context).then(only.resolve, only.reject);
        } else {
            runDeepSeekBatch(group);
        }
    }
}

async function runDeepSeekBatch(group) {
    // 按对话时间顺序排列，让同批较早消息自然为后续消息提供语境
    const ordered = group.slice().sort((a, b) => {
        const ha = typeof a.orderHint === 'number' ? a.orderHint : Number.MAX_SAFE_INTEGER;
        const hb = typeof b.orderHint === 'number' ? b.orderHint : Number.MAX_SAFE_INTEGER;
        return ha - hb;
    });

    const systemPrompt = ordered[0].systemPrompt;
    const sharedContext = ordered.find(item => item.context)?.context || '';
    const segmentsText = ordered.map((item, index) => `[[${index + 1}]]\n${item.text}`).join('\n');
    const userContent = sharedContext
        ? `<context>\n${sharedContext}\n</context>\n${segmentsText}`
        : segmentsText;
    const totalChars = ordered.reduce((sum, item) => sum + item.text.length, 0);

    try {
        const content = await callDeepSeek([
            { role: 'system', content: systemPrompt + DEEPSEEK_BATCH_STATIC_SUFFIX },
            { role: 'user', content: userContent }
        ], ordered[0].config, 120000, { maxTokens: Math.min(8192, Math.max(256, Math.ceil(totalChars * 2.5))) });

        const parts = splitBatchOutput(content, ordered.length);
        if (parts) {
            ordered.forEach((item, index) => item.resolve(parts[index]));
            return;
        }
        // 分隔符被模型改坏：退回逐条请求，宁可多花一次钱也不丢消息
        console.warn('[LingoWA] 合批返回格式异常，改为逐条翻译');
        await Promise.all(ordered.map(item =>
            callSingleDeepSeek(item.systemPrompt, item.text, item.config, item.context).then(item.resolve, item.reject)
        ));
    } catch (error) {
        ordered.forEach(item => item.reject(error));
    }
}

function splitBatchOutput(content, count) {
    const text = String(content || '');
    const pieces = text.split(/^\s*\[\[(\d+)\]\]\s*$/m);
    const found = new Map();
    for (let i = 1; i < pieces.length; i += 2) {
        const index = Number(pieces[i]);
        if (!Number.isInteger(index) || index < 1 || index > count || found.has(index)) return null;
        found.set(index, String(pieces[i + 1] || '').trim());
    }
    if (found.size !== count) return null;
    const ordered = [];
    for (let i = 1; i <= count; i++) {
        const value = found.get(i);
        if (!value) return null;
        ordered.push(value);
    }
    return ordered;
}

async function translateWithDeepSeekDirect(text, sourceLang, targetLang, customPrompt, config, options = {}) {
    if (!text) return '';
    const targetName = getLanguageDisplayName(targetLang);
    const systemPrompt = buildDeepSeekSystemPrompt(customPrompt, sourceLang, targetName);
    const batchEligible = options.interactive !== true;
    const context = String(options.context || '').trim();
    const orderHint = typeof options.orderHint === 'number' ? options.orderHint : null;
    // 分块并行入队：同一段长文本的块也能并进同一次合批请求。
    const pieces = chunkTextForDeepSeek(text);
    const results = await Promise.all(pieces.map((piece, idx) =>
        queueDeepSeekSegment(systemPrompt, piece, config, batchEligible, idx === 0 ? context : '', orderHint)
    ));
    return results.join('\n');
}

/**
 * 设置页的「测试连接」：用当前（或刚填写的）密钥发一次最小请求。
 * 只验证连通性，不写入任何缓存。
 */
async function testDeepSeekKey(request = {}) {
    const stored = await getDeepSeekConfig();
    const apiKey = String(request.apiKey || stored.apiKey || '').trim();
    if (!apiKey) throw new Error('请先填写 DeepSeek API Key');
    const model = DEEPSEEK_MODELS.includes(request.model) ? request.model : stored.model;
    const started = Date.now();
    const sample = await callDeepSeek([
        { role: 'system', content: 'You are a professional translator. Output only the translated text without any explanation.' },
        { role: 'user', content: 'Hello, how much does this cost?' }
    ], { apiKey, model }, 45000, { maxTokens: 512 });
    return { ok: true, model, ms: Date.now() - started, sample: sample.slice(0, 200) };
}

// ═══ Google 免费接口风控（302 → www.google.com/sorry/index 验证码页）═══
// Google 风控时会 302 到 www.google.com/sorry/index；www.google.com 不在
// host_permissions 内，跟随重定向会因响应缺少 CORS 头抛 "Failed to fetch"，
// 既刷控制台错误又无法与真实网络故障区分。风控期内直接跳过 Google，
// 避免每次翻译都重复触发同一个错误。
const GOOGLE_RISK_COOLDOWN_MS = 10 * 60 * 1000;
let googleBlockedUntil = 0;

function isGoogleRiskRedirect(resp) {
    // redirect:"manual" 在扩展环境下可能得到 opaqueredirect（status 0），
    // 也可能得到原始 3xx 响应，两种都要识别。
    return resp.type === "opaqueredirect" || (resp.status >= 300 && resp.status < 400);
}

function markGoogleRiskControl(detail) {
    googleBlockedUntil = Date.now() + GOOGLE_RISK_COOLDOWN_MS;
    // MV3 service worker 会被回收重启，只靠内存变量会让冷却状态丢失
    try { chrome.storage.session.set({ googleBlockedUntil }); } catch (_) {}
    console.warn(`[LingoWA] Google 免费接口触发风控（${detail}），${GOOGLE_RISK_COOLDOWN_MS / 60000} 分钟内暂停使用`);
}

async function isGoogleTemporarilyBlocked() {
    if (Date.now() < googleBlockedUntil) return true;
    try {
        const { googleBlockedUntil: stored = 0 } = await chrome.storage.session.get("googleBlockedUntil");
        return Date.now() < stored;
    } catch (_) {
        return false;
    }
}

/**
 * Google Translate 免费接口（支持长文本分块）
 */
async function translateWithGoogle(text, sourceLang, targetLang) {
    if (!text) return "";
    const sl = sourceLang === "auto" ? "auto" : sourceLang;
    if (text.length > 1500) {
        return await translateLongTextWithGoogleChunked(text, sl, targetLang);
    }
    return await doSingleGoogleTranslate(text, sl, targetLang);
}

function decodeHtmlEntities(str) {
    if (!str) return "";
    return str
        .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(dec))
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ');
}

/**
 * MyMemory 公共端点：免 key，langpair 支持 Autodetect 自动识别语言，
 * 但单次查询上限 500 字符，所以必须分块请求。
 * Google 被风控时它是唯一还能用的免费兜底。
 */
const MYMEMORY_MAX_CHARS = 450;

function chunkTextForMyMemory(text, limit = MYMEMORY_MAX_CHARS) {
    const chunks = [];
    let current = "";
    const flush = () => {
        if (current.trim()) chunks.push(current);
        current = "";
    };
    for (const line of String(text).split("\n")) {
        if (line.length > limit) {
            flush();
            for (let i = 0; i < line.length; i += limit) {
                const slice = line.slice(i, i + limit);
                if (slice.trim()) chunks.push(slice);
            }
            continue;
        }
        if (current && current.length + 1 + line.length > limit) flush();
        current = current ? `${current}\n${line}` : line;
    }
    flush();
    return chunks;
}

async function translateWithMyMemoryChunked(text, from, to) {
    const source = from === "auto" ? "Autodetect" : from;
    const parts = [];
    for (const piece of chunkTextForMyMemory(text)) {
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(piece)}&langpair=${encodeURIComponent(source)}|${encodeURIComponent(to)}`;
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 8000);
        let data;
        try {
            const resp = await fetch(url, { signal: controller.signal });
            clearTimeout(tid);
            if (!resp.ok) throw new Error(`MyMemory HTTP ${resp.status}`);
            data = await resp.json();
        } catch (fetchErr) {
            clearTimeout(tid);
            throw fetchErr.name === "AbortError" ? new Error("MyMemory 请求超时") : fetchErr;
        }
        const translated = data?.responseData?.translatedText;
        if (!translated) throw new Error("MyMemory 未返回译文");
        // 配额用尽/超长时 MyMemory 也用 200 返回提示文本
        if (/MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(translated)) {
            throw new Error(String(translated).slice(0, 120));
        }
        parts.push(decodeHtmlEntities(translated));
    }
    return parts.join("\n");
}

async function doSingleGoogleTranslate(chunk, sl, targetLang) {
    const from = sl === "auto" ? "auto" : sl;
    const to = targetLang;

    // Google 风控期内（或本次请求刚触发风控）跳过 Google 自有端点，
    // 直接走 MyMemory 兜底，不再重复请求已被拦截的接口。
    let skipGoogleEndpoints = await isGoogleTemporarilyBlocked();

    // 1. translate_a/single（client=gtx）：Google 免 key JSON 接口，返回结构化结果，
    //    且在 host_permissions 内，作为主渠道优先使用。
    if (!skipGoogleEndpoints) {
        try {
            const postBody = new URLSearchParams();
            postBody.set("client", "gtx");
            postBody.set("sl", from);
            postBody.set("tl", to);
            postBody.set("dt", "t");
            postBody.set("q", chunk);

            const controller = new AbortController();
            const tid = setTimeout(() => controller.abort(), 6000);
            const resp = await fetch("https://translate.googleapis.com/translate_a/single", {
                method: "POST",
                signal: controller.signal,
                // 风控时 Google 会 302 到 www.google.com/sorry/index，手动处理重定向
                // 既能避免跨域 CORS 报错，又能识别出风控状态。
                redirect: "manual",
                headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
                body: postBody.toString()
            });
            clearTimeout(tid);
            if (isGoogleRiskRedirect(resp) || resp.status === 429) {
                markGoogleRiskControl(`translate_a/single ${resp.status || resp.type}`);
                skipGoogleEndpoints = true;
            } else if (resp.ok) {
                const data = await resp.json();
                if (data && Array.isArray(data[0])) {
                    const res = data[0].filter(item => item && item[0]).map(item => item[0]).join("");
                    if (res) return res;
                }
            }
        } catch (apiErr) {
            console.warn("[LingoWA] translate_a/single 端点异常:", apiErr.message);
        }
    }

    // 2. Google 移动网页端点（备用）
    // 必须用 redirect:"manual"：该端点被 Google 风控时会 302 到
    // www.google.com/sorry/index 验证码页，而 www.google.com 不在 host_permissions
    // 内，默认跟随重定向会因响应缺少 CORS 头而报错，并被误判为翻译服务故障。
    if (!skipGoogleEndpoints) {
        try {
            const mobileUrl = `https://translate.google.com/m?sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&q=${encodeURIComponent(chunk)}`;
            const controller2 = new AbortController();
            const tid2 = setTimeout(() => controller2.abort(), 6000);
            const resp2 = await fetch(mobileUrl, {
                signal: controller2.signal,
                redirect: "manual",
                headers: {
                    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                }
            });
            clearTimeout(tid2);
            if (isGoogleRiskRedirect(resp2) || resp2.status === 429) {
                markGoogleRiskControl(`translate.google.com/m ${resp2.status || resp2.type}`);
                skipGoogleEndpoints = true;
            } else if (resp2.ok) {
                const html = await resp2.text();
                const m = html.match(/class="result-container">([^<]+)</);
                if (m && m[1]) {
                    return decodeHtmlEntities(m[1].trim());
                }
            }
        } catch (mobileErr) {
            console.warn("[LingoWA] Google Mobile 端点异常:", mobileErr.message);
        }
    }

    // 3. MyMemory 公共端点（兜底）
    try {
        return await translateWithMyMemoryChunked(chunk, from, to);
    } catch (mmErr) {
        console.warn("[LingoWA] MyMemory 端点异常:", mmErr.message);
        if (skipGoogleEndpoints) {
            throw new Error(`Google 免费接口被风控（需人机验证），兜底接口也不可用：${mmErr.message}`);
        }
        throw new Error("翻译网络接口暂无响应，请重试");
    }
}

async function translateLongTextWithGoogleChunked(text, sl, targetLang) {
    const paragraphs = text.split(/\n/);
    const results = [];
    let currentBatch = "";

    for (let i = 0; i < paragraphs.length; i++) {
        const p = paragraphs[i];
        if ((currentBatch + "\n" + p).length < 1200) {
            currentBatch = currentBatch ? (currentBatch + "\n" + p) : p;
        } else {
            if (currentBatch) {
                const transPart = await doSingleGoogleTranslate(currentBatch, sl, targetLang);
                results.push(transPart);
            }
            currentBatch = p;
        }
    }

    if (currentBatch) {
        const transPart = await doSingleGoogleTranslate(currentBatch, sl, targetLang);
        results.push(transPart);
    }

    return results.join("\n");
}

/**
 * DeepL Free API
 */
async function translateWithDeepL(text, sourceLang, targetLang, apiKey) {
    const deeplTarget = convertToDeepLLang(targetLang);
    const deeplSource = sourceLang === "auto" ? null : sourceLang.toUpperCase();

    const body = new URLSearchParams();
    body.append("text", text);
    body.append("target_lang", deeplTarget);
    if (deeplSource) body.append("source_lang", deeplSource);

    const apiUrl = "https://api-free.deepl.com/v2/translate";
    const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
            "Authorization": `DeepL-Auth-Key ${apiKey}`,
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
    });

    if (!response.ok) {
        const err = await response.text();
        throw new Error(`DeepL 翻译失败: ${response.status} - ${err}`);
    }

    const data = await response.json();
    return data.translations[0].text;
}

function convertToDeepLLang(lang) {
    const map = {
        "zh-CN": "ZH",
        "zh-TW": "ZH",
        "zh": "ZH",
        "en": "EN-US",
        "ja": "JA",
        "ko": "KO",
        "de": "DE",
        "fr": "FR",
        "es": "ES",
        "ru": "RU",
        "pt": "PT-BR",
        "ar": "AR",
    };
    return map[lang] || lang.toUpperCase();
}

/**
 * Bing Microsoft Translator (免费 Web API)
 */
async function translateWithBing(text, sourceLang, targetLang) {
    if (!text) return "";
    const from = sourceLang === "auto" ? "" : sourceLang;
    const to = targetLang;
    const url = "https://api-edge.cognitive.microsofttranslator.com/translate?api-version=3.0&to=" + encodeURIComponent(to) + (from ? "&from=" + encodeURIComponent(from) : "");
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    try {
        const resp = await fetch(url, {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify([{ Text: text }])
        });
        clearTimeout(tid);
        if (!resp.ok) throw new Error("Bing HTTP " + resp.status);
        const data = await resp.json();
        return data[0]?.translations?.[0]?.text || text;
    } catch (e) {
        clearTimeout(tid);
        if (e.name === "AbortError") throw new Error("Bing 翻译超时");
        throw e;
    }
}

/**
 * Yandex Translate (免费 Web API)
 */
async function translateWithYandex(text, sourceLang, targetLang) {
    if (!text) return "";
    const lang = sourceLang === "auto" ? targetLang : sourceLang + "-" + targetLang;
    const params = new URLSearchParams({ lang, text, format: "plain" });
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 15000);
    try {
        const resp = await fetch("https://translate.yandex.net/api/v1/tr.json/translate?srv=android&id=" + Date.now().toString(16), {
            method: "POST",
            signal: controller.signal,
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: params.toString()
        });
        clearTimeout(tid);
        if (!resp.ok) throw new Error("Yandex HTTP " + resp.status);
        const data = await resp.json();
        return data.text?.[0] || text;
    } catch (e) {
        clearTimeout(tid);
        if (e.name === "AbortError") throw new Error("Yandex 翻译超时");
        throw e;
    }
}
