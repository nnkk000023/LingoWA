/**
 * options.js — LingoWA 设置页
 */
document.addEventListener('DOMContentLoaded', () => {
    const versionEl = document.getElementById('headerVersion');
    if (versionEl) versionEl.textContent = 'v' + chrome.runtime.getManifest().version;

    initNavigation();
    initTranslationSettings();
    initDeepSeekSettings();
    initSttSettings();
    initPerfAndTokens();
    initStatsAndBackup();
});

function initNavigation() {
    const navItems = Array.from(document.querySelectorAll('.side-nav .nav-item'));
    const setActive = (id) => {
        navItems.forEach(item => {
            item.classList.toggle('active', item.dataset.nav === id);
        });
    };

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            if (item.dataset.nav) setActive(item.dataset.nav);
        });
    });

    if (location.hash) {
        const targetId = location.hash.slice(1);
        const el = document.getElementById(targetId);
        if (el) {
            setActive(targetId);
            setTimeout(() => el.scrollIntoView({ block: 'start' }), 60);
        }
    }
}

let autoSaveToastTimer = null;
function flashAutoSaveToast() {
    const toast = document.getElementById('autoSaveToast');
    if (!toast) return;
    toast.textContent = typeof WALocale !== 'undefined' ? WALocale.tr('✓ 已保存') : '✓ 已保存';
    toast.classList.add('visible');
    clearTimeout(autoSaveToastTimer);
    autoSaveToastTimer = setTimeout(() => toast.classList.remove('visible'), 1800);
}

