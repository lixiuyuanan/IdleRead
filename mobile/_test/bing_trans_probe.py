# -*- coding: utf-8 -*-
"""1.7.9.1 免费翻译换成 Bing:默认档、逐段请求、失败重试、限额提示。

    python mobile/_test/bing_trans_probe.py
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_bing_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9531")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
STEM = "xx-001"
PARAS = 3

fails = []


def chk(name, got, want):
    ok = got == want
    print(("OK   " if ok else "FAIL "), name, "|", got, "want", want)
    if not ok:
        fails.append(name)


def chk_true(name, cond, detail=""):
    print(("OK   " if cond else "FAIL "), name, "|", detail)
    if not cond:
        fails.append(name)


def boot(c, provider):
    c.nav(BLANK)
    time.sleep(.4)
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 1, "update_freq": "never",
                     "known_mode": "zk", "trans_provider": provider},
        "words": {}
    }, ensure_ascii=False))))
    c.nav(URL)
    for _ in range(100):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.6)


def stub(c, mode="ok"):
    c.ev("window.__bingCalls=[];window.__bingMode=%s;window.__ka=[];window.Android={" % json.dumps(mode) +
         "aiKeepAlive:function(on,text){window.__ka.push({on:!!on,text:String(text||'')});},"
         "bingTranslate:function(id,text){var n=window.__bingCalls.length;"
         "window.__bingCalls.push(String(text));"
         "setTimeout(function(){"
         "if(window.__bingMode==='retry'&&n===0){window.__bingResult(id,JSON.stringify("
         "{ok:false,error:'网络错误'}));return;}"
         "if(window.__bingMode==='fatal'&&n===0){window.__bingResult(id,JSON.stringify("
         "{ok:false,error:'Bing 请求太频繁，请稍后再试'}));return;}"
         "window.__bingResult(id,JSON.stringify({ok:true,content:'测试译文'+(n+1)}));"
         "},60);}};")


def seed_override(c, empty=True):
    body = json.dumps([""] * PARAS if empty else ["旧译文"] * PARAS)
    return c.ev("(function(){return new Promise(function(res){"
                "var r=indexedDB.open('ldleRead.mobile');"
                "r.onsuccess=function(){var db=r.result;"
                "var tx=db.transaction('ai','readwrite');"
                "tx.objectStore('ai').put({k:'tr:%s',stem:'%s',c:%s,at:Date.now()});"
                "tx.oncomplete=function(){db.close();res('ok');};"
                "tx.onerror=function(){db.close();res('err');};};"
                "r.onerror=function(){res('openfail');};});})()"
                % (STEM, STEM, body), True)


def read_override(c):
    return c.ev("(function(){return new Promise(function(res){"
                "var r=indexedDB.open('ldleRead.mobile');"
                "r.onsuccess=function(){var db=r.result;"
                "var q=db.transaction('ai','readonly').objectStore('ai').get('tr:%s');"
                "q.onsuccess=function(){var v=q.result;db.close();"
                "res(JSON.stringify(v&&v.c||[]));};"
                "q.onerror=function(){db.close();res('[]');};};"
                "r.onerror=function(){res('openfail');};});})()" % STEM, True) or "[]"


def click(c, sel, wait=.25):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def has(c, sel):
    return bool(c.ev("!!document.querySelector(%s)" % json.dumps(sel)))


def open_article(c):
    click(c, ".tab[data-tab=read]", .2)
    click(c, "#levelStrip .chip[data-level='1']", .35)
    ok = c.ev("(function(){var e=document.querySelector('[data-stem=\"%s\"]');"
              "if(!e)return 0;e.click();return 1;})()" % STEM)
    time.sleep(.6)
    return ok == 1 and has(c, ".reader-body")


def start_translate(c):
    click(c, "#actionBtn", .3)
    click(c, "[data-trans-act=go]", .2)


def wait_done(c, n, seconds=8):
    for _ in range(int(seconds * 10)):
        shown = c.ev("Array.prototype.filter.call(document.querySelectorAll('.trans'),"
                     "function(e){return e.textContent.trim();}).length")
        if c.ev("window.__bingCalls.length") >= n and shown >= PARAS:
            return True
        time.sleep(.1)
    return False


def main():
    c = CDP()
    try:
        # 1) 旧设置里的 tencent 自动落到 Bing,设置页选中 Bing
        boot(c, "tencent")
        stub(c)
        click(c, ".tab[data-tab=me]", .3)
        click(c, "[data-act=go-set]", .3)
        click(c, "[data-act=go-data]", .3)
        txt = c.ev("(document.querySelector('#view')||{}).textContent||''")
        chk_true("设置页有 Bing 免费档", "Bing 翻译（免费）" in txt, txt[:90])
        chk_true("设置页不再提腾讯", "腾讯" not in txt, txt[:90])
        chk_true("默认选中 Bing", c.ev(
            "!!document.querySelector('[data-trans-provider=bing].on') && "
            "!document.querySelector('[data-trans-provider=tencent]')"))
        chk("持久化仍认旧档", c.ev(
            "JSON.parse(localStorage.getItem(%r)).settings.trans_provider" % STORE), "tencent")

        # 2) 正常补齐 3 段:Bing 逐段请求,译文落盘
        chk("清空译文占位", seed_override(c), "ok")
        c.nav(URL)
        time.sleep(1.0)
        stub(c)
        chk_true("打开文章", open_article(c))
        chk("顶部是 AI 译", c.ev("document.querySelector('#actionBtn').textContent"), "AI 译")
        start_translate(c)
        chk_true("3 段全部翻译", wait_done(c, PARAS), c.ev("window.__bingCalls.length"))
        chk("请求段数", c.ev("window.__bingCalls.length"), PARAS)
        arts = json.load(open(os.path.join(HERE, "..", "android", "app", "src", "main",
                                           "assets", "www", "data", "articles.json"),
                              encoding="utf-8"))["articles"]
        art = next(x for x in arts if x["s"] == STEM)
        chk("请求原文", c.ev("window.__bingCalls[0]"), art["p"][0])
        chk("译文显示", c.ev(
            "Array.prototype.map.call(document.querySelectorAll('.trans'),function(e){"
            "return e.textContent;}).join('|')"), "测试译文1|测试译文2|测试译文3")
        chk("译文已存盘", json.loads(read_override(c)), ["测试译文1", "测试译文2", "测试译文3"])

        # 3) 第一段失败一次后自动重试
        chk("重置占位", seed_override(c), "ok")
        c.nav(URL)
        time.sleep(1.0)
        stub(c, "retry")
        chk_true("重开文章", open_article(c))
        start_translate(c)
        chk_true("重试后完成", wait_done(c, PARAS + 1), c.ev("window.__bingCalls.length"))
        chk("失败后重试 1 次", c.ev("window.__bingCalls.length"), PARAS + 1)
        chk("重试的是同一段", c.ev("window.__bingCalls[0]===window.__bingCalls[1]"), True)
        chk("重试后译文完整", c.ev(
            "Array.prototype.map.call(document.querySelectorAll('.trans'),function(e){"
            "return e.textContent;}).join('|')"), "测试译文2|测试译文3|测试译文4")

        # 4) 429/人机验证不重试,直接提示
        chk("再次重置", seed_override(c), "ok")
        c.nav(URL)
        time.sleep(1.0)
        stub(c, "fatal")
        chk_true("再开文章", open_article(c))
        start_translate(c)
        time.sleep(1.2)
        sheet = c.ev("(document.querySelector('#sheet')||{}).textContent||''")
        chk("限额只请求 1 次", c.ev("window.__bingCalls.length"), 1)
        chk_true("提示翻译没完成", "翻译没完成" in sheet, sheet[:120])
        chk_true("提示太频繁", "太频繁" in sheet, sheet[:120])

        # 5) 后台运行:翻译加载界面点「后台运行」收起面板,保活开启,浮条可点回进度;完成后浮条提示可查看译文
        chk("再次清空译文", seed_override(c), "ok")
        c.nav(URL)
        time.sleep(1.0)
        c.ev("window.__bingCalls=[];window.__bingMode='slow';window.__ka=[];window.Android={"
             "aiKeepAlive:function(on,text){window.__ka.push({on:!!on,text:String(text||'')});},"
             "bingTranslate:function(id,text){var n=window.__bingCalls.length;"
             "window.__bingCalls.push(String(text));"
             "setTimeout(function(){window.__bingResult(id,JSON.stringify({ok:true,content:'后台译文'+(n+1)}));},450);}};")
        chk_true("后台场景打开文章", open_article(c))
        start_translate(c)
        time.sleep(.15)
        chk_true("翻译中有后台运行按钮", has(c, "[data-trans-act=bg]"))
        chk_true("翻译中保活已开", any(x.get("on") for x in (json.loads(c.ev("JSON.stringify(window.__ka||[])")) or [])),
                 str(c.ev("JSON.stringify(window.__ka||[])")))
        click(c, "[data-trans-act=bg]", .35)
        chk_true("点后台运行后加载面板收起", c.ev("(document.querySelector('#sheet')||{}).classList.contains('hidden')"), "")
        chk_true("后台翻译出现浮条", c.ev("(document.querySelector('#bgPill')||{}).classList.contains('hidden')") is False,
                 c.ev("(document.querySelector('#bgPill')||{}).textContent||''"))
        pill_now = c.ev("(document.querySelector('#bgPill')||{}).textContent||''") or ""
        chk_true("浮条文案是翻译中", "翻译中" in pill_now, pill_now)
        # 等翻译完成(浮条变成可查看)
        ok = wait_done(c, PARAS, 8)
        chk_true("后台翻译完成并落盘", ok, c.ev("window.__bingCalls.length"))
        time.sleep(.4)
        pill = c.ev("(document.querySelector('#bgPill')||{}).textContent||''") or ""
        chk_true("完成后浮条提示已补好", "已补好" in pill, pill)
        chk_true("翻译结束后保活关闭",
                 (json.loads(c.ev("JSON.stringify(window.__ka||[])")) or [{}])[-1].get("on") is False,
                 c.ev("JSON.stringify(window.__ka||[])"))
        chk("后台翻译也存盘", json.loads(read_override(c)), ["后台译文1", "后台译文2", "后台译文3"])
        # 点浮条 → 打开译文显示
        click(c, "#bgPill", .5)
        chk_true("点浮条后译文可见", c.ev(
            "Array.prototype.filter.call(document.querySelectorAll('.trans'),function(e){"
            "return !e.hidden && e.textContent.trim();}).length") >= PARAS,
            c.ev("Array.prototype.filter.call(document.querySelectorAll('.trans'),function(e){"
                 "return !e.hidden && e.textContent.trim();}).length"))
        chk_true("点浮条后浮条隐藏", c.ev("(document.querySelector('#bgPill')||{}).classList.contains('hidden')"), "")

        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()