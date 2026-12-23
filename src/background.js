/*
 * FakeFinger — Service Worker
 * 职责：
 *  1. 初始化/维护设置（enabled / presetId / overrides）
 *  2. 用 chrome.scripting.registerContentScripts 把「预设文件 + page.js」以 MAIN world、
 *     document_start 注入所有页面（含 srcdoc / about:blank 子框架）
 *  3. 用 declarativeNetRequest 修改 Accept-Language（及跨系统风格时的 Sec-CH-UA-Platform）
 *  4. 更新工具栏徽标
 */
importScripts('presets-data.js');

const DEFAULT_SETTINGS = { enabled: true, presetId: 'us', overrides: {}, profile: null, lang: '' };
const MAIN_SCRIPT_ID = 'ff-main';
// 人机验证 / 反机器人组件的独立 iframe 不注入：
// 它们自身会做原型完整性与 brand check，被改写后 Turnstile 会直接报 600010「前端异常」。
// 排除后这些组件始终在原生环境里运行（与不开扩展时一致），不会影响任何站点的验证流程。
const EXCLUDED_VERIFICATION_FRAMES = [
  'https://challenges.cloudflare.com/*',
  'https://www.google.com/recaptcha/*',
  'https://www.recaptcha.net/recaptcha/*',
  'https://*.hcaptcha.com/*',
  'https://*.arkoselabs.com/*',
  'https://*.funcaptcha.com/*'
];
const HEADER_RULE_IDS = [1, 2, 3];
// 人机验证 iframe 自己的请求不能带被改写的 Client Hints：
// 它们的 JS 运行在原生环境（Windows），若请求头被改成 "macOS" 会自相矛盾并触发 Turnstile 600010。
const CH_EXCLUDED_DOMAINS = [
  'challenges.cloudflare.com',
  'recaptcha.net',
  'hcaptcha.com',
  'arkoselabs.com',
  'funcaptcha.com'
];
const RESOURCE_TYPES = [
  'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object',
  'xmlhttprequest', 'ping', 'csp_report', 'media', 'other'
];

async function getSettings() {
  const st = await chrome.storage.local.get(['enabled', 'presetId', 'overrides', 'profile', 'lang']);
  return {
    enabled: st.enabled !== false,
    presetId: typeof st.presetId === 'string' ? st.presetId : DEFAULT_SETTINGS.presetId,
    overrides: (st.overrides && typeof st.overrides === 'object') ? st.overrides : {},
    profile: (st.profile && typeof st.profile === 'object') ? st.profile : null,
    lang: st.lang === 'en' ? 'en' : (st.lang === 'zh' ? 'zh' : '')
  };
}

function uiLang(eff) {
  if (eff.lang === 'en' || eff.lang === 'zh') return eff.lang;
  try {
    const l = (chrome.i18n && chrome.i18n.getUILanguage ? chrome.i18n.getUILanguage() : navigator.language) || 'zh';
    return l.toLowerCase().startsWith('zh') ? 'zh' : 'en';
  } catch (_) { return 'zh'; }
}

async function ensureDefaults() {
  const st = await chrome.storage.local.get(['enabled', 'presetId', 'overrides']);
  const patch = {};
  if (typeof st.enabled !== 'boolean') patch.enabled = DEFAULT_SETTINGS.enabled;
  if (typeof st.presetId !== 'string' || !__FF_getPreset(st.presetId) || __FF_getPreset(st.presetId).id !== st.presetId) {
    patch.presetId = DEFAULT_SETTINGS.presetId;
  }
  if (!st.overrides || typeof st.overrides !== 'object') patch.overrides = {};
  if (Object.keys(patch).length) await chrome.storage.local.set(patch);
}

