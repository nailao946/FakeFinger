#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
FakeFinger — Cloudflare Turnstile 兼容性回归测试
--------------------------------------------------
以「手动启动 Chromium + CDP 连接」的方式加载扩展（不用 Playwright 的自动化启动参数，
否则 Turnstile 会把浏览器识别为自动化并直接报 600010，无法测出扩展本身的影响），
打开 https://ippure.com/cloudflare 检查两种 Turnstile 模式是否都能「校验成功 PASS」。

必须是有界面的真实桌面会话（不要加 headless），并且需要本机网络能直连 ippure.com。

用法：
  python tests/test_cloudflare.py            # 默认测 us 预设
  python tests/test_cloudflare.py us jp uk   # 依次测多个预设
"""
import asyncio
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = "https://ippure.com/cloudflare"


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


def wait_cdp(port, timeout=20):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/json/version", timeout=1) as r:
                return json.loads(r.read())
        except Exception:
            time.sleep(0.3)
    return None


async def test_preset(exe, preset, wait_s, overrides=None, no_ch_rules=False, random_profile=False):
    port = free_port()
    prof = tempfile.mkdtemp(prefix="ff_cf_")
    args = [
        exe,
        f"--remote-debugging-port={port}",
        f"--user-data-dir={prof}",
        f"--disable-extensions-except={ROOT}",
        f"--load-extension={ROOT}",
        "--no-first-run", "--no-default-browser-check",
        "--disable-blink-features=AutomationControlled",
        "--window-size=1366,950",
        "about:blank",
    ]
    proc = subprocess.Popen(args, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    result = {"preset": preset, "status": None, "logs": []}
    try:
        if not wait_cdp(port):
            result["status"] = "CDP 启动失败"
            return result
        async with async_playwright() as p:
            browser = await p.chromium.connect_over_cdp(f"http://127.0.0.1:{port}")
            ctx = browser.contexts[0]
            sw = None
            for _ in range(40):
                for w in ctx.service_workers:
                    try:
                        ok = await w.evaluate("!!(globalThis.chrome && chrome.storage && chrome.storage.local && chrome.scripting)")
                    except Exception:
                        ok = False
                    if ok:
                        sw = w
                        break
                if sw:
                    break
                await asyncio.sleep(0.25)
            if sw:
                await sw.evaluate(
                    "(async ([id, ov, rand]) => { const profile = rand ? __FF_generateProfile(id) : null; await chrome.storage.local.set({enabled:true, presetId:id, overrides:ov, profile}); await syncAll(); await new Promise(r => setTimeout(r, 350)); await syncAll(); })",
                    [preset, overrides or {}, bool(random_profile)],
                )
                await asyncio.sleep(0.6)
                if no_ch_rules:
                    await sw.evaluate("chrome.declarativeNetRequest.updateDynamicRules({removeRuleIds:[2,3]})")
            page = ctx.pages[0] if ctx.pages else await ctx.new_page()
            page.on("console", lambda m: result["logs"].append((m.type, m.text[:300])))
            await page.goto(URL, wait_until="domcontentloaded", timeout=60000)
            read_js = """() => {
                  const out = { lang: navigator.languages, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, modes: {} };
                  for (const k of ['非交互模式', '托管模式']) {
                    const el = Array.from(document.querySelectorAll('*')).find(x => x.children.length === 0 && x.textContent.trim() === k);
                    if (!el) continue;
                    let box = el;
                    for (let i = 0; i < 5 && box.parentElement; i++) { box = box.parentElement; if (box.innerText.includes('当前状态') && box.innerText.length < 400) break; }
                    out.modes[k] = box.innerText.split('\\n').map(s => s.trim()).filter(Boolean).slice(3, 8);
                  }
                  return out;
                }"""
            # 两种模式依次校验，给足时间并轮询直到都有结果（成功或异常）
            deadline = time.time() + 65
            while True:
                result["status"] = await page.evaluate(read_js)
                modes = result["status"].get("modes", {})
                texts = {k: " ".join(v) for k, v in modes.items()}
                both_done = all(("校验成功" in texts.get(k, "")) for k in ("非交互模式", "托管模式"))
                any_err = any(("异常" in t or "ERROR" in t or "失败" in t) for t in texts.values())
                if both_done or any_err or time.time() > deadline:
                    break
                await asyncio.sleep(2)
            await browser.close()
    finally:
        try:
            proc.terminate()
        except Exception:
            pass
        time.sleep(1.2)
        try:
            proc.kill()
        except Exception:
            pass
        shutil.rmtree(prof, ignore_errors=True)
    return result


async def main():
    import argparse
    ap = argparse.ArgumentParser()
    ap.add_argument("presets", nargs="*", default=["us"])
    ap.add_argument("--overrides", default="{}", help='JSON overrides for diagnosis, e.g. \'{"osStyle":"windows"}\'')
    ap.add_argument("--no-ch-rules", action="store_true", help="诊断用：删除 Sec-CH-UA-Platform 的 DNR 规则")
    ap.add_argument("--random", action="store_true", help="同时启用随机指纹 profile")
    args = ap.parse_args()
    presets = args.presets or ["us"]
    overrides = json.loads(args.overrides)
    async with async_playwright() as p:
        exe = p.chromium.executable_path
    print("Chromium:", exe)
    ok_all = True
    for preset in presets:
        r = await test_preset(exe, preset, wait_s=24, overrides=overrides, no_ch_rules=args.no_ch_rules, random_profile=args.random)
        st = r.get("status") or {}
        modes = st.get("modes", {})
        non = modes.get("非交互模式", [])
        man = modes.get("托管模式", [])
        passed = ("校验成功" in non) and ("校验成功" in man) and st.get("tz") and (st.get("lang") or [""])[0] != "zh-CN"
        errs = [t for t in r["logs"] if "600010" in t[1] or "Blocked script execution" in t[1]]
        print(f"[{'PASS' if passed and not errs else 'FAIL'}] {preset:>3} | lang={st.get('lang')} tz={st.get('tz')} | 非交互={' / '.join(non[:5])} | 托管={' / '.join(man[:5])} | 异常日志={len(errs)}")
        if not (passed and not errs):
            ok_all = False
            for e in errs[:5]:
                print("   ✗", e)
    sys.exit(0 if ok_all else 1)


if __name__ == "__main__":
    asyncio.run(main())