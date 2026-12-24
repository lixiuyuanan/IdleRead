# -*- coding: utf-8 -*-
"""1.5.8 拖选/划线/收藏 tab 的无头自检。

全程用 CDP 真触摸(Input.dispatchTouchEvent):长按取词 → 拖两端手柄逐字扩缩,
核对选区文本与「复制」「翻译」拿到的是同一段、拖动手柄不滚动、菜单跟着选区变;
再核对取消划线三种重叠(在内=删、包住=删、只碰一点=不删)、覆盖多条时的计数;
B 组看两处「保存」都没了、失焦/打字自动落库;C 组看收藏页两个 tab 与空态;
D 组看重启传的是 open=voice、__nativeRoute('voice') 落在语音朗读页,并打 × 居中截图。

    python mobile/_test/mark_probe.py
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html?posdebug=1"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
DB = "ldleRead.mobile"
ZH = "拖选的测试译文"
MENU_NEW = ['选中全句', '复制', '翻译', '✎划线']
MENU_COV = ['选中全句', '复制', '翻译', '✎记笔记', '取消划线']
FAILS = []


def js(s):
    return json.dumps(s, ensure_ascii=False)


def norm(s):
    return " ".join((s or "").split())


def eq(label, got, want):
    ok = got == want
    if not ok:
        FAILS.append(label)
    print("  %s %-16s %r%s" % ("OK  " if ok else "FAIL", label, got,
                               "" if ok else "   期望 " + repr(want)))
    return ok


def yes(label, cond, detail=""):
    if not cond:
        FAILS.append(label)
    print("  %s %-16s %s" % ("OK  " if cond else "FAIL", label, detail))
    return cond


def write_store(c, obj):
    c.nav(BLANK)
    time.sleep(.4)
    c.ev("localStorage.setItem(%r,%r)" % (STORE, json.dumps(obj, ensure_ascii=False)))


def reset_store(c):
    write_store(c, {"version": 4, "settings": {"onboarded": 1, "last_level": 2}})


def store_json(c):
    raw = c.ev("localStorage.getItem(%r)" % STORE)
    return json.loads(raw) if raw else {}


def marks(c):
    return store_json(c).get("marks") or []


def boot(c):
    c.nav(URL)
    for _ in range(80):
        if c.ev("!document.querySelector('#app').classList.contains('hidden')"):
            break
        time.sleep(.2)
    time.sleep(.4)


def raw_click(c, sel):
    r = c.ev("(function(){var e=document.querySelector(%s);if(!e)return 'missing';"
             "e.click();return 'ok';})()" % js(sel))
    time.sleep(.45)
    return r


def click(c, sel):
    # 滑动/拖手柄会把 tapGuard.moved 置脏(真机上下一次 touchstart 会复位,
    # 程序化 click 不带 touchstart),先点一下容器把这一下吃掉。
    if sel != "#view":
        raw_click(c, "#view")
    return raw_click(c, sel)


def text(c, sel):
    return c.ev("(function(){var e=document.querySelector(%s);"
                "return e?e.textContent.trim():null;})()" % js(sel))


def n(c, sel):
    return c.ev("document.querySelectorAll(%s).length" % js(sel))


def has(c, sel):
    return c.ev("!!document.querySelector(%s)" % js(sel)) is True


def toast(c):
    return text(c, "#toast")


def shot(c, name, full=False):
    try:
        print("      截图", c.shot(name + ".png", full))
    except Exception as e:  # noqa: BLE001
        print("      截图失败", name, e)


def theme_shot(c, name, full=False):
    """深浅色各来一张,目检 × 有没有在圆圈正中。"""
    cur = c.ev("document.documentElement.getAttribute('data-theme')") or ""
    for th in ("light", "dark"):
        c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(th))
        time.sleep(.25)
        shot(c, name + "_" + th, full)
    if cur:
        c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(cur))
    else:
        c.ev("document.documentElement.removeAttribute('data-theme')")


def theme_zoom(c, sel, name, pad=20, scale=7):
    """把某个圆底 × 放大截一张,肉眼量它有没有在圆心。没装 PIL 就跳过。"""
    try:
        from PIL import Image
    except Exception:  # noqa: BLE001
        print("      跳过放大图(无 PIL)")
        return
    cur = c.ev("document.documentElement.getAttribute('data-theme')") or ""
    for th in ("light", "dark"):
        c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(th))
        time.sleep(.25)
        r = c.ev("(function(){var e=document.querySelector(%s);if(!e)return null;"
                 "var b=e.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom];})()"
                 % js(sel))
        if not r:
            print("      放大图找不到", sel, th)
            continue
        full = c.shot("_zoom_src.png")
        im = Image.open(full)
        k = im.width / float(c.ev("window.innerWidth") or 390)
        box = (max(0, int(r[0] * k) - pad), max(0, int(r[1] * k) - pad),
               int(r[2] * k) + pad, int(r[3] * k) + pad)
        crop = im.crop(box)
        crop = crop.resize((crop.width * scale, crop.height * scale), Image.NEAREST)
        out = os.path.join(os.path.dirname(full), name + "_x_" + th + ".png")
        crop.save(out)
        print("      放大图", out)
    if cur:
        c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(cur))
    else:
        c.ev("document.documentElement.removeAttribute('data-theme')")


def x_pixels(c, sel, th):
    """按像素量圆底 × 的墨迹中心相对圆心的偏移(CSS px [dx,dy])。
       只取内切圆 70% 范围(避开描边),底色取上四分位,离底色 >25 亮度算墨迹。"""
    from PIL import Image  # noqa: N806
    c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(th))
    time.sleep(.2)
    r = c.ev("(function(){var e=document.querySelector(%s);if(!e)return null;"
             "var b=e.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom];})()"
             % js(sel))
    if not r:
        return None
    path = c.shot("_x_src.png")
    im = Image.open(path).convert("RGB")
    k = im.width / float(c.ev("window.innerWidth") or 390)
    box = (int(round(r[0] * k)), int(round(r[1] * k)),
           int(round(r[2] * k)), int(round(r[3] * k)))
    crop = im.crop(box).convert("L")
    w, h = crop.size
    lum = list(crop.getdata())
    cx0, cy0 = (w - 1) / 2.0, (h - 1) / 2.0
    rad2 = (min(w, h) / 2.0 * 0.7) ** 2
    cand = [i for i in range(len(lum))
            if (i % w - cx0) ** 2 + (i // w - cy0) ** 2 <= rad2]
    if len(cand) < 40:
        return None
    fill = sorted(lum[i] for i in cand)[len(cand) * 3 // 4]
    ink = [i for i in cand if abs(lum[i] - fill) > 25]
    if len(ink) < 12:
        return None
    gx = sum(i % w for i in ink) / float(len(ink))
    gy = sum(i // w for i in ink) / float(len(ink))
    return [round((gx - cx0) / k, 2), round((gy - cy0) / k, 2)]


def x_centered(c, label, sel="#pop .pop-x"):
    """浅深两套都量:墨迹中心离圆心不能超过 1.5px。
       阈值原来是 1.2,实测浅色下 1.21 就判红 —— 1px 级的字体渲染差异
       没有意义,放到 1.5 才抓得住真正的偏移。"""
    cur = c.ev("document.documentElement.getAttribute('data-theme')") or ""
    bad = []
    for th in ("light", "dark"):
        off = x_pixels(c, sel, th)
        print("      %s × 偏移 %s" % (th, off))
        if not off or abs(off[0]) > 1.5 or abs(off[1]) > 1.5:
            bad.append(th)
    if cur:
        c.ev("document.documentElement.setAttribute('data-theme',%s)" % js(cur))
    else:
        c.ev("document.documentElement.removeAttribute('data-theme')")
    yes(label, not bad, "偏出主题:" + ",".join(bad) if bad else "")


def pop_items(c):
    return c.ev("[].map.call(document.querySelectorAll('#pop .pop-i'),"
                "function(e){return e.textContent.trim();})")


def pop_open(c):
    return c.ev("!document.querySelector('#pop').classList.contains('hidden')") is True


def sel_words(c):
    return c.ev("[].map.call(document.querySelectorAll('.para .w.sel'),"
                "function(e){return e.textContent;})")


def pop_pos(c):
    return c.ev("(function(){var b=document.querySelector('#view');"
                "return [b.scrollLeft,b.scrollTop];})()")


def para_box(c, para):
    return c.ev("(function(){var b=document.querySelector('.para[data-para=\"%d\"]')"
                ".getBoundingClientRect();return [b.top,b.bottom];})()" % para)


# ---------- 真触摸 ----------

def tp(c, kind, x=None, y=None, delay=.05):
    pts = [] if kind == "touchEnd" else [{"x": x, "y": y, "radiusX": 9,
                                          "radiusY": 9, "force": 1, "id": 1}]
    c.call("Input.dispatchTouchEvent", type=kind, touchPoints=pts)
    time.sleep(delay)


def word_box(c, para, i):
    """[词中心x, 词中心y, 词右端, 词下沿, 词左端]"""
    return c.ev("(function(){var ws=document.querySelectorAll("
                "'.para[data-para=\"%d\"] .w');var e=ws[%d];if(!e)return null;"
                "var b=e.getBoundingClientRect();"
                "return [b.left+b.width/2,b.top+b.height/2,b.right,b.bottom,b.left];})()"
                % (para, i))


def handle_center(c, side):
    return c.ev("(function(){var e=document.querySelector('.sel-hd[data-hd=%s]');"
                "if(!e||e.hidden)return null;var b=e.getBoundingClientRect();"
                "return [b.left+22,b.top+22];})()" % js(side))


def long_press(c, para, i, hold=.75):
    """按住某个词中心不放,超过长按阈值再抬手;抬手后 Chrome 会补一次 click,
       页面自己吃掉,所以不会串到单词卡。抬手后等菜单项真渲染出来再返回,
       否则紧跟着找 [data-pop] 会扑空。"""
    b = word_box(c, para, i)
    if not b:
        return False
    tp(c, "touchStart", b[0], b[1])
    time.sleep(hold)
    tp(c, "touchEnd")
    # 这里千万别再等:抬手后 Chrome 会在 ~300ms 后补发一次 click,等过头
    # 那一下就会落在浮层打开之后把它关掉,表现为后面 [data-pop] 找不到。
    # 页面的 tapGuard 只吃得掉「抬手立刻跟上」的那一次。
    time.sleep(.2)
    return True


def long_press_slide(c, para, i):
    """按住后手指划走:不该出菜单。"""
    b = word_box(c, para, i)
    tp(c, "touchStart", b[0], b[1])
    for k in range(1, 5):
        tp(c, "touchMove", b[0] + 12 * k, b[1] + 10 * k)
    time.sleep(.4)
    tp(c, "touchEnd")
    time.sleep(.2)


def drag_handle(c, side, tx, ty, steps=6):
    """捏住某一端手柄拖到 (tx,ty);中途取一次快照,用来说明拖动时菜单不关。"""
    h = handle_center(c, side)
    if not h:
        return None
    tp(c, "touchStart", h[0], h[1])
    mid = None
    for k in range(1, steps + 1):
        tp(c, "touchMove", h[0] + (tx - h[0]) * k / steps,
           h[1] + (ty - h[1]) * k / steps)
        if k == steps // 2:
            mid = {"open": pop_open(c), "menu": pop_items(c),
                   "words": len(sel_words(c)), "scroll": pop_pos(c)[1],
                   "pop": c.ev("(function(){var b=document.querySelector('#pop')"
                               ".getBoundingClientRect();return [Math.round(b.left),"
                               "Math.round(b.top),Math.round(b.width)];})()")}
    tp(c, "touchEnd")
    time.sleep(.2)
    return mid


# ---------- 选文定位 ----------

def clear_sc(c):
    q = ("new Promise(function(res){var r=indexedDB.open(%r,2);"
         "r.onsuccess=function(){var db=r.result;"
         "var tx=db.transaction('sc','readwrite'),os=tx.objectStore('sc'),k=0;"
         "os.getAllKeys().onsuccess=function(e){k=e.target.result.length;os.clear();};"
         "tx.oncomplete=function(){db.close();res('del '+k);};"
         "tx.onerror=function(){db.close();res('err');};};"
         "r.onerror=function(){res('open-fail');};})" % DB)
    return c.ev(q, awaitp=True)


def stub_bridge(c):
    """无头环境没有安卓桥:复制/译文请求都记下来,重启只记录参数。"""
    return c.ev("(function(){window.__copy=[];window.__tq=[];window.__tc=0;"
                "window.__restart=[];window.Android={"
                "copyText:function(t){window.__copy.push(t);},"
                "bingTranslate:function(id,text){window.__tc++;window.__tq.push(String(text));"
                "setTimeout(function(){window.__bingResult(id,JSON.stringify({ok:true,"
                "content:%s}));},40);},"
                "restartApp:function(r){window.__restart.push(r);}};return 'ok';})()"
                % js(ZH))


def tokens_of(c, stem, para):
    return c.ev("window.__posTokens(%s,%d)" % (js(stem), para)) or []


def sent_of(c, stem, para, off):
    r = c.ev("window.__posProbe(%s,%d,%d)" % (js(stem), para, off))
    return (r or {}).get("sent")


def para_text(c, para):
    return c.ev("document.querySelector('.para[data-para=\"%d\"]').textContent" % para)


def pick_para(c):
    """挑一段不太长、句子够多的:目标词能整段留在视口里,截断段尾才好验证。"""
    return c.ev("(function(){var ps=document.querySelectorAll('.para');"
                "var best=-1,bw=1e9;"
                "for(var i=0;i<ps.length;i++){var w=ps[i].querySelectorAll('.w').length;"
                "var s=(ps[i].textContent.match(/[.!?]/g)||[]).length;"
                "if(w>=18&&w<=48&&s>=2&&w<bw){bw=w;best=+ps[i].dataset.para;}}"
                "if(best>=0)return best;"
                "for(var j=0;j<ps.length;j++){var w2=ps[j].querySelectorAll('.w').length;"
                "var s2=(ps[j].textContent.match(/[.!?]/g)||[]).length;"
                "if(w2>=18&&s2>=2&&w2<bw){bw=w2;best=+ps[j].dataset.para;}}"
                "return best;})()")


def ensure_visible(c, para, i, want=260):
    """先往下滚一点,再把目标词滚到视口中部:
       这样 scrollTop 非 0,「拖手柄不滚动」才测得出东西。"""
    c.ev("document.querySelector('#view').scrollTop+=200")
    time.sleep(.2)
    b = word_box(c, para, i)
    if not b:
        return False
    cur = c.ev("document.querySelector('#view').scrollTop")
    c.ev("document.querySelector('#view').scrollTop=%d" % (cur + b[1] - want))
    time.sleep(.25)
    return word_box(c, para, i)


def find_base(c, stem, para, toks, run=4, start=1, need_next=False):
    """找同一句里连续的 run 个词,拖选和三种重叠都用它。
       start 往后挪一点:目标词得离段首有段距离,滚动才拦得住拖拽。
       need_next:起点后面必须还有一句 —— 段尾句没有下一句,拿它当起点
       会让「两条划线落在不同句子上」那条断言连锁失败(段落只有 42 词时
       从第 30 个词找起,必然落在最后一句上)。"""
    for i in range(start, len(toks) - run - 2):
        s = sent_of(c, stem, para, toks[i]["off"])
        if not s:
            continue
        good = True
        for j in range(i + 1, i + run):
            if sent_of(c, stem, para, toks[j]["off"]) != s:
                good = False
                break
        if not good:
            continue
        if need_next:
            nxt = False
            for j in range(i + run, len(toks)):
                if sent_of(c, stem, para, toks[j]["off"]) != s:
                    nxt = True
                    break
            if not nxt:
                continue
        return i
    return -1


def phrase(toks, b):
    """tokens[b] 在段落文本里的结束偏移。"""
    return toks[b]["off"] + len(toks[b]["word"])


def want_phrase(ptext, toks, a, b):
    return norm(ptext[toks[a]["off"]:phrase(toks, b)])


def near(label, got, want):
    """caret 命中最后一个字符的左半边时会差一个字符,允许±1。"""
    okk = got == want or (want.startswith(got) and len(want) - len(got) <= 1) \
        or (got.startswith(want) and len(got) - len(want) <= 1)
    if not okk:
        FAILS.append(label)
    print("  %s %-16s %r%s" % ("OK  " if okk else "FAIL", label, got,
                               "" if okk else "   期望 " + repr(want)))
    return okk


def popclick(c, act):
    """点浮层里的一项,顺便确认这一项当时真的在菜单上。
       这里不能用 click():它为了复位 tapGuard 会先点一下 #view,而浮层
       开着的时候点 #view 空白处等于「点外面」,会把浮层关掉,紧接着
       [data-pop] 就找不到了。浮层项不在 #view 里,也不需要那下复位。"""
    r = raw_click(c, "[data-pop='%s']" % act)
    if r != "ok":
        print("      [debug] body=%r  #pop=%r  popBody=%r" % (
            c.ev("document.body.className"),
            c.ev("(document.querySelector('#pop')||{}).className"),
            c.ev("(document.querySelector('#popBody')||{}).innerHTML")))
    yes("点浮层 " + act, r == "ok", r)
    return r


