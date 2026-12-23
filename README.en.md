# FakeFinger · Browser Fingerprint Spoofer (Chrome / Edge MV3 Extension)

**English** | [简体中文](README.md)

⭐ GitHub repository: **https://github.com/nailao946/FakeFinger** — if this extension helps you, please give it a **Star**!

One click turns your browser into a local environment of a chosen region: system timezone, timezone offset (with DST), browser languages, `Intl` locale, installed Chinese fonts, Emoji / OS style, `Accept-Language`, Client Hints — plus a built-in **Random Fingerprint** button (a fresh, self-consistent fingerprint on every click). The UI and docs are **bilingual (Chinese / English)**. 12 presets (United States, United Kingdom, Russia, Japan, China, etc.) and custom tweaks are included.

> Tested with Chromium loading this extension: ippure.com's Claude environment check drops from **93/100 (high risk) to 2/100 (low risk — the lowest score reachable on that site)**; `fingerprint.html` reports the target timezone / languages / fonts / Intl for every preset; both Turnstile modes (NonInteractive / Managed) on `ippure.com/cloudflare` show **PASS ✅**.

---

## 1. Install

1. Open `edge://extensions` (Edge) or `chrome://extensions` (Chrome).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this project folder (e.g. the `FakeFinger` directory).
4. Pin the FakeFinger icon to the toolbar and click it to open the popup.

Requires Chromium ≥ 120. On first install it runs with the **United States** preset.

## 2. Usage

- **Language switch**: the `EN` / `中文` button in the top-right corner toggles the popup language. On first open it follows the browser UI language (Chinese browsers show Chinese, others show English) and remembers your choice.
- **Master switch**: turning it off immediately removes all injections and header rewrites; pages return to the real environment.
- **Region presets**: click to save and clear the random fingerprint; **reload the page to apply**. The "Reload open tabs" button reloads all http(s) tabs at once.
- **🎲 Randomize fingerprint** (below the presets): every click generates a fresh, self-consistent fingerprint inside the selected region:
  - a new 128-bit random seed (drives Canvas noise)
  - a random timezone inside that country (e.g. US: New York / Chicago / Denver / Los Angeles; Russia, Canada, Australia etc. also have multiple zones)
  - random screen resolution / available area / color depth
  - random CPU core count paired with a matching GPU (WebGL vendor / renderer)
  - the fingerprint stays stable across reloads; if a site flags it, click again for the next identity. `FingerprintJS v3` `visitorId` changes on every roll.
- **Custom tweaks** (expandable section):
  - System timezone (with `Intl.supportedValuesOf('timeZone')` autocomplete)
  - Intl locale (e.g. `en-GB`)
  - Browser languages (comma separated, first is primary; `Accept-Language` is derived automatically)
  - CJK fonts: follow preset / hide all / hide Chinese & Korean keep Japanese / hide Chinese & Japanese keep Korean / keep all
  - OS / Emoji style: Windows (Microsoft) / macOS (Apple) / Linux. **Foreign presets default to macOS (Apple style)**, spoofing UA, `navigator.platform`, Client Hints, `Sec-CH-UA-Platform` and hiding non-target emoji font families.
- Reload the page after applying tweaks. The footer shows the current `Accept-Language` and version.
- The footer also links to ippure checks and **GitHub · Star it ⭐**.

### Built-in presets

| Preset | Timezones (available to Randomize) | Locale | navigator.languages | Font mode | ippure Claude score |
|---|---|---|---|---|---|
| 🇺🇸 United States | America/New_York · Chicago · Denver · Los_Angeles | en-US | en-US, en | Latin only | 2/100 low |
| 🇬🇧 United Kingdom | Europe/London | en-GB | en-GB, en | Latin only | 2/100 low |
| 🇷🇺 Russia | Moscow · Samara · Yekaterinburg · Omsk · Krasnoyarsk · Novosibirsk · Vladivostok · Kaliningrad | ru-RU | ru-RU, ru, en | Latin only | 2/100 low |
| 🇯🇵 Japan | Asia/Tokyo | ja-JP | ja-JP, ja | Latin + Japanese | 2/100 low |
| 🇨🇳 China | Asia/Shanghai | zh-CN | zh-CN, zh | Keep all | 93/100 high (control) |
| 🇩🇪 Germany | Europe/Berlin | de-DE | de-DE, de, en | Latin only | 2/100 low |
| 🇫🇷 France | Europe/Paris | fr-FR | fr-FR, fr, en | Latin only | 2/100 low |
| 🇨🇦 Canada | Toronto · Vancouver · Edmonton · Winnipeg · Halifax · St_Johns | en-CA | en-CA, en, fr-CA | Latin only | 2/100 low |
| 🇦🇺 Australia | Sydney · Melbourne · Brisbane · Adelaide · Perth · Hobart · Darwin | en-AU | en-AU, en | Latin only | 2/100 low |
| 🇸🇬 Singapore | Asia/Singapore | en-SG | en-SG, en | Latin only | 8/100 low (UTC+8 gives +6) |
| 🇰🇷 South Korea | Asia/Seoul | ko-KR | ko-KR, ko | Latin + Korean | 2/100 low |
| 🇭🇰 Hong Kong SAR | Asia/Hong_Kong | zh-HK | zh-HK, zh-TW, zh, en | Keep all | 63/100 high (Chinese control) |

