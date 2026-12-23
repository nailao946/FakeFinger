# FakeFinger · 浏览器指纹伪装（Chrome / Edge MV3 扩展）

[English](README.en.md) | **简体中文**

⭐ GitHub 仓库：**https://github.com/nailao946/FakeFinger** —— 如果这个扩展帮到了你，欢迎点个 **Star** 支持一下！

一键把浏览器伪装成指定地区的「本地环境」：系统时区、时区偏移（含夏令时）、浏览器语言、`Intl` 区域设置、已安装中文字体、Emoji / 系统风格、`Accept-Language`、Client Hints，并内置 **随机指纹**（每次点击换一套全新且互相一致的指纹）。界面与文档均支持 **中文 / English**。内置 **美国、英国、俄罗斯、日本、中国** 等 12 个预设，也支持自行微调。

> 实测（Chromium 加载本扩展）：ippure.com 的 Claude 环境检测从 **93/100（高风险）降到 2/100（低风险，已是该站最低可达分）**；`fingerprint.html` 的时区 / 语言 / 字体 / Intl 全部与目标地区一致；`ippure.com/cloudflare` 两种 Turnstile 模式（NonInteractive / Managed）均 **校验成功 PASS ✅**。

---

## 1. 安装

1. 打开 `edge://extensions`（Edge）或 `chrome://extensions`（Chrome）。
2. 打开右上角 **开发者模式**。
3. 点 **加载解压缩的扩展**，选择本项目文件夹（例如 `FakeFinger` 目录）。
4. 把 FakeFinger 图标固定到工具栏，点击即可打开面板。

要求 Chromium 内核 ≥ 120。扩展首次安装即按「美国」预设工作。

## 2. 使用

- **语言切换**：面板右上角 `EN` / `中文` 按钮切换界面语言；首次打开自动跟随浏览器界面语言（中文浏览器显示中文，其余显示 English），选择会记住。
- **总开关**：面板右上角开关，关掉后立即撤掉全部注入与请求头改写，页面恢复真实环境。
- **地区预设**：点选即写入存储并清空随机指纹，**刷新页面后生效**；面板里「刷新已打开的网页标签」按钮可一键重载所有 http(s) 标签页。
- **🎲 随机指纹**：位于地区预设下方。每次点击都会在当前地区内生成一套全新且互相一致的指纹：
  - 新的 128 位随机种子（驱动 Canvas 噪声）
  - 该国境内的随机时区（如美国：纽约 / 芝加哥 / 丹佛 / 洛杉矶；澳大利亚、俄罗斯、加拿大等同样支持多时区）
  - 随机屏幕分辨率 / 可用区域 / 色深
  - 随机 CPU 核心数 + 匹配的显卡（WebGL vendor / renderer）
  - 同一套指纹在刷新后保持稳定；被风控时再点一次就是下一套。`FingerprintJS v3` 的 `visitorId` 会随每次随机而改变。
- **自定义微调**（点开折叠区）：
  - 系统时区（输入有 `Intl.supportedValuesOf('timeZone')` 补全）
  - Intl 区域设置（如 `en-GB`）
  - 浏览器语言（逗号分隔，首个为主语言；`Accept-Language` 请求头会按同一列表自动推导）
  - 中文字体：跟随预设 / 全部隐藏 / 隐藏中韩保留日文 / 隐藏中日保留韩文 / 不隐藏
  - 系统 / Emoji 风格：Windows（Microsoft）/ macOS（Apple）/ Linux。**外国预设默认 macOS（Apple 风格）**，会同时伪装 UA、`navigator.platform`、Client Hints、`Sec-CH-UA-Platform` 请求头，并隐藏非目标系统的 Emoji 字体
- 点击应用后同样需要刷新页面。面板底部会显示当前的 `Accept-Language` 与版本号。
- 面板底部有 ippure 检测入口与 **GitHub · 求个 Star ⭐** 链接。

### 内置预设

