/**
 * utils/country-data.js
 * 全球国家与地区数据字典（区号、国旗 Emoji、中英文国家名、时区、货币、官方语言代码）
 * 专为 WhatsApp 外贸客服、跨境电商、独立站询盘沟通深度定制
 */

const COUNTRY_DIAL_MAP = {
    "+1": {
        countryZh: "美国 / 加拿大",
        countryEn: "United States / Canada",
        flag: "🇺🇸",
        langZh: "英语",
        langEn: "English",
        timeZone: "America/New_York",
        langCode: "en",
        currency: "USD",
        currencySymbol: "$"
    },
    "+44": {
        countryZh: "英国",
        countryEn: "United Kingdom",
        flag: "🇬🇧",
        langZh: "英语",
        langEn: "English",
        timeZone: "Europe/London",
        langCode: "en",
        currency: "GBP",
        currencySymbol: "£"
    },
    "+49": {
        countryZh: "德国",
        countryEn: "Germany",
        flag: "🇩🇪",
        langZh: "德语",
        langEn: "German",
        timeZone: "Europe/Berlin",
        langCode: "de",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+33": {
        countryZh: "法国",
        countryEn: "France",
        flag: "🇫🇷",
        langZh: "法语",
        langEn: "French",
        timeZone: "Europe/Paris",
        langCode: "fr",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+39": {
        countryZh: "意大利",
        countryEn: "Italy",
        flag: "🇮🇹",
        langZh: "意大利语",
        langEn: "Italian",
        timeZone: "Europe/Rome",
        langCode: "it",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+34": {
        countryZh: "西班牙",
        countryEn: "Spain",
        flag: "🇪🇸",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "Europe/Madrid",
        langCode: "es",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+52": {
        countryZh: "墨西哥",
        countryEn: "Mexico",
        flag: "🇲🇽",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "America/Mexico_City",
        langCode: "es",
        currency: "MXN",
        currencySymbol: "$"
    },
    "+55": {
        countryZh: "巴西",
        countryEn: "Brazil",
        flag: "🇧🇷",
        langZh: "葡萄牙语",
        langEn: "Portuguese",
        timeZone: "America/Sao_Paulo",
        langCode: "pt",
        currency: "BRL",
        currencySymbol: "R$"
    },
    "+54": {
        countryZh: "阿根廷",
        countryEn: "Argentina",
        flag: "🇦🇷",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "America/Argentina/Buenos_Aires",
        langCode: "es",
        currency: "ARS",
        currencySymbol: "$"
    },
    "+56": {
        countryZh: "智利",
        countryEn: "Chile",
        flag: "🇨🇱",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "America/Santiago",
        langCode: "es",
        currency: "CLP",
        currencySymbol: "$"
    },
    "+57": {
        countryZh: "哥伦比亚",
        countryEn: "Colombia",
        flag: "🇨🇴",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "America/Bogota",
        langCode: "es",
        currency: "COP",
        currencySymbol: "$"
    },
    "+51": {
        countryZh: "秘鲁",
        countryEn: "Peru",
        flag: "🇵🇪",
        langZh: "西班牙语",
        langEn: "Spanish",
        timeZone: "America/Lima",
        langCode: "es",
        currency: "PEN",
        currencySymbol: "S/"
    },
    "+966": {
        countryZh: "沙特阿拉伯",
        countryEn: "Saudi Arabia",
        flag: "🇸🇦",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Asia/Riyadh",
        langCode: "ar",
        currency: "SAR",
        currencySymbol: "﷼"
    },
    "+971": {
        countryZh: "阿联酋 (迪拜)",
        countryEn: "United Arab Emirates",
        flag: "🇦🇪",
        langZh: "阿拉伯语 / 英语",
        langEn: "Arabic / English",
        timeZone: "Asia/Dubai",
        langCode: "ar",
        currency: "AED",
        currencySymbol: "د.إ"
    },
    "+974": {
        countryZh: "卡塔尔",
        countryEn: "Qatar",
        flag: "🇶🇦",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Asia/Qatar",
        langCode: "ar",
        currency: "QAR",
        currencySymbol: "﷼"
    },
    "+965": {
        countryZh: "科威特",
        countryEn: "Kuwait",
        flag: "🇰🇼",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Asia/Kuwait",
        langCode: "ar",
        currency: "KWD",
        currencySymbol: "KD"
    },
    "+968": {
        countryZh: "阿曼",
        countryEn: "Oman",
        flag: "🇴🇲",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Asia/Muscat",
        langCode: "ar",
        currency: "OMR",
        currencySymbol: "﷼"
    },
    "+973": {
        countryZh: "巴林",
        countryEn: "Bahrain",
        flag: "🇧🇭",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Asia/Bahrain",
        langCode: "ar",
        currency: "BHD",
        currencySymbol: "BD"
    },
    "+20": {
        countryZh: "埃及",
        countryEn: "Egypt",
        flag: "🇪🇬",
        langZh: "阿拉伯语",
        langEn: "Arabic",
        timeZone: "Africa/Cairo",
        langCode: "ar",
        currency: "EGP",
        currencySymbol: "E£"
    },
    "+90": {
        countryZh: "土耳其",
        countryEn: "Turkey",
        flag: "🇹🇷",
        langZh: "土耳其语",
        langEn: "Turkish",
        timeZone: "Europe/Istanbul",
        langCode: "tr",
        currency: "TRY",
        currencySymbol: "₺"
    },
    "+7": {
        countryZh: "俄罗斯 / 哈萨克斯坦",
        countryEn: "Russia / Kazakhstan",
        flag: "🇷🇺",
        langZh: "俄语",
        langEn: "Russian",
        timeZone: "Europe/Moscow",
        langCode: "ru",
        currency: "RUB",
        currencySymbol: "₽"
    },
    "+81": {
        countryZh: "日本",
        countryEn: "Japan",
        flag: "🇯🇵",
        langZh: "日语",
        langEn: "Japanese",
        timeZone: "Asia/Tokyo",
        langCode: "ja",
        currency: "JPY",
        currencySymbol: "¥"
    },
    "+82": {
        countryZh: "韩国",
        countryEn: "South Korea",
        flag: "🇰🇷",
        langZh: "韩语",
        langEn: "Korean",
        timeZone: "Asia/Seoul",
        langCode: "ko",
        currency: "KRW",
        currencySymbol: "₩"
    },
    "+86": {
        countryZh: "中国",
        countryEn: "China",
        flag: "🇨🇳",
        langZh: "中文 (简体)",
        langEn: "Chinese (Simplified)",
        timeZone: "Asia/Shanghai",
        langCode: "zh-CN",
        currency: "CNY",
        currencySymbol: "¥"
    },
    "+852": {
        countryZh: "中国香港",
        countryEn: "Hong Kong",
        flag: "🇭🇰",
        langZh: "繁体中文 / 英语",
        langEn: "Traditional Chinese / English",
        timeZone: "Asia/Hong_Kong",
        langCode: "zh-TW",
        currency: "HKD",
        currencySymbol: "HK$"
    },
    "+853": {
        countryZh: "中国澳门",
        countryEn: "Macao",
        flag: "🇲🇴",
        langZh: "中文 / 葡萄牙语",
        langEn: "Chinese / Portuguese",
        timeZone: "Asia/Macau",
        langCode: "zh-TW",
        currency: "MOP",
        currencySymbol: "MOP$"
    },
    "+886": {
        countryZh: "中国台湾",
        countryEn: "Taiwan",
        flag: "🇹🇼",
        langZh: "繁体中文",
        langEn: "Traditional Chinese",
        timeZone: "Asia/Taipei",
        langCode: "zh-TW",
        currency: "TWD",
        currencySymbol: "NT$"
    },
    "+65": {
        countryZh: "新加坡",
        countryEn: "Singapore",
        flag: "🇸🇬",
        langZh: "英语 / 华语 / 马来语",
        langEn: "English / Chinese / Malay",
        timeZone: "Asia/Singapore",
        langCode: "en",
        currency: "SGD",
        currencySymbol: "S$"
    },
    "+60": {
        countryZh: "马来西亚",
        countryEn: "Malaysia",
        flag: "🇲🇾",
        langZh: "马来语 / 英语 / 华语",
        langEn: "Malay / English / Chinese",
        timeZone: "Asia/Kuala_Lumpur",
        langCode: "ms",
        currency: "MYR",
        currencySymbol: "RM"
    },
    "+62": {
        countryZh: "印度尼西亚",
        countryEn: "Indonesia",
        flag: "🇮🇩",
        langZh: "印尼语",
        langEn: "Indonesian",
        timeZone: "Asia/Jakarta",
        langCode: "id",
        currency: "IDR",
        currencySymbol: "Rp"
    },
    "+66": {
        countryZh: "泰国",
        countryEn: "Thailand",
        flag: "🇹🇭",
        langZh: "泰语",
        langEn: "Thai",
        timeZone: "Asia/Bangkok",
        langCode: "th",
        currency: "THB",
        currencySymbol: "฿"
    },
    "+84": {
        countryZh: "越南",
        countryEn: "Vietnam",
        flag: "🇻🇳",
        langZh: "越南语",
        langEn: "Vietnamese",
        timeZone: "Asia/Ho_Chi_Minh",
        langCode: "vi",
        currency: "VND",
        currencySymbol: "₫"
    },
    "+63": {
        countryZh: "菲律宾",
        countryEn: "Philippines",
        flag: "🇵🇭",
        langZh: "英语 / 他加禄语",
        langEn: "English / Tagalog",
        timeZone: "Asia/Manila",
        langCode: "en",
        currency: "PHP",
        currencySymbol: "₱"
    },
    "+91": {
        countryZh: "印度",
        countryEn: "India",
        flag: "🇮🇳",
        langZh: "印地语 / 英语",
        langEn: "Hindi / English",
        timeZone: "Asia/Kolkata",
        langCode: "en",
        currency: "INR",
        currencySymbol: "₹"
    },
    "+92": {
        countryZh: "巴基斯坦",
        countryEn: "Pakistan",
        flag: "🇵🇰",
        langZh: "乌尔都语 / 英语",
        langEn: "Urdu / English",
        timeZone: "Asia/Karachi",
        langCode: "ur",
        currency: "PKR",
        currencySymbol: "₨"
    },
    "+880": {
        countryZh: "孟加拉国",
        countryEn: "Bangladesh",
        flag: "🇧🇩",
        langZh: "孟加拉语",
        langEn: "Bengali",
        timeZone: "Asia/Dhaka",
        langCode: "bn",
        currency: "BDT",
        currencySymbol: "৳"
    },
    "+61": {
        countryZh: "澳大利亚",
        countryEn: "Australia",
        flag: "🇦🇺",
        langZh: "英语",
        langEn: "English",
        timeZone: "Australia/Sydney",
        langCode: "en",
        currency: "AUD",
        currencySymbol: "A$"
    },
    "+64": {
        countryZh: "新西兰",
        countryEn: "New Zealand",
        flag: "🇳🇿",
        langZh: "英语",
        langEn: "English",
        timeZone: "Pacific/Auckland",
        langCode: "en",
        currency: "NZD",
        currencySymbol: "NZ$"
    },
    "+27": {
        countryZh: "南非",
        countryEn: "South Africa",
        flag: "🇿🇦",
        langZh: "英语 / 南非荷兰语",
        langEn: "English / Afrikaans",
        timeZone: "Africa/Johannesburg",
        langCode: "en",
        currency: "ZAR",
        currencySymbol: "R"
    },
    "+234": {
        countryZh: "尼日利亚",
        countryEn: "Nigeria",
        flag: "🇳🇬",
        langZh: "英语",
        langEn: "English",
        timeZone: "Africa/Lagos",
        langCode: "en",
        currency: "NGN",
        currencySymbol: "₦"
    },
    "+254": {
        countryZh: "肯尼亚",
        countryEn: "Kenya",
        flag: "🇰🇪",
        langZh: "英语 / 斯瓦希里语",
        langEn: "English / Swahili",
        timeZone: "Africa/Nairobi",
        langCode: "en",
        currency: "KES",
        currencySymbol: "KSh"
    },
    "+212": {
        countryZh: "摩洛哥",
        countryEn: "Morocco",
        flag: "🇲🇦",
        langZh: "阿拉伯语 / 法语",
        langEn: "Arabic / French",
        timeZone: "Africa/Casablanca",
        langCode: "ar",
        currency: "MAD",
        currencySymbol: "DH"
    },
    "+216": {
        countryZh: "突尼斯",
        countryEn: "Tunisia",
        flag: "🇹🇳",
        langZh: "阿拉伯语 / 法语",
        langEn: "Arabic / French",
        timeZone: "Africa/Tunis",
        langCode: "ar",
        currency: "TND",
        currencySymbol: "DT"
    },
    "+213": {
        countryZh: "阿尔及利亚",
        countryEn: "Algeria",
        flag: "🇩🇿",
        langZh: "阿拉伯语 / 法语",
        langEn: "Arabic / French",
        timeZone: "Africa/Algiers",
        langCode: "ar",
        currency: "DZD",
        currencySymbol: "DA"
    },
    "+31": {
        countryZh: "荷兰",
        countryEn: "Netherlands",
        flag: "🇳🇱",
        langZh: "荷兰语",
        langEn: "Dutch",
        timeZone: "Europe/Amsterdam",
        langCode: "nl",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+32": {
        countryZh: "比利时",
        countryEn: "Belgium",
        flag: "🇧🇪",
        langZh: "荷兰语 / 法语 / 德语",
        langEn: "Dutch / French / German",
        timeZone: "Europe/Brussels",
        langCode: "nl",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+41": {
        countryZh: "瑞士",
        countryEn: "Switzerland",
        flag: "🇨🇭",
        langZh: "德语 / 法语 / 意大利语",
        langEn: "German / French / Italian",
        timeZone: "Europe/Zurich",
        langCode: "de",
        currency: "CHF",
        currencySymbol: "CHF"
    },
    "+43": {
        countryZh: "奥地利",
        countryEn: "Austria",
        flag: "🇦🇹",
        langZh: "德语",
        langEn: "German",
        timeZone: "Europe/Vienna",
        langCode: "de",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+46": {
        countryZh: "瑞典",
        countryEn: "Sweden",
        flag: "🇸🇪",
        langZh: "瑞典语",
        langEn: "Swedish",
        timeZone: "Europe/Stockholm",
        langCode: "sv",
        currency: "SEK",
        currencySymbol: "kr"
    },
    "+47": {
        countryZh: "挪威",
        countryEn: "Norway",
        flag: "🇳🇴",
        langZh: "挪威语",
        langEn: "Norwegian",
        timeZone: "Europe/Oslo",
        langCode: "no",
        currency: "NOK",
        currencySymbol: "kr"
    },
    "+45": {
        countryZh: "丹麦",
        countryEn: "Denmark",
        flag: "🇩🇰",
        langZh: "丹麦语",
        langEn: "Danish",
        timeZone: "Europe/Copenhagen",
        langCode: "da",
        currency: "DKK",
        currencySymbol: "kr"
    },
    "+358": {
        countryZh: "芬兰",
        countryEn: "Finland",
        flag: "🇫🇮",
        langZh: "芬兰语",
        langEn: "Finnish",
        timeZone: "Europe/Helsinki",
        langCode: "fi",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+48": {
        countryZh: "波兰",
        countryEn: "Poland",
        flag: "🇵🇱",
        langZh: "波兰语",
        langEn: "Polish",
        timeZone: "Europe/Warsaw",
        langCode: "pl",
        currency: "PLN",
        currencySymbol: "zł"
    },
    "+420": {
        countryZh: "捷克",
        countryEn: "Czech Republic",
        flag: "🇨🇿",
        langZh: "捷克语",
        langEn: "Czech",
        timeZone: "Europe/Prague",
        langCode: "cs",
        currency: "CZK",
        currencySymbol: "Kč"
    },
    "+30": {
        countryZh: "希腊",
        countryEn: "Greece",
        flag: "🇬🇷",
        langZh: "希腊语",
        langEn: "Greek",
        timeZone: "Europe/Athens",
        langCode: "el",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+351": {
        countryZh: "葡萄牙",
        countryEn: "Portugal",
        flag: "🇵🇹",
        langZh: "葡萄牙语",
        langEn: "Portuguese",
        timeZone: "Europe/Lisbon",
        langCode: "pt",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+353": {
        countryZh: "爱尔兰",
        countryEn: "Ireland",
        flag: "🇮🇪",
        langZh: "英语",
        langEn: "English",
        timeZone: "Europe/Dublin",
        langCode: "en",
        currency: "EUR",
        currencySymbol: "€"
    },
    "+972": {
        countryZh: "以色列",
        countryEn: "Israel",
        flag: "🇮🇱",
        langZh: "希伯来语 / 英语",
        langEn: "Hebrew / English",
        timeZone: "Asia/Jerusalem",
        langCode: "he",
        currency: "ILS",
        currencySymbol: "₪"
    },
    "+380": {
        countryZh: "乌克兰",
        countryEn: "Ukraine",
        flag: "🇺🇦",
        langZh: "乌克兰语",
        langEn: "Ukrainian",
        timeZone: "Europe/Kyiv",
        langCode: "uk",
        currency: "UAH",
        currencySymbol: "₴"
    }
};

