# -*- coding: utf-8 -*-
"""AI 阅读文章入口替换:阅读页右上角 AI 按钮打开新面板、旧番外已移除、隐藏开发者页正常。

    python mobile/_test/ai_gen_probe.py
"""
import json
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_ai_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9456")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
KEY = "ldleRead.aiKey.v1"

WORDS = ["journey", "repair", "patient", "curious", "borrow", "gentle",
         "notice", "decide", "harvest", "whisper", "courage", "bottle"]

fails = []


def chk(name, got, want):
    ok = got == want if not isinstance(want, tuple) else want[0] <= got <= want[1]
    print(("OK   " if ok else "FAIL "), name, "|", got, "want", want)
    if not ok:
        fails.append(name)


def chk_true(name, cond, detail=""):
    print(("OK   " if cond else "FAIL "), name, "|", detail)
    if not cond:
        fails.append(name)


def boot(c):
    c.nav(BLANK)
    time.sleep(.4)
    words = {}
    for w in WORDS:
        words[w] = {"n": 1, "first": "2026-01-01", "due": "2026-01-01", "chk": 1, "st": 0}
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 2, "update_freq": "never",
                     "known_mode": "zk", "dev_mode": 0},
        "words": words
    }, ensure_ascii=False))))
    c.ev("localStorage.setItem(%r,'sk-test')" % KEY)
    c.nav(URL)
    for _ in range(100):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.6)


def sheet_text(c):
    return c.ev("(document.querySelector('#sheet')||{}).textContent||''")


def view_text(c):
    return c.ev("(document.querySelector('#view')||{}).textContent||''")


def click(c, sel, wait=.25):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def open_ai(c):
    click(c, "#aiBtn", .45)


def main():
    c = CDP()
    try:
        boot(c)

        # 1) 阅读页 AI 按钮改为打开新的 AI 阅读面板
        chk_true("阅读页有 AI 按钮", c.ev(
            "!!document.querySelector('#aiBtn') && !document.querySelector('#aiBtn')"
            ".classList.contains('hidden')"))
        chk("AI 按钮无障碍名", c.ev(
            "document.querySelector('#aiBtn').getAttribute('aria-label')"), "AI 生成文章")
        open_ai(c)
        txt = sheet_text(c)
        chk_true("面板是新 AI 阅读文章", "AI 阅读文章" in txt, txt[:100])
        chk_true("面板有生成策略", "生成策略" in txt, txt[:140])
        chk_true("面板有文章类型", "文章类型" in txt, txt[:140])
        chk_true("面板有高级设置折叠", "高级设置" in txt, txt[-140:])
        chk("面板 5 种策略", c.ev("document.querySelectorAll('[data-ar-chip=strategy]').length"), 5)
        chk_true("不再出现旧番外面板", "目标词数量" not in txt and "开始写" not in txt
                 and "番外" not in txt, txt[:120])
        chk("没有旧数量按钮", c.ev("document.querySelectorAll('.ai-num').length"), 0)
        chk_true("高级设置默认折叠", c.ev(
            "!!document.querySelector('#arAdvBox') && document.querySelector('#arAdvBox')"
            ".classList.contains('hidden')"))
        click(c, "[data-ar-act=adv-toggle]", .3)
        chk_true("点开高级设置", c.ev(
            "!document.querySelector('#arAdvBox').classList.contains('hidden')"))
        click(c, "#backdrop", .3)

        # 2) 旧番外入口已移除
        click(c, "#actionBtn", .5)
        menu = sheet_text(c)
        chk_true("阅读菜单仍有导入图书", "导入图书" in menu, menu[:60])
        chk_true("阅读菜单无番外", "番外" not in menu, menu[:120])
        chk("无旧 epilogue 菜单项", c.ev(
            "!!document.querySelector('[data-menu-act=epilogue]')"), False)
        click(c, "#backdrop", .3)

        # 3) 我的页:统计格与历史入口都指向 AI 文章,不再有番外
        click(c, ".tab[data-tab=me]", .5)
        me = view_text(c)
        chk_true("我的保留收藏夹", "收藏夹" in me, me[:100])
        chk_true("我的无番外", "番外" not in me, me[:100])
        chk_true("我的有 AI 阅读文章入口", "AI 阅读文章" in me, me[:120])
        chk_true("我的有 AI 阅读历史入口", "AI 阅读历史" in me, me[:120])
        chk_true("统计区第三格是 AI 文章", c.ev(
            "!!document.querySelector('.profile-stats [data-act=ar-history]')"))
        chk("统计区 AI 文章数字", c.ev(
            "document.querySelector('.profile-stats [data-act=ar-history] b').textContent"), "0")
        click(c, ".profile-stats [data-act=ar-history]", .5)
        chk("统计格进入 AI 阅读历史", c.ev(
            "(document.querySelector('#topTitle')||{}).textContent||''"), "AI 阅读文章")
        chk_true("空历史有去生成按钮", "去生成" in view_text(c), view_text(c)[:100])
        click(c, "#view [data-act=ar-open]", .5)
        chk_true("去生成打开新面板", "AI 阅读文章" in sheet_text(c), sheet_text(c)[:80])
        click(c, "#backdrop", .3)
        click(c, "#backBtn", .5)

        # 4) 收藏夹 / 设置仍正常
        click(c, "[data-act=go-favs]", .4)
        chk("收藏夹能打开", c.ev(
            "(document.querySelector('#topTitle')||{}).textContent||''"), "收藏夹")
        click(c, "#backBtn", .4)
        click(c, "[data-act=go-set]", .4)
        chk_true("默认设置无开发者入口", "开发者选项" not in view_text(c), view_text(c)[:120])
        click(c, "#backBtn", .4)

        # 5) 隐藏开发者:连点 10 次,重启后保持,可关闭
        for _ in range(9):
            c.ev("document.querySelector('.profile-mark').click()")
            time.sleep(.03)
        c.ev("document.querySelector('.profile-mark').click()")
        time.sleep(.3)
        chk_true("开启提示", "开发者选项" in c.ev(
            "(document.querySelector('#toast')||{}).textContent||''"), "")
        c.ev("location.reload()")
        time.sleep(2)
        click(c, ".tab[data-tab=me]", .4)
        click(c, "[data-act=go-set]", .4)
        chk_true("开发者状态重启不丢", "开发者选项" in view_text(c), view_text(c)[-120:])
        click(c, "[data-act=go-dev]", .6)
        dev = view_text(c)
        chk_true("开发者页是生成记录", "生成记录" in dev, dev[:100])
        chk_true("开发者页有导出", "导出 JSON" in dev, "")
        chk_true("旧番外记录为空提示", "还没有生成记录" in dev, dev[:160])
        click(c, "[data-act=dev-off]", .5)
        click(c, "[data-act=go-set]", .4)
        chk_true("关闭后设置无入口", "开发者选项" not in view_text(c), view_text(c)[-100:])
        chk("dev_mode 落盘", c.ev(
            "JSON.parse(localStorage.getItem('ldleRead.mobile.v1')).settings.dev_mode"), 0)

        chk("运行错误", c.errors[:3], [])
        print("断言 %d 项,失败 %d 项" % (len(fails) + 30, len(fails)))
        print("全部通过" if not fails else "失败:%s" % fails)
        if fails:
            sys.exit(1)
    finally:
        c.close()
        shutil.rmtree(_PROFILE, ignore_errors=True)


if __name__ == "__main__":
    main()