| 预设 | 时区（随机指纹可选范围） | locale | navigator.languages | 字体策略 | ippure Claude 分 |
|---|---|---|---|---|---|
| 🇺🇸 美国 | America/New_York · Chicago · Denver · Los_Angeles | en-US | en-US, en | 仅拉丁 | 2/100 低 |
| 🇬🇧 英国 | Europe/London | en-GB | en-GB, en | 仅拉丁 | 2/100 低 |
| 🇷🇺 俄罗斯 | Moscow · Samara · Yekaterinburg · Omsk · Krasnoyarsk · Novosibirsk · Vladivostok · Kaliningrad | ru-RU | ru-RU, ru, en | 仅拉丁 | 2/100 低 |
| 🇯🇵 日本 | Asia/Tokyo | ja-JP | ja-JP, ja | 拉丁 + 日文 | 2/100 低 |
| 🇨🇳 中国 | Asia/Shanghai | zh-CN | zh-CN, zh | 全部保留 | 93/100 高（对照用） |
| 🇩🇪 德国 | Europe/Berlin | de-DE | de-DE, de, en | 仅拉丁 | 2/100 低 |
| 🇫🇷 法国 | Europe/Paris | fr-FR | fr-FR, fr, en | 仅拉丁 | 2/100 低 |
| 🇨🇦 加拿大 | Toronto · Vancouver · Edmonton · Winnipeg · Halifax · St_Johns | en-CA | en-CA, en, fr-CA | 仅拉丁 | 2/100 低 |
| 🇦🇺 澳大利亚 | Sydney · Melbourne · Brisbane · Adelaide · Perth · Hobart · Darwin | en-AU | en-AU, en | 仅拉丁 | 2/100 低 |
| 🇸🇬 新加坡 | Asia/Singapore | en-SG | en-SG, en | 仅拉丁 | 8/100 低（UTC+8 被记 6 分） |
| 🇰🇷 韩国 | Asia/Seoul | ko-KR | ko-KR, ko | 拉丁 + 韩文 | 2/100 低 |
| 🇭🇰 中国香港 | Asia/Hong_Kong | zh-HK | zh-HK, zh-TW, zh, en | 全部保留 | 63/100 高（中文环境对照） |

**关于 Emoji 渲染风格**：所有非中文预设默认 `osStyle = macos`（Apple 风格），并隐藏 Windows / Linux 的 Emoji 字体家族名（`Segoe UI Emoji`、`Segoe UI Symbol`、`Noto Color Emoji` 等）。ippure claude 的「Emoji 渲染风格」由 UA/platform 推断：Windows → Microsoft 记 **+3**，macOS → Apple 记 **+2**；该站对任何操作系统都至少记 0.25×8 = **+2 分**（真 Mac 也是 2 分），所以 **2/100 已是可达到的最低分**。若在自定义里切回 Windows 风格，该项会回到 Microsoft +3（总分 3/100）。

> `cn` / `hk` 预设刻意保留中文时区 + 中文语言 + 中文字体，用来验证「不做伪装时的原样」与对比检测项；要伪装成外国本地环境请选其他预设。

## 3. 伪装了哪些指纹