/* ── Translation & Display Settings ── */
function initTranslationSettings() {
    const fields = {
        engine: document.getElementById('engine'),
        sourceLang: document.getElementById('sourceLang'),
        targetLang: document.getElementById('targetLang'),
        outboundLang: document.getElementById('outboundLang'),
        deeplApiKey: document.getElementById('deeplApiKey'),
        transColor: document.getElementById('transColor'),
        transFontSize: document.getElementById('transFontSize'),
        showOriginal: document.getElementById('showOriginal'),
        showCountryBar: document.getElementById('showCountryBar'),
        translateOwnMessages: document.getElementById('translateOwnMessages'),
        contextAwareTranslation: document.getElementById('contextAwareTranslation'),
        autoTranscribeVoice: document.getElementById('autoTranscribeVoice'),
        lazyTranslateViewport: document.getElementById('lazyTranslateViewport'),
    };

    const defaults = {
        engine: 'google',
        sourceLang: 'auto',
        targetLang: 'zh-CN',
        outboundLang: 'en',
        deeplApiKey: '',
        transColor: '#0f766e',
        transFontSize: 13.5,
        showOriginal: true,
        showCountryBar: true,
        translateOwnMessages: false,
        contextAwareTranslation: true,
        autoTranscribeVoice: true,
        lazyTranslateViewport: true,
    };

    const readSyncValues = () => ({
        engine: fields.engine.value,
        sourceLang: fields.sourceLang.value,
        targetLang: fields.targetLang.value,
        outboundLang: fields.outboundLang.value,
        transColor: fields.transColor.value,
        transFontSize: parseFloat(fields.transFontSize.value) || 13.5,
        showOriginal: fields.showOriginal.checked,
        showCountryBar: fields.showCountryBar.checked,
        translateOwnMessages: fields.translateOwnMessages.checked,
        contextAwareTranslation: fields.contextAwareTranslation ? fields.contextAwareTranslation.checked : true,
        autoTranscribeVoice: fields.autoTranscribeVoice ? fields.autoTranscribeVoice.checked : true,
        lazyTranslateViewport: fields.lazyTranslateViewport ? fields.lazyTranslateViewport.checked : true,
    });

    let autoSaveTimer = null;
    const scheduleAutoSave = () => {
        clearTimeout(autoSaveTimer);
        autoSaveTimer = setTimeout(() => {
            const values = readSyncValues();
            chrome.storage.sync.set(values, () => {
                notifyContentScript({ type: 'SETTINGS_UPDATED', settings: values });
                flashAutoSaveToast();
            });
        }, 250);
    };

    chrome.storage.sync.get(defaults, (settings) => {
        fields.engine.value = settings.engine;
        fields.sourceLang.value = settings.sourceLang;
        fields.targetLang.value = settings.targetLang;
        fields.outboundLang.value = settings.outboundLang;
        fields.transColor.value = settings.transColor || '#0f766e';
        fields.transFontSize.value = settings.transFontSize || 13.5;
        fields.showOriginal.checked = settings.showOriginal !== false;
        fields.showCountryBar.checked = settings.showCountryBar !== false;
        fields.translateOwnMessages.checked = settings.translateOwnMessages === true;
        if (fields.contextAwareTranslation) fields.contextAwareTranslation.checked = settings.contextAwareTranslation !== false;
        if (fields.autoTranscribeVoice) fields.autoTranscribeVoice.checked = settings.autoTranscribeVoice !== false;
        if (fields.lazyTranslateViewport) fields.lazyTranslateViewport.checked = settings.lazyTranslateViewport !== false;
        toggleDeeplKeyVisibility(settings.engine);
        toggleDeepSeekKeyVisibility(settings.engine);
    });

    chrome.storage.local.get(['deeplApiKey'], data => {
        if (data.deeplApiKey) fields.deeplApiKey.value = data.deeplApiKey;
    });

    fields.engine.addEventListener('change', () => {
        toggleDeeplKeyVisibility(fields.engine.value);
        toggleDeepSeekKeyVisibility(fields.engine.value);
        scheduleAutoSave();
    });

    [
        fields.sourceLang, fields.targetLang, fields.outboundLang,
        fields.transColor, fields.transFontSize,
        fields.showOriginal, fields.showCountryBar,
        fields.translateOwnMessages, fields.contextAwareTranslation, fields.autoTranscribeVoice,
        fields.lazyTranslateViewport
    ].forEach(el => {
        el?.addEventListener('change', scheduleAutoSave);
    });

    document.getElementById('resetColorBtn')?.addEventListener('click', () => {
        fields.transColor.value = '#0f766e';
        scheduleAutoSave();
    });

    // Save button (explicitly persists preferences + any entered API keys)
    document.getElementById('saveBtn').addEventListener('click', async () => {
        clearTimeout(autoSaveTimer);
        const values = readSyncValues();

        chrome.storage.local.set({ deeplApiKey: fields.deeplApiKey.value.trim() });
        chrome.storage.sync.remove('deeplApiKey');

        const keyInput = document.getElementById('deepseekApiKey');
        const keyValue = keyInput?.value.trim() || '';
        const modelValue = document.getElementById('deepseekModel')?.value || 'deepseek-chat';
        const saved = keyValue
            ? await sendMsg({ type: 'deepseek_key_save', apiKey: keyValue, model: modelValue })
            : await sendMsg({ type: 'deepseek_key_save', model: modelValue });
        if (saved?.error) return showMsg('saveMsg', saved.error, 'error');
        if (keyValue) keyInput.value = '';

        const sttProvider = document.getElementById('sttProvider')?.value || 'groq';
        const sttKeyInput = document.getElementById('sttApiKey');
        const sttKeyVal = sttKeyInput?.value.trim() || '';
        const sttModelVal = document.getElementById('sttModel')?.value.trim() || '';
        const sttUrlVal = document.getElementById('sttApiUrl')?.value.trim() || '';
        const sttPayload = { provider: sttProvider, model: sttModelVal, apiUrl: sttUrlVal };
        if (sttKeyVal) sttPayload.apiKey = sttKeyVal;
        const sttSaved = await sendMsg({ type: 'stt_config_save', ...sttPayload });
        if (sttSaved?.error) return showMsg('saveMsg', sttSaved.error, 'error');
        if (sttKeyVal) sttKeyInput.value = '';

        chrome.storage.sync.set(values, () => {
            showMsg('saveMsg', (keyValue || sttKeyVal) ? '设置与 API Key 已保存到本机' : '设置已保存', 'success');
            flashAutoSaveToast();
            notifyContentScript({ type: 'SETTINGS_UPDATED', settings: values });
            window.refreshDeepSeekStatus?.();
            window.refreshSttStatus?.();
        });
    });

    function toggleDeeplKeyVisibility(engine) {
        const row = document.getElementById('deeplKeyRow');
        if (row) row.style.display = engine === 'deepl' ? '' : 'none';
    }

    function toggleDeepSeekKeyVisibility(engine) {
        const block = document.getElementById('deepseekKeyBlock');
        if (block) block.style.display = engine === 'deepseek' ? '' : 'none';
    }
}

