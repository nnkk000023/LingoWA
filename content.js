/**
 * content.js
 * LingoWA — WhatsApp Web 实时对话翻译与语音助手核心脚本
 * 功能：
 *   1. 视口优先的实时双向文本翻译（Google / DeepSeek / DeepL）
 *   2. 客户语音消息转文字与翻译
 *   3. Lexical 输入框智能适配，支持翻译后发送
 */

(function () {
    'use strict';

    console.log("[LingoWA] 脚本已加载");

    // ─── 全局状态与配置 ──────────────────────────────────────────────
    let settings = {
        enabled: false,
        uiLang: "zh-CN",
        engine: "google",
        sourceLang: "auto",
        targetLang: "zh-CN",
        outboundLang: "en",
        autoTranslateOutbound: false,
        showOriginal: true,
        showCountryBar: true,       // 是否显示客户国家/时区/货币信息条
        translateOwnMessages: false, // 是否翻译自己发出的消息（默认关闭，省一半请求）
        autoTranscribeVoice: true,   // 是否自动转写并翻译客户新语音消息
        lazyTranslateViewport: true, // 视口优先懒加载翻译（滚动时按需翻译历史）
        contextAwareTranslation: true, // AI 翻译关联对话上下文
        transColor: "#0f766e",
        transFontSize: 13.5,
    };

    // 密钥/额度类错误的提示节流（避免每条消息都弹一次）
    let lastConfigErrorAt = 0;

    function applyDisplayThemeVars() {
        const root = document.documentElement;
        if (!root) return;
        const size = Number(settings.transFontSize) || 13.5;
        root.style.setProperty("--lw-trans-size", size + "px");

        const color = String(settings.transColor || "").trim().toLowerCase();
        const defaultColors = new Set(["", "#0f766e", "#128c7e", "#333333"]);
        if (!defaultColors.has(color)) {
            root.style.setProperty("--lw-trans-color", settings.transColor);
        } else {
            root.style.removeProperty("--lw-trans-color");
        }
        root.classList.toggle("lw-hide-original", settings.showOriginal === false);
    }

    /**
     * 多语言国际化快速调用
     */
    function t(key, params) {
        if (typeof whatsAppI18n !== "undefined" && whatsAppI18n.t) {
            return whatsAppI18n.t(key, params);
        }
        return key;
    }

    // ─── 本地离线持久化翻译数据库 (IndexedDB 主存 + storage.local 兜底) ───
    const DB_NAME = "LingoWACacheDB";
    const DB_VERSION = 1;
    const STORE_NAME = "translations";
    const IDB_MAX_RECORDS = 5000;

    class PersistentTranslationStorage {
        constructor() {
            this.db = null;
            this.writeCount = 0;
            this.readyPromise = this.initDB();
        }

        initDB() {
            return new Promise((resolve) => {
                if (typeof indexedDB === "undefined") {
                    console.warn("[LingoWA] 当前环境不支持 IndexedDB，将降级至 chrome.storage.local");
                    resolve(null);
                    return;
                }

                try {
                    const request = indexedDB.open(DB_NAME, DB_VERSION);
                    request.onupgradeneeded = (e) => {
                        const db = e.target.result;
                        if (!db.objectStoreNames.contains(STORE_NAME)) {
                            db.createObjectStore(STORE_NAME, { keyPath: "key" });
                        }
                    };
                    request.onsuccess = (e) => {
                        this.db = e.target.result;
                        resolve(this.db);
                    };
                    request.onerror = (e) => {
                        console.warn("[LingoWA] 打开 IndexedDB 失败:", e.target.error);
                        resolve(null);
                    };
                } catch (err) {
                    console.warn("[LingoWA] IndexedDB 初始化异常:", err);
                    resolve(null);
                }
            });
        }

        async loadAllToMemory(memoryMap) {
            await this.readyPromise;
            if (this.db) {
                await new Promise((resolve) => {
                    try {
                        const tx = this.db.transaction(STORE_NAME, "readonly");
                        const store = tx.objectStore(STORE_NAME);
                        const req = store.getAll();
                        req.onsuccess = () => {
                            const records = req.result || [];
                            for (const r of records) {
                                if (r.key && r.val) {
                                    memoryMap.set(r.key, r.val);
                                }
                            }
                            console.log(`[LingoWA] ⚡ 已载入 ${records.length} 条历史翻译记录`);
                            resolve();
                        };
                        req.onerror = () => resolve();
                    } catch (err) {
                        resolve();
                    }
                });
            }

            // 兼容旧版或 IndexedDB 不可用时的 storage.local 兜底数据
            try {
                await new Promise(resolve => chrome.storage.local.get(["persistent_trans_cache"], (res) => {
                    const localCache = res.persistent_trans_cache || {};
                    for (const [k, v] of Object.entries(localCache)) {
                        if (k && v && !memoryMap.has(k)) {
                            memoryMap.set(k, v);
                        }
                    }
                    resolve();
                }));
            } catch (e) {}
        }

        async save(key, val) {
            if (!key || !val) return;
            await this.readyPromise;

            if (this.db) {
                try {
                    const tx = this.db.transaction(STORE_NAME, "readwrite");
                    const store = tx.objectStore(STORE_NAME);
                    store.put({ key, val, time: Date.now() });
                    if (++this.writeCount % 200 === 0) {
                        this.pruneOldRecords();
                    }
                } catch (err) {}
                return;
            }

            this.scheduleLocalStorageSync(key, val);
        }

        pruneOldRecords() {
            if (!this.db) return;
            try {
                const tx = this.db.transaction(STORE_NAME, "readwrite");
                const store = tx.objectStore(STORE_NAME);
                const countReq = store.count();
                countReq.onsuccess = () => {
                    if (countReq.result <= IDB_MAX_RECORDS + 500) return;
                    const getReq = store.getAll();
                    getReq.onsuccess = () => {
                        const rows = (getReq.result || []).sort((a, b) => (a.time || 0) - (b.time || 0));
                        const toDelete = rows.length - IDB_MAX_RECORDS;
                        for (let i = 0; i < toDelete; i++) {
                            if (rows[i]?.key) store.delete(rows[i].key);
                        }
                    };
                };
            } catch (_) {}
        }

        async clear() {
            await this.readyPromise;
            if (this.db) {
                try {
                    const tx = this.db.transaction(STORE_NAME, "readwrite");
                    tx.objectStore(STORE_NAME).clear();
                } catch (_) {}
            }
            try { chrome.storage.local.remove(["persistent_trans_cache"]); } catch (_) {}
        }

        scheduleLocalStorageSync(key, val) {
            if (!this.syncQueue) this.syncQueue = {};
            this.syncQueue[key] = val;
            if (this.syncTimer) clearTimeout(this.syncTimer);

            this.syncTimer = setTimeout(() => {
                const batch = { ...this.syncQueue };
                this.syncQueue = {};
                chrome.storage.local.get(["persistent_trans_cache"], (res) => {
                    const localCache = res.persistent_trans_cache || {};
                    const entries = Object.entries(localCache);
                    if (entries.length > 2000) {
                        const trimmed = Object.fromEntries(entries.slice(-1500));
                        Object.assign(trimmed, batch);
                        chrome.storage.local.set({ persistent_trans_cache: trimmed });
                    } else {
                        Object.assign(localCache, batch);
                        chrome.storage.local.set({ persistent_trans_cache: localCache });
                    }
                });
            }, 3000);
        }
    }

    const persistentStorage = new PersistentTranslationStorage();

    // ─── 翻译缓存与请求平滑队列调度 ─────────────────────────────────
    const translationCache = new Map();
    const pendingTranslations = new Map();
    const cacheStats = { hits: 0, requests: 0 };
    const translationQueue = [];
    let activeQueueWorkers = 0;
    const MAX_QUEUE_WORKERS = 3;
    const failedCooldown = new Map();

    // 缓存带语言和提示词版本，避免更改设置后复用错误译文；旧的纯原文键不再使用。
    // 设置前缀只算一次：每次扫描要给上百个节点算缓存键，拼提示词是纯浪费。
    let cacheKeyPrefixCache = null;
    function invalidateCacheKeyPrefix() { cacheKeyPrefixCache = null; }
    function getCacheKeyPrefix() {
        if (!cacheKeyPrefixCache) {
            cacheKeyPrefixCache = JSON.stringify(["v3", settings.engine || "google", settings.sourceLang || "auto",
                settings.targetLang || "zh-CN", settings.aiSystemPrompt || "",
                (settings.engine === "deepseek" && settings.contextAwareTranslation !== false) ? "ctx1" : "ctx0"]);
        }
        return cacheKeyPrefixCache;
    }
    function normalizeCacheText(text) {
        return String(text || "").replace(/\r\n?/g, "\n").trim();
    }
    function getTranslationCacheKey(text) {
        return getCacheKeyPrefix() + "\u0000" + normalizeCacheText(text);
    }

    // 当前设置的指纹：命中说明这条消息已被处理过，扫描时可直接跳过。
    let settingsStampSig = "";
    function getSettingsStamp() {
        if (!settingsStampSig) {
            settingsStampSig = [
                settings.engine || "google", settings.sourceLang || "auto", settings.targetLang || "zh-CN",
                settings.translateOwnMessages ? 1 : 0, settings.contextAwareTranslation !== false ? 1 : 0,
                (settings.aiSystemPrompt || "").length
            ].join("|");
        }
        return settingsStampSig;
    }
    function invalidateSettingsStamp() { settingsStampSig = ""; }

    function markSpanSettled(span, kind) {
        if (!span) return;
        span.__waStampSig = getSettingsStamp();
        span.__waStampText = span.textContent;
        span.__waStampKind = kind;
    }

    /**
     * 值得翻译吗？纯表情/纯数字/纯标点/纯链接/纯邮箱/运单号翻不出任何东西，
     * 直接跳过能省掉整次 API 调用。
     */
    function needsTranslation(text) {
        const value = String(text || "").trim();
        if (!value) return false;
        if (/^(https?:\/\/|www\.)\S+$/i.test(value)) return false;
        if (/^\S+@\S+\.\S+$/.test(value)) return false;
        if (/^@[A-Za-z0-9_.-]+$/.test(value)) return false;
        if (!/\s/.test(value) && value.length >= 6 && /^[A-Za-z0-9_-]+$/.test(value)) {
            const digits = (value.match(/\d/g) || []).length;
            if (digits / value.length >= 0.5) return false;
        }
        return /\p{L}/u.test(value);
    }

    let lastInputText = "";
    let observer = null;
    let pollTimer = null;
    let activeClientKey = "";
    let activeClientTargetLang = "";
    let customerLanguageSettings = {};
    let clientInfoTimer = null;
    let scrollListenerAttached = false;
    let lastCountryClockAt = 0;
    const composingInputBoxes = new WeakSet();
    let imeComposing = false;
    let lastImeCompositionEndAt = 0;

    // ─── 初始化 ──────────────────────────────────────────────────────
    async function init() {
        console.log("[LingoWA] 正在启动服务...");
        try {
            await persistentStorage.loadAllToMemory(translationCache);
        } catch (e) {
            console.warn("[LingoWA] 缓存预热失败:", e);
        }
        await loadSettings();
        await loadCustomerLanguageSettings();

        // 只同步界面相关的设置键：
        // - 持久翻译缓存每次落盘都会触发 onChanged，不能让它反复作废扫描标记；
        // - DeepL / DeepSeek / STT 密钥只留在后台，绝不能被复制进网页里的 settings。
        const NON_SETTING_KEYS = new Set([
            "persistent_trans_cache", "customerLanguageSettings", "subscriptionStatus",
            "device_id", "deeplApiKey", "deepseekApiKey", "deepseekModel",
            "sttApiKey", "sttProvider", "sttModel", "sttApiUrl", "tokenStats"
        ]);
        chrome.storage.onChanged.addListener(changes => {
            let touched = false;
            for (const [key, val] of Object.entries(changes)) {
                if (NON_SETTING_KEYS.has(key)) continue;
                settings[key] = val.newValue;
                touched = true;
            }
            if (!touched) return;
            if (changes.uiLang && typeof whatsAppI18n !== "undefined" && whatsAppI18n.setLocale) {
                whatsAppI18n.setLocale(settings.uiLang || "zh-CN");
                const countryBar = document.getElementById("wa-client-country-banner");
                if (countryBar) delete countryBar.dataset.renderKey;
                updateActiveClientContext();
            }
            applyDisplayThemeVars();
            invalidateCacheKeyPrefix();
            invalidateSettingsStamp();
            syncControlBarUI();
            if (settings.enabled) {
                startScanning();
            } else {
                stopScanning();
            }
        });

        chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
            if (request.type === "SETTINGS_UPDATED" && request.settings) {
                settings = { ...settings, ...request.settings };
                applyDisplayThemeVars();
                invalidateCacheKeyPrefix();
                invalidateSettingsStamp();
                syncControlBarUI();
                if (settings.enabled) {
                    startScanning();
                } else {
                    stopScanning();
                }
                sendResponse({ success: true });
            } else if (request.type === "CLEAR_CACHE") {
                translationCache.clear();
                failedCooldown.clear();
                invalidateSettingsStamp();
                persistentStorage.clear().then(() => {
                    document.querySelectorAll(".wa-trans-result").forEach(el => el.remove());
                    document.querySelectorAll("[data-wa-has-trans]").forEach(el => el.removeAttribute("data-wa-has-trans"));
                    document.querySelectorAll(".wa-voice-panel").forEach(panel => {
                        delete panel.dataset.renderedCacheKey;
                        const res = panel.querySelector(".wa-voice-result");
                        if (res) { res.replaceChildren(); res.hidden = true; }
                        const btn = panel.querySelector(".wa-voice-btn");
                        if (btn) btn.textContent = t("voice_transcribe");
                    });
                    if (settings.enabled) scanAndTranslate(true);
                    sendResponse({ success: true });
                });
                return true;
            }
        });

        document.addEventListener("visibilitychange", () => {
            if (!settings.enabled) return;
            if (document.hidden) {
                stopScanning();
            } else {
                startScanning();
            }
        });

        setupInputListener();

        if (settings.enabled && !document.hidden) {
            startScanning();
        }
    }

    async function loadCustomerLanguageSettings() {
        return new Promise(resolve => chrome.storage.local.get(['customerLanguageSettings'], result => {
            customerLanguageSettings = result.customerLanguageSettings || {};
            resolve();
        }));
    }

    function getCurrentClientInfo() {
        let title = "";
        const header = document.querySelector('header[data-testid="conversation-header"]') || document.querySelector('header');
        if (header) {
            title = header.querySelector('span[data-testid="conversation-info-header-chat-title"], div[role="button"] span[dir="auto"], div._amig span')?.textContent?.trim() || '';
        }

        // 标题被「在线 / 输入中」等状态文本占用时，退回输入框 aria-label 提取号码
        if (!title || /online|typing|在线|输入中/i.test(title)) {
            const label = getInputBox()?.getAttribute("aria-label") || "";
            const m = label.match(/\+[\d\s\-()]{7,}/);
            if (m) title = m[0];
        }
        if (!title) return null;

        const phoneMatch = title.match(/\+[\d\s\-()]{7,}/);
        const phone = phoneMatch ? phoneMatch[0].replace(/[\s\-()]/g, "") : "";
        const clientKey = phone || title;

        // 解析客户所属国家 / 时区 / 货币
        let country = null;
        if (phone && typeof parseCountryFromPhone === "function") {
            country = parseCountryFromPhone(phone);
        }

        return { clientKey, phone, name: title, country };
    }

    /**
     * 定期巡检当前打开的会话：更新客户国家条与专属目标语言
     */
    function updateActiveClientContext() {
        const info = getCurrentClientInfo();
        const bar = document.getElementById("wa-client-country-banner");

        if (!info || !info.clientKey) {
            if (bar) bar.style.display = "none";
            return;
        }

        const changed = info.clientKey !== activeClientKey;
        activeClientKey = info.clientKey;

        // 切换客户时立即重扫该会话的历史消息
        if (changed) {
            seedVoiceBaselineForChat(activeClientKey);
            scanAndTranslate(true);
        }

        // 回复语言独立于号码国家；只使用客户偏好、客户原文识别或默认发送语言。
        const saved = customerLanguageSettings[activeClientKey];
        if (saved?.targetLang) {
            activeClientTargetLang = saved.targetLang;
        } else {
            activeClientTargetLang = settings.outboundLang || "en";
        }

        syncOutboundLanguageSelector();
        void detectCustomerLanguage(info);
        if (settings.showCountryBar === false) {
            if (bar) bar.style.display = "none";
            return;
        }
        renderCountryInfoBar(info);
    }

    const customerLanguageSamples = new Map();

    function syncOutboundLanguageSelector() {
        const select = document.querySelector(".wa-btn-lang-select");
        if (select) select.value = activeClientTargetLang || settings.outboundLang || "en";
    }

    function saveCustomerLanguage(clientKey, targetLang, source) {
        customerLanguageSettings[clientKey] = { ...customerLanguageSettings[clientKey], targetLang, source, updatedAt: Date.now() };
        chrome.storage.local.set({ customerLanguageSettings });
        if (clientKey === activeClientKey) {
            activeClientTargetLang = targetLang;
            syncOutboundLanguageSelector();
        }
    }

    // 只检测收到的原文，排除自己的消息、引用、译文和短问候；识别结果按客户锁定。
    async function detectCustomerLanguage(info) {
        const saved = customerLanguageSettings[info.clientKey];
        if (saved?.targetLang || !chrome.i18n?.detectLanguage) return;
        const nodes = document.querySelectorAll('.message-in [data-pre-plain-text], [data-id^="false_"] [data-pre-plain-text]');
        const texts = [...new Set([...nodes].filter(node => !node.closest('[data-testid="quoted-message"], [data-wa-quote-container="true"], .quoted-mention'))
            .map(node => getCleanOriginalText(node, { excludeQuote: true })).filter(text => text.replace(/[^\p{L}]/gu, '').length >= 20))].slice(-3);
        const sample = texts.join("\n").slice(-3000);
        if (sample.replace(/[^\p{L}]/gu, '').length < 40 || customerLanguageSamples.get(info.clientKey) === sample) return;
        customerLanguageSamples.set(info.clientKey, sample);
        try {
            const result = await new Promise(resolve => chrome.i18n.detectLanguage(sample, resolve));
            const top = result?.languages?.[0];
            if (!result?.isReliable || !top || top.percentage < 70) return;
            const code = SUPPORTED_LANGS.find(l => l.code === top.language)?.code ||
                SUPPORTED_LANGS.find(l => l.code.split('-')[0] === top.language.split('-')[0])?.code;
            // 异步完成后复查会话与手动选择，避免旧客户结果覆盖新客户。
            if (!code || activeClientKey !== info.clientKey || customerLanguageSettings[info.clientKey]?.targetLang) return;
            saveCustomerLanguage(info.clientKey, code, "detected");
            if (settings.showCountryBar !== false) renderCountryInfoBar(info);
        } catch (error) {
            customerLanguageSamples.delete(info.clientKey);
        }
    }

    /**
     * 渲染聊天窗口顶部的客户国家 / 时区 / 货币信息条
     */
    function renderCountryInfoBar(clientInfo) {
        let bar = document.getElementById("wa-client-country-banner");
        if (!bar) {
            bar = document.createElement("div");
            bar.id = "wa-client-country-banner";
            bar.className = "wa-client-country-banner";

            // 优先挂在会话 Header 下方，保证始终位于聊天区顶部
            const header = document.querySelector('header[data-testid="conversation-header"]') || document.querySelector('header');
            if (header && header.parentElement) {
                header.parentElement.insertBefore(bar, header.nextSibling);
            } else {
                const mainPanel = document.getElementById("main") || document.querySelector('[data-testid="conversation-panel-wrapper"]');
                if (mainPanel) mainPanel.prepend(bar);
                else document.body.appendChild(bar);
            }
        }

        bar.style.display = "flex";

        const country = clientInfo.country;
        const countryFlag = country?.flag || "🌐";
        const countryName = country?.countryZh ? `${country.countryZh} (${country.countryEn})` : t("unknown_region");
        const currency = country ? `${country.currency} (${country.currencySymbol || ""})` : "USD ($)";

        // 当地时间与商务时段判断
        let timeDisplay = "--:--";
        let workingTag = "";
        if (country?.timeZone && typeof getLocalTimeByTimeZone === "function") {
            const tData = getLocalTimeByTimeZone(country.timeZone);
            timeDisplay = `${tData.timeStr} (${tData.dateStr})`;
            workingTag = tData.isWorkingHours
                ? `<span class="wa-status-badge work" title="当地正处于标准商务工作时间">工作中</span>`
                : `<span class="wa-status-badge rest" title="当地处于非工作时间或深夜，建议谨慎打扰">休息中</span>`;
        }

        const langOptionsHtml = SUPPORTED_LANGS.map(l =>
            `<option value="${l.code}" ${l.code === activeClientTargetLang ? "selected" : ""}>${l.name}</option>`
        ).join("");

        // 仅在首次渲染或客户/语言变化时重建 DOM：每 1.5s 无脑重建会强制关闭
        // 用户正在展开的语言下拉，也会丢失焦点。
        const renderKey = `${clientInfo.clientKey}|${activeClientTargetLang}`;
        if (bar.dataset.renderKey === renderKey) {
            const now = Date.now();
            if (now - lastCountryClockAt >= 30000) {
                lastCountryClockAt = now;
                const timeEl = bar.querySelector(".wa-cbar-time");
                if (timeEl) timeEl.innerHTML = `${t("local_time")}: <strong>${timeDisplay}</strong> ${workingTag}`;
            }
            return;
        }
        lastCountryClockAt = Date.now();
        bar.dataset.renderKey = renderKey;

        bar.innerHTML = `
            <div class="wa-cbar-left">
                <span class="wa-cbar-flag">${countryFlag}</span>
                <span class="wa-cbar-country">${escapeHtml(countryName)}</span>
                <span class="wa-cbar-divider">|</span>
                <span class="wa-cbar-time">${t("local_time")}: <strong>${timeDisplay}</strong> ${workingTag}</span>
                <span class="wa-cbar-divider">|</span>
                <span class="wa-cbar-currency">${t("currency")}: <strong>${escapeHtml(currency)}</strong></span>
            </div>
            <div class="wa-cbar-right">
                <label for="wa-client-lang-select" class="wa-cbar-lang-label">${t("customer_language")}:</label>
                <select id="wa-client-lang-select" class="wa-cbar-lang-select">
                    ${langOptionsHtml}
                </select>
            </div>
        `;

        // 切换后持久化该客户的语言偏好
        const select = bar.querySelector("#wa-client-lang-select");
        if (select) {
            select.onchange = (e) => {
                const newLang = e.target.value;
                activeClientTargetLang = newLang;
                customerLanguageSettings[activeClientKey] = {
                    targetLang: newLang,
                    source: "manual",
                    country: country?.countryZh || "",
                    currency: country?.currency || "USD",
                    updatedAt: Date.now()
                };
                chrome.storage.local.set({ customerLanguageSettings });
                syncOutboundLanguageSelector();
                showToast(`已为该客户锁定目标语言：${getLangDisplayName(newLang)}`, "info");
            };
        }
    }

    /**
     * 侧边栏会话列表注入国家国旗徽章
     */
    function renderChatListCountryBadges() {
        if (settings.showCountryBar === false) return;
        const sidePanel = document.getElementById("side") || document.querySelector('[data-testid="chat-list"]');
        if (!sidePanel || typeof parseCountryFromPhone !== "function") return;

        const chatRows = sidePanel.querySelectorAll('div[role="listitem"], div[role="row"], div._ak8l, div[data-testid="cell-frame-container"]');
        chatRows.forEach(row => {
            if (row.dataset.waCountryHooked) return;
            const phoneMatch = (row.textContent || "").match(/\+[\d\s\-()]{7,}/);
            if (!phoneMatch) return;
            const country = parseCountryFromPhone(phoneMatch[0]);
            if (!country?.flag) return;

            const titleContainer = row.querySelector('span[data-testid="cell-frame-title"]') || row.querySelector('span[dir="auto"]') || row;
            if (!titleContainer || titleContainer.querySelector(".wa-chat-country-flag")) return;

            const flagSpan = document.createElement("span");
            flagSpan.className = "wa-chat-country-flag";
            flagSpan.textContent = ` ${country.flag}`;
            flagSpan.title = `${country.countryZh} (${country.countryEn}) | ${country.currency}`;
            titleContainer.appendChild(flagSpan);
            row.dataset.waCountryHooked = "1";
        });
    }

    async function loadSettings() {
        return new Promise(resolve => {
            chrome.storage.sync.get(
                {
                    enabled: false,
                    uiLang: "zh-CN",
                    engine: "google",
                    sourceLang: "auto",
                    targetLang: "zh-CN",
                    outboundLang: "en",
                    autoTranslateOutbound: false,
                    showOriginal: true,
                    showCountryBar: true,
                    translateOwnMessages: false,
                    autoTranscribeVoice: true,
                    lazyTranslateViewport: true,
                    contextAwareTranslation: true,
                    transColor: "#0f766e",
                    transFontSize: 13.5,
                },
                (result) => {
                    settings = result;
                    applyDisplayThemeVars();

                    if (typeof whatsAppI18n !== "undefined" && whatsAppI18n.setLocale) {
                        whatsAppI18n.setLocale(settings.uiLang || "zh-CN");
                    }

                    resolve();
                }
            );
        });
    }

    function isOwnInjectedNode(node) {
        const el = node?.nodeType === 1 ? node : node?.parentElement;
        if (!el || !el.closest) return false;
        return Boolean(el.closest(
            ".wa-trans-result, .wa-voice-panel, .wa-trans-toast, .wa-trans-preview-toast, #wa-client-country-banner, #wa-trade-action-bar, #wa-call-captions"
        ));
    }

    const onViewportScrollScan = debounce(() => {
        if (settings.enabled && settings.lazyTranslateViewport !== false) {
            scanAndTranslate(false);
        }
    }, 180);

    function handleCaptureScroll(e) {
        if (!settings.enabled || settings.lazyTranslateViewport === false) return;
        const target = e.target;
        if (target && target.nodeType === 1 && target.closest?.("#main")) {
            onViewportScrollScan();
        }
    }

    // ─── 扫描控制 ──────────────────────────────────────────────────
    function startScanning() {
        if (!observer) {
            const debouncedScan = debounce(() => {
                if (settings.enabled) scanAndTranslate();
            }, 120);
            observer = new MutationObserver((mutations) => {
                if (!settings.enabled) return;
                // 过滤插件自身注入 DOM 触发的变更，避免无效重扫
                const hasExternalMutation = mutations.some((m) => {
                    if (m.type === "childList" && m.addedNodes.length > 0) {
                        for (const n of m.addedNodes) {
                            if (!isOwnInjectedNode(n)) return true;
                        }
                        return false;
                    }
                    return !isOwnInjectedNode(m.target);
                });
                if (hasExternalMutation) debouncedScan();
            });
            observer.observe(document.body, { childList: true, subtree: true });
        }

        if (!scrollListenerAttached) {
            document.addEventListener("scroll", handleCaptureScroll, { capture: true, passive: true });
            scrollListenerAttached = true;
        }

        if (!pollTimer) {
            pollTimer = setInterval(() => {
                if (settings.enabled && !document.hidden) {
                    scanAndTranslate();
                    updateActiveClientContext();
                }
            }, 4000);
        }

        if (!clientInfoTimer) {
            clientInfoTimer = setInterval(() => {
                if (settings.enabled && !document.hidden) {
                    updateActiveClientContext();
                    renderChatListCountryBadges();
                }
            }, 1200);
        }

        setTimeout(scanAndTranslate, 250);
        setTimeout(updateActiveClientContext, 400);
    }

    function stopScanning() {
        if (observer) {
            observer.disconnect();
            observer = null;
        }
        if (scrollListenerAttached) {
            document.removeEventListener("scroll", handleCaptureScroll, { capture: true });
            scrollListenerAttached = false;
        }
        if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
        }
        if (clientInfoTimer) {
            clearInterval(clientInfoTimer);
            clientInfoTimer = null;
        }
    }

    function isNearViewport(el, bounds, marginPx = 450) {
        if (!el || !el.getBoundingClientRect) return true;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return rect.bottom >= (bounds.top - marginPx) && rect.top <= (bounds.bottom + marginPx);
    }

    // ─── 消息发现与翻译 ──────────────────────────────────────────
    function scanAndTranslate(force = false) {
        if (!settings.enabled) return;

        if (force) {
            failedCooldown.clear();
            // 强制扫描也保留在途标记，避免重复计费请求。
        }

        // 只在会话面板内查找：文档级扫描会把侧栏、头部、输入框里的
        // 每一个 span[dir] 都当成候选（长聊天可达上千个），纯属浪费。
        const root = document.getElementById("main") || document.body;
        if (!root) return;

        const bubbleCandidates = root.querySelectorAll(
            'div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out'
        );
        const bubbles = new Set();
        for (const el of bubbleCandidates) {
            if (el.closest("#side, [data-testid='chat-list'], [role='navigation'], footer, header, [data-testid='conversation-header']")) continue;
            const canonical = el.closest('div[data-id]') || el.closest('div[data-testid="msg-container"]') || el;
            if (!canonical.closest("#side, [data-testid='chat-list'], [role='navigation'], footer, header, [data-testid='conversation-header']")) {
                bubbles.add(canonical);
            }
        }
        // 兜底：若存在带 data-pre-plain-text 但无 data-id/msg-container 的行
        for (const pre of root.querySelectorAll('[data-pre-plain-text]')) {
            if (pre.closest("#side, [data-testid='chat-list'], [role='navigation'], footer, header, [data-testid='conversation-header']")) continue;
            const canonical = pre.closest('div[data-id], div[data-testid="msg-container"], div[role="row"], div.message-in, div.message-out') || pre.parentElement;
            if (canonical) bubbles.add(canonical);
        }

        const stampSig = getSettingsStamp();
        const useLazy = settings.lazyTranslateViewport !== false && !force;
        const rootRect = root.getBoundingClientRect ? root.getBoundingClientRect() : null;
        const bounds = rootRect && rootRect.height > 100
            ? { top: Math.max(0, rootRect.top), bottom: Math.min(window.innerHeight, rootRect.bottom) }
            : { top: 0, bottom: window.innerHeight };

        const chronologicalBubbles = Array.from(bubbles);
        const indexMap = new Map();
        chronologicalBubbles.forEach((b, idx) => indexMap.set(b, idx));

        // 自底向上遍历，优先翻译当前视口内最新消息
        const bubbleList = chronologicalBubbles.slice().reverse();

        for (const bubble of bubbleList) {
            if (useLazy && !isNearViewport(bubble, bounds, 450)) {
                continue;
            }
            const orderHint = indexMap.get(bubble) ?? 0;

            const quote = findQuotedTarget(bubble);
            if (quote) {
                processTranslatableTarget(bubble, quote.span, {
                    role: "quote",
                    mountContainer: quote.container,
                    stampSig,
                    orderHint,
                    chronologicalBubbles
                });
            }

            const body = findBodyTarget(bubble);
            if (body) {
                processTranslatableTarget(bubble, body.span, {
                    role: "body",
                    mountContainer: body.mountContainer,
                    stampSig,
                    orderHint,
                    chronologicalBubbles
                });
            }

            if (!bubble.__waNotVoice && typeof processVoiceBubble === "function") {
                processVoiceBubble(bubble);
            }
        }
    }

    /**
     * 收集对话上下文（仅在 DeepSeek 且开启 contextAwareTranslation 时生效）
     */
    function collectConversationContext(anchorBubble = null, maxMessages = 4, precomputedBubbles = null) {
        if (settings.contextAwareTranslation === false || settings.engine !== "deepseek") {
            return "";
        }

        let list = precomputedBubbles;
        if (!list) {
            const root = document.getElementById("main");
            if (!root) return "";
            const set = new Set();
            for (const el of root.querySelectorAll('div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out')) {
                if (el.closest("#side, [data-testid='chat-list'], [role='navigation'], footer, header, [data-testid='conversation-header']")) continue;
                const canonical = el.closest('div[data-id]') || el.closest('div[data-testid="msg-container"]') || el;
                set.add(canonical);
            }
            list = Array.from(set);
        }

        let endIdx = list.length - 1;
        if (anchorBubble) {
            const found = list.indexOf(anchorBubble);
            if (found >= 0) endIdx = found - 1;
        }

        const lines = [];
        for (let i = endIdx; i >= 0 && lines.length < maxMessages; i--) {
            const b = list[i];
            if (!b || !b.isConnected) continue;
            const bodyTarget = findBodyTarget(b);
            if (!bodyTarget?.span) continue;
            const snippet = getCleanOriginalText(bodyTarget.span, { excludeQuote: true }).replace(/\s+/g, " ").trim();
            if (!snippet) continue;
            const speaker = isOutboundBubble(b) ? "Me" : "Customer";
            lines.unshift(`${speaker}: ${snippet.slice(0, 160)}`);
        }

        if (anchorBubble) {
            const quoted = findQuotedTarget(anchorBubble);
            if (quoted?.span) {
                const qText = getCleanOriginalText(quoted.span).replace(/\s+/g, " ").trim();
                if (qText) {
                    lines.push(`[Quoted]: ${qText.slice(0, 160)}`);
                }
            }
        }

        let joined = lines.join("\n");
        if (joined.length > 800) {
            joined = joined.slice(-800);
            const firstNl = joined.indexOf("\n");
            if (firstNl > 0) joined = joined.slice(firstNl + 1);
        }
        return joined;
    }

    /**
     * 深度提取元素中的纯净原文（隔离剔除注入的翻译、语音面板、元数据及折叠按钮文本）
     */
    function getCleanOriginalText(el, options = {}) {
        if (!el) return "";
        if (el.closest?.(".wa-trans-result, [data-wa-trans], .wa-trans-text, .wa-trans-badge, .wa-voice-panel, [data-wa-voice]")) {
            return "";
        }

        const clone = el.cloneNode(true);
        const stripSelectors = [
            ".wa-trans-result", "[data-wa-trans]", ".wa-trans-text", ".wa-trans-badge",
            ".wa-voice-panel", "[data-wa-voice]",
            "[data-testid='msg-meta']", "[class*='bubble-meta']", "[data-icon]",
            "span[role='button']:not([data-icon])", "button[class*='read-more']"
        ];
        if (options.excludeQuote) {
            stripSelectors.push("[data-testid='quoted-message']", "[data-wa-quote-container='true']", ".quoted-mention");
        }
        clone.querySelectorAll?.(stripSelectors.join(", ")).forEach(e => e.remove());

        clone.querySelectorAll?.("br").forEach(br => br.replaceWith("\n"));

        let cleaned = (clone.textContent || "").trim();
        if (!cleaned && el.isConnected && !options.excludeQuote) {
            cleaned = (el.innerText || el.textContent || "").trim();
        }

        cleaned = cleaned.replace(/\s*(\.\.\.|\u2026)?\s*(read\s*more|查看更多|展开|leer\s*m[aá]s|ler\s*mais|leia\s*mais|mehr anzeigen|voir plus)$/i, "").trim();
        return cleaned;
    }

    function collectLeafTextElements(root) {
        if (!root) return [];
        const rawNodes = [...root.querySelectorAll('span[dir="ltr"], span[dir="rtl"], span[dir="auto"], p[dir="ltr"], p[dir="rtl"], p[dir="auto"]')]
            .filter(el => !el.closest('.wa-trans-result, [data-wa-trans], .wa-voice-panel, [data-wa-voice], [data-icon], [data-testid="msg-meta"], [class*="bubble-meta"]'));
        return rawNodes.filter(el => {
            if (rawNodes.some(other => other !== el && el.contains(other))) return false;
            return Boolean(getCleanOriginalText(el));
        });
    }

    function findQuotedTarget(bubble) {
        if (!bubble) return null;
        let container = bubble.querySelector('[data-testid="quoted-message"]');

        if (!container) {
            const mention = bubble.querySelector('.quoted-mention');
            if (mention && !mention.closest('.wa-trans-result, [data-wa-trans]')) {
                const cand = mention.closest('[data-testid="quoted-message"], div[role="button"], div[class*="quoted"]') || mention.parentElement;
                if (cand && cand !== bubble && bubble.contains(cand) && !cand.querySelector('[data-pre-plain-text]')) {
                    container = cand;
                }
            }
        }

        if (!container) {
            const btns = bubble.querySelectorAll('div[role="button"]');
            for (const btn of btns) {
                if (btn === bubble || btn.closest('[data-pre-plain-text]') || btn.querySelector('[data-pre-plain-text]')) continue;
                if (btn.querySelector('[data-icon="audio-play"], [data-icon="audio-pause"], [data-icon="ptt-play"], [data-icon="ptt-pause"], [data-icon="media-play"], [data-icon="media-download"], audio, video, input[type="range"], [role="slider"]')) continue;
                const btnText = (btn.textContent || "").trim();
                if (/read\s*more|查看更多|展开/i.test(btnText) && btnText.length < 20) continue;
                const label = btn.getAttribute("aria-label") || "";
                const isQuotedLabel = /quoted|reply|引用|回复/i.test(label);
                const leafs = collectLeafTextElements(btn);
                if (isQuotedLabel || leafs.length >= 2) {
                    container = btn;
                    break;
                }
            }
        }

        if (!container || !bubble.contains(container)) return null;
        container.dataset.waQuoteContainer = "true";

        // 优先提取引用正文节点（跳过发送者名字）
        const directMatches = [...container.querySelectorAll('[data-testid="quoted-msg-text"], span.quoted-mention')]
            .filter(el => !el.closest('.wa-trans-result, [data-wa-trans]') && getCleanOriginalText(el));
        if (directMatches.length > 0) {
            const preferred = directMatches.find(el => el.matches('[data-testid="quoted-msg-text"]')) || directMatches[directMatches.length - 1];
            return { container, span: preferred };
        }

        const leafs = collectLeafTextElements(container);
        if (leafs.length >= 2) {
            // 跳过首行发送者名字，取第一条包含实际文字内容的引用正文
            for (let i = 1; i < leafs.length; i++) {
                const txt = getCleanOriginalText(leafs[i]);
                if (txt && !/^\d{1,2}:\d{2}$/.test(txt) && needsTranslation(txt)) {
                    return { container, span: leafs[i] };
                }
            }
            return { container, span: leafs[1] };
        }

        return null;
    }

    function findBodyTarget(bubble) {
        if (!bubble) return null;

        const readMoreBtns = bubble.querySelectorAll(
            'span[role="button"]:not([data-icon]), [class*="read-more"], button.read-more'
        );
        for (const readMoreBtn of readMoreBtns) {
            if (readMoreBtn.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) continue;
            const btnText = (readMoreBtn.innerText || readMoreBtn.textContent || "").trim();
            if (/read\s*more|查看更多|展开|leer\s*m[aá]s|ler\s*mais|leia\s*mais|mehr anzeigen|voir plus/i.test(btnText)) {
                try { readMoreBtn.click(); } catch (e) {}
            }
        }

        const isExcluded = (el) => Boolean(el.closest(
            '[data-testid="quoted-message"], [data-wa-quote-container="true"], .quoted-mention, ' +
            '.wa-trans-result, [data-wa-trans], .wa-voice-panel, [data-wa-voice], ' +
            '[data-testid="msg-meta"], [class*="bubble-meta"], header, footer, #side'
        ));

        const primarySelectors = [
            '[data-pre-plain-text] span.selectable-text',
            '[data-pre-plain-text]',
        ];
        for (const sel of primarySelectors) {
            for (const el of bubble.querySelectorAll(sel)) {
                if (isExcluded(el)) continue;
                if (getCleanOriginalText(el, { excludeQuote: true })) {
                    let mountContainer = el.closest('[class*="copyable-text"]') || el.parentElement || bubble;
                    if (mountContainer.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) {
                        mountContainer = bubble;
                    }
                    return { span: el, mountContainer };
                }
            }
        }

        const fallbackSelectors = [
            'span.selectable-text',
            'span.copyable-text',
            'div.copyable-text span[dir]',
            'div.copyable-text p',
            'p.selectable-text',
            'span._ao3e',
            'span[dir="ltr"]',
            'span[dir="rtl"]',
            'p[dir="ltr"]',
            'p[dir="rtl"]',
        ];
        for (const sel of fallbackSelectors) {
            for (const el of bubble.querySelectorAll(sel)) {
                if (isExcluded(el) || el.closest('button, [role="button"]')) continue;
                if (getCleanOriginalText(el, { excludeQuote: true })) {
                    let mountContainer = el.closest('[class*="copyable-text"]') || el.parentElement || bubble;
                    if (mountContainer.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) {
                        mountContainer = bubble;
                    }
                    return { span: el, mountContainer };
                }
            }
        }

        return null;
    }

    function findExistingTranslation(bubble, mountContainer, role) {
        if (role === "quote") {
            return (mountContainer || bubble).querySelector('.wa-trans-result[data-wa-trans="quote"]');
        }
        const candidates = bubble.querySelectorAll('.wa-trans-result[data-wa-trans="body"], .wa-trans-result[data-wa-trans="true"]');
        for (const el of candidates) {
            if (!el.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) {
                return el;
            }
        }
        return null;
    }

    /**
     * 处理单个可翻译目标（支持消息正文与引用回复内容独立翻译）
     */
    function processTranslatableTarget(bubble, span, { role = "body", mountContainer = null, stampSig = "", orderHint = null, chronologicalBubbles = null } = {}) {
        if (!bubble || !span) return null;

        // 已按当前设置处理过、且文本没变：直接返回，不再 clone / 正则 / 查询。
        if (stampSig && span.__waStampSig === stampSig && span.__waStampText === span.textContent) {
            if (span.__waStampKind === "skipped") return null;
            if (findExistingTranslation(bubble, mountContainer, role)) return null;
        }

        // 自己发出的消息正文默认不翻译，但引用客户的 foreign 原文仍需翻译。
        if (role === "body" && !settings.translateOwnMessages && isOutboundBubble(bubble)) {
            markSpanSettled(span, "skipped");
            return null;
        }

        const rawText = getCleanOriginalText(span, { excludeQuote: role === "body" });
        if (!rawText || rawText.length < 1) return null;

        // 纯表情 / 纯数字 / 纯链接等没有可翻译内容，省掉整次请求。
        if (!needsTranslation(rawText)) {
            markSpanSettled(span, "skipped");
            return rawText;
        }

        const cacheKey = getTranslationCacheKey(rawText);
        const existingTrans = findExistingTranslation(bubble, mountContainer, role);
        if (existingTrans) {
            const recordedLen = parseInt(existingTrans.getAttribute("data-original-len") || "0", 10);
            if (existingTrans.getAttribute("data-cache-key") !== cacheKey || rawText.length > recordedLen + 15) {
                existingTrans.remove();
            } else {
                markSpanSettled(span, "translated");
                return rawText;
            }
        }

        if (isPureChinese(rawText) && /^(zh|zh-CN|zh-TW)$/i.test(settings.targetLang || "zh-CN")) {
            markSpanSettled(span, "skipped");
            return rawText;
        }

        if (translationCache.has(cacheKey)) {
            cacheStats.hits++;
            console.debug("[LingoWA] 缓存命中", { hits: cacheStats.hits, requests: cacheStats.requests });
            injectTranslationUI(bubble, span, translationCache.get(cacheKey), rawText.length, { role, mountContainer });
            return rawText;
        }

        const lastFail = failedCooldown.get(cacheKey);
        if (lastFail && (Date.now() - lastFail < 60000)) {
            return rawText;
        }

        const context = collectConversationContext(bubble, 4, chronologicalBubbles);
        const targetDesc = { bubble, span, rawText, role, mountContainer, context, orderHint };
        if (pendingTranslations.has(cacheKey)) {
            const waiting = pendingTranslations.get(cacheKey);
            if (!waiting.some(item => item.span === span && item.role === role)) {
                waiting.push(targetDesc);
            }
            return rawText;
        }
        pendingTranslations.set(cacheKey, [targetDesc]);

        enqueueTranslationTask(rawText, cacheKey, context, orderHint);
        return rawText;
    }

    /**
     * 将翻译任务推入调度队列并触发消费
     */
    function enqueueTranslationTask(rawText, cacheKey, context = "", orderHint = null) {
        translationQueue.push({ rawText, cacheKey, context, orderHint });
        processTranslationQueue();
    }

    /**
     * 平滑消费翻译队列（最多三个任务，与后台并发上限一致）
     */
    function processTranslationQueue() {
        while (activeQueueWorkers < MAX_QUEUE_WORKERS && translationQueue.length > 0) {
            runTranslationWorker();
        }
    }

    async function runTranslationWorker() {
        activeQueueWorkers++;
        try {
            while (translationQueue.length > 0) {
                const task = translationQueue.shift();
                if (!task) break;
                const { rawText, cacheKey, context, orderHint } = task;
                const waitingTargets = pendingTranslations.get(cacheKey) || [];
                const liveTargets = waitingTargets.filter(t => t.bubble?.isConnected && t.span?.isConnected);

                if (!settings.enabled || cacheKey !== getTranslationCacheKey(rawText) || !liveTargets.length) {
                    pendingTranslations.delete(cacheKey);
                    continue;
                }

                if (translationCache.has(cacheKey)) {
                    const cached = translationCache.get(cacheKey);
                    for (const t of liveTargets) {
                        injectTranslationUI(t.bubble, t.span, cached, t.rawText.length, { role: t.role, mountContainer: t.mountContainer });
                    }
                    pendingTranslations.delete(cacheKey);
                    continue;
                }

                try {
                    // 本地语言同语种检测：原文与目标语言相同时直接跳过 API 请求，零 Token 消耗
                    const targetBase = String(settings.targetLang || "zh-CN").split("-")[0].toLowerCase();
                    if (chrome.i18n?.detectLanguage && rawText.replace(/[^\p{L}]/gu, "").length >= 25) {
                        const detected = await new Promise(resolve => chrome.i18n.detectLanguage(rawText.slice(0, 600), resolve)).catch(() => null);
                        const top = detected?.languages?.[0];
                        if (detected?.isReliable && top && top.percentage >= 85 && String(top.language || "").split("-")[0].toLowerCase() === targetBase) {
                            translationCache.set(cacheKey, rawText);
                            const finalTargets = pendingTranslations.get(cacheKey) || liveTargets;
                            for (const t of finalTargets) {
                                if (t.bubble?.isConnected && t.span?.isConnected) {
                                    injectTranslationUI(t.bubble, t.span, rawText, t.rawText.length, { role: t.role, mountContainer: t.mountContainer });
                                }
                            }
                            continue;
                        }
                    }

                    // 超时由后台取消真实请求，避免前端超时后旧请求继续占用并发。
                    cacheStats.requests++;
                    console.debug("[LingoWA] 新翻译请求", { hits: cacheStats.hits, requests: cacheStats.requests });
                    const translated = await requestTranslation(rawText, "inbound", null, { context, orderHint });

                    if (translated) {
                        translationCache.set(cacheKey, translated);
                        // 内存缓存设上限，长时间开着 WhatsApp 不会无限增长。
                        if (translationCache.size > 3000) {
                            const iterator = translationCache.keys();
                            for (let i = 0; i < 1000; i++) {
                                const oldest = iterator.next();
                                if (oldest.done) break;
                                translationCache.delete(oldest.value);
                            }
                        }
                        persistentStorage.save(cacheKey, translated);
                        // 切换聊天不取消结果缓存，但不能把旧设置下的结果渲染到新会话。
                        if (settings.enabled && cacheKey === getTranslationCacheKey(rawText)) {
                            const finalTargets = pendingTranslations.get(cacheKey) || liveTargets;
                            for (const t of finalTargets) {
                                if (t.bubble?.isConnected && t.span?.isConnected) {
                                    injectTranslationUI(t.bubble, t.span, translated, t.rawText.length, { role: t.role, mountContainer: t.mountContainer });
                                }
                            }
                        }
                        failedCooldown.delete(cacheKey);
                    }
                } catch (err) {
                    if (/扩展已更新|Extension context invalidated/.test(err.message || '')) {
                        settings.enabled = false;
                        translationQueue.length = 0;
                        showTranslationPreview('扩展已更新，请刷新 WhatsApp 网页后继续翻译');
                        break;
                    }
                    console.warn("[LingoWA] 气泡翻译异常:", err.message);
                    failedCooldown.set(cacheKey, Date.now());

                    // 密钥/额度类问题必须让用户看见，否则只会表现为「消息没被翻译」。
                    if (/未配置 DeepSeek API Key|API Key 无效|余额不足|无权访问/.test(err.message || '')
                        && Date.now() - lastConfigErrorAt > 30000) {
                        lastConfigErrorAt = Date.now();
                        showErrorToast(err.message);
                    }

                    if (err.message && err.message.includes("429")) {
                        console.warn("[LingoWA] 检测到 429 频率超限，休眠 2.5 秒...");
                        await sleep(2500);
                    }
                } finally {
                    pendingTranslations.delete(cacheKey);
                }

                await sleep(150);
            }
        } catch (fatalQueueErr) {
            console.warn("[LingoWA] Worker 调度异常:", fatalQueueErr);
        } finally {
            activeQueueWorkers--;
            if (translationQueue.length > 0 && activeQueueWorkers < MAX_QUEUE_WORKERS) {
                processTranslationQueue();
            }
        }
    }

    function isOutboundBubble(bubble) {
        const msgId = bubble.getAttribute?.("data-id") || bubble.dataset?.id || "";
        if (msgId.startsWith("true_")) return true;
        if (msgId.startsWith("false_")) return false;

        const classStr = bubble.className || "";
        if (classStr.includes("message-out")) return true;
        if (classStr.includes("message-in")) return false;

        if (bubble.querySelector('[data-icon="msg-check"], [data-icon="msg-dblcheck"], [data-icon="msg-time"]')) {
            return true;
        }

        return false;
    }

    function injectTranslationUI(bubble, targetSpan, translatedText, rawLength = 0, options = {}) {
        if (!bubble || !translatedText) return;
        const role = options.role || "body";
        const mountContainer = options.mountContainer || null;
        if (findExistingTranslation(bubble, mountContainer, role)) {
            markSpanSettled(targetSpan, "translated");
            return;
        }

        const transDiv = document.createElement("div");
        transDiv.className = role === "quote" ? "wa-trans-result wa-trans-quoted" : "wa-trans-result";
        transDiv.setAttribute("data-wa-trans", role);
        transDiv.setAttribute("data-cache-key", getTranslationCacheKey(getCleanOriginalText(targetSpan, { excludeQuote: role === "body" })));
        transDiv.setAttribute("data-original-len", String(rawLength || translatedText.length));

        const textSpan = document.createElement("span");
        textSpan.className = "wa-trans-text";
        textSpan.textContent = translatedText;
        transDiv.appendChild(textSpan);

        const badge = document.createElement("span");
        badge.className = "wa-trans-badge";
        const currentEng = settings.engine || "google";
        badge.textContent = currentEng.includes("deepseek") ? "DeepSeek" : (currentEng.includes("deepl") ? "DeepL" : "Google");
        transDiv.appendChild(badge);

        if (role === "body" && targetSpan?.setAttribute) {
            targetSpan.setAttribute("data-wa-has-trans", "true");
        }

        const container = role === "quote"
            ? (mountContainer || targetSpan.parentElement || bubble)
            : (mountContainer || targetSpan.closest?.('[class*="copyable-text"]') || bubble.querySelector('[class*="copyable-text"]') || targetSpan.parentElement || bubble);
        container.appendChild(transDiv);
        markSpanSettled(targetSpan, "translated");
    }

    // ─── 语音消息转文字与翻译 ──────────────────────────────────────
    let voiceBaselineChatKey = "";
    const initialChatVoiceIds = new Set();
    const bubbleVoiceBlobMap = new Map();
    const voicePendingSet = new Set();
    const voiceQueue = [];
    let voiceWorkerActive = false;
    let cachedSttMode = { checkedAt: 0, mode: null };
    const voiceBridgeWaiters = new Map();
    let voiceReqSeq = 0;
    let lastManualClickedVoiceBubble = null;

    window.addEventListener("message", (event) => {
        if (event.source !== window || event.data?.__wat !== "voice-event") return;
        const data = event.data;
        if (data.type === "audio-played" && data.blobUrl) {
            handleManualVoicePlayed(data.blobUrl);
            return;
        }
        if (data.reqId && voiceBridgeWaiters.has(data.reqId)) {
            const waiter = voiceBridgeWaiters.get(data.reqId);
            voiceBridgeWaiters.delete(data.reqId);
            clearTimeout(waiter.timer);
            if (data.type === "capture-error" || data.type === "browser-error") {
                waiter.reject(new Error(data.error || "语音处理失败"));
            } else if (data.type === "capture-timeout") {
                waiter.reject(new Error("获取语音超时，请手动播放一次后重试"));
            } else {
                waiter.resolve(data);
            }
        }
    });

    function sendVoiceBridgeCmd(cmd, timeoutMs = 15000, transferList = []) {
        const reqId = "vr_" + (++voiceReqSeq) + "_" + Date.now();
        const payload = { ...cmd, reqId };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                voiceBridgeWaiters.delete(reqId);
                reject(new Error("语音桥接响应超时"));
            }, timeoutMs);
            voiceBridgeWaiters.set(reqId, { resolve, reject, timer });
            try {
                window.postMessage({ __wat: "voice-cmd", cmd: payload }, location.origin, transferList);
            } catch (err) {
                clearTimeout(timer);
                voiceBridgeWaiters.delete(reqId);
                reject(err);
            }
        });
    }

    function arrayBufferToBase64(buffer) {
        const bytes = new Uint8Array(buffer);
        const chunks = [];
        const chunkSize = 0x8000;
        for (let i = 0; i < bytes.length; i += chunkSize) {
            chunks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
        }
        return btoa(chunks.join(""));
    }

    function mapToSpeechLocale(code) {
        const map = {
            "en": "en-US",
            "zh-CN": "zh-CN",
            "zh-TW": "zh-TW",
            "es": "es-ES",
            "pt": "pt-BR",
            "fr": "fr-FR",
            "de": "de-DE",
            "it": "it-IT",
            "ru": "ru-RU",
            "uk": "uk-UA",
            "ar": "ar-SA",
            "ja": "ja-JP",
            "ko": "ko-KR",
            "vi": "vi-VN",
            "th": "th-TH",
            "id": "id-ID",
            "ms": "ms-MY",
            "tr": "tr-TR",
            "hi": "hi-IN",
            "bn": "bn-BD",
            "pl": "pl-PL",
            "nl": "nl-NL"
        };
        if (!code || code === "auto") return "en-US";
        return map[code] || (code.includes("-") ? code : "en-US");
    }

    function getVoiceMessageKey(bubble) {
        if (!bubble) return "";
        const msgId = bubble.getAttribute?.("data-id") || bubble.dataset?.id || "";
        if (msgId) return msgId;
        const meta = (bubble.querySelector('[data-testid="msg-meta"], [class*="bubble-meta"]')?.textContent || "").trim();
        const src = bubble.querySelector("audio")?.src || "";
        return (activeClientKey || "chat") + "|" + meta + "|" + src;
    }

    function getVoiceCacheKey(voiceKey) {
        return JSON.stringify([
            "voice_v1",
            voiceKey,
            settings.engine || "deepseek",
            settings.targetLang || "zh-CN"
        ]);
    }

    function findVoiceBubbleElements(bubble) {
        if (!bubble) return null;
        const hasAudioMarker = Boolean(
            bubble.querySelector(
                '[data-testid="audio-player"], [data-testid="ptt-player"], ' +
                '[data-testid="audio-play"], [data-testid="ptt-play"], ' +
                'span[data-icon="audio-play"], span[data-icon="audio-pause"], ' +
                'span[data-icon="ptt-play"], span[data-icon="ptt-pause"], ' +
                'button[aria-label*="voice message" i], button[aria-label*="语音消息"], ' +
                'button[aria-label*="Play voice" i], button[aria-label*="播放语音"], audio'
            )
        );
        if (!hasAudioMarker) {
            if (bubble.querySelector('[data-icon="media-play"], [data-testid="media-play"], video')) {
                return null;
            }
            const hasSlider = Boolean(bubble.querySelector('input[type="range"], [role="slider"]'));
            const hasBtn = Boolean(bubble.querySelector("button"));
            if (!hasSlider || !hasBtn) return null;
        }

        const playBtn =
            bubble.querySelector('[data-testid="audio-play"], [data-testid="ptt-play"], button[aria-label*="voice message" i], button[aria-label*="语音消息"], button[aria-label*="Play voice" i], button[aria-label*="播放语音"]') ||
            bubble.querySelector('span[data-icon="audio-play"], span[data-icon="ptt-play"]')?.closest('button, [role="button"]') ||
            null;
        const pauseBtn =
            bubble.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]')?.closest('button, [role="button"]') ||
            null;
        const audioEl = bubble.querySelector("audio");
        const playerRoot = bubble.querySelector('[data-testid="audio-player"], [data-testid="ptt-player"]');
        const anchor = playerRoot || playBtn || pauseBtn || audioEl || bubble.querySelector('input[type="range"], [role="slider"]');
        if (!anchor) return null;

        let container = anchor.parentElement || bubble;
        // 避免将面板挂载在横向 flex 容器内导致与波形图并排挤压
        for (let depth = 0; depth < 3 && container && container !== bubble; depth++) {
            const parent = container.parentElement;
            if (!parent || !bubble.contains(parent)) break;
            try {
                const style = window.getComputedStyle(container);
                if (style.display.includes("flex") && style.flexDirection === "row") {
                    container = parent;
                    continue;
                }
            } catch (_) {}
            break;
        }
        if (!container || !bubble.contains(container)) container = bubble;

        return { playBtn, pauseBtn, audioEl, playerRoot, container };
    }

    function seedVoiceBaselineForChat(chatKey) {
        if (!chatKey) return;
        voiceBaselineChatKey = chatKey;
        initialChatVoiceIds.clear();
        const root = document.getElementById("main");
        if (!root) return;
        for (const el of root.querySelectorAll('div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out')) {
            if (findVoiceBubbleElements(el)) {
                const key = getVoiceMessageKey(el);
                if (key) initialChatVoiceIds.add(key);
            }
        }
    }

    async function getSttModeCached() {
        const now = Date.now();
        if (cachedSttMode.mode && now - cachedSttMode.checkedAt < 5000) {
            return cachedSttMode.mode;
        }
        return new Promise((resolve) => {
            if (!chrome.runtime?.id) return resolve({ provider: "groq", hasKey: false });
            chrome.runtime.sendMessage({ type: "GET_STT_MODE" }, (resp) => {
                if (chrome.runtime.lastError || !resp) {
                    resolve({ provider: "groq", hasKey: false });
                } else {
                    cachedSttMode = { checkedAt: Date.now(), mode: resp };
                    resolve(resp);
                }
            });
        });
    }

    function ensureVoicePanel(bubble, container, voiceKey) {
        let panel = bubble.querySelector('.wa-voice-panel[data-wa-voice="true"]');
        if (panel) return panel;

        panel = document.createElement("div");
        panel.className = "wa-voice-panel";
        panel.setAttribute("data-wa-voice", "true");
        panel.setAttribute("data-voice-key", voiceKey);

        const actions = document.createElement("div");
        actions.className = "wa-voice-actions";

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wa-voice-btn";
        btn.textContent = t("voice_transcribe");
        btn.addEventListener("click", (e) => {
            e.preventDefault();
            e.stopPropagation();
            lastManualClickedVoiceBubble = bubble;
            enqueueVoiceTask(bubble, { silentCapture: true, force: true });
        });
        actions.appendChild(btn);

        const statusEl = document.createElement("span");
        statusEl.className = "wa-voice-status";
        actions.appendChild(statusEl);

        const resultEl = document.createElement("div");
        resultEl.className = "wa-voice-result";
        resultEl.hidden = true;

        panel.append(actions, resultEl);
        container.appendChild(panel);
        return panel;
    }

    function renderVoiceResult(panel, { transcript, translated, engine }) {
        const btn = panel.querySelector(".wa-voice-btn");
        const statusEl = panel.querySelector(".wa-voice-status");
        const resultEl = panel.querySelector(".wa-voice-result");
        if (statusEl) statusEl.textContent = "";
        if (btn) {
            btn.disabled = false;
            btn.textContent = t("voice_retry");
        }
        if (!resultEl) return;
        resultEl.replaceChildren();
        resultEl.hidden = false;

        if (settings.showOriginal !== false && transcript) {
            const origDiv = document.createElement("div");
            origDiv.className = "wa-voice-orig";
            origDiv.textContent = `${t("voice_original")}：${transcript}`;
            resultEl.appendChild(origDiv);
        }

        if (translated) {
            const transRow = document.createElement("div");
            transRow.className = "wa-voice-trans-row";

            const transSpan = document.createElement("span");
            transSpan.className = "wa-voice-trans";
            transSpan.textContent = translated;

            const badge = document.createElement("span");
            badge.className = "wa-trans-badge";
            const eng = engine || settings.engine || "google";
            badge.textContent = eng.includes("deepseek") ? "DeepSeek" : (eng.includes("deepl") ? "DeepL" : "Google");

            transRow.append(transSpan, badge);
            resultEl.appendChild(transRow);
        }
    }

    function renderVoiceError(panel, errorMessage) {
        const btn = panel.querySelector(".wa-voice-btn");
        const statusEl = panel.querySelector(".wa-voice-status");
        const resultEl = panel.querySelector(".wa-voice-result");
        if (statusEl) statusEl.textContent = "";
        if (btn) {
            btn.disabled = false;
            btn.textContent = t("voice_retry");
        }
        if (!resultEl) return;
        resultEl.replaceChildren();
        resultEl.hidden = false;
        const errDiv = document.createElement("div");
        errDiv.className = "wa-voice-error";
        errDiv.textContent = errorMessage;
        resultEl.appendChild(errDiv);
    }

    function setVoicePanelLoading(panel, text) {
        const btn = panel.querySelector(".wa-voice-btn");
        const statusEl = panel.querySelector(".wa-voice-status");
        if (btn) btn.disabled = true;
        if (statusEl) statusEl.textContent = text;
    }

    function processVoiceBubble(bubble) {
        if (!settings.enabled || !bubble) return;
        if (!settings.translateOwnMessages && isOutboundBubble(bubble)) return;

        const voiceInfo = findVoiceBubbleElements(bubble);
        if (!voiceInfo) {
            if (bubble.querySelector('[data-pre-plain-text]') && !bubble.querySelector('audio, input[type="range"], [role="slider"]')) {
                bubble.__waNotVoice = true;
            }
            return;
        }

        if (activeClientKey && activeClientKey !== voiceBaselineChatKey) {
            seedVoiceBaselineForChat(activeClientKey);
        }

        const voiceKey = getVoiceMessageKey(bubble);
        if (!voiceKey) return;

        const panel = ensureVoicePanel(bubble, voiceInfo.container, voiceKey);
        const cacheKey = getVoiceCacheKey(voiceKey);

        if (panel.dataset.renderedCacheKey !== cacheKey && translationCache.has(cacheKey)) {
            const cachedRaw = translationCache.get(cacheKey);
            let parsed = null;
            try { parsed = typeof cachedRaw === "string" ? JSON.parse(cachedRaw) : cachedRaw; } catch (_) {}
            if (parsed && (parsed.transcript || parsed.translated)) {
                panel.dataset.renderedCacheKey = cacheKey;
                renderVoiceResult(panel, parsed);
                return;
            }
        }

        if (panel.dataset.renderedCacheKey === cacheKey || voicePendingSet.has(voiceKey)) {
            return;
        }

        // 只对新收到的客户语音自动转写，打开会话时的历史语音保留按钮供手动点击
        if (activeClientKey && activeClientKey === voiceBaselineChatKey &&
            settings.autoTranscribeVoice !== false && !initialChatVoiceIds.has(voiceKey)) {
            getSttModeCached().then((mode) => {
                if (mode && mode.provider !== "browser" && mode.hasKey) {
                    enqueueVoiceTask(bubble, { silentCapture: true, force: false });
                }
            });
        }
    }

    function handleManualVoicePlayed(blobUrl) {
        const root = document.getElementById("main");
        if (!root) return;
        const playingBtn = root.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]');
        const bubble = playingBtn?.closest('div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out') ||
            lastManualClickedVoiceBubble;
        if (!bubble) return;

        const voiceKey = getVoiceMessageKey(bubble);
        if (!voiceKey) return;
        bubbleVoiceBlobMap.set(voiceKey, blobUrl);

        if (!settings.enabled || settings.autoTranscribeVoice === false) return;
        if (!settings.translateOwnMessages && isOutboundBubble(bubble)) return;

        const cacheKey = getVoiceCacheKey(voiceKey);
        if (translationCache.has(cacheKey) || voicePendingSet.has(voiceKey)) return;

        getSttModeCached().then((mode) => {
            if (mode && mode.provider !== "browser" && mode.hasKey && bubble.isConnected) {
                enqueueVoiceTask(bubble, { silentCapture: false, force: false, existingBlobUrl: blobUrl });
            }
        });
    }

    function enqueueVoiceTask(bubble, options = {}) {
        const voiceKey = getVoiceMessageKey(bubble);
        if (!voiceKey) return;
        if (voicePendingSet.has(voiceKey) && !options.force) return;
        voicePendingSet.add(voiceKey);
        voiceQueue.push({ bubble, voiceKey, options });
        pumpVoiceQueue();
    }

    async function pumpVoiceQueue() {
        if (voiceWorkerActive) return;
        voiceWorkerActive = true;
        try {
            while (voiceQueue.length > 0) {
                const job = voiceQueue.shift();
                if (!job) break;
                try {
                    if (job.bubble?.isConnected) {
                        await transcribeAndTranslateVoice(job.bubble, job.voiceKey, job.options);
                    }
                } catch (err) {
                    console.warn("[LingoWA] 语音转文字任务失败:", err);
                } finally {
                    voicePendingSet.delete(job.voiceKey);
                }
            }
        } finally {
            voiceWorkerActive = false;
        }
    }

    async function captureVoiceAudioForBubble(bubble, voiceKey, voiceInfo, existingBlobUrl = "") {
        const directUrl = existingBlobUrl || bubbleVoiceBlobMap.get(voiceKey) ||
            bubble.querySelector('audio[src^="blob:"]')?.src || "";
        if (directUrl) {
            return await sendVoiceBridgeCmd({ action: "get-blob", blobUrl: directUrl }, 12000);
        }

        const playBtn = voiceInfo.playBtn;
        if (!playBtn) {
            throw new Error("未找到语音播放按钮，请先播放一次后重试");
        }

        // 避免其它正在播放的语音干扰本次静默捕获
        const root = document.getElementById("main") || document;
        for (const activePause of root.querySelectorAll('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]')) {
            const btn = activePause.closest('button, [role="button"]');
            if (btn && !bubble.contains(btn)) {
                try { btn.click(); } catch (_) {}
            }
        }

        const capturePromise = sendVoiceBridgeCmd({ action: "arm-capture", timeoutMs: 12000 }, 13000);
        try {
            playBtn.click();
            const captured = await capturePromise;
            if (captured.blobUrl) bubbleVoiceBlobMap.set(voiceKey, captured.blobUrl);
            return captured;
        } finally {
            // 若静默触发导致界面按钮切换为暂停态，将其还原
            setTimeout(() => {
                const pauseNow = bubble.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]')?.closest('button, [role="button"]');
                if (pauseNow) {
                    try { pauseNow.click(); } catch (_) {}
                }
            }, 80);
        }
    }

    async function transcribeAndTranslateVoice(bubble, voiceKey, options = {}) {
        const voiceInfo = findVoiceBubbleElements(bubble);
        if (!voiceInfo) {
            if (bubble.querySelector('[data-pre-plain-text]') && !bubble.querySelector('audio, input[type="range"], [role="slider"]')) {
                bubble.__waNotVoice = true;
            }
            return;
        }
        const panel = ensureVoicePanel(bubble, voiceInfo.container, voiceKey);
        const cacheKey = getVoiceCacheKey(voiceKey);

        if (!options.force && translationCache.has(cacheKey)) {
            const cachedRaw = translationCache.get(cacheKey);
            let parsed = null;
            try { parsed = typeof cachedRaw === "string" ? JSON.parse(cachedRaw) : cachedRaw; } catch (_) {}
            if (parsed) {
                panel.dataset.renderedCacheKey = cacheKey;
                renderVoiceResult(panel, parsed);
                return;
            }
        }

        try {
            setVoicePanelLoading(panel, t("voice_fetching"));
            const captured = await captureVoiceAudioForBubble(bubble, voiceKey, voiceInfo, options.existingBlobUrl || "");
            if (!captured?.buffer || captured.buffer.byteLength < 64) {
                throw new Error("未能获取到语音音频数据");
            }

            const sttMode = await getSttModeCached();
            let transcript = "";

            if (sttMode && sttMode.provider !== "browser" && sttMode.hasKey) {
                setVoicePanelLoading(panel, t("voice_transcribing"));
                const audioBase64 = arrayBufferToBase64(captured.buffer);
                const sttResp = await new Promise((resolve, reject) => {
                    if (!chrome.runtime?.id) return reject(new Error("扩展已更新，请刷新 WhatsApp 网页"));
                    chrome.runtime.sendMessage({
                        type: "TRANSCRIBE_AUDIO",
                        audioBase64,
                        mimeType: captured.mimeType || "audio/wav",
                        filename: captured.filename || "voice.wav",
                        language: settings.sourceLang && settings.sourceLang !== "auto" ? settings.sourceLang : ""
                    }, (resp) => {
                        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
                        if (!resp?.success) return reject(new Error(resp?.error || "语音识别失败"));
                        resolve(resp);
                    });
                });
                transcript = String(sttResp.text || "").trim();
            } else {
                setVoicePanelLoading(panel, t("voice_browser_transcribing"));
                const speechLang = mapToSpeechLocale(
                    settings.sourceLang && settings.sourceLang !== "auto"
                        ? settings.sourceLang
                        : (activeClientTargetLang || "en")
                );
                const bufCopy = captured.buffer.slice(0);
                try {
                    const browserResp = await sendVoiceBridgeCmd({
                        action: "browser-transcribe",
                        buffer: bufCopy,
                        blobUrl: captured.blobUrl || "",
                        lang: speechLang
                    }, 185000, [bufCopy]);
                    transcript = String(browserResp?.text || "").trim();
                } catch (browserErr) {
                    if (browserErr.message === "NO_SPEECH_API") {
                        throw new Error(t("voice_no_stt"));
                    }
                    throw browserErr;
                }
            }

            if (!transcript) {
                renderVoiceError(panel, t("voice_empty"));
                return;
            }

            setVoicePanelLoading(panel, t("voice_translating"));
            let translated = transcript;
            if (!(isPureChinese(transcript) && /^(zh|zh-CN|zh-TW)$/i.test(settings.targetLang || "zh-CN"))) {
                const voiceContext = collectConversationContext(bubble, 4);
                translated = await requestTranslation(transcript, "inbound", null, { context: voiceContext });
            }

            const record = {
                transcript,
                translated: String(translated || transcript).trim(),
                engine: settings.engine || "deepseek"
            };
            const serialized = JSON.stringify(record);
            translationCache.set(cacheKey, serialized);
            persistentStorage.save(cacheKey, serialized);

            if (bubble.isConnected) {
                panel.dataset.renderedCacheKey = cacheKey;
                renderVoiceResult(panel, record);
            }
        } catch (err) {
            if (bubble.isConnected) {
                renderVoiceError(panel, err?.message || "语音转文字失败");
            }
        }
    }

    // ─── 输入框绑定与发送 ──────────────────────────────────────────
    function setupInputListener() {
        const checkAndBind = () => {
            const inputBox = getInputBox();
            document.getElementById("wa-translate-send-floating")?.remove();
            if (inputBox) {
                injectInputActionBar(inputBox);
                injectInlineTranslateButton(inputBox);

                if (!inputBox.dataset.waTransHooked) {
                    inputBox.dataset.waTransHooked = "1";
                    inputBox.addEventListener("keydown", onInputKeydown, true);
                    inputBox.addEventListener("input", debounce(() => onInputChange(), 150));
                }
            }
        };

        checkAndBind();
        setInterval(checkAndBind, 1000);

        document.addEventListener("keydown", onInputKeydown, true);
        document.addEventListener("compositionstart", onInputCompositionStart, true);
        document.addEventListener("compositionend", onInputCompositionEnd, true);
        document.addEventListener("beforeinput", onInputBeforeInput, true);
        document.addEventListener("input", onInputCompositionInput, true);
        document.addEventListener("click", onDocumentClickSendInterceptor, true);
    }

    function getEditableInputFromEvent(e) {
        const target = e && e.target;
        if (!target) return null;
        if (target.nodeType === Node.TEXT_NODE) return target.parentElement?.closest?.('[contenteditable="true"]') || null;
        return target.closest?.('[contenteditable="true"]') || null;
    }

    function onInputCompositionStart(e) {
        imeComposing = true;
        const inputBox = getEditableInputFromEvent(e);
        if (!inputBox) return;
        composingInputBoxes.add(inputBox);
    }

    function onInputCompositionEnd(e) {
        imeComposing = false;
        lastImeCompositionEndAt = Date.now();
        const inputBox = getEditableInputFromEvent(e);
        if (!inputBox) return;
        composingInputBoxes.delete(inputBox);
    }

    function onInputBeforeInput(e) {
        if (e?.inputType === "insertCompositionText" || e?.inputType === "deleteCompositionText") {
            imeComposing = true;
        }
    }

    function onInputCompositionInput(e) {
        if (e?.inputType === "insertCompositionText" || e?.inputType === "deleteCompositionText") {
            imeComposing = true;
        }
    }

    function isInputMethodComposing(inputBox, e) {
        return Boolean(
            composingInputBoxes.has(inputBox) ||
            imeComposing ||
            e?.isComposing ||
            e?.keyCode === 229 ||
            e?.which === 229
        );
    }

    // ─── 输入框上方操作栏 ─────────────────────────────────────────
    function injectInputActionBar(inputBox) {
        const footer = inputBox.closest("footer") || inputBox.parentElement;
        if (!footer || document.getElementById("wa-trade-action-bar")) return;

        const bar = document.createElement("div");
        bar.className = "wa-trade-action-bar";
        bar.id = "wa-trade-action-bar";

        // 1. 品牌标识
        const brandTag = document.createElement("div");
        brandTag.className = "wa-trade-brand-pendant";
        brandTag.innerHTML = `<span class="pendant-mark">L</span><span>LingoWA</span>`;
        brandTag.title = "LingoWA 翻译助手";

        // 2. 全局开关
        const toggleBtn = document.createElement("button");
        toggleBtn.id = "wa-embedded-master-toggle";
        toggleBtn.className = `wa-trade-action-btn wa-btn-switch ${settings.enabled ? 'active' : 'inactive'}`;
        toggleBtn.textContent = settings.enabled ? t("btn_toggle_on") : t("btn_toggle_off");
        toggleBtn.title = t("btn_toggle_on");
        toggleBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            settings.enabled = !settings.enabled;
            chrome.storage.sync.set({ enabled: settings.enabled });
            toggleBtn.className = `wa-trade-action-btn wa-btn-switch ${settings.enabled ? 'active' : 'inactive'}`;
            toggleBtn.textContent = settings.enabled ? t("btn_toggle_on") : t("btn_toggle_off");
            if (settings.enabled) {
                startScanning();
                showToast(t("translate_success_toast", { lang: getLangDisplayName(settings.outboundLang || "en") }), "info");
            } else {
                stopScanning();
            }
        };

        // 3. 扫屏翻译按钮
        const scanBtn = document.createElement("button");
        scanBtn.className = "wa-trade-action-btn wa-btn-scan";
        scanBtn.innerHTML = t("btn_scan");
        scanBtn.title = t("btn_scan_title");
        scanBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            showToast(t("scan_toast"), "info");
            scanAndTranslate(true);
        };

        // 4. 目标语言选择器
        const langSelect = document.createElement("select");
        langSelect.className = "wa-trade-action-btn wa-btn-lang-select";
        langSelect.title = t("language_title");
        SUPPORTED_LANGS.forEach(l => {
            const opt = document.createElement("option");
            opt.value = l.code;
            opt.textContent = l.name;
            if (l.code === (settings.outboundLang || "en")) opt.selected = true;
            langSelect.appendChild(opt);
        });
        langSelect.onchange = (e) => {
            settings.outboundLang = e.target.value;
            chrome.storage.sync.set({ outboundLang: settings.outboundLang });
            if (activeClientKey) {
                saveCustomerLanguage(activeClientKey, settings.outboundLang, "manual");
                const info = getCurrentClientInfo();
                if (info) renderCountryInfoBar(info);
            }
            showToast(t("lang_switched_toast", { lang: getLangDisplayName(settings.outboundLang) }), "info");
        };

        bar.appendChild(brandTag);
        bar.appendChild(toggleBtn);
        bar.appendChild(scanBtn);
        bar.appendChild(langSelect);

        const sendTransBtn = document.createElement("button");
        sendTransBtn.type = "button";
        sendTransBtn.id = "wa-toolbar-send-translated";
        sendTransBtn.className = "wa-trade-action-btn wa-btn-translate-send";
        sendTransBtn.textContent = t("send_translated");
        sendTransBtn.title = t("send_title");
        sendTransBtn.onclick = async (event) => {
            event.preventDefault();
            event.stopPropagation();
            const editor = getInputBox();
            const text = normalizeInputEditorText(editor?.innerText || editor?.textContent);
            if (!editor || !text) return showToast("请先输入要翻译的消息", "info");
            sendTransBtn.disabled = true;
            sendTransBtn.textContent = t("sending_translation");
            try { await translateAndSend(editor, text, true); }
            finally { sendTransBtn.disabled = false; sendTransBtn.textContent = t("send_translated"); }
        };
        bar.appendChild(sendTransBtn);

        const captionsBtn = document.createElement("button");
        captionsBtn.type = "button"; captionsBtn.className = "wa-trade-action-btn wa-btn-captions";
        captionsBtn.textContent = t("call_captions");
        captionsBtn.onclick = toggleCallCaptions;
        bar.appendChild(captionsBtn);

        // 本版本无需登录：翻译使用本机 DeepSeek 密钥，不再在客户页展示账号/订阅入口。



        if (footer && footer.parentElement) {
            const existingBar = footer.parentElement.querySelector("#wa-trade-action-bar");
            if (existingBar && existingBar !== bar) existingBar.remove();
            footer.parentElement.insertBefore(bar, footer);
        } else if (footer) {
            const existingBar = footer.querySelector("#wa-trade-action-bar");
            if (existingBar && existingBar !== bar) existingBar.remove();
            footer.insertBefore(bar, footer.firstChild);
        }
    }

    /**
     * 消息输入框可选内嵌小圆圈「译」开关
     */
    function injectInlineTranslateButton(inputBox) {
        if (!settings.addTranslateButton) {
            document.querySelectorAll(".wa-inline-translate-btn").forEach(b => b.remove());
            return;
        }
        const pill = inputBox.closest('div[role="textbox"]')?.parentElement;
        if (!pill || pill.querySelector(".wa-inline-translate-btn")) return;

        const inlineBtn = document.createElement("button");
        inlineBtn.type = "button";
        inlineBtn.className = `wa-inline-translate-btn ${settings.enabled ? 'active' : 'disabled'}`;
        inlineBtn.textContent = "译";
        inlineBtn.title = settings.enabled ? "自动翻译已开启 (点击关闭)" : "自动翻译已关闭 (点击开启)";
        inlineBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            settings.enabled = !settings.enabled;
            chrome.storage.sync.set({ enabled: settings.enabled });
            inlineBtn.className = `wa-inline-translate-btn ${settings.enabled ? 'active' : 'disabled'}`;
            const masterToggle = document.getElementById("wa-embedded-master-toggle");
            if (masterToggle) {
                masterToggle.className = `wa-trade-action-btn wa-btn-switch ${settings.enabled ? 'active' : 'inactive'}`;
                masterToggle.textContent = settings.enabled ? t("btn_toggle_on") : t("btn_toggle_off");
            }
        };
        pill.appendChild(inlineBtn);
    }

    function getLatestInboundMessage() {
        const allSpans = Array.from(document.querySelectorAll('span.selectable-text, span.copyable-text'));
        for (let i = allSpans.length - 1; i >= 0; i--) {
            const span = allSpans[i];
            if (span.closest("footer, header, #side, .wa-trans-result, [data-wa-trans]")) continue;
            const bubble = span.closest('div[role="row"], div[data-id], div[class*="message"]') || span.parentElement;
            if (bubble && !isOutboundBubble(bubble)) {
                const readMoreBtn = bubble.querySelector('span[role="button"]:not([data-icon]), [class*="read-more"]');
                if (readMoreBtn && /read\s*more|查看更多|展开/i.test(readMoreBtn.innerText || "")) {
                    try { readMoreBtn.click(); } catch(e){}
                }
                const t = getCleanOriginalText(span);
                if (t && t.length > 0) return t;
            }
        }
        return "";
    }

    function getInputBox() {
        return (
            document.querySelector('footer div[contenteditable="true"]') ||
            document.querySelector('div[contenteditable="true"][role="textbox"]') ||
            document.querySelector('div[data-tab="10"][contenteditable="true"]') ||
            document.querySelector('div[contenteditable="true"][data-lexical-editor="true"]')
        );
    }

    let isSendingTranslated = false;
    let isDispatchingNativeSend = false;
    let lastTranslationSendKey = "";
    let lastTranslationSendAt = 0;

    /**
     * 输入框回车事件拦截：任意语言自动翻译后发送
     */
    async function onInputKeydown(e) {
        if (getInputBox()?.dataset.waCustomerSending === 'true') return;
        if (isSendingTranslated) {
            if (e.key === 'Enter' && !e.shiftKey && getInputBox()?.contains(e.target)) {
                e.preventDefault(); e.stopImmediatePropagation();
            }
            return;
        }

        const activeEl = document.activeElement;
        const targetBox = (e && e.target && e.target.closest ? e.target.closest('[contenteditable="true"]') : null) ||
                          (activeEl && activeEl.closest ? activeEl.closest('[contenteditable="true"]') : null) ||
                          getInputBox();

        if (!targetBox || targetBox !== getInputBox()) return;

        if (isInputMethodComposing(targetBox, e)) return;

        const text = (targetBox.innerText || targetBox.textContent || "").trim();

        // Ctrl+Shift+T: 翻译预览
        if (e.ctrlKey && e.shiftKey && (e.key === "T" || e.key === "t")) {
            e.preventDefault();
            e.stopPropagation();
            if (!text) return;
            showTranslationPreview(text);
            return;
        }

        if (e.key !== "Enter" || e.shiftKey || !settings.enabled) return;

        if (text.trim()) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            await translateAndSend(targetBox, text);
        }
    }

    // 原生发送保持原文发送；显式翻译入口负责翻译，避免英文发送依赖 AI 服务。
    function onDocumentClickSendInterceptor(e) {
        if (isDispatchingNativeSend || !isSendingTranslated) return;
        const sendBtn = e.target.closest?.(
            '[data-testid="compose-btn-send"], [aria-label="发送"], [aria-label="Send"], span[data-icon*="send"]'
        );
        // 翻译进行中防止原文与译文重复发送；内部译文发送仍正常放行。
        if (sendBtn && getInputBox()) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }

    function onInputChange(e) {
        try {
            const inputBox = (e && e.currentTarget) || (e && e.target && e.target.closest ? e.target.closest('[contenteditable="true"]') : null) || getInputBox();
            if (!inputBox) return;
            const text = (inputBox.innerText || inputBox.textContent || "").trim();
            if (text === lastInputText) return;
            lastInputText = text;

            const hasChineseClass = "wa-trans-has-chinese";
            if (containsChinese(text)) {
                inputBox.classList.add(hasChineseClass);
            } else {
                inputBox.classList.remove(hasChineseClass);
            }
        } catch (err) {
            console.warn("[LingoWA] onInputChange 异常:", err);
        }
    }

    async function translateAndSend(inputBox, text, forceSend = false) {
        if (isSendingTranslated) return;
        if (!text || !text.trim()) return;

        const originatingClientKey = activeClientKey;
        const sendKey = normalizeInputEditorText(text);
        if (sendKey && sendKey === lastTranslationSendKey && Date.now() - lastTranslationSendAt < 4000) return;

        isSendingTranslated = true;

        const targetLang = activeClientTargetLang || settings.outboundLang || "en";
        const langName = getLangDisplayName(targetLang);

        document.getElementById("wa-trade-message")?.remove();
        showToast(t("translating_toast", { lang: langName }), "info");
        inputBox.style.opacity = "0.5";
        try {
            const outboundContext = collectConversationContext(null, 4);
            const translated = await requestTranslation(text, "outbound", targetLang, { context: outboundContext });
            if (!translated?.trim()) throw new Error("翻译返回为空，请重试");

            // 反向缓存：发送出去的译文若再出现在气泡/引用里，直接命中本地缓存（零 Token）
            const cleanOrig = normalizeCacheText(text);
            const cleanTrans = normalizeCacheText(translated);
            const targetIsZh = /^(zh|zh-CN|zh-TW)$/i.test(settings.targetLang || "zh-CN");
            if (cleanOrig && cleanTrans && cleanOrig !== cleanTrans &&
                ((targetIsZh && isPureChinese(cleanOrig)) || !targetIsZh)) {
                const reverseKey = getTranslationCacheKey(cleanTrans);
                if (!translationCache.has(reverseKey)) {
                    translationCache.set(reverseKey, cleanOrig);
                    persistentStorage.save(reverseKey, cleanOrig);
                }
            }

            const currentEditor = getInputBox();
            if (activeClientKey !== originatingClientKey || currentEditor !== inputBox || normalizeInputEditorText(currentEditor?.innerText || currentEditor?.textContent) !== sendKey) {
                throw new Error("会话或输入内容已变化，已取消发送，请重新翻译");
            }

            if (forceSend || settings.autoSendTranslation !== false) {
                await settleInputMethod(inputBox);

                let liveInputBox = inputBox.isConnected === false ? getInputBox() : inputBox;
                try {
                    const fallbackBox = liveInputBox?.isConnected === false ? getInputBox() : liveInputBox;
                    if (fallbackBox && await setInputBoxContent(fallbackBox, translated)) {
                        await sleep(150);
                        if (activeClientKey !== originatingClientKey || getInputBox() !== fallbackBox || readInputBoxText(fallbackBox) !== normalizeInputEditorText(translated)) {
                            throw new Error("会话或译文已变化，已取消发送");
                        }
                        if (!await simulateSend()) throw new Error("未找到发送按钮，译文已保留，请手动发送");
                        console.log("[LingoWA] 翻译发送成功");
                    } else {
                        console.warn("[LingoWA] 填充译文失败");
                        throw new Error("填充译文失败，已取消发送");
                    }
                } catch (sendErr) {
                    console.warn("[LingoWA] 发送失败:", sendErr.message);
                    showErrorToast("翻译发送未完成: " + sendErr.message);
                    // 只恢复本次操作产生的空内容或中英混合，不能覆盖用户新输入或其他会话。
                    const editor = getInputBox();
                    const current = readInputBoxText(editor);
                    const original = normalizeInputEditorText(text);
                    const result = normalizeInputEditorText(translated);
                    if (activeClientKey === originatingClientKey && editor === inputBox &&
                        (!current || current === original + result || current === result + original)) {
                        const restored = await setInputBoxContent(editor, text);
                        if (!restored) showErrorToast("输入框替换失败，未发送任何消息。请手动保留原文：" + text);
                    }

                }

                setTimeout(() => { isSendingTranslated = false; }, 800);
            } else {
                if (!await setInputBoxContent(inputBox, translated)) throw new Error("填充译文失败，已取消发送");
                isSendingTranslated = false;
                showToast(t("translate_success_toast", { lang: langName }), "info");
            }
        } catch (err) {
            isSendingTranslated = false;
            console.error("[LingoWA] 发送翻译失败:", err);
            showErrorToast("发送翻译失败: " + err.message);
        } finally {
            inputBox.style.opacity = "";
        }
    }

    async function settleInputMethod(inputBox) {
        if (!inputBox) return;
        try {
            inputBox.blur();
        } catch (e) {}
        const deadline = Date.now() + 600;
        while (imeComposing && Date.now() < deadline) await sleep(40);
        await sleep(80);
        composingInputBoxes.delete(inputBox);
        imeComposing = false;
        lastImeCompositionEndAt = Date.now();
    }

    async function showTranslationPreview(text) {
        try {
            const targetLang = activeClientTargetLang || settings.outboundLang || "en";
            const previewContext = collectConversationContext(null, 4);
            const translated = await requestTranslation(text, "outbound", targetLang, { context: previewContext });
            if (!translated) return;
            showPreviewToast(text, translated);
        } catch (err) {
            showErrorToast("翻译失败: " + err.message);
        }
    }

    /** 把选区限定在输入框内部，避免 selectAll 选错范围导致译文追加到原文后面。 */
    function selectInputBoxContents(inputBox) {
        try {
            const selection = window.getSelection();
            const range = document.createRange();
            range.selectNodeContents(inputBox);
            selection.removeAllRanges();
            selection.addRange(range);
            return true;
        } catch (e) {
            try { document.execCommand('selectAll', false, null); } catch (err) {}
            return false;
        }
    }

    function readInputBoxText(inputBox) {
        return normalizeInputEditorText(inputBox?.innerText || inputBox?.textContent || "");
    }

    /**
     * 用译文整体替换输入框内容。
     *
     * 只允许一次权威写入：选区 + execCommand("insertText") 在一步里覆盖旧文，
     * 走 WhatsApp/Lexical 自己的编辑管线。此前这里叠加了 execCommand、带 data 的
     * 合成 beforeinput、直接改 textContent 三种写入，Lexical 会各自应用一次，于是
     * 同一句译文被写入多遍、原文残留在末尾。
     *
     * 注意：Lexical 是异步把模型回写到 DOM 的，execCommand 之后同步读 DOM 往往
     * 仍拿到旧文本；因此判定成败必须异步复查，否则会把成功当失败再写一遍。
     */
    async function setInputBoxContent(inputBox, text) {
        if (!inputBox) return false;
        try { inputBox.focus(); } catch (e) {}

        const expectedContent = normalizeInputEditorText(text);
        if (!expectedContent) return clearInputBoxContent(inputBox);
        // 原文与译文相同时保留编辑器状态，避免无意义粘贴引发发送状态异常。
        if (readInputBoxText(inputBox) === expectedContent) return true;

        // 使用浏览器原生编辑命令更新选区与正文，不再先派发合成粘贴事件。
        // 合成 paste 可能使用 Lexical 中尚未同步的旧光标，从而把译文追加到原文。
        if (document.activeElement !== inputBox) {
            console.warn('[LingoWA] 替换已停止：输入框未获得焦点', {editor:inputBox.tagName,active:document.activeElement?.tagName});
            return false;
        }
        // 让 Lexical 自己处理全选，DOM Range 会被它的旧选区状态在下一帧折叠。
        const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
        inputBox.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'a', code: 'KeyA', keyCode: 65, which: 65,
            metaKey: isMac, ctrlKey: !isMac, bubbles: true, cancelable: true
        }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (document.activeElement !== inputBox || !isComposerSelectionComplete(inputBox)) {
            console.warn('[LingoWA] 替换已停止：正文选区不完整');
            return false;
        }
        try { const applied=document.execCommand('insertText', false, String(text)); console.debug('[LingoWA] 原生替换结果', {applied}); } catch (e) { return false; }
        return await waitForInputBoxText(inputBox, expectedContent, 800);
    }

    function isComposerSelectionComplete(inputBox) {
        const selection = window.getSelection();
        if (!selection || selection.rangeCount !== 1 || !selection.anchorNode || !selection.focusNode) return false;
        if (!inputBox.contains(selection.anchorNode) || !inputBox.contains(selection.focusNode)) return false;
        return normalizeInputEditorText(selection.toString()) === readInputBoxText(inputBox);
    }

    async function waitForInputBoxText(inputBox, expected, timeoutMs = 400) {
        const deadline = Date.now() + timeoutMs;
        do {
            if (readInputBoxText(inputBox) === expected) return true;
            await sleep(40);
        } while (Date.now() < deadline);
        return false;
    }

    function clearInputBoxContent(inputBox) {
        if (!inputBox) return false;
        try { inputBox.focus(); } catch (e) {}

        selectInputBoxContents(inputBox);
        try { document.execCommand("delete", false, null); } catch (e) {}

        let currentContent = readInputBoxText(inputBox);
        if (!currentContent) return true;

        try {
            inputBox.textContent = "";
            inputBox.dispatchEvent(new InputEvent("input", {
                bubbles: true,
                cancelable: false,
                inputType: "deleteContent",
                data: null
            }));
            inputBox.dispatchEvent(new Event("change", { bubbles: true }));
        } catch (e) {
            try { inputBox.innerHTML = ""; } catch (fallbackError) {}
        }

        currentContent = normalizeInputEditorText(inputBox.innerText || inputBox.textContent || "");
        return currentContent === "";
    }

    function normalizeInputEditorText(value) {
        return String(value || "")
            .replace(/[\u200b\u200c\u200d\ufeff]/g, "")
            .replace(/\r\n?/g, "\n")
            .trim();
    }

    async function simulateSend() {
        for (let i = 0; i < 20; i++) {
            const footer = getInputBox()?.closest('footer') || document.querySelector('#main') || document;
            const sendBtn = footer?.querySelector('[aria-label="发送"],[aria-label="Send"],[data-testid="compose-btn-send"]') ||
                footer?.querySelector('span[data-icon*="send"]')?.closest('button,[role="button"]');

            if (sendBtn) {
                console.log("[LingoWA] 匹配到发送按钮，执行点击发送");
                isDispatchingNativeSend = true;
                try { sendBtn.click(); } finally { isDispatchingNativeSend = false; }
                // 原生按钮点击后必须确认草稿已清空，不能把点击本身当作发送成功。
                for (let check = 0; check < 25; check++) {
                    await sleep(80);
                    if (!readInputBoxText(getInputBox())) return true;
                }
                return false;
            }
            await sleep(100);
        }

        return false;
    }

    // ─── 控制栏 UI 同步 ─────────────────────────────────────────────
    function syncControlBarUI() {
        const toggleBtn = document.getElementById("wa-embedded-master-toggle");
        if (toggleBtn) {
            toggleBtn.className = `wa-trade-action-btn wa-btn-switch ${settings.enabled ? 'active' : 'inactive'}`;
            toggleBtn.textContent = settings.enabled ? t("btn_toggle_on") : t("btn_toggle_off");
        }
        const scanBtn = document.querySelector(".wa-btn-scan");
        if (scanBtn) {
            scanBtn.innerHTML = t("btn_scan");
            scanBtn.title = t("btn_scan_title");
        }
        const captionsBtn = document.querySelector(".wa-btn-captions");
        if (captionsBtn) {
            captionsBtn.textContent = t("call_captions");
        }
        const toolbarSend = document.getElementById("wa-toolbar-send-translated");
        if (toolbarSend && !toolbarSend.disabled) {
            toolbarSend.textContent = t("send_translated");
            toolbarSend.title = t("send_title");
        }
        const langSelect = document.querySelector(".wa-btn-lang-select");
        if (langSelect) {
            langSelect.title = t("language_title");
        }
        const inlineBtn = document.querySelector(".wa-inline-translate-btn");
        if (inlineBtn) {
            if (!settings.addTranslateButton) {
                inlineBtn.remove();
            } else {
                inlineBtn.className = `wa-inline-translate-btn ${settings.enabled ? 'active' : 'disabled'}`;
                inlineBtn.title = settings.enabled ? t("btn_toggle_on") : t("btn_toggle_off");
            }
        }
    }

    // ─── Toast 与提示 ───────────────────────────────────
    function showErrorToast(msg) {
        showToast(msg, "error");
        let status = document.getElementById('wa-trade-message');
        if (!status) {
            status = document.createElement('div');
            status.id = 'wa-trade-message';
            status.setAttribute('role', 'alert');
            document.getElementById('wa-trade-action-bar')?.appendChild(status);
        }
        status.textContent = msg;
    }

    function showToast(msg, type = "info") {
        const toast = document.createElement("div");
        toast.className = `wa-trans-toast wa-trans-toast-${type}`;
        toast.textContent = msg;
        document.body.appendChild(toast);
        setTimeout(() => toast?.remove(), 3000);
    }

    function showPreviewToast(original, translated) {
        const existing = document.querySelector(".wa-trans-preview-toast");
        if (existing) existing.remove();

        const container = document.createElement("div");
        container.className = "wa-trans-preview-toast";
        container.innerHTML = `
        <div class="wa-trans-preview-orig">📝 ${escapeHtml(original)}</div>
        <div class="wa-trans-preview-arrow">↓ 翻译结果 (${settings.outboundLang})</div>
        <div class="wa-trans-preview-trans">${escapeHtml(translated)}</div>
        <div class="wa-trans-preview-actions">
          <button class="wa-trans-btn-send">发送</button>
          <button class="wa-trans-btn-cancel">取消</button>
        </div>
      `;

        document.body.appendChild(container);

        container.querySelector(".wa-trans-btn-send").addEventListener("click", async () => {
            const inputBox = getInputBox();
            container.remove();
            if (!inputBox) return;
            // 必须先确认译文已写入编辑器再触发发送，否则会把残留原文发出去
            if (await setInputBoxContent(inputBox, translated)) {
                await sleep(120);
                if (!await simulateSend()) throw new Error("未找到发送按钮，译文已保留，请手动发送");
            }
        });

        container.querySelector(".wa-trans-btn-cancel").addEventListener("click", () => {
            container.remove();
        });

        setTimeout(() => container?.remove(), 6000);
    }

    // ─── 支持语言列表 ────────────────────────────────────────────────
    const SUPPORTED_LANGS = [
        { code: "en", name: "英语 (English)" },
        { code: "zh-CN", name: "中文 (简体)" },
        { code: "zh-TW", name: "中文 (繁体)" },
        { code: "es", name: "西班牙语 (Español)" },
        { code: "ar", name: "阿拉伯语 (العربية)" },
        { code: "pt", name: "葡萄牙语 (Português)" },
        { code: "ru", name: "俄语 (Русский)" },
        { code: "de", name: "德语 (Deutsch)" },
        { code: "fr", name: "法语 (Français)" },
        { code: "it", name: "意大利语 (Italiano)" },
        { code: "tr", name: "土耳其语 (Türkçe)" },
        { code: "vi", name: "越南语 (Tiếng Việt)" },
        { code: "id", name: "印尼语 (Bahasa Indonesia)" },
        { code: "ms", name: "马来语 (Bahasa Melayu)" },
        { code: "ko", name: "韩语 (한국어)" },
        { code: "ja", name: "日语 (日本語)" },
        { code: "th", name: "泰语 (ไทย)" },
        { code: "hi", name: "印地语 (हिन्दी)" },
        { code: "bn", name: "孟加拉语 (বাংলা)" },
        { code: "pl", name: "波兰语 (Polski)" },
        { code: "uk", name: "乌克兰语 (Українська)" },
        { code: "nl", name: "荷兰语 (Nederlands)" }
    ];

    function getLangDisplayName(code) {
        if (whatsAppI18n.getLocale() === "en") { try { return new Intl.DisplayNames(["en"], {type:"language"}).of(code); } catch (e) {} }
        const found = SUPPORTED_LANGS.find(l => l.code === code);
        return found ? found.name : (code || "英语");
    }

    // ─── 辅助函数 ─────────────────────────────────────────────────────
    function isPureChinese(text) {
        const clean = text.replace(/[\s\d\p{P}\p{S}]/gu, "");
        if (!clean) return false;
        return /^[\u4e00-\u9fa5]+$/.test(clean);
    }

    function escapeHtml(text) {
        return (text || "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    // 字幕面板嵌入 WhatsApp 页面；移除 iframe 时其 pagehide 释放音频资源。
    function toggleCallCaptions() {
        const existing = document.getElementById('wa-call-captions');
        if (existing) { existing.hidden = false; return; }
        const panel = document.createElement('section');
        panel.id = 'wa-call-captions'; panel.setAttribute('aria-label', '通话双向字幕');
        const head = document.createElement('div'); head.className = 'wa-call-captions-head';
        const title = document.createElement('strong'); title.textContent = 'LingoWA · 通话字幕';
        const minimize = document.createElement('button'); minimize.type = 'button'; minimize.textContent = '收起';
        minimize.onclick = () => { const compact = panel.classList.toggle('compact'); minimize.textContent = compact ? '展开' : '收起'; minimize.setAttribute('aria-expanded', String(!compact)); };
        const close = document.createElement('button'); close.type = 'button'; close.textContent = '关闭并停止';
        close.onclick = () => {
            frame.contentWindow?.postMessage({type:'STOP_CALL_CAPTIONS'}, chrome.runtime.getURL('').replace(/\/$/, ''));
            setTimeout(() => panel.remove(), 100);
        };
        head.append(title, minimize, close);
        const frame = document.createElement('iframe');
        frame.title = '双向字幕与音频控制'; frame.src = chrome.runtime.getURL('captions/captions.html') + '?embedded=1';
        frame.allow = 'microphone; display-capture';
        panel.append(head, frame); document.body.append(panel);
    }
    chrome.runtime.onMessage.addListener((request, sender, reply) => {
        if (request.type === 'SHOW_CALL_CAPTIONS') { toggleCallCaptions(); reply({success:true}); }
    });

    // 字幕面板 ⇄ 页面内通话声音桥接（captions/call-bridge.js）之间的中转；只转发字幕相关消息。
    const CAPTIONS_ORIGIN = chrome.runtime.getURL('').replace(/\/$/, '');
    window.addEventListener('message', event => {
        const frame = document.querySelector('#wa-call-captions iframe');
        const data = event.data;
        if (event.source === window && data?.__wat === 'bridge-event') {
            frame?.contentWindow?.postMessage({type:'WAT_BRIDGE_EVENT', id:data.id, event:data.event}, CAPTIONS_ORIGIN);
        } else if (frame && event.source === frame.contentWindow && event.origin === CAPTIONS_ORIGIN && data?.type === 'WAT_BRIDGE_CMD') {
            window.postMessage({__wat:'bridge-cmd', cmd:data.cmd}, location.origin);
        }
    });

    // ─── 启动 ─────────────────────────────────────────────────────────
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
