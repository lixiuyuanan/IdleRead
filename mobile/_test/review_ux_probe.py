# -*- coding: utf-8 -*-
"""1.9.0 复习改版探针:
- 首页: 今日已复习 / 搜索框上移 / 设置复习量与待复习数量 / 复习顺序 / 角标 99+;
- 卡片: 未看翻译无判词按钮, 看翻译后 会/模糊/不会 + 进度条在「会」按钮内 + 例句可点词;
- 进度: 会+35, 模糊 <=50 +20 封顶 50 / >50 -10, 不会重置 20, 100% 通过;
- 间隔: 3/7/30/60 阶梯, 新词不会 1 天, 复习不会 3 天, 模糊 0.6 倍;
- 当天标过不会的词直接进当天待复习(名额满了也额外进池)。

    python mobile/_test/review_ux_probe.py
"""
import datetime
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_rv_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9561")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
TODAY = datetime.date.today().strftime("%Y-%m-%d")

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


def add_days(n):
    return (datetime.date.today() + datetime.timedelta(days=n)).strftime("%Y-%m-%d")


def wait_ready(c):
    for _ in range(120):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.45)


def seed(c, words, settings=None, days=None):
    c.nav(BLANK)
    time.sleep(.3)
    st = {"onboarded": 1, "last_level": 1, "update_freq": "never"}
    if settings:
        st.update(settings)
    obj = {"version": 4, "settings": st, "words": words}
    if days is not None:
        obj["days"] = days
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps(obj, ensure_ascii=False))))
    c.nav(URL)
    wait_ready(c)


def reload(c):
    c.nav(URL)
    wait_ready(c)


def click(c, sel, wait=.28):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def has(c, sel):
    return bool(c.ev("!!document.querySelector(%s)" % json.dumps(sel)))


def text(c, sel):
    return c.ev("(function(){var e=document.querySelector(%s);"
                "return e?e.textContent.trim():'';})()" % json.dumps(sel))


def texts(c, sel):
    return c.ev("(function(){return Array.prototype.map.call(document.querySelectorAll(%s),"
                "function(e){return e.textContent.trim();});})()" % json.dumps(sel))


def state(c):
    return json.loads(c.ev("localStorage.getItem(%s)||'{}'" % json.dumps(STORE)) or "{}")


def rec(c, word):
    return (state(c).get("words") or {}).get(word) or {}


def today_day(c):
    return (state(c).get("days") or {}).get(TODAY) or {}


def today_rev(c):
    return int(today_day(c).get("rev") or 0)


def toast_shown(c):
    return "show" in (c.ev("document.querySelector('#toast').className") or "")


def open_flash(c):
    click(c, ".tab[data-tab=flash]", .45)


def reveal(c):
    if not has(c, "[data-act=fc-pass]"):
        click(c, ".fc-card", .18)


def act(c, sel):
    reveal(c)
    click(c, sel, .28)


def pass_card(c):
    reveal(c)
    click(c, "[data-act=fc-pass]", .32)


def mk_new(due=None, **kw):
    d = {"n": 1, "first": TODAY, "contexts": [], "note": "",
         "st": 0, "stab": 1, "chk": 1, "pass": 0, "no": 0,
         "last": "2026-12-01", "due": due or add_days(1)}
    d.update(kw)
    return d


def mk_due(lv=1, due="2020-01-01", **kw):
    d = {"n": 3, "first": "2026-10-01", "contexts": [], "note": "",
         "st": 0, "stab": 7, "chk": 1, "pass": 1, "no": 0,
         "last": "2026-12-01", "due": due, "revLv": lv}
    d.update(kw)
    return d