| 检测面 | 处理方式 |
|---|---|
| `navigator.language` / `languages` | 按预设改写（`languages` 为冻结只读数组，每次返回同一引用），并同步 `userAgentData.languages`；被替换的 getter 保留原生 `Illegal invocation` brand check、`get xxx` 名称与无 `prototype` 形态 |
| `navigator.userAgent` / `platform` / `appVersion` | 按系统风格改写（macOS：`Macintosh; Intel Mac OS X 10_15_7` / `MacIntel`；Linux：`X11; Linux x86_64` / `Linux x86_64`），同时改写 `userAgentData.platform`、`getHighEntropyValues` |
| 人机验证组件兼容 | Turnstile / reCAPTCHA / hCaptcha / Arkose 的独立 iframe 不注入主脚本与桥接脚本；同时 `Sec-CH-UA-Platform` / `Sec-CH-UA-Platform-Version` 的 DNR 规则排除 `challenges.cloudflare.com`、`recaptcha.net`、`hcaptcha.com`、`arkoselabs.com`、`funcaptcha.com`，避免验证 iframe 出现「请求头说 macOS、JS 说 Windows」的自相矛盾。实测 ippure 的 Cloudflare 页两种 Turnstile 模式均无感通过，不再出现 600010「前端异常」 |
| `Intl.DateTimeFormat().resolvedOptions()` | 默认 `locale` 与 `timeZone` 注入目标值；`Intl.NumberFormat` / `Collator` / `RelativeTimeFormat` / `PluralRules` / `ListFormat` / `DisplayNames` / `Segmenter` 的默认 locale 同步；显式传入 `timeZone` 的调用保持原样 |
| `Date` 时区 | `getTimezoneOffset`、全部本地时间 getter / setter、`toString` / `toDateString` / `toTimeString` / `toLocale*`、`Date.parse`、`Date(...)` 函数调用、`new Date(y, m, ...)` 本地构造全部按目标时区换算（夏令时用 `Intl` 动态算，自动跟随目标时区规则） |
| 字体探测（DOM 尺寸 / Canvas `measureText` / `document.fonts`） | 用 `FontFace` + `unicodeRange: U+10FFFF` 为目标区外字体（100+ 简体 / 繁体 / 日文 / 韩文 CJK 字体名，含中文别名）挂「影子字体」让真实字体失效；同时按 `osStyle` 隐藏非目标系统的 Emoji 字体名（如 macOS 风格隐藏 `Segoe UI Emoji`、`Segoe UI Symbol`、`Noto Color Emoji`；Windows 风格隐藏 `Apple Color Emoji`、`Noto Color Emoji` 等）；过滤 `document.fonts` 的 `size / check / has / delete / values / keys / entries / forEach / Symbol.iterator` 与 `queryLocalFonts` |
| Emoji / 系统风格 | 外国预设默认 macOS（Apple style，ippure 最低 +2），隐藏非目标系统 Emoji 字体；自定义可切 Windows（Microsoft +3）或 Linux（Linux/Other +4） |
| 随机指纹（点击 🎲 后生效） | 128 位 `seed`、境内随机时区、随机屏幕（`width/height/availWidth/availHeight/colorDepth`，按系统选合理分辨率池）、随机 `hardwareConcurrency`、随机 WebGL `UNMASKED_VENDOR_WEBGL` / `UNMASKED_RENDERER_WEBGL`（Apple Silicon / NVIDIA / AMD / Intel 合理组合）、Canvas 低比特噪声（`getImageData` / `toDataURL` / `toBlob` 按 seed 做确定性 ±1 扰动，同一 seed 稳定、重新随机即变化）。全部 getter / 方法保持原生 brand check、name、length 与 `[native code]` 外观 |
| `Accept-Language` 请求头 | `declarativeNetRequest` 动态规则实时改写（由语言列表推导） |
| 反检测细节 | `Function.prototype.toString` 对打补丁的函数返回 `[native code]`；保持 `constructor` 指向一致；`Intl.*` 支持无 `new` 调用；主世界注入在 `document_start` 完成；`iframe` 全帧生效（验证 iframe 除外） |
| 界面与文档 | popup 中 / 英双语 + 语言切换记忆；`_locales/en`、`_locales/zh_CN` 本地化扩展名与描述；README 中英双语；面板内置 GitHub 链接与求 Star 文案 |

## 4. 目录结构

