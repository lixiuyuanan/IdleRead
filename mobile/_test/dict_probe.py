# -*- coding: utf-8 -*-
"""闲读 1.7.6 完整词典(ECDICT)解耦的无头自检。

用 window.Android 的 JS stub 模拟原生桥;真实 Java 解压/查询另见
mobile/_test/dict/run_java_test.py。

    python mobile/_test/dict_probe.py
"""
import json
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
# 每次跑用全新的 profile:IndexedDB 里的「重译」覆盖不能串到下一轮基线。
_PROFILE = os.path.join(HERE, "profile_dict_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9455")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html?dictdebug=1"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
REAL_SHA = "ddc8964528225782478ec5ee8c1da0ae8683f9155c433f6e2514a91b440d9944"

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


STUB = r"""
window.__stub = {
  installed: false, version: '2.1.0', entries: 4,
  data: {}, override: {}, force: null, lookups: 0, lastArgs: null
};
window.Android = {
  onReady: function () {}, setTheme: function () {},
  apkReady: function () { return ''; },
  ttsStatus: function () { return 'ok'; }, ttsVoiceInfo: function () { return '{}'; },
  checkUpdate: function () {}, syncMirrors: function () {}, checkMirrors: function () {},
  dictStatus: function () {
    var s = window.__stub;
    return JSON.stringify(s.installed
      ? { installed: true, version: s.version, entries: s.entries }
      : { installed: false });
  },
  dictLookup: function (w) {
    var s = window.__stub; s.lookups++;
    var d = s.data[String(w || '').toLowerCase()];
    return d ? JSON.stringify({ ok: true, phon: d[0], trans: d[1] })
             : JSON.stringify({ ok: false });
  },
  dictDelete: function () { window.__stub.installed = false; window.__stub.data = {}; },
  dictInstall: function (url, mirrors, sha) {
    var s = window.__stub; s.lastArgs = [url, mirrors, sha];
    if (s.force === 'badhash') {
      setTimeout(function () { window.__dictPackResult && window.__dictPackResult('badhash', '哈希值不同，可能存在风险'); }, 30);
      return;
    }
    if (s.force === 'fail') {
      setTimeout(function () { window.__dictPackResult && window.__dictPackResult('fail', '无法写入安装目录'); }, 30);
      return;
    }
    if (s.force === 'manual') return;
    window.__dictPackProgress && window.__dictPackProgress(35, 100);
    setTimeout(function () {
      s.installed = true;
      window.__dictPackResult && window.__dictPackResult('ok', '完整词典已安装');
    }, 80);
  },
  dictPauseDownload: function () {}, dictResumeDownload: function () {},
  dictWord: function (id, word) {
    var s = window.__stub; s.dwCalls = (s.dwCalls || 0) + 1;
    var ov = s.override[String(word || '').toLowerCase()];
    setTimeout(function () {
      var content = ov
        ? JSON.stringify({ phon: ov[0], trs: [{ pos: '', tran: ov[1] }] })
        : JSON.stringify({ phon: '', trs: [{ pos: '', tran: '联网释义' }] });
      // 原生协议:{ok, content},content 才是词典 JSON 字符串。
      window.__dictResult && window.__dictResult(id, JSON.stringify({ ok: true, content: content }));
    }, 15);
  }
};
"""


def boot(c):
    c.nav(BLANK)
    time.sleep(.4)
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 2, "update_freq": "never"}
    })))
    c.nav(URL)
    for _ in range(80):
        if c.ev("!!(window.__dictDebug && document.querySelector('#app') "
                "&& !document.querySelector('#app').classList.contains('hidden'))"):
            break
        time.sleep(.2)
    time.sleep(.4)


def click(c, sel, wait=.45):
    ok = c.ev("(function(){var e=document.querySelector(%r);if(!e)return 'missing';"
              "e.click();return 'ok';})()" % sel)
    time.sleep(wait)
    return ok