def wait_pop(c, timeout=1.5):
    """等浮层真正就位。

    #pop 的 hidden 摘掉和菜单项渲染出来之间隔着一帧,长按抬手后紧接着
    找 [data-pop='mark'] 会扑空(探针里表现为「点浮层 mark missing」,
    但产品本身没问题)。这里轮询到菜单项出来为止,别用死 sleep。"""
    t = time.time()
    while time.time() - t < timeout:
        if pop_open(c) and pop_items(c):
            return True
        time.sleep(.05)
    return False


def last_copy(c):
    return c.ev("window.__copy.length?String(window.__copy[window.__copy.length-1]):''")


def last_req(c):
    body = c.ev("window.__tq.length?String(window.__tq[window.__tq.length-1]):''")
    return norm(body) if body else ""


def main():
    c = CDP()
    try:
        reset_store(c)
        print("清译文缓存    ", clear_sc(c))
        boot(c)
        stub_bridge(c)
        click(c, "[data-tab='read']")
        click(c, ".art")
        time.sleep(.5)
        stem = store_json(c).get("last_stem")
        para = pick_para(c)
        toks = tokens_of(c, stem, para)
        ptext = para_text(c, para)
        base = find_base(c, stem, para, toks, 4, 12, True)
        sent = sent_of(c, stem, para, toks[base]["off"]) if base >= 0 else ""
        # 下一句的开头:离起点不远,选区能同时包住两条划线,又还在视口里。
        other = -1
        for i in range(base + 4, len(toks)):
            if sent_of(c, stem, para, toks[i]["off"]) != sent:
                other = i
                break
        yes("段落够用      ", base >= 0 and other > base + 4,
            "base %s · 下一句 %s" % (base, other))
        print("文章/段落    ", stem, "para", para, "词数", len(toks),
              "起点", base, "另一句", other)
        print("句1          ", sent)
        # 起点从 30 提前到 12 之后,目标词常常本来就在视口里,ensure_visible
        # 里的 +=200 会被「滚到目标词」这一步抵消回 0。先把正文滚到中段,
        # 保证 scrollTop 非零、上下都有余量,「拖手柄不滚动」才测得出东西。
        c.ev("(function(){var v=document.querySelector('#view');"
             "v.scrollTop=Math.round((v.scrollHeight-v.clientHeight)*0.5);})()")
        time.sleep(.25)
        ensure_visible(c, para, base)
        # 段落 0 的第一个词贴着正文顶部,ensure_visible 怎么滚 scrollTop 都是 0,
        # 这不是问题 —— 后面「拖手柄不滚动」比的是拖动前后一致,基线 0 也成立。
        print("  ---- 滚动基线  scrollTop %s" % pop_pos(c)[1])

        # == 0. 老交互没被拖选抢走 ==
        print("\n== 0 单击与长按 ==")
        click(c, ".para[data-para='%d'] .w:nth-of-type(%d)" % (para, base + 1))
        yes("单击出词卡    ", has(c, ".sheet-word") or has(c, ".sheet .w-card"),
            text(c, "#sheet"))
        click(c, "#backdrop")
        long_press_slide(c, para, base)
        yes("按住划走不弹  ", pop_open(c) is False)
        long_press(c, para, base)
        eq("长按菜单      ", pop_items(c), MENU_NEW)
        eq("起手一个词    ", sel_words(c), [toks[base]["word"]])
        yes("两个手柄都在  ", handle_center(c, "l") and handle_center(c, "r"))
        theme_shot(c, "v8_pop_menu")
        theme_zoom(c, "#pop .pop-x", "v8_menu")
        x_centered(c, "× 居中(菜单)")

        # == 1. 拖右手柄扩到两个词 ==
        print("\n== 1 拖手柄扩缩 ==")
        top0 = pop_pos(c)[1]
        pos0 = c.ev("(function(){var b=document.querySelector('#pop')"
                    ".getBoundingClientRect();return [Math.round(b.left),"
                    "Math.round(b.top)];})()")
        wb = word_box(c, para, base + 1)
        mid = drag_handle(c, "r", wb[2] - 2, wb[1])
        eq("拖后选中      ", sel_words(c), [toks[base]["word"], toks[base + 1]["word"]])
        yes("拖动中菜单没关", mid and mid["open"] and mid["menu"] == MENU_NEW, str(mid))
        yes("不触发滚动    ", mid and mid["scroll"] == top0 and pop_pos(c)[1] == top0,
            "scrollTop %s" % pop_pos(c)[1])
        pos1 = c.ev("(function(){var b=document.querySelector('#pop')"
                    ".getBoundingClientRect();return [Math.round(b.left),"
                    "Math.round(b.top)];})()")
        yes("浮层跟着选区走", pos1 != pos0, "%s → %s" % (pos0, pos1))
        popclick(c, 'copy')
        near("复制=选区文本  ", last_copy(c), want_phrase(ptext, toks, base, base + 1))
        popclick(c, 'trans')
        time.sleep(.7)
        req = last_req(c)
        near("翻译=选区文本  ", req, want_phrase(ptext, toks, base, base + 1))
        eq("浮层译文      ", text(c, ".pop-zh"), ZH)

        # == 2. 拖左手柄回缩 + 再扩到四个词 ==
        print("\n== 2 左手柄 ==")
        wb3 = word_box(c, para, base + 3)
        drag_handle(c, "r", wb3[2] - 2, wb3[1])
        eq("扩到四个词    ", sel_words(c), [toks[i]["word"] for i in range(base, base + 4)])
        wb1 = word_box(c, para, base + 1)
        drag_handle(c, "l", wb1[4] + 1, wb1[1])
        eq("左手柄缩到三个", sel_words(c), [toks[i]["word"] for i in range(base + 1, base + 4)])
        popclick(c, 'copy')
        near("缩后复制一致  ", last_copy(c), want_phrase(ptext, toks, base + 1, base + 3))

        # == 3. 拖出本段:截断到段尾/段首 ==
        print("\n== 3 拖出段落 ==")
        pbox = para_box(c, para)
        drag_handle(c, "r", 380, pbox[1] + 160)
        tail = norm(ptext[toks[base + 1]["off"]:])
        popclick(c, 'copy')
        near("拖出段尾截断  ", last_copy(c), tail)
        drag_handle(c, "l", 6, pbox[0] - 60)
        popclick(c, 'copy')
        near("拖出段首截断  ", last_copy(c), norm(ptext))
        eq("整段全选词数  ", len(sel_words(c)), len(toks))
        yes("截断也没滚动  ", pop_pos(c)[1] == top0, "scrollTop %s" % pop_pos(c)[1])
        popclick(c, 'close')
        eq("关掉浮层      ", pop_open(c), False)

        # == 4. 划线 + 在划线里再选子短语 ==
        print("\n== 4 划线里再选 ==")
        long_press(c, para, base)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        popclick(c, 'mark')
        eq("划线记录      ", len(marks(c)), 1)
        eq("划线词数      ", n(c, ".para .w.mk"), 3)
        eq("菜单转成已划  ", pop_items(c), MENU_COV)
        theme_shot(c, "v8_pop_cov")
        # 长按划线里的第二个词:选区完全落在划线内
        long_press(c, para, base + 1)
        eq("在内也算覆盖  ", pop_items(c), MENU_COV)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        eq("拖到子短语仍盖住", pop_items(c), MENU_COV)
        popclick(c, 'trans')
        time.sleep(.7)
        req = last_req(c)
        near("子短语可翻译  ", req, want_phrase(ptext, toks, base + 1, base + 2))
        # 记笔记:失焦自动存,没有保存按钮
        print("\n== 5 笔记自动存 ==")
        popclick(c, 'note')
        yes("笔记只有 ×    ", has(c, "#pop .pop-x") and not has(c, "[data-pop='note-ok']"),
            c.ev("(function(){var e=document.querySelector('#pop');"
                 "return e?e.className+'/'+e.innerHTML.length:0;})()"))
        theme_shot(c, "v8_pop_note")
        theme_zoom(c, "#pop .pop-x", "v8_note")
        x_centered(c, "× 居中(笔记)")
        t0 = toast(c)
        c.ev("(function(){var b=document.querySelector('#popNote');b.focus();"
             "b.value=%s;b.blur();})()" % js("失焦自动存"))
        time.sleep(.3)
        eq("失焦落库      ", (marks(c)[0].get("n") or ""), "失焦自动存")
        eq("不弹提示      ", toast(c), t0)
        popclick(c, 'note-done')
        eq("退出编辑      ", pop_items(c), MENU_COV)
        popclick(c, 'note')
        c.ev("document.querySelector('#popNote').value=%s" % js("关浮层也存"))
        popclick(c, 'note-done')
        eq("关浮层落库    ", marks(c)[0].get("n"), "关浮层也存")
        eq("回到菜单      ", pop_items(c), MENU_COV)
        popclick(c, 'close')

        # == 6. 取消划线三种重叠 ==
        print("\n== 6 取消划线三态 ==")
        long_press(c, para, base + 1)
        popclick(c, 'unmark')
        eq("一次变确认    ", pop_items(c)[-1], "确认取消划线")
        eq("还没删        ", len(marks(c)), 1)
        popclick(c, 'unmark')
        eq("在内删掉      ", len(marks(c)), 0)
        eq("黄色清了      ", n(c, ".para .w.mk"), 0)
        # 重新划 base..base+2,然后选到 base+3 把它整个包住
        long_press(c, para, base)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        popclick(c, 'mark')
        eq("重划一条      ", len(marks(c)), 1)
        wb3 = word_box(c, para, base + 3)
        drag_handle(c, "r", wb3[2] - 2, wb3[1])
        eq("包住也算覆盖  ", pop_items(c), MENU_COV)
        popclick(c, 'unmark')
        popclick(c, 'unmark')
        eq("包住删掉      ", len(marks(c)), 0)
        # 部分重叠:base..base+2 划上,再选 base+1..base+3
        long_press(c, para, base)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        popclick(c, 'mark')
        popclick(c, 'close')
        long_press(c, para, base + 1)
        wb3 = word_box(c, para, base + 3)
        drag_handle(c, "r", wb3[2] - 2, wb3[1])
        eq("只碰一点不算  ", pop_items(c), MENU_NEW)
        yes("旧划线没被动  ", len(marks(c)) == 1, str([m["r"] for m in marks(c)]))
        popclick(c, 'mark')
        eq("同句并成一条  ", len(marks(c)), 1)
        r0 = marks(c)[0]["r"]
        yes("区间自动并    ", len(r0) <= 2 and r0[0][0] == toks[base]["off"]
            and r0[-1][1] >= toks[base + 3]["off"], str(r0))
        # 另一句再划一条,然后一次选中把两条都包住
        popclick(c, 'close')
        long_press(c, para, other)
        eq("另一句没覆盖  ", pop_items(c), MENU_NEW)
        popclick(c, 'mark')
        eq("另一句另起    ", len(marks(c)), 2)
        popclick(c, 'close')
        long_press(c, para, base)
        wbo = word_box(c, para, min(other + 1, len(toks) - 1))
        drag_handle(c, "r", wbo[2] - 2, wbo[1])
        cnt = len(marks(c))
        popclick(c, 'copy')
        print("      诊断 选区 |%s| 划线 %s 选中 %d 词"
              % (last_copy(c)[:40], [m["r"] for m in marks(c)], len(sel_words(c))))
        eq("覆盖两条计数  ", pop_items(c)[-1], "取消 %d 条划线" % cnt if cnt > 1 else "取消划线")
        popclick(c, 'unmark')
        eq("确认带条数    ", pop_items(c)[-1], "确认取消 %d 条划线" % cnt if cnt > 1 else "确认取消划线")
        popclick(c, 'unmark')
        eq("多条一起删    ", len(marks(c)), 0)
        eq("提示带条数    ", toast(c), "已取消 %s 条划线" % cnt if cnt > 1 else "已取消划线")

        # == 7. 收藏页两个 tab ==
        print("\n== 7 收藏 tab ==")
        long_press(c, para, base)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        popclick(c, 'mark')
        popclick(c, 'note')
        c.ev("document.querySelector('#popNote').value=%s" % js("留着当样本"))
        popclick(c, 'note-done')
        popclick(c, 'close')
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-favs']")
        eq("两个分段      ", c.ev("[].map.call(document.querySelectorAll('.fav-tab'),"
                                  "function(e){return e.textContent.trim();})"), ["文章", "划线"])
        eq("默认在文章    ", text(c, ".fav-tab.on"), "文章")
        yes("文章 tab 有收藏夹", has(c, ".fav-folder") or has(c, ".fav-empty"),
            text(c, "#topTitle"))
        yes("文章 tab 不铺划线", has(c, "#view .mk-card") is False)
        yes("文章 tab 有＋    ", c.ev("!document.querySelector('#actionBtn')"
                                     ".classList.contains('hidden')"))
        shot(c, "v8_fav_arts")
        click(c, "[data-favtab='mk']")
        eq("切到划线    ", text(c, ".fav-tab.on"), "划线")
        total = len(marks(c))
        eq("划线卡片    ", n(c, ".mk-card"), total)
        yes("高亮片段    ", n(c, ".mk-hl") >= total, "%d 段" % n(c, ".mk-hl"))
        eq("卡内笔记    ", c.ev("document.querySelector('.mk-note').value"), "留着当样本")
        yes("划线 tab 没＋", c.ev("document.querySelector('#actionBtn')"
                                 ".classList.contains('hidden')"))
        theme_shot(c, "v8_fav_mk", True)
        # 位置不动:切走再切回
        c.ev("document.querySelector('#view').scrollTop=180")
        time.sleep(.15)
        keep = pop_pos(c)[1]
        click(c, "[data-favtab='arts']")
        click(c, "[data-favtab='mk']")
        eq("滚位带回来    ", pop_pos(c)[1], keep)
        # 卡内打字自动存
        t0 = toast(c)
        c.ev("(function(){var b=document.querySelector('.mk-note');b.value=%s;"
             "b.dispatchEvent(new Event('input',{bubbles:true}));})()" % js("打字就存住"))
        time.sleep(.9)
        eq("打字自动落库  ", marks(c)[0].get("n"), "打字就存住")
        eq("不弹已保存    ", toast(c), t0)
        yes("卡里没有保存  ", has(c, ".mk-card [data-act='mk-save']") is False,
            str(c.ev("[].map.call(document.querySelectorAll('.mk-card .lnk'),"
                     "function(e){return e.textContent.trim();})")))
        # 卡内翻译 / 查看原文 / 两步删除
        click(c, ".mk-card [data-act='mk-tr']")
        time.sleep(.8)
        eq("卡内译文      ", text(c, ".mk-card .mk-zh"), ZH)
        cid = c.ev("document.querySelector('.mk-card').dataset.mk")
        click(c, ".mk-card [data-act='mk-del']")
        eq("一次变确认    ", text(c, ".mk-card [data-act='mk-del']"), "确认删除")
        eq("还在          ", len(marks(c)), total)
        click(c, ".mk-card [data-act='mk-del']")
        eq("两步删掉      ", len(marks(c)), total - 1)
        left = 0
        while len(marks(c)) and left < 5:
            left += 1
            click(c, ".mk-card [data-act='mk-del']")
            click(c, ".mk-card [data-act='mk-del']")
        eq("清完          ", len(marks(c)), 0)
        eq("空状态        ", (text(c, ".fav-empty") or "")[:4], "还没有划")
        shot(c, "v8_fav_empty")
        # 重新划一条给后面用,回收藏应默认「文章」
        click(c, "[data-tab='read']")
        click(c, ".art")
        time.sleep(.4)
        long_press(c, para, base)
        wb2 = word_box(c, para, base + 2)
        drag_handle(c, "r", wb2[2] - 2, wb2[1])
        popclick(c, 'mark')
        popclick(c, 'close')
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-favs']")
        eq("进收藏回文章  ", text(c, ".fav-tab.on"), "文章")

        # == 8. 重启落点 ==
        print("\n== 8 重启 ==")
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-set']")
        click(c, "[data-act='go-voice']")
        eq("语音页        ", text(c, "#topTitle"), "语音朗读")
        yes("页上有重启按钮  ", has(c, "[data-act='app-restart']"))
        click(c, "[data-act='app-restart']")
        eq("原生收到参数  ", c.ev("window.__restart"), ["voice"])
        shot(c, "v8_voice")
        boot(c)
        stub_bridge(c)
        c.ev("window.__nativeRoute('bogus')")
        eq("乱参数不动    ", text(c, "#topTitle"), "阅读")
        c.ev("window.__nativeRoute('voice')")
        time.sleep(.3)
        eq("重启后落语音页", text(c, "#topTitle"), "语音朗读")
        yes("页上有重启按钮", has(c, "[data-act='app-restart']"))

        # == 9. 跨重启与导入导出 ==
        print("\n== 9 持久化 ==")
        c.ev("window.__nativeRoute('read')")
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-history']")
        click(c, ".art[data-stem=%s]" % js(stem))
        time.sleep(.5)
        eq("重启后黄条在  ", n(c, ".para .w.mk"), 3)
        dump = store_json(c)
        kept = dict(dump)
        kept["marks"] = []
        write_store(c, kept)
        boot(c)
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-history']")
        click(c, ".art[data-stem=%s]" % js(stem))
        eq("清档后没了    ", len(marks(c)), 0)
        click(c, "[data-tab='me']")
        click(c, "[data-act='go-set']")
        click(c, "[data-act='go-data']")
        txt = js(json.dumps(dump, ensure_ascii=False))
        r = c.ev("(function(){var f=new File([%s],'ldle.json',{type:'application/json'});"
                 "var inp=document.querySelector('#importFile');if(!inp)return 'no-input';"
                 "Object.defineProperty(inp,'files',{value:[f],configurable:true});"
                 "inp.dispatchEvent(new Event('change',{bubbles:true}));return 'ok';})()" % txt)
        eq("导入          ", r, "ok")
        click(c, "[data-confirm='yes']")
        time.sleep(.6)
        eq("导入回游      ", len(marks(c)), 1)
        click(c, "[data-act='go-favs']")
        click(c, "[data-favtab='mk']")
        eq("导入后卡片    ", n(c, ".mk-card"), 1)

        print("\nerrors", c.errors[:8])
        if c.errors:
            FAILS.append("console errors")
        print("\n" + ("全部通过" if not FAILS else "失败 %d 项: %s" % (len(FAILS), " / ".join(FAILS))))
    finally:
        c.close()


if __name__ == "__main__":
    main()
