(() => {
    'use strict';

    /** 各服务商的示例配置，切换下拉框时自动填入。 */
    const PRESETS = {
        openai: {
            baseUrl: 'https://api.openai.com/v1',
            model: 'gpt-4o-mini',
        },
        deepseek: {
            baseUrl: 'https://api.deepseek.com/v1',
            model: 'deepseek-chat',
        },
        qwen: {
            baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
            model: 'qwen-plus',
        },
        custom: {
            baseUrl: '',
            model: '',
        },
    };

    /** @type {HTMLSelectElement} */
    const providerEl = document.getElementById('provider');
    /** @type {HTMLInputElement} */
    const baseUrlEl = document.getElementById('baseUrl');
    /** @type {HTMLInputElement} */
    const apiKeyEl = document.getElementById('apiKey');
    /** @type {HTMLInputElement} */
    const modelEl = document.getElementById('model');
    /** @type {HTMLButtonElement} */
    const toggleKeyBtn = document.getElementById('toggleKeyBtn');
    /** @type {HTMLButtonElement} */
    const saveBtn = document.getElementById('saveBtn');
    /** @type {HTMLButtonElement} */
    const testBtn = document.getElementById('testBtn');
    /** @type {HTMLElement} */
    const statusEl = document.getElementById('status');

    /**
     * 在页面下方显示状态提示。
     *
     * @param {string} message 提示内容
     * @param {'ok'|'error'} type 提示类型
     * @returns {void}
     */
    function setStatus(message, type) {
        statusEl.className = 'status status--visible status--' + type;
        statusEl.textContent = message;
    }

    /**
     * 读取当前表单中的配置值。
     *
     * @returns {{provider: string, baseUrl: string, apiKey: string, model: string}}
     */
    function readForm() {
        return {
            provider: providerEl.value,
            baseUrl: baseUrlEl.value.trim(),
            apiKey: apiKeyEl.value.trim(),
            model: modelEl.value.trim(),
        };
    }

    /**
     * 校验必填项，返回第一条错误提示。
     *
     * @param {{baseUrl: string, apiKey: string, model: string}} config 待校验配置
     * @returns {string} 错误提示，为空表示校验通过
     */
    function validate(config) {
        if (!config.apiKey) {
            return '请先填写 API Key。';
        }
        if (!config.baseUrl) {
            return '请先填写 API Base URL。';
        }
        if (!config.model) {
            return '请先填写模型名称。';
        }
        return '';
    }

    /**
     * 切换服务商时填入对应的示例地址与模型。
     *
     * @returns {void}
     */
    function applyPreset() {
        const preset = PRESETS[providerEl.value];
        if (!preset) {
            return;
        }
        baseUrlEl.value = preset.baseUrl;
        modelEl.value = preset.model;
    }

    /**
     * 从本地存储加载已保存的配置。
     *
     * @returns {Promise<void>}
     */
    async function loadConfig() {
        try {
            const config = await chrome.storage.local.get([
                'provider', 'baseUrl', 'apiKey', 'model',
            ]);
            const provider = PRESETS[config.provider] ? config.provider : 'openai';
            providerEl.value = provider;
            baseUrlEl.value = config.baseUrl || PRESETS[provider].baseUrl;
            apiKeyEl.value = config.apiKey || '';
            modelEl.value = config.model || PRESETS[provider].model;
        } catch (error) {
            // 本地读取失败时仍然允许用户重新填写并保存。
            console.error('[options] 读取本地配置失败:', error);
            setStatus('读取本地配置失败，请直接填写后保存。', 'error');
        }
    }

    /**
     * 保存配置到 chrome.storage.local。
     *
     * @returns {Promise<void>}
     */
    async function saveConfig() {
        const config = readForm();
        const error = validate(config);
        if (error) {
            setStatus(error, 'error');
            return;
        }

        try {
            await chrome.storage.local.set(config);
            setStatus('配置已保存到本地，可关闭此页面。', 'ok');
        } catch (error) {
            console.error('[options] 保存配置失败:', error);
            setStatus('保存失败，请检查浏览器存储权限后重试。', 'error');
        }
    }

    /**
     * 使用当前表单值测试接口连通性，不会先写入存储。
     *
     * @returns {Promise<void>}
     */
    async function testConnection() {
        const config = readForm();
        const error = validate(config);
        if (error) {
            setStatus(error, 'error');
            return;
        }

        testBtn.disabled = true;
        testBtn.textContent = '测试中…';
        setStatus('正在连接接口，请稍候…', 'ok');

        try {
            const response = await chrome.runtime.sendMessage({
                type: 'TEST_CONNECTION',
                config: config,
            });
            if (response && response.ok) {
                setStatus('连接成功，模型可以正常返回内容。', 'ok');
            } else {
                setStatus(response && response.message
                    ? response.message
                    : '连接失败，请检查配置后重试。', 'error');
            }
        } catch (error) {
            // 后台未重新加载或消息通道断开会走到这里。
            console.error('[options] 测试连接失败:', error);
            setStatus('无法连接扩展后台，请重新加载插件后重试。', 'error');
        } finally {
            testBtn.disabled = false;
            testBtn.textContent = '测试连接';
        }
    }

    /**
     * 切换 API Key 输入框的明文/密文显示。
     *
     * @returns {void}
     */
    function toggleKeyVisibility() {
        const show = apiKeyEl.type === 'password';
        apiKeyEl.type = show ? 'text' : 'password';
        toggleKeyBtn.textContent = show ? '隐藏' : '显示';
    }

    providerEl.addEventListener('change', applyPreset);
    toggleKeyBtn.addEventListener('click', toggleKeyVisibility);
    saveBtn.addEventListener('click', () => {
        void saveConfig();
    });
    testBtn.addEventListener('click', () => {
        void testConnection();
    });

    void loadConfig();
})();
