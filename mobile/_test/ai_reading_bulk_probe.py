# -*- coding: utf-8 -*-
"""AI 阅读文章:96 词上限与固定 24 词分组、选词界面(勾选/滑块/随机)、截断 JSON 修复。

    python mobile/_test/ai_reading_bulk_probe.py
"""
import json
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_arbulk_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9579")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
KEY = "ldleRead.aiKey.v1"
MM_KEY = "ldleRead.mmToken.v1"

fails = []
total = 0


def chk(name, got, want):
    global total
    total += 1
    ok = got == want if not isinstance(want, tuple) else want[0] <= got <= want[1]
    print(("OK   " if ok else "FAIL "), name, "|", got, "want", want)
    if not ok:
        fails.append(name)


def chk_true(name, cond, detail=""):
    global total
    total += 1
    print(("OK   " if cond else "FAIL "), name, "|", detail)
    if not cond:
        fails.append(name)


def W(n):
    """100 词桩的拼写:纯字母(方便正文分词),1 开始。"""
    return "zz" + chr(97 + (n - 1) // 26) + chr(97 + (n - 1) % 26)


def WA(n):
    """刷新后(第 6 段之后)词桩的拼写:首字母换成 q。"""
    return "q" + W(n)[1:]


# 墨墨桩:100 条今日已完成词(走 get_today_items),另有 100 条历史逾期记录不应混入。
STUB = r"""
(function(){
  window.__mmCalls = [];
  var json = function (o) { return JSON.stringify(o); };
  function bj(offsetDays) {
    var t = new Date(Date.now() + 8 * 3600 * 1000 - offsetDays * 86400000);
    t.setUTCHours(0, 0, 0, 0);
    return t.toISOString();
  }
  function zz(i) {
    var L = 'abcdefghijklmnopqrstuvwxyz';
    return 'zz' + L.charAt(Math.floor(i / 26)) + L.charAt(i % 26);
  }
  var N = 100;
  window.__mmAlt = false;
  window.Android = {
    copyText: function () {}, restartApp: function () {}, onReady: function () {},
    systemDark: function () { return !!window.__sysDark; },
    aiKeepAlive: function (on, text) {
      window.__ka = window.__ka || [];
      window.__ka.push({ on: !!on, text: String(text || '') });
    },
    maimemoCall: function (id, method, path, body, token) {
      window.__mmCalls.push({ id: id, method: method, path: path, body: body || '', token: token || '' });
      setTimeout(function () {
        if (path === '/memo/study/get_today_items') {
          var req = {};
          try { req = JSON.parse(body || '{}'); } catch (e) {}
          var today = [];
          if (req.is_finished === true) {
            for (var ti = 0; ti < N; ti++) {
              today.push({
                voc_id: 'voc-' + ti + (window.__mmAlt ? '-alt' : ''),
                voc_spelling: window.__mmAlt ? ('q' + zz(ti).slice(1)) : zz(ti),
                order: ti + 1, is_new: false, is_finished: true
              });
            }
          }
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: { today_items: today } }) }));
          return;
        }
        if (path === '/memo/study/get_study_progress') {
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [],
              data: { progress: { finished: 0, total: N, study_time: 1000 } } }) }));
          return;
        }
        if (path === '/memo/study/query_study_records') {
          var recs = [];
          for (var i = 0; i < N; i++) {
            // 历史逾期词:next_study_date 早于今天,不应混入今日词。
            recs.push({
              voc_id: 'old-' + i,
              voc_spelling: window.__mmAlt ? ('p' + zz(i).slice(1)) : ('o' + zz(i).slice(1)),
              add_date: bj(40), first_study_date: bj(30),
              last_study_date: bj(20), next_study_date: bj(3),
              last_response: 'VAGUE', study_count: 2, tags: []
            });
          }
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: { count: 0, records: recs } }) }));
          return;
        }
        window.__mmResult(id, json({ ok: false, status: 404, body: '{}' }));
      }, 20);
    }
  };
})();
"""


def make_analysis(heads):
    return {
        "groups": [{"theme": "日常与成长", "words": heads[:6], "note": "可放进同一组人物经历"}],
        "typeCandidates": [
            {"type": "人物故事", "score": 88, "reason": "多个词可放入同一人物经历"},
            {"type": "科普文章", "score": 60, "reason": "部分词可解释现象"}
        ],
        "recommended": {
            "type": "人物故事", "topic": "一个重新规划生活的人",
            "titleDirection": "转折与重新开始", "narrative": "第三人称线性叙事",
            "length": "short", "difficulty": "moderate", "strategy": "balanced", "targetCount": len(heads)
        },
        "hardWords": [],
        "reason": "词汇可自然容纳于同一主题"
    }


def make_plan(heads):
    return {
        "chosenType": "人物故事", "topic": "一个重新规划生活的人",
        "titleDirection": "转折与重新开始", "narrative": "第三人称线性叙事",
        "length": "short", "difficulty": "moderate", "density": "standard", "strategy": "balanced",
        "targetWords": [{"word": h, "role": "core", "repetitions": 1, "senseIndex": 0} for h in heads[:3]],
        "newWordSlots": [],
        "outline": [{"para": 1, "purpose": "开场", "targetWords": heads[:1]}],
        "expectedWords": 350, "notes": ""
    }


def make_article(heads):
    return {
        "title": "A New Start",
        "paragraphs": [
            "He met word1 and word2 on a quiet morning, and the journey felt like a small repair of his daily life.",
            "She was patient and curious, ready to borrow courage from a gentle notice and decide what to harvest next."
        ]
    }


def make_review(heads):
    return {
        "targets": [{"word": h, "used": False, "forms": [], "senses": [], "contextOk": True, "issues": []} for h in heads],
        "grammar": {"ok": True, "issues": []},
        "coherence": {"score": 88, "issues": []},
        "difficulty": {"actual": "moderate", "ok": True, "comment": ""},
        "learningValue": {"score": 80, "comment": ""},
        "metrics": {"usedCount": 0, "coverage": 0.0, "senseAccuracy": 1.0, "weightedRate": 0.05},
        "verdict": "pass",
        "fixes": []
    }


def boot(c):
    c.nav(BLANK)
    time.sleep(.4)
    c.ev("localStorage.removeItem(%r);localStorage.removeItem(%r);" % (MM_KEY, KEY))
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 2, "update_freq": "never",
                     "known_mode": "zk", "dev_mode": 0},
        "words": {}
    }, ensure_ascii=False))))
    c.ev("localStorage.setItem(%r,'sk-test-key-123456')" % KEY)
    c.ev("localStorage.setItem(%r,'mm-token-123456789')" % MM_KEY)
    c.nav(URL)
    for _ in range(100):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.6)


def click(c, sel, wait=.25):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def sheet_text(c):
    return c.ev("(document.querySelector('#sheet')||{}).textContent||''")


def wait_until(fn, seconds=8, step=.1):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step)
    return False


