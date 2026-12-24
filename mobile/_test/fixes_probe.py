# -*- coding: utf-8 -*-
"""1.9.1.1 修复回归探针:
- 接着读浮条只在阅读/书架列表页显示;其他页与正文页隐藏;快速连点不叠节点;
- 单词卡句内词性:第三人称单数谓语判动词,vt/vi 合并成一行「动」并正确高亮;
- 相关词过滤词形变化;相关词跳转有返回按钮,支持逐级返回,安卓返回键先退历史。
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_fix_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9566")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html?posdebug=1&dictdebug=1"
BLANK = "http://127.0.0.1:8765/app.css"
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


def click(c, sel, wait=.35):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def ev(c, js):
    return c.ev(js)


def boot(c):
    try:
        c.call("Emulation.setTouchEmulationEnabled", enabled=False)
    except Exception:
        pass
    try:
        c.ev("window.__probeMark = 1")
    except Exception:
        pass
    c.nav(URL)
    for _ in range(150):
        try:
            if c.ev("typeof window.__probeMark === 'undefined' && "
                    "!document.querySelector('#app').classList.contains('hidden')"):
                break
        except Exception:
            pass
        time.sleep(.15)
    time.sleep(.7)
    try:
        c.call("Emulation.setTouchEmulationEnabled", enabled=True, maxTouchPoints=5)
    except Exception:
        pass


PILL_JS = """(function(){
  var el = document.querySelector('#contPill');
  if (!el) return null;
  var card = el.querySelector('.cont-card'), rail = el.querySelector('.cont-rail');
  function op(n){ return n ? Math.round((+getComputedStyle(n).opacity || 0) * 100) / 100 : -1; }
  function pe(n){ return n ? getComputedStyle(n).pointerEvents : ''; }
  var r = el.getBoundingClientRect();
  return {
    hidden: el.classList.contains('hidden'),
    isCard: el.classList.contains('is-card'),
    isRail: el.classList.contains('is-rail'),
    cardN: el.querySelectorAll('.cont-card').length,
    railN: el.querySelectorAll('.cont-rail').length,
    childN: el.children.length,
    opCard: op(card), opRail: op(rail),
    peCard: pe(card), peRail: pe(rail),
    left: Math.round(r.left), top: Math.round(r.top),
    w: Math.round(r.width), h: Math.round(r.height),
    pOpacity: Math.round((+getComputedStyle(el).opacity || 0) * 100) / 100,
    pTransform: getComputedStyle(el).transform
  };
})()"""


def pill(c):
    return ev(c, PILL_JS)


def shown_card(c):
    p = pill(c)
    return (p and not p["hidden"] and p["isCard"] and not p["isRail"]
            and p["opCard"] > .9 and p["opRail"] < .1 and p["peCard"] == "auto")


def hidden_pill(c):
    p = pill(c)
    return p and p["hidden"] and p["pOpacity"] < .05


def word(c):
    return ev(c, "(function(){var e=document.querySelector('#sheet .sheet-word');"
                "return e?e.textContent.trim():'';})()")


def words(c):
    return ev(c, "Array.prototype.map.call(document.querySelectorAll('#sheet .sheet-word'),"
              "function(e){return e.textContent.trim();})") or []


def texts(c, sel):
    return ev(c, "Array.prototype.map.call(document.querySelectorAll(%s),"
              "function(e){return e.textContent.trim();})" % json.dumps(sel)) or []


def main():
    c = CDP()
    try:
        c.nav(BLANK)
        time.sleep(.35)
        c.ev("localStorage.setItem(%r,%r)" % (
            STORE, json.dumps({"version": 4, "settings": {"onboarded": 1,
                                                          "last_level": 5,
                                                          "update_freq": "never"}},
                              ensure_ascii=False)))
        boot(c)

        print("== 1 浮条只显示在阅读页 ==")
        p = pill(c)
        chk_true("还没读过文章时隐藏", p and p["hidden"], p)
        chk("初始只有一个卡片节点和一个窄条节点",
            [p["cardN"], p["railN"], p["childN"]], [1, 1, 2])

        click(c, "#view .art", 1.0)
        chk_true("进正文后隐藏", hidden_pill(c), pill(c))
        ev(c, "window.appBack()")
        time.sleep(1.0)
        p = pill(c)
        chk_true("回阅读页显示展开卡片", shown_card(c), p)
        chk_true("卡片贴右边", p["left"] + p["w"] >= ev(c, "window.innerWidth") - 1, p)

        print("\n== 2 快速连点收起/展开不叠层 ==")
        refH = p["h"]
        for i in range(10):
            click(c, "#contPill [data-act='cont-fold']", .03)
            click(c, "#contPill [data-act='cont-open']", .03)
        time.sleep(.8)
        p = pill(c)
        chk_true("连点后恢复卡片且不透明", shown_card(c), p)
        chk("节点仍然各一个", [p["cardN"], p["railN"], p["childN"]], [1, 1, 2])
        chk_true("不会同时挂两个形态类", not (p["isCard"] and p["isRail"]), p)
        chk_true("卡片高度稳定", abs(p["h"] - refH) <= 2, [refH, p["h"]])

        click(c, "#contPill [data-act='cont-fold']", .5)
        p = pill(c)
        chk_true("点收起后是窄条", not p["hidden"] and p["isRail"] and not p["isCard"]
                 and p["opRail"] > .9 and p["opCard"] < .1, p)
        chk_true("窄条高度跟卡片一致", abs(p["h"] - refH) <= 2, [refH, p["h"]])

        print("\n== 3 其他界面与正文一律隐藏 ==")
        click(c, ".tab[data-tab='stats']", .9)
        chk_true("统计页隐藏", hidden_pill(c), pill(c))
        click(c, ".tab[data-tab='me']", .9)
        chk_true("我的页隐藏", hidden_pill(c), pill(c))
        click(c, "[data-act='go-set']", .9)
        chk_true("设置页隐藏", hidden_pill(c), pill(c))
        click(c, ".tab[data-tab='flash']", .9)
        chk_true("复习页隐藏", hidden_pill(c), pill(c))
        click(c, ".tab[data-tab='read']", .9)
        chk_true("回阅读页重新展开卡片", shown_card(c) and not pill(c)["isRail"], pill(c))
        click(c, "#view .art", 1.0)
        chk_true("正文页隐藏", hidden_pill(c), pill(c))
        ev(c, "window.appBack()")
        time.sleep(1.0)
        chk_true("退出正文回阅读页又显示", shown_card(c), pill(c))

        print("\n== 4 句内词性:第三人称单数谓语 ==")
        cases = [
            ("The fire burns brightly.", "burn", "v"),
            ("The fire burns the wood.", "burn", "v"),
            ("Water boils at 100 degrees.", "boil", "v"),
            ("The burn left a scar.", "burn", "n"),
            ("The burns healed quickly.", "burn", "n"),
        ]
        for sent, w, want in cases:
            got = ev(c, "window.__posGuess(%s,%s)" % (json.dumps(sent), json.dumps(w)))
            chk("%s -> %s" % (sent, want), got, want)

        print("\n== 5 单词卡释义合并与高亮 ==")
        ev(c, "window.__dictOpen('burn','The fire burns brightly.')")
        time.sleep(.45)
        chk_true("打开 burn 卡片", "burn" in word(c).lower(), word(c))
        chk("语境提示为本句里作动词", "本句里作动词",
            ev(c, "(document.querySelector('#sheet .pos-note')||{}).textContent||''"))
        labels = texts(c, "#sheet .ws-sense .ws-pos")
        chk_true("burn 释义把 vt/vi 合并成一行动", labels.count("动") == 1 and "名" in labels,
                 labels)
        chk("高亮行是 动", texts(c, "#sheet .ws-sense.on .ws-pos"), ["动"])
        chk_true("高亮行说明含燃烧义",
                 any(x in " ".join(texts(c, "#sheet .ws-sense.on .ws-txt"))
                     for x in ("烧", "燃")),
                 texts(c, "#sheet .ws-sense.on .ws-txt"))
        ev(c, "window.__dictOpen('burn','The burn left a scar.')")
        time.sleep(.45)
        chk("名词语境提示为本句里作名词", "本句里作名词",
            ev(c, "(document.querySelector('#sheet .pos-note')||{}).textContent||''"))
        chk("名词语境高亮行是 名", texts(c, "#sheet .ws-sense.on .ws-pos"), ["名"])

        ev(c, "window.appBack()")
        time.sleep(.4)
        ev(c, "window.__dictOpen('impress','')")
        time.sleep(.4)
        imp = texts(c, "#sheet .ws-sense .ws-pos")
        chk_true("impress 不再出现重复词性行", len(imp) == len(set(imp)) and "动" in imp, imp)

        print("\n== 6 相关词过滤变形词与返回按钮 ==")
        ev(c, "window.appBack()")
        time.sleep(.4)
        ev(c, "window.__dictOpen('burn','The fire burns brightly.')")
        time.sleep(.45)
        rels = texts(c, "#sheet .ws-rel-w")
        chk_true("相关词有 burner", "burner" in rels, rels)
        chk_true("相关词不含 burned/burning/burns",
                 not any(x in rels for x in ("burned", "burning", "burns")), rels)
        chk_true("根单词卡没有返回按钮", not ev(c, "!!document.querySelector('#sheet .sheet-back')"))

        click(c, "#sheet .ws-rel[data-w='burner']", .45)
        chk_true("点 burner 打开 burner", "burner" in word(c).lower(), word(c))
        chk_true("burner 卡片出现返回按钮",
                 ev(c, "!!document.querySelector('#sheet .sheet-back')"))
        chk("返回按钮文案", texts(c, "#sheet .sheet-back"), ["‹ 返回"])

        ev(c, "window.appBack()")
        time.sleep(.4)
        chk_true("系统返回先回上一词 burn", "burn" in word(c).lower() and len(words(c)) == 1,
                 words(c))
        chk("返回后仍保留原句词性提示", "本句里作动词",
            ev(c, "(document.querySelector('#sheet .pos-note')||{}).textContent||''"))
        chk_true("回到根词后返回按钮消失",
                 not ev(c, "!!document.querySelector('#sheet .sheet-back')"))
        chk_true("返回后单词卡仍打开",
                 not ev(c, "document.querySelector('#sheet').classList.contains('hidden')"))

        print("\n== 7 多级返回与关闭后清空历史 ==")
        click(c, "#sheet .ws-rel[data-w='burner']", .45)
        click(c, "#sheet .ws-rel[data-w='burn']", .45)
        chk_true("二级跳到 burn 仍有返回", "burn" in word(c).lower()
                 and ev(c, "!!document.querySelector('#sheet .sheet-back')"), word(c))
        ev(c, "window.appBack()")
        time.sleep(.35)
        chk_true("第一次返回 burner", "burner" in word(c).lower(), word(c))
        ev(c, "window.appBack()")
        time.sleep(.35)
        chk_true("第二次返回原 burn", "burn" in word(c).lower(), word(c))
        chk_true("栈空后无返回按钮",
                 not ev(c, "!!document.querySelector('#sheet .sheet-back')"))
        ev(c, "window.appBack()")
        time.sleep(.45)
        chk_true("再按返回关闭单词卡",
                 ev(c, "document.querySelector('#sheet').classList.contains('hidden')"))

        ev(c, "window.__dictOpen('burner','')")
        time.sleep(.45)
        chk_true("关掉重开后历史清空",
                 not ev(c, "!!document.querySelector('#sheet .sheet-back')"))
        ev(c, "window.appBack()")
        time.sleep(.4)

        chk("运行错误", c.errors, [])
        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()