**About Emoji rendering style**: all non-Chinese presets default to `osStyle = macos` (Apple style) and hide the font family names of other OSes' emoji fonts (`Segoe UI Emoji`, `Segoe UI Symbol`, `Noto Color Emoji`, etc.). ippure claude infers "Emoji rendering style" from UA/platform: Windows → Microsoft **+3**, macOS → Apple **+2**. The site gives *any* OS at least 0.25 × 8 = **+2 points** (a real Mac also gets 2), so **2/100 is the lowest achievable score**. Forcing Windows style in custom tweaks brings the Emoji row back to Microsoft +3 (total 3/100).

> `cn` / `hk` deliberately keep Chinese timezone + language + fonts as controls showing the untouched environment; choose any other preset for a foreign local environment.

## 3. What Gets Spoofed

| Surface | Handling |
|---|---|
| `navigator.language` / `languages` | Rewritten per preset (`languages` is a frozen read-only array, same reference every read); `userAgentData.languages` synced; replaced getters keep native `Illegal invocation` brand check, `get xxx` name and no `prototype` |
| `navigator.userAgent` / `platform` / `appVersion` | Rewritten per OS style (macOS: `Macintosh; Intel Mac OS X 10_15_7` / `MacIntel`; Linux: `X11; Linux x86_64` / `Linux x86_64`); `userAgentData.platform` and `getHighEntropyValues` rewritten too |
| CAPTCHA / anti-bot compatibility | Turnstile / reCAPTCHA / hCaptcha / Arkose iframes receive no main script or bridge script; `Sec-CH-UA-Platform` / `Sec-CH-UA-Platform-Version` DNR rules exclude `challenges.cloudflare.com`, `recaptcha.net`, `hcaptcha.com`, `arkoselabs.com`, `funcaptcha.com` so verification iframes never see "header says macOS, JS says Windows". Both Turnstile modes pass on ippure with no 600010 "frontend error" |
| `Intl.DateTimeFormat().resolvedOptions()` | Default `locale` and `timeZone` injected; default locale synced across `Intl.NumberFormat` / `Collator` / `RelativeTimeFormat` / `PluralRules` / `ListFormat` / `DisplayNames` / `Segmenter`; explicit `timeZone` calls untouched |
| `Date` timezone | `getTimezoneOffset`, all local getters / setters, `toString` / `toDateString` / `toTimeString` / `toLocale*`, `Date.parse`, `Date(...)` call, `new Date(y, m, ...)` all converted with DST rules via `Intl` |
| Font probing (DOM width / Canvas `measureText` / `document.fonts`) | Shadow `FontFace` with `unicodeRange: U+10FFFF` neutralizes 100+ CJK font names (Simplified / Traditional / Japanese / Korean, including Chinese aliases); non-target emoji font names are hidden per `osStyle` (macOS hides `Segoe UI Emoji`, `Segoe UI Symbol`, `Noto Color Emoji`; Windows hides `Apple Color Emoji`, `Noto Color Emoji`, etc.); `document.fonts` `size / check / has / delete / values / keys / entries / forEach / Symbol.iterator` and `queryLocalFonts` are filtered |
| Emoji / OS style | Foreign presets default to macOS (Apple style, +2 minimum on ippure), hiding non-target emoji fonts; custom tweaks can switch to Windows (Microsoft +3) or Linux (Linux/Other +4) |
| Random fingerprint (active after clicking 🎲) | 128-bit `seed`, in-country random timezone, random screen (`width/height/availWidth/availHeight/colorDepth` from a sensible per-OS pool), random `hardwareConcurrency`, random WebGL `UNMASKED_VENDOR_WEBGL` / `UNMASKED_RENDERER_WEBGL` (coherent Apple Silicon / NVIDIA / AMD / Intel pairs), Canvas low-bit noise (`getImageData` / `toDataURL` / `toBlob` deterministically perturbed ±1 by seed — stable for one seed, changes on reroll). All getters / methods keep native brand checks, name, length and `[native code]` appearance |
| `Accept-Language` header | Rewritten live by `declarativeNetRequest` dynamic rules derived from the language list |
| Anti-detection details | `Function.prototype.toString` returns `[native code]` for patched functions; consistent `constructor`; `Intl.*` callable without `new`; main-world injection at `document_start`; all frames except verification iframes |
| UI & docs | Bilingual popup with remembered language switch; localized extension name/description via `_locales/en` and `_locales/zh_CN`; bilingual README; GitHub link and star prompt inside the popup |