def ev_json(c, expr, awaitp=False):
    raw = c.ev(expr, awaitp)
    try:
        return json.loads(raw) if raw else None
    except Exception:
        return None


# 动态 mock:根据调用里的 system 提示判断阶段(analyze / plan / generate / review),
# 返回对应内容,支持 100 词与多篇系列(按输入 targets/words 生成对应词表)。
DYNAMIC_MOCK = r"""
window.__aiCalls = 0;
window.__aiTasks = [];
window.__aiInputs = [];
window.__aiFailOn = 0;
function parseUser(messages) {
  for (var i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      try { return JSON.parse(messages[i].content); } catch (e) { return null; }
    }
  }
  return null;
}
function headsOf(arr) {
  var out = [];
  for (var i = 0; i < (arr || []).length; i++) {
    var w = arr[i] && (arr[i].word || arr[i].head || arr[i]);
    if (w) out.push(String(w).toLowerCase());
  }
  return out;
}
window.__aiMock = function (messages, opts) {
  window.__aiCalls++;
  var sys = (messages && messages[0] && messages[0].content) || '';
  var inp = parseUser(messages);
  window.__aiInputs.push(inp);
  var task = sys.indexOf('词汇分析专家') >= 0 ? 'analyze'
    : sys.indexOf('选词分组') >= 0 ? 'group'
    : sys.indexOf('文章策划') >= 0 ? 'plan'
    : sys.indexOf('分级阅读作者') >= 0 ? 'generate'
    : sys.indexOf('写作与教学审校') >= 0 ? 'review'
    : sys.indexOf('局部修订') >= 0 ? 'patch' : 'other';
  window.__aiTasks.push(task);
  if (window.__aiFailOn && window.__aiCalls === window.__aiFailOn) {
    throw new Error('模拟失败');
  }
  var heads = [];
  if (task === 'group') {
    var ids = [];
    for (var wi = 0; wi < ((inp && inp.words) || []).length; wi++) {
      ids.push(inp.words[wi].id || inp.words[wi].word);
    }
    var size = +(inp && inp.maxPerArticle) || 12;
    var gs = [];
    for (var gi = 0; gi < ids.length; gi += size) {
      gs.push({ theme: '主题' + (gs.length + 1), words: ids.slice(gi, gi + size), note: '同主题' });
    }
    return { content: JSON.stringify({ groups: gs }) };
  }
  if (task === 'analyze') {
    heads = headsOf(inp && inp.words);
    return { content: JSON.stringify({
      groups: [{ theme: '日常与成长', words: heads.slice(0, 6), note: '同主题' }],
      typeCandidates: [{ type: '人物故事', score: 88, reason: '可放进同一人物经历' }],
      recommended: { type: '人物故事', topic: '一个重新规划生活的人', titleDirection: '转折与重新开始',
        narrative: '第三人称线性叙事', length: 'short', difficulty: 'moderate', strategy: 'balanced',
        targetCount: Math.min(heads.length, 12) },
      hardWords: [],
      reason: '词汇可自然容纳于同一主题'
    }) };
  }
  if (task === 'plan') {
    heads = headsOf(inp && inp.targets);
    return { content: JSON.stringify({
      chosenType: '人物故事', topic: '一个重新规划生活的人', titleDirection: '转折与重新开始',
      narrative: '第三人称线性叙事', length: 'short', difficulty: 'moderate', density: 'standard',
      strategy: 'balanced',
      targetWords: heads.slice(0, 4).map(function (h) { return { word: h, role: 'core', repetitions: 1, senseIndex: 0 }; }),
      newWordSlots: [], outline: [{ para: 1, purpose: '开场', targetWords: heads.slice(0, 1) }],
      expectedWords: 350, notes: ''
    }) };
  }
  if (task === 'generate') {
    heads = headsOf(inp && inp.targets);
    var used = heads.slice(0, 4).join(' ');
    return { content: JSON.stringify({
      title: 'A New Start',
      paragraphs: [
        'He met ' + used + ' on a quiet morning, and the journey felt like a small repair of his daily life.',
        'She was patient and curious, ready to borrow courage from a gentle notice and decide what to harvest next.'
      ]
    }) };
  }
  if (task === 'review') {
    heads = headsOf(inp && inp.targets);
    return { content: JSON.stringify({
      targets: heads.map(function (h) { return { word: h, used: true, forms: [h], senses: [], contextOk: true, issues: [] }; }),
      grammar: { ok: true, issues: [] }, coherence: { score: 88, issues: [] },
      difficulty: { actual: 'moderate', ok: true, comment: '' },
      learningValue: { score: 80, comment: '' },
      metrics: {}, verdict: 'pass', fixes: []
    }) };
  }
  return { content: JSON.stringify({ fixes: [] }) };
};
"""


# 给动态 mock 包一层:统计同时在途的 AI 请求数,并放慢 50ms 让并发能重叠出来。
DLY_MOCK = r"""
(function(){
  var raw = window.__aiMock;
  window.__aiActive = 0;
  window.__aiMaxActive = 0;
  window.__aiMock = function (messages, opts) {
    window.__aiActive++;
    if (window.__aiActive > window.__aiMaxActive) window.__aiMaxActive = window.__aiActive;
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          Promise.resolve(raw(messages, opts)).then(function (v) {
            window.__aiActive--; resolve(v);
          }, function (e) {
            window.__aiActive--; reject(e);
          });
        } catch (e) {
          window.__aiActive--; reject(e);
        }
      }, 50);
    });
  };
})();
"""


def idb_rows(c, store):
    raw = c.ev(
        "(function(){return new Promise(function(res){var r=indexedDB.open('ldleRead.mobile');"
        "r.onsuccess=function(){var q=r.result.transaction(%r,'readonly').objectStore(%r).getAll();"
        "q.onsuccess=function(){res(JSON.stringify(q.result||[]));};};});})()"
        % (store, store), True) or "[]"
    try:
        return json.loads(raw)
    except Exception:
        return []