/* ── DeepSeek 本地密钥 ── */
function initDeepSeekSettings() {
    const input = document.getElementById('deepseekApiKey');
    const model = document.getElementById('deepseekModel');
    const stateEl = document.getElementById('deepseekKeyState');
    const revealBtn = document.getElementById('deepseekRevealBtn');
    if (!input) return;

    function renderState(status) {
        if (!stateEl) return;
        const hasKey = Boolean(status?.hasKey);
        stateEl.textContent = hasKey ? '已配置 ' + (status.masked || '') : '未配置';
        stateEl.className = 'sub-status ' + (hasKey ? 'active' : 'expired');
        if (hasKey && status.model && model) model.value = status.model;
    }

    async function refresh() {
        const status = await sendMsg({ type: 'deepseek_key_status' });
        if (!status?.error) renderState(status);
        return status;
    }

    window.refreshDeepSeekStatus = refresh;
    refresh();

    revealBtn?.addEventListener('click', () => {
        const hidden = input.type === 'password';
        input.type = hidden ? 'text' : 'password';
        revealBtn.textContent = hidden ? '隐藏' : '显示';
    });

    document.getElementById('deepseekClearBtn')?.addEventListener('click', async () => {
        const result = await sendMsg({ type: 'deepseek_key_clear' });
        if (result?.error) return showMsg('deepseekMsg', result.error, 'error');
        input.value = '';
        renderState({ hasKey: false });
        showMsg('deepseekMsg', '本机 DeepSeek 密钥已删除', 'success');
    });

    model?.addEventListener('change', async () => {
        const result = await sendMsg({ type: 'deepseek_key_save', model: model.value });
        if (result?.error) return showMsg('deepseekMsg', result.error, 'error');
        renderState(result);
        showMsg('deepseekMsg', '模型已切换为 ' + model.value, 'success');
    });

    document.getElementById('deepseekTestBtn')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        const apiKey = input.value.trim();
        const original = button.textContent;
        button.disabled = true;
        button.textContent = '测试中…';
        try {
            if (apiKey) {
                const saved = await sendMsg({ type: 'deepseek_key_save', apiKey, model: model.value });
                if (saved?.error) throw new Error(saved.error);
                renderState(saved);
            }
            const result = await sendMsg({
                type: 'deepseek_key_test',
                apiKey: apiKey || undefined,
                model: model.value
            });
            if (!result?.ok) throw new Error(result?.error || '测试失败');
            input.value = '';
            await refresh();
            showMsg('deepseekMsg', `连接成功 · ${result.model} · ${result.ms} ms · 示例译文：${result.sample}`, 'success');
        } catch (error) {
            showMsg('deepseekMsg', error.message, 'error');
        } finally {
            button.disabled = false;
            button.textContent = original;
        }
    });
}