def store(c):
    return c.ev("JSON.parse(localStorage.getItem(%r)||'{}')" % STORE) or {}


def sheet_text(c):
    return c.ev("(document.querySelector('#sheet')||{}).textContent||''")


def sheet_mean(c):
    return c.ev("(function(){var a=document.querySelectorAll('#sheet .mean-line');"
                "return Array.prototype.map.call(a,function(x){return x.textContent;}).join('|');})()")


def sheet_phon(c):
    return c.ev("(function(){var e=document.querySelector('#sheet .sheet-phon');"
                "return e?e.textContent:'';})()")


def close_sheet(c):
    c.ev("(function(){var b=document.querySelector('#backdrop');if(b)b.click();})()")
    time.sleep(.3)


def ensure_home(c):
    if c.ev("document.body.classList.contains('reader')"):
        click(c, "#backBtn")
    for _ in range(10):
        if c.ev("!document.body.classList.contains('reader')"):
            break
        time.sleep(.2)


def goto_dict(c):
    ensure_home(c)
    click(c, ".tab[data-tab=me]")
    click(c, "[data-act=go-set]")
    click(c, "[data-act=go-dict]")
    for _ in range(20):
        if c.ev("!!document.querySelector('[data-act=dict-download]') "
                "|| !!document.querySelector('[data-act=dict-use]')"):
            break
        time.sleep(.1)
    return c.ev("(document.querySelector('#view')||{}).textContent||''")


def order(c):
    return c.ev("(function(){return Array.prototype.map.call("
                "document.querySelectorAll('#view .dp-row'),"
                "function(x){return x.dataset.src;}).join(',');})()")


def open_article(c, stem):
    ensure_home(c)
    click(c, ".tab[data-tab=read]")
    sel = ".art[data-stem=%s]" % stem
    for _ in range(20):
        if c.ev("!!document.querySelector(%s)" % json.dumps(sel)):
            break
        time.sleep(.1)
    click(c, sel)
    for _ in range(30):
        if c.ev("!!document.querySelector('#view .reader-wrap')"):
            break
        time.sleep(.1)


def norm_def(s):
    if not s:
        return ""
    parts = s.replace("\n", "|").split("|")
    out = []
    for p in parts:
        for q in p.split(" / "):
            q = q.strip()
            if q:
                out.append(q)
    return "|".join(out)


