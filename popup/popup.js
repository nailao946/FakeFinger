/* FakeFinger popup */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const GITHUB_URL = 'https://github.com/nailao946/FakeFinger';
  const DICT = window.__FF_I18N__ || { zh: {}, en: {} };

  const FONTS_TAG_KEY = {
    all: 'fontsTagAll',
    latin: 'fontsTagLatin',
    'latin+jp': 'fontsTagLatinJp',
    'latin+kr': 'fontsTagLatinKr'
  };
  const OS_TAG_KEY = {
    windows: 'osTagWindows',
    macos: 'osTagMacos',
    linux: 'osTagLinux'
  };

  let settings = { enabled: true, presetId: 'us', overrides: {}, profile: null, lang: '' };
  let lang = 'zh';
  let clockFormatters = null;
  let clockSecond = -1;
  let hintTimer = null;

  function t(key, vars) {
    const table = DICT[lang] || DICT.zh || {};
    let s = Object.prototype.hasOwnProperty.call(table, key) ? table[key] : ((DICT.zh && DICT.zh[key]) || key);
    if (vars) {
      for (const k of Object.keys(vars)) s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
    }
    return s;
  }

  function effective() {
    return __FF_effective(settings);
  }

  function presetDisplayName(p) {
    if (!p) return '';
    return lang === 'en' ? (p.nameEn || p.name) : p.name;
  }

  function detectLang() {
    if (settings.lang === 'zh' || settings.lang === 'en') return settings.lang;
    try {
      const ui = (typeof chrome !== 'undefined' && chrome.i18n && chrome.i18n.getUILanguage)
        ? chrome.i18n.getUILanguage()
        : navigator.language;
      return String(ui || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
    } catch (_) {
      return 'zh';
    }
  }

  function applyStaticI18n() {
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.title = t('docTitle');
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      el.textContent = t(el.dataset.i18n);
    });
    const toggleWrap = $('toggleWrap');
    if (toggleWrap) toggleWrap.title = t('toggleTitle');
    const randomize = $('randomize');
    if (randomize) randomize.title = t('randomTitle');
    const langBtn = $('langBtn');
    if (langBtn) {
      langBtn.textContent = lang === 'zh' ? 'EN' : '中文';
      langBtn.title = t('langSwitchTitle');
    }
    const gh = $('openGithub');
    if (gh) gh.title = lang === 'zh' ? '在 GitHub 上给 FakeFinger 点个 Star ⭐' : 'Give FakeFinger a star on GitHub ⭐';
  }

  /* ---------- 预设网格 ---------- */
  function buildPresets() {
    const host = $('presets');
    host.textContent = '';
    for (const p of __FF_PRESETS__) {
      const btn = document.createElement('button');
      btn.className = 'preset';
      btn.type = 'button';
      btn.dataset.preset = p.id;
      btn.title = `${presetDisplayName(p)} · ${p.timezone} · ${p.locale}`;
      const flag = document.createElement('span');
      flag.className = 'p-flag';
      flag.textContent = p.flag;
      const name = document.createElement('span');
      name.className = 'p-name';
      name.textContent = presetDisplayName(p);
      const loc = document.createElement('span');
      loc.className = 'p-loc';
      loc.textContent = p.locale;
      btn.append(flag, name, loc);
      btn.addEventListener('click', async () => {
        settings.presetId = p.id;
        settings.overrides = {};
        settings.profile = null;
        await chrome.storage.local.set({ presetId: p.id, overrides: {}, profile: null });
        hideFormMsg();
        renderAll();
        flashHint(t('hintSwitched', { name: presetDisplayName(p) }));
      });
      host.appendChild(btn);
    }
  }

  function renderPresets() {
    const cur = settings.presetId;
    const p = __FF_getPreset(cur);
    document.querySelectorAll('.preset').forEach((b) => {
      const preset = __FF_getPreset(b.dataset.preset);
      const nameEl = b.querySelector('.p-name');
      if (nameEl) nameEl.textContent = presetDisplayName(preset);
      b.title = `${presetDisplayName(preset)} · ${preset.timezone} · ${preset.locale}`;
      b.classList.toggle('active', b.dataset.preset === cur);
    });
  }

  /* ---------- 状态卡片 ---------- */
  function buildClockFormatters(eff) {
    try {
      const fmt = new Intl.DateTimeFormat(eff.locale, {
        timeZone: eff.timezone, month: 'short', day: 'numeric', weekday: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      });
      let off = null;
      try {
        off = new Intl.DateTimeFormat('en-US', { timeZone: eff.timezone, timeZoneName: 'shortOffset', hour: '2-digit' });
      } catch (_) { off = null; }
      return { fmt, off, key: eff.locale + '|' + eff.timezone };
    } catch (_) {
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC', month: 'short', day: 'numeric', weekday: 'short',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      });
      return { fmt, off: null, key: 'fallback' };
    }
  }

  function tickClock(force) {
    const e = effective();
    if (!clockFormatters || clockFormatters.key !== e.locale + '|' + e.timezone) {
      clockFormatters = buildClockFormatters(e);
      force = true;
    }
    const now = new Date();
    const sec = Math.floor(now.getTime() / 1000);
    if (!force && sec === clockSecond) return;
    clockSecond = sec;
    try { $('statusClock').textContent = clockFormatters.fmt.format(now); } catch (_) { /* ignore */ }
    try {
      if (clockFormatters.off) {
        const parts = clockFormatters.off.formatToParts(now);
        const tz = parts.find((p) => p.type === 'timeZoneName');
        $('statusOffset').textContent = tz ? tz.value.replace('GMT', 'UTC') : '';
      } else {
        $('statusOffset').textContent = '';
      }
    } catch (_) { /* ignore */ }
  }

  function renderStatus() {
    const e = effective();
    const preset = __FF_getPreset(settings.presetId);
    $('statusCard').classList.toggle('off', !settings.enabled);
    $('statusFlag').textContent = e.flag;
    $('statusTitle').textContent = presetDisplayName(preset);
    $('statusLocale').textContent = e.locale;
    $('statusTz').textContent = e.timezone;
    $('enabled').checked = !!settings.enabled;
    $('headerNote').textContent = 'Accept-Language: ' + e.acceptLanguage;

    const tags = $('statusTags');
    tags.textContent = '';
    const add = (text, strong) => {
      const s = document.createElement('span');
      s.className = 'tag' + (strong ? ' strong' : '');
      s.textContent = text;
      tags.appendChild(s);
    };
    if (!settings.enabled) add(t('tagOff'), true);
    if (e.overridden) add(t('tagCustom'), true);
    if (e.randomized) add(t('tagRandom', { id: e.fingerprintId }), true);
    add(t('tagFonts', { v: t(FONTS_TAG_KEY[e.fontsMode] || 'fontsTagAll') }));
    add(t('tagEmoji', { v: t(OS_TAG_KEY[e.osStyle] || 'osTagMacos') }));
    add(t('tagLang'));
    add(t('tagTz'));

    $('presetHint').textContent = settings.enabled ? t('hintReady') : t('hintDisabled');
    const meta = $('randomMeta');
    meta.textContent = e.randomized ? t('randomCurrent', { id: e.fingerprintId }) : t('randomHintEmpty');
    meta.title = t('randomTitle');
    meta.classList.toggle('active', !!e.randomized);
    tickClock(true);
  }

  /* ---------- 自定义表单 ---------- */
  function fillTimezoneList() {
    const list = $('tzList');
    if (list.options.length) return;
    let zones = [];
    try {
      if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone');
    } catch (_) { zones = []; }
    if (!zones.length) zones = ['America/New_York', 'Europe/London', 'Europe/Moscow', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Singapore'];
    for (const z of zones) {
      const o = document.createElement('option');
      o.value = z;
      list.appendChild(o);
    }
  }

  function renderForm() {
    const e = effective();
    const ov = settings.overrides || {};
    const preset = __FF_getPreset(settings.presetId);
    const fontsAuto = $('fFonts').querySelector('option[value="auto"]');
    const osAuto = $('fOs').querySelector('option[value="auto"]');
    if (fontsAuto) fontsAuto.textContent = t('fontsAutoWith', { v: t(FONTS_TAG_KEY[preset.fontsMode] || 'fontsTagAll') });
    if (osAuto) osAuto.textContent = t('osAutoWith', { v: t(OS_TAG_KEY[preset.osStyle] || 'osTagMacos') });
    $('fTimezone').value = e.timezone;
    $('fLocale').value = e.locale;
    $('fLanguages').value = e.languages.join(', ');
    $('fFonts').value = ov.fontsMode || 'auto';
    $('fOs').value = ov.osStyle || 'auto';
    $('customBadge').hidden = !e.overridden;
  }

  function hideFormMsg() {
    const m = $('formMsg');
    m.textContent = '';
    m.className = 'form-msg';
  }
  function showFormMsg(text, ok) {
    const m = $('formMsg');
    m.textContent = text;
    m.className = 'form-msg ' + (ok ? 'ok' : 'err');
  }

  function buildOverrides() {
    const base = __FF_getPreset(settings.presetId);
    const ov = {};

    const tz = $('fTimezone').value.trim();
    if (!tz) throw new Error(t('errTzEmpty'));
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch (_) { throw new Error(t('errTzInvalid', { v: tz })); }
    if (tz !== base.timezone) ov.timezone = tz;

    const loc = $('fLocale').value.trim();
    if (!loc) throw new Error(t('errLocaleEmpty'));
    try { Intl.getCanonicalLocales(loc); new Intl.DateTimeFormat(loc); } catch (_) { throw new Error(t('errLocaleInvalid', { v: loc })); }
    if (loc !== base.locale) ov.locale = loc;

    const langs = $('fLanguages').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
    if (!langs.length) throw new Error(t('errLangEmpty'));
    if (langs.length > 8) throw new Error(t('errLangMax'));
    for (const l of langs) {
      try { Intl.getCanonicalLocales(l); } catch (_) { throw new Error(t('errLangInvalid', { v: l })); }
    }
    if (langs.join(',') !== base.languages.join(',')) ov.languages = langs;

    // 显式选择的选项一律保存（即使恰好与预设默认相同），避免点应用后下拉框弹回「跟随预设」
    const fm = $('fFonts').value;
    if (fm !== 'auto') ov.fontsMode = fm;

    const os = $('fOs').value;
    if (os !== 'auto') ov.osStyle = os;

    return ov;
  }

  /* ---------- 交互绑定 ---------- */
  function bindEvents() {
    $('langBtn').addEventListener('click', async () => {
      lang = lang === 'zh' ? 'en' : 'zh';
      settings.lang = lang;
      await chrome.storage.local.set({ lang });
      applyStaticI18n();
      hideFormMsg();
      renderAll();
    });

    $('enabled').addEventListener('change', async (ev) => {
      settings.enabled = !!ev.target.checked;
      await chrome.storage.local.set({ enabled: settings.enabled });
      renderStatus();
    });

    $('randomize').addEventListener('click', async () => {
      if (typeof __FF_generateProfile !== 'function') return;
      const profile = __FF_generateProfile(settings.presetId);
      settings.profile = profile;
      await chrome.storage.local.set({ profile });
      renderAll();
      flashHint(t('hintRandomized', { id: profile.seed.slice(0, 6).toUpperCase() }));
    });

    $('applyCustom').addEventListener('click', async () => {
      try {
        const ov = buildOverrides();
        await chrome.storage.local.set({ overrides: ov });
        settings.overrides = ov;
        renderAll();
        showFormMsg(t('msgApplied'), true);
      } catch (err) {
        showFormMsg(err && err.message ? err.message : String(err), false);
      }
    });

    $('resetCustom').addEventListener('click', async () => {
      settings.overrides = {};
      settings.profile = null;
      await chrome.storage.local.set({ overrides: {}, profile: null });
      renderAll();
      showFormMsg(t('msgReset'), true);
    });

    $('refreshTabs').addEventListener('click', async () => {
      const btn = $('refreshTabs');
      let n = 0;
      try {
        const tabs = await chrome.tabs.query({});
        for (const tab of tabs) {
          if (tab.id != null && /^https?:\/\//i.test(tab.url || '')) {
            try { await chrome.tabs.reload(tab.id); n++; } catch (_) { /* ignore */ }
          }
        }
      } catch (_) { /* ignore */ }
      btn.textContent = t('refreshDone', { n });
      setTimeout(() => { btn.textContent = t('refreshBtn'); }, 1800);
    });

    $('openClaude').addEventListener('click', (ev) => {
      ev.preventDefault();
      chrome.tabs.create({ url: 'https://ippure.com/claude.html' });
    });
    $('openFp').addEventListener('click', (ev) => {
      ev.preventDefault();
      chrome.tabs.create({ url: 'https://ippure.com/fingerprint.html' });
    });
    $('openGithub').addEventListener('click', (ev) => {
      ev.preventDefault();
      chrome.tabs.create({ url: GITHUB_URL });
    });
  }

  function flashHint(text) {
    const el = $('presetHint');
    el.textContent = text;
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      el.textContent = settings.enabled ? t('hintReady') : t('hintDisabled');
    }, 2400);
  }

  function renderAll() {
    renderPresets();
    renderStatus();
    renderForm();
  }

  async function init() {
    buildPresets();
    fillTimezoneList();
    bindEvents();
    try {
      const st = await chrome.storage.local.get(['enabled', 'presetId', 'overrides', 'profile', 'lang']);
      settings = {
        enabled: st.enabled !== false,
        presetId: typeof st.presetId === 'string' ? st.presetId : 'us',
        overrides: (st.overrides && typeof st.overrides === 'object') ? st.overrides : {},
        profile: (st.profile && typeof st.profile === 'object') ? st.profile : null,
        lang: st.lang === 'en' || st.lang === 'zh' ? st.lang : ''
      };
    } catch (_) { /* ignore */ }
    lang = detectLang();
    applyStaticI18n();
    renderAll();
    setInterval(() => tickClock(false), 250);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      if (changes.enabled) { settings.enabled = changes.enabled.newValue !== false; dirty = true; }
      if (changes.presetId) { settings.presetId = changes.presetId.newValue || 'us'; dirty = true; }
      if (changes.overrides) { settings.overrides = changes.overrides.newValue || {}; dirty = true; }
      if (changes.profile) { settings.profile = changes.profile.newValue || null; dirty = true; }
      if (changes.lang) {
        settings.lang = changes.lang.newValue === 'en' || changes.lang.newValue === 'zh' ? changes.lang.newValue : '';
        const next = detectLang();
        if (next !== lang) { lang = next; applyStaticI18n(); }
        dirty = true;
      }
      if (dirty) renderAll();
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();