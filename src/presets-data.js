/*
 * FakeFinger 预设数据（popup / background 共用）
 * 每个预设描述一台位于该地区的「普通个人电脑」应有的区域特征。
 * 挂在 globalThis 上，同时兼容 Chrome 扩展页面与 Service Worker。
 */
(function (root) {
  'use strict';

  const FONTS_MODES = ['all', 'latin', 'latin+jp', 'latin+kr'];
  const OS_STYLES = ['windows', 'macos', 'linux'];

  // 非中文环境的预设默认使用 macOS 风格（Apple Emoji）：
  //  - ippure claude 的 Emoji 行由 UA/platform 推断，Windows 记 +3、macOS 记 +2（已是该站最低值）；
  //  - 同时隐藏 Windows 的 Segoe UI Emoji 等非目标系统字体，避免字体/Emoji 字体探测暴露真实系统。
  // 需要 Windows / Linux 风格时可在「自定义微调」里手动切换。
  const PRESETS = [
    {
      id: 'us', name: '美国', nameEn: 'United States', flag: '🇺🇸',
      timezone: 'America/New_York', timezones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'],
      locale: 'en-US',
      languages: ['en-US', 'en'],
      acceptLanguage: 'en-US,en;q=0.9',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'uk', name: '英国', nameEn: 'United Kingdom', flag: '🇬🇧',
      timezone: 'Europe/London', timezones: ['Europe/London'],
      locale: 'en-GB',
      languages: ['en-GB', 'en'],
      acceptLanguage: 'en-GB,en;q=0.9',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'ru', name: '俄罗斯', nameEn: 'Russia', flag: '🇷🇺',
      timezone: 'Europe/Moscow', timezones: ['Europe/Moscow', 'Europe/Samara', 'Asia/Yekaterinburg', 'Asia/Omsk', 'Asia/Krasnoyarsk', 'Asia/Novosibirsk', 'Asia/Vladivostok', 'Asia/Kaliningrad'],
      locale: 'ru-RU',
      languages: ['ru-RU', 'ru', 'en'],
      acceptLanguage: 'ru-RU,ru;q=0.9,en;q=0.8',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'jp', name: '日本', nameEn: 'Japan', flag: '🇯🇵',
      timezone: 'Asia/Tokyo', timezones: ['Asia/Tokyo'],
      locale: 'ja-JP',
      languages: ['ja-JP', 'ja'],
      acceptLanguage: 'ja-JP,ja;q=0.9',
      fontsMode: 'latin+jp', osStyle: 'macos'
    },
    {
      id: 'cn', name: '中国', nameEn: 'China', flag: '🇨🇳',
      timezone: 'Asia/Shanghai', timezones: ['Asia/Shanghai'],
      locale: 'zh-CN',
      languages: ['zh-CN', 'zh'],
      acceptLanguage: 'zh-CN,zh;q=0.9',
      fontsMode: 'all', osStyle: 'windows'
    },
    {
      id: 'de', name: '德国', nameEn: 'Germany', flag: '🇩🇪',
      timezone: 'Europe/Berlin', timezones: ['Europe/Berlin'],
      locale: 'de-DE',
      languages: ['de-DE', 'de', 'en'],
      acceptLanguage: 'de-DE,de;q=0.9,en;q=0.8',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'fr', name: '法国', nameEn: 'France', flag: '🇫🇷',
      timezone: 'Europe/Paris', timezones: ['Europe/Paris'],
      locale: 'fr-FR',
      languages: ['fr-FR', 'fr', 'en'],
      acceptLanguage: 'fr-FR,fr;q=0.9,en;q=0.8',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'ca', name: '加拿大', nameEn: 'Canada', flag: '🇨🇦',
      timezone: 'America/Toronto', timezones: ['America/Toronto', 'America/Vancouver', 'America/Edmonton', 'America/Winnipeg', 'America/Halifax', 'America/St_Johns'],
      locale: 'en-CA',
      languages: ['en-CA', 'en', 'fr-CA'],
      acceptLanguage: 'en-CA,en;q=0.9,fr-CA;q=0.8',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'au', name: '澳大利亚', nameEn: 'Australia', flag: '🇦🇺',
      timezone: 'Australia/Sydney', timezones: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Adelaide', 'Australia/Perth', 'Australia/Hobart', 'Australia/Darwin'],
      locale: 'en-AU',
      languages: ['en-AU', 'en'],
      acceptLanguage: 'en-AU,en;q=0.9',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'sg', name: '新加坡', nameEn: 'Singapore', flag: '🇸🇬',
      timezone: 'Asia/Singapore', timezones: ['Asia/Singapore'],
      locale: 'en-SG',
      languages: ['en-SG', 'en'],
      acceptLanguage: 'en-SG,en;q=0.9',
      fontsMode: 'latin', osStyle: 'macos'
    },
    {
      id: 'kr', name: '韩国', nameEn: 'South Korea', flag: '🇰🇷',
      timezone: 'Asia/Seoul', timezones: ['Asia/Seoul'],
      locale: 'ko-KR',
      languages: ['ko-KR', 'ko'],
      acceptLanguage: 'ko-KR,ko;q=0.9',
      fontsMode: 'latin+kr', osStyle: 'macos'
    },
    {
      id: 'hk', name: '中国香港', nameEn: 'Hong Kong SAR', flag: '🇭🇰',
      timezone: 'Asia/Hong_Kong', timezones: ['Asia/Hong_Kong'],
      locale: 'zh-HK',
      languages: ['zh-HK', 'zh-TW', 'zh', 'en'],
      acceptLanguage: 'zh-HK,zh-TW;q=0.9,zh;q=0.8,en;q=0.7',
      fontsMode: 'all', osStyle: 'macos'
    }
  ];

  // 随机指纹池：显卡/核数成对出现，保证 UA 系统、GPU、CPU 核数、屏幕彼此自洽
  const GPU_PROFILES = {
    macos: [
      { cores: 8, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)' },
      { cores: 8, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)' },
      { cores: 8, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3, Unspecified Version)' },
      { cores: 10, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)' },
      { cores: 10, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)' },
      { cores: 12, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)' },
      { cores: 12, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Max, Unspecified Version)' },
      { cores: 16, vendor: 'Google Inc. (Apple)', renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)' }
    ],
    windows: [
      { cores: 8, vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      { cores: 12, vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4070 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      { cores: 16, vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      { cores: 8, vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 6600 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      { cores: 6, vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)' },
      { cores: 12, vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)' }
    ],
    linux: [
      { cores: 4, vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6 (Core Profile) Mesa 23.2.1-1ubuntu3.1)' },
      { cores: 8, vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon RX 580 (POLARIS10), OpenGL 4.6 (Core Profile) Mesa 23.2.1-1ubuntu3.1)' },
      { cores: 8, vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL 4.6 (Core Profile) Mesa 23.2.1-1ubuntu3.1)' },
      { cores: 16, vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1660/PCIe/SSE2, OpenGL 4.6.0 NVIDIA 535.183.01)' }
    ]
  };

  const SCREEN_PROFILES = {
    macos: [
      { width: 1512, height: 982, availWidth: 1512, availHeight: 957, colorDepth: 30 },
      { width: 1470, height: 956, availWidth: 1470, availHeight: 931, colorDepth: 30 },
      { width: 1728, height: 1117, availWidth: 1728, availHeight: 1092, colorDepth: 30 },
      { width: 1440, height: 900, availWidth: 1440, availHeight: 875, colorDepth: 30 },
      { width: 1680, height: 1050, availWidth: 1680, availHeight: 1025, colorDepth: 30 },
      { width: 1920, height: 1080, availWidth: 1920, availHeight: 1055, colorDepth: 30 },
      { width: 2560, height: 1440, availWidth: 2560, availHeight: 1415, colorDepth: 30 }
    ],
    windows: [
      { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040, colorDepth: 24 },
      { width: 1366, height: 768, availWidth: 1366, availHeight: 728, colorDepth: 24 },
      { width: 1536, height: 864, availWidth: 1536, availHeight: 824, colorDepth: 24 },
      { width: 2560, height: 1440, availWidth: 2560, availHeight: 1400, colorDepth: 24 },
      { width: 1440, height: 900, availWidth: 1440, availHeight: 860, colorDepth: 24 }
    ],
    linux: [
      { width: 1920, height: 1080, availWidth: 1920, availHeight: 1048, colorDepth: 24 },
      { width: 2560, height: 1440, availWidth: 2560, availHeight: 1408, colorDepth: 24 },
      { width: 1366, height: 768, availWidth: 1366, availHeight: 736, colorDepth: 24 }
    ]
  };

  const byId = Object.create(null);
  for (const p of PRESETS) byId[p.id] = p;

  function getPreset(id) {
    return byId[id] || PRESETS[0];
  }

  function deriveAcceptLanguage(languages) {
    const out = [];
    let q = 1;
    for (const l of languages) {
      if (!l) continue;
      out.push(q >= 1 ? l : `${l};q=${q.toFixed(1)}`);
      q = Math.max(0.1, q - 0.1);
    }
    return out.join(',');
  }

  function pick(list) {
    return list[Math.floor(Math.random() * list.length) % list.length];
  }

  function randomHex(bytes) {
    let arr;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      arr = new Uint8Array(bytes);
      crypto.getRandomValues(arr);
    } else {
      arr = new Uint8Array(bytes);
      for (let i = 0; i < bytes; i++) arr[i] = Math.floor(Math.random() * 256);
    }
    let s = '';
    for (let i = 0; i < arr.length; i++) s += arr[i].toString(16).padStart(2, '0');
    return s;
  }

  // 生成一套属于当前地区的随机指纹：随机种子（Canvas 噪声）、时区、屏幕、显卡/核数
  function generateProfile(presetId) {
    const base = getPreset(presetId);
    const style = OS_STYLES.includes(base.osStyle) ? base.osStyle : 'macos';
    const zones = Array.isArray(base.timezones) && base.timezones.length ? base.timezones : [base.timezone];
    const gpu = pick(GPU_PROFILES[style] || GPU_PROFILES.macos);
    const scr = pick(SCREEN_PROFILES[style] || SCREEN_PROFILES.macos);
    return {
      presetId: base.id,
      seed: randomHex(16),
      timezone: pick(zones),
      hardwareConcurrency: gpu.cores,
      screen: {
        width: scr.width, height: scr.height,
        availWidth: scr.availWidth, availHeight: scr.availHeight,
        colorDepth: scr.colorDepth
      },
      webgl: { vendor: gpu.vendor, renderer: gpu.renderer },
      createdAt: Date.now()
    };
  }

  function effective(settings) {
    const s = settings || {};
    const base = getPreset(s.presetId);
    const ov = (s.overrides && typeof s.overrides === 'object') ? s.overrides : {};
    const pf = (s.profile && typeof s.profile === 'object') ? s.profile : null;
    const eff = {
      presetId: base.id,
      name: base.name,
      nameEn: base.nameEn || base.name,
      flag: base.flag,
      enabled: s.enabled !== false,
      timezone: base.timezone,
      locale: base.locale,
      languages: base.languages.slice(),
      acceptLanguage: base.acceptLanguage,
      fontsMode: base.fontsMode,
      osStyle: base.osStyle,
      lang: s.lang === 'en' ? 'en' : (s.lang === 'zh' ? 'zh' : ''),
      overridden: false,
      randomized: false,
      fingerprintId: '',
      seed: '',
      hardwareConcurrency: 0,
      screen: null,
      webgl: null
    };
    if (pf) {
      if (typeof pf.timezone === 'string' && pf.timezone.trim()) eff.timezone = pf.timezone.trim();
      if (typeof pf.seed === 'string' && /^[0-9a-f]{16,64}$/i.test(pf.seed)) {
        eff.seed = pf.seed;
        eff.randomized = true;
        eff.fingerprintId = pf.seed.slice(0, 6).toUpperCase();
      }
      if (Number.isInteger(pf.hardwareConcurrency) && pf.hardwareConcurrency >= 2 && pf.hardwareConcurrency <= 64) {
        eff.hardwareConcurrency = pf.hardwareConcurrency;
      }
      if (pf.screen && typeof pf.screen === 'object') {
        eff.screen = {
          width: Number(pf.screen.width) || 0,
          height: Number(pf.screen.height) || 0,
          availWidth: Number(pf.screen.availWidth) || 0,
          availHeight: Number(pf.screen.availHeight) || 0,
          colorDepth: Number(pf.screen.colorDepth) || 24
        };
      }
      if (pf.webgl && typeof pf.webgl === 'object' && typeof pf.webgl.vendor === 'string' && typeof pf.webgl.renderer === 'string') {
        eff.webgl = { vendor: pf.webgl.vendor, renderer: pf.webgl.renderer };
      }
    }
    if (typeof ov.timezone === 'string' && ov.timezone.trim()) eff.timezone = ov.timezone.trim();
    if (typeof ov.locale === 'string' && ov.locale.trim()) eff.locale = ov.locale.trim();
    if (Array.isArray(ov.languages) && ov.languages.length) {
      eff.languages = ov.languages.map((x) => String(x).trim()).filter(Boolean);
      if (eff.languages.length) eff.acceptLanguage = deriveAcceptLanguage(eff.languages);
    }
    if (FONTS_MODES.includes(ov.fontsMode)) eff.fontsMode = ov.fontsMode;
    if (OS_STYLES.includes(ov.osStyle)) eff.osStyle = ov.osStyle;
    eff.overridden = ['timezone', 'locale', 'languages', 'fontsMode', 'osStyle'].some((k) => {
      const v = ov[k];
      return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
    });
    return eff;
  }

  root.__FF_PRESETS__ = PRESETS;
  root.__FF_FONTS_MODES__ = FONTS_MODES;
  root.__FF_OS_STYLES__ = OS_STYLES;
  root.__FF_GPU_PROFILES__ = GPU_PROFILES;
  root.__FF_SCREEN_PROFILES__ = SCREEN_PROFILES;
  root.__FF_getPreset = getPreset;
  root.__FF_deriveAcceptLanguage = deriveAcceptLanguage;
  root.__FF_generateProfile = generateProfile;
  root.__FF_effective = effective;
})(typeof globalThis !== 'undefined' ? globalThis : self);