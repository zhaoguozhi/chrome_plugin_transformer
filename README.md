# 中英翻译助手（Chrome Manifest V3）

基于大模型 API 的划词翻译插件。选中网页上的英文或中文文本即可弹出翻译气泡，自动判断翻译方向；支持快捷键、右键菜单和 OpenAI 兼容接口。

## 项目结构

```text
chrome_plugin_transformer/
├── manifest.json        # Manifest V3 配置
├── background.js        # Service Worker：API 调用、超时、菜单与快捷键
├── content.js           # 内容脚本：划词检测、翻译气泡 UI
├── popup.html           # 工具栏弹窗结构
├── popup.js             # 弹窗逻辑
├── popup.css            # 弹窗样式
├── options.html         # 设置页结构
├── options.js           # 设置页逻辑与本地存储
├── options.css          # 设置页样式
├── icons/               # 图标目录
│   ├── README.md        # 图标占位说明
│   ├── icon16.png       # 16 × 16 占位图标
│   ├── icon48.png       # 48 × 48 占位图标
│   └── icon128.png      # 128 × 128 占位图标
└── README.md
```

## 安装步骤

1. 下载或克隆本项目到本地目录。
2. 打开 Chrome，在地址栏输入 `chrome://extensions` 并回车。
3. 打开右上角的「开发者模式」开关。
4. 点击「加载已解压的扩展程序」，选择本项目的根目录（即包含 `manifest.json` 的目录）。
5. 工具栏出现「译」图标即表示安装成功。可将插件固定到工具栏方便使用。

> 若修改代码，回到 `chrome://extensions` 点击该插件卡片上的「重新加载」即可生效。

## 配置 API Key

1. 点击工具栏中的插件图标 → 点击弹窗底部「设置」；或在 `chrome://extensions` 中找到插件，点击「详细信息」→「扩展程序选项」。
2. 选择 API 服务商（切换后会自动填入示例 Base URL 和模型名，可自行修改）。
3. 填写 API Key、Base URL 和模型名称。
4. 点击「测试连接」确认接口可用，再点击「保存配置」。

配置保存在 `chrome.storage.local`，仅存于本机浏览器，不会上传到任何第三方服务器。翻译时只向所填接口发送需要翻译的文本。

## 支持的服务商示例

所有服务均使用 OpenAI Chat Completions 兼容格式 `/v1/chat/completions`。

| 服务商 | Base URL | 模型示例 |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 通义千问（兼容模式） | `https://dashscope.aliyuncs.com/compatible-mode/v1` | `qwen-plus` |
| 自定义兼容接口 | 例如 `http://localhost:11434/v1` | 按服务商填写 |

说明：

- Base URL 填写到 `v1` 即可，插件会自动拼接 `/chat/completions`；如果填的是完整接口地址，也会直接识别。
- 通义千问需要使用 DashScope 的 OpenAI 兼容模式地址，而非原生 DashScope 地址。
- 自定义接口需支持 `POST /v1/chat/completions` 与 Bearer Token 鉴权；本地服务（如 Ollama）可填写任意占位 Key。

## 使用方法

- **划词翻译**：在网页中选中文本，等待约 200 毫秒后自动弹出翻译气泡。
- **快捷键**：按 `Alt + T` 翻译当前选中的文本。可在 `chrome://extensions/shortcuts` 中重新绑定。
- **右键菜单**：选中文本后右键点击「翻译选中文本」。
- **弹窗翻译**：点击插件图标，在输入框中输入文本并点击「翻译」（或按 `Ctrl/⌘ + Enter`）。
- **气泡操作**：气泡内显示翻译方向和译文，可点击「复制译文」或右上角关闭按钮；点击气泡外部也会关闭。

## 常见问题

**Q：划词后没有气泡？**
A：确认已保存配置；部分特殊页面（如 `chrome://`、Chrome 应用商店）不允许内容脚本运行。可尝试刷新页面或改用弹窗翻译。

**Q：提示「尚未配置 API Key」？**
A：API Key、Base URL、模型名三者都必填，请打开设置页完整填写并保存。

**Q：测试连接失败？**
A：依次检查：API Key 是否正确且有余额、模型名是否对应该服务商、Base URL 是否为兼容接口地址、网络是否可访问该域名。若是自签名证书或本地服务，请确认接口可正常访问。

**Q：提示请求超时（30 秒）？**
A：多为网络波动或模型响应过慢，请稍后重试；也可在设置中换用更快的模型。

**Q：提示「模型返回格式异常」？**
A：该模型未返回标准 `choices[0].message.content` 字段，请更换为兼容 OpenAI 格式的模型。

**Q：深色模式如何生效？**
A：气泡与设置页会跟随系统「深色模式」设置自动切换，无需在插件内另行配置。

**Q：图标如何替换？**
A：按 `icons/README.md` 说明，用同名 16/48/128 像素 PNG 覆盖占位文件即可。

## 后续扩展方向

- **多语言**：在 prompt 中支持指定目标语言，并在设置页提供语言下拉框。
- **翻译历史**：使用 `chrome.storage.local` 记录最近译文，支持搜索与再次复制。
- **流式输出**：改用 `stream: true`，在气泡中逐字展示译文以降低等待感。
- **划词开关**：增加「仅在点击后翻译」模式，避免误选文本产生额外 API 费用。
- **术语表**：允许用户自定义术语映射，在 prompt 中注入以保持译法一致。
