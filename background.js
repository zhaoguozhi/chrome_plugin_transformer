(() => {
    'use strict';

    /** 单次请求的超时时间（毫秒）。 */
    const TIMEOUT_MS = 30000;
    /** 翻译指令：只返回译文、保留格式、自动识别方向。 */
    const SYSTEM_PROMPT = [
        '你是一个专业翻译引擎。',
        '只返回译文，不要输出解释、注释、引号、前缀或任何其它内容。',
        '自动判断源语言：源语言为中文时翻译为英文，其它情况翻译为中文。',
        '严格保留原文的格式、换行、段落结构与 Markdown 标记。',
        '保持术语准确、语气自然，不要改写原文含义。',
    ].join('\n');
    /** 测试连接使用的简化指令。 */
    const TEST_PROMPT = '你是一个连通性测试助手，只回复 OK 两个字母。';

    /**
     * 构造统一的错误响应。
     *
     * @param {string} code 错误代码
     * @param {string} message 面向用户的友好提示
     * @returns {{ok: false, code: string, message: string}}
     */
    function buildError(code, message) {
        return { ok: false, code: code, message: message };
    }

    /**
     * 拼接 Chat Completions 完整地址，兼容已带 /v1 或完整路径的写法。
     *
     * @param {string} baseUrl 用户填写的 Base URL
     * @returns {string} 完整请求地址
     */
    function buildChatUrl(baseUrl) {
        let url = String(baseUrl || '').trim().replace(/\/+$/, '');
        if (/\/chat\/completions$/i.test(url)) {
            return url;
        }
        if (!/\/v1$/i.test(url)) {
            url += '/v1';
        }
        return url + '/chat/completions';
    }

    /**
     * 简单识别源语言：包含中日韩统一表意文字即视为中文。
     *
     * @param {string} text 原文
     * @returns {'zh'|'en'} 源语言代码
     */
    function detectSourceLang(text) {
        return /[\u3400-\u9fff]/.test(text) ? 'zh' : 'en';
    }

    /**
     * 从 OpenAI 兼容响应中提取文本内容，兼容字符串与分块数组两种格式。
     *
     * @param {any} data 接口返回的 JSON
     * @returns {string|null} 提取到的文本，格式异常时返回 null
     */
    function extractContent(data) {
        if (!data || !Array.isArray(data.choices) || data.choices.length === 0) {
            return null;
        }
        const message = data.choices[0] && data.choices[0].message;
        if (!message) {
            return null;
        }
        if (typeof message.content === 'string') {
            return message.content.trim();
        }
        if (Array.isArray(message.content)) {
            const text = message.content
                .filter((part) => part && part.type === 'text'
                    && typeof part.text === 'string')
                .map((part) => part.text)
                .join('');
            return text.trim();
        }
        return null;
    }

    /**
     * 从本地存储读取用户配置。
     *
     * @returns {Promise<{apiKey: string, baseUrl: string, model: string}>}
     */
    async function loadConfig() {
        return await chrome.storage.local.get(['apiKey', 'baseUrl', 'model']);
    }

    /**
     * 校验配置必填项，返回第一条错误响应。
     *
     * @param {{apiKey?: string, baseUrl?: string, model?: string}} config 配置
     * @returns {object|null} 错误响应，校验通过时返回 null
     */
    function validateConfig(config) {
        if (!config || !config.apiKey) {
            return buildError('NO_API_KEY', '尚未配置 API Key，请点击插件图标进入设置。');
        }
        if (!config.baseUrl) {
            return buildError('NO_BASE_URL', '尚未配置 API Base URL，请进入设置填写。');
        }
        if (!config.model) {
            return buildError('NO_MODEL', '尚未配置模型名称，请进入设置填写。');
        }
        return null;
    }

    /**
     * 调用 OpenAI 兼容的 Chat Completions 接口，带 30 秒超时控制。
     *
     * @param {{apiKey: string, baseUrl: string, model: string}} config 接口配置
     * @param {string} userContent 用户消息内容
     * @param {string} systemPrompt 系统指令
     * @returns {Promise<{ok: true, content: string}|object>}
     */
    async function requestChat(config, userContent, systemPrompt) {
        const url = buildChatUrl(config.baseUrl);
        const controller = new AbortController();
        let timedOut = false;
        const timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, TIMEOUT_MS);

        try {
            const response = await fetch(url, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + config.apiKey,
                },
                body: JSON.stringify({
                    model: config.model,
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userContent },
                    ],
                    temperature: 0.2,
                    stream: false,
                }),
                signal: controller.signal,
            });

            if (!response.ok) {
                let detail = '';
                try {
                    detail = (await response.text()).slice(0, 200);
                } catch (readError) {
                    console.warn('[background] 读取错误响应体失败:', readError);
                }
                console.error('[background] API 返回错误:', response.status, detail);
                const hint = detail || '请检查 Key、模型名与 Base URL。';
                return buildError('HTTP_ERROR',
                    'API 请求失败（HTTP ' + response.status + '）：' + hint);
            }

            let data;
            try {
                data = await response.json();
            } catch (parseError) {
                console.error('[background] 解析响应 JSON 失败:', parseError);
                return buildError('BAD_FORMAT',
                    '接口返回内容不是合法 JSON，请检查 Base URL。');
            }

            const content = extractContent(data);
            if (content === null) {
                console.error('[background] 响应缺少有效内容字段');
                return buildError('BAD_FORMAT',
                    '模型返回格式异常，请更换模型或稍后重试。');
            }
            return { ok: true, content: content };
        } catch (error) {
            if (timedOut || error.name === 'AbortError') {
                console.error('[background] 请求超时:', error);
                return buildError('TIMEOUT', '翻译请求超时（30 秒），请检查网络后重试。');
            }
            console.error('[background] 网络请求失败:', error);
            return buildError('NETWORK',
                '网络请求失败，请检查网络与 Base URL 是否正确。');
        } finally {
            clearTimeout(timer);
        }
    }

    /**
     * 翻译入口：加载配置、调用模型并返回统一响应。
     *
     * @param {string} text 原文
     * @param {object|null} configOverride 可选的配置覆盖（用于测试）
     * @returns {Promise<object>} 翻译响应
     */
    async function translateText(text, configOverride) {
        try {
            const content = String(text || '').trim();
            if (!content) {
                return buildError('EMPTY_INPUT', '请输入需要翻译的文本。');
            }

            const config = configOverride || await loadConfig();
            const invalid = validateConfig(config);
            if (invalid) {
                return invalid;
            }

            const result = await requestChat(config, content, SYSTEM_PROMPT);
            if (!result.ok) {
                return result;
            }
            if (!result.content) {
                return buildError('EMPTY_RESULT', '译文为空，请更换模型或稍后重试。');
            }
            return {
                ok: true,
                translation: result.content,
                sourceLang: detectSourceLang(content),
            };
        } catch (error) {
            console.error('[background] 翻译处理失败:', error);
            return buildError('UNKNOWN', '翻译失败，请稍后重试。');
        }
    }

    /**
     * 测试接口连通性，可直接接收页面表单中尚未保存的配置。
     *
     * @param {object|null} config 可选的配置覆盖
     * @returns {Promise<object>} 测试响应
     */
    async function testConnection(config) {
        try {
            const values = config || await loadConfig();
            const invalid = validateConfig(values);
            if (invalid) {
                return invalid;
            }

            const result = await requestChat(values, '请只回复 OK。', TEST_PROMPT);
            if (!result.ok) {
                return result;
            }
            if (!result.content) {
                return buildError('EMPTY_RESULT', '接口返回内容为空，请检查模型配置。');
            }
            return { ok: true };
        } catch (error) {
            console.error('[background] 测试连接失败:', error);
            return buildError('UNKNOWN', '测试连接失败，请稍后重试。');
        }
    }

    /**
     * 向当前活动标签页的内容脚本发送消息。
     *
     * @param {object} message 要发送的消息
     * @returns {Promise<void>}
     */
    async function sendToActiveTab(message) {
        try {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tabs || tabs.length === 0) {
                console.warn('[background] 未找到活动标签页');
                return;
            }
            await chrome.tabs.sendMessage(tabs[0].id, message);
        } catch (error) {
            // chrome:// 等特殊页面没有内容脚本，记录后静默处理。
            console.warn('[background] 发送消息到内容脚本失败:', error);
        }
    }

    /**
     * 处理来自弹窗、设置页和内容脚本的消息。
     *
     * @param {any} message 消息对象
     * @param {any} sender 发送方信息
     * @param {Function} sendResponse 响应回调
     * @returns {boolean} 是否异步响应
     */
    function handleMessage(message, sender, sendResponse) {
        try {
            if (!message || typeof message.type !== 'string') {
                return false;
            }
            if (message.type === 'TRANSLATE') {
                translateText(message.text)
                    .then(sendResponse)
                    .catch((error) => {
                        console.error('[background] 处理翻译消息失败:', error);
                        sendResponse(buildError('UNKNOWN', '翻译失败，请稍后重试。'));
                    });
                return true;
            }
            if (message.type === 'TEST_CONNECTION') {
                testConnection(message.config)
                    .then(sendResponse)
                    .catch((error) => {
                        console.error('[background] 处理测试消息失败:', error);
                        sendResponse(buildError('UNKNOWN', '测试连接失败，请稍后重试。'));
                    });
                return true;
            }
            return false;
        } catch (error) {
            console.error('[background] 消息处理异常:', error);
            sendResponse(buildError('UNKNOWN', '后台服务异常，请重新加载插件。'));
            return false;
        }
    }

    /**
     * 处理快捷键命令，转发给当前页面的内容脚本。
     *
     * @param {string} command 命令 ID
     * @returns {void}
     */
    function handleCommand(command) {
        try {
            if (command === 'translate-selection') {
                void sendToActiveTab({ type: 'TRANSLATE_SELECTION' });
            }
        } catch (error) {
            console.error('[background] 处理快捷键失败:', error);
        }
    }

    /**
     * 处理右键菜单点击，把选中文本交给内容脚本展示气泡。
     *
     * @param {any} info 菜单点击信息
     * @returns {void}
     */
    function handleContextMenuClick(info) {
        try {
            if (!info || info.menuItemId !== 'translate-selection') {
                return;
            }
            const text = info.selectionText ? info.selectionText.trim() : '';
            void sendToActiveTab({
                type: 'SHOW_SELECTION_TRANSLATION',
                text: text,
            });
        } catch (error) {
            console.error('[background] 处理右键菜单失败:', error);
        }
    }

    /**
     * 创建「翻译选中文本」右键菜单，重复注册时忽略报错。
     *
     * @returns {void}
     */
    function createContextMenu() {
        try {
            chrome.contextMenus.create({
                id: 'translate-selection',
                title: '翻译选中文本',
                contexts: ['selection'],
            }, () => {
                if (chrome.runtime.lastError) {
                    console.warn('[background] 右键菜单已存在:',
                        chrome.runtime.lastError.message);
                }
            });
        } catch (error) {
            console.error('[background] 创建右键菜单失败:', error);
        }
    }

    createContextMenu();
    chrome.commands.onCommand.addListener(handleCommand);
    chrome.contextMenus.onClicked.addListener(handleContextMenuClick);
    chrome.runtime.onMessage.addListener(handleMessage);
})();
