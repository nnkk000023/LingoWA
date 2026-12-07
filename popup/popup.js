/**
 * popup.js — LingoWA popup 弹窗控制
 */
document.addEventListener('DOMContentLoaded', () => {
    const versionTag = document.getElementById('versionTag');
    if (versionTag) versionTag.textContent = 'v' + chrome.runtime.getManifest().version;

    const globalToggle = document.getElementById('globalToggle');
    const engineSelect = document.getElementById('engineSelect');
    const targetLangSelect = document.getElementById('targetLangSelect');
    const outboundLangSelect = document.getElementById('outboundLangSelect');
    const contextAwareToggle = document.getElementById('contextAwareToggle');
    const voiceAutoToggle = document.getElementById('voiceAutoToggle');
    const openSettingsBtn = document.getElementById('openSettingsBtn');
    const openCaptionsBtn = document.getElementById('openCaptionsBtn');
    const engineStatusBtn = document.getElementById('engineStatusBtn');
    const voiceStatusBtn = document.getElementById('voiceStatusBtn');

    chrome.storage.sync.get({
        enabled: false,
        engine: 'google',
        targetLang: 'zh-CN',
        outboundLang: 'en',
        contextAwareTranslation: true,
        autoTranscribeVoice: true
    }, (settings) => {
        globalToggle.checked = settings.enabled;
        engineSelect.value = settings.engine || 'google';
        targetLangSelect.value = settings.targetLang || 'zh-CN';
        outboundLangSelect.value = settings.outboundLang || 'en';
        if (contextAwareToggle) contextAwareToggle.checked = settings.contextAwareTranslation !== false;
        if (voiceAutoToggle) voiceAutoToggle.checked = settings.autoTranscribeVoice !== false;
        loadEngineStatus();
        loadVoiceStatus();
    });

    globalToggle.addEventListener('change', () => {
        chrome.storage.sync.set({ enabled: globalToggle.checked });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'enabled', value: globalToggle.checked });
    });

    engineSelect.addEventListener('change', () => {
        chrome.storage.sync.set({ engine: engineSelect.value }, () => {
            loadEngineStatus();
        });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'engine', value: engineSelect.value });
    });

    targetLangSelect.addEventListener('change', () => {
        chrome.storage.sync.set({ targetLang: targetLangSelect.value });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'targetLang', value: targetLangSelect.value });
    });

    outboundLangSelect.addEventListener('change', () => {
        chrome.storage.sync.set({ outboundLang: outboundLangSelect.value });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'outboundLang', value: outboundLangSelect.value });
    });

    contextAwareToggle?.addEventListener('change', () => {
        chrome.storage.sync.set({ contextAwareTranslation: contextAwareToggle.checked });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'contextAwareTranslation', value: contextAwareToggle.checked });
    });

    voiceAutoToggle?.addEventListener('change', () => {
        chrome.storage.sync.set({ autoTranscribeVoice: voiceAutoToggle.checked });
        notifyContentScript({ type: 'SETTINGS_CHANGED', key: 'autoTranscribeVoice', value: voiceAutoToggle.checked });
    });

    const openOptionsSection = (hash) => {
        const url = chrome.runtime.getURL('options.html' + (hash || ''));
        chrome.tabs.create({ url });
    };

    openSettingsBtn?.addEventListener('click', () => chrome.runtime.openOptionsPage());
    engineStatusBtn?.addEventListener('click', () => openOptionsSection('#sec-translation'));
    voiceStatusBtn?.addEventListener('click', () => openOptionsSection('#sec-voice'));

    openCaptionsBtn?.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'OPEN_CAPTIONS' }, (response) => {
            const error = chrome.runtime.lastError?.message || response?.error;
            if (error) {
                openCaptionsBtn.textContent = error;
                return;
            }
            window.close();
        });
    });
});

function notifyContentScript(message) {
    chrome.tabs.query({ url: ['https://web.whatsapp.com/*', 'https://web.telegram.org/*'] }, (tabs) => {
        tabs.forEach((tab) => {
            chrome.tabs.sendMessage(tab.id, message).catch(() => {});
        });
    });
}

function setStatusPill(btn, textEl, text, tone) {
    if (!btn || !textEl) return;
    textEl.textContent = text;
    btn.classList.remove('is-ok', 'is-warn', 'is-neutral');
    btn.classList.add(tone === 'ok' ? 'is-ok' : (tone === 'warn' ? 'is-warn' : 'is-neutral'));
}

async function loadEngineStatus() {
    const btn = document.getElementById('engineStatusBtn');
    const textEl = document.getElementById('engineStatusText');
    try {
        const settings = await new Promise(resolve => chrome.storage.sync.get({ engine: 'google' }, resolve));
        if (settings.engine === 'google') {
            setStatusPill(btn, textEl, 'Google 免费', 'ok');
            return;
        }
        if (settings.engine === 'deepl') {
            const localData = await new Promise(resolve => chrome.storage.local.get(['deeplApiKey'], resolve));
            setStatusPill(
                btn,
                textEl,
                localData.deeplApiKey ? 'DeepL 已配置' : 'DeepL 未配密钥',
                localData.deeplApiKey ? 'ok' : 'warn'
            );
            return;
        }
        const status = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'deepseek_key_status' }, (resp) => {
                if (chrome.runtime.lastError) resolve(null);
                else resolve(resp);
            });
        });
        if (status?.hasKey) {
            setStatusPill(btn, textEl, 'DeepSeek 已就绪', 'ok');
        } else {
            setStatusPill(btn, textEl, 'DeepSeek 未配置', 'warn');
        }
    } catch (_) {
        setStatusPill(btn, textEl, '状态未知', 'neutral');
    }
}

async function loadVoiceStatus() {
    const btn = document.getElementById('voiceStatusBtn');
    const textEl = document.getElementById('voiceStatusText');
    try {
        const mode = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: 'GET_STT_MODE' }, (resp) => {
                if (chrome.runtime.lastError) resolve(null);
                else resolve(resp);
            });
        });
        if (!mode) {
            setStatusPill(btn, textEl, '未配置', 'warn');
            return;
        }
        if (mode.provider === 'browser') {
            setStatusPill(btn, textEl, '浏览器识别', 'ok');
            return;
        }
        const names = { groq: 'Groq', siliconflow: '硅基流动', openai: 'OpenAI', custom: '自定义' };
        const label = names[mode.provider] || mode.provider;
        if (mode.hasKey) {
            setStatusPill(btn, textEl, label + ' 已就绪', 'ok');
        } else {
            setStatusPill(btn, textEl, label + ' 未配密钥', 'warn');
        }
    } catch (_) {
        setStatusPill(btn, textEl, '状态未知', 'neutral');
    }
}
