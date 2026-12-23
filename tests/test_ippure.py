#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FakeFinger 自动化验收脚本
--------------------------------------------------
用真实 Chromium（Playwright 自带）加载扩展，逐个预设访问：
  https://ippure.com/fingerprint.html   （FingerprintJS v3 + 旧版 v2）
  https://ippure.com/claude.html        （6 项中文环境信号风险分）
并额外验证：
  * 自定义微调（时区 / locale / 语言 / macOS 风格）经由 bridge 异步覆盖是否生效
  * 停用扩展后是否完全恢复原生指纹
  * Accept-Language 请求头是否被 declarativeNetRequest 改写
  * popup 界面能否正常加载并切换预设

用法：
  python tests/test_ippure.py                 # 全部 12 个预设
  python tests/test_ippure.py --quick         # 只跑 us / jp / ru / cn / custom / disable / popup
  python tests/test_ippure.py --headful       # 有界面模式（便于观察）
  python tests/test_ippure.py --presets us,uk,jp
"""
import argparse
import asyncio
import json
import os
import shutil
import sys
import tempfile
import time
from datetime import datetime

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RESULTS_DIR = os.path.join(ROOT, "tests", "results")

LOW_RISK_PRESETS = ["us", "uk", "ru", "jp", "de", "fr", "ca", "au", "sg", "kr"]

# 与 src/page.js 保持一致的最小检测子集（用于独立探针）
CANVAS_FONT_PROBE = r"""
() => {
  const ctx = document.createElement('canvas').getContext('2d');
  const text = '中文字体检测ABCabc012';
  const bases = ['monospace', 'sans-serif', 'serif'];
  const fonts = ['SimHei', 'Microsoft YaHei', 'SimSun', 'NSimSun', 'KaiTi', 'FangSong', 'DengXian',
                 'MS UI Gothic', 'MS Mincho', 'Meiryo', 'Yu Gothic', 'Malgun Gothic', 'Batang', 'PingFang SC'];
  const found = [];
  for (const f of fonts) {
    for (const b of bases) {
      ctx.font = `72px ${b}`;
      const w0 = ctx.measureText(text).width;
      ctx.font = `72px "${f}", ${b}`;
      const w1 = ctx.measureText(text).width;
      if (Math.abs(w1 - w0) > 0.5) { found.push(f); break; }
    }
  }
  return found;
}
"""

PROBE_JS = r"""
() => {
  const ro = new Intl.DateTimeFormat().resolvedOptions();
  const fixed = new Date(Date.UTC(2026, 0, 15, 17, 30, 0));
  return {
    language: navigator.language,
    languages: Array.from(navigator.languages || []),
    timezone: ro.timeZone,
    locale: ro.locale,
    calendar: ro.calendar,
    numberingSystem: ro.numberingSystem,
    hourCycle: ro.hourCycle,
    hour12: ro.hour12,
    offset: new Date().getTimezoneOffset(),
    offsetJan: fixed.getTimezoneOffset(),
    dateToString: fixed.toString(),
    dateTimeString: fixed.toLocaleString(),
    dateDateString: fixed.toLocaleDateString(),
    dateTimeStringExplicit: fixed.toLocaleString('de-DE', { timeZone: 'UTC' }),
    dtfDefault: new Intl.DateTimeFormat().format(fixed),
    dtfParts: new Intl.DateTimeFormat('en-US', { timeZoneName: 'short', hour: '2-digit', minute: '2-digit' }).format(fixed),
    dateCtorLocal: new Date(2026, 0, 15, 12, 30, 0).toISOString(),
    dateParseLocal: new Date('2026-01-15T12:30:00').toISOString(),
    dateLocalRound: (() => { const d = new Date(2026, 6, 4, 9, 15, 0); return [d.getFullYear(), d.getMonth(), d.getDate(), d.getDay(), d.getHours(), d.getMinutes()]; })(),
    dateSetter: (() => { const d = new Date(2026, 0, 15, 12, 0, 0); d.setHours(20, 30, 0, 0); return [d.getHours(), d.getMinutes(), d.toISOString()]; })(),
    numDefault: (1234567.89).toLocaleString(),
    numDefault4: (1234567.89).toLocaleString(undefined, { maximumFractionDigits: 1 }),
    collatorLocale: new Intl.Collator().resolvedOptions().locale,
    nfLocale: new Intl.NumberFormat().resolvedOptions().locale,
    rtfLocale: new Intl.RelativeTimeFormat().resolvedOptions().locale,
    dtfFnCall: Object.prototype.toString.call(Intl.DateTimeFormat()),
    dtfToString: Function.prototype.toString.call(Intl.DateTimeFormat),
    dateToStringFn: Function.prototype.toString.call(Date),
    langGetterToString: Object.getOwnPropertyDescriptor(Navigator.prototype, 'language').get ?
      Function.prototype.toString.call(Object.getOwnPropertyDescriptor(Navigator.prototype, 'language').get) : '',
    dateProtoCtorMatch: new Date().constructor === Date,
    dtfCtorMatch: new Intl.DateTimeFormat().constructor === Intl.DateTimeFormat,
    ua: navigator.userAgent,
    platform: navigator.platform,
    uadPlatform: navigator.userAgentData ? navigator.userAgentData.platform : null,
    uadLanguages: navigator.userAgentData ? Array.from(navigator.userAgentData.languages || []) : null,
    intlLocaleEnum: (() => { try { return Intl.DateTimeFormat.supportedLocalesOf(navigator.languages); } catch (e) { return ['ERR']; } })(),
    canvasFonts: (__CANVAS_FONT_PROBE__)(),
    fontsSize: document.fonts.size,
    fontsCheckSimHei: document.fonts.check('16px SimHei'),
    fontsIterable: Array.from(document.fonts).map(f => f.family),
  };
}
""".replace("__CANVAS_FONT_PROBE__", CANVAS_FONT_PROBE)


async def get_sw(context):
    for _ in range(40):
        if context.service_workers:
            return context.service_workers[0]
        await asyncio.sleep(0.2)
    raise RuntimeError("找不到扩展的 service worker")


async def set_settings(sw, preset_id, enabled=True, overrides=None):
    overrides = overrides or {}
    await sw.evaluate(
        "async (s) => { await chrome.storage.local.set(s); }",
        {"enabled": enabled, "presetId": preset_id, "overrides": overrides},
    )
    # 直接触发一次同步并等待完成（storage.onChanged 也会触发，syncAll 内部已串行化）
    await sw.evaluate("async () => { await syncAll(); }")
    for _ in range(30):
        regs = await sw.evaluate("chrome.scripting.getRegisteredContentScripts()")
        rules = await sw.evaluate("chrome.declarativeNetRequest.getDynamicRules()")
        eff = await sw.evaluate("(async () => __FF_effective(await chrome.storage.local.get(['enabled','presetId','overrides'])))()")
        ok_script = (not enabled and not any(r["id"] == "ff-main" for r in regs)) or (
            enabled and any(r["id"] == "ff-main" and f"src/presets/{eff['presetId']}.js" in r["js"] for r in regs)
        )
        ok_rule = (not enabled and not rules) or (
            enabled and any(r["id"] == 1 and r["action"]["requestHeaders"][0]["value"] == eff["acceptLanguage"] for r in rules)
        )
        if ok_script and ok_rule:
            return eff, regs, rules
        await asyncio.sleep(0.2)
    raise RuntimeError(f"同步未完成: regs={regs} rules={rules}")


async def goto_retry(page, url, tries=3):
    last = None
    for i in range(tries):
        try:
            await page.goto(url, wait_until="domcontentloaded", timeout=60000)
            return
        except Exception as e:  # noqa: BLE001
            last = e
            await asyncio.sleep(1.5)
    raise last


async def scan_claude(context, eff):
    page = await context.new_page()
    try:
        await goto_retry(page, "https://ippure.com/claude.html")
        await page.wait_for_selector(".scan-row", timeout=30000)
        for _ in range(120):
            done = await page.evaluate(
                "() => document.querySelectorAll('.scan-row[data-verdict]').length >= 6 && !document.querySelector('#score-gauge[data-scanning]')"
            )
            if done:
                break
            await asyncio.sleep(0.25)
        await asyncio.sleep(0.4)
        data = await page.evaluate(
            r"""() => {
              const gauge = document.querySelector('#score-gauge');
              const rows = Array.from(document.querySelectorAll('.scan-row')).map((r) => {
                const nameNode = r.querySelector('.scan-row__name');
                const name = nameNode ? nameNode.childNodes[0].textContent.trim() : '';
                return {
                  name,
                  raw: (r.querySelector('.scan-row__value') || {}).textContent?.trim() || '',
                  contrib: (r.querySelector('.scan-row__contrib') || {}).textContent?.trim() || '',
                  verdict: r.getAttribute('data-verdict') || '',
                  fontSpans: Array.from(r.querySelectorAll('.scan-row__main > div .badge')).map((b) => b.textContent.trim())
                };
              });
              const chips = Array.from(document.querySelectorAll('.result__hits .chip')).map(c => c.textContent.trim());
              const badge = document.querySelector('.risk-badge');
              return {
                score: parseInt((document.querySelector('#score-value') || {}).textContent || '-1', 10),
                band: gauge ? gauge.getAttribute('data-band') : null,
                badge: badge ? badge.textContent.trim() : '',
                desc: (document.querySelector('.risk-desc') || {}).textContent?.trim() || '',
                rows, chips
              };
            }"""
        )
        data["preset"] = eff["presetId"]
        return data
    finally:
        await page.close()


async def scan_fingerprint(context, eff):
    page = await context.new_page()
    try:
        await goto_retry(page, "https://ippure.com/fingerprint.html")
        await page.wait_for_selector("table tbody tr", timeout=30000)
        await asyncio.sleep(1.2)

        async def read_rows():
            return await page.evaluate(
                r"""() => {
                  const out = {};
                  for (const tr of document.querySelectorAll('table tbody tr')) {
                    const k = tr.children[0].textContent.trim();
                    const td = tr.children[1].cloneNode(true);
                    td.querySelectorAll('button').forEach(b => b.remove());
                    out[k] = td.textContent.trim();
                  }
                  const idEl = document.querySelector('.fingerprint');
                  return { id: idEl ? idEl.textContent.trim() : '', components: out };
                }"""
            )

        v3 = await read_rows()
        # 旧版 FingerprintJS2（覆盖 timezoneOffset 等 v3 没有的项）
        v2 = None
        try:
            await page.select_option(".fingerprint-app select", "fpjs2")
            await page.wait_for_function(
                "() => Array.from(document.querySelectorAll('table tbody tr')).some(tr => tr.children[0].textContent.trim() === 'timezoneOffset')",
                timeout=20000,
            )
            await asyncio.sleep(0.5)
            v2 = await read_rows()
        except Exception as e:  # noqa: BLE001
            v2 = {"error": str(e)}
        return {"v3": v3, "v2": v2}
    finally:
        await page.close()


async def probe(context):
    page = await context.new_page()
    try:
        await goto_retry(page, "https://ippure.com/fingerprint.html")
        await page.wait_for_selector("table tbody tr", timeout=30000)
        return await page.evaluate(PROBE_JS)
    finally:
        await page.close()


async def header_echo(context):
    page = await context.new_page()
    try:
        await goto_retry(page, "https://httpbin.org/headers")
        await page.wait_for_selector("pre", timeout=20000)
        raw = await page.inner_text("pre")
        return json.loads(raw).get("headers", {})
    except Exception as e:  # noqa: BLE001
        return {"__error__": str(e)}
    finally:
        await page.close()


ZONE_FACTS_JS = r"""
(tz) => {
  const fmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const parts = (ms) => {
    const p = {};
    for (const x of fmt.formatToParts(new Date(ms))) p[x.type] = x.value;
    return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
  };
  const off = (ms) => { const p = parts(ms); return Math.round((ms - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s)) / 60000); };
  const L = Date.UTC(2026, 0, 15, 12, 30, 0);
  let t = L;
  for (let i = 0; i < 3; i++) t = L + off(t) * 60000;
  return {
    now: off(Date.now()),
    jan: off(Date.UTC(2026, 0, 15, 17, 30, 0)),
    jul: off(Date.UTC(2026, 6, 4, 17, 30, 0)),
    iso1230: new Date(t).toISOString(),
    text1230: fmt.format(new Date(t))
  };
}
"""


def check_preset(eff, claude, fp, pr, headers_echo, zf):
    """返回 (failures:list[str], facts:dict)；zf 由 service worker 的原生 Intl 计算，避免受页面补丁影响"""
    fails = []
    pid = eff["presetId"]
    v3 = fp["v3"]["components"]
    v2 = (fp.get("v2") or {}).get("components", {}) if fp.get("v2") and "components" in fp["v2"] else {}

    # --- fingerprint.html (FingerprintJS v3) ---
    if v3.get("timezone") != eff["timezone"]:
        fails.append(f"fp v3 timezone={v3.get('timezone')} 期望 {eff['timezone']}")
    if v3.get("dateTimeLocale") != eff["locale"]:
        fails.append(f"fp v3 dateTimeLocale={v3.get('dateTimeLocale')} 期望 {eff['locale']}")
    if eff["languages"][0] not in (v3.get("languages") or ""):
        fails.append(f"fp v3 languages={v3.get('languages')} 不含 {eff['languages'][0]}")
    if v2 and v2.get("timezone") != eff["timezone"]:
        fails.append(f"fp v2 timezone={v2.get('timezone')} 期望 {eff['timezone']}")
    exp_off = str(zf["now"])
    if v2 and v2.get("timezoneOffset") not in (exp_off, None) and str(v2.get("timezoneOffset")) != exp_off:
        fails.append(f"fp v2 timezoneOffset={v2.get('timezoneOffset')} 期望 {exp_off}")

    fonts_row = v3.get("fonts", "")
    if eff["fontsMode"] in ("latin", "latin+jp", "latin+kr"):
        if "SimHei" in fonts_row or "SimSun" in fonts_row:
            fails.append(f"fonts 仍检出中文字体: {fonts_row}")
    if eff["fontsMode"] == "latin" and ("MS UI Gothic" in fonts_row or "MS Mincho" in fonts_row):
        fails.append(f"latin 模式仍检出日文字体: {fonts_row}")
    if eff["fontsMode"] == "latin+jp" and "MS UI Gothic" not in fonts_row:
        fails.append(f"latin+jp 模式应保留日文字体，实际: {fonts_row}")
    if eff["fontsMode"] == "all" and "SimHei" not in fonts_row:
        fails.append(f"all 模式应保留本机中文字体 SimHei，实际: {fonts_row}")

    # --- 独立探针 ---
    exp_off_now = zf["now"]
    if pr.get("timezone") != eff["timezone"]:
        fails.append(f"probe timezone={pr.get('timezone')}")
    if pr.get("locale") != eff["locale"]:
        fails.append(f"probe locale={pr.get('locale')}")
    if pr.get("language") != eff["languages"][0] or pr.get("languages") != eff["languages"]:
        fails.append(f"probe languages={pr.get('languages')}")
    if int(pr.get("offset", 0)) != exp_off_now:
        fails.append(f"probe offset={pr.get('offset')} 期望 {exp_off_now}")
    # DST：1 月 15 日与 7 月 4 日（与 service worker 原生 Intl 的时区数据比对）
    if pr.get("offsetJan") != zf["jan"]:
        fails.append(f"probe offsetJan={pr.get('offsetJan')} 期望 {zf['jan']}")
    # 本地时间构造 & 解析往返
    expect_iso = zf["iso1230"]
    if pr.get("dateCtorLocal") != expect_iso:
        fails.append(f"dateCtorLocal={pr.get('dateCtorLocal')} 期望 {expect_iso}")
    if pr.get("dateParseLocal") != expect_iso:
        fails.append(f"dateParseLocal={pr.get('dateParseLocal')} 期望 {expect_iso}")
    if pr.get("dateLocalRound") != [2026, 6, 4, 6, 9, 15]:
        fails.append(f"dateLocalRound={pr.get('dateLocalRound')}")
    # 显式指定 timeZone 的调用不应被篡改
    if not str(pr.get("dateTimeStringExplicit", "")).startswith("15.1.2026") or "17:30" not in str(pr.get("dateTimeStringExplicit")):
        fails.append(f"显式 timeZone 的 toLocaleString 被破坏: {pr.get('dateTimeStringExplicit')}")
    # Intl locale 一致性（Collator 会把默认 locale 规范化为纯语言，如 "ja"，属正常行为）
    col_ok = pr.get("collatorLocale") == eff["locale"] or eff["locale"].lower().startswith(str(pr.get("collatorLocale", "")).lower())
    if not col_ok or pr.get("nfLocale") != eff["locale"] or pr.get("rtfLocale") != eff["locale"]:
        fails.append(f"Intl 默认 locale 不一致: {pr.get('collatorLocale')}/{pr.get('nfLocale')}/{pr.get('rtfLocale')}")
    # 原生外观
    if "native code" not in pr.get("dtfToString", "") or "native code" not in pr.get("dateToStringFn", ""):
        fails.append("toString 伪装异常")
    if not pr.get("dateProtoCtorMatch") or not pr.get("dtfCtorMatch"):
        fails.append("constructor 指向不一致")
    # 字体：hidden fonts 不可被 canvas 探测到
    canvas_fonts = set(pr.get("canvasFonts") or [])
    if eff["fontsMode"] in ("latin", "latin+jp", "latin+kr"):
        for bad in ("SimHei", "Microsoft YaHei", "SimSun", "NSimSun", "KaiTi", "FangSong", "DengXian"):
            if bad in canvas_fonts:
                fails.append(f"canvas 仍检出中文字体 {bad}: {sorted(canvas_fonts)}")
    if eff["fontsMode"] == "latin" and canvas_fonts & {"MS UI Gothic", "MS Mincho", "Meiryo", "Yu Gothic"}:
        fails.append(f"canvas 仍检出日文字体: {sorted(canvas_fonts)}")
    if eff["fontsMode"] == "latin+jp" and "MS UI Gothic" not in canvas_fonts:
        fails.append(f"canvas 未保留 MS UI Gothic: {sorted(canvas_fonts)}")
    if eff["fontsMode"] == "all" and "SimHei" not in canvas_fonts:
        fails.append(f"canvas 未保留 SimHei: {sorted(canvas_fonts)}")
    if eff["fontsMode"] != "all" and pr.get("fontsCheckSimHei"):
        fails.append("document.fonts.check('16px SimHei') 仍为 true")
    # 被隐藏的 FontFace 不应出现在 document.fonts 迭代中
    iterable = pr.get("fontsIterable") or []
    if any(f in ("SimHei", "Microsoft YaHei", "SimSun") for f in iterable):
        fails.append(f"document.fonts 迭代泄露隐藏字体: {iterable[:5]}")
    # OS / Emoji 风格
    if eff["osStyle"] == "macos":
        if "Macintosh" not in pr.get("ua", "") or pr.get("platform") != "MacIntel":
            fails.append(f"macOS UA/platform 伪装失败: {pr.get('ua')} / {pr.get('platform')}")
        if pr.get("uadPlatform") not in (None, "macOS"):
            fails.append(f"userAgentData.platform={pr.get('uadPlatform')}")
    elif eff["osStyle"] == "linux":
        if "Linux" not in pr.get("ua", "") or "Linux" not in pr.get("platform", ""):
            fails.append(f"Linux UA/platform 伪装失败: {pr.get('ua')} / {pr.get('platform')}")
    else:
        if pr.get("uadPlatform") not in (None, "Windows"):
            fails.append(f"userAgentData.platform={pr.get('uadPlatform')}")

    # --- claude.html ---
    rows = {r["name"]: r for r in claude.get("rows", [])}
    def row_by_prefix(prefix):
        for r in claude.get("rows", []):
            if r["name"].startswith(prefix):
                return r
        return None
    r_tz = row_by_prefix("系统时区")
    r_lang = row_by_prefix("浏览器语言")
    r_font = row_by_prefix("已安装中文字体")
    r_intl = row_by_prefix("Intl")
    r_off = row_by_prefix("时区偏移")
    r_emoji = row_by_prefix("Emoji")
    if not r_tz or r_tz["raw"] != eff["timezone"]:
        fails.append(f"claude 时区行={r_tz and r_tz['raw']}")
    if not r_lang or eff["languages"][0].lower() not in r_lang["raw"].lower():
        fails.append(f"claude 语言行={r_lang and r_lang['raw']}")
    if not r_font:
        fails.append("claude 缺少字体行")
    elif eff["fontsMode"] == "all":
        spans = r_font.get("fontSpans") or []
        if not any(f in spans for f in ("SimHei", "Microsoft YaHei", "SimSun", "KaiTi", "FangSong", "DengXian")):
            fails.append(f"all 模式 claude 字体行应检出简体中文字体: spans={spans[:8]}")
        if r_font.get("contrib") in ("+0", ""):
            fails.append(f"all 模式 claude 字体行贡献异常: {r_font.get('contrib')}")
    else:
        spans = [s for s in (r_font.get("fontSpans") or []) if s != "none detected"]
        if spans:
            fails.append(f"claude 字体行仍列出字体: {spans[:6]}")
        if r_font.get("contrib") != "+0":
            fails.append(f"claude 字体行贡献={r_font.get('contrib')} 期望 +0")
        if r_font.get("raw") not in ("", "none detected"):
            fails.append(f"claude 字体行 raw={r_font.get('raw')}")
    if not r_intl or r_intl["raw"] != eff["locale"]:
        fails.append(f"claude Intl 行={r_intl and r_intl['raw']}")
    expect_emoji = {"windows": "Microsoft style", "macos": "Apple style", "linux": "Linux/Other style"}.get(eff["osStyle"], "Microsoft style")
    if not r_emoji or expect_emoji not in r_emoji["raw"]:
        fails.append(f"claude Emoji 行={r_emoji and r_emoji['raw']} 期望 {expect_emoji}")
    if pid in LOW_RISK_PRESETS:
        if claude.get("score", 999) > 10 or claude.get("band") != "low":
            fails.append(f"claude 风险分过高: {claude.get('score')} / {claude.get('band')} / {claude.get('badge')}")
    if pid in ("cn", "hk"):
        if claude.get("score", 0) < 35:
            fails.append(f"{pid} 预设应呈现中国区高风险，实际 {claude.get('score')}")

    # --- Accept-Language 请求头 ---
    al = {k.lower(): v for k, v in (headers_echo or {}).items()}.get("accept-language", "")
    if "__error__" in (headers_echo or {}):
        pass  # 网络不可达时跳过
    elif al.replace(" ", "") != eff["acceptLanguage"].replace(" ", ""):
        fails.append(f"Accept-Language 头={al} 期望 {eff['acceptLanguage']}")

    facts = {
        "preset": pid,
        "claude_score": claude.get("score"),
        "claude_band": claude.get("band"),
        "claude_rows": {r["name"]: {"raw": r["raw"], "contrib": r["contrib"], "fontSpans": r.get("fontSpans") or []} for r in claude.get("rows", [])},
        "claude_chips": claude.get("chips") or [],
        "fp_timezone": v3.get("timezone"),
        "fp_locale": v3.get("dateTimeLocale"),
        "fp_languages": v3.get("languages"),
        "fp_fonts": fonts_row,
        "fp_v2_timezoneOffset": v2.get("timezoneOffset"),
        "probe_offset": pr.get("offset"),
        "probe_hourCycle": pr.get("hourCycle"),
        "probe_dateToString": pr.get("dateToString"),
        "probe_canvasFonts": sorted(canvas_fonts),
        "accept_language_echo": (headers_echo or {}).get("Accept-Language") or (headers_echo or {}).get("accept-language") if "__error__" not in (headers_echo or {}) else "unreachable",
        "fails": fails,
    }
    return fails, facts


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--presets", default="")
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--headful", action="store_true")
    ap.add_argument("--keep-skip", action="store_true", help="跳过 popup / 停用 / 自定义等附加检查")
    args = ap.parse_args()

    all_presets = ["us", "uk", "ru", "jp", "cn", "de", "fr", "ca", "au", "sg", "kr", "hk"]
    if args.presets:
        presets = [p.strip() for p in args.presets.split(",") if p.strip()]
    elif args.quick:
        presets = ["us", "jp", "ru", "cn"]
    else:
        presets = all_presets

    os.makedirs(RESULTS_DIR, exist_ok=True)
    profile_dir = tempfile.mkdtemp(prefix="ff_test_profile_")
    report = {"started": datetime.now().isoformat(timespec="seconds"), "presets": {}, "extra": {}}
    all_ok = True

    async with async_playwright() as p:
        context = await p.chromium.launch_persistent_context(
            profile_dir,
            headless=not args.headful,
            channel="chromium",
            args=[
                f"--disable-extensions-except={ROOT}",
                f"--load-extension={ROOT}",
                "--no-first-run",
                "--no-default-browser-check",
                "--disable-features=Translate",
            ],
            viewport={"width": 1366, "height": 820},
        )
        try:
            sw = await get_sw(context)
            # 等待安装后的首次同步
            for _ in range(30):
                regs = await sw.evaluate("chrome.scripting.getRegisteredContentScripts()")
                if regs:
                    break
                await asyncio.sleep(0.2)

            for pid in presets:
                t0 = time.time()
                eff, regs, rules = await set_settings(sw, pid)
                zf = await sw.evaluate(ZONE_FACTS_JS, eff["timezone"])
                claude = await scan_claude(context, eff)
                fp = await scan_fingerprint(context, eff)
                pr = await probe(context)
                he = await header_echo(context)
                fails, facts = check_preset(eff, claude, fp, pr, he, zf)
                facts["elapsed_sec"] = round(time.time() - t0, 1)
                report["presets"][pid] = facts
                if fails:
                    all_ok = False
                status = "PASS" if not fails else "FAIL"
                score = facts["claude_score"]
                print(f"[{status}] {pid:>3} | claude={score}/100 ({facts['claude_band']}) | tz={facts['fp_timezone']} | locale={facts['fp_locale']} | fonts={len(facts['fp_fonts'].split(',')) if facts['fp_fonts'] else 0} 个 | {facts['elapsed_sec']}s")
                for f in fails:
                    print("        ✗ " + f)

            # ---------- 附加 1：自定义微调（含 macOS 风格 + 自定义时区/locale/语言） ----------
            if not args.keep_skip:
                # 基准预设 us = America/New_York / en-US / [en-US,en] / latin / windows，四项全部覆盖成英国 + macOS 风格
                ov = {"timezone": "Europe/London", "locale": "en-GB", "languages": ["en-GB", "en"], "osStyle": "macos"}
                eff, regs, rules = await set_settings(sw, "us", True, ov)
                zf = await sw.evaluate(ZONE_FACTS_JS, eff["timezone"])
                claude = await scan_claude(context, eff)
                fp = await scan_fingerprint(context, eff)
                pr = await probe(context)
                he = await header_echo(context)
                fails, facts = check_preset(eff, claude, fp, pr, he, zf)
                sechead = {k.lower(): v for k, v in he.items()}.get("sec-ch-ua-platform", "")
                if sechead and sechead not in ('"macOS"', "macOS"):
                    fails.append(f"Sec-CH-UA-Platform 头={sechead} 期望 \"macOS\"")
                facts["accept_language_echo"] = he.get("Accept-Language") or he.get("accept-language")
                facts["sec_ch_ua_platform"] = sechead
                facts["fails"] = fails
                report["extra"]["custom_override"] = facts
                st = "PASS" if not fails else "FAIL"
                if fails:
                    all_ok = False
                print(f"[{st}] custom | claude={claude.get('score')}/100 ({claude.get('band')}) | tz={eff['timezone']} | locale={eff['locale']} | ua={'Macintosh' if 'Macintosh' in pr.get('ua','') else pr.get('ua','')[:40]} | CH-platform={sechead or '(未发送)'}")
                for f in fails:
                    print("        ✗ " + f)

                # ---------- 附加 2：停用扩展应完全恢复原生 ----------
                eff, regs, rules = await set_settings(sw, "us", False, {})
                claude = await scan_claude(context, eff)
                pr = await probe(context)
                fails = []
                if regs:
                    fails.append(f"停用后仍有注册脚本: {[r['id'] for r in regs]}")
                if rules:
                    fails.append(f"停用后仍有 DNR 规则: {[r['id'] for r in rules]}")
                if claude.get("score") != 93:
                    fails.append(f"停用后 claude 分数应回到 93，实际 {claude.get('score')}")
                if pr.get("language") != "zh-CN" or pr.get("timezone") != "Asia/Shanghai":
                    fails.append(f"停用后仍被篡改: {pr.get('language')} / {pr.get('timezone')}")
                report["extra"]["disabled"] = {"claude_score": claude.get("score"), "probe_lang": pr.get("language"), "probe_tz": pr.get("timezone"), "fails": fails}
                if fails:
                    all_ok = False
                print(f"[{'PASS' if not fails else 'FAIL'}] disable | claude={claude.get('score')}/100 | lang={pr.get('language')} | tz={pr.get('timezone')} | regs={len(regs)} rules={len(rules)}")
                for f in fails:
                    print("        ✗ " + f)

                # ---------- 附加 3：popup 页面加载 + 点击预设 ----------
                await set_settings(sw, "us", True, {})
                ext_id = sw.url.split("/")[2]
                popup = await context.new_page()
                pop_errors = []
                popup.on("pageerror", lambda e: pop_errors.append(str(e)))
                await popup.goto(f"chrome-extension://{ext_id}/popup/popup.html")
                await popup.wait_for_selector("#presets .preset")
                n_presets = await popup.locator("#presets .preset").count()
                title = await popup.inner_text("#statusTitle")
                await popup.click('#presets .preset[data-preset="jp"]')
                await asyncio.sleep(0.8)
                stored = await sw.evaluate("chrome.storage.local.get(['presetId','overrides'])")
                regs_after = await sw.evaluate("chrome.scripting.getRegisteredContentScripts()")
                fails = []
                if n_presets != 12:
                    fails.append(f"popup 预设数量={n_presets}")
                if pop_errors:
                    fails.append(f"popup JS 错误: {pop_errors}")
                if stored.get("presetId") != "jp" or stored.get("overrides"):
                    fails.append(f"popup 点击预设未写入存储: {stored}")
                if not any("src/presets/jp.js" in r["js"] for r in regs_after):
                    fails.append("popup 切换预设后主脚本未更新")
                report["extra"]["popup"] = {"presets_count": n_presets, "initial_title": title, "stored_after_click": stored, "fails": fails}
                if fails:
                    all_ok = False
                print(f"[{'PASS' if not fails else 'FAIL'}] popup   | 预设数={n_presets} | 初始状态={title} | 点击日本后存储={stored.get('presetId')} | regs={[r['js'][0] for r in regs_after]}")
                for f in fails:
                    print("        ✗ " + f)
                await popup.close()
        finally:
            report["finished"] = datetime.now().isoformat(timespec="seconds")
            with open(os.path.join(RESULTS_DIR, "report.json"), "w", encoding="utf-8") as f:
                json.dump(report, f, ensure_ascii=False, indent=2)
            await context.close()
            shutil.rmtree(profile_dir, ignore_errors=True)

    print("\n结果已保存:", os.path.join(RESULTS_DIR, "report.json"))
    print("总体:", "ALL PASS ✅" if all_ok else "存在失败项 ❌")
    sys.exit(0 if all_ok else 1)


if __name__ == "__main__":
    asyncio.run(main())