def main():
    c = CDP()
    try:
        c.call("Page.addScriptToEvaluateOnNewDocument", source=STUB)
        boot(c)

        # 打开第二档第一篇,扫描真实词条
        click(c, ".tab[data-tab=read]")
        click(c, '.chip[data-level="2"]')
        stem = c.ev("(function(){var e=document.querySelector('.art');"
                    "return e?e.dataset.stem:null;})()")
        click(c, ".art[data-stem=%r]" % stem if stem else ".art")
        for _ in range(30):
            if c.ev("!!document.querySelector('#view .reader-wrap')"):
                break
            time.sleep(.1)
        chk_true("打开文章", bool(stem) and c.ev("!!document.querySelector('#view .reader-wrap')"), stem)

        words = json.loads(c.ev(r"""(function(){
          var out=[],seen={},sp=document.querySelectorAll('#view .w[data-w]');
          for(var i=0;i<sp.length&&out.length<200;i++){
            var w=sp[i].dataset.w,k=w.toLowerCase(); if(seen[k])continue; seen[k]=1;
            try{var d=JSON.parse(window.__dictDebug(w));}catch(e){continue;}
            if(!/^[a-z]/.test(d.head))continue;
            out.push({surface:w,head:d.head,has:!!(d.builtin&&d.builtin[1])});
          } return JSON.stringify(out);
        })()"""))
        control = next((x for x in words if x["has"]), None)
        ecdonly = next((x for x in words if not x["has"]), None)
        other = next((x for x in words if x["has"] and control and x["head"] != control["head"]), None)
        chk_true("扫描到词条", bool(control), "control=%s" % (control and control["head"]))
        # 样本里可能每个词内置都有;没有就造一个内置肯定没有的词,走同一条显示链路。
        if not ecdonly:
            ecdonly = {"surface": "zzqtest", "head": "zzqtest", "has": False, "synthetic": True}
        chk_true("有内置未收录词", bool(ecdonly), "ecdonly=%s" % ecdonly["head"])
        # 契约:词典只收原形,变形词靠 headOf 归一后再查(exoplanets → exoplanet)。
        exo = json.loads(c.ev("window.__dictDebug('exoplanets')"))
        chk_true("变形词归一为原形", exo["head"] == "exoplanet", exo["head"])

        # stub 数据:控制词 / 仅完整词典词。other 故意不放进来,用来验回退内置。
        data = {control["head"]: ["/ek/", "n. ECDICT控制释义\n释义二\nv. 完整词典动词\n动词二"]}
        if ecdonly:
            data[ecdonly["head"]] = ["/only/", "n. 仅完整词典有"]
        c.ev("window.__stub.data=%s" % json.dumps(data, ensure_ascii=False))

        # 1) 默认 builtin:单词卡与内置词典完全一致
        dd0 = json.loads(c.ev("window.__dictDebug(%r)" % control["surface"]))
        c.ev("window.__dictOpen(%r)" % control["surface"])
        time.sleep(.25)
        chk("内置默认释义一致", norm_def(sheet_mean(c)), norm_def(dd0["builtin"][1]))
        chk("内置默认无加载", "正在加载词典" in sheet_text(c), False)
        close_sheet(c)

        # 2) 安装完整词典 → 默认顺序 ECDICT 在 builtin 前
        page = goto_dict(c)
        chk_true("词典页未安装", ("未安装" in page) and ("下载完整词典" in page), page[:40])
        chk_true("展示真实词条数/包体", ("768,738" in page) and ("15 MB" in page), page[-80:])
        click(c, "[data-act=dict-download]", .05)
        chk("下载传真实 SHA", c.ev("((window.__stub.lastArgs||[])[2])||''"), REAL_SHA)
        dtxt = c.ev("(document.querySelector('#dictText')||{}).textContent||''")
        chk_true("下载进度", "正在下载" in dtxt, dtxt)
        time.sleep(.6)
        page2 = c.ev("(document.querySelector('#view')||{}).textContent||''")
        chk_true("安装完成显示已安装", "已安装" in page2, page2[:60])
        chk("优先度默认顺序", order(c), "ecdict,builtin")
        chk("没有旧默认字段", store(c).get("settings", {}).get("dict_default"), None)

        # 3) 安装后卡片自动用 ECDICT(首次加载提示)
        open_article(c, stem)
        loading = c.ev("(function(){window.__dictOpen(%r);"
                       "return (document.querySelector('#sheet')||{}).textContent||'';})()" % control["surface"])
        chk_true("首次加载提示", "正在加载词典" in loading, loading[:30])
        time.sleep(.35)
        chk("自动用 ECDICT 释义", sheet_mean(c), "n. ECDICT控制释义、释义二；v. 完整词典动词、动词二")
        chk("释义并成一段", c.ev("document.querySelectorAll('#sheet .mean-line').length"), 1)
        chk("高亮最多一组", c.ev("document.querySelectorAll('#sheet .mean-on').length"), (0, 1))
        chk_true("自动用 ECDICT 音标", "ek" in sheet_phon(c), sheet_phon(c))
        close_sheet(c)
        c.ev("window.__dictOpen(%r)" % control["surface"])
        time.sleep(.2)
        chk("同分片不再加载", "正在加载词典" in sheet_text(c), False)
        close_sheet(c)

        # 4) ECDICT 有、内置没有;ECDICT 没有回退内置
        if ecdonly:
            c.ev("window.__dictOpen(%r)" % ecdonly["surface"])
            time.sleep(.35)
            chk_true("仅完整词典词可查", "仅完整词典有" in sheet_mean(c), sheet_mean(c))
            close_sheet(c)
        c.ev("window.__dictOpen(%r)" % other["surface"])
        time.sleep(.35)
        dd_other = json.loads(c.ev("window.__dictDebug(%r)" % other["surface"]))
        chk("ECDICT 缺词回退内置", norm_def(sheet_mean(c)), norm_def(dd_other["builtin"][1]))
        close_sheet(c)

        # 6) 重译覆盖优先于 ECDICT
        c.ev("window.__dictOpen(%r)" % control["surface"])
        time.sleep(.25)
        c.ev("window.__stub.override[%r]=['/ov/','n. 重译覆盖释义']" % control["head"])
        click(c, "[data-sheet-act=redict]", .5)
        chk_true("重译覆盖优先", "重译覆盖释义" in sheet_mean(c), sheet_mean(c))
        close_sheet(c)

        # 7) 难度零变化:切词典前后逐词分级一致(5 个等级)
        def collect():
            out = {}
            ensure_home(c)
            click(c, ".tab[data-tab=read]")
            for lv in (1, 2, 3, 4, 5):
                click(c, '.chip[data-level="%d"]' % lv, .25)
                s = c.ev("(function(){var e=document.querySelector('.art');"
                         "return e?e.dataset.stem:null;})()")
                if not s:
                    continue
                out[str(lv)] = (s, json.loads(c.ev("window.__dictCheck(%r)" % s)))
            return out

        got_ec = collect()
        # 8) 删除 ECDICT → 优先度只剩 builtin,再收一次难度
        goto_dict(c)
        chk("删除前顺序含 ECDICT", order(c), "ecdict,builtin")
        click(c, "[data-act=dict-del]")
        time.sleep(.3)
        chk("删除后顺序只剩内置", order(c), "builtin")
        page3 = c.ev("(document.querySelector('#view')||{}).textContent||''")
        chk_true("删除后显示未安装", "未安装" in page3, page3[:60])
        got_b = collect()
        chk_true("抽到 5 篇", len(got_b) >= 5, "n=%d" % len(got_b))
        same = all(got_ec.get(k) == got_b.get(k) for k in got_b)
        if not same:
            for k in got_b:
                if got_ec.get(k) != got_b.get(k):
                    print("   难度差异 level", k, got_b[k][0])
        chk_true("难度零变化", same, "levels=%s" % ",".join(sorted(got_b)))
        open_article(c, stem)
        # 换一个没被「重译」覆盖过的词,验证删除后仍走内置
        c.ev("window.__dictOpen(%r)" % other["surface"])
        time.sleep(.25)
        chk("删除后查词正常", norm_def(sheet_mean(c)), norm_def(dd_other["builtin"][1]))
        close_sheet(c)

        # 9) 下载失败:哈希不符 / 目录不可写
        goto_dict(c)
        c.ev("window.__stub.force='badhash'")
        click(c, "[data-act=dict-download]", .3)
        bt = c.ev("(document.querySelector('#dictText')||{}).textContent||''")
        chk_true("坏哈希提示", "哈希" in bt, bt)
        chk_true("坏哈希后未安装",
                 "未安装" in c.ev("(document.querySelector('#view')||{}).textContent||''"), "")
        c.ev("window.__stub.force='fail'")
        click(c, "[data-act=dict-download]", .3)
        ft = c.ev("(document.querySelector('#dictText')||{}).textContent||''")
        chk_true("不可写提示", "写入" in ft, ft)

        print("errors", c.errors[:5])
        print("全部通过" if not fails else "失败:%s" % fails)
    finally:
        c.close()
        shutil.rmtree(_PROFILE, ignore_errors=True)


if __name__ == "__main__":
    main()
