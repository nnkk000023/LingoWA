/**
 * utils/i18n.js
 * LingoWA — 页面内注入 UI 的多语言文案
 * 默认语言为简体中文（zh-CN），仅包含本地翻译与语音转写功能词条。
 */

(function (global) {
    'use strict';

    // ─── 支持的语言字典 ──────────────────────────────────────────────
    const translations = {
        "zh-CN": {
            local_time: "当地",
            currency: "币种",
            customer_language: "客户语言",
            chat_language: "会话语言",
            readonly_channel: "只读频道",
            telegram_chat: "Telegram 会话",
            unknown_region: "未知地区",
            send_title: "将当前输入翻译成客户语言后发送；失败时保留原文",
            language_title: "选择发送翻译目标语言",
            send_translated: "翻译并发送",
            sending_translation: "翻译中…",
            btn_toggle_on: "翻译:开",
            btn_toggle_off: "翻译:关",
            btn_scan: "扫屏翻译",
            btn_scan_title: "翻译当前对话中的所有消息",
            scan_toast: "正在翻译当前对话消息...",
            lang_switched_toast: "发送翻译语言已切换为: {lang}",
            translating_toast: "正在翻译为 {lang}...",
            translate_success_toast: "已翻译为 {lang}，按 Enter 发送",
            call_captions: "通话字幕",
            voice_transcribe: "🎤 转文字并翻译",
            voice_fetching: "⏳ 正在获取语音…",
            voice_transcribing: "⏳ 正在识别语音…",
            voice_browser_transcribing: "⏳ 浏览器识别中…",
            voice_translating: "⏳ 正在翻译…",
            voice_retry: "↻ 重新识别",
            voice_original: "原文",
            voice_empty: "未识别到有效语音内容",
            voice_no_stt: "请先在插件设置页配置语音识别 API（推荐 Groq / 硅基流动，有免费额度），或使用 Chrome 135+",
        },
        "zh-TW": {
            local_time: "當地",
            currency: "幣別",
            customer_language: "客戶語言",
            chat_language: "會話語言",
            readonly_channel: "唯讀頻道",
            telegram_chat: "Telegram 會話",
            unknown_region: "未知地區",
            send_title: "將目前輸入翻譯成客戶語言後傳送；失敗時保留原文",
            language_title: "選擇傳送翻譯目標語言",
            send_translated: "翻譯並傳送",
            sending_translation: "翻譯中…",
            btn_toggle_on: "翻譯:開",
            btn_toggle_off: "翻譯:關",
            btn_scan: "掃屏翻譯",
            btn_scan_title: "翻譯目前對話中的所有訊息",
            scan_toast: "正在翻譯目前對話訊息...",
            lang_switched_toast: "發送翻譯語言已切換為: {lang}",
            translating_toast: "正在翻譯為 {lang}...",
            translate_success_toast: "已翻譯為 {lang}，按 Enter 傳送",
            call_captions: "通話字幕",
            voice_transcribe: "🎤 轉文字並翻譯",
            voice_fetching: "⏳ 正在取得語音…",
            voice_transcribing: "⏳ 正在辨識語音…",
            voice_browser_transcribing: "⏳ 瀏覽器辨識中…",
            voice_translating: "⏳ 正在翻譯…",
            voice_retry: "↻ 重新辨識",
            voice_original: "原文",
            voice_empty: "未辨識到有效語音內容",
            voice_no_stt: "請先在擴充功能設定頁設定語音辨識 API（推薦 Groq / 矽基流動），或使用 Chrome 135+",
        },
        "en": {
            local_time: "Local time",
            currency: "Currency",
            customer_language: "Customer language",
            chat_language: "Chat language",
            readonly_channel: "Channel",
            telegram_chat: "Telegram Chat",
            unknown_region: "Unknown region",
            send_title: "Translate your draft into the customer language and send. Keep the original if translation fails.",
            language_title: "Select the outgoing language",
            send_translated: "Translate & send",
            sending_translation: "Translating…",
            btn_toggle_on: "Translate: On",
            btn_toggle_off: "Translate: Off",
            btn_scan: "Translate chat",
            btn_scan_title: "Translate all messages in this conversation",
            scan_toast: "Translating messages in this conversation...",
            lang_switched_toast: "Send language switched to: {lang}",
            translating_toast: "Translating to {lang}...",
            translate_success_toast: "Translated to {lang}. Press Enter to send",
            call_captions: "Call captions",
            voice_transcribe: "🎤 Transcribe & translate",
            voice_fetching: "⏳ Fetching voice audio…",
            voice_transcribing: "⏳ Transcribing…",
            voice_browser_transcribing: "⏳ Browser recognizing…",
            voice_translating: "⏳ Translating…",
            voice_retry: "↻ Retry",
            voice_original: "Original",
            voice_empty: "No speech detected",
            voice_no_stt: "Please configure a speech-to-text API key in Settings (Groq / SiliconFlow recommended), or use Chrome 135+",
        },
        "es": {
            btn_toggle_on: "Traducir: Sí",
            btn_toggle_off: "Traducir: No",
            btn_scan: "Traducir chat",
            btn_scan_title: "Traducir todos los mensajes de esta conversación",
            scan_toast: "Traduciendo los mensajes de esta conversación...",
            lang_switched_toast: "Idioma de envío cambiado a: {lang}",
            translating_toast: "Traduciendo al {lang}...",
            translate_success_toast: "Traducido al {lang}. Pulsa Enter para enviar",
        },
        "pt": {
            btn_toggle_on: "Traduzir: Sim",
            btn_toggle_off: "Traduzir: Não",
            btn_scan: "Traduzir conversa",
            btn_scan_title: "Traduzir todas as mensagens desta conversa",
            scan_toast: "Traduzindo as mensagens desta conversa...",
            lang_switched_toast: "Idioma de envio alterado para: {lang}",
            translating_toast: "Traduzindo para {lang}...",
            translate_success_toast: "Traduzido para {lang}. Pressione Enter para enviar",
        },
        "ru": {
            btn_toggle_on: "Перевод: Вкл",
            btn_toggle_off: "Перевод: Выкл",
            btn_scan: "Перевести чат",
            btn_scan_title: "Перевести все сообщения в этом чате",
            scan_toast: "Перевод сообщений в этом чате...",
            lang_switched_toast: "Язык отправки изменён на: {lang}",
            translating_toast: "Перевод на {lang}...",
            translate_success_toast: "Переведено на {lang}. Нажмите Enter для отправки",
        },
        "ar": {
            btn_toggle_on: "الترجمة: تشغيل",
            btn_toggle_off: "الترجمة: إيقاف",
            btn_scan: "ترجمة المحادثة",
            btn_scan_title: "ترجمة جميع الرسائل في هذه المحادثة",
            scan_toast: "جارٍ ترجمة رسائل هذه المحادثة...",
            lang_switched_toast: "تم تغيير لغة الإرسال إلى: {lang}",
            translating_toast: "جارٍ الترجمة إلى {lang}...",
            translate_success_toast: "تمت الترجمة إلى {lang}. اضغط Enter للإرسال",
        },
    };

    /**
     * 智能检测用户浏览器原生语言（仅当显式需要时调用）
     * @returns {string}
     */
    function detectBrowserLocale() {
        const raw = (
            (global.navigator && global.navigator.language) ||
            (global.navigator && global.navigator.userLanguage) ||
            (global.chrome && chrome.i18n && chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) ||
            "zh-CN"
        ).toLowerCase();

        if (raw.startsWith("zh-tw") || raw.startsWith("zh-hk") || raw.startsWith("zh-hant") || raw.startsWith("zh-mo")) {
            return "zh-TW";
        }
        if (raw.startsWith("zh")) return "zh-CN";
        if (raw.startsWith("es")) return "es";
        if (raw.startsWith("pt")) return "pt";
        if (raw.startsWith("ru")) return "ru";
        if (raw.startsWith("ar")) return "ar";
        return "en";
    }

    // 默认界面语言始终为简体中文
    let currentLocale = "zh-CN";

    /**
     * 设置当前语言环境
     * @param {string} locale - "zh-CN" | "zh-TW" | "en" | ...
     */
    function setLocale(locale) {
        if (!locale || locale === "auto") {
            currentLocale = "zh-CN";
        } else if (translations[locale]) {
            currentLocale = locale;
        } else {
            currentLocale = "zh-CN";
        }
        return currentLocale;
    }

    /**
     * 获取当前生效的语言代码
     */
    function getLocale() {
        return currentLocale;
    }

    /**
     * 获取词条对应文本，支持变量插值
     * @param {string} key
     * @param {object} [params]
     * @returns {string}
     */
    function t(key, params = {}) {
        const dict = translations[currentLocale] || translations["zh-CN"];
        let text = dict[key];
        if (text === undefined) {
            text = (translations["zh-CN"] && translations["zh-CN"][key]) ||
                   (translations["en"] && translations["en"][key]) ||
                   key;
        }
        if (params && typeof params === "object") {
            for (const [k, v] of Object.entries(params)) {
                text = text.replace(new RegExp(`\\{${k}\\}`, "g"), v);
            }
        }
        return text;
    }

    // 暴露全局命名空间
    global.whatsAppI18n = {
        detectBrowserLocale,
        setLocale,
        getLocale,
        t,
        translations,
    };

    if (!global.i18n) {
        global.i18n = global.whatsAppI18n;
    }

})(typeof window !== "undefined" ? window : globalThis);
