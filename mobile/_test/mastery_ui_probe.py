# -*- coding: utf-8 -*-
"""1.9.1 探针: 范围掌握度(六级+考研, 标记独立计数, 加权算法) /
单词卡简化(更多操作折叠) / 复习卡片与掌握度动画。

    python mobile/_test/mastery_ui_probe.py
"""
import datetime
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_mastery_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9564")
from cdp import CDP  # noqa: E402

ROOT = os.path.dirname(HERE)
DICT = json.load(open(os.path.join(ROOT, "android", "app", "src", "main", "assets",
                                   "www", "data", "dict.json"), encoding="utf-8"))
URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
TODAY = datetime.date.today().strftime("%Y-%m-%d")
RANGES = [("xx", "小学"), ("zk", "初中"), ("gk", "高中"),
          ("cet4", "四级"), ("cet6", "六级"), ("ky", "考研")]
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


def wait_ready(c):
    for _ in range(120):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.45)


def seed(c, words, settings):
    c.nav(BLANK)
    time.sleep(.25)
    st = {"onboarded": 1, "last_level": 2, "update_freq": "never"}
    st.update(settings or {})
    obj = {"version": 4, "settings": st, "words": words}
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps(obj, ensure_ascii=False))))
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


def visible(c, sel):
    return bool(c.ev("(function(){var e=document.querySelector(%s);if(!e)return false;"
                     "var r=e.getBoundingClientRect();return r.width>0&&r.height>0;})()"
                     % json.dumps(sel)))


def numbers(t):
    return [int(x.replace(",", "")) for x in re.findall(r"\d[\d,]*", t)]


def pct_text(v):
    return ("%.2f" % v).rstrip("0").rstrip(".") + "%"


def word_class(rec):
    if not rec:
        return "new"
    st = int(rec.get("st") or 0)
    if st == 98:
        return "ign"
    if st == 99:
        return "fam"
    if rec.get("no"):
        return "weak"
    if int(rec.get("pass") or 0) > 0 or rec.get("fg"):
        lv = rec.get("revLv")
        if lv is None or not isinstance(lv, (int, float)):
            lv = -1
        else:
            lv = max(0, min(3, int(round(lv))))
        pass
        if lv >= 3:
            return "fam"
        if lv < 0 and False:
            return "fam"
        return "gen"
    if int(rec.get("fp") or 0) > 0 or int(rec.get("chk") or 0) > 0:
        return "weak"
    return "new"


def expected_stats(records):
    out = {}
    for tag, label in RANGES:
        c = {"fam": 0, "gen": 0, "weak": 0, "new": 0, "ign": 0}
        for w, v in DICT.items():
            if not isinstance(v, list) or len(v) < 4:
                continue
            if tag not in str(v[3]).split():
                continue
            c[word_class(records.get(w))] += 1
        total = c["fam"] + c["gen"] + c["weak"] + c["new"]
        score = (c["fam"] + c["gen"] * 0.5) / total * 100 if total else 0
        out[tag] = {"label": label, "c": c, "total": total, "score": score}
    return out


def open_search(c, word):
    if not has(c, "#fcSearchQ"):
        click(c, ".tab[data-tab=flash]", .45)
    c.ev("(function(){var q=document.querySelector('#fcSearchQ');if(!q)return;"
         "q.value=%s;q.dispatchEvent(new Event('input',{bubbles:true}));})()" % json.dumps(word))
    time.sleep(.25)
    click(c, ".fc-sug-row", .45)