/* ── 语音识别（STT）本地密钥与服务 ── */
function initSttSettings() {
    const providerEl = document.getElementById('sttProvider');
    const keyBlock = document.getElementById('sttKeyBlock');
    const urlRow = document.getElementById('sttUrlRow');
    const urlInput = document.getElementById('sttApiUrl');
    const keyInput = document.getElementById('sttApiKey');
    const modelInput = document.getElementById('sttModel');
    const stateEl = document.getElementById('sttKeyState');
    const revealBtn = document.getElementById('sttRevealBtn');
    if (!providerEl || !keyInput) return;

    const DEFAULT_MODELS = {
        groq: 'whisper-large-v3-turbo',
        siliconflow: 'FunAudioLLM/SenseVoiceSmall',
        openai: 'whisper-1',
        custom: 'whisper-1',
        browser: ''
    };

    function syncVisibility(provider, resetModel = false) {
        if (keyBlock) keyBlock.style.display = provider === 'browser' ? 'none' : '';
        if (urlRow) urlRow.style.display = provider === 'custom' ? '' : 'none';
        const defaultModel = DEFAULT_MODELS[provider] || '';
        if (modelInput) {
            modelInput.placeholder = defaultModel || 'model';
            if (resetModel) modelInput.value = defaultModel;
        }
    }

    function renderState(status) {
        if (!status) return;
        if (status.provider) providerEl.value = status.provider;
        if (modelInput && status.model !== undefined) modelInput.value = status.model || DEFAULT_MODELS[providerEl.value] || '';
        if (urlInput && status.apiUrl && providerEl.value === 'custom') urlInput.value = status.apiUrl;
        syncVisibility(providerEl.value, false);
        if (stateEl) {
            const hasKey = Boolean(status.hasKey);
            stateEl.textContent = hasKey ? '已配置 ' + (status.masked || '') : '未配置';
            stateEl.className = 'sub-status ' + (hasKey ? 'active' : 'expired');
        }
    }

    async function refresh() {
        const status = await sendMsg({ type: 'stt_config_status' });
        if (!status?.error) renderState(status);
        return status;
    }

    window.refreshSttStatus = refresh;
    refresh();

    providerEl.addEventListener('change', async () => {
        const provider = providerEl.value;
        syncVisibility(provider, true);
        const saved = await sendMsg({
            type: 'stt_config_save',
            provider,
            model: modelInput?.value.trim() || DEFAULT_MODELS[provider] || '',
            apiUrl: urlInput?.value.trim() || ''
        });
        if (!saved?.error) renderState(saved);
    });

    revealBtn?.addEventListener('click', () => {
        const hidden = keyInput.type === 'password';
        keyInput.type = hidden ? 'text' : 'password';
        revealBtn.textContent = hidden ? '隐藏' : '显示';
    });

    document.getElementById('sttClearBtn')?.addEventListener('click', async () => {
        const result = await sendMsg({ type: 'stt_config_clear' });
        if (result?.error) return showMsg('sttMsg', result.error, 'error');
        keyInput.value = '';
        renderState(result);
        showMsg('sttMsg', '本机语音识别密钥已删除', 'success');
    });

    document.getElementById('sttTestBtn')?.addEventListener('click', async (event) => {
        const button = event.currentTarget;
        const provider = providerEl.value;
        const apiKey = keyInput.value.trim();
        const model = modelInput?.value.trim() || DEFAULT_MODELS[provider] || '';
        const apiUrl = urlInput?.value.trim() || '';
        const original = button.textContent;
        button.disabled = true;
        button.textContent = '测试中…';
        try {
            if (provider === 'custom') {
                if (!apiUrl) throw new Error('请先填写自定义接口地址 (URL)');
                const origin = new URL(apiUrl).origin + '/*';
                if (chrome.permissions?.request) {
                    const granted = await chrome.permissions.request({ origins: [origin] });
                    if (!granted) throw new Error('未授予自定义接口域名访问权限');
                }
            }
            const savePayload = { provider, model, apiUrl };
            if (apiKey) savePayload.apiKey = apiKey;
            const saved = await sendMsg({ type: 'stt_config_save', ...savePayload });
            if (saved?.error) throw new Error(saved.error);
            renderState(saved);

            const result = await sendMsg({
                type: 'stt_config_test',
                provider,
                apiKey: apiKey || undefined,
                model,
                apiUrl
            });
            if (!result?.ok) throw new Error(result?.error || '测试失败');
            keyInput.value = '';
            await refresh();
            showMsg('sttMsg', `连接成功 · ${result.provider} · ${result.model} · ${result.ms} ms`, 'success');
        } catch (error) {
            showMsg('sttMsg', error.message, 'error');
        } finally {
            button.disabled = false;
            button.textContent = original;
        }
    });
}

/* ── 性能与 Token 统计 ── */
function initPerfAndTokens() {
    const fmt = (n) => new Intl.NumberFormat().format(Math.max(0, Math.floor(Number(n) || 0)));

    function renderStats(s = {}) {
        const apiCalls = Number(s.apiCalls || 0);
        const cacheHits = Number(s.cacheHits || 0);
        const promptTokens = Number(s.promptTokens || 0);
        const cachedPromptTokens = Number(s.cachedPromptTokens || 0);
        const completionTokens = Number(s.completionTokens || 0);
        const totalTokens = promptTokens + completionTokens;
        const hitRate = promptTokens > 0 ? Math.round((cachedPromptTokens / promptTokens) * 100) : 0;

        const elCalls = document.getElementById('statApiCalls');
        const elHits = document.getElementById('statCacheHits');
        const elRate = document.getElementById('statHitRate');
        const elTotal = document.getElementById('statTotalTokens');
        const elCached = document.getElementById('statCachedTokens');

        if (elCalls) elCalls.textContent = fmt(apiCalls);
        if (elHits) elHits.textContent = fmt(cacheHits);
        if (elRate) elRate.textContent = hitRate + '%';
        if (elTotal) elTotal.textContent = fmt(totalTokens);
        if (elCached) elCached.textContent = fmt(cachedPromptTokens);
    }

    async function loadStats() {
        const res = await sendMsg({ type: 'get_token_stats' });
        if (res?.ok && res.stats) renderStats(res.stats);
    }

    loadStats();
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.tokenStats?.newValue) {
            renderStats(changes.tokenStats.newValue);
        }
    });

    document.getElementById('clearCacheBtn')?.addEventListener('click', async () => {
        const res = await sendMsg({ type: 'clear_translation_cache' });
        if (res?.ok) showMsg('perfMsg', '翻译缓存已清空', 'success');
        else showMsg('perfMsg', res?.error || '清空失败', 'error');
    });

    document.getElementById('resetStatsBtn')?.addEventListener('click', async () => {
        const res = await sendMsg({ type: 'reset_token_stats' });
        if (res?.ok) {
            renderStats(res.stats);
            showMsg('perfMsg', 'Token 统计已重置', 'success');
        }
    });
}

