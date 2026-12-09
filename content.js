(() => {
    'use strict';

    /** 气泡宿主的 DOM ID。 */
    const HOST_ID = 'translation-bubble-host';
    /** 单次翻译的最大字符数，避免误选整页内容产生高额费用。 */
    const MAX_TEXT_LENGTH = 5000;

    /** 气泡结构，使用 Shadow DOM 隔离宿主网页样式。 */
    const BUBBLE_TEMPLATE = `
        <style>
            :host { all: initial; }
            .bubble {
                --card: #ffffff;
                --fg: #1f2329;
                --muted: #646a73;
                --border: #e5e6eb;
                --accent: #1a73e8;
                --danger: #d93025;
                width: 320px;
                max-width: calc(100vw - 16px);
                background: var(--card);
                color: var(--fg);
                border: 1px solid var(--border);
                border-radius: 12px;
                box-shadow: 0 8px 28px rgba(0, 0, 0, 0.18);
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI',
                    'Microsoft YaHei', sans-serif;
                font-size: 13px;
                line-height: 1.5;
                overflow: hidden;
            }
            @media (prefers-color-scheme: dark) {
                .bubble {
                    --card: #25262a;
                    --fg: #e8eaed;
                    --muted: #9aa0a6;
                    --border: #3c4043;
                    --accent: #8ab4f8;
                    --danger: #f28b82;
                }
            }
            .header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 8px 10px;
                border-bottom: 1px solid var(--border);
            }
            .lang {
                color: var(--accent);
                font-size: 12px;
                font-weight: 600;
            }
            .icon-btn {
                border: 0;
                background: transparent;
                color: var(--muted);
                font-size: 14px;
                cursor: pointer;
            }
            .icon-btn:hover { color: var(--fg); }
            .source {
                padding: 8px 10px 0;
                color: var(--muted);
                font-size: 12px;
                white-space: nowrap;
                overflow: hidden;
                text-overflow: ellipsis;
            }
            .body {
                padding: 8px 10px;
                max-height: 260px;
                overflow-y: auto;
                white-space: pre-wrap;
                word-break: break-word;
            }
            .body--error { color: var(--danger); }
            .loading {
                display: flex;
                align-items: center;
                gap: 8px;
                color: var(--muted);
            }
            .spinner {
                width: 12px;
                height: 12px;
                border: 2px solid var(--border);
                border-top-color: var(--accent);
                border-radius: 50%;
                animation: spin 0.8s linear infinite;
            }
            @keyframes spin { to { transform: rotate(360deg); } }
            .footer {
                display: flex;
                justify-content: flex-end;
                padding: 0 10px 8px;
            }
            .copy-btn {
                padding: 4px 10px;
                border: 1px solid var(--border);
                border-radius: 6px;
                background: transparent;
                color: var(--fg);
                font: inherit;
                font-size: 12px;
                cursor: pointer;
            }
            .copy-btn:disabled { opacity: 0.5; cursor: default; }
            .copy-btn:not(:disabled):hover { border-color: var(--accent); }
        </style>
        <div class="bubble">
            <div class="header">
                <span class="lang" id="lang"></span>
                <button class="icon-btn" id="closeBtn" title="关闭"
                    aria-label="关闭">✕</button>
            </div>
            <div class="source" id="source"></div>
            <div class="body" id="body"></div>
            <div class="footer">
                <button class="copy-btn" id="copyBtn" disabled>复制译文</button>
            </div>
        </div>
    `;

    /**
     * 气泡 DOM 引用集合。
     *
     * @type {{
     *   host: HTMLElement,
     *   root: ShadowRoot,
     *   lang: HTMLElement,
     *   source: HTMLElement,
     *   body: HTMLElement,
     *   copyBtn: HTMLButtonElement,
     *   closeBtn: HTMLButtonElement
     * }|null}
     */
    let bubbleRefs = null;
    /** @type {Range|null} 选区快照，用于气泡跟随定位。 */
    let anchorRange = null;
    /** 当前译文，供复制按钮使用。 */
    let currentTranslation = '';
    /** 请求序号，用于丢弃过期响应。 */
    let requestSeq = 0;
    /** 划词防抖定时器。 */
    let selectionTimer = null;

    /**
     * 获取（必要时创建）翻译气泡。
     *
     * @returns {typeof bubbleRefs} 气泡引用，创建失败时返回 null
     */
    function getBubble() {
        if (bubbleRefs) {
            return bubbleRefs;
        }

        try {
            const host = document.createElement('div');
            host.id = HOST_ID;
            host.style.cssText = 'position:absolute;z-index:2147483647;';
            const root = host.attachShadow({ mode: 'open' });
            root.innerHTML = BUBBLE_TEMPLATE;
            (document.body || document.documentElement).appendChild(host);

            const refs = {
                host: host,
                root: root,
                lang: root.getElementById('lang'),
                source: root.getElementById('source'),
                body: root.getElementById('body'),
                copyBtn: root.getElementById('copyBtn'),
                closeBtn: root.getElementById('closeBtn'),
            };
            refs.copyBtn.addEventListener('click', () => {
                void copyTranslation();
            });
            refs.closeBtn.addEventListener('click', closeBubble);

            bubbleRefs = refs;
            return refs;
        } catch (error) {
            // 少数网站禁用了 Shadow DOM 或被 CSP 限制，记录原因并保持静默。
            console.error('[content] 创建翻译气泡失败:', error);
            return null;
        }
    }

    /**
     * 获取气泡定位用的矩形，无选区时回退到视口中央。
     *
     * @returns {{left: number, top: number, width: number, bottom: number}}
     */
    function getAnchorRect() {
        if (anchorRange) {
            const rect = anchorRange.getBoundingClientRect();
            if (rect && (rect.width > 0 || rect.height > 0)) {
                return rect;
            }
        }
        const centerY = window.innerHeight / 2 - 20;
        return {
            left: window.innerWidth / 2,
            top: centerY,
            width: 0,
            bottom: centerY,
        };
    }

    /**
     * 把气泡定位到选区下方；空间不足时翻转到上方，并限制在视口内。
     *
     * @returns {void}
     */
    function positionBubble() {
        if (!bubbleRefs) {
            return;
        }

        try {
            const rect = getAnchorRect();
            const width = bubbleRefs.host.offsetWidth || 320;
            const height = bubbleRefs.host.offsetHeight || 160;
            const gap = 10;

            let left = rect.left + rect.width / 2 - width / 2 + window.scrollX;
            const minLeft = window.scrollX + 8;
            const maxLeft = window.scrollX + window.innerWidth - width - 8;
            left = Math.max(minLeft, Math.min(left, maxLeft));

            let top = rect.bottom + gap + window.scrollY;
            if (rect.bottom + gap + height > window.innerHeight) {
                top = rect.top - gap - height + window.scrollY;
            }
            top = Math.max(window.scrollY + 8, top);

            bubbleRefs.host.style.left = Math.round(left) + 'px';
            bubbleRefs.host.style.top = Math.round(top) + 'px';
        } catch (error) {
            console.error('[content] 气泡定位失败:', error);
        }
    }

    /**
     * DOM 更新后再定位，因为气泡高度会随译文长度变化。
     *
     * @returns {void}
     */
    function positionAfterPaint() {
        window.requestAnimationFrame(positionBubble);
    }

    /**
     * 关闭并移除气泡，同时使未完成的请求结果失效。
     *
     * @returns {void}
     */
    function closeBubble() {
        requestSeq += 1;
        try {
            if (bubbleRefs) {
                bubbleRefs.host.remove();
            }
        } catch (error) {
            console.error('[content] 移除气泡失败:', error);
        } finally {
            bubbleRefs = null;
            anchorRange = null;
            currentTranslation = '';
        }
    }

    /**
     * 展示气泡并写入原文预览。
     *
     * @param {string} text 本次要翻译的原文
     * @returns {void}
     */
    function showBubble(text) {
        const refs = getBubble();
        if (!refs) {
            return;
        }

        refs.lang.textContent = '检测中…';
        refs.source.textContent = text.length > 120
            ? text.slice(0, 120) + '…'
            : text;
        refs.body.className = 'body';
        refs.body.textContent = '';
        refs.copyBtn.disabled = true;
        refs.copyBtn.textContent = '复制译文';
        currentTranslation = '';
        positionBubble();
    }

    /**
     * 显示加载状态。
     *
     * @returns {void}
     */
    function setLoading() {
        if (!bubbleRefs) {
            return;
        }

        bubbleRefs.lang.textContent = '翻译中…';
        bubbleRefs.body.className = 'body';
        bubbleRefs.body.replaceChildren();

        const wrapper = document.createElement('div');
        wrapper.className = 'loading';
        const spinner = document.createElement('span');
        spinner.className = 'spinner';
        wrapper.appendChild(spinner);
        wrapper.appendChild(document.createTextNode('正在调用模型翻译…'));
        bubbleRefs.body.appendChild(wrapper);
        positionAfterPaint();
    }

    /**
     * 显示译文并启用复制按钮。
     *
     * @param {string} translation 模型返回的译文
     * @param {string} sourceLang 检测到的源语言（zh / en）
     * @returns {void}
     */
    function setResult(translation, sourceLang) {
        if (!bubbleRefs) {
            return;
        }

        const labels = {
            zh: '中文 → 英文',
            en: '英文 → 中文',
        };
        bubbleRefs.lang.textContent = labels[sourceLang] || '自动检测';
        bubbleRefs.body.className = 'body';
        bubbleRefs.body.textContent = translation;
        bubbleRefs.copyBtn.disabled = false;
        currentTranslation = translation;
        positionAfterPaint();
    }

    /**
     * 显示友好的错误提示。
     *
     * @param {string} message 错误描述
     * @returns {void}
     */
    function setError(message) {
        if (!bubbleRefs) {
            return;
        }

        bubbleRefs.lang.textContent = '翻译失败';
        bubbleRefs.body.className = 'body body--error';
        bubbleRefs.body.textContent = message || '翻译失败，请稍后重试。';
        bubbleRefs.copyBtn.disabled = true;
        positionAfterPaint();
    }

    /**
     * 临时修改复制按钮文字，给出操作反馈。
     *
     * @param {string} message 临时文字
     * @returns {void}
     */
    function flashCopyButton(message) {
        if (!bubbleRefs) {
            return;
        }
        const btn = bubbleRefs.copyBtn;
        btn.textContent = message;
        window.setTimeout(() => {
            if (bubbleRefs) {
                bubbleRefs.copyBtn.textContent = '复制译文';
            }
        }, 1500);
    }

    /**
     * 非安全上下文下的复制降级方案。
     *
     * @param {string} text 要复制的文本
     * @returns {boolean} 是否复制成功
     */
    function fallbackCopy(text) {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        try {
            document.body.appendChild(textarea);
            textarea.select();
            return document.execCommand('copy');
        } catch (error) {
            console.error('[content] 降级复制失败:', error);
            return false;
        } finally {
            textarea.remove();
        }
    }

    /**
     * 复制当前译文到剪贴板。
     *
     * @returns {Promise<void>}
     */
    async function copyTranslation() {
        if (!currentTranslation) {
            return;
        }

        try {
            await navigator.clipboard.writeText(currentTranslation);
            flashCopyButton('已复制');
        } catch (error) {
            // HTTP 页面没有 clipboard API，使用 execCommand 兜底。
            console.warn('[content] clipboard API 不可用，使用降级方案:', error);
            const success = fallbackCopy(currentTranslation);
            flashCopyButton(success ? '已复制' : '复制失败');
        }
    }

    /**
     * 向后台发起翻译请求，并忽略过期响应。
     *
     * @param {string} text 要翻译的原文
     * @returns {Promise<void>}
     */
    async function requestTranslation(text) {
        const seq = ++requestSeq;
        setLoading();

        try {
            const response = await chrome.runtime.sendMessage({
                type: 'TRANSLATE',
                text: text,
            });
            if (seq !== requestSeq) {
                return;
            }
            if (response && response.ok) {
                setResult(response.translation, response.sourceLang);
            } else {
                setError(response && response.message
                    ? response.message
                    : '翻译失败，请稍后重试。');
            }
        } catch (error) {
            console.error('[content] 翻译请求失败:', error);
            if (seq === requestSeq) {
                setError('与扩展后台通信失败，请重新加载插件后重试。');
            }
        }
    }

    /**
     * 读取当前有效选区；气泡内部选区与超长文本会被忽略。
     *
     * @returns {string} 选区文本，无效时为空字符串
     */
    function getValidSelectionText() {
        try {
            const selection = window.getSelection();
            if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
                return '';
            }
            const range = selection.getRangeAt(0);
            const node = range.commonAncestorContainer;
            if (bubbleRefs && node.getRootNode() === bubbleRefs.root) {
                return '';
            }
            const text = selection.toString().trim();
            return text.length <= MAX_TEXT_LENGTH ? text : '';
        } catch (error) {
            console.error('[content] 读取选区失败:', error);
            return '';
        }
    }

    /**
     * 显示选区过长提示。
     *
     * @returns {void}
     */
    function showTooLongError() {
        const selection = window.getSelection();
        const length = selection ? selection.toString().trim().length : 0;
        if (length === 0) {
            return;
        }
        showBubble(selection.toString().trim());
        setError('选中文本超过 ' + MAX_TEXT_LENGTH + ' 字，请缩短后重试。');
    }

    /**
     * 处理鼠标抬起事件：防抖后对有效选区自动翻译。
     *
     * @param {MouseEvent} event 鼠标事件
     * @returns {void}
     */
    function handleMouseUp(event) {
        if (bubbleRefs && event.composedPath().includes(bubbleRefs.host)) {
            return;
        }

        window.clearTimeout(selectionTimer);
        selectionTimer = window.setTimeout(() => {
            const text = getValidSelectionText();
            if (!text) {
                showTooLongError();
                return;
            }
            const selection = window.getSelection();
            anchorRange = selection.getRangeAt(0).cloneRange();
            showBubble(text);
            void requestTranslation(text);
        }, 200);
    }

    /**
     * 点击气泡外部时关闭气泡。
     *
     * @param {MouseEvent} event 鼠标事件
     * @returns {void}
     */
    function handleDocumentMouseDown(event) {
        if (!bubbleRefs || event.composedPath().includes(bubbleRefs.host)) {
            return;
        }
        closeBubble();
    }

    /**
     * 页面滚动或窗口缩放时重新定位气泡。
     *
     * @returns {void}
     */
    function handleViewportChange() {
        if (bubbleRefs) {
            positionBubble();
        }
    }

    /**
     * 处理后台发来的快捷键与右键菜单消息。
     *
     * @param {any} message 消息对象
     * @returns {void}
     */
    function handleRuntimeMessage(message) {
        if (!message || typeof message.type !== 'string') {
            return;
        }
        const types = ['TRANSLATE_SELECTION', 'SHOW_SELECTION_TRANSLATION'];
        if (types.indexOf(message.type) === -1) {
            return;
        }

        const text = message.text || getValidSelectionText();
        if (!text) {
            anchorRange = null;
            showBubble('');
            setError('请先选中要翻译的文本。');
            return;
        }

        const selection = window.getSelection();
        if (selection && selection.rangeCount > 0) {
            anchorRange = selection.getRangeAt(0).cloneRange();
        }
        showBubble(text);
        void requestTranslation(text);
    }

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mousedown', handleDocumentMouseDown);
    window.addEventListener('scroll', handleViewportChange, true);
    window.addEventListener('resize', handleViewportChange);
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
})();
