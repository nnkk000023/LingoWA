/**
 * utils/translator.js
 * 翻译工具函数：在 content.js 中使用（发送消息给 background.js）
 */

/**
 * 请求 background.js 进行翻译
 * @param {string} text - 待翻译文本
 * @param {"inbound"|"outbound"} direction - 翻译方向
 * @param {string} [targetLang] - 可选，覆盖全局设置的目标语言代码
 * @param {object} [options] - 可选扩展参数（如 { context, orderHint }）
 * @returns {Promise<string>} 翻译结果
 */
async function requestTranslation(text, direction = "inbound", targetLang = null, options = null) {
    return new Promise((resolve, reject) => {
        if (!chrome.runtime?.id) {
            reject(new Error('扩展已更新，请刷新 WhatsApp 网页'));
            return;
        }
        const payload = { type: "TRANSLATE", text, direction, targetLang };
        if (options && typeof options === "object") {
            if (options.context) payload.context = options.context;
            if (typeof options.orderHint === "number") payload.orderHint = options.orderHint;
        }
        chrome.runtime.sendMessage(
            payload,
            response => {
                if (chrome.runtime.lastError) {
                    const message = chrome.runtime.lastError.message || '';
                    reject(new Error(/context invalidated/i.test(message)
                        ? '扩展已更新，请刷新 WhatsApp 网页'
                        : '扩展连接已中断，请刷新 WhatsApp 网页后重试'));
                    return;
                }
                if (response && response.success) {
                    resolve(response.result);
                } else {
                    reject(new Error(response?.error || "翻译失败"));
                }
            }
        );
    });
}

/**
 * 获取当前设置
 * @returns {Promise<object>}
 */
async function getExtSettings() {
    return new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ type: "GET_SETTINGS" }, response => {
            if (chrome.runtime.lastError) {
                reject(new Error(chrome.runtime.lastError.message));
                return;
            }
            resolve(response);
        });
    });
}

/**
 * 检测文本是否包含中文字符
 * @param {string} text
 * @returns {boolean}
 */
function containsChinese(text) {
    return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(text);
}

/**
 * 防抖函数工厂
 * @param {Function} fn
 * @param {number} delay
 */
function debounce(fn, delay) {
    let timer = null;
    return function (...args) {
        clearTimeout(timer);
        timer = setTimeout(() => fn.apply(this, args), delay);
    };
}
