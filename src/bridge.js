/*
 * FakeFinger — 独立世界桥接脚本 (ISOLATED world, document_start, all frames)
 * 仅在用户设置了「自定义微调」或「随机指纹」时，把 overrides / profile 异步送达 MAIN world 的 page.js。
 * 使用预设默认值时不会发出任何消息，避免给页面留下额外痕迹。
 */
(function () {
  'use strict';
  var api = typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  if (!api) return;
  api.get(['enabled', 'overrides', 'profile']).then(function (st) {
    if (!st || st.enabled === false) return;
    var ov = st.overrides;
    var hasOv = false;
    if (ov && typeof ov === 'object') {
      hasOv = Object.keys(ov).some(function (k) {
        return ov[k] !== undefined && ov[k] !== null && ov[k] !== '' && !(Array.isArray(ov[k]) && ov[k].length === 0);
      });
    }
    var prof = (st.profile && typeof st.profile === 'object') ? st.profile : null;
    if (!hasOv && !prof) return;
    try {
      window.postMessage({ __ff_type: 'FF_OVERRIDES', overrides: hasOv ? ov : {}, profile: prof }, '*');
    } catch (_) { /* ignore */ }
  }).catch(function () { /* ignore */ });
})();