/* ── Utilities ── */
function sendMsg(msg) {
    return new Promise(resolve => {
        chrome.runtime.sendMessage(msg, resp => {
            if (chrome.runtime.lastError) resolve({ error: chrome.runtime.lastError.message });
            else resolve(resp || {});
        });
    });
}

function notifyContentScript(message) {
    chrome.tabs.query({ url: ['https://web.whatsapp.com/*', 'https://web.telegram.org/*'] }, tabs => {
        tabs.forEach(tab => chrome.tabs.sendMessage(tab.id, message).catch(() => {}));
    });
}

function showMsg(elementId, text, type) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.textContent = typeof WALocale !== 'undefined' ? WALocale.tr(text) : text;
    el.className = 'msg ' + (type || '');
    el.style.display = 'block';
    if (type === 'success' || type === 'info') {
        setTimeout(() => { el.style.display = 'none'; }, 3200);
    }
}

/* ── 客户联系人备份与导出 ── */
function initStatsAndBackup() {
    loadBackupStats();

    document.getElementById('backupExportCsv')?.addEventListener('click', exportContactsCsv);
    document.getElementById('backupExportVcf')?.addEventListener('click', exportContactsVcf);

    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.customerLanguageSettings) loadBackupStats();
    });
}

function loadBackupStats() {
    chrome.storage.local.get(['customerLanguageSettings'], (res) => {
        const map = res.customerLanguageSettings || {};
        const keys = Object.keys(map);
        const countries = new Set(keys.map(k => map[k] && map[k].country).filter(Boolean));

        const totalEl = document.getElementById('statTotalChats');
        const langEl = document.getElementById('statSavedLanguages');
        const countryEl = document.getElementById('statDetectedCountries');

        if (totalEl) totalEl.textContent = String(keys.length);
        if (langEl) langEl.textContent = String(keys.length);
        if (countryEl) countryEl.textContent = String(countries.size);
    });
}

function downloadBlob(content, mime, filename) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getCustomerMap(cb) {
    chrome.storage.local.get(['customerLanguageSettings'], (res) => {
        cb(res.customerLanguageSettings || {});
    });
}

function exportContactsCsv() {
    getCustomerMap((map) => {
        const rows = Object.entries(map);
        if (!rows.length) {
            showMsg('backupMsg', '暂无可导出的客户，请先在 WhatsApp 或 Telegram 中打开对话', 'info');
            return;
        }
        const cell = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
        const lines = ['客户号码/标识,识别国家,专属目标语言,当地货币,更新时间'];
        rows.forEach(([key, v]) => {
            lines.push([
                key,
                (v && v.country) || '',
                (v && v.targetLang) || '',
                (v && v.currency) || '',
                v && v.updatedAt ? new Date(v.updatedAt).toLocaleString('zh-CN') : ''
            ].map(cell).join(','));
        });
        downloadBlob('\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8', `lingowa-contacts-${Date.now()}.csv`);
        showMsg('backupMsg', `已导出 ${rows.length} 位客户联系人 (CSV)`, 'success');
    });
}

function exportContactsVcf() {
    getCustomerMap((map) => {
        const keys = Object.keys(map);
        if (!keys.length) {
            showMsg('backupMsg', '暂无可导出的客户，请先在 WhatsApp 或 Telegram 中打开对话', 'info');
            return;
        }
        let vcf = '';
        let count = 0;
        keys.forEach((raw) => {
            const clean = raw.replace(/[^0-9+]/g, '');
            if (!clean) return;
            const country = (map[raw] && map[raw].country) || '';
            vcf += 'BEGIN:VCARD\r\n';
            vcf += 'VERSION:3.0\r\n';
            vcf += `FN:Buyer ${clean}\r\n`;
            vcf += `TEL;TYPE=CELL:${clean}\r\n`;
            if (country) vcf += `NOTE:${country}\r\n`;
            vcf += 'END:VCARD\r\n';
            count++;
        });
        if (!count) {
            showMsg('backupMsg', '未找到可用的电话号码', 'info');
            return;
        }
        downloadBlob(vcf, 'text/vcard;charset=utf-8', `lingowa-buyers-${Date.now()}.vcf`);
        showMsg('backupMsg', `已导出 ${count} 位买家通讯录 (vCard)`, 'success');
    });
}