```
FakeFinger/
├── manifest.json            MV3 清单（default_locale: en，名称/描述走 _locales）
├── _locales/
│   ├── en/messages.json     英文扩展名 / 描述
│   └── zh_CN/messages.json  中文扩展名 / 描述
├── src/
│   ├── presets-data.js      预设数据、effective() 生效配置、随机指纹生成器 generateProfile()
│   ├── presets/*.js         12 个引导脚本（由 tools/build-presets.mjs 生成）
│   ├── page.js              主世界核心注入（navigator / Intl / Date / 字体 / Emoji 字体 / 随机指纹 / 覆盖消息）
│   ├── bridge.js            隔离世界桥接：把 overrides + profile 以 postMessage 传给主世界
│   └── background.js        Service Worker：动态注册主脚本、DNR 请求头规则、角标、消息
├── popup/
│   ├── popup.html / popup.css / popup.js
│   └── i18n.js              popup 中英文案字典
├── icons/                   PNG 图标（tools/make_icons.py 生成）
├── tools/                   build-presets.mjs、make_icons.py
├── tests/test_ippure.py     12 预设端到端验收；tests/results/report.json 为最近一次报告
├── tests/test_features.py   Emoji / 随机指纹 / 双语 / GitHub 链接回归；tests/results/features_report.json
├── tests/test_cloudflare.py Turnstile 兼容性回归（手动启动 Chromium + CDP）
├── README.md                中文文档
├── README.en.md             English documentation
└── LICENSE                  MIT
```

修改 `src/presets-data.js` 中的预设后执行 `node tools/build-presets.mjs` 重新生成 `src/presets/`。自定义微调与随机指纹不会改预设文件，分别存到 `chrome.storage.local.overrides` / `chrome.storage.local.profile`，经 `bridge.js` 异步送达页面。

## 5. 已知边界

- **JA3 / JA4（TLS 指纹）** 在 TLS 握手层由 Cloudflare 服务端计算，扩展无法修改；由代理/客户端（如 Clash / Xray uTLS）负责。
- **IP、DNS、WebRTC、TCP/IP 时延** 不在本扩展范围（按你的说明梯子规则模式先不管 DNS）；ippure 的 Claude 页里 IP/WebRTC/DNS 部分显示的是真实网络出口。使用地区预设时请让代理出口 IP 与所选地区一致。
- **Emoji 像素级渲染**：本扩展把 Emoji 系统风格伪装到 UA / platform / Client Hints 层，并隐藏非目标系统的 Emoji 字体名；但没有替换 Chromium 的真实 Emoji 字形位图（无法在 Windows 上凭空变出 Apple Color Emoji 字体），因此若站点直接对 Emoji 做 Canvas 像素哈希，仍可能与真实 macOS 有差异。ippure claude 的 Emoji 项只看 UA/platform，因此可稳定拿到最低的 Apple +2。
- **随机指纹不包含**：AudioContext、WebRTC、时区偏移以外的硬件时钟、UA 的 Chrome 版本号、字体列表随机构造；不点「随机指纹」时屏幕 / CPU / GPU / Canvas 保持真实，不主动破坏站点功能。
- **Web Worker / Service Worker** 内的 `navigator`、`Intl`、Canvas 无法注入（主线程与 iframe 已覆盖）。
- **自定义微调 / 随机指纹** 走 `window.postMessage` 异步送达，极少数页面在首帧就同步读取指纹的场景可能读到预设默认值；点「刷新已打开的网页标签」可消除。
- 扩展安装/更新前已打开的标签页需要刷新一次；切预设、改微调或点随机后同样需要刷新。
- **人机验证 iframe**（`challenges.cloudflare.com`、reCAPTCHA、hCaptcha、Arkose）有意不注入，它们运行在原生环境（真实 `zh-CN` / `Asia/Shanghai`）；同时 Client Hints 的 DNR 规则排除这些专用域名。这样能保证 Turnstile 不报 600010、不破坏验证流程；代价是 Cloudflare 在自己的验证 iframe 内读到的语言/时区仍是本机真实值（主页面仍是伪装值）。
- Google 的 reCAPTCHA 挂在 `www.google.com/recaptcha/*`，与 Google 主站共用域名，无法仅按域名排除出 Client Hints 规则；如果在 macOS/Linux 风格下遇到 Google 域内 reCAPTCHA 异常，可把系统风格切回 Windows 或暂时关闭扩展。Cloudflare Turnstile 已完整验证通过。
- 字体隐藏依赖 `FontFace` 影子字体：只对主流 Chromium 字体探测方式（DOM 宽度、Canvas 测量、`document.fonts`）有效，无法阻止直接读取系统字体目录的原生程序。