/**
 * 从原始手机号或字符串解析国家区号
 * @param {string} rawPhone - 手机号码或带加号的文本
 * @returns {object|null} 解析出的国家信息对象
 */
function parseCountryFromPhone(rawPhone) {
    if (!rawPhone || typeof rawPhone !== "string") return null;
    let clean = rawPhone.trim().replace(/[\s\-\(\)]/g, "");
    if (!clean.startsWith("+")) {
        const match = rawPhone.match(/\+[\d\s\-\(\)]+/);
        if (match) {
            clean = match[0].replace(/[\s\-\(\)]/g, "");
        } else {
            return null;
        }
    }

    // 按区号长度降序匹配（先匹配 +1242, +966，后匹配 +1）
    const dialCodes = Object.keys(COUNTRY_DIAL_MAP).sort((a, b) => b.length - a.length);
    for (const code of dialCodes) {
        if (clean.startsWith(code)) {
            const data = COUNTRY_DIAL_MAP[code];
            // 北美特化判断 (+1 区分美国和加拿大)
            if (code === "+1") {
                const pureDigits = clean.replace(/\D/g, "");
                const areaCode = pureDigits.length >= 4 ? pureDigits.slice(1, 4) : "";
                const canadaAreaCodes = ["204", "236", "249", "250", "289", "306", "343", "365", "403", "416", "418", "431", "437", "438", "450", "506", "514", "519", "548", "579", "581", "587", "604", "613", "639", "647", "705", "709", "778", "780", "782", "807", "819", "825", "867", "873", "902", "905"];
                if (canadaAreaCodes.includes(areaCode)) {
                    return {
                        dialCode: "+1",
                        countryZh: "加拿大",
                        countryEn: "Canada",
                        flag: "🇨🇦",
                        langZh: "英语 / 法语",
                        langEn: "English / French",
                        timeZone: "America/Toronto",
                        langCode: "en",
                        currency: "CAD",
                        currencySymbol: "C$"
                    };
                }
                return {
                    dialCode: "+1",
                    countryZh: "美国",
                    countryEn: "United States",
                    flag: "🇺🇸",
                    langZh: "英语",
                    langEn: "English",
                    timeZone: "America/New_York",
                    langCode: "en",
                    currency: "USD",
                    currencySymbol: "$"
                };
            }
            return { dialCode: code, ...data };
        }
    }

    return null;
}