## 4. Project Layout

```
FakeFinger/
├── manifest.json            MV3 manifest (default_locale: en, name/description via _locales)
├── _locales/
│   ├── en/messages.json     English extension name / description
│   └── zh_CN/messages.json  Chinese extension name / description
├── src/
│   ├── presets-data.js      Presets, effective() config, random profile generator generateProfile()
│   ├── presets/*.js         12 boot scripts (generated by tools/build-presets.mjs)
│   ├── page.js              Main-world runtime (navigator / Intl / Date / fonts / emoji fonts / random fingerprint / overrides)
│   ├── bridge.js            Isolated-world bridge: forwards overrides + profile via postMessage
│   └── background.js        Service worker: dynamic main script, DNR header rules, badge, messages
├── popup/
│   ├── popup.html / popup.css / popup.js
│   └── i18n.js              Popup Chinese/English dictionary
├── icons/                   PNG icons (generated by tools/make_icons.py)
├── tools/                   build-presets.mjs, make_icons.py
├── tests/test_ippure.py     12-preset end-to-end test; tests/results/report.json is the latest report
├── tests/test_features.py   Emoji / random fingerprint / bilingual / GitHub link test; tests/results/features_report.json
├── tests/test_cloudflare.py Turnstile regression (manual Chromium launch + CDP)
├── README.md                Chinese documentation
├── README.en.md             This English documentation
└── LICENSE                  MIT
```

After editing presets in `src/presets-data.js`, run `node tools/build-presets.mjs` to regenerate `src/presets/`. Custom tweaks and random profiles never touch preset files: they live in `chrome.storage.local.overrides` / `chrome.storage.local.profile` and reach the page asynchronously through `bridge.js`.

## 5. Known Boundaries

- **JA3 / JA4 (TLS fingerprint)** is computed by Cloudflare at the TLS layer and cannot be changed by an extension; use a proxy/client with uTLS (Clash / Xray etc.).
- **IP, DNS, WebRTC, TCP/IP latency** are outside this extension (per your note, DNS is not handled while the proxy is in rule mode); IP/WebRTC/DNS sections on ippure show the real network egress. Keep your proxy exit aligned with the selected region.
- **Emoji glyph pixels**: the extension spoofs the Emoji style at the UA / platform / Client Hints layer and hides non-target emoji font names, but it does not replace Chromium's real emoji glyph bitmaps (Apple Color Emoji cannot be conjured on Windows). A site hashing raw emoji Canvas pixels may still notice a difference from a real Mac. ippure claude only reads UA/platform for its Emoji row, where the minimum Apple +2 is stable.
- **Random fingerprint does not include**: AudioContext, WebRTC, UA Chrome version, randomized font lists. Without clicking Randomize, screen / CPU / GPU / Canvas stay real so site functionality is untouched.
- **Web Worker / Service Worker** `navigator`, `Intl` and Canvas are not injected (main thread and iframes are covered).
- **Custom tweaks / random profile** arrive asynchronously via `window.postMessage`; a rare page reading fingerprints synchronously in the very first frame may see preset defaults — click "Reload open tabs" to fix.
- Reload tabs opened before installing/updating the extension; reload after switching presets, applying tweaks or rolling a random profile.
- **CAPTCHA iframes** (`challenges.cloudflare.com`, reCAPTCHA, hCaptcha, Arkose) intentionally receive no injection and run in the native environment; Client Hints DNR rules also exclude those dedicated domains. This keeps Turnstile free of 600010 and avoids breaking verification flows; the trade-off is that Cloudflare's own iframe still sees the real local language/timezone (the main page remains spoofed).
- Google reCAPTCHA lives at `www.google.com/recaptcha/*` and shares the `www.google.com` domain, so it cannot be excluded from the Client Hints rules by domain alone; if a Google-hosted reCAPTCHA misbehaves under macOS/Linux style, switch the OS style back to Windows or disable the extension temporarily. Cloudflare Turnstile is fully verified.
- Font hiding relies on shadow `FontFace`; it covers mainstream Chromium font probing (DOM width, Canvas measure, `document.fonts`) but cannot stop a native program reading the system font directory directly.