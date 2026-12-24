# -*- coding: utf-8 -*-
"""1.9.0 单词卡探针: 汉字词性、词形变化、相关词、相关词可点开。

    python mobile/_test/word_card_probe.py
"""
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_wc_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9562")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
STORE = "ldleRead.mobile.v1"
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


def click(c, sel, wait=.3):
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


def open_search(c, word):
    if not has(c, "#fcSearchQ"):
        click(c, ".tab[data-tab=flash]", .45)
    c.ev("(function(){var q=document.querySelector('#fcSearchQ');if(!q)return;"
         "q.value=%s;q.dispatchEvent(new Event('input',{bubbles:true}));})()" % json.dumps(word))
    time.sleep(.25)
    click(c, ".fc-sug-row", .45)


def close_sheet(c):
    click(c, "#backdrop", .35)


def main():
    c = CDP()
    try:
        c.nav(URL)
        for _ in range(120):
            if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                    ".classList.contains('hidden') && document.querySelector('.tab'))"):
                break
            time.sleep(.1)
        time.sleep(.5)

        # schedule: 名词 + 动词中文标签, 词形变化有动词变化/复数, 相关词可点
        open_search(c, "schedule")
        chk_true("打开 schedule 单词卡", "schedule" in text(c, "#sheet .sheet-word"),
                 text(c, "#sheet .sheet-word"))
        poses = texts(c, "#sheet .ws-pos")
        chk_true("词性显示为汉字 名/动", "名" in poses and "动" in poses and "a." not in poses, poses)
        mean = text(c, "#sheet .ws-mean")
        chk_true("释义区不出现英文词性缩写",
                 not re.search(r"(?:^|\s)(?:n|v|vt|vi|a|adj|adv)\.\s", mean), mean[:80])
        forms = texts(c, "#sheet .ws-form-row")
        chk_true("词形变化含动词变化与复数",
                 any("动词变化" in x and "scheduled" in x and "scheduling" in x and "schedules" in x for x in forms)
                 and any("复数" in x and "schedules" in x for x in forms), forms)
        rels = texts(c, "#sheet .ws-rel-w")
        chk_true("相关词有内容", len(rels) > 0, rels[:6])
        if rels:
            first_rel = c.ev("document.querySelector('#sheet .ws-rel').dataset.w")
            click(c, "#sheet .ws-rel", .45)
            chk_true("点相关词打开对应单词卡", first_rel in text(c, "#sheet .sheet-word").lower(),
                     [first_rel, text(c, "#sheet .sheet-word")])
            close_sheet(c)
        else:
            close_sheet(c)

        # disappointing → head disappoint, 动 标签; 词形有 disappointed/disappointing/disappoints
        open_search(c, "disappointing")
        poses = texts(c, "#sheet .ws-pos")
        chk_true("disappointing 归到 disappoint 且词性为 动", "动" in poses, poses)
        chk_true("disappointing 词形齐全",
                 "disappointed" in text(c, "#sheet .ws-forms")
                 and "disappointing" in text(c, "#sheet .ws-forms")
                 and "disappoints" in text(c, "#sheet .ws-forms"),
                 text(c, "#sheet .ws-forms"))
        rels2 = texts(c, "#sheet .ws-rel-w")
        chk_true("disappoint 相关词含同根词", "disappointment" in rels2, rels2[:6])
        close_sheet(c)

        # beautiful: 形容词显示 形, 不是 a./adj.
        open_search(c, "beautiful")
        poses = texts(c, "#sheet .ws-pos")
        chk_true("beautiful 词性显示 形", "形" in poses, poses)
        mean = text(c, "#sheet .ws-mean")
        chk_true("beautiful 释义无 a./adj.",
                 not re.search(r"(?:^|\s)(?:a|adj)\.\s", mean), mean[:80])
        close_sheet(c)

        # good: 比较级 / 最高级
        open_search(c, "good")
        forms = texts(c, "#sheet .ws-form-row")
        chk_true("good 词形有比较级 better / 最高级 best",
                 any("比较级" in x and "better" in x for x in forms)
                 and any("最高级" in x and "best" in x for x in forms), forms)
        close_sheet(c)

        # appointment: 相关词含 appoint, 点开可切换
        open_search(c, "appointment")
        rels3 = texts(c, "#sheet .ws-rel-w")
        chk_true("appointment 相关词含 appoint", "appoint" in rels3, rels3[:6])
        if "appoint" in rels3:
            click(c, "#sheet .ws-rel[data-w=appoint]", .45)
            chk_true("从相关词跳到 appoint", "appoint" in text(c, "#sheet .sheet-word").lower(),
                     text(c, "#sheet .sheet-word"))
        close_sheet(c)

        chk("运行错误", c.errors, [])
        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()