/**
 * 计算指定时区的当前当地时间
 * @param {string} timeZone - IANA 时区标识符（如 Asia/Riyadh, Europe/London）
 * @returns {{ timeStr: string, dateStr: string, isWorkingHours: boolean }}
 */
function getLocalTimeByTimeZone(timeZone) {
    try {
        const now = new Date();
        const timeOptions = {
            timeZone: timeZone || "UTC",
            hour12: false,
            hour: "2-digit",
            minute: "2-digit"
        };
        const dateOptions = {
            timeZone: timeZone || "UTC",
            month: "2-digit",
            day: "2-digit",
            weekday: "short"
        };

        const timeStr = new Intl.DateTimeFormat("zh-CN", timeOptions).format(now);
        const dateStr = new Intl.DateTimeFormat("zh-CN", dateOptions).format(now);

        // 判断是否为工作时间 (09:00 - 18:00)
        const hour = parseInt(timeStr.split(":")[0], 10);
        const isWorkingHours = hour >= 9 && hour < 18;

        return { timeStr, dateStr, isWorkingHours };
    } catch (e) {
        return { timeStr: "--:--", dateStr: "", isWorkingHours: false };
    }
}

// 导出给 content.js 或 node 环境
if (typeof module !== "undefined" && module.exports) {
    module.exports = { COUNTRY_DIAL_MAP, parseCountryFromPhone, getLocalTimeByTimeZone };
}
