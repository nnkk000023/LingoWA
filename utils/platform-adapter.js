/**
 * utils/platform-adapter.js
 * LingoWA — 跨平台 DOM 适配器
 * 支持：
 *   - WhatsApp Web (web.whatsapp.com) -> 'whatsapp'
 *   - Telegram Web K (web.telegram.org/k/) -> 'telegram-k'
 *   - Telegram Web A (web.telegram.org/a/) -> 'telegram-a'
 */
(function (global) {
    'use strict';

    const WA_BUBBLE_EXCLUDE = "#side, [data-testid='chat-list'], [role='navigation'], footer, header, [data-testid='conversation-header']";
    const TGK_BUBBLE_EXCLUDE = "#column-left, #column-right, .chat-input, .topbar, .pinned-message, .popup, .wa-trans-result, .wa-voice-panel";
    const TGA_BUBBLE_EXCLUDE = "#LeftColumn, #RightColumn, .Composer, .MiddleHeader, .HeaderPinnedMessage, .Modal, .wa-trans-result, .wa-voice-panel";

    function isTelegram() {
        return typeof location !== 'undefined' && location.hostname === 'web.telegram.org';
    }

    function isWhatsApp() {
        return typeof location !== 'undefined' && location.hostname === 'web.whatsapp.com';
    }

    function getPlatform() {
        return isTelegram() ? 'telegram' : 'whatsapp';
    }

    function getVariant() {
        if (!isTelegram()) return 'whatsapp';
        const path = (typeof location !== 'undefined' && location.pathname) || '';
        if (path.startsWith('/k')) return 'telegram-k';
        if (path.startsWith('/a')) return 'telegram-a';

        if (typeof document !== 'undefined') {
            if (document.querySelector('#column-center, .bubbles-inner, .chat-input')) {
                return 'telegram-k';
            }
            if (document.querySelector('#MiddleColumn, .MessageList, #editable-message-text')) {
                return 'telegram-a';
            }
        }
        return 'telegram-k';
    }

    function applyRootAttributes() {
        if (typeof document === 'undefined' || !document.documentElement) return;
        document.documentElement.dataset.lwPlatform = getPlatform();
        document.documentElement.dataset.lwVariant = getVariant();
    }

    // ─── 会话根节点与滚动检测 ─────────────────────────────────────────
    function getChatRoot() {
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return (
                document.querySelector('#column-center .chat.active') ||
                document.querySelector('#column-center .chat') ||
                document.getElementById('column-center')
            );
        }
        if (variant === 'telegram-a') {
            return (
                document.querySelector('#MiddleColumn .MessageList') ||
                document.getElementById('MiddleColumn')
            );
        }
        return document.getElementById('main') || document.body;
    }

    function isScrollTargetInChat(target) {
        if (!target || target.nodeType !== 1 || !target.closest) return false;
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return Boolean(target.closest('#column-center .chat.active, .bubbles, #column-center'));
        }
        if (variant === 'telegram-a') {
            return Boolean(target.closest('#MiddleColumn, .MessageList'));
        }
        return Boolean(target.closest('#main'));
    }

    // ─── 消息气泡发现与方向判断 ──────────────────────────────────────
    function collectMessageBubbles(root) {
        const scope = root || getChatRoot();
        if (!scope) return [];

        const variant = getVariant();
        const bubbles = new Set();

        if (variant === 'telegram-k') {
            const candidates = scope.querySelectorAll(
                '.bubble[data-mid]:not(.is-date):not(.service), .bubble.is-in:not(.service), .bubble.is-out:not(.service)'
            );
            for (const el of candidates) {
                if (el.closest(TGK_BUBBLE_EXCLUDE)) continue;
                const canonical = el.closest('.bubble') || el;
                if (!canonical.closest(TGK_BUBBLE_EXCLUDE)) {
                    bubbles.add(canonical);
                }
            }
            return Array.from(bubbles);
        }

        if (variant === 'telegram-a') {
            const candidates = scope.querySelectorAll(
                '.Message[data-message-id]:not(.ActionMessage), .message-list-item.Message:not(.ActionMessage)'
            );
            for (const el of candidates) {
                if (el.closest(TGA_BUBBLE_EXCLUDE)) continue;
                const canonical = el.closest('.Message') || el;
                if (!canonical.closest(TGA_BUBBLE_EXCLUDE)) {
                    bubbles.add(canonical);
                }
            }
            return Array.from(bubbles);
        }

        // WhatsApp Web
        const candidates = scope.querySelectorAll(
            'div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out'
        );
        for (const el of candidates) {
            if (el.closest(WA_BUBBLE_EXCLUDE)) continue;
            const canonical = el.closest('div[data-id]') || el.closest('div[data-testid="msg-container"]') || el;
            if (!canonical.closest(WA_BUBBLE_EXCLUDE)) {
                bubbles.add(canonical);
            }
        }
        for (const pre of scope.querySelectorAll('[data-pre-plain-text]')) {
            if (pre.closest(WA_BUBBLE_EXCLUDE)) continue;
            const canonical = pre.closest('div[data-id], div[data-testid="msg-container"], div[role="row"], div.message-in, div.message-out') || pre.parentElement;
            if (canonical) bubbles.add(canonical);
        }
        return Array.from(bubbles);
    }

    function isOutboundBubble(bubble) {
        if (!bubble) return false;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            if (bubble.classList?.contains('is-out')) return true;
            if (bubble.classList?.contains('is-in')) return false;
            return false;
        }
        if (variant === 'telegram-a') {
            return Boolean(bubble.classList?.contains('own'));
        }

        // WhatsApp Web
        const msgId = bubble.getAttribute?.('data-id') || bubble.dataset?.id || '';
        if (msgId.startsWith('true_')) return true;
        if (msgId.startsWith('false_')) return false;

        const classStr = bubble.className || '';
        if (classStr.includes('message-out')) return true;
        if (classStr.includes('message-in')) return false;

        if (bubble.querySelector('[data-icon="msg-check"], [data-icon="msg-dblcheck"], [data-icon="msg-time"]')) {
            return true;
        }
        return false;
    }

    // ─── 原文清理与元数据剥离选择器 ──────────────────────────────────
    function getMetaStripSelectors(options = {}) {
        const base = [
            '.wa-trans-result', '[data-wa-trans]', '.wa-trans-text', '.wa-trans-badge',
            '.wa-voice-panel', '[data-wa-voice]'
        ];
        const variant = getVariant();

        if (variant === 'telegram-k') {
            base.push(
                '.time', '.time-inner', '.inner.tgico', '.reactions', '.reactions-container',
                '.reply-markup', '.bubble-beside-button', '.name', '.peer-title',
                '.document-container', '.audio-time', '.audio-subtitle',
                '.transcribed-text-loading', '.message-views', '.clearfix', '.bubble-tail', '.message-time',
                'button', '.btn-icon'
            );
            if (options.excludeQuote) {
                base.push('.reply', '.reply-content', '[data-wa-quote-container="true"]');
            }
            return base;
        }

        if (variant === 'telegram-a') {
            base.push(
                '.MessageMeta', '.Reactions', '.ReactionButton', '.CommentButton',
                '.quick-reaction', '.message-views', '.message-time',
                '.sender-title', '.message-title', '.Audio', 'button'
            );
            if (options.excludeQuote) {
                base.push('.EmbeddedMessage', '[data-wa-quote-container="true"]');
            }
            return base;
        }

        // WhatsApp Web
        base.push(
            "[data-testid='msg-meta']", "[class*='bubble-meta']", "[data-icon]",
            "span[role='button']:not([data-icon])", "button[class*='read-more']"
        );
        if (options.excludeQuote) {
            base.push("[data-testid='quoted-message']", "[data-wa-quote-container='true']", ".quoted-mention");
        }
        return base;
    }

    function isQuoteAncestor(el) {
        return Boolean(el?.closest?.('[data-wa-quote-container="true"], [data-testid="quoted-message"], .reply, .EmbeddedMessage'));
    }

    // ─── 引用消息与正文目标定位 ──────────────────────────────────────
    function collectLeafTextElements(root, helpers) {
        if (!root) return [];
        const rawNodes = [...root.querySelectorAll('span[dir="ltr"], span[dir="rtl"], span[dir="auto"], p[dir="ltr"], p[dir="rtl"], p[dir="auto"]')]
            .filter(el => !el.closest('.wa-trans-result, [data-wa-trans], .wa-voice-panel, [data-wa-voice], [data-icon], [data-testid="msg-meta"], [class*="bubble-meta"]'));
        return rawNodes.filter(el => {
            if (rawNodes.some(other => other !== el && el.contains(other))) return false;
            return Boolean(helpers.getCleanOriginalText(el));
        });
    }

    function findQuotedTarget(bubble, helpers) {
        if (!bubble) return null;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const replyEl = bubble.querySelector('.bubble-content .reply, .reply');
            if (!replyEl || replyEl.closest('.wa-trans-result, [data-wa-trans]')) return null;
            replyEl.dataset.waQuoteContainer = 'true';
            const span =
                replyEl.querySelector('.reply-subtitle .translatable-message') ||
                replyEl.querySelector('.reply-subtitle');
            if (!span || !helpers.getCleanOriginalText(span)) return null;
            return {
                container: replyEl.querySelector('.reply-content') || replyEl,
                span
            };
        }

        if (variant === 'telegram-a') {
            const embEl = bubble.querySelector('.EmbeddedMessage');
            if (!embEl || embEl.closest('.wa-trans-result, [data-wa-trans]')) return null;
            embEl.dataset.waQuoteContainer = 'true';
            const span =
                embEl.querySelector('.embedded-text-wrapper') ||
                embEl.querySelector('.message-text > p') ||
                embEl.querySelector('.message-text');
            if (!span || !helpers.getCleanOriginalText(span)) return null;
            return {
                container: embEl.querySelector('.message-text') || embEl,
                span
            };
        }

        // WhatsApp Web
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
                const btnText = (btn.textContent || '').trim();
                if (/read\s*more|查看更多|展开/i.test(btnText) && btnText.length < 20) continue;
                const label = btn.getAttribute('aria-label') || '';
                const isQuotedLabel = /quoted|reply|引用|回复/i.test(label);
                const leafs = collectLeafTextElements(btn, helpers);
                if (isQuotedLabel || leafs.length >= 2) {
                    container = btn;
                    break;
                }
            }
        }

        if (!container || !bubble.contains(container)) return null;
        container.dataset.waQuoteContainer = 'true';

        const directMatches = [...container.querySelectorAll('[data-testid="quoted-msg-text"], span.quoted-mention')]
            .filter(el => !el.closest('.wa-trans-result, [data-wa-trans]') && helpers.getCleanOriginalText(el));
        if (directMatches.length > 0) {
            const preferred = directMatches.find(el => el.matches('[data-testid="quoted-msg-text"]')) || directMatches[directMatches.length - 1];
            return { container, span: preferred };
        }

        const leafs = collectLeafTextElements(container, helpers);
        if (leafs.length >= 2) {
            for (let i = 1; i < leafs.length; i++) {
                const txt = helpers.getCleanOriginalText(leafs[i]);
                if (txt && !/^\d{1,2}:\d{2}$/.test(txt) && helpers.needsTranslation(txt)) {
                    return { container, span: leafs[i] };
                }
            }
            return { container, span: leafs[1] };
        }

        return null;
    }

    function findBodyTarget(bubble, helpers) {
        if (!bubble) return null;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const isExcluded = (el) => Boolean(el.closest(
                '.reply, [data-wa-quote-container="true"], .wa-trans-result, [data-wa-trans], ' +
                '.wa-voice-panel, [data-wa-voice], .reactions, .reactions-container, .reply-markup, ' +
                '.name, .peer-title, .time'
            ));
            const selectors = [
                '.bubble-content .message [data-message-text-source]',
                '.bubble-content .message .translatable-message',
                '.message [data-message-text-source]',
                '.message .translatable-message',
                '.bubble-content .message'
            ];
            for (const sel of selectors) {
                for (const el of bubble.querySelectorAll(sel)) {
                    if (isExcluded(el)) continue;
                    if (helpers.getCleanOriginalText(el, { excludeQuote: true })) {
                        const mountContainer = bubble.querySelector('.bubble-content') || el.closest('.message') || bubble;
                        const msgEl = el.closest('.message');
                        const insertAfter = (msgEl && msgEl.parentElement === mountContainer) ? msgEl : null;
                        return { span: el, mountContainer, insertAfter };
                    }
                }
            }
            return null;
        }

        if (variant === 'telegram-a') {
            const isExcluded = (el) => Boolean(el.closest(
                '.EmbeddedMessage, [data-wa-quote-container="true"], .WebPage, .Poll, .CommentButton, ' +
                '.wa-trans-result, [data-wa-trans], .wa-voice-panel, [data-wa-voice], .Reactions'
            ));
            const selectors = [
                '.content-inner .text-content',
                '.message-content .text-content',
                '.text-content'
            ];
            for (const sel of selectors) {
                for (const el of bubble.querySelectorAll(sel)) {
                    if (isExcluded(el)) continue;
                    if (helpers.getCleanOriginalText(el, { excludeQuote: true })) {
                        const mountContainer = el.closest('.content-inner') || el.closest('.message-content') || el.parentElement || bubble;
                        const insertAfter = el.parentElement === mountContainer ? el : null;
                        return { span: el, mountContainer, insertAfter };
                    }
                }
            }
            return null;
        }

        // WhatsApp Web
        const readMoreBtns = bubble.querySelectorAll(
            'span[role="button"]:not([data-icon]), [class*="read-more"], button.read-more'
        );
        for (const readMoreBtn of readMoreBtns) {
            if (readMoreBtn.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) continue;
            const btnText = (readMoreBtn.innerText || readMoreBtn.textContent || '').trim();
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
                if (helpers.getCleanOriginalText(el, { excludeQuote: true })) {
                    let mountContainer = el.closest('[class*="copyable-text"]') || el.parentElement || bubble;
                    if (mountContainer.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) {
                        mountContainer = bubble;
                    }
                    return { span: el, mountContainer, insertAfter: null };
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
                if (helpers.getCleanOriginalText(el, { excludeQuote: true })) {
                    let mountContainer = el.closest('[class*="copyable-text"]') || el.parentElement || bubble;
                    if (mountContainer.closest('[data-wa-quote-container="true"], [data-testid="quoted-message"]')) {
                        mountContainer = bubble;
                    }
                    return { span: el, mountContainer, insertAfter: null };
                }
            }
        }

        return null;
    }

    function mountTranslationNode(container, transDiv, options = {}) {
        if (!container || !transDiv) return;
        if (options?.insertAfter && options.insertAfter.parentElement === container) {
            container.insertBefore(transDiv, options.insertAfter.nextSibling);
        } else {
            container.appendChild(transDiv);
        }
    }

    // ─── 语音消息检测与播放控件 ─────────────────────────────────────
    function findVoiceBubbleElements(bubble) {
        if (!bubble) return null;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const voiceRoot = bubble.querySelector('audio-element, .audio.is-voice, .audio');
            if (!voiceRoot) return null;
            const playBtn = voiceRoot.querySelector('.audio-toggle, .toggle-play, button[aria-label*="Play" i]');
            const pauseBtn = (voiceRoot.classList.contains('is-playing') || playBtn?.classList?.contains('playing'))
                ? playBtn
                : (voiceRoot.querySelector('.audio-toggle.playing, .tgico-pause')?.closest('button, .audio-toggle') || null);
            const audioEl = bubble.querySelector('audio');
            const container = bubble.querySelector('.bubble-content') || voiceRoot.parentElement || bubble;
            return { playBtn, pauseBtn, audioEl, playerRoot: voiceRoot, container };
        }

        if (variant === 'telegram-a') {
            const voiceRoot = bubble.querySelector('.Audio');
            if (!voiceRoot) return null;
            const playBtn = voiceRoot.querySelector('button.toggle-play, .toggle-play');
            const pauseBtn = voiceRoot.querySelector('button.toggle-play.pause, button[aria-label*="Pause" i], .icon-pause')?.closest('button, [role="button"]') || null;
            const audioEl = bubble.querySelector('audio');
            const container = bubble.querySelector('.content-inner') || bubble.querySelector('.message-content') || voiceRoot.parentElement || bubble;
            return { playBtn, pauseBtn, audioEl, playerRoot: voiceRoot, container };
        }

        // WhatsApp Web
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
            const hasBtn = Boolean(bubble.querySelector('button'));
            if (!hasSlider || !hasBtn) return null;
        }

        const playBtn =
            bubble.querySelector('[data-testid="audio-play"], [data-testid="ptt-play"], button[aria-label*="voice message" i], button[aria-label*="语音消息"], button[aria-label*="Play voice" i], button[aria-label*="播放语音"]') ||
            bubble.querySelector('span[data-icon="audio-play"], span[data-icon="ptt-play"]')?.closest('button, [role="button"]') ||
            null;
        const pauseBtn =
            bubble.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]')?.closest('button, [role="button"]') ||
            null;
        const audioEl = bubble.querySelector('audio');
        const playerRoot = bubble.querySelector('[data-testid="audio-player"], [data-testid="ptt-player"]');
        const anchor = playerRoot || playBtn || pauseBtn || audioEl || bubble.querySelector('input[type="range"], [role="slider"]');
        if (!anchor) return null;

        let container = anchor.parentElement || bubble;
        for (let depth = 0; depth < 3 && container && container !== bubble; depth++) {
            const parent = container.parentElement;
            if (!parent || !bubble.contains(parent)) break;
            try {
                const style = window.getComputedStyle(container);
                if (style.display.includes('flex') && style.flexDirection === 'row') {
                    container = parent;
                    continue;
                }
            } catch (_) {}
            break;
        }
        if (!container || !bubble.contains(container)) container = bubble;

        return { playBtn, pauseBtn, audioEl, playerRoot, container };
    }

    function getVoiceMessageKey(bubble, activeClientKey = 'chat') {
        if (!bubble) return '';
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const mid = bubble.getAttribute?.('data-mid') || bubble.dataset?.mid || '';
            if (mid) return `tgk:${activeClientKey || 'chat'}:${mid}`;
            const meta = (bubble.querySelector('.audio-time, .time')?.textContent || '').trim();
            const src = bubble.querySelector('audio')?.src || '';
            return `tgk:${activeClientKey || 'chat'}|${meta}|${src}`;
        }

        if (variant === 'telegram-a') {
            const mid = bubble.getAttribute?.('data-message-id') || bubble.dataset?.messageId || '';
            if (mid) return `tga:${activeClientKey || 'chat'}:${mid}`;
            const meta = (bubble.querySelector('.Audio .duration, .MessageMeta')?.textContent || '').trim();
            const src = bubble.querySelector('audio')?.src || '';
            return `tga:${activeClientKey || 'chat'}|${meta}|${src}`;
        }

        const msgId = bubble.getAttribute?.('data-id') || bubble.dataset?.id || '';
        if (msgId) return msgId;
        const meta = (bubble.querySelector('[data-testid="msg-meta"], [class*="bubble-meta"]')?.textContent || '').trim();
        const src = bubble.querySelector('audio')?.src || '';
        return (activeClientKey || 'chat') + '|' + meta + '|' + src;
    }

    function findPlayingVoiceBubble(root) {
        const scope = root || getChatRoot() || document;
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return scope.querySelector('audio-element.is-playing, .audio.is-playing, .audio-toggle.playing')?.closest('.bubble') || null;
        }
        if (variant === 'telegram-a') {
            return scope.querySelector('.Audio button.toggle-play.pause, .Audio button[aria-label*="Pause" i], .Audio .icon-pause')?.closest('.Message') || null;
        }
        const playingBtn = scope.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]');
        return playingBtn?.closest('div[data-id], div[data-testid="msg-container"], div.message-in, div.message-out') || null;
    }

    function findAllActivePauseButtons(root) {
        const scope = root || getChatRoot() || document;
        const variant = getVariant();
        const btns = [];
        if (variant === 'telegram-k') {
            scope.querySelectorAll('audio-element.is-playing .audio-toggle, .audio.is-playing .audio-toggle, .audio-toggle.playing').forEach(el => {
                const btn = el.closest('button, .audio-toggle') || el;
                if (btn) btns.push(btn);
            });
            return btns;
        }
        if (variant === 'telegram-a') {
            scope.querySelectorAll('.Audio button.toggle-play.pause, .Audio button[aria-label*="Pause" i], .Audio .icon-pause').forEach(el => {
                const btn = el.closest('button, [role="button"]') || el;
                if (btn) btns.push(btn);
            });
            return btns;
        }
        scope.querySelectorAll('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]').forEach(el => {
            const btn = el.closest('button, [role="button"]');
            if (btn) btns.push(btn);
        });
        return btns;
    }

    function findBubblePauseButton(bubble) {
        if (!bubble) return null;
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return bubble.querySelector('audio-element.is-playing .audio-toggle, .audio.is-playing .audio-toggle, .audio-toggle.playing')?.closest('button, .audio-toggle') || null;
        }
        if (variant === 'telegram-a') {
            return bubble.querySelector('.Audio button.toggle-play.pause, .Audio button[aria-label*="Pause" i], .Audio .icon-pause')?.closest('button, [role="button"]') || null;
        }
        return bubble.querySelector('span[data-icon="audio-pause"], span[data-icon="ptt-pause"]')?.closest('button, [role="button"]') || null;
    }

    // ─── 当前会话信息、顶部信息条与侧边栏国旗 ─────────────────────────
    function getCurrentClientInfo(parseCountryFromPhone, getInputBox) {
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const activeChat = document.querySelector('#column-center .chat.active') || document.querySelector('#column-center .chat');
            if (!activeChat) return null;
            const header = activeChat.querySelector('.sidebar-header.topbar');
            const title = header?.querySelector('.chat-info .peer-title, .user-title .peer-title, .peer-title')?.textContent?.trim() || '';
            const peerId = header?.querySelector('[data-peer-id]')?.getAttribute('data-peer-id') ||
                activeChat.querySelector('[data-peer-id]')?.getAttribute('data-peer-id') ||
                (typeof location !== 'undefined' ? (location.hash || '').replace(/^#/, '') : '');
            if (!title && !peerId) return null;

            let phoneMatch = title.match(/\+[\d\s\-()]{7,}/);
            if (!phoneMatch) {
                const profileText = document.querySelector('#column-right .profile-content, #column-right')?.textContent || '';
                phoneMatch = profileText.match(/\+[\d\s\-()]{7,}/);
            }
            const phone = phoneMatch ? phoneMatch[0].replace(/[\s\-()]/g, '') : '';
            const clientKey = phone || (peerId ? 'tg:' + peerId : 'tg:' + title);
            let country = null;
            if (phone && typeof parseCountryFromPhone === 'function') {
                country = parseCountryFromPhone(phone);
            }
            const isReadOnly = Boolean(activeChat && typeof getInputBox === 'function' && !getInputBox());
            return { clientKey, phone, name: title || peerId, country, isReadOnly, platform: 'telegram' };
        }

        if (variant === 'telegram-a') {
            const header = document.querySelector('#MiddleColumn .MiddleHeader');
            if (!header) return null;
            const title = header.querySelector('.ChatInfo .fullName, .ChatInfo .title h3, .ChatInfo .title, .title h3')?.textContent?.trim() || '';
            const peerId = (typeof location !== 'undefined' ? (location.hash || '').replace(/^#/, '') : '') ||
                header.querySelector('[data-peer-id]')?.getAttribute('data-peer-id') || '';
            if (!title && !peerId) return null;

            let phoneMatch = title.match(/\+[\d\s\-()]{7,}/);
            if (!phoneMatch) {
                const profileText = document.querySelector('#RightColumn .ProfileInfo, #RightColumn')?.textContent || '';
                phoneMatch = profileText.match(/\+[\d\s\-()]{7,}/);
            }
            const phone = phoneMatch ? phoneMatch[0].replace(/[\s\-()]/g, '') : '';
            const clientKey = phone || (peerId ? 'tg:' + peerId : 'tg:' + title);
            let country = null;
            if (phone && typeof parseCountryFromPhone === 'function') {
                country = parseCountryFromPhone(phone);
            }
            const isReadOnly = Boolean(header && typeof getInputBox === 'function' && !getInputBox());
            return { clientKey, phone, name: title || peerId, country, isReadOnly, platform: 'telegram' };
        }

        // WhatsApp Web
        let title = '';
        const header = document.querySelector('header[data-testid="conversation-header"]') || document.querySelector('header');
        if (header) {
            title = header.querySelector('span[data-testid="conversation-info-header-chat-title"], div[role="button"] span[dir="auto"], div._amig span')?.textContent?.trim() || '';
        }
        if (!title || /online|typing|在线|输入中/i.test(title)) {
            const label = (typeof getInputBox === 'function' ? getInputBox()?.getAttribute('aria-label') : '') || '';
            const m = label.match(/\+[\d\s\-()]{7,}/);
            if (m) title = m[0];
        }
        if (!title) return null;

        const phoneMatch = title.match(/\+[\d\s\-()]{7,}/);
        const phone = phoneMatch ? phoneMatch[0].replace(/[\s\-()]/g, '') : '';
        const clientKey = phone || title;
        let country = null;
        if (phone && typeof parseCountryFromPhone === 'function') {
            country = parseCountryFromPhone(phone);
        }
        return { clientKey, phone, name: title, country, isReadOnly: false, platform: 'whatsapp' };
    }

    function mountCountryBanner(bar) {
        if (!bar) return;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const activeChat = document.querySelector('#column-center .chat.active') || document.querySelector('#column-center .chat');
            if (activeChat && bar.parentElement !== activeChat) {
                activeChat.appendChild(bar);
            }
            return;
        }

        if (variant === 'telegram-a') {
            const layout = document.querySelector('#MiddleColumn .messages-layout') || document.getElementById('MiddleColumn');
            if (layout && bar.parentElement !== layout) {
                layout.appendChild(bar);
            }
            return;
        }

        // WhatsApp Web
        if (bar.isConnected) return;
        const header = document.querySelector('header[data-testid="conversation-header"]') || document.querySelector('header');
        if (header && header.parentElement) {
            header.parentElement.insertBefore(bar, header.nextSibling);
        } else {
            const mainPanel = document.getElementById('main') || document.querySelector('[data-testid="conversation-panel-wrapper"]');
            if (mainPanel) mainPanel.prepend(bar);
            else document.body.appendChild(bar);
        }
    }

    function renderChatListCountryBadges(parseCountryFromPhone) {
        if (typeof parseCountryFromPhone !== 'function') return;
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const chatRows = document.querySelectorAll('#column-left .chatlist .chatlist-chat');
            chatRows.forEach(row => {
                if (row.dataset.waCountryHooked) return;
                const phoneMatch = (row.textContent || '').match(/\+[\d\s\-()]{7,}/);
                if (!phoneMatch) return;
                const country = parseCountryFromPhone(phoneMatch[0]);
                if (!country?.flag) return;
                const titleContainer = row.querySelector('.peer-title');
                if (!titleContainer || titleContainer.querySelector('.wa-chat-country-flag')) return;
                const flagSpan = document.createElement('span');
                flagSpan.className = 'wa-chat-country-flag';
                flagSpan.textContent = ` ${country.flag}`;
                flagSpan.title = `${country.countryZh} (${country.countryEn}) | ${country.currency}`;
                titleContainer.appendChild(flagSpan);
                row.dataset.waCountryHooked = '1';
            });
            return;
        }

        if (variant === 'telegram-a') {
            const chatRows = document.querySelectorAll('#LeftColumn .ChatList .ListItem');
            chatRows.forEach(row => {
                if (row.dataset.waCountryHooked) return;
                const phoneMatch = (row.textContent || '').match(/\+[\d\s\-()]{7,}/);
                if (!phoneMatch) return;
                const country = parseCountryFromPhone(phoneMatch[0]);
                if (!country?.flag) return;
                const titleContainer = row.querySelector('.fullName, .title h3');
                if (!titleContainer || titleContainer.querySelector('.wa-chat-country-flag')) return;
                const flagSpan = document.createElement('span');
                flagSpan.className = 'wa-chat-country-flag';
                flagSpan.textContent = ` ${country.flag}`;
                flagSpan.title = `${country.countryZh} (${country.countryEn}) | ${country.currency}`;
                titleContainer.appendChild(flagSpan);
                row.dataset.waCountryHooked = '1';
            });
            return;
        }

        // WhatsApp Web
        const sidePanel = document.getElementById('side') || document.querySelector('[data-testid="chat-list"]');
        if (!sidePanel) return;

        const chatRows = sidePanel.querySelectorAll('div[role="listitem"], div[role="row"], div._ak8l, div[data-testid="cell-frame-container"]');
        chatRows.forEach(row => {
            if (row.dataset.waCountryHooked) return;
            const phoneMatch = (row.textContent || '').match(/\+[\d\s\-()]{7,}/);
            if (!phoneMatch) return;
            const country = parseCountryFromPhone(phoneMatch[0]);
            if (!country?.flag) return;

            const titleContainer = row.querySelector('span[data-testid="cell-frame-title"]') || row.querySelector('span[dir="auto"]') || row;
            if (!titleContainer || titleContainer.querySelector('.wa-chat-country-flag')) return;

            const flagSpan = document.createElement('span');
            flagSpan.className = 'wa-chat-country-flag';
            flagSpan.textContent = ` ${country.flag}`;
            flagSpan.title = `${country.countryZh} (${country.countryEn}) | ${country.currency}`;
            titleContainer.appendChild(flagSpan);
            row.dataset.waCountryHooked = '1';
        });
    }

    function getIncomingMessageTextNodes() {
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return document.querySelectorAll(
                '#column-center .chat.active .bubble.is-in .message [data-message-text-source], ' +
                '#column-center .chat.active .bubble.is-in .message .translatable-message, ' +
                '#column-center .chat.active .bubble.is-in .message'
            );
        }
        if (variant === 'telegram-a') {
            return document.querySelectorAll('#MiddleColumn .Message:not(.own) .text-content');
        }
        return document.querySelectorAll('.message-in [data-pre-plain-text], [data-id^="false_"] [data-pre-plain-text]');
    }

    // ─── 输入框、操作栏挂载、文本替换与发送 ──────────────────────────
    function getInputBox() {
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return document.querySelector('#column-center .chat.active .chat-input .input-message-input[contenteditable="true"]:not(.input-field-input-fake)');
        }
        if (variant === 'telegram-a') {
            return (
                document.querySelector('#MiddleColumn .Composer #editable-message-text[contenteditable="true"]') ||
                document.querySelector('#MiddleColumn .Composer [contenteditable="true"][role="textbox"]')
            );
        }
        return (
            document.querySelector('footer div[contenteditable="true"]') ||
            document.querySelector('div[contenteditable="true"][role="textbox"]') ||
            document.querySelector('div[data-tab="10"][contenteditable="true"]') ||
            document.querySelector('div[contenteditable="true"][data-lexical-editor="true"]')
        );
    }

    function getActionBarMountTarget(inputBox) {
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const activeChat = inputBox?.closest?.('.chat') || document.querySelector('#column-center .chat.active');
            if (!activeChat) return null;
            return { parent: activeChat, before: null, isReadOnly: !inputBox, floating: true };
        }

        if (variant === 'telegram-a') {
            const layout = document.querySelector('#MiddleColumn .messages-layout') || document.getElementById('MiddleColumn');
            if (!layout || !layout.querySelector('.MiddleHeader, .Composer, .MessageList')) return null;
            return { parent: layout, before: null, isReadOnly: !inputBox, floating: true };
        }

        // WhatsApp Web
        if (!inputBox) return null;
        const footer = inputBox.closest('footer') || inputBox.parentElement;
        if (!footer) return null;
        if (footer.parentElement) {
            return { parent: footer.parentElement, before: footer, isReadOnly: false };
        }
        return { parent: footer, before: footer.firstChild, isReadOnly: false };
    }

    // ─── Telegram 浮层几何同步（防遮挡 + 同步消息列表底部/顶部留白）──────
    let tgResizeObserver = null;
    const tgObservedNodes = typeof WeakSet === 'function' ? new WeakSet() : null;
    let tgResizeListenerAttached = false;

    function observeFloatingNode(node) {
        if (!node || typeof ResizeObserver !== 'function') return;
        if (!tgResizeObserver) {
            tgResizeObserver = new ResizeObserver(() => {
                syncFloatingLayout();
            });
        }
        if (tgObservedNodes && tgObservedNodes.has(node)) return;
        try {
            tgResizeObserver.observe(node);
            tgObservedNodes?.add(node);
        } catch (_) {}
    }

    function syncFloatingLayout() {
        if (!isTelegram() || typeof document === 'undefined' || !document.documentElement) return;
        const rootEl = document.documentElement;
        if (!tgResizeListenerAttached && typeof window !== 'undefined' && window.addEventListener) {
            window.addEventListener('resize', syncFloatingLayout, { passive: true });
            tgResizeListenerAttached = true;
        }

        const variant = getVariant();
        const container = variant === 'telegram-k'
            ? (document.querySelector('#column-center .chat.active') || document.querySelector('#column-center .chat'))
            : (document.querySelector('#MiddleColumn .messages-layout') || document.getElementById('MiddleColumn'));

        const bar = document.getElementById('wa-trade-action-bar');
        const banner = document.getElementById('wa-client-country-banner');

        if (!container || typeof container.getBoundingClientRect !== 'function') {
            rootEl.classList.remove('lw-has-action-bar', 'lw-has-country-bar');
            return;
        }

        const cRect = container.getBoundingClientRect();
        if (!cRect || cRect.width < 100 || cRect.height < 100) {
            return;
        }
        observeFloatingNode(container);

        // 1. 同步底部操作栏位置与宽度，避开浮动输入框
        if (bar && bar.style.display !== 'none' && bar.parentElement === container) {
            const composer = variant === 'telegram-k'
                ? container.querySelector('.chat-input')
                : (container.querySelector('.Composer') || container.querySelector('.middle-column-footer'));
            const compRect = composer?.getBoundingClientRect?.();

            if (compRect && compRect.height > 0 && compRect.width > 0) {
                const left = Math.max(8, Math.round(compRect.left - cRect.left));
                const width = Math.min(Math.round(compRect.width), Math.max(200, Math.round(cRect.width - 16)));
                const bottom = Math.max(12, Math.round(cRect.bottom - compRect.top + 8));
                bar.style.left = left + 'px';
                bar.style.width = width + 'px';
                bar.style.bottom = bottom + 'px';
                bar.style.right = 'auto';
                bar.style.transform = 'none';
                observeFloatingNode(composer);
            } else {
                const width = Math.min(460, Math.max(240, Math.round(cRect.width - 32)));
                const left = Math.max(8, Math.round((cRect.width - width) / 2));
                bar.style.left = left + 'px';
                bar.style.width = width + 'px';
                bar.style.bottom = '16px';
                bar.style.right = 'auto';
                bar.style.transform = 'none';
            }

            const barRect = bar.getBoundingClientRect?.();
            const barHeight = Math.max(36, Math.round(barRect?.height || 36));
            rootEl.classList.add('lw-has-action-bar');
            rootEl.style.setProperty('--lw-tg-bar-offset', (barHeight + 12) + 'px');
            observeFloatingNode(bar);
        } else {
            rootEl.classList.remove('lw-has-action-bar');
        }

        // 2. 同步顶部国家信息条（仅在显示时）
        if (banner && banner.style.display !== 'none' && banner.parentElement === container) {
            const header = variant === 'telegram-k'
                ? container.querySelector('.sidebar-header.topbar')
                : container.querySelector('.MiddleHeader');
            const hRect = header?.getBoundingClientRect?.();
            if (hRect && hRect.height > 0 && hRect.width > 0) {
                const top = Math.round(hRect.bottom - cRect.top + 6);
                const left = Math.max(8, Math.round(hRect.left - cRect.left));
                const width = Math.min(Math.round(hRect.width), Math.max(200, Math.round(cRect.width - 16)));
                banner.style.top = top + 'px';
                banner.style.left = left + 'px';
                banner.style.width = width + 'px';
                banner.style.right = 'auto';
                const bannerH = Math.max(32, Math.round(banner.getBoundingClientRect?.().height || 34));
                rootEl.classList.add('lw-has-country-bar');
                rootEl.style.setProperty('--lw-tg-banner-offset', (bannerH + 10) + 'px');
                observeFloatingNode(banner);
            }
        } else {
            rootEl.classList.remove('lw-has-country-bar');
        }
    }

    function getInlineButtonContainer(inputBox) {
        if (!inputBox) return null;
        const variant = getVariant();
        if (variant === 'telegram-k') {
            return inputBox.closest('.input-message-container') || inputBox.parentElement;
        }
        if (variant === 'telegram-a') {
            return inputBox.closest('.message-input-wrapper') || inputBox.parentElement;
        }
        return inputBox.closest('div[role="textbox"]')?.parentElement;
    }

    async function setInputBoxContent(inputBox, text, helpers) {
        if (!inputBox) return false;
        const variant = getVariant();

        try { inputBox.focus(); } catch (e) {}
        const expectedContent = helpers.normalizeInputEditorText(text);
        if (!expectedContent) return helpers.clearInputBoxContent(inputBox);
        if (helpers.readInputBoxText(inputBox) === expectedContent) return true;

        if (variant === 'telegram-k' || variant === 'telegram-a') {
            helpers.selectInputBoxContents(inputBox);
            try {
                document.execCommand('insertText', false, String(text));
            } catch (_) {}
            await helpers.sleep(40);
            if (helpers.readInputBoxText(inputBox) === expectedContent) {
                return true;
            }
            // ProseMirror / Tiptap 粘贴事件回退
            try {
                helpers.selectInputBoxContents(inputBox);
                if (typeof DataTransfer === 'function' && typeof ClipboardEvent === 'function') {
                    const dt = new DataTransfer();
                    dt.setData('text/plain', String(text));
                    inputBox.dispatchEvent(new ClipboardEvent('paste', {
                        bubbles: true,
                        cancelable: true,
                        clipboardData: dt
                    }));
                    await helpers.sleep(50);
                    if (helpers.readInputBoxText(inputBox) === expectedContent) {
                        return true;
                    }
                }
            } catch (_) {}
            // 最终回退：清理后写入并派发 InputEvent
            try {
                helpers.selectInputBoxContents(inputBox);
                try { document.execCommand('delete', false, null); } catch (_) {}
                if (inputBox.classList?.contains('ProseMirror')) {
                    const p = inputBox.querySelector('p');
                    if (p) {
                        p.textContent = String(text);
                    } else {
                        inputBox.textContent = String(text);
                    }
                } else {
                    inputBox.textContent = String(text);
                }
                inputBox.dispatchEvent(new InputEvent('input', {
                    bubbles: true,
                    cancelable: true,
                    inputType: 'insertText',
                    data: String(text)
                }));
                inputBox.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (_) {}
            return await helpers.waitForInputBoxText(inputBox, expectedContent, 600);
        }

        // WhatsApp Web (Lexical)
        if (document.activeElement !== inputBox) {
            console.warn('[LingoWA] 替换已停止：输入框未获得焦点', { editor: inputBox.tagName, active: document.activeElement?.tagName });
            return false;
        }
        const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
        inputBox.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'a', code: 'KeyA', keyCode: 65, which: 65,
            metaKey: isMac, ctrlKey: !isMac, bubbles: true, cancelable: true
        }));
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (document.activeElement !== inputBox || !helpers.isComposerSelectionComplete(inputBox)) {
            console.warn('[LingoWA] 替换已停止：正文选区不完整');
            return false;
        }
        try {
            const applied = document.execCommand('insertText', false, String(text));
            console.debug('[LingoWA] 原生替换结果', { applied });
        } catch (e) {
            return false;
        }
        return await helpers.waitForInputBoxText(inputBox, expectedContent, 800);
    }

    function findSendButton(inputBox) {
        const variant = getVariant();

        if (variant === 'telegram-k') {
            const container = inputBox?.closest?.('.chat-input') || document.querySelector('#column-center .chat.active .chat-input');
            if (!container) return null;
            const candidates = container.querySelectorAll('button.btn-send.send, button.btn-send:not(.record)[aria-label*="Send" i], button.btn-send.tgico-send, button.btn-send');
            for (const btn of candidates) {
                if (btn.classList.contains('record') && !btn.classList.contains('send')) continue;
                return btn;
            }
            return null;
        }

        if (variant === 'telegram-a') {
            const container = inputBox?.closest?.('.Composer') || document.querySelector('#MiddleColumn .Composer');
            if (!container) return null;
            return container.querySelector(
                'button.Button.send.main-button, button.send.main-button, button.main-button[aria-label*="Send" i], button.main-button[title*="Send" i], button[aria-label="发送"]'
            );
        }

        // WhatsApp Web
        const footer = inputBox?.closest?.('footer') || document.querySelector('#main') || document;
        return (
            footer?.querySelector('[aria-label="发送"],[aria-label="Send"],[data-testid="compose-btn-send"]') ||
            footer?.querySelector('span[data-icon*="send"]')?.closest('button,[role="button"]') ||
            null
        );
    }

    function isSendButtonTarget(el) {
        if (!el || !el.closest) return false;
        return Boolean(el.closest(
            '[data-testid="compose-btn-send"], [aria-label="发送"], [aria-label="Send"], span[data-icon*="send"], ' +
            'button.btn-send.send, button.btn-send.tgico-send, button.Button.send.main-button, button.send.main-button'
        ));
    }

    global.LingoPlatform = {
        isTelegram,
        isWhatsApp,
        getPlatform,
        getVariant,
        applyRootAttributes,
        getChatRoot,
        isScrollTargetInChat,
        collectMessageBubbles,
        isOutboundBubble,
        getMetaStripSelectors,
        isQuoteAncestor,
        findQuotedTarget,
        findBodyTarget,
        mountTranslationNode,
        findVoiceBubbleElements,
        getVoiceMessageKey,
        findPlayingVoiceBubble,
        findAllActivePauseButtons,
        findBubblePauseButton,
        getCurrentClientInfo,
        mountCountryBanner,
        renderChatListCountryBadges,
        getIncomingMessageTextNodes,
        getInputBox,
        getActionBarMountTarget,
        syncFloatingLayout,
        getInlineButtonContainer,
        setInputBoxContent,
        findSendButton,
        isSendButtonTarget
    };
})(typeof window !== 'undefined' ? window : globalThis);