def next_day(c, word):
    s = state(c)
    r = (s.get("words") or {}).get(word)
    r["due"] = TODAY
    for k in ("fg", "fd", "fn", "ff", "fp"):
        r.pop(k, None)
    s["days"] = {}
    # 先离开页面,避免离开时旧页面把内存里的旧存档写回来盖掉改动
    c.nav(BLANK)
    time.sleep(.3)
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps(s, ensure_ascii=False))))
    c.nav(URL)
    wait_ready(c)
    open_flash(c)


def search_open(c, word):
    c.ev("(function(){var q=document.querySelector('#fcSearchQ');if(!q)return;"
         "q.value=%s;q.dispatchEvent(new Event('input',{bubbles:true}));})()"
         % json.dumps(word))
    time.sleep(.25)
    click(c, ".fc-sug-row", .45)


def close_sheet(c):
    click(c, "#backdrop", .35)


def main():
    c = CDP()
    try:
        # ===== A. 首页 UI / 顺序 / 角标 / 复习量 =====
        DUE6 = ["apple", "banana", "cherry", "orange", "purple", "tea"]
        NEW6 = ["water", "sugar", "milk", "bread", "chair", "table"]
        words = {}
        for w in DUE6:
            words[w] = mk_due()
        for w in NEW6:
            words[w] = mk_new()
        seed(c, words, {"review_limit": 30}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        chk("顶栏显示今日已复习", text(c, "#topMeta"), "今日已复习 0")
        chk_true("搜索框在开始卡片上方", bool(c.ev(
            "(function(){var s=document.querySelector('.fc-search'),h=document.querySelector('.fc-hero');"
            "return !!(s&&h&&(s.compareDocumentPosition(h)&Node.DOCUMENT_POSITION_FOLLOWING));})()")))
        chk("开始按钮", text(c, "[data-act=fc-start]"), "开始复习")
        home = text(c, "#view")
        chk_true("首页显示设置复习量与待复习数量",
                 "设置复习量" in home and "待复习数量" in home and "30" in home and "12" in home,
                 home[:160])
        chk("复习顺序三选项", texts(c, ".fc-order-btn"), ["新词优先", "历史优先", "随机抽取"])
        chk("默认历史优先", text(c, ".fc-order-btn.on"), "历史优先")
        chk("角标显示待复习数", text(c, ".tab-badge"), "12")
        # 切换新词优先后开始, 池子应来自新词
        click(c, "[data-act=fc-order][data-order=new]", .3)
        chk("切换新词优先生效", state(c)["settings"].get("review_order"), "new")
        click(c, "[data-act=fc-start]", .4)
        act_list = today_day(c).get("fcAct") or []
        chk_true("新词优先抽到新词", len(act_list) == 5 and all(x in NEW6 for x in act_list), act_list)
        click(c, "[data-act=fc-home]", .5)

        # 历史优先(默认)
        seed(c, words, {"review_limit": 30}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        act_list = today_day(c).get("fcAct") or []
        chk_true("历史优先抽到到期词", len(act_list) == 5 and all(x in DUE6 for x in act_list), act_list)

        # 角标 100 / 99+
        seed(c, dict(("w%d" % i, mk_new()) for i in range(100)))
        chk("角标 100 正常显示", text(c, ".tab-badge"), "100")
        seed(c, dict(("w%d" % i, mk_new()) for i in range(101)))
        chk("角标大于 100 显示 99+", text(c, ".tab-badge"), "99+")

        # 复习量:设 10 背完后必须提高上限才能继续
        W15 = ["apple", "banana", "cherry", "orange", "purple", "tea", "water", "sugar",
               "milk", "bread", "chair", "table", "student", "teacher", "school"]
        seed(c, dict((w, mk_new()) for w in W15),
             {"review_limit": 10}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        home = text(c, "#view")
        chk_true("复习量 10 时待复习 10", "待复习数量10" in home.replace(" ", "").replace("\n", ""), home[:120])
        click(c, "[data-act=fc-start]", .4)
        for _ in range(10):
            pass_card(c)
        chk("背完 10 个今日已复习 10", today_rev(c), 10)
        chk("10 个到期后今日已复习顶栏同步", text(c, "#topMeta"), "今日已复习 10")
        click(c, "[data-act=fc-home]", .5)
        home = text(c, "#view")
        chk_true("名额满后待复习 0 且按钮提示上限",
                 "今日已达复习量" in text(c, "[data-act=fc-start]"), home[:160])
        click(c, "[data-act=fc-start]", .25)
        chk_true("名额满点击轻提示", toast_shown(c))
        click(c, "[data-act=fc-limit-inc]", .35)
        chk("提高复习量 5", state(c)["settings"].get("review_limit"), 15)
        home = text(c, "#view")
        chk_true("提高上限后待复习 5", "5词" in home.replace(" ", "").replace("\n", ""),
                 text(c, "#fcPendingNum"))
        chk("提高上限后可继续", text(c, "[data-act=fc-start]"), "开始复习")
        click(c, "[data-act=fc-start]", .4)
        day = today_day(c)
        chk("今天累计拉取 15 个词", len(day.get("fcPulled") or []), 15)
        chk("今天拉取词去重", len(set(day.get("fcPulled") or [])), 15)
        chk_true("继续卡片出现", has(c, ".fc-card"))

        # ===== B. 卡片形态 / 例句 / 点词弹卡 / 新词直接会 =====
        seed(c, {"time": mk_new()}, {"review_limit": 10}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        chk_true("初始卡有单词与音标", has(c, ".fc-word") and has(c, ".fc-phon"))
        chk_true("初始卡不显示判词按钮",
                 not has(c, "[data-act=fc-pass]") and not has(c, "[data-act=fc-fuzzy]")
                 and not has(c, "[data-act=fc-fail]"))
        chk_true("初始卡只有小字提示", has(c, ".fc-hint") and text(c, ".fc-hint") == "轻触查看翻译")
        chk_true("初始卡副栏显示今日剩余单词",
                 "今日剩余单词" in text(c, ".fc-bar") and text(c, ".fc-bar b") == "1",
                 text(c, ".fc-bar"))
        click(c, ".fc-card", .22)
        chk_true("看翻译后显示释义", has(c, ".fc-mean") and len(text(c, ".fc-mean")) > 1,
                 text(c, ".fc-mean"))
        chk("判词按钮顺序", texts(c, ".fc-jbtn"), ["会", "模糊", "不会"])
        chk_true("进度条在会按钮内", has(c, ".fc-jbtn.ok .fc-pbar"))
        chk("初始进度 0", c.ev("document.querySelector('.fc-jbtn.ok .fc-pbar').dataset.pct"), "0")
        exs = texts(c, ".fc-ex")
        chk_true("例句 1~2 条", 1 <= len(exs) <= 2, len(exs))
        if exs:
            import re
            counts = [len(re.findall(r"[A-Za-z]+(?:'[A-Za-z]+)?", x)) for x in exs]
            chk_true("每条例句不超过 30 词", all(n <= 30 for n in counts), counts)
        # 点例句里的词弹出单词卡
        first_exw = c.ev("(function(){var e=document.querySelector('.fc-exw');return e?e.dataset.fcExw:'';})()")
        chk_true("例句单词可点击", bool(first_exw), first_exw)
        click(c, ".fc-exw", .45)
        chk_true("点例句词弹出单词卡", has(c, "#sheet .sheet-word") and has(c, "#sheet .ws-sense"),
                 text(c, "#sheet .sheet-word"))
        close_sheet(c)
        chk_true("关掉单词卡仍在当前复习卡", has(c, ".fc-card") and has(c, "[data-act=fc-pass]"))
        click(c, "[data-act=fc-pass]", .45)
        r = rec(c, "time")
        chk("新词直接会今日已复习 1", today_rev(c), 1)
        chk("新词直接会排 3 天后", r.get("due"), add_days(3))
        chk("新词直接会阶梯 1", int(r.get("revLv") or 0), 1)
        chk_true("新词直接会清空当天进度",
                 int(r.get("fp") or 0) == 0 and r.get("fg") == TODAY, r)

        # ===== C. 进度规则 =====
        # 不会 20 -> 模糊 40 -> 会 75 -> 会 100 通过; 新词当天不会过, 排第二天
        seed(c, {"apple": mk_new()}, {"review_limit": 5}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        act(c, "[data-act=fc-fail]")
        chk("不会把进度设为 20", int(rec(c, "apple").get("fp") or 0), 20)
        chk("不会不增加今日已复习", today_rev(c), 0)
        chk("不会后当天到期", rec(c, "apple").get("due"), TODAY)
        act(c, "[data-act=fc-fuzzy]")
        chk("20 时模糊 +20 = 40", int(rec(c, "apple").get("fp") or 0), 40)
        act(c, "[data-act=fc-pass]")
        chk("40 时会 +35 = 75", int(rec(c, "apple").get("fp") or 0), 75)
        reveal(c)
        chk("75 时进度条在会按钮里", c.ev(
            "document.querySelector('.fc-jbtn.ok .fc-pbar').dataset.pct"), "75")
        act(c, "[data-act=fc-pass]")
        r = rec(c, "apple")
        chk("75 再会通过", today_rev(c), 1)
        chk("新词当天不会过排第二天", r.get("due"), add_days(1))
        chk("新词当天不会过阶梯保持 0", int(r.get("revLv") or 0), 0)

        # 模糊封顶 50, 超过 50 时 -10, 最后两次会通过; 模糊通过排 2 天且阶梯不变
        seed(c, {"banana": mk_new()}, {"review_limit": 5}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        for want in (20, 40, 50, 50):
            act(c, "[data-act=fc-fuzzy]")
            chk("模糊进度 %d" % want, int(rec(c, "banana").get("fp") or 0), want)
        act(c, "[data-act=fc-pass]")
        chk("50 时会到 85", int(rec(c, "banana").get("fp") or 0), 85)
        act(c, "[data-act=fc-fuzzy]")
        chk("85 时模糊 -10 = 75", int(rec(c, "banana").get("fp") or 0), 75)
        act(c, "[data-act=fc-pass]")
        r = rec(c, "banana")
        chk("模糊路径两次会后通过", today_rev(c), 1)
        chk("新词模糊通过排 2 天", r.get("due"), add_days(2))
        chk("新词模糊通过阶梯不前进", int(r.get("revLv") or 0), 0)
        chk("模糊标记保留", int(r.get("ff") or 0), 0)

        # 高进度点不会直接重置 20
        seed(c, {"cherry": mk_new()}, {"review_limit": 5}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-pass]")
        chk("不会前进度 75", int(rec(c, "cherry").get("fp") or 0), 75)
        act(c, "[data-act=fc-fail]")
        chk("高进度不会重置为 20", int(rec(c, "cherry").get("fp") or 0), 20)
        act(c, "[data-act=fc-pass]")
        chk("重置后 20+35=55", int(rec(c, "cherry").get("fp") or 0), 55)
        act(c, "[data-act=fc-pass]")
        chk("重置后 55+35=90", int(rec(c, "cherry").get("fp") or 0), 90)
        act(c, "[data-act=fc-pass]")
        chk("重置后第三次会通过", today_rev(c), 1)

        # ===== D. 间隔阶梯 3 / 7 / 30 / 60 与复习不会 / 模糊 =====
        seed(c, {"schedule": mk_new()}, {"review_limit": 10}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        pass_card(c)
        chk("第 1 次直接会 3 天", rec(c, "schedule").get("due"), add_days(3))
        for want_days, want_lv in ((7, 2), (30, 3), (60, 3), (60, 3)):
            next_day(c, "schedule")
            click(c, "[data-act=fc-start]", .4)
            pass_card(c)
            r = rec(c, "schedule")
            chk("下一次直接会 %d 天" % want_days, r.get("due"), add_days(want_days))
            chk("阶梯到 %d" % want_lv, int(r.get("revLv") or 0), want_lv)

        # 复习时不会, 三次会后排 3 天, 下一次直接会 7 天
        seed(c, {"develop": mk_new()}, {"review_limit": 10}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        pass_card(c)
        next_day(c, "develop")
        click(c, "[data-act=fc-start]", .4)
        act(c, "[data-act=fc-fail]")
        chk("复习不会也先到 20", int(rec(c, "develop").get("fp") or 0), 20)
        act(c, "[data-act=fc-pass]")
        act(c, "[data-act=fc-pass]")
        act(c, "[data-act=fc-pass]")
        r = rec(c, "develop")
        chk("复习不会后三次会通过", today_rev(c), 1)
        chk("复习不会后学完排 3 天", r.get("due"), add_days(3))
        chk("复习不会后阶梯置 1", int(r.get("revLv") or 0), 1)
        next_day(c, "develop")
        click(c, "[data-act=fc-start]", .4)
        pass_card(c)
        chk("之后下次直接会排 7 天", rec(c, "develop").get("due"), add_days(7))

        # 复习时模糊: 按 7 天的 0.6 = 4 天提前, 阶梯不变
        seed(c, {"protect": mk_new()}, {"review_limit": 10}, {TODAY: {"words": 0, "checks": 0}})
        open_flash(c)
        click(c, "[data-act=fc-start]", .4)
        pass_card(c)
        next_day(c, "protect")
        click(c, "[data-act=fc-start]", .4)
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-fuzzy]")
        act(c, "[data-act=fc-pass]")
        act(c, "[data-act=fc-pass]")
        r = rec(c, "protect")
        chk("复习模糊通过", today_rev(c), 1)
        chk("复习模糊按 7*0.6=4 天", r.get("due"), add_days(4))
        chk("复习模糊阶梯不前进", int(r.get("revLv") or 0), 1)

        # ===== E. 当天标过不会的词直接进当天待复习(名额满也额外进) =====
        done10 = {}
        for w in ["apple", "banana", "cherry", "orange", "purple", "tea",
                  "water", "sugar", "milk", "bread"]:
            done10[w] = mk_due(lv=1, fg=TODAY, due=add_days(3), fd=TODAY, fp=0)
        done10["appointment"] = mk_new()
        seed(c, done10, {"review_limit": 10},
             {TODAY: {"words": 0, "checks": 0, "rev": 10, "fcPulled": list(done10.keys())[:10]}})
        open_flash(c)
        chk("名额满时初始待复习 0", text(c, "#fcPendingNum"), "0词")
        search_open(c, "disappointing")
        click(c, "#sheet [data-sheet-act=no]", .35)
        close_sheet(c)
        reload(c)
        open_flash(c)
        r = rec(c, "disappoint")
        chk("文章标不会立即当天到期", r.get("due"), TODAY)
        chk("文章标不会进度 20", int(r.get("fp") or 0), 20)
        chk("文章标不会标记 fm", int(r.get("fn") or 0), 1)
        chk_true("当天不会词额外进待复习", "1词" in text(c, "#fcPendingNum").replace(" ", ""),
                 text(c, "#fcPendingNum"))
        chk("顶栏仍是今日已复习 10", text(c, "#topMeta"), "今日已复习 10")
        click(c, "[data-act=fc-start]", .4)
        chk_true("额外词排进卡片", text(c, ".fc-word").lower() == "disappoint", text(c, ".fc-word"))
        click(c, ".fc-card", .2)
        chk("当天不会词卡片带 20% 进度", c.ev(
            "document.querySelector('.fc-jbtn.ok .fc-pbar').dataset.pct"), "20")

        chk("运行错误", c.errors, [])
        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()
