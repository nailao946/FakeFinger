/*
 * FakeFinger — MAIN world runtime
 * 由 background 通过 chrome.scripting.registerContentScripts 注册：
 *   js: ["src/presets/<id>.js", "src/page.js"], world: "MAIN", runAt: "document_start"
 * 预设文件会同步写入 globalThis.__FF_BOOT__，因此本脚本在页面任何脚本之前就以正确配置运行。
 */
(function () {
  'use strict';

  const boot = globalThis.__FF_BOOT__;
  if (!boot || typeof boot !== 'object') return;
  try { delete globalThis.__FF_BOOT__; } catch (_) { /* ignore */ }

  const state = {
    timezone: typeof boot.timezone === 'string' ? boot.timezone : 'UTC',
    locale: typeof boot.locale === 'string' ? boot.locale : 'en-US',
    languages: Array.isArray(boot.languages) && boot.languages.length ? boot.languages.slice() : ['en-US', 'en'],
    fontsMode: typeof boot.fontsMode === 'string' ? boot.fontsMode : 'latin',
    osStyle: typeof boot.osStyle === 'string' ? boot.osStyle : 'macos',
    seed: '',
    seedHash: 0,
    hardwareConcurrency: 0,
    screen: null,
    webgl: null
  };

  /* ======================================================================
   * 0. 基础引用 & 反检测工具
   * ==================================================================== */
  const NativeDate = Date;
  const NativeIntl = Intl;
  const NativeDateTimeFormat = Intl.DateTimeFormat;
  const origGetTime = NativeDate.prototype.getTime;
  const origSetTime = NativeDate.prototype.setTime;
  const origDateParse = NativeDate.parse;
  const origUA = navigator.userAgent;
  const origPlatform = navigator.platform;
  const origAppVersion = navigator.appVersion;

  const fnToString = Function.prototype.toString;
  const spoofedSources = new WeakMap();
  // 用对象方法简写生成不可构造的函数，避免被 `'prototype' in fn` 之类的完整性检查识破
  const fakeToString = {
    toString() {
      const s = spoofedSources.get(this);
      return s !== undefined ? s : fnToString.call(this);
    }
  }.toString;
  spoofedSources.set(fakeToString, 'function toString() { [native code] }');
  Object.defineProperty(Function.prototype, 'toString', {
    value: fakeToString, writable: true, enumerable: false, configurable: true
  });

  // 包装成原生方法的样子：不可 new、name/length 与原生一致、hasOwnProperty('prototype') === false
  function nativeFn(name, fn, arity) {
    const holder = {
      [name](...args) {
        return fn.apply(this, args);
      }
    };
    const method = holder[name];
    try {
      Object.defineProperty(method, 'name', { value: name, configurable: true });
      if (typeof arity === 'number') {
        Object.defineProperty(method, 'length', { value: arity, configurable: true });
      }
    } catch (_) { /* ignore */ }
    spoofedSources.set(method, 'function ' + name + '() { [native code] }');
    return method;
  }
  // 原生 getter 的样子：不可 new、name 为 "get xxx"、length 为 0、无 prototype 属性
  // 注意必须用对象字面量的 getter 语法：写成 `get: function(){}` 会得到一个带 prototype 的普通函数
  function nativeGetter(name, fn) {
    const holder = {
      get [name]() { return fn.call(this); }
    };
    const getter = Object.getOwnPropertyDescriptor(holder, name).get;
    try { Object.defineProperty(getter, 'name', { value: 'get ' + name, configurable: true }); } catch (_) { /* ignore */ }
    spoofedSources.set(getter, 'function get ' + name + '() { [native code] }');
    return getter;
  }
  function replaceGetter(obj, prop, getterFn) {
    const d = Object.getOwnPropertyDescriptor(obj, prop);
    if (!d || !d.configurable) return false;
    Object.defineProperty(obj, prop, {
      get: getterFn,
      set: d.set,
      enumerable: d.enumerable,
      configurable: true
    });
    return true;
  }

  /* ======================================================================
   * 1. navigator.language / languages
   * ==================================================================== */
  // 关键：替换 getter 后仍必须保留原生 brand check（用错误的 this 调用要抛 TypeError: Illegal invocation），
  // 且 navigator.languages 每次返回同一个冻结数组——Turnstile 的完整性检查会据此发现伪造 getter，
  // 缺了 brand check 会直接报 600010「前端异常」。
  const origLangGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'language').get;
  const origLangsGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'languages').get;
  let frozenLangsCache = null;
  let frozenLangsSource = null;
  function frozenLanguages() {
    if (!frozenLangsCache || frozenLangsSource !== state.languages) {
      frozenLangsCache = Object.freeze(state.languages.slice());
      frozenLangsSource = state.languages;
    }
    return frozenLangsCache;
  }
  replaceGetter(Navigator.prototype, 'language', nativeGetter('language', function () {
    origLangGetter.call(this); // 原生 brand check
    return state.languages[0];
  }));
  replaceGetter(Navigator.prototype, 'languages', nativeGetter('languages', function () {
    origLangsGetter.call(this); // 原生 brand check
    return frozenLanguages();
  }));

  /* ======================================================================
   * 2. 系统风格（UA / platform / Client Hints JS 侧）与 emoji 风格联动
   *    ippure claude 页的「Emoji 渲染风格」由 UA + platform 推断：
   *    windows -> Microsoft / macos -> Apple / linux -> Linux/Other。
   *    预设默认 osStyle = macos（Apple style，已是 ippure 的最低分 2 分），
   *    同时字体模块会隐藏非目标系统的 Emoji 字体名。
   * ==================================================================== */
  function currentUserAgent() {
    if (state.osStyle === 'macos') {
      return origUA
        .replace(/\([^)]*\)/, '(Macintosh; Intel Mac OS X 10_15_7)')
        .replace(/HeadlessChrome/g, 'Chrome');
    }
    if (state.osStyle === 'linux') {
      return origUA
        .replace(/\([^)]*\)/, '(X11; Linux x86_64)')
        .replace(/HeadlessChrome/g, 'Chrome');
    }
    return origUA;
  }
  function currentPlatform() {
    if (state.osStyle === 'macos') return 'MacIntel';
    if (state.osStyle === 'linux') return 'Linux x86_64';
    return origPlatform;
  }
  function currentAppVersion() {
    if (state.osStyle === 'windows') return origAppVersion;
    return '5.0 ' + currentUserAgent().replace(/^Mozilla\/5\.0 /, '');
  }

  const origUserAgentGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'userAgent').get;
  const origPlatformGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'platform').get;
  const origAppVersionGetter = Object.getOwnPropertyDescriptor(Navigator.prototype, 'appVersion').get;
  replaceGetter(Navigator.prototype, 'userAgent', nativeGetter('userAgent', function () {
    origUserAgentGetter.call(this); // 原生 brand check
    return currentUserAgent();
  }));
  replaceGetter(Navigator.prototype, 'platform', nativeGetter('platform', function () {
    origPlatformGetter.call(this);
    return currentPlatform();
  }));
  replaceGetter(Navigator.prototype, 'appVersion', nativeGetter('appVersion', function () {
    origAppVersionGetter.call(this);
    return currentAppVersion();
  }));

  if (typeof navigator.userAgentData === 'object' && navigator.userAgentData) {
    try {
      const UADProto = Object.getPrototypeOf(navigator.userAgentData);
      const uadPlatformDesc = Object.getOwnPropertyDescriptor(UADProto, 'platform');
      const uadLanguagesDesc = Object.getOwnPropertyDescriptor(UADProto, 'languages');
      if (uadPlatformDesc && uadPlatformDesc.get) {
        replaceGetter(UADProto, 'platform', nativeGetter('platform', function () {
          uadPlatformDesc.get.call(this); // 原生 brand check
          if (state.osStyle === 'macos') return 'macOS';
          if (state.osStyle === 'linux') return 'Linux';
          return 'Windows';
        }));
      }
      if (uadLanguagesDesc && uadLanguagesDesc.get) {
        replaceGetter(UADProto, 'languages', nativeGetter('languages', function () {
          uadLanguagesDesc.get.call(this);
          return frozenLanguages();
        }));
      }
      const origGEHV = UADProto.getHighEntropyValues;
      if (typeof origGEHV === 'function') {
        UADProto.getHighEntropyValues = nativeFn('getHighEntropyValues', function (hints) {
          return origGEHV.call(this, hints).then(function (v) {
            if (state.osStyle === 'macos') {
              v.platform = 'macOS';
              v.platformVersion = '14.5.0';
              v.architecture = 'x86';
              v.bitness = '64';
            } else if (state.osStyle === 'linux') {
              v.platform = 'Linux';
              v.platformVersion = '6.5.0';
              v.architecture = 'x86';
              v.bitness = '64';
            }
            return v;
          });
        }, origGEHV.length);
      }
    } catch (_) { /* ignore */ }
  }

  /* ======================================================================
   * 2.5 随机指纹：屏幕 / CPU 核数 / WebGL / Canvas 噪声
   *     只有点击 popup 的「随机指纹」并生成 profile 后才生效；
   *     同一 profile 内所有结果稳定一致，重新随机后整体换新。
   * ==================================================================== */
  // 屏幕分辨率 / 色深
  try {
    if (typeof Screen === 'function') {
      const sProto = Screen.prototype;
      const screenProps = ['width', 'height', 'availWidth', 'availHeight', 'colorDepth', 'pixelDepth'];
      for (let i = 0; i < screenProps.length; i++) {
        const prop = screenProps[i];
        const desc = Object.getOwnPropertyDescriptor(sProto, prop);
        if (!desc || !desc.get) continue;
        replaceGetter(sProto, prop, nativeGetter(prop, function () {
          const real = desc.get.call(this); // 原生 brand check
          const s = state.screen;
          if (!s) return real;
          if (prop === 'colorDepth' || prop === 'pixelDepth') return s.colorDepth || real;
          return s[prop] || real;
        }));
      }
    }
  } catch (_) { /* ignore */ }

  // CPU 逻辑核心数
  try {
    const hcDesc = Object.getOwnPropertyDescriptor(Navigator.prototype, 'hardwareConcurrency');
    if (hcDesc && hcDesc.get) {
      replaceGetter(Navigator.prototype, 'hardwareConcurrency', nativeGetter('hardwareConcurrency', function () {
        const real = hcDesc.get.call(this); // 原生 brand check
        return state.hardwareConcurrency || real;
      }));
    }
  } catch (_) { /* ignore */ }

  // WebGL 厂商 / 渲染器（UNMASKED_VENDOR_WEBGL / UNMASKED_RENDERER_WEBGL）
  try {
    const UNMASKED_VENDOR = 37445;
    const UNMASKED_RENDERER = 37446;
    const glProtos = [];
    if (typeof WebGLRenderingContext !== 'undefined') glProtos.push(WebGLRenderingContext.prototype);
    if (typeof WebGL2RenderingContext !== 'undefined' && WebGL2RenderingContext.prototype !== WebGLRenderingContext.prototype) glProtos.push(WebGL2RenderingContext.prototype);
    for (let i = 0; i < glProtos.length; i++) {
      const proto = glProtos[i];
      let owner = proto;
      let desc = null;
      while (owner && !(desc = Object.getOwnPropertyDescriptor(owner, 'getParameter'))) owner = Object.getPrototypeOf(owner);
      if (!desc || typeof desc.value !== 'function') continue;
      const orig = desc.value;
      const wrapped = nativeFn('getParameter', function getParameter(pname) {
        const real = orig.call(this, pname); // 原生 brand check
        if (state.webgl) {
          if (pname === UNMASKED_VENDOR) return state.webgl.vendor;
          if (pname === UNMASKED_RENDERER) return state.webgl.renderer;
        }
        return real;
      }, orig.length);
      Object.defineProperty(proto, 'getParameter', { value: wrapped, writable: true, enumerable: desc.enumerable, configurable: true });
    }
  } catch (_) { /* ignore */ }

  // Canvas 噪声：对 getImageData / toDataURL / toBlob 的结果按 seed 做小幅、确定性的像素扰动
  // （只改 RGB 的 ±1，不改 alpha；同一 seed 下多次读取结果一致，FingerprintJS 的稳定性检查可通过）
  const NativeCanvas = (typeof HTMLCanvasElement === 'function') ? HTMLCanvasElement : null;
  const origToDataURL = NativeCanvas ? NativeCanvas.prototype.toDataURL : null;
  const origToBlob = NativeCanvas ? NativeCanvas.prototype.toBlob : null;
  const ctx2dProto = (typeof CanvasRenderingContext2D === 'function') ? CanvasRenderingContext2D.prototype : null;
  const origGetImageData2D = ctx2dProto ? ctx2dProto.getImageData : null;
  const origPutImageData2D = ctx2dProto ? ctx2dProto.putImageData : null;

  function mix32(n) {
    n = n >>> 0;
    n ^= n >>> 16; n = Math.imul(n, 0x7feb352d);
    n ^= n >>> 15; n = Math.imul(n, 0x846ca68b);
    n ^= n >>> 16;
    return n >>> 0;
  }
  function hashSeedStr(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return mix32(h);
  }
  function perturbPixels(data, sx, sy, w, h) {
    if (!data || !data.length || !state.seedHash) return;
    const total = w * h;
    if (total <= 0) return;
    const count = Math.min(40, total);
    for (let i = 0; i < count; i++) {
      let n = state.seedHash ^
        Math.imul(i + 1, 0x9e3779b1) ^
        Math.imul(sx + 1, 0x85ebca6b) ^
        Math.imul(sy + 1, 0xc2b2ae35) ^
        Math.imul(w, 0x27d4eb2f) ^
        Math.imul(h, 0x165667b1);
      n = mix32(n);
      const idx = (n % total) * 4;
      if (idx + 2 >= data.length) continue;
      const ch = (n >>> 8) % 3;
      const delta = ((n >>> 12) & 1) ? 1 : -1;
      let v = data[idx + ch] + delta;
      if (v < 0) v = 255; else if (v > 255) v = 0;
      data[idx + ch] = v;
    }
  }
  function noisyCanvasCopy(canvas) {
    if (!NativeCanvas || !origGetImageData2D || !origPutImageData2D) return null;
    const w = canvas.width, h = canvas.height;
    if (!w || !h || w * h > 1048576) return null; // 过大画布不复制，避免性能问题
    const copy = document.createElement('canvas');
    copy.width = w; copy.height = h;
    const ctx = copy.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0);
    const img = origGetImageData2D.call(ctx, 0, 0, w, h);
    perturbPixels(img.data, 0, 0, w, h);
    origPutImageData2D.call(ctx, img, 0, 0);
    return copy;
  }
  try {
    if (NativeCanvas && origToDataURL) {
      NativeCanvas.prototype.toDataURL = nativeFn('toDataURL', function toDataURL() {
        const args = arguments;
        const out = origToDataURL.apply(this, args);
        if (!state.seedHash) return out;
        try {
          const copy = noisyCanvasCopy(this);
          if (copy) return origToDataURL.apply(copy, args);
        } catch (_) { /* ignore */ }
        return out;
      }, origToDataURL.length);
    }
    if (NativeCanvas && origToBlob) {
      NativeCanvas.prototype.toBlob = nativeFn('toBlob', function toBlob(callback, type, quality) {
        if (!state.seedHash) return origToBlob.apply(this, arguments);
        try {
          const copy = noisyCanvasCopy(this);
          if (copy) return origToBlob.apply(copy, arguments);
        } catch (_) { /* ignore */ }
        return origToBlob.apply(this, arguments);
      }, origToBlob.length);
    }
    if (ctx2dProto && origGetImageData2D) {
      ctx2dProto.getImageData = nativeFn('getImageData', function getImageData(sx, sy, sw, sh) {
        const out = origGetImageData2D.apply(this, arguments);
        if (state.seedHash) {
          try { perturbPixels(out.data, sx | 0, sy | 0, sw | 0, sh | 0); } catch (_) { /* ignore */ }
        }
        return out;
      }, origGetImageData2D.length);
    }
  } catch (_) { /* ignore */ }

  /* ======================================================================
   * 3. 时区 & Intl 区域设置
   * ==================================================================== */
  const partsFormatterCache = new Map();
  let partsMemo = { t: NaN, tz: '', p: null };
  const WEEK_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const WEEK_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function getPartsFormatter(tz) {
    let f = partsFormatterCache.get(tz);
    if (!f) {
      f = new NativeDateTimeFormat('en-US', {
        timeZone: tz,
        hourCycle: 'h23',
        era: 'short',
        weekday: 'short',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      });
      partsFormatterCache.set(tz, f);
    }
    return f;
  }

  function zonedParts(ms, tz) {
    if (ms === partsMemo.t && tz === partsMemo.tz) return partsMemo.p;
    const list = getPartsFormatter(tz).formatToParts(new NativeDate(ms));
    const out = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0, ms: 0, wd: 0 };
    let bc = false;
    for (let i = 0; i < list.length; i++) {
      const part = list[i];
      switch (part.type) {
        case 'year': out.y = parseInt(part.value, 10); break;
        case 'month': out.mo = parseInt(part.value, 10); break;
        case 'day': out.d = parseInt(part.value, 10); break;
        case 'hour': out.h = parseInt(part.value, 10); break;
        case 'minute': out.mi = parseInt(part.value, 10); break;
        case 'second': out.s = parseInt(part.value, 10); break;
        case 'weekday': out.wd = WEEK_INDEX[part.value] !== undefined ? WEEK_INDEX[part.value] : 0; break;
        case 'era': if (/^[Bb]/.test(part.value)) bc = true; break;
      }
    }
    if (bc) out.y = 1 - out.y;
    out.ms = ((ms % 1000) + 1000) % 1000;
    partsMemo = { t: ms, tz: tz, p: out };
    return out;
  }

  // 以「目标时区的墙上时间」拼出 UTC 毫秒（各字段允许溢出，和 Date 语义一致）
  function makeUtcMs(y, monthIndex, day, h, mi, s, ms) {
    const d = new NativeDate(0);
    d.setUTCFullYear(y, monthIndex, day);
    d.setUTCHours(h, mi, s, ms);
    return d.getTime();
  }

  function offsetAt(ms, tz) {
    const p = zonedParts(ms, tz);
    return Math.round((makeUtcMs(p.y, p.mo - 1, p.d, p.h, p.mi, p.s, p.ms) - ms) / 60000);
  }

  // L: 目标时区墙上时间被当成 UTC 的毫秒值 -> 真实 UTC 毫秒
  function localWallToUtc(L, tz) {
    if (Number.isNaN(L)) return NaN;
    let t = L - offsetAt(L, tz) * 60000;
    for (let i = 0; i < 2; i++) {
      const off = offsetAt(t, tz);
      const nt = L - off * 60000;
      if (nt === t) break;
      t = nt;
    }
    return t;
  }

  function dateArgsToUtc(y, monthIndex, day, h, mi, s, ms, tz) {
    const L = makeUtcMs(y, monthIndex, day, h, mi, s, ms);
    if (Number.isNaN(L)) return NaN;
    return localWallToUtc(L, tz);
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  const tzNameCache = new Map();
  function tzLongName(ms, tz, locale) {
    const key = tz + '|' + locale + '|' + Math.floor(ms / 3600000);
    if (tzNameCache.has(key)) return tzNameCache.get(key);
    let name = '';
    try {
      const parts = new NativeDateTimeFormat(locale, { timeZone: tz, timeZoneName: 'long' }).formatToParts(new NativeDate(ms));
      for (let i = 0; i < parts.length; i++) {
        if (parts[i].type === 'timeZoneName') { name = parts[i].value; break; }
      }
    } catch (_) { /* ignore */ }
    tzNameCache.set(key, name);
    return name;
  }

  /* ---------- 3.1 Date.prototype ---------- */
  const dateProto = NativeDate.prototype;

  dateProto.getTimezoneOffset = nativeFn('getTimezoneOffset', function getTimezoneOffset() {
    const t = origGetTime.call(this);
    if (Number.isNaN(t)) return NaN;
    return -offsetAt(t, state.timezone);
  }, 0);

  function definePartsGetter(name, pick) {
    dateProto[name] = nativeFn(name, function () {
      const t = origGetTime.call(this);
      if (Number.isNaN(t)) return NaN;
      return pick(zonedParts(t, state.timezone));
    }, 0);
  }
  definePartsGetter('getFullYear', function (p) { return p.y; });
  definePartsGetter('getMonth', function (p) { return p.mo - 1; });
  definePartsGetter('getDate', function (p) { return p.d; });
  definePartsGetter('getDay', function (p) { return p.wd; });
  definePartsGetter('getHours', function (p) { return p.h; });
  definePartsGetter('getMinutes', function (p) { return p.mi; });
  definePartsGetter('getSeconds', function (p) { return p.s; });
  definePartsGetter('getYear', function (p) { return p.y - 1900; });

  dateProto.toString = nativeFn('toString', function toString() {
    const t = origGetTime.call(this);
    if (Number.isNaN(t)) return 'Invalid Date';
    const p = zonedParts(t, state.timezone);
    const off = offsetAt(t, state.timezone);
    const abs = Math.abs(off);
    const sign = off >= 0 ? '+' : '-';
    const zone = sign + pad2(Math.floor(abs / 60)) + pad2(abs % 60);
    const name = tzLongName(t, state.timezone, state.locale);
    return WEEK_SHORT[p.wd] + ' ' + MONTH_SHORT[p.mo - 1] + ' ' + pad2(p.d) + ' ' + p.y +
      ' ' + pad2(p.h) + ':' + pad2(p.mi) + ':' + pad2(p.s) + ' GMT' + zone + (name ? ' (' + name + ')' : '');
  }, 0);

  dateProto.toDateString = nativeFn('toDateString', function toDateString() {
    const t = origGetTime.call(this);
    if (Number.isNaN(t)) return 'Invalid Date';
    const p = zonedParts(t, state.timezone);
    return WEEK_SHORT[p.wd] + ' ' + MONTH_SHORT[p.mo - 1] + ' ' + pad2(p.d) + ' ' + p.y;
  }, 0);

  dateProto.toTimeString = nativeFn('toTimeString', function toTimeString() {
    const t = origGetTime.call(this);
    if (Number.isNaN(t)) return 'Invalid Date';
    const p = zonedParts(t, state.timezone);
    const off = offsetAt(t, state.timezone);
    const abs = Math.abs(off);
    const sign = off >= 0 ? '+' : '-';
    const zone = sign + pad2(Math.floor(abs / 60)) + pad2(abs % 60);
    const name = tzLongName(t, state.timezone, state.locale);
    return pad2(p.h) + ':' + pad2(p.mi) + ':' + pad2(p.s) + ' GMT' + zone + (name ? ' (' + name + ')' : '');
  }, 0);

  const DATE_LOCALE_DEFAULTS = {
    toLocaleString: { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' },
    toLocaleDateString: { year: 'numeric', month: 'numeric', day: 'numeric' },
    toLocaleTimeString: { hour: 'numeric', minute: 'numeric', second: 'numeric' }
  };
  function patchDateLocale(name) {
    const orig = dateProto[name];
    const wrapper = nativeFn(name, function (locales, options) {
      let loc = locales === undefined ? state.locale : locales;
      let opts;
      if (options === undefined) {
        opts = Object.assign({ timeZone: state.timezone }, DATE_LOCALE_DEFAULTS[name]);
      } else if (options !== null && typeof options === 'object') {
        opts = Object.assign({}, options);
        if (opts.timeZone === undefined) opts.timeZone = state.timezone;
      } else {
        return orig.call(this, loc, options);
      }
      return orig.call(this, loc, opts);
    }, orig.length);
    dateProto[name] = wrapper;
  }
  patchDateLocale('toLocaleString');
  patchDateLocale('toLocaleDateString');
  patchDateLocale('toLocaleTimeString');

  /* ---------- 3.2 Date 本地时间 setter ---------- */
  function toIntArg(v) {
    const n = Number(v);
    return n !== n ? NaN : (n < 0 ? Math.ceil(n) : Math.floor(n));
  }
  function readLocal(dateObj) {
    const t = origGetTime.call(dateObj);
    if (Number.isNaN(t)) return null;
    const p = zonedParts(t, state.timezone);
    return { y: p.y, mo: p.mo - 1, d: p.d, h: p.h, mi: p.mi, s: p.s, ms: p.ms };
  }
  function defineLocalSetter(name, maxArgs, mutate) {
    const wrapper = nativeFn(name, function () {
      const cur = readLocal(this);
      if (!cur) return NaN;
      const n = Math.min(arguments.length, maxArgs);
      const args = [];
      for (let i = 0; i < n; i++) {
        const v = toIntArg(arguments[i]);
        if (v !== v) { origSetTime.call(this, NaN); return NaN; }
        args.push(v);
      }
      const next = mutate(cur, args);
      const L = makeUtcMs(next.y, next.mo, next.d, next.h, next.mi, next.s, next.ms);
      const t = localWallToUtc(L, state.timezone);
      origSetTime.call(this, t);
      return t;
    }, maxArgs);
    dateProto[name] = wrapper;
  }
  defineLocalSetter('setMilliseconds', 1, function (c, a) { c.ms = a[0]; return c; });
  defineLocalSetter('setSeconds', 2, function (c, a) {
    c.s = a[0]; if (a.length > 1) c.ms = a[1]; return c;
  });
  defineLocalSetter('setMinutes', 3, function (c, a) {
    c.mi = a[0]; if (a.length > 1) c.s = a[1]; if (a.length > 2) c.ms = a[2]; return c;
  });
  defineLocalSetter('setHours', 4, function (c, a) {
    c.h = a[0]; if (a.length > 1) c.mi = a[1]; if (a.length > 2) c.s = a[2]; if (a.length > 3) c.ms = a[3]; return c;
  });
  defineLocalSetter('setDate', 1, function (c, a) { c.d = a[0]; return c; });
  defineLocalSetter('setMonth', 2, function (c, a) {
    c.mo = a[0]; if (a.length > 1) c.d = a[1]; return c;
  });
  defineLocalSetter('setFullYear', 3, function (c, a) {
    c.y = a[0]; if (a.length > 1) c.mo = a[1]; if (a.length > 2) c.d = a[2]; return c;
  });
  defineLocalSetter('setYear', 1, function (c, a) {
    let y = a[0]; if (y >= 0 && y <= 99) y += 1900; c.y = y; return c;
  });

  /* ---------- 3.3 Date.parse & Date 构造函数 ---------- */
  const ISO_NO_TZ = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?$/;
  function parseDateStringLocal(str) {
    const m = ISO_NO_TZ.exec(str);
    if (!m) return null;
    const y = +m[1], mo = +m[2], d = +m[3], h = +m[4], mi = +m[5], s = m[6] ? +m[6] : 0;
    const ms = m[7] ? +((m[7] + '00').slice(0, 3)) : 0;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || s > 59) return null;
    return dateArgsToUtc(y, mo - 1, d, h, mi, s, ms, state.timezone);
  }
  const patchedDateParse = function parse(str) {
    if (typeof str === 'string') {
      const v = parseDateStringLocal(str);
      if (v !== null) return v;
    }
    return origDateParse.call(NativeDate, str);
  };
  spoofedSources.set(patchedDateParse, 'function parse() { [native code] }');
  NativeDate.parse = patchedDateParse;

  const DateProxy = new Proxy(NativeDate, {
    construct: function (target, args, newTarget) {
      const n = args.length;
      if (n === 0) return Reflect.construct(target, [], newTarget);
      if (n === 1) {
        const a = args[0];
        if (typeof a === 'string') {
          const v = parseDateStringLocal(a);
          if (v !== null) return Reflect.construct(target, [v], newTarget);
        }
        return Reflect.construct(target, [a], newTarget);
      }
      const nums = [];
      for (let i = 0; i < n && i < 7; i++) {
        const v = toIntArg(args[i]);
        if (v !== v) return Reflect.construct(target, [NaN], newTarget);
        nums.push(v);
      }
      let y = nums[0], mo = nums[1];
      const d = nums.length > 2 ? nums[2] : 1;
      const h = nums.length > 3 ? nums[3] : 0;
      const mi = nums.length > 4 ? nums[4] : 0;
      const s = nums.length > 5 ? nums[5] : 0;
      const ms = nums.length > 6 ? nums[6] : 0;
      if (y >= 0 && y <= 99) y += 1900;
      const t = dateArgsToUtc(y, mo, d, h, mi, s, ms, state.timezone);
      return Reflect.construct(target, [t], newTarget);
    },
    apply: function () {
      return dateProto.toString.call(new NativeDate(NativeDate.now()));
    }
  });
  spoofedSources.set(DateProxy, 'function Date() { [native code] }');
  try {
    Object.defineProperty(dateProto, 'constructor', { value: DateProxy, writable: true, configurable: true, enumerable: false });
  } catch (_) { /* ignore */ }
  Object.defineProperty(globalThis, 'Date', { value: DateProxy, writable: true, configurable: true, enumerable: false });

  /* ---------- 3.4 Intl.DateTimeFormat & 其它 Intl 构造函数 ---------- */
  function normalizeDateTimeArgs(args) {
    const a = Array.prototype.slice.call(args);
    const rawOptions = a[1];
    if (rawOptions === null) return a; // 交给原生抛错
    let locales = a[0];
    if (locales === undefined) locales = state.locale;
    let opts;
    if (rawOptions === undefined) opts = {};
    else if (typeof rawOptions === 'object') opts = Object.assign({}, rawOptions);
    else return a; // 非对象选项交给原生处理
    if (opts.timeZone === undefined) opts.timeZone = state.timezone;
    a[0] = locales;
    a[1] = opts;
    return a;
  }

  function wrapIntlConstructor(name, normalize) {
    const Orig = NativeIntl[name];
    if (typeof Orig !== 'function') return null;
    const proxy = new Proxy(Orig, {
      construct: function (target, args, newTarget) {
        try { return Reflect.construct(target, normalize(args), newTarget); }
        catch (e) { return Reflect.construct(target, args, newTarget); }
      },
      apply: function (target, thisArg, args) {
        try { return Reflect.construct(target, normalize(args), target); }
        catch (e) { return Reflect.construct(target, args, target); }
      }
    });
    spoofedSources.set(proxy, 'function ' + name + '() { [native code] }');
    try {
      Object.defineProperty(Orig.prototype, 'constructor', { value: proxy, writable: true, configurable: true, enumerable: false });
    } catch (_) { /* ignore */ }
    Object.defineProperty(NativeIntl, name, { value: proxy, writable: true, configurable: true, enumerable: false });
    return proxy;
  }

  try {
    wrapIntlConstructor('DateTimeFormat', normalizeDateTimeArgs);
    const otherCtors = ['NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter', 'DurationFormat'];
    for (let i = 0; i < otherCtors.length; i++) {
      const ctorName = otherCtors[i];
      wrapIntlConstructor(ctorName, function (args) {
        const a = Array.prototype.slice.call(args);
        if (a[0] === undefined) a[0] = state.locale;
        return a;
      });
    }
  } catch (_) { /* ignore */ }

  /* ---------- 3.5 Number / BigInt / String / Array 的默认 locale ---------- */
  function patchLocaleMethod(proto, name) {
    if (!proto || typeof proto[name] !== 'function') return;
    const orig = proto[name];
    const wrapper = nativeFn(name, function (locales) {
      const rest = Array.prototype.slice.call(arguments, 1);
      if (locales === undefined) locales = state.locale;
      return orig.apply(this, [locales].concat(rest));
    }, orig.length);
    proto[name] = wrapper;
  }
  patchLocaleMethod(Number.prototype, 'toLocaleString');
  if (typeof BigInt !== 'undefined') patchLocaleMethod(BigInt.prototype, 'toLocaleString');
  patchLocaleMethod(String.prototype, 'localeCompare');
  patchLocaleMethod(String.prototype, 'toLocaleLowerCase');
  patchLocaleMethod(String.prototype, 'toLocaleUpperCase');
  patchLocaleMethod(Array.prototype, 'toLocaleString');

  /* ======================================================================
   * 4. 中文字体隐藏（FontFace + unicode-range 影子字体，同时覆盖 DOM 与 Canvas）
   * ==================================================================== */
  const FONT_GROUPS = {
    chinese: [
      'SimSun', 'NSimSun', 'SimSun-ExtB', 'SimHei', 'Microsoft YaHei', 'Microsoft YaHei UI',
      'Microsoft YaHei Light', 'Microsoft YaHei UI Light', 'KaiTi', 'FangSong', 'DengXian', 'DengXian Light',
      'MingLiU', 'MingLiU_HKSCS', 'MingLiU-ExtB', 'MingLiU_HKSCS-ExtB', 'PMingLiU', 'PMingLiU-ExtB',
      'Microsoft JhengHei', 'Microsoft JhengHei UI', 'Microsoft JhengHei Light', 'DFKai-SB',
      'STHeiti', 'STSong', 'STKaiti', 'STFangsong', 'STZhongsong', 'STXihei', 'STXinwei', 'STXingkai',
      'STLiti', 'STHupo', 'STCaiyun', 'YouYuan', 'LiSu', 'FZShuTi', 'FZYaoTi', 'FZCuHeiSongS-B-GB',
      'PingFang SC', 'PingFang TC', 'PingFang HK', 'Hiragino Sans GB', 'Songti SC', 'Songti TC',
      'Heiti SC', 'Heiti TC', 'Kaiti SC', 'Kaiti TC', 'Yuanti SC', 'Yuanti TC', 'Lantinghei SC', 'Lantinghei TC',
      'Source Han Sans CN', 'Source Han Sans SC', 'Source Han Sans TC', 'Source Han Sans HK',
      'Source Han Serif CN', 'Source Han Serif SC', 'Source Han Serif TC', 'Source Han Serif HK',
      'Noto Sans CJK SC', 'Noto Serif CJK SC', 'Noto Sans CJK TC', 'Noto Serif CJK TC', 'Noto Sans CJK HK', 'Noto Serif CJK HK',
      'Noto Sans SC', 'Noto Serif SC', 'Noto Sans TC', 'Noto Serif TC',
      'WenQuanYi Micro Hei', 'WenQuanYi Zen Hei', 'HarmonyOS Sans SC', 'HarmonyOS Sans',
      'Alibaba PuHuiTi', 'Alibaba PuHuiTi 2.0', 'Alibaba PuHuiTi 3.0', 'MiSans', 'OPPO Sans', 'vivo Sans',
      'HONOR Sans', 'Smiley Sans', 'LXGW WenKai', 'HYQiHei', 'FZLanTingHei', 'Lantinghei',
      '微软雅黑', '微软雅黑 Light', '等线', '等线 Light', '仿宋', '黑体', '宋体', '新宋体', '楷体',
      '华文细黑', '华文中宋', '华文楷体', '华文仿宋', '华文黑体', '华文琥珀', '华文新魏', '华文行楷', '华文隶书', '华文彩云',
      '方正舒体', '方正姚体', '幼圆', '隶书', '思源黑体', '思源宋体', '阿里巴巴普惠体', '鸿蒙黑体', '小米兰亭',
      '苹方', '苹方-简', '苹方-繁', '冬青黑体简体中文', '冬青黑体繁体中文', '兰亭黑', '兰亭黑-简', '兰亭黑-繁'
    ],
    japanese: [
      'MS Gothic', 'MS PGothic', 'MS UI Gothic', 'MS Mincho', 'MS PMincho', 'Meiryo', 'Meiryo UI',
      'Yu Gothic', 'Yu Gothic UI', 'Yu Gothic Medium', 'Yu Gothic Light', 'Yu Mincho', 'Yu Mincho Light', 'Yu Mincho Demibold',
      'Hiragino Kaku Gothic ProN', 'Hiragino Kaku Gothic Pro', 'Hiragino Mincho ProN', 'Hiragino Sans',
      'Hiragino Maru Gothic ProN', 'Hiragino Sans W3', 'Hiragino Sans W6',
      'Noto Sans JP', 'Noto Serif JP', 'Noto Sans CJK JP', 'Noto Serif CJK JP', 'Source Han Sans JP', 'Source Han Serif JP',
      'Kozuka Gothic Pro', 'Kozuka Mincho Pro', 'BIZ UDPGothic', 'BIZ UDMincho', 'BIZ UDGothic', 'M PLUS 1p',
      'IPAexGothic', 'IPAGothic', 'IPAPGothic', 'TakaoGothic', 'TakaoPGothic',
      'ＭＳ ゴシック', 'ＭＳ 明朝', 'メイリオ', '游ゴシック', '游明朝', 'ヒラギノ角ゴ ProN', '游ゴシック体', '游明朝体'
    ],
    korean: [
      'Malgun Gothic', 'Malgun Gothic Semilight', 'Batang', 'BatangChe', 'Gungsuh', 'GungsuhChe', 'Gulim', 'GulimChe',
      'Dotum', 'DotumChe', 'NanumGothic', 'NanumMyeongjo', 'NanumGothicCoding', 'Nanum Barun Gothic',
      'Noto Sans KR', 'Noto Serif KR', 'Noto Sans CJK KR', 'Noto Serif CJK KR', 'Source Han Sans KR', 'Source Han Serif KR',
      'Apple SD Gothic Neo', 'HYGothic-Medium', 'HYGothic-Extra', 'HYMyeongJo-Medium',
      '맑은 고딕', '바탕', '굴림', '돋움', '궁서'
    ]
  };

  function computeBlockedFonts(mode) {
    if (mode === 'all') return [];
    if (mode === 'latin') return FONT_GROUPS.chinese.concat(FONT_GROUPS.japanese, FONT_GROUPS.korean);
    if (mode === 'latin+jp') return FONT_GROUPS.chinese.concat(FONT_GROUPS.korean);
    if (mode === 'latin+kr') return FONT_GROUPS.chinese.concat(FONT_GROUPS.japanese);
    return [];
  }

  // 非目标系统的 Emoji 字体同样隐藏，避免通过 Emoji 字体家族推断真实操作系统
  const EMOJI_FONTS_BY_OS = {
    windows: ['Apple Color Emoji', 'Apple Color Emoji UI', 'Noto Color Emoji', 'Noto Emoji', 'EmojiOne Color', 'Twemoji Mozilla'],
    macos: ['Segoe UI Emoji', 'Segoe UI Symbol', 'Noto Color Emoji', 'Noto Emoji', 'EmojiOne Color', 'Twemoji Mozilla'],
    linux: ['Segoe UI Emoji', 'Segoe UI Symbol', 'Apple Color Emoji', 'Apple Color Emoji UI']
  };
  function computeBlockedEmojiFonts(osStyle) {
    return (EMOJI_FONTS_BY_OS[osStyle] || EMOJI_FONTS_BY_OS.macos).slice();
  }

  const facesEnabled = (typeof FontFace === 'function') && typeof document !== 'undefined' && document.fonts && typeof FontFaceSet !== 'undefined';
  const fontSetProto = facesEnabled ? FontFaceSet.prototype : null;
  const origFontsAdd = facesEnabled ? fontSetProto.add : null;
  const origFontsDelete = facesEnabled ? fontSetProto.delete : null;
  const origFontsHas = facesEnabled ? fontSetProto.has : null;
  const origFontsCheck = facesEnabled ? fontSetProto.check : null;
  const origFontsValues = facesEnabled ? fontSetProto.values : null;
  const origFontsKeys = facesEnabled ? fontSetProto.keys : null;
  const origFontsEntries = facesEnabled ? fontSetProto.entries : null;
  const origFontsForEach = facesEnabled ? fontSetProto.forEach : null;
  const origFontsSizeDesc = facesEnabled ? Object.getOwnPropertyDescriptor(fontSetProto, 'size') : null;

  const hiddenFaces = new Set();
  let blockedRegex = null;

  function buildBlockedRegex(list) {
    if (!list.length) { blockedRegex = null; return; }
    const esc = list
      .slice()
      .sort(function (a, b) { return b.length - a.length; })
      .map(function (s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); });
    blockedRegex = new RegExp('(?:' + esc.join('|') + ')', 'i');
  }

  function removeHiddenFaces() {
    if (!facesEnabled) return;
    for (const f of Array.from(hiddenFaces)) {
      try { origFontsDelete.call(document.fonts, f); } catch (_) { /* ignore */ }
    }
    hiddenFaces.clear();
  }

  function applyFontMode() {
    if (!facesEnabled) return;
    removeHiddenFaces();
    const blocked = computeBlockedFonts(state.fontsMode).concat(computeBlockedEmojiFonts(state.osStyle));
    buildBlockedRegex(blocked);
    if (!blocked.length) return;
    const src = 'local("Arial"), local("Helvetica"), local("Liberation Sans"), local("DejaVu Sans"), local("Nimbus Sans")';
    for (let i = 0; i < blocked.length; i++) {
      try {
        const face = new FontFace(blocked[i], src, { unicodeRange: 'U+10FFFF' });
        origFontsAdd.call(document.fonts, face);
        hiddenFaces.add(face);
      } catch (_) { /* ignore */ }
    }
  }

  function patchFontSet() {
    if (!facesEnabled) return;
    fontSetProto.check = nativeFn('check', function check(font, text) {
      if (blockedRegex && blockedRegex.test(String(font))) return false;
      if (arguments.length > 1) return origFontsCheck.call(this, font, text);
      return origFontsCheck.call(this, font);
    }, origFontsCheck.length);
    fontSetProto.has = nativeFn('has', function has(face) {
      if (hiddenFaces.has(face)) return false;
      return origFontsHas.call(this, face);
    }, origFontsHas.length);
    fontSetProto.delete = nativeFn('delete', function (face) {
      if (hiddenFaces.has(face)) {
        hiddenFaces.delete(face);
        try { return origFontsDelete.call(this, face); } catch (_) { return false; }
      }
      return origFontsDelete.call(this, face);
    }, origFontsDelete.length);
    fontSetProto.values = nativeFn('values', function* values() {
      for (const f of origFontsValues.call(this)) {
        if (!hiddenFaces.has(f)) yield f;
      }
    }, 0);
    if (typeof Symbol !== 'undefined' && Symbol.iterator) {
      try {
        Object.defineProperty(fontSetProto, Symbol.iterator, {
          configurable: true, writable: true, enumerable: false,
          value: nativeFn('values', function* values() {
            for (const f of origFontsValues.call(this)) {
              if (!hiddenFaces.has(f)) yield f;
            }
          }, 0)
        });
      } catch (_) { /* ignore */ }
    }
    fontSetProto.keys = nativeFn('keys', function* keys() {
      for (const f of origFontsKeys.call(this)) {
        if (!hiddenFaces.has(f)) yield f;
      }
    }, 0);
    fontSetProto.entries = nativeFn('entries', function* entries() {
      for (const pair of origFontsEntries.call(this)) {
        if (!hiddenFaces.has(pair[0])) yield pair;
      }
    }, 0);
    fontSetProto.forEach = nativeFn('forEach', function forEach(cb, thisArg) {
      const self = this;
      const filtered = [];
      for (const f of origFontsValues.call(this)) {
        if (!hiddenFaces.has(f)) filtered.push(f);
      }
      filtered.forEach(function (f) { cb.call(thisArg, f, f, self); });
    }, origFontsForEach.length);
    if (origFontsSizeDesc && origFontsSizeDesc.get) {
      replaceGetter(fontSetProto, 'size', nativeGetter('size', function size() {
        const real = origFontsSizeDesc.get.call(this);
        if (this === document.fonts) return Math.max(0, real - hiddenFaces.size);
        return real;
      }));
    }
  }

  try {
    patchFontSet();
    applyFontMode();
  } catch (_) { /* ignore */ }

  // 本地字体访问 API（若存在）
  try {
    if (typeof window.queryLocalFonts === 'function') {
      const origQLF = window.queryLocalFonts;
      const wrapped = function queryLocalFonts() {
        const args = arguments;
        return origQLF.apply(window, args).then(function (list) {
          if (!blockedRegex) return list;
          return list.filter(function (f) { return !blockedRegex.test(String(f.family || '')); });
        });
      };
      spoofedSources.set(wrapped, 'function queryLocalFonts() { [native code] }');
      Object.defineProperty(window, 'queryLocalFonts', { value: wrapped, writable: true, configurable: true, enumerable: true });
    }
  } catch (_) { /* ignore */ }

  /* ======================================================================
   * 5. 接收自定义覆盖配置（仅当用户在 popup 里设置了微调项时才会收到消息）
   * ==================================================================== */
  function sanitizeOverrides(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.timezone === 'string' && raw.timezone.length <= 80) {
      try {
        new NativeDateTimeFormat('en-US', { timeZone: raw.timezone });
        out.timezone = raw.timezone;
      } catch (_) { /* ignore */ }
    }
    if (typeof raw.locale === 'string' && /^[A-Za-z0-9-]{2,35}$/.test(raw.locale)) {
      try { Intl.getCanonicalLocales(raw.locale); out.locale = raw.locale; } catch (_) { /* ignore */ }
    }
    if (Array.isArray(raw.languages)) {
      const langs = raw.languages
        .filter(function (x) { return typeof x === 'string' && /^[A-Za-z0-9-]{1,35}$/.test(x); })
        .slice(0, 8);
      if (langs.length) out.languages = langs;
    }
    if (raw.fontsMode === 'all' || raw.fontsMode === 'latin' || raw.fontsMode === 'latin+jp' || raw.fontsMode === 'latin+kr') {
      out.fontsMode = raw.fontsMode;
    }
    if (raw.osStyle === 'windows' || raw.osStyle === 'macos' || raw.osStyle === 'linux') {
      out.osStyle = raw.osStyle;
    }
    return out;
  }

  function sanitizeProfile(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.seed !== 'string' || !/^[0-9a-f]{16,64}$/i.test(raw.seed)) return null;
    const out = { seed: raw.seed.toLowerCase() };
    if (typeof raw.timezone === 'string' && raw.timezone.length <= 80) {
      try {
        new NativeDateTimeFormat('en-US', { timeZone: raw.timezone });
        out.timezone = raw.timezone;
      } catch (_) { /* ignore */ }
    }
    if (Number.isInteger(raw.hardwareConcurrency) && raw.hardwareConcurrency >= 2 && raw.hardwareConcurrency <= 128) {
      out.hardwareConcurrency = raw.hardwareConcurrency;
    }
    if (raw.screen && typeof raw.screen === 'object') {
      const s = raw.screen;
      const toInt = function (v, min, max) {
        const n = Number(v);
        return Number.isInteger(n) && n >= min && n <= max ? n : 0;
      };
      const w = toInt(s.width, 320, 16384), h = toInt(s.height, 240, 16384);
      if (w && h) {
        out.screen = {
          width: w,
          height: h,
          availWidth: Math.min(w, toInt(s.availWidth, 320, 16384) || w),
          availHeight: Math.min(h, toInt(s.availHeight, 240, 16384) || h),
          colorDepth: toInt(s.colorDepth, 16, 64) || 24
        };
      }
    }
    if (raw.webgl && typeof raw.webgl === 'object') {
      const v = raw.webgl.vendor, r = raw.webgl.renderer;
      if (typeof v === 'string' && v.length <= 200 && typeof r === 'string' && r.length <= 400) {
        out.webgl = { vendor: v, renderer: r };
      }
    }
    return out;
  }

  function applyProfile(prof) {
    if (prof && prof.seed) {
      state.seed = prof.seed;
      state.seedHash = hashSeedStr(prof.seed);
      if (prof.timezone) state.timezone = prof.timezone;
      state.hardwareConcurrency = prof.hardwareConcurrency || 0;
      state.screen = prof.screen || null;
      state.webgl = prof.webgl || null;
    } else {
      state.seed = '';
      state.seedHash = 0;
      state.hardwareConcurrency = 0;
      state.screen = null;
      state.webgl = null;
    }
  }

  function applyOverrides(ov) {
    if (ov.timezone) state.timezone = ov.timezone;
    if (ov.locale) state.locale = ov.locale;
    if (ov.languages) state.languages = ov.languages.slice();
    if (ov.fontsMode) state.fontsMode = ov.fontsMode;
    if (ov.osStyle) state.osStyle = ov.osStyle;
    try { applyFontMode(); } catch (_) { /* ignore */ }
  }

  try {
    window.addEventListener('message', function (event) {
      if (event.source !== window) return;
      const data = event.data;
      if (!data || typeof data !== 'object' || data.__ff_type !== 'FF_OVERRIDES') return;
      applyProfile(sanitizeProfile(data.profile));
      applyOverrides(sanitizeOverrides(data.overrides));
    });
  } catch (_) { /* ignore */ }
})();