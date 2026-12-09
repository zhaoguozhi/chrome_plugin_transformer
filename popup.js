(() => {
    'use strict';

    /** @type {HTMLTextAreaElement} */
    const inputEl = document.getElementById('input');
    /** @type {HTMLButtonElement} */
    const translateBtn = document.getElementById('translateBtn');
    /** @type {HTMLButtonElement} */
    const openOptionsBtn = document.getElementById('openOptionsBtn');
    /** @type {HTMLElement} */
    const statusEl = document.getElementById('status');
    /** @type {HTMLElement} */
    const resultEl = document.getElementById('result');

    /**
     * 根据本地配置情况更新顶部状态提示。
     *
     * @param {boolean} configured 是否已完成 API 配置
     * @returns {void}
     */
    function updateStatus(configured) {
        statusEl.className = configured ? 'status status--ok' : 'status status--warning';
        statusEl.textContent = configured
            ? 'API 配置已就绪，可以开始翻译。'
            : '尚未配置 API Key，请先打开「设置」填写。';
    }

    /**
     * 初始化弹窗：读取本地配置并检测是否可用。
     *
     * @returns {Promise<void>}
     */
    async function init() {
        try {
            const config = await chrome.storage.local.get([
                'apiKey', 'baseUrl', 'model',
            ]);
            const configured = Boolean(config.apiKey && config.baseUrl && config.model);
            updateStatus(configured);
        } catch (error) {
            // 读取本地存储失败时给出友好提示，同时保留设置入口。
            console.error('[popup] 读取本地配置失败:', error);
            statusEl.className = 'status status--warning';
            statusEl.textContent = '读取本地配置失败，请打开「设置」重试。';
        }
    }

    /**
     * 展示翻译结果，使用 DOM 节点写入以避免原文中的 HTML 被解析。
     *
     * @param {string} translation 译文
     * @param {string} sourceLang 检测到的源语言
     * @returns {void}
     */
    function showResult(translation, sourceLang) {
        const labelEl = document.createElement('div');
        labelEl.className = 'result__label';
        labelEl.textContent = sourceLang === 'zh' ? '中文 → 英文' : '英文 → 中文';

        const textEl = document.createElement('div');
        textEl.className = 'result__text';
        textEl.textContent = translation;

        resultEl.className = 'result';
        resultEl.replaceChildren(labelEl, textEl);
        resultEl.hidden = false;
    }

    /**
     * 展示友好的错误提示。
     *
     * @param {string} message 错误描述
     * @returns {void}
     */
    function showError(message) {
        resultEl.className = 'result result--error';
        resultEl.textContent = message || '翻译失败，请稍后重试。';
        resultEl.hidden = false;
    }

    /**
     * 调用后台服务翻译输入文本。
     *
     * @returns {Promise<void>}
     */
    async function translate() {
        const text = inputEl.value.trim();
        if (!text) {
            showError('请输入需要翻译的文本。');
            return;
        }

        translateBtn.disabled = true;
        translateBtn.textContent = '翻译中…';
        resultEl.hidden = true;

        try {
            const response = await chrome.runtime.sendMessage({
                type: 'TRANSLATE',
                text: text,
            });
            if (response && response.ok) {
                showResult(response.translation, response.sourceLang);
            } else {
                showError(response && response.message);
            }
        } catch (error) {
            // 消息通道异常通常是插件被重新加载导致。
            console.error('[popup] 翻译请求失败:', error);
            showError('与后台服务通信失败，请重新加载插件后重试。');
        } finally {
            translateBtn.disabled = false;
            translateBtn.textContent = '翻译';
        }
    }

    /**
     * 打开扩展设置页面。
     *
     * @returns {void}
     */
    function openOptions() {
        try {
            chrome.runtime.openOptionsPage();
        } catch (error) {
            console.error('[popup] 打开设置页失败:', error);
            showError('打开设置页失败，请在扩展管理页中手动进入设置。');
        }
    }

    translateBtn.addEventListener('click', () => {
        void translate();
    });

    inputEl.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            void translate();
        }
    });

    openOptionsBtn.addEventListener('click', openOptions);

    void init();
})();