function buildHeaderRules(eff) {
  const rules = [];
  rules.push({
    id: 1,
    priority: 1,
    action: {
      type: 'modifyHeaders',
      requestHeaders: [
        { header: 'Accept-Language', operation: 'set', value: eff.acceptLanguage || __FF_deriveAcceptLanguage(eff.languages) }
      ]
    },
    condition: { urlFilter: '*', resourceTypes: RESOURCE_TYPES }
  });
  if (eff.osStyle === 'macos' || eff.osStyle === 'linux') {
    const platform = eff.osStyle === 'macos' ? 'macOS' : 'Linux';
    const version = eff.osStyle === 'macos' ? '14.5.0' : '6.5.0';
    rules.push({
      id: 2,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Sec-CH-UA-Platform', operation: 'set', value: '"' + platform + '"' }]
      },
      condition: { urlFilter: '*', resourceTypes: RESOURCE_TYPES, excludedRequestDomains: CH_EXCLUDED_DOMAINS }
    });
    rules.push({
      id: 3,
      priority: 1,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [{ header: 'Sec-CH-UA-Platform-Version', operation: 'set', value: '"' + version + '"' }]
      },
      condition: { urlFilter: '*', resourceTypes: RESOURCE_TYPES, excludedRequestDomains: CH_EXCLUDED_DOMAINS }
    });
  }
  return rules;
}

async function syncHeaderRules(eff) {
  const addRules = eff.enabled ? buildHeaderRules(eff) : [];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: HEADER_RULE_IDS,
    addRules
  });
}

async function syncMainScript(eff) {
  if (!eff.enabled) {
    try { await chrome.scripting.unregisterContentScripts({ ids: [MAIN_SCRIPT_ID] }); } catch (_) { /* 尚未注册 */ }
    return;
  }
  const spec = {
    id: MAIN_SCRIPT_ID,
    matches: ['<all_urls>'],
    excludeMatches: EXCLUDED_VERIFICATION_FRAMES,
    js: ['src/presets/' + eff.presetId + '.js', 'src/page.js'],
    runAt: 'document_start',
    world: 'MAIN',
    allFrames: true,
    matchOriginAsFallback: true,
    persistAcrossSessions: true
  };
  // 注意：unregister 后立刻 register 在 Chromium 里可能被静默丢弃，因此优先用 update。
  let updated = false;
  try {
    await chrome.scripting.updateContentScripts([spec]);
    updated = true;
  } catch (_) { /* 尚未注册 */ }
  if (!updated) {
    try {
      await chrome.scripting.registerContentScripts([spec]);
    } catch (e) {
      // 极少数情况下并发的 register 冲突，稍后重试一次
      await new Promise((r) => setTimeout(r, 120));
      await chrome.scripting.registerContentScripts([spec]);
    }
  }
}

async function syncBadge(eff) {
  try {
    const lang = uiLang(eff);
    const preset = __FF_getPreset(eff.presetId);
    const name = lang === 'en' ? (preset.nameEn || eff.name) : eff.name;
    const fpTag = eff.randomized && eff.fingerprintId ? ' · #' + eff.fingerprintId : '';
    await chrome.action.setBadgeBackgroundColor({ color: eff.enabled ? '#16a34a' : '#9ca3af' });
    await chrome.action.setBadgeText({ text: eff.enabled ? 'ON' : '' });
    await chrome.action.setTitle({
      title: eff.enabled
        ? (lang === 'en'
          ? 'FakeFinger enabled · ' + eff.flag + ' ' + name + ' · ' + eff.timezone + fpTag
          : 'FakeFinger 已启用 · ' + eff.flag + ' ' + name + ' · ' + eff.timezone + fpTag)
        : (lang === 'en' ? 'FakeFinger disabled' : 'FakeFinger 已停用')
    });
  } catch (_) { /* ignore */ }
}

let chain = Promise.resolve();
function syncAll() {
  chain = chain.then(async () => {
    const settings = await getSettings();
    const eff = __FF_effective(settings);
    try { await syncHeaderRules(eff); } catch (e) { console.warn('[FakeFinger] DNR 规则更新失败:', e && e.message); }
    try { await syncMainScript(eff); } catch (e) { console.warn('[FakeFinger] 主脚本注册失败:', e && e.message); }
    await syncBadge(eff);
  }).catch((e) => console.warn('[FakeFinger] sync 失败:', e && e.message));
  return chain;
}

chrome.runtime.onInstalled.addListener(async () => {
  try { await ensureDefaults(); } catch (_) { /* ignore */ }
  syncAll();
});
chrome.runtime.onStartup.addListener(() => { syncAll(); });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.enabled || changes.presetId || changes.overrides || changes.profile || changes.lang) syncAll();
});
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg && msg.type === 'FF_SYNC') {
    syncAll().then(() => sendResponse({ ok: true })).catch(() => sendResponse({ ok: false }));
    return true;
  }
  return false;
});

// Service Worker 被唤醒时也确保一次同步（例如开发模式重新加载扩展后）
syncAll();