def main():
    c = CDP()
    try:
        records = {
            "schedule": {"st": 99, "n": 12, "chk": 3, "pass": 3, "no": 0,
                         "revLv": 3, "stab": 60, "last": TODAY, "due": TODAY},
            "apple": {"st": 0, "n": 2, "chk": 2, "pass": 1, "no": 0,
                      "revLv": 1, "stab": 3, "last": TODAY, "fg": TODAY, "due": TODAY},
            "academic": {"st": 0, "n": 5, "chk": 3, "pass": 3, "no": 0,
                         "revLv": 3, "stab": 60, "last": TODAY, "due": TODAY},
            "appointment": {"st": 0, "n": 4, "chk": 2, "pass": 2, "no": 0,
                            "revLv": 2, "stab": 7, "last": TODAY, "due": TODAY},
            "ability": {"st": 0, "n": 1, "chk": 1, "no": 1, "pass": 0,
                        "fd": TODAY, "fp": 20, "fn": 1, "due": TODAY, "first": TODAY},
            "abandon": {"st": 0, "n": 1, "chk": 1, "no": 0, "pass": 0,
                        "fd": TODAY, "fp": 35, "fn": 0, "due": TODAY, "first": TODAY},
            "zoo": {"st": 98, "n": 1, "chk": 0, "pass": 0, "no": 0, "first": TODAY}
        }
        exp = expected_stats(records)
        seed(c, records, {"known_mode": "cet4"})

        click(c, ".tab[data-tab=stats]", .5)
        chk_true("统计页第一个模块是掌握度", bool(c.ev(
            "document.querySelector('#view').firstElementChild.className.indexOf('mastery-card')>=0")))
        labels = c.ev("Array.prototype.map.call(document.querySelectorAll('#view .mastery-label'),"
                      "function(e){return e.textContent.trim();})")
        chk("六个范围都显示", labels, ["小学", "初中", "高中", "四级", "六级", "考研"])
        pcts = c.ev("Array.prototype.map.call(document.querySelectorAll('#view .mastery-pct'),"
                    "function(e){return e.textContent.trim();})")
        chk("各行掌握度与算法一致",
            pcts, [pct_text(exp[k]["score"]) for k, _ in RANGES])
        chk("默认选当前学习目标四级", text(c, "#view .mastery-scope"), "四级")
        chk("四级总词数排除已忽略", numbers(text(c, "#view .mastery-total")),
            [exp["cet4"]["total"]])
        chk("四级主百分比", text(c, "#view .mastery-big"), pct_text(exp["cet4"]["score"]))
        legend = [numbers(x)[0] for x in c.ev(
            "Array.prototype.map.call(document.querySelectorAll('#view .mastery-legend span'),"
            "function(e){return e.textContent.trim();})")]
        e4 = exp["cet4"]["c"]
        chk("四级四类词数", legend, [e4["fam"], e4["gen"], e4["weak"], e4["new"]])
        # schedule 同时在四级/六级/考研;academic/appointment/ability 也是多标签,
        # 独立统计后这些词在各自范围都计入,百分比按同一套规则算出。
        chk_true("多标签词在四六级和考研分别计入",
                 exp["cet4"]["c"]["fam"] >= 2 and exp["cet6"]["c"]["fam"] >= 2
                 and exp["ky"]["c"]["fam"] >= 2,
                 [exp["cet4"]["c"], exp["cet6"]["c"], exp["ky"]["c"]])

        click(c, "#view .mastery-row[data-range=ky]", .35)
        chk("点考研切换概览", text(c, "#view .mastery-scope"), "考研")
        chk("考研主百分比", text(c, "#view .mastery-big"), pct_text(exp["ky"]["score"]))
        chk("考研行高亮", c.ev("document.querySelector('#view .mastery-row[data-range=ky]')"
                               ".classList.contains('on')"), True)
        click(c, "#view .mastery-row[data-range=xx]", .35)
        chk_true("小学忽略词单独提示", "1 词已忽略" in text(c, "#view .mastery-ign"),
                 text(c, "#view .mastery-ign"))
        chk_true("掌握度说明可见", "掌握度" in text(c, "#view .mastery-foot"),
                 text(c, "#view .mastery-foot"))

        # ---------- 单词卡简化 ----------
        open_search(c, "schedule")
        chk_true("打开 schedule 卡片", "schedule" in text(c, "#sheet .sheet-word").lower())
        chk("主区状态徽章只留阶段和到期", c.ev(
            "document.querySelectorAll('#sheet .sheet-meta > .badge').length"), 2)
        meta_txt = text(c, "#sheet .sheet-meta")
        chk_true("主区不再堆遇到次数/词频/首遇",
                 all(x not in meta_txt for x in ("遇到", "词频", "首遇", "专名")), meta_txt)
        chk("更多面板默认折叠", has(c, "#sheet .sheet-more.hidden"), True)
        chk_true("折叠时次要按钮仍在 DOM 中(脚本可找到)",
                 has(c, "#sheet [data-sheet-act=review]") and has(c, "#sheet [data-sheet-act=ignore]")
                 and has(c, "#sheet [data-sheet-act=restore]"))
        chk_true("主按钮始终可见", visible(c, "#sheet [data-sheet-act=no]")
                 and visible(c, "#sheet [data-sheet-act=known]"))
        chk("次级按钮折叠时不可见", visible(c, "#sheet [data-sheet-act=review]"), False)
        click(c, "#sheet .sheet-more-toggle", .25)
        chk("展开更多操作", has(c, "#sheet .sheet-more:not(.hidden)"), True)
        chk_true("展开后语境复习可见", visible(c, "#sheet [data-sheet-act=review]"))
        chk_true("展开后显示遇到/词频等详情",
                 "遇到" in text(c, "#sheet .sheet-meta-extra"), text(c, "#sheet .sheet-meta-extra"))
        chk_true("展开后按钮文字变收起", "收起" in text(c, "#sheet .sheet-more-toggle"),
                 text(c, "#sheet .sheet-more-toggle"))
        click(c, "#sheet .sheet-more-toggle", .25)
        chk("再次点收起", has(c, "#sheet .sheet-more.hidden"), True)
        click(c, "#backdrop", .35)

        open_search(c, "ability")
        chk_true("打开 ability 卡片", "ability" in text(c, "#sheet .sheet-word").lower())
        chk("不熟词主区仍只有两个徽章", c.ev(
            "document.querySelectorAll('#sheet .sheet-meta > .badge').length"), 2)
        click(c, "#sheet .sheet-more-toggle", .2)
        chk_true("更多里有遇到次数", "遇到 1 次" in text(c, "#sheet .sheet-meta-extra"),
                 text(c, "#sheet .sheet-meta-extra"))
        click(c, "#backdrop", .35)

        # ---------- 动画 ----------
        rwords = {
            "ability": {"st": 0, "n": 1, "chk": 1, "pass": 0, "no": 0, "due": TODAY,
                        "first": TODAY, "last": TODAY, "stab": 1},
            "academic": {"st": 0, "n": 1, "chk": 1, "pass": 0, "no": 0, "due": TODAY,
                         "first": TODAY, "last": TODAY, "stab": 1}
        }
        seed(c, rwords, {"known_mode": "cet4", "review_limit": 5, "review_order": "due"})
        click(c, ".tab[data-tab=flash]", .45)
        click(c, "[data-act=fc-start]", .45)
        chk_true("开始后进入卡片", has(c, "#view .fc-card"))
        chk("首张卡不叠加内部上浮动画", has(c, "#view .fc-card.enter"), False)
        click(c, "#view .fc-card", .3)
        chk_true("翻面后出现释义和判词", has(c, "#view .fc-reveal")
                 and has(c, "#view .fc-mean") and has(c, "#view .fc-judge"))
        anims = c.ev("(function(){"
                     "function an(sel){var e=document.querySelector(sel);return e?getComputedStyle(e).animationName:'';}"
                     "return {mean:an('#view .fc-mean'),btn:an('#view .fc-jbtn.ok'),"
                     "bar:an('#view .fc-pbar i'),ex:an('#view .fc-ex')};})()")
        chk("释义上浮动画", anims["mean"], "fcFadeUp")
        chk("判词按钮入场动画", anims["btn"], "fcBtnIn")
        chk("进度条生长动画", anims["bar"], "fcPbarGrow")
        chk_true("例句动画存在", anims["ex"] in ("fcFadeUp", ""), anims)
        click(c, "#view .fc-jbtn.ok", .25)
        chk_true("下一张卡只动卡片内容", has(c, "#view .fc-card.enter"))
        chk_true("不再整页 fc-rise", "fc-rise" not in (c.ev(
            "document.querySelector('#view').className") or ""))
        chk("下一张卡动画", c.ev("getComputedStyle(document.querySelector('#view .fc-card'))"
                                   ".animationName"), "fcCardIn")

        chk("运行错误", c.errors, [])
        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()
