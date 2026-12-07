(function(g){'use strict';
const dictionary={
  "LingoWA 设置": "LingoWA Settings",
  "WhatsApp 实时翻译 · 语音助手": "WhatsApp Live Translation & Voice",
  "WhatsApp · Telegram 实时翻译与语音助手": "WhatsApp & Telegram Live Translation & Voice",
  "翻译引擎与语言": "Translation & Languages",
  "语音消息转文字": "Voice Transcription",
  "显示与交互": "Appearance & UX",
  "性能与 Token 优化": "Performance & Tokens",
  "客户联系人备份": "Contact Backup",
  "翻译设置": "Translation settings",
  "翻译引擎": "Translation engine",
  "Google 翻译（免费）": "Google Translate (Free)",
  "Google 翻译": "Google Translate",
  "源语言": "Source language",
  "接收消息的原始语言": "Original language of incoming messages",
  "自动检测": "Detect automatically",
  "目标语言": "Incoming language",
  "接收消息翻译成什么语言": "Translate incoming messages into this language",
  "发送翻译语言": "Outgoing language",
  "输入框文字翻译成什么语言发送": "Translate your draft into this language before sending",
  "使用 DeepL 时需要填写": "Required when using DeepL",
  "显示设置": "Appearance",
  "译文颜色": "Translation color",
  "默认为浅/深色自适应主题色": "Adaptive light/dark theme color by default",
  "恢复默认": "Reset",
  "译文字号 (px)": "Translation size (px)",
  "显示原文": "Show original text",
  "关闭后已翻译消息的原文自动弱化收起，鼠标悬停可查看": "When off, original text on translated messages is dimmed until hovered",
  "客户国家信息条": "Customer country bar",
  "在聊天顶部显示买家国家、当地时区与货币": "Show country, local time and currency above the chat",
  "视口优先懒加载翻译": "Viewport-first lazy translation",
  "开启后优先翻译屏幕内最新消息，滚动查看历史时再按需翻译，可大幅降低长会话 Token 消耗": "Prioritize visible messages and translate older ones on scroll to save tokens",
  "DeepSeek 调用": "DeepSeek Calls",
  "后台缓存命中": "Cache Hits",
  "前缀缓存率": "Prefix Cache Rate",
  "累计消耗 Token": "Total Tokens",
  "清空翻译缓存": "Clear translation cache",
  "重置统计": "Reset stats",
  "翻译缓存已清空": "Translation cache cleared",
  "Token 统计已重置": "Token stats reset",
  "客户联系人备份与导出": "Contact backup & export",
  "提取已识别买家的号码、国家与专属语言，导出为 CSV 表格或 vCard 通讯录，防止封号丢客。": "Export recognized customer numbers, countries and preferred languages as CSV or vCard.",
  "导出联系人 (CSV)": "Export contacts (CSV)",
  "导出通讯录 (vCard)": "Export contacts (vCard)",
  "已识别买家": "Recognized customers",
  "已记忆语言客户": "Saved language preferences",
  "覆盖国家 / 地区": "Countries / regions",
  "检查中...": "Checking…",
  "保存全部设置": "Save all settings",
  "保存设置": "Save settings",
  "✓ 已保存": "✓ Saved",
  "启用/禁用翻译": "Enable / disable translation",
  "文本": "Text",
  "语音": "Voice",
  "接收翻译": "Incoming",
  "发送翻译": "Outgoing",
  "语音自动转写": "Auto voice STT",
  "翻译关联上下文": "Context-aware AI",
  "翻译关联上下文（AI 引擎）": "Context-aware translation (AI)",
  "使用 DeepSeek AI 时附带最近 4 条聊天记录作为语境，显著提升代词、报价与业务术语的翻译准确率（会略增输入 Token）": "Include up to 4 recent messages as context for DeepSeek AI to improve pronoun and trade-term accuracy (slightly increases input tokens)",
  "完整设置": "All settings",
  "设置": "Settings",
  "去配置": "Configure",
  "状态未知": "Unavailable",
  "设置已保存": "Settings saved",
  "界面语言": "Language",
  "通话双向字幕": "Call captions",
  "数据处理说明": "Data handling",
  "GitHub 开源仓库 →": "GitHub Repository →",
  "密钥仅保存在本机浏览器，直连你所选的翻译与语音识别服务。": "Keys stay on this device and connect directly to your chosen providers.",
  "Google 免费": "Google Free",
  "DeepL 已配置": "DeepL Ready",
  "DeepL 未配密钥": "DeepL No Key",
  "DeepSeek 已就绪": "DeepSeek Ready",
  "DeepSeek 未配置": "DeepSeek No Key",
  "浏览器识别": "Browser STT",
  "翻译我发送的消息": "Translate messages I send",
  "默认关闭：自己写的内容通常不必再翻回来，关闭后可少发近一半请求": "Off by default: your own messages rarely need translating back, and turning it off halves requests.",
  "DeepSeek API Key": "DeepSeek API Key",
  "用自己的密钥直连 DeepSeek；密钥只保存在本机": "Connect to DeepSeek with your own key; the key stays on this device.",
  "未配置": "Not set",
  "显示": "Show",
  "隐藏": "Hide",
  "清除": "Clear",
  "测试并保存": "Test & save",
  "deepseek-chat · V3（推荐，速度快）": "deepseek-chat · V3 (recommended, fast)",
  "deepseek-reasoner · R1（更慢、更贵）": "deepseek-reasoner · R1 (slower, costlier)",
  "设置与 API Key 已保存到本机": "Settings and API key saved on this device",
  "本机 DeepSeek 密钥已删除": "Local DeepSeek key deleted",
  "连接成功": "Connected",
  "语音消息转文字设置": "Voice message transcription settings",
  "自动转文字并翻译": "Auto-transcribe & translate voice",
  "收到客户新语音时自动转文字并翻译（未配置密钥时需手动点击识别）": "Automatically transcribe and translate new incoming voice messages (manual click when no API key is set)",
  "语音识别服务": "Speech-to-text provider",
  "Groq Whisper（免费额度高、极速识别，推荐）": "Groq Whisper (generous free tier, fast, recommended)",
  "硅基流动 SenseVoice（国内直连，免代理）": "SiliconFlow SenseVoice (direct access in China)",
  "OpenAI Whisper": "OpenAI Whisper",
  "自定义 OpenAI 兼容接口": "Custom OpenAI-compatible endpoint",
  "浏览器内置识别（免密钥，需 Chrome 135+）": "Browser built-in speech recognition (no key, Chrome 135+)",
  "语音识别 API Key": "Speech-to-text API Key",
  "密钥仅保存在本机浏览器，直连所选语音识别服务": "Key stays on this device and connects directly to your chosen STT provider",
  "本机语音识别密钥已删除": "Local STT key deleted"
};
let locale='zh-CN'; const originals=new WeakMap();
function tr(s){return locale==='en'?(dictionary[s]||s):s;}
function apply(root=document.body){
  if(locale!=='en'||!root)return;
  const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let n;
  while(n=walk.nextNode()){
    if(n.parentElement?.closest('script,style,textarea,[contenteditable],.wa-translated-text,.wa-trans-original'))continue;
    const current=n.nodeValue.trim();
    let original=originals.get(n);
    if(!original||(!Object.values(dictionary).includes(current)&&current!==original.trim())){original=n.nodeValue;originals.set(n,original);}
    const key=original.trim();
    if(dictionary[key]){const value=original.replace(key,tr(key));if(n.nodeValue!==value)n.nodeValue=value;}
  }
  for(const el of root.querySelectorAll('[placeholder],[title],[aria-label]'))for(const a of ['placeholder','title','aria-label']){const v=el.getAttribute(a);if(dictionary[v])el.setAttribute(a,tr(v));}
}
async function init(){
  const s=await chrome.storage.sync.get({uiLang:'zh-CN'});
  locale=s.uiLang==='en'?'en':'zh-CN';
  document.documentElement.lang=locale;
  const select=document.getElementById('uiLang');
  if(select){select.value=locale;select.onchange=async()=>{await chrome.storage.sync.set({uiLang:select.value});location.reload();};}
  if(locale==='en'){
    apply();
    let timer=null;
    new MutationObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>apply(),60);}).observe(document.body,{subtree:true,childList:true,characterData:true});
  }
}
g.WALocale={tr,get locale(){return locale;},init};document.addEventListener('DOMContentLoaded',init);
})(globalThis);