def main():
    c = CDP()
    try:
        c.call("Page.addScriptToEvaluateOnNewDocument", source=STUB)
        boot(c)
        c.ev(DYNAMIC_MOCK)
        c.ev(DLY_MOCK)
        c.ev("window.__ar.clearCache && window.__ar.clearCache();")
        time.sleep(.4)

        # ---------- 1) 面板选词界面 ----------
        click(c, ".tab[data-tab=me]", .35)
        click(c, "[data-act=ar-open]", .8)
        wait_until(lambda: "词源" in sheet_text(c), 6)
        time.sleep(.3)
        chk_true("面板有目标词区块", "目标词" in sheet_text(c), sheet_text(c)[:200])
        chk_true("面板有滑块", c.ev("!!document.querySelector('#arSelRange')"), "")
        chk_true("滑块最大值=单次上限 96", c.ev("+document.querySelector('#arSelRange').max"), 96)
        chk("默认选中上限 96 词", c.ev("+document.querySelector('#arSelRange').value"), 96)
        chk("默认勾选 96 个", c.ev("document.querySelectorAll('#arSelList input:checked').length"), 96)
        hint24 = c.ev("(document.querySelector('#arSelHint')||{}).textContent||''")
        chk_true("选词提示说明 24 词/篇与 96 词上限", "每篇最多 24" in hint24 and "最多选 96" in hint24, hint24)
        chk_true("有全选/清空/随机按钮",
                 c.ev("!!document.querySelector('[data-ar-act=sel-all]') && "
                      "!!document.querySelector('[data-ar-act=sel-none]') && "
                      "!!document.querySelector('[data-ar-act=sel-random]')"), "")
        # 滑块拉到 30 词 → 预估拆成 2 篇(单篇上限 24)
        c.ev("(function(){var r=document.querySelector('#arSelRange');r.value=30;"
             "r.dispatchEvent(new Event('input',{bubbles:true}));})()")
        time.sleep(.3)
        chk("滑块拉 30 词", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 30)
        hint30 = c.ev("(document.querySelector('#arSelHint')||{}).textContent||''")
        chk_true("30 词提示拆成 2 篇", "2 篇" in hint30 and "24" in hint30, hint30)
        chk("30 词勾选数", c.ev("document.querySelectorAll('#arSelList input:checked').length"), 30)
        # 取消勾选一个词
        c.ev("(function(){var b=document.querySelector('#arSelList input[data-ar-sel-head]');"
             "if(b){b.checked=false;b.dispatchEvent(new Event('change',{bubbles:true}));}})()")
        time.sleep(.3)
        chk("取消勾选后 29 词", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 29)
        # 清空 → 0;随机 → 回到原数量(29)
        click(c, "[data-ar-act=sel-none]", .25)
        chk("清空后 0 词", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 0)
        chk_true("0 词时提示至少选 1 个", "至少选 1 个" in c.ev(
            "(document.querySelector('#arSelHint')||{}).textContent||''"), "")
        click(c, "[data-ar-act=start]", .4)
        chk_true("0 词点开始被拦住", "还没选词" in sheet_text(c), sheet_text(c)[:80])
        click(c, "[data-close]", .3)
        c.ev("window.__ar.open();")
        time.sleep(.4)
        # 选词折叠:默认折叠详情、不常用/已掌握分组;点开后记忆到设置,重开面板保持
        fold0 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("默认折叠单词详情", fold0.get("detail") is False, str(fold0))
        chk_true("默认折叠不常用分组", fold0.get("rareOpen") is False, str(fold0))
        chk_true("有单词详情按钮", c.ev("!!document.querySelector('[data-ar-act=sel-detail-toggle]')"), "")
        chk_true("折叠时按钮显示展开详情",
                 "展开详情" in (c.ev("(document.querySelector('[data-ar-act=sel-detail-toggle]')||{}).textContent||''") or ""),
                 c.ev("(document.querySelector('[data-ar-act=sel-detail-toggle]')||{}).textContent||''"))
        # 测试桩词的词典排名都在常用区,先把前 3 个词标成已掌握,验证「不常用/已掌握」折叠分组
        lv3 = ev_json(c, "JSON.stringify(window.__ar.words().slice(0,3).map(function(w){return w.familiarity.level;}))")
        chk_true("测试前 3 词不是已掌握", all(x != "mastered" for x in lv3), str(lv3))
        # 前面清空过勾选,先全选再验证折叠不影响勾选
        click(c, "[data-ar-act=sel-all]", .25)
        c.ev("window.__ar.markKnown(%s);window.__ar.markKnown(%s);window.__ar.markKnown(%s);"
             "window.__ar.open();" % (json.dumps(W(1)), json.dumps(W(2)), json.dumps(W(3))))
        time.sleep(.45)
        chk("重新打开仍保留 96 词上限", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 96)
        fold0 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("已掌握词进入不常用分组", (fold0.get("rareCount") or 0) >= 3, str(fold0))
        chk_true("有折叠的不常用分组按钮", c.ev("!!document.querySelector('[data-ar-act=sel-rare-toggle]')"), "")
        chk_true("默认不渲染不常用分组里的词",
                 c.ev("document.querySelectorAll('#arSelList .ar-sel-chip').length") == 100 - (fold0.get("rareCount") or 0),
                 c.ev("document.querySelectorAll('#arSelList .ar-sel-chip').length"))
        chk_true("折叠时 chip 不显示释义",
                 c.ev("document.querySelectorAll('#arSelList .ar-sel-chip.detail').length") == 0, "")
        # 展开单词详情
        click(c, "[data-ar-act=sel-detail-toggle]", .3)
        fold1 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("点开后详情展开", fold1.get("detail") is True, str(fold1))
        chk_true("展开后 chip 带释义行",
                 c.ev("document.querySelectorAll('#arSelList .ar-sel-chip.detail').length") > 0,
                 c.ev("document.querySelectorAll('#arSelList .ar-sel-chip.detail').length"))
        chk_true("详情按钮变为收起详情",
                 "收起详情" in (c.ev("(document.querySelector('[data-ar-act=sel-detail-toggle]')||{}).textContent||''") or ""),
                 c.ev("(document.querySelector('[data-ar-act=sel-detail-toggle]')||{}).textContent||''"))
        chk("展开详情不丢勾选(已选总数不变)", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 96)
        chk("展开详情后可见词仍勾选", c.ev("document.querySelectorAll('#arSelList input:checked').length"), 93)
        # 展开不常用分组
        click(c, "[data-ar-act=sel-rare-toggle]", .3)
        fold2 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("点开后不常用分组展开", fold2.get("rareOpen") is True, str(fold2))
        chk("展开不常用分组后词数补齐",
            c.ev("document.querySelectorAll('#arSelList .ar-sel-chip').length"), 100)
        # 记忆:关掉重开面板仍保持展开
        click(c, "[data-close]", .3)
        c.ev("window.__ar.open();")
        time.sleep(.45)
        fold3 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("重开面板记住详情展开", fold3.get("detail") is True, str(fold3))
        chk_true("重开面板记住不常用分组展开", fold3.get("rareOpen") is True, str(fold3))
        chk("折叠状态写入设置",
            c.ev("JSON.parse(localStorage.getItem('ldleRead.mobile.v1')).settings.ai_read_sel_detail"), 1)
        chk("不常用分组状态写入设置",
            c.ev("JSON.parse(localStorage.getItem('ldleRead.mobile.v1')).settings.ai_read_sel_rare_open"), 1)
        # 还原为默认折叠,后续流程保持简洁
        click(c, "[data-ar-act=sel-detail-toggle]", .25)
        click(c, "[data-ar-act=sel-rare-toggle]", .25)
        fold4 = ev_json(c, "JSON.stringify(window.__ar.selFold())")
        chk_true("再次点击收起并记住折叠", fold4.get("detail") is False and fold4.get("rareOpen") is False, str(fold4))
        # 清掉测试用的已掌握标记,后续分析/生成场景不受影响
        c.ev("window.__ar.clearWord(%s);window.__ar.clearWord(%s);window.__ar.clearWord(%s);"
             "window.__ar.open();" % (json.dumps(W(1)), json.dumps(W(2)), json.dumps(W(3))))
        time.sleep(.45)

        # 重新打开面板:随机选词会重新抽 24 词(默认数量)
        c.ev("window.__ar.open();")
        time.sleep(.4)
        c.ev("window.__ar.setForm && 0;")
        click(c, "[data-ar-act=sel-random]", .3)
        sel = ev_json(c, "JSON.stringify(window.__ar.sel())")
        chk("随机选词默认抽 24 词", len(sel.get("seq") or []), 24)
        selA = list(sel.get("seq") or [])
        click(c, "[data-ar-act=sel-random]", .3)
        selB = list(ev_json(c, "JSON.stringify(window.__ar.sel())").get("seq") or [])
        chk_true("两次随机结果不同(顺序或集合)", selA != selB, str(selA[:4]) + " vs " + str(selB[:4]))
        # 全选 96 词(上限 4 篇 × 24 词)
        click(c, "[data-ar-act=sel-all]", .3)
        chk("全选上限 96 词", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 96)
        hint100 = c.ev("(document.querySelector('#arSelHint')||{}).textContent||''")
        chk_true("96 词提示拆成 4 篇", "4 篇" in hint100 and "24" in hint100, hint100)
        chk("分组:96 词 → 4 组", len(ev_json(c, "JSON.stringify(window.__ar.groups())")), 4)
        chk("分组:每篇恰好 24 词", [len(g) for g in ev_json(c, "JSON.stringify(window.__ar.groups())")],
            [24, 24, 24, 24])
        chk_true("分组每组 ≤24",
                 max(len(g) for g in ev_json(c, "JSON.stringify(window.__ar.groups())")) <= 24,
                 str([len(g) for g in ev_json(c, "JSON.stringify(window.__ar.groups())")]))

        # ---------- 2) 96 词完整流程:分析分批(96/48=2 次)+ 固定 24 词分组 + 4 篇系列 ----------
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];window.__aiFailOn=0;"
             "window.__aiActive=0;window.__aiMaxActive=0;window.__ka=[];")
        mock_sel = ev_json(c, "JSON.stringify(window.__ar.sel())")
        click(c, "[data-ar-act=start]", .5)
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 25)
        chk_true("96 词能出推荐方案(不再 JSON 报错)", ok, sheet_text(c)[:140])
        max_an = c.ev("window.__aiMaxActive") or 0
        chk_true("分析 2 批并行发出", max_an >= 2 and max_an <= 4, str(max_an))
        ka1 = ev_json(c, "JSON.stringify(window.__ka||[])")
        chk_true("分析阶段开启前台保活", any(x.get("on") for x in ka1), str(ka1[:3]))
        chk_true("方案就绪后关闭前台保活", bool(ka1) and ka1[-1].get("on") is False, str(ka1[-2:]))
        tasks = ev_json(c, "JSON.stringify(window.__aiTasks||[])")
        chk("分析分批 2 次(48+48)", tasks.count("analyze"), 2)
        chk("不再发 AI 分组调用", tasks.count("group"), 0)
        chk("分析未报错", ev_json(c, "JSON.stringify(window.__ar.state())")["error"], "")
        chk("分组来源是本地固定分组", ev_json(c, "JSON.stringify(window.__ar.state())")["groupSource"], "local")
        fixed_groups = ev_json(c, "JSON.stringify(window.__ar.groups())")
        chk("固定分组 96 词 → 4 篇", [len(g) for g in fixed_groups], [24, 24, 24, 24])
        chk_true("固定分组每组 24 词且覆盖 96 词",
                 all(len(g) == 24 for g in fixed_groups) and sum(len(g) for g in fixed_groups) == 96,
                 str([len(g) for g in fixed_groups]))
        chk("分组无额外主题", ev_json(c, "JSON.stringify(window.__ar.groupThemes())"), [])
        chk_true("方案页显示固定分组", "固定分组" in sheet_text(c) and "4 篇" in sheet_text(c),
                 sheet_text(c)[:220])
        chk_true("方案页目标词 96", "目标词（96）" in sheet_text(c), "")
        # 每批词数不超过 48
        an_sizes = ev_json(c, "JSON.stringify((window.__aiInputs||[]).filter(function(x){return x&&x.words&&x.dayKey;}).map(function(x){return x.words.length;}))")
        chk_true("单次分析最多 48 词", all(n <= 48 for n in an_sizes) and sum(an_sizes) == 96, str(an_sizes))
        # 生成:4 篇 × (plan+generate+review),多篇并发
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];"
             "window.__aiActive=0;window.__aiMaxActive=0;window.__ka=[];")
        click(c, "[data-ar-act=gen-plan]", .5)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 40)
        chk_true("96 词生成系列结果页", ok, sheet_text(c)[:140])
        max_gen = c.ev("window.__aiMaxActive") or 0
        chk_true("多篇并发生成(同时在途 2~4 个)", max_gen >= 2 and max_gen <= 4, str(max_gen))
        ka2 = ev_json(c, "JSON.stringify(window.__ka||[])")
        chk_true("生成阶段开启前台保活", any(x.get("on") for x in ka2), str(ka2[:3]))
        chk_true("生成结束后关闭前台保活", bool(ka2) and ka2[-1].get("on") is False, str(ka2[-2:]))
        # 自动导入:结果页出现时已写入书库,不用再点保存
        pre_save_books = [b for b in idb_rows(c, "books") if b.get("aiReading")]
        chk("结果页出现前已自动保存 1 本系列书", len(pre_save_books), 1)
        chk("自动保存的系列书 4 章", len((pre_save_books[0] if pre_save_books else {}).get("chapters") or []), 4)
        chk_true("结果页提示已自动保存", "已自动保存" in sheet_text(c), sheet_text(c)[:100])
        tasks2 = ev_json(c, "JSON.stringify(window.__aiTasks||[])")
        chk("系列规划 4 次", tasks2.count("plan"), 4)
        chk("系列生成 4 次", tasks2.count("generate"), 4)
        chk("系列复查 4 次", tasks2.count("review"), 4)
        chk_true("结果页是系列", "系列阅读" in sheet_text(c) and "4 篇" in sheet_text(c),
                 sheet_text(c)[:160])
        chk("结果页 4 个分篇区块", c.ev("document.querySelectorAll('.ar-series-part').length"), 4)
        dft = ev_json(c, "JSON.stringify(window.__ar.draft())")
        chk_true("草稿标 series", dft.get("series") is True, str(dft.get("series")))
        chk("草稿 4 篇", len(dft.get("parts") or []), 4)
        # 保存 → 系列书 4 章
        click(c, "[data-ar-act=save]", 1.4)
        chk_true("保存后进入阅读器", c.ev("!!document.querySelector('#view .reader-wrap')"), "")
        books = json.loads(c.ev(
            "(function(){return new Promise(function(res){var r=indexedDB.open('ldleRead.mobile');"
            "r.onsuccess=function(){var q=r.result.transaction('books','readonly').objectStore('books').getAll();"
            "q.onsuccess=function(){res(JSON.stringify(q.result||[]));};};});})()", True) or "[]")
        arb = [b for b in books if b.get("aiReading")]
        chk("保存 1 本系列书", len(arb), 1)
        bk = arb[0] if arb else {}
        chk("系列书 4 章", len(bk.get("chapters") or []), 4)
        chk_true("系列书 meta.series", (bk.get("meta") or {}).get("series") is True, str(bk.get("meta"))[:120])
        chk_true("系列书 targetDetails 覆盖 96 词", len(bk.get("targetDetails") or []) == 96,
                 len(bk.get("targetDetails") or []))
        chk_true("系列书 report.parts 4 篇", len((bk.get("report") or {}).get("parts") or []) == 4,
                 len((bk.get("report") or {}).get("parts") or []))
        # AI 书阅读页不再显示「0 级」;每章只按本篇目标词高亮与查语境
        meta_txt = c.ev("(document.querySelector('.reader-meta')||{}).textContent||''")
        chk_true("阅读页 meta 显示 AI 阅读且无 0 级", "AI 阅读" in meta_txt and "0 级" not in meta_txt, meta_txt)
        td = bk.get("targetDetails") or []
        p1_heads = [d.get("head") for d in td if d.get("part") == 1]
        p2_heads = [d.get("head") for d in td if d.get("part") == 2]
        p1_set = set((d.get("word") or "").lower() for d in td if d.get("part") == 1)
        p2_set = set((d.get("word") or "").lower() for d in td if d.get("part") == 2)
        chk_true("第 1 篇有目标词", len(p1_heads) > 0, len(p1_heads))
        ctx1 = c.ev("(function(){var a=window.__ar.context(%s),b=window.__ar.context(%s);"
                    "return JSON.stringify({a:!!a,b:!!b});})()"
                    % (json.dumps(p1_heads[0]), json.dumps(p2_heads[0])))
        chk_true("第 1 章语境不含第 2 篇目标词", json.loads(ctx1 or "{}") == {"a": True, "b": False}, ctx1)
        hl1 = [w.lower() for w in (c.ev(
            "[...document.querySelectorAll('.reader-body .w.ar-t')].map(function(e){return e.dataset.w;})") or [])]
        chk_true("第 1 章高亮属于本篇", len(hl1) > 0 and set(hl1) <= p1_set and not (set(hl1) & p2_set),
                 "hl=%s p1=%s" % (hl1[:6], len(p1_set)))
        click(c, "[data-act=finish]", .4)
        click(c, "[data-act=next]", .6)
        meta2 = c.ev("(document.querySelector('.reader-meta')||{}).textContent||''")
        chk_true("第 2 章 meta 也显示 AI 阅读", "AI 阅读" in meta2 and "0 级" not in meta2, meta2)
        ctx2 = c.ev("(function(){var a=window.__ar.context(%s),b=window.__ar.context(%s);"
                    "return JSON.stringify({a:!!a,b:!!b});})()"
                    % (json.dumps(p2_heads[0]), json.dumps(p1_heads[0])))
        chk_true("第 2 章语境不含第 1 篇目标词", json.loads(ctx2 or "{}") == {"a": True, "b": False}, ctx2)
        hl2 = [w.lower() for w in (c.ev(
            "[...document.querySelectorAll('.reader-body .w.ar-t')].map(function(e){return e.dataset.w;})") or [])]
        chk_true("第 2 章高亮属于本篇", len(hl2) > 0 and set(hl2) <= p2_set and not (set(hl2) & p1_set),
                 "hl=%s p2=%s" % (hl2[:6], len(p2_set)))
        click(c, "[data-act=finish]", .4)
        # 读完剩下 2 章 → 全部读完历史才显示「已读完」
        for _ in range(2):
            click(c, "[data-act=next]", .5)
            click(c, "[data-act=finish]", .4)
        click(c, "#backBtn", .4)
        click(c, ".tab[data-tab=me]", .35)
        click(c, "[data-act=ar-history]", .5)
        hist_txt = c.ev("(document.querySelector('#view')||{}).textContent||''")
        chk_true("历史列表系列书显示已读完", "已读完" in hist_txt and "4 篇" in hist_txt, hist_txt[:160])
        click(c, "#backBtn", .3)

        # ---------- 3) 截断 JSON 修复:模型输出被截断仍能解析 ----------
        trunc = ('{"title":"Cut","paragraphs":["He met word1 and word2 on a quiet morning, and the '
                 'journey felt like a small repair of his daily life.","She was patient and curious')
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];"
             "window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "var sys=(messages&&messages[0]&&messages[0].content)||'';"
             "var task=sys.indexOf('词汇分析专家')>=0?'analyze':sys.indexOf('文章策划')>=0?'plan':"
             "sys.indexOf('分级阅读作者')>=0?'generate':sys.indexOf('写作与教学审校')>=0?'review':'other';"
             "window.__aiTasks.push(task);"
             "var inp=null;for(var i=messages.length-1;i>=0;i--){if(messages[i].role==='user'){try{inp=JSON.parse(messages[i].content);break;}catch(e){}}}"
             "window.__aiInputs.push(inp);"
             "if(task==='generate')return {content:%s};"
             "if(task==='analyze'){var hs=[];for(var j=0;j<inp.words.length;j++)hs.push(inp.words[j].word);"
             "return {content:JSON.stringify({groups:[{theme:'t',words:hs.slice(0,3),note:''}],typeCandidates:[{type:'人物故事',score:80,reason:''}],recommended:{type:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',strategy:'balanced',targetCount:3},hardWords:[],reason:'r'})};}"
             "if(task==='plan'){var ts=[];for(var k=0;k<inp.targets.length;k++)ts.push({word:inp.targets[k].word,role:'core',repetitions:1,senseIndex:0});"
             "return {content:JSON.stringify({chosenType:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',density:'standard',strategy:'balanced',targetWords:ts,newWordSlots:[],outline:[],expectedWords:350,notes:''})};}"
             "if(task==='review'){var rs=[];for(var m=0;m<inp.targets.length;m++)rs.push({word:inp.targets[m].word,used:true,forms:[],senses:[],contextOk:true,issues:[]});"
             "return {content:JSON.stringify({targets:rs,grammar:{ok:true,issues:[]},coherence:{score:80,issues:[]},difficulty:{actual:'moderate',ok:true,comment:''},learningValue:{score:80,comment:''},metrics:{},verdict:'pass',fixes:[]})};}"
             "return {content:'{}'};};" % json.dumps(trunc, ensure_ascii=False))
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        books_b3 = len([b for b in idb_rows(c, "books") if b.get("aiReading")])
        c.ev("window.__ar.select(%s);" % json.dumps([W(1), W(2), W(3)]))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("截断场景出方案", ok, sheet_text(c)[:100])
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("截断 JSON 自动补齐后出结果", ok, sheet_text(c)[:120])
        chk("单篇结果也自动保存",
            len([b for b in idb_rows(c, "books") if b.get("aiReading")]), books_b3 + 1)
        dft2 = ev_json(c, "JSON.stringify(window.__ar.draft())")
        chk_true("截断修复保留已写段落",
                 "small repair" in json.dumps(dft2.get("article") or {}, ensure_ascii=False),
                 json.dumps(dft2.get("article") or {}, ensure_ascii=False)[:140])
        click(c, "[data-ar-act=discard]", .5)
        chk("放弃后自动保存的书被移除",
            len([b for b in idb_rows(c, "books") if b.get("aiReading")]), books_b3)

        # ---------- 4) 部分选词:只分析/生成选中的词 ----------
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        c.ev("window.__ar.select(%s);" % json.dumps([W(5), W(6)]))
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];")
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("选 2 词出方案", ok, sheet_text(c)[:100])
        an_in = ev_json(c, "JSON.stringify((window.__aiInputs||[]).filter(function(x){return x&&x.words;})[0]||{})")
        chk("分析只发选中的 2 词", len(an_in.get("words") or []), 2)
        chk_true("分析词是第 5/6 个词",
                 sorted(w.get("word") for w in (an_in.get("words") or [])) == sorted([W(5), W(6)]),
                 str([w.get("word") for w in (an_in.get("words") or [])]))
        chk_true("方案页目标词（2）", "目标词（2）" in sheet_text(c), sheet_text(c)[:160])
        chk_true("2 词不出现固定分组", "固定分组" not in sheet_text(c), "")
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("2 词生成单篇", ok and "系列阅读" not in sheet_text(c), sheet_text(c)[:120])
        click(c, "[data-ar-act=discard]", .3)

        # ---------- 5) 固定分组:30 词 → 24+6,不再发 AI 分组调用 ----------
        heads30 = [W(i + 1) for i in range(30)]
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        c.ev(DYNAMIC_MOCK)
        c.ev("window.__ar.select(%s);" % json.dumps(heads30))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 10)
        chk_true("30 词场景出方案", ok, sheet_text(c)[:120])
        gs_big = ev_json(c, "JSON.stringify(window.__ar.groups())")
        chk("30 词固定分组成 24+6", [len(g) for g in gs_big], [24, 6])
        chk("固定分组来源是 local", ev_json(c, "JSON.stringify(window.__ar.state())")["groupSource"], "local")
        tasks5 = ev_json(c, "JSON.stringify(window.__aiTasks||[])")
        chk("30 词不发分组请求", tasks5.count("group"), 0)
        chk_true("固定分组方案页展示 2 篇", "固定分组" in sheet_text(c) and "2 篇" in sheet_text(c),
                 sheet_text(c)[:200])
        click(c, "[data-ar-act=cancel]", .3)

        # ---------- 6) 刷新今日词:绕过缓存真的重拉,数量相同但词不同时列表重建 ----------
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        c.ev("window.__mmAlt = false;window.__mmCalls = [];")
        click(c, "[data-close]", .25) if c.ev("!!document.querySelector('#sheet [data-close]')") else None
        c.ev("window.__ar.open();")
        time.sleep(.9)
        wait_until(lambda: "词源" in sheet_text(c), 6)
        first_word = c.ev("(document.querySelector('#arSelList input[data-ar-sel-head]')||{}).dataset ? document.querySelector('#arSelList input[data-ar-sel-head]').dataset.arSelHead : ''")
        q_before = c.ev("window.__mmCalls.filter(function(x){return x.path.indexOf('query_study')>=0;}).length")
        c.ev("window.__mmAlt = true;")
        dis_now = c.ev("(function(){var e=document.querySelector('[data-ar-act=refresh]');if(!e)return null;"
                       "e.click();return e.disabled;})()")
        # 点完同步禁用按钮,防连点
        chk_true("刷新中按钮禁用防连点", dis_now is True, str(dis_now))
        ok = wait_until(lambda: "词源" in (c.ev("(document.querySelector('#arTodayLine')||{}).textContent||''") or "") and
                        "正在" not in (c.ev("(document.querySelector('#arTodayLine')||{}).textContent||''") or ""), 8)
        time.sleep(.3)
        chk_true("刷新完成显示词源", ok, c.ev("(document.querySelector('#arTodayLine')||{}).textContent||''"))
        q_after = c.ev("window.__mmCalls.filter(function(x){return x.path.indexOf('query_study')>=0;}).length")
        chk("刷新真的重新请求墨墨", q_after - q_before, 1)
        chk_true("刷新后按钮恢复可用", c.ev("(document.querySelector('[data-ar-act=refresh]')||{}).disabled") is False, "")
        new_word = c.ev("(document.querySelector('#arSelList input[data-ar-sel-head]')||{}).dataset ? document.querySelector('#arSelList input[data-ar-sel-head]').dataset.arSelHead : ''")
        chk_true("刷新后选词列表换成新词", new_word != first_word and new_word.startswith("q"), "%s -> %s" % (first_word, new_word))
        chk("刷新后默认选中上限 96 词", ev_json(c, "JSON.stringify(window.__ar.state())")["selectedCount"], 96)
        click(c, "[data-close]", .25) if c.ev("!!document.querySelector('#sheet [data-close]')") else None

        # ---------- 7) 非 JSON 输出兼容:生成返回纯文本文章也能保存阅读 ----------
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        plain_art = ("Title: The Quiet Harbor\n\n"
                     "Mia walked along the quiet harbor at dawn, watching the fishing boats return with their catch. "
                     "She had always wanted to repair the old wooden sign near the dock.\n\n"
                     "Later that morning, a patient neighbor helped her carry the tools, and they finished the work before noon.")
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];window.__aiTrunc=0;"
             "window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "var sys=(messages&&messages[0]&&messages[0].content)||'';"
             "var task=sys.indexOf('词汇分析专家')>=0?'analyze':sys.indexOf('文章策划')>=0?'plan':"
             "sys.indexOf('分级阅读作者')>=0?'generate':sys.indexOf('写作与教学审校')>=0?'review':'other';"
             "window.__aiTasks.push(task);"
             "var inp=null;for(var i=messages.length-1;i>=0;i--){if(messages[i].role==='user'){try{inp=JSON.parse(messages[i].content);break;}catch(e){}}}"
             "window.__aiInputs.push(inp);"
             "if(task==='generate')return {content:%s};"
             "if(task==='analyze'){var hs=[];for(var j=0;j<inp.words.length;j++)hs.push(inp.words[j].word);"
             "return {content:JSON.stringify({groups:[{theme:'t',words:hs.slice(0,3),note:''}],typeCandidates:[{type:'人物故事',score:80,reason:''}],recommended:{type:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',strategy:'balanced',targetCount:3},hardWords:[],reason:'r'})};}"
             "if(task==='plan'){var ts=[];for(var k=0;k<inp.targets.length;k++)ts.push({word:inp.targets[k].word,role:'core',repetitions:1,senseIndex:0});"
             "return {content:JSON.stringify({chosenType:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',density:'standard',strategy:'balanced',targetWords:ts,newWordSlots:[],outline:[],expectedWords:350,notes:''})};}"
             "if(task==='review'){var rs=[];for(var m=0;m<inp.targets.length;m++)rs.push({word:inp.targets[m].word,used:true,forms:[],senses:[],contextOk:true,issues:[]});"
             "return {content:JSON.stringify({targets:rs,grammar:{ok:true,issues:[]},coherence:{score:80,issues:[]},difficulty:{actual:'moderate',ok:true,comment:''},learningValue:{score:80,comment:''},metrics:{},verdict:'pass',fixes:[]})};}"
             "return {content:'{}'};};" % json.dumps(plain_art, ensure_ascii=False))
        c.ev("window.__ar.select(%s);" % json.dumps([WA(1), WA(2), WA(3)]))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("纯文本场景出方案", ok, sheet_text(c)[:100])
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("非 JSON 文章也能出结果页", ok, sheet_text(c)[:140])
        dft3 = ev_json(c, "JSON.stringify(window.__ar.draft())")
        art3 = (dft3 or {}).get("article") or {}
        chk("非 JSON 恢复标题", art3.get("title"), "The Quiet Harbor")
        chk("非 JSON 恢复两段正文", len(art3.get("paragraphs") or []), 2)
        chk_true("非 JSON 正文含首段内容", "quiet harbor" in json.dumps(art3, ensure_ascii=False),
                 json.dumps(art3, ensure_ascii=False)[:160])
        click(c, "[data-ar-act=discard]", .3)

        # ---------- 8) 截断自动加大 max_tokens 重试:首次 finish=length,第二次成功 ----------
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];window.__aiTok=[];window.__aiTrunc=0;"
             "window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "var sys=(messages&&messages[0]&&messages[0].content)||'';"
             "var task=sys.indexOf('词汇分析专家')>=0?'analyze':sys.indexOf('文章策划')>=0?'plan':"
             "sys.indexOf('分级阅读作者')>=0?'generate':sys.indexOf('写作与教学审校')>=0?'review':'other';"
             "window.__aiTasks.push(task);"
             "var inp=null;for(var i=messages.length-1;i>=0;i--){if(messages[i].role==='user'){try{inp=JSON.parse(messages[i].content);break;}catch(e){}}}"
             "window.__aiInputs.push(inp);"
             "if(task==='generate'){window.__aiTok.push(opts&&opts.max_tokens);"
             "if(window.__aiTrunc===0){window.__aiTrunc++;"
             "return {content:'{\"title\":\"Cut\",\"paragraphs\":[\"Mia walked along the quiet harbor at dawn, watching the boats return with their catch. She had always wanted to repair the old wooden sign near the dock, and at last the morning was calm and bright.\",\"Later that morning a patient neighbor helped her carry the tools',finish:'length',usage:{}};}"
             "return {content:JSON.stringify({title:'Full Article',paragraphs:['Mia walked along the quiet harbor at dawn, watching the boats return with their catch.','Later that morning a patient neighbor helped her carry the tools, and they finished the repair before noon.']})};}"
             "if(task==='analyze'){var hs=[];for(var j=0;j<inp.words.length;j++)hs.push(inp.words[j].word);"
             "return {content:JSON.stringify({groups:[{theme:'t',words:hs.slice(0,3),note:''}],typeCandidates:[{type:'人物故事',score:80,reason:''}],recommended:{type:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',strategy:'balanced',targetCount:3},hardWords:[],reason:'r'})};}"
             "if(task==='plan'){var ts=[];for(var k=0;k<inp.targets.length;k++)ts.push({word:inp.targets[k].word,role:'core',repetitions:1,senseIndex:0});"
             "return {content:JSON.stringify({chosenType:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',density:'standard',strategy:'balanced',targetWords:ts,newWordSlots:[],outline:[],expectedWords:350,notes:''})};}"
             "if(task==='review'){var rs=[];for(var m=0;m<inp.targets.length;m++)rs.push({word:inp.targets[m].word,used:true,forms:[],senses:[],contextOk:true,issues:[]});"
             "return {content:JSON.stringify({targets:rs,grammar:{ok:true,issues:[]},coherence:{score:80,issues:[]},difficulty:{actual:'moderate',ok:true,comment:''},learningValue:{score:80,comment:''},metrics:{},verdict:'pass',fixes:[]})};}"
             "return {content:'{}'};};")
        c.ev("window.__ar.select(%s);" % json.dumps([WA(1), WA(2), WA(3)]))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("截断后加大 token 重试成功", ok, sheet_text(c)[:140])
        toks = ev_json(c, "JSON.stringify(window.__aiTok||[])")
        chk_true("生成请求次数=2(截断重试 1 次)", len(toks) == 2, str(toks))
        chk_true("第二次 max_tokens 大于第一次", len(toks) == 2 and toks[1] > toks[0], str(toks))
        dft4 = ev_json(c, "JSON.stringify(window.__ar.draft())")
        chk("重试后拿到完整文章标题", ((dft4 or {}).get("article") or {}).get("title"), "Full Article")
        click(c, "[data-ar-act=discard]", .3)

        # ---------- 9) 后台运行:加载界面点「后台运行」收起面板继续阅读,浮条点回,完成后自动保存并提示 ----------
        c.ev("window.__ar.clearCache();")
        time.sleep(.35)
        c.ev("window.__aiCalls=0;window.__aiTasks=[];window.__aiInputs=[];window.__ka=[];"
             "window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "var sys=(messages&&messages[0]&&messages[0].content)||'';"
             "var task=sys.indexOf('词汇分析专家')>=0?'analyze':sys.indexOf('文章策划')>=0?'plan':"
             "sys.indexOf('分级阅读作者')>=0?'generate':sys.indexOf('写作与教学审校')>=0?'review':'other';"
             "window.__aiTasks.push(task);"
             "var inp=null;for(var i=messages.length-1;i>=0;i--){if(messages[i].role==='user'){try{inp=JSON.parse(messages[i].content);break;}catch(e){}}}"
             "window.__aiInputs.push(inp);"
             "var slow=task==='generate'?500:120;"
             "return new Promise(function(res){setTimeout(function(){"
             "if(task==='analyze'){var hs=[];for(var j=0;j<inp.words.length;j++)hs.push(inp.words[j].word);"
             "res({content:JSON.stringify({groups:[{theme:'t',words:hs.slice(0,3),note:''}],typeCandidates:[{type:'人物故事',score:80,reason:''}],recommended:{type:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',strategy:'balanced',targetCount:3},hardWords:[],reason:'r'})});return;}"
             "if(task==='plan'){var ts=[];for(var k=0;k<inp.targets.length;k++)ts.push({word:inp.targets[k].word,role:'core',repetitions:1,senseIndex:0});"
             "res({content:JSON.stringify({chosenType:'人物故事',topic:'主题',titleDirection:'',narrative:'',length:'short',difficulty:'moderate',density:'standard',strategy:'balanced',targetWords:ts,newWordSlots:[],outline:[],expectedWords:350,notes:''})});return;}"
             "if(task==='generate'){res({content:JSON.stringify({title:'Background Article',paragraphs:['Mia walked along the quiet harbor at dawn, watching the fishing boats return with their catch and the morning light spread across the water.','Later that morning a patient neighbor helped her carry the tools, and they finished the repair before noon with quiet satisfaction.']})});return;}"
             "if(task==='review'){var rs=[];for(var m=0;m<inp.targets.length;m++)rs.push({word:inp.targets[m].word,used:true,forms:[],senses:[],contextOk:true,issues:[]});"
             "res({content:JSON.stringify({targets:rs,grammar:{ok:true,issues:[]},coherence:{score:80,issues:[]},difficulty:{actual:'moderate',ok:true,comment:''},learningValue:{score:80,comment:''},metrics:{},verdict:'pass',fixes:[]})});return;}"
             "res({content:'{}'});"
             "},slow);});};")
        c.ev("window.__ar.select(%s);" % json.dumps([WA(1), WA(2), WA(3)]))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("后台运行场景出方案", ok, sheet_text(c)[:100])
        c.ev("window.__ka=[];")
        click(c, "[data-ar-act=gen-plan]", .15)
        chk_true("生成加载界面有后台运行按钮", c.ev("!!document.querySelector('[data-ar-act=minimize]')"), "")
        click(c, "[data-ar-act=minimize]", .25)
        chk_true("点后台运行后面板收起", c.ev("(document.querySelector('#sheet')||{}).classList.contains('hidden')"), "")
        chk_true("生成未取消", ev_json(c, "JSON.stringify(window.__ar.state())")["phase"], "generate")
        chk_true("后台运行浮条出现",
                 c.ev("(document.querySelector('#bgPill')||{}).classList.contains('hidden')") is False,
                 c.ev("(document.querySelector('#bgPill')||{}).textContent||''"))
        pill_g = c.ev("(document.querySelector('#bgPill')||{}).textContent||''") or ""
        chk_true("浮条文案是生成中", "生成中" in pill_g, pill_g)
        chk_true("后台生成保活仍开启",
                 any(x.get("on") for x in (json.loads(c.ev("JSON.stringify(window.__ka||[])")) or [])),
                 c.ev("JSON.stringify(window.__ka||[])"))
        # 点浮条回到进度界面
        click(c, "#bgPill", .25)
        chk_true("点浮条回到加载界面", c.ev("!!document.querySelector('#arProgressText')"), "")
        chk_true("回到界面后浮条隐藏", c.ev("(document.querySelector('#bgPill')||{}).classList.contains('hidden')"), "")
        # 再点后台运行,等生成完成:自动保存 + 浮条提示可查看
        click(c, "[data-ar-act=minimize]", .2)
        ok = wait_until(lambda: "已生成" in (c.ev("(document.querySelector('#bgPill')||{}).textContent||''") or ""), 15)
        chk_true("后台生成完成后浮条提示", ok, c.ev("(document.querySelector('#bgPill')||{}).textContent||''"))
        chk_true("后台生成完成后保活关闭",
                 (json.loads(c.ev("JSON.stringify(window.__ka||[])")) or [{}])[-1].get("on") is False,
                 c.ev("JSON.stringify(window.__ka||[])"))
        books_bg = [b for b in idb_rows(c, "books") if b.get("aiReading")]
        chk_true("后台生成完成后已自动保存",
                 any((b.get("chapters") or [{}])[0].get("t") for b in books_bg)
                 and any(b.get("title") == "Background Article" for b in books_bg),
                 str([b.get("title") for b in books_bg]))
        chk_true("后台完成后面板仍是收起的", c.ev("(document.querySelector('#sheet')||{}).classList.contains('hidden')"), "")
        click(c, "#bgPill", .4)
        chk_true("点浮条打开结果页", "开始阅读" in sheet_text(c), sheet_text(c)[:120])
        click(c, "[data-ar-act=discard]", .4)

        # ---------- 10) 深色模式:跟随系统(原生 systemDark 兜底)与手动覆盖 ----------
        c.ev("window.__sysDark = true; window.__sysThemeChanged && window.__sysThemeChanged();")
        time.sleep(.2)
        chk("自动模式跟随系统深色", c.ev("document.documentElement.getAttribute('data-theme')"), "dark")
        c.ev("window.__sysDark = false; window.__sysThemeChanged && window.__sysThemeChanged();")
        time.sleep(.2)
        chk("自动模式跟随系统浅色", c.ev("document.documentElement.getAttribute('data-theme')"), "light")
        # 手动覆盖:走设置页切深色,刷新后仍是深色(不受系统浅色影响)
        click(c, ".tab[data-tab=me]", .35)
        click(c, "[data-act=go-set]", .3)
        click(c, "[data-act=go-appearance]", .3)
        click(c, "[data-theme=dark]", .35)
        chk("设置页切深色立即生效", c.ev("document.documentElement.getAttribute('data-theme')"), "dark")
        c.nav(URL)
        for _ in range(80):
            if c.ev("!document.querySelector('#app').classList.contains('hidden')"): break
            time.sleep(.1)
        time.sleep(.4)
        chk("手动选深色刷新后仍是深色", c.ev("document.documentElement.getAttribute('data-theme')"), "dark")
        chk_true("深色下页面背景变暗",
                 c.ev("getComputedStyle(document.body).backgroundColor") == "rgb(10, 10, 10)",
                 c.ev("getComputedStyle(document.body).backgroundColor"))
        # 还原:自动模式
        click(c, ".tab[data-tab=me]", .35)
        click(c, "[data-act=go-set]", .3)
        click(c, "[data-act=go-appearance]", .3)
        click(c, "[data-theme=auto]", .35)
        c.nav(URL)
        for _ in range(80):
            if c.ev("!document.querySelector('#app').classList.contains('hidden')"): break
            time.sleep(.1)
        time.sleep(.4)
        chk("手动改回跟随系统", c.ev("document.documentElement.getAttribute('data-theme')"), "light")

        chk("运行错误", c.errors[:4], [])
        print("断言 %d 项,失败 %d 项" % (total, len(fails)))
        print("全部通过" if not fails else "失败:%s" % fails)
        if fails:
            sys.exit(1)
    finally:
        c.close()
        shutil.rmtree(_PROFILE, ignore_errors=True)


if __name__ == "__main__":
    main()
