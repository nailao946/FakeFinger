#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FakeFinger 新功能回归测试（Emoji 风格 / 随机指纹 / 双语 / GitHub 链接）
用法：python tests/test_features.py
"""
import asyncio
import json
import os
import sys
import tempfile
import time

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tests"))
from test_ippure import scan_claude, scan_fingerprint, goto_retry, get_sw  # noqa: E402

GITHUB_URL = "https://github.com/nailao946/FakeFinger"

PROBE_JS = r"""
() => {
  const canvas = document.createElement('canvas'); canvas.width = 220; canvas.height = 60;
  const c = canvas.getContext('2d');
  c.textBaseline = 'top'; c.font = '16px Arial'; c.fillStyle = '#123456';
  c.fillText('FakeFinger 123 😃', 4, 6);
  const url1 = canvas.toDataURL();
  const url2 = canvas.toDataURL();
  const img1 = c.getImageData(0, 0, 220, 60);
  let sum = 0; for (let i = 0; i < img1.data.length; i += 7) sum = (sum + img1.data[i]) >>> 0;
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const gl = document.createElement('canvas').getContext('webgl');
  let glVendor = '', glRenderer = '', glVendorReal = '', glBadThis = false;
  if (gl) {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) { glVendor = gl.getParameter(ext.UNMASKED_VENDOR_WEBGL); glRenderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL); }
    glVendorReal = gl.getParameter(gl.VENDOR);
    try { gl.getParameter.call({}, gl.VENDOR); } catch (e) { glBadThis = (e instanceof TypeError); }
  }
  const sDesc = Object.getOwnPropertyDescriptor(Screen.prototype, 'width');
  let screenBrandCheck = false;
  try { sDesc.get.call({}); } catch (e) { screenBrandCheck = (e instanceof TypeError); }
  return {
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth },
    cores: navigator.hardwareConcurrency,
    glVendor, glRenderer, glVendorReal, glBadThis,
    canvas: { len: url1.length, sameTwice: url1 === url2, hash: hash(url1), sum },
    screenGetterToString: Function.prototype.toString.call(sDesc.get),
    glGetParamToString: gl ? Function.prototype.toString.call(gl.getParameter) : '',
    screenBrandCheck,
    emojiFonts: {
      segoe: document.fonts.check('16px "Segoe UI Emoji"'),
      apple: document.fonts.check('16px "Apple Color Emoji"'),
      noto: document.fonts.check('16px "Noto Color Emoji"')
    },
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    offset: new Date().getTimezoneOffset(),
    lang: Array.from(navigator.languages),
    ua: navigator.userAgent,
    platform: navigator.platform,
    uad: navigator.userAgentData ? navigator.userAgentData.platform : null
  };
}
"""


async def set_full(sw, preset, enabled=True, overrides=None, profile=None):
    await sw.evaluate(
        "async (s) => { await chrome.storage.local.set(s); }",
        {"enabled": enabled, "presetId": preset, "overrides": overrides or {}, "profile": profile},
    )
    await sw.evaluate("async () => { await syncAll(); }")
    await asyncio.sleep(0.4)
    return await sw.evaluate(
        "(async () => { const s = await chrome.storage.local.get(['enabled','presetId','overrides','profile','lang']); return __FF_effective(s); })()"
    )


async def probe(context):
    page = await context.new_page()
    try:
        await goto_retry(page, "https://ippure.com/fingerprint.html")
        await page.wait_for_selector("table tbody tr", timeout=30000)
        return await page.evaluate(PROBE_JS)
    finally:
        await page.close()


def claude_rows(claude):
    return {r["name"]: r for r in claude.get("rows", [])}


def row_by_prefix(rows, prefix):
    for k, v in rows.items():
        if k.startswith(prefix):
            return v
    return None


async def main():
    profile_dir = tempfile.mkdtemp(prefix="ff_feat_")
    report = {"checks": {}, "fails": []}
    fails = []

    def check(cond, msg):
        if not cond:
            fails.append(msg)
            print("   ✗", msg)

    async with async_playwright() as p:
        context = await p.chromium.launch_persistent_context(
            profile_dir,
            headless=True,
            channel="chromium",
            args=[
                f"--disable-extensions-except={ROOT}",
                f"--load-extension={ROOT}",
                "--no-first-run", "--no-default-browser-check",
                "--disable-features=Translate",
            ],
            viewport={"width": 1366, "height": 820},
        )
        try:
            sw = await get_sw(context)
            for _ in range(30):
                regs = await sw.evaluate("chrome.scripting.getRegisteredContentScripts()")
                if regs:
                    break
                await asyncio.sleep(0.2)
            ext_id = sw.url.split("/")[2]

            # ---------- 1. 默认预设（无 profile）：Emoji = Apple style / 最低 2 分 ----------
            eff = await set_full(sw, "us", True, {}, None)
            base_probe = await probe(context)
            claude0 = await scan_claude(context, eff)
            r0 = claude_rows(claude0)
            emoji0 = row_by_prefix(r0, "Emoji")
            check(eff["osStyle"] == "macos", f"us 预设 osStyle 应为 macos，实际 {eff['osStyle']}")
            check(claude0.get("score") == 2, f"默认 us claude 分数应=2，实际 {claude0.get('score')}")
            check(emoji0 and "Apple style" in emoji0["raw"] and "Microsoft" not in emoji0["raw"], f"Emoji 行仍非 Apple: {emoji0}")
            check(emoji0 and emoji0["contrib"] == "+2", f"Emoji 行贡献应=+2，实际 {emoji0 and emoji0['contrib']}")
            check(base_probe["emojiFonts"]["segoe"] is False, "Segoe UI Emoji 应被隐藏（document.fonts.check 应为 false）")
            check("Macintosh" in base_probe["ua"] and base_probe["platform"] == "MacIntel" and base_probe["uad"] in (None, "macOS"), f"macOS 系统伪装异常: {base_probe['ua']} / {base_probe['platform']} / {base_probe['uad']}")
            report["checks"]["default_us"] = {"claude": claude0.get("score"), "emoji_row": emoji0, "probe": base_probe}

            # ---------- 2. 随机指纹 A ----------
            pa = await sw.evaluate("__FF_generateProfile('us')")
            check(isinstance(pa.get("seed"), str) and len(pa["seed"]) == 32, f"profile A seed 异常: {pa}")
            effa = await set_full(sw, "us", True, {}, pa)
            check(effa["randomized"] is True and effa["seed"] == pa["seed"], "effective 未合并 profile A")
            pr_a = await probe(context)
            print(f"A: seed={pa['seed'][:8]} tz={pa['timezone']} cores={pa['hardwareConcurrency']} screen={pa['screen']['width']}x{pa['screen']['height']} gpu={pa['webgl']['renderer'][:60]}")
            check(pr_a["screen"]["width"] == pa["screen"]["width"] and pr_a["screen"]["height"] == pa["screen"]["height"], f"screen.width/height 未按 profile: {pr_a['screen']} vs {pa['screen']}")
            check(pr_a["screen"]["availWidth"] == pa["screen"]["availWidth"] and pr_a["screen"]["availHeight"] == pa["screen"]["availHeight"], f"screen.avail* 未按 profile: {pr_a['screen']}")
            check(pr_a["screen"]["colorDepth"] == pa["screen"]["colorDepth"], f"screen.colorDepth 未按 profile: {pr_a['screen']} vs {pa['screen']}")
            check(pr_a["cores"] == pa["hardwareConcurrency"], f"hardwareConcurrency={pr_a['cores']} 期望 {pa['hardwareConcurrency']}")
            check(pr_a["glVendor"] == pa["webgl"]["vendor"] and pr_a["glRenderer"] == pa["webgl"]["renderer"], f"WebGL 未按 profile: {pr_a['glVendor']} / {pr_a['glRenderer']}")
            check(pr_a["glVendorReal"] == "WebKit", f"WebGL VENDOR 应保持原生 WebKit，实际 {pr_a['glVendorReal']}")
            check(pr_a["glBadThis"] is True and pr_a["screenBrandCheck"] is True, "getParameter / Screen getter 缺少原生 Illegal invocation brand check")
            check("native code" in pr_a["screenGetterToString"] and "native code" in pr_a["glGetParamToString"], "Screen getter / WebGL getParameter toString 不像原生")
            check(pr_a["tz"] == pa["timezone"], f"profile 时区未生效: {pr_a['tz']} 期望 {pa['timezone']}")
            check(pr_a["canvas"]["sameTwice"] is True, "同一 profile 下 toDataURL 两次结果不一致（不稳定）")
            check(pr_a["emojiFonts"]["segoe"] is False and pr_a["emojiFonts"]["noto"] is False, f"随机模式下仍暴露非目标系统 Emoji 字体: {pr_a['emojiFonts']}")

            fp_a1 = await scan_fingerprint(context, effa)
            fp_a2 = await scan_fingerprint(context, effa)
            id_a1 = fp_a1["v3"]["id"]
            id_a2 = fp_a2["v3"]["id"]
            check(bool(id_a1) and id_a1 == id_a2, f"同一 profile 下 FingerprintJS visitorId 不稳定: {id_a1} vs {id_a2}")
            comp_a = fp_a1["v3"]["components"]
            check(comp_a.get("timezone") == pa["timezone"], f"FingerprintJS timezone={comp_a.get('timezone')} 期望 {pa['timezone']}")
            check("127.0.0.1" not in str(comp_a.get("screenResolution")) and str(pa["screen"]["width"]) in str(comp_a.get("screenResolution")), f"FingerprintJS screenResolution={comp_a.get('screenResolution')} 期望含 {pa['screen']['width']}")
            check("Apple" in str(comp_a.get("webGlBasics")) or pr_a["glRenderer"][:25] in str(comp_a.get("webGlBasics")), f"FingerprintJS webGlBasics 未反映伪造 GPU: {str(comp_a.get('webGlBasics'))[:160]}")
            print(f"   visitorId A={id_a1} (重复读取一致={id_a1 == id_a2}) screen={comp_a.get('screenResolution')}")

            claude_a = await scan_claude(context, effa)
            ra = claude_rows(claude_a)
            ea = row_by_prefix(ra, "Emoji")
            check(claude_a.get("score") == 2, f"随机 us claude 分数应=2，实际 {claude_a.get('score')}")
            check(ea and "Apple style" in ea["raw"] and ea["contrib"] == "+2", f"随机 us Emoji 行异常: {ea}")
            check(row_by_prefix(ra, "系统时区")["raw"] == pa["timezone"], f"claude 时区行={row_by_prefix(ra, '系统时区')}")

            # ---------- 3. 重新随机（profile B）：visitorId 必须变化 ----------
            pb = None
            for _ in range(5):
                cand = await sw.evaluate("__FF_generateProfile('us')")
                if cand["seed"] != pa["seed"]:
                    pb = cand
                    break
            check(pb is not None, "无法生成新的随机 profile")
            effb = await set_full(sw, "us", True, {}, pb)
            pr_b = await probe(context)
            fp_b = await scan_fingerprint(context, effb)
            id_b = fp_b["v3"]["id"]
            print(f"B: seed={pb['seed'][:8]} tz={pb['timezone']} cores={pb['hardwareConcurrency']} screen={pb['screen']['width']}x{pb['screen']['height']} gpu={pb['webgl']['renderer'][:60]}")
            check(pr_b["canvas"]["hash"] != pr_a["canvas"]["hash"], "重新随机后 Canvas 指纹没有变化")
            check(id_b != id_a1, f"重新随机后 FingerprintJS visitorId 未变化: {id_b}")
            check(pr_b["screen"]["width"] == pb["screen"]["width"] and pr_b["cores"] == pb["hardwareConcurrency"], "profile B 的 screen/cores 未生效")
            print(f"   visitorId B={id_b} (与 A 不同={id_b != id_a1}) canvasHash {pr_a['canvas']['hash']} -> {pr_b['canvas']['hash']}")

            # 停用后应恢复原生
            eff_off = await set_full(sw, "us", False, {}, pb)
            pr_off = await probe(context)
            check(pr_off["tz"] == "Asia/Shanghai", f"停用后时区未恢复原生: {pr_off['tz']}")
            check(pr_off["glRenderer"] == base_probe["glRenderer"], f"停用后 WebGL 仍被随机 profile 篡改: {pr_off['glRenderer']}")
            check(pr_off["cores"] == base_probe["cores"], f"停用后 hardwareConcurrency 未恢复原生: {pr_off['cores']} vs {base_probe['cores']}")
            check(pr_off["screen"]["width"] != pb["screen"]["width"] or pb["screen"]["width"] == 0, f"停用后 screen.width 仍被篡改: {pr_off['screen']['width']}")

            # ---------- 4. popup：双语 / 随机按钮 / GitHub 链接 ----------
            await set_full(sw, "us", True, {}, None)
            popup = await context.new_page()
            pop_errors = []
            popup.on("pageerror", lambda e: pop_errors.append(str(e)))
            await popup.goto(f"chrome-extension://{ext_id}/popup/popup.html")
            await popup.wait_for_selector("#presets .preset")
            check(await popup.locator("#presets .preset").count() == 12, "popup 预设数量不为 12")
            check(await popup.locator("#randomize").count() == 1, "popup 缺少随机指纹按钮")
            gh_href = await popup.get_attribute("#openGithub", "href")
            gh_text = await popup.inner_text("#openGithub")
            check(gh_href == GITHUB_URL, f"GitHub 链接 href={gh_href}")
            check("GitHub" in gh_text and ("Star" in gh_text or "star" in gh_text), f"GitHub 链接文案={gh_text}")
            # 先确保是中文（测试浏览器可能默认 en）
            if (await popup.inner_text("#langBtn")).strip() == "EN":
                pass
            else:
                await popup.click("#langBtn")
                await asyncio.sleep(0.2)
            zh_sub = await popup.inner_text(".sub")
            zh_title = await popup.inner_text("#statusTitle")
            check("浏览器指纹伪装" in zh_sub, f"中文副标题={zh_sub}")
            check(zh_title == "美国", f"中文 statusTitle={zh_title}")
            zh_random_label = await popup.inner_text("#randomize")
            check("随机指纹" in zh_random_label, f"中文随机按钮={zh_random_label}")

            # 切到英文
            await popup.click("#langBtn")
            await asyncio.sleep(0.25)
            en_sub = await popup.inner_text(".sub")
            en_title = await popup.inner_text("#statusTitle")
            en_random = await popup.inner_text("#randomize")
            en_gh = await popup.inner_text("#openGithub")
            check("Browser fingerprint spoofer" in en_sub, f"英文副标题={en_sub}")
            check(en_title == "United States", f"英文 statusTitle={en_title}")
            check("Randomize fingerprint" in en_random, f"英文随机按钮={en_random}")
            check("Star it" in en_gh, f"英文 GitHub 文案={en_gh}")
            # 英文下点击随机按钮
            await popup.click("#randomize")
            await asyncio.sleep(0.6)
            stored = await sw.evaluate("chrome.storage.local.get(['presetId','overrides','profile'])")
            prof = stored.get("profile")
            check(isinstance(prof, dict) and len(prof.get("seed", "")) == 32, f"popup 随机按钮未写入 profile: {stored}")
            if prof:
                tag = prof["seed"][:6].upper()
                meta = await popup.inner_text("#randomMeta")
                tags = await popup.inner_text("#statusTags")
                check(tag in meta and ("Fingerprint #" in meta or "当前指纹" in meta), f"randomMeta={meta} 期望含 {tag}")
                check(tag in tags and ("Random #" in tags or "随机指纹" in tags), f"statusTags={tags} 期望含 {tag}")
            # 点击预设应清空 overrides + profile
            await popup.click('#presets .preset[data-preset="jp"]')
            await asyncio.sleep(0.6)
            stored2 = await sw.evaluate("chrome.storage.local.get(['presetId','overrides','profile'])")
            if not (stored2.get("presetId") == "jp" and not stored2.get("overrides") and not stored2.get("profile")):
                check(False, f"点击预设未清空随机指纹: {stored2}")
            jp_title = await popup.inner_text("#statusTitle")
            check(jp_title == "Japan", f"英文点击日本后 statusTitle={jp_title}")

            # 自定义微调：显式选择与预设默认相同的 macOS / latin，应用后应保持选中且重载后不丢失
            await popup.click('#presets .preset[data-preset="us"]')
            await asyncio.sleep(0.4)
            await popup.click("#customBox summary")
            await popup.select_option("#fOs", "macos")
            await popup.select_option("#fFonts", "latin")
            await popup.click("#applyCustom")
            await asyncio.sleep(0.5)
            stored3 = await sw.evaluate("chrome.storage.local.get(['presetId','overrides','profile'])")
            ov3 = stored3.get("overrides") or {}
            check(stored3.get("presetId") == "us" and ov3.get("osStyle") == "macos" and ov3.get("fontsMode") == "latin",
                  f"应用微调未保存显式选择(osStyle/fontsMode): {stored3}")
            os_val = await popup.input_value("#fOs")
            fonts_val = await popup.input_value("#fFonts")
            check(os_val == "macos" and fonts_val == "latin", f"应用后下拉框弹回: os={os_val} fonts={fonts_val}")
            auto_os_text = await popup.locator('#fOs option[value="auto"]').inner_text()
            check("macOS" in auto_os_text, f"跟随预设选项未标出当前预设值: {auto_os_text}")
            await popup.reload()
            await popup.wait_for_selector("#presets .preset")
            await popup.click("#customBox summary")
            check(await popup.input_value("#fOs") == "macos" and await popup.input_value("#fFonts") == "latin",
                  "重开 popup 后自定义选择丢失")
            await popup.click("#resetCustom")
            await asyncio.sleep(0.4)
            stored4 = await sw.evaluate("chrome.storage.local.get(['overrides','profile'])")
            check(not stored4.get("overrides") and await popup.input_value("#fOs") == "auto" and await popup.input_value("#fFonts") == "auto",
                  f"恢复预设未清空/回 auto: {stored4}")

            check(not pop_errors, f"popup JS 错误: {pop_errors}")
            report["checks"]["popup"] = {"zh_sub": zh_sub, "en_sub": en_sub, "random_label_en": en_random, "github": gh_href, "profile_after_random": bool(prof), "custom_select_persist": True, "errors": pop_errors}
            await popup.close()

            report["fails"] = fails
            print("\n结果:", "ALL PASS ✅" if not fails else f"FAIL ({len(fails)})")
            for f in fails:
                print(" -", f)
            with open(os.path.join(ROOT, "tests", "results", "features_report.json"), "w", encoding="utf-8") as fh:
                json.dump(report, fh, ensure_ascii=False, indent=2)
        finally:
            await context.close()
    sys.exit(0 if not fails else 1)


if __name__ == "__main__":
    asyncio.run(main())