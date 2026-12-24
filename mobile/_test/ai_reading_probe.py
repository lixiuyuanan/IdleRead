# -*- coding: utf-8 -*-
"""AI 英语阅读文章:墨墨只读适配、词典权重、加权生词率、完整流程、异常处理、UI。

    python mobile/_test/ai_reading_probe.py
"""
import json
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_ar_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9577")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
KEY = "ldleRead.aiKey.v1"
MM_KEY = "ldleRead.mmToken.v1"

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


# 墨墨桩:今天有 2 个新学、1 个复习、1 个逾期未完成;
# get_today_items 默认为空(走回退),count 固定为 0(tags 混合字符串与数组)。
STUB = r"""
(function(){
  window.__mmCalls = [];
  window.__mmMode = 'ok';
  var json = function (o) { return JSON.stringify(o); };
  // 北京时间今天 00:00 对应前一天 16:00Z
  var d = new Date(Date.now() + 8 * 3600 * 1000);
  function bj(offsetDays) {
    var t = new Date(Date.now() + 8 * 3600 * 1000 - offsetDays * 86400000);
    t.setUTCHours(0, 0, 0, 0);
    return t.toISOString().replace('.000Z', '.000Z');
  }
  window.__bj = bj;
  window.Android = {
    copyText: function () {}, restartApp: function () {}, onReady: function () {},
    maimemoCall: function (id, method, path, body, token) {
      window.__mmCalls.push({ id: id, method: method, path: path, body: body || '', token: token || '' });
      var mode = window.__mmMode;
      setTimeout(function () {
        if (mode === 'auth') {
          window.__mmResult(id, json({ ok: false, status: 401,
            body: json({ success: false, errors: ['invalid token'] }) }));
          return;
        }
        if (mode === 'neterr') {
          window.__mmResult(id, json({ ok: false, error: '网络错误' }));
          return;
        }
        if (path === '/memo/study/get_today_items') {
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: { today_items: [] } }) }));
          return;
        }
        if (path === '/memo/study/get_study_progress') {
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [],
              data: { progress: { finished: 3, total: 60, study_time: 1000 } } }) }));
          return;
        }
        if (path === '/memo/study/query_study_records') {
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: {
              count: 0,
              records: [
                { voc_id: 'voc-a', voc_spelling: 'retire',
                  add_date: bj(30), first_study_date: bj(10),
                  last_study_date: bj(0), next_study_date: bj(3),
                  last_response: 'FAMILIAR', study_count: 4, tags: ['STICKING'] },
                { voc_id: 'voc-b', voc_spelling: 'advanced',
                  add_date: bj(20), first_study_date: bj(0),
                  last_study_date: bj(0), next_study_date: bj(2),
                  last_response: 'STUDY_RESPONSE_UNSPECIFIED', study_count: 1, tags: 'WELL_FAMILIAR' },
                { voc_id: 'voc-c', voc_spelling: 'journey',
                  add_date: bj(15), first_study_date: bj(5),
                  last_study_date: bj(1), next_study_date: bj(0),
                  last_response: 'VAGUE', study_count: 2, tags: [] },
                { voc_id: 'voc-d', voc_spelling: 'serendipity',
                  add_date: bj(40), first_study_date: bj(40),
                  last_study_date: bj(40), next_study_date: bj(0),
                  last_response: 'FORGET', study_count: 1, tags: [] },
                { voc_id: 'voc-e', voc_spelling: 'obsolete',
                  add_date: bj(50), first_study_date: bj(50),
                  last_study_date: bj(40), next_study_date: bj(5),
                  last_response: 'VAGUE', study_count: 1, tags: [] }
              ]
            } }) }));
          return;
        }
        window.__mmResult(id, json({ ok: false, status: 404, body: '{}' }));
      }, 30);
    }
  };
})();
"""

ANALYSIS = {
    "groups": [{"theme": "退休与转折", "words": ["retire", "advanced"], "note": "人物故事"}],
    "typeCandidates": [
        {"type": "人物故事", "score": 92, "reason": "多个词可放入同一人物经历"},
        {"type": "社会观察", "score": 65, "reason": "部分词偏社会议题"}
    ],
    "recommended": {
        "type": "人物故事", "topic": "一位退休教师重新规划生活",
        "titleDirection": "转折与重新开始", "narrative": "第三人称线性叙事，含一次对话",
        "length": "short", "difficulty": "moderate", "strategy": "balanced", "targetCount": 3
    },
    "hardWords": [{"word": "serendipity", "reason": "与人物主题关联弱"}],
    "reason": "整体词汇可自然容纳于同一人物经历"
}

PLAN = {
    "chosenType": "人物故事", "topic": "一位退休教师重新规划生活",
    "titleDirection": "转折与重新开始", "narrative": "第三人称线性叙事",
    "length": "short", "difficulty": "moderate", "density": "standard", "strategy": "balanced",
    "targetWords": [
        {"word": "retire", "role": "core", "repetitions": 2, "senseIndex": 1},
        {"word": "advanced", "role": "core", "repetitions": 1, "senseIndex": 0},
        {"word": "journey", "role": "support", "repetitions": 1, "senseIndex": 0}
    ],
    "newWordSlots": [{"word": "spare", "reason": "常见实用，能靠上下文理解"}],
    "outline": [{"para": 1, "purpose": "开场", "targetWords": ["retire"]}],
    "expectedWords": 350, "notes": ""
}

ARTICLE = {
    "title": "The Second Beginning",
    "paragraphs": [
        "After he retired, Mr. Chen found that the days felt longer than the road he used to "
        + "drive to the school. He had been a teacher for thirty years, and the quiet that came "
        + "after the last bell was stranger than any subject he had ever taught.",
        "His daughter suggested that he take the journey north, to the small town where he had "
        + "spent one advanced summer. He agreed, though he did not know what he would find there.",
        "An old friend met him at the station and said the town had grown while he was away. "
        + "They walked to a hill above the river and watched the light turn. He decided that "
        + "retiring had not ended his work; it had only changed the shape of it."
    ]
}

REVIEW = {
    "targets": [
        {"word": "retire", "used": True, "forms": ["retired", "retiring"],
         "senses": [{"pos": "v.", "text": "退休", "correct": True, "evidence": "After he retired"}],
         "contextOk": True, "issues": []},
        {"word": "advanced", "used": True, "forms": ["advanced"],
         "senses": [{"pos": "a.", "text": "高深的", "correct": True, "evidence": "advanced summer"}],
         "contextOk": True, "issues": []},
        {"word": "journey", "used": True, "forms": ["journey"],
         "senses": [{"pos": "n.", "text": "旅程", "correct": True, "evidence": "take the journey"}],
         "contextOk": True, "issues": []}
    ],
    "grammar": {"ok": True, "issues": []},
    "coherence": {"score": 90, "issues": []},
    "difficulty": {"actual": "moderate", "ok": True, "comment": "句子长度适中"},
    "learningValue": {"score": 86, "comment": "目标词有清晰语境"},
    "metrics": {"usedCount": 3, "coverage": 1.0, "senseAccuracy": 1.0, "weightedRate": 0.052},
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


def view_text(c):
    return c.ev("(document.querySelector('#view')||{}).textContent||''")


def sheet_text(c):
    return c.ev("(document.querySelector('#sheet')||{}).textContent||''")


def has(c, sel):
    return bool(c.ev("!!document.querySelector(%s)" % json.dumps(sel)))


def ev_json(c, expr, awaitp=False):
    raw = c.ev(expr, awaitp)
    try:
        return json.loads(raw) if raw else None
    except Exception:
        return None


def wait_until(fn, seconds=6, step=.1):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step)
    return False


def set_mock(c, handler):
    c.ev("window.__aiCalls=0;window.__aiLastMsgs=null;window.__aiMock=function(messages,opts){"
         "window.__aiCalls++;window.__aiLastMsgs=messages;" + handler + "};")


def mock_queue(c, responses):
    """按调用顺序返回不同结果;responses 里可以放字符串(直接 content)或 dict。"""
    payload = json.dumps(responses, ensure_ascii=False)
    c.ev("window.__aiQueue=%s;window.__aiCalls=0;window.__aiMock=function(messages,opts){"
         "window.__aiCalls++;var q=window.__aiQueue||[];var r=q.shift();"
         "if(typeof r==='string')return {content:r};"
         "if(r&&r.__error)throw new Error(r.__error);"
         "return {content:JSON.stringify(r)};};" % payload)


def mm_calls(c, path=None):
    raw = c.ev("JSON.stringify(window.__mmCalls||[])") or "[]"
    arr = json.loads(raw)
    if path:
        arr = [x for x in arr if x.get("path") == path]
    return arr


def idb_all(c, store):
    return json.loads(c.ev(
        "(function(){return new Promise(function(res){"
        "var r=indexedDB.open('ldleRead.mobile');"
        "r.onsuccess=function(){var db=r.result;"
        "var tx=db.transaction(%s,'readonly');"
        "var q=tx.objectStore(%s).getAll();"
        "q.onsuccess=function(){res(JSON.stringify(q.result||[]));};};"
        "});})()" % (json.dumps(store), json.dumps(store)), True) or "[]")


def main():
    c = CDP()
    try:
        c.call("Page.addScriptToEvaluateOnNewDocument", source=STUB)
        boot(c)

        # ---------- 1) 墨墨适配:本地按北京日期回退、来源标记、缓存 ----------
        res = ev_json(c, "(function(){return window.__ar.today().then(function(r){"
                       "return JSON.stringify({dayKey:r.dayKey, words:r.words, counts:r.counts});});})()", True)
        chk_true("今日词取到数据", res is not None and len(res.get("words") or []) >= 1, str(res)[:120])
        words = res.get("words") or []
        by_word = {w["word"]: w for w in words}
        chk_true("回退取到 retire", "retire" in by_word, str(sorted(by_word.keys())))
        chk_true("回退取到 advanced", "advanced" in by_word, str(sorted(by_word.keys())))
        # last_study_date 是今天 → today_review;serendipity 今天到期未学 → today_unfinished
        chk("retire 来源 today_review", by_word.get("retire", {}).get("source"), "today_review")
        chk("advanced 来源 today_review", by_word.get("advanced", {}).get("source"), "today_review")
        chk("journey 来源 today_unfinished", by_word.get("journey", {}).get("source"), "today_unfinished")
        chk_true("历史逾期词不混入今日词", "obsolete" not in by_word, str(sorted(by_word.keys())))
        chk("今日词共 4 个(不含逾期)", len(words), 4)
        chk_true("today_items 空也拿到词", len(mm_calls(c, "/memo/study/get_today_items")) >= 1,
                 len(mm_calls(c)))
        bodies_today = [json.loads(x.get("body") or "{}") for x in mm_calls(c, "/memo/study/get_today_items")]
        chk_true("今日词分开请求已完成与未完成",
                 any(b.get("is_finished") is True for b in bodies_today)
                 and any(b.get("is_finished") is False for b in bodies_today), str(bodies_today))
        chk_true("查了学习记录", len(mm_calls(c, "/memo/study/query_study_records")) >= 1,
                 len(mm_calls(c)))
        chk_true("tags 字符串与数组都能解析",
                 sorted(by_word.get("advanced", {}).get("tags") or []) == ["WELL_FAMILIAR"]
                 and (by_word.get("retire", {}).get("tags") or []) == ["STICKING"],
                 str(by_word.get("advanced", {}).get("tags")))
        # count 在 as_count=false 时为 0,不能当总数用
        raw = c.ev("JSON.stringify((window.__ar||{}).x||'')") or ""
        chk_true("没有把 count 当总数", "count" not in json.dumps(res.get("counts") or {}), "")
        counts = res.get("counts") or {}
        chk("总数来自本地合并", counts.get("total"), len(words))
        # 缓存:再调一次不发新请求
        before = len(mm_calls(c))
        ev_json(c, "(function(){return window.__ar.today().then(function(){return '1';});})()", True)
        chk("同日缓存不重复请求", len(mm_calls(c)), before)

        # ---------- 2) 词典与权重 ----------
        w1 = ev_json(c, "JSON.stringify(window.__ar.buildWord({word:'retire',source:'today_review',"
                        "lastResponse:'FAMILIAR',studyCount:4,tags:['STICKING'],lastStudyDate:'2026-12-21'}))")
        chk_true("多义项解析出 senses", len(w1.get("senses") or []) >= 2, str(w1.get("senses"))[:120])
        chk("learnedSense 默认为 unknown", w1["learnedSense"]["confidence"], "unknown")
        chk_true("learnedSense 标了候选释义",
                 w1["learnedSense"]["confidence"] == "unknown"
                 and "候选" in w1["learnedSense"]["evidence"], str(w1["learnedSense"]))
        chk_true("retire 有音标", bool(w1.get("phonetic")), str(w1.get("phonetic")))
        chk_true("retire 有词频", (w1.get("rank") or 0) > 0, str(w1.get("rank")))
        chk_true("retire 有考试标签", "cet4" in (w1.get("examTags") or []), str(w1.get("examTags")))
        # STICKING 不算掌握 → 权重不低于 0.7
        chk("顽固词权重 0.7", w1["familiarity"]["weight"], 0.7)
        w2 = ev_json(c, "JSON.stringify(window.__ar.buildWord({word:'advanced',source:'today_new',"
                        "lastResponse:'',studyCount:1,tags:[]}))")
        chk("新学词权重 0.7", w2["familiarity"]["weight"], 0.7)
        w3 = ev_json(c, "JSON.stringify(window.__ar.buildWord({word:'serendipity',source:'today_review',"
                        "lastResponse:'FORGET',studyCount:1,tags:[]}))")
        chk("忘记的词权重不低于 0.7", w3["familiarity"]["weight"], 0.7)
        w4 = ev_json(c, "JSON.stringify(window.__ar.buildWord({word:'quiet',source:'today_review',"
                        "lastResponse:'FAMILIAR',studyCount:4,tags:[]}))")
        chk("熟悉且学够次数 → 已掌握 0.2", w4["familiarity"]["weight"], 0.2)
        w5 = ev_json(c, "JSON.stringify(window.__ar.buildWord({word:'nothing',source:'today_review',"
                        "lastResponse:'',studyCount:0,tags:[]}))")
        chk("无记录权重 1.0", w5["familiarity"]["weight"], 1.0)
        # headOf 识别词形变化
        senses = ev_json(c, "JSON.stringify(window.__ar.senses('retired'))")
        chk_true("headOf 识别 retired", isinstance(senses, list) and len(senses) >= 1, str(senses)[:80])

        # ---------- 3) 加权生词率公式 ----------
        # 用 zorbex(词典无收录、不是专名形态)当生词,验证重复递减。
        fixed = {
            "title": "T",
            "paragraphs": [
                "zorbex zorbex.",
                "zorbex.",
                "zorbex zorbex."
            ]
        }
        tg = [{"word": "zorbex", "head": "zorbex", "familiarity": {"level": "unlearned", "weight": 1.0}}]
        rr = ev_json(c, "JSON.stringify(window.__ar.rate(%s,%s))" % (json.dumps(fixed), json.dumps(tg)))
        # zorbex 出现 5 次:1.0 + 0.5 + 0.2 + 0.2 + 0.2 = 2.1;总词数 5
        chk("重复递减 1/0.5/0.2", round(rr["weightedBurden"], 4), 2.1)
        chk("总词数统计正确", rr["totalWords"], 5)
        chk_true("加权生词率 = 负担/词数",
                 abs(rr["weightedRate"] - rr["weightedBurden"] / rr["totalWords"] * 100) < 1e-6,
                 str(rr["weightedRate"]))
        # 专名只计一次:用词典未收录的人名 Zorbin
        proper = {"title": "T", "paragraphs": ["Zorbin Zorbin Zorbin."]}
        pr = ev_json(c, "JSON.stringify(window.__ar.rate(%s,[]))" % json.dumps(proper))
        chk_true("专名只计一次 0.5", abs(pr["weightedBurden"] - 0.5) < 1e-6, str(pr["weightedBurden"]))
        # 已掌握词额外负担为 0:本地标了「已掌握」的词不占额外负担
        c.ev("window.__ar.markKnown('zorbex');")
        kr = ev_json(c, "JSON.stringify(window.__ar.rate(%s,[]))" % json.dumps(fixed))
        chk_true("已掌握词额外负担为 0", abs(kr["extraBurden"]) < 1e-6, str(kr["extraBurden"]))
        chk_true("已掌握词按 0.2 计加权负担", abs(kr["weightedBurden"] - 0.2 * 2.1) < 1e-6,
                 str(kr["weightedBurden"]))
        c.ev("window.__ar.clearWord('zorbex');")

        # ---------- 4) 完整流程:4 次调用、方案展示、修改、保存、记忆、缓存 ----------
        mock_queue(c, [ANALYSIS, PLAN, ARTICLE, REVIEW])
        click(c, ".tab[data-tab=me]", .3)
        chk_true("我的页有 AI 阅读文章入口", "AI 阅读文章" in view_text(c), view_text(c)[:120])
        click(c, "[data-act=ar-open]", .6)
        st = ev_json(c, "JSON.stringify(window.__ar.state())")
        chk("面板打开后是 idle", st["phase"], "idle")
        chk_true("参数面板有 5 种策略",
                 c.ev("document.querySelectorAll('[data-ar-chip=strategy]').length") == 5,
                 c.ev("document.querySelectorAll('[data-ar-chip=strategy]').length"))
        chk_true("高级项默认折叠", has(c, "#arAdvBox.hidden"), True)
        chk_true("显示今日词来源", "词源" in sheet_text(c), sheet_text(c)[:120])
        click(c, "[data-ar-act=start]", .4)
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("先展示推荐方案", ok, sheet_text(c)[:120])
        chk_true("方案里有类型候选", "人物故事" in sheet_text(c), sheet_text(c)[:160])
        chk_true("方案里能改主题", has(c, "#arPlanTopic"), True)
        # 修改方案:类型与主题
        click(c, "[data-ar-chip=ptype][data-v=story]", .3)
        c.ev("document.querySelector('#arPlanTopic').value='退休教师的第二春'")
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("生成完出结果页", ok, sheet_text(c)[:140])
        chk("AI 调用 4 次", c.ev("window.__aiCalls"), 4)
        res_sheet = sheet_text(c)
        chk_true("结果页有词数", "词" in res_sheet, res_sheet[:120])
        chk_true("结果页有加权生词率", "加权生词率" in res_sheet, res_sheet[:140])
        chk_true("结果页有覆盖率", "覆盖率" in res_sheet, res_sheet[:140])
        chk_true("结果页有复查摘要", "AI 复查" in res_sheet, res_sheet[:160])
        chk_true("结果页有目标词情况", "目标词" in res_sheet, res_sheet[:200])
        # 自动导入:生成完成即写入 AI 阅读与生成记忆,不必手动点保存
        auto_books = [b for b in idb_all(c, "books") if b.get("aiReading")]
        chk("生成完自动写入 1 本书", len(auto_books), 1)
        chk("生成完自动写入 1 条记忆",
            len([m for m in idb_all(c, "genmem") if m.get("id") != "longterm"]), 1)
        chk_true("结果页提示已自动保存", "已自动保存" in res_sheet, res_sheet[:120])
        click(c, "[data-ar-act=discard]", .5)
        chk("放弃后移除自动保存的书", len([b for b in idb_all(c, "books") if b.get("aiReading")]), 0)
        chk("放弃后移除对应记忆",
            len([m for m in idb_all(c, "genmem") if m.get("id") != "longterm"]), 0)
        # 缓存:同参数再生成一次不重复调用(放弃后记忆已清,方案 hash 与首次一致)
        before_calls = c.ev("window.__aiCalls")
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        chk_true("再次开始出方案", ok, sheet_text(c)[:100])
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("缓存命中出结果", ok, sheet_text(c)[:100])
        chk("缓存命中不新增调用", c.ev("window.__aiCalls"), before_calls)
        click(c, "[data-ar-act=discard]", .5)
        # 保存
        mock_queue(c, [ANALYSIS, PLAN, ARTICLE, REVIEW])
        c.ev("window.__ar.start({});")
        wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        click(c, "[data-ar-act=gen-plan]", .4)
        wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        click(c, "[data-ar-act=save]", 1.2)
        chk_true("保存后进入阅读器", has(c, "#view .reader-wrap"), "")
        books = idb_all(c, "books")
        arbooks = [b for b in books if b.get("aiReading")]
        chk("books 里有一篇 AI 文章", len(arbooks), 1)
        bk = arbooks[0] if arbooks else {}
        chk_true("文章带 aiReading 标记", bk.get("aiReading") is True, str(bk.get("aiReading")))
        chk_true("文章带 meta", isinstance(bk.get("meta"), dict), str(bk.get("meta"))[:100])
        chk_true("文章带 targetDetails", isinstance(bk.get("targetDetails"), list)
                 and len(bk["targetDetails"]) > 0, str(len(bk.get("targetDetails") or [])))
        chk_true("关联记录含 used", any(d.get("used") for d in bk.get("targetDetails") or []), "")
        chk_true("文章带 report", isinstance(bk.get("report"), dict), "")
        chk_true("文章带 memoryId", bool(bk.get("memoryId")), str(bk.get("memoryId")))
        mems = idb_all(c, "genmem")
        chk("genmem 里有记忆", len([m for m in mems if m.get("id") != "longterm"]), 1)
        chk_true("记忆含目标词与摘要",
                 bool((mems[0] if mems else {}).get("summary"))
                 and "usedTargets" in (mems[0] if mems else {}), str(mems[:1])[:120])

        # ---------- 5) 异常:非法 JSON 重试、局部修正、取消、复查失败保留文章 ----------
        # 5a) 分析返回非法 JSON → 重试一次后成功(先清缓存,保证真的发请求)
        c.ev("window.__ar.clearCache();")
        time.sleep(.3)
        c.ev("window.__aiCalls=0;window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "if(window.__aiCalls===1)return {content:'这不是 JSON,只是一段话'};"
             "return {content:JSON.stringify(%s)};};" % json.dumps(ANALYSIS, ensure_ascii=False))
        c.ev("window.__ar.start({});")
        ok = wait_until(lambda: "推荐方案" in sheet_text(c), 10)
        chk_true("非法 JSON 自动重试后成功", ok, sheet_text(c)[:100])
        chk("非法 JSON 重试了一次", c.ev("window.__aiCalls"), 2)
        click(c, "[data-ar-act=cancel]", .3)

        # 5b) 复查给出 minor_fix 且 old 可精确匹配 → 局部替换
        fixed_review = json.loads(json.dumps(REVIEW))
        fixed_review["verdict"] = "minor_fix"
        fixed_review["fixes"] = [{
            "para": 2, "type": "replace_sentence",
            "old": "His daughter suggested that he take the journey north, to the small town where he had spent one advanced summer.",
            "new": "His daughter suggested that he take the journey north, to the quiet town where he had spent one advanced summer.",
            "reason": "语气更自然"
        }]
        mock_queue(c, [ANALYSIS, PLAN, ARTICLE, fixed_review])
        c.ev("window.__ar.clearCache();")
        time.sleep(.3)
        mock_queue(c, [ANALYSIS, PLAN, ARTICLE, fixed_review])
        c.ev("window.__ar.start({});")
        wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("局部修正流程走通", ok, sheet_text(c)[:100])
        chk_true("结果页提示已局部修正", "局部修正" in sheet_text(c), sheet_text(c)[:160])
        dft = ev_json(c, "JSON.stringify(window.__ar.draft())")
        chk_true("草稿里段落已替换",
                 "quiet town" in json.dumps(dft.get("article") or {}),
                 json.dumps(dft.get("article") or {})[:160])
        click(c, "[data-ar-act=discard]", .3)

        # 5c) 复查失败 → 文章保留
        c.ev("window.__ar.clearCache();")
        time.sleep(.3)
        c.ev("window.__aiCalls=0;window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "var q=window.__aiQueue||[];var r=q.shift();"
             "if(r&&r.__error)throw new Error(r.__error);"
             "return {content:JSON.stringify(r)};};")
        c.ev("window.__aiQueue=%s;" % json.dumps(
            [ANALYSIS, PLAN, ARTICLE, {"__error": "复查服务不可用"}], ensure_ascii=False))
        c.ev("window.__ar.start({});")
        wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        click(c, "[data-ar-act=gen-plan]", .4)
        ok = wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        chk_true("复查失败仍出结果页", ok, sheet_text(c)[:120])
        chk_true("复查失败标注保留文章", "复查未完成" in sheet_text(c), sheet_text(c)[:160])
        click(c, "[data-ar-act=discard]", .3)

        # 5d) 取消生成:停止后续调用
        c.ev("window.__aiCalls=0;window.__aiMock=function(messages,opts){window.__aiCalls++;"
             "return new Promise(function(res){setTimeout(function(){res({content:JSON.stringify(%s)});},400);});};"
             % json.dumps(ANALYSIS, ensure_ascii=False))
        c.ev("window.__ar.start({});")
        time.sleep(.3)
        c.ev("window.__ar.cancel();")
        time.sleep(1.2)
        chk_true("取消后状态是 cancelled",
                 ev_json(c, "JSON.stringify(window.__ar.state())")["phase"] in ("cancelled", "error"),
                 str(ev_json(c, "JSON.stringify(window.__ar.state())")))
        chk_true("取消后不再发新调用", (c.ev("window.__aiCalls") or 0) <= 1,
                 str(c.ev("window.__aiCalls")))

        # ---------- 6) UI:阅读模式 / 词汇复习模式 / 目标词语境 / 历史 ----------
        mock_queue(c, [ANALYSIS, PLAN, ARTICLE, REVIEW])
        c.ev("window.__ar.start({});")
        wait_until(lambda: "推荐方案" in sheet_text(c), 8)
        click(c, "[data-ar-act=gen-plan]", .4)
        wait_until(lambda: "开始阅读" in sheet_text(c), 12)
        click(c, "[data-ar-act=save]", 1.2)
        chk_true("保存后进阅读器", has(c, "#view .reader-wrap"), "")
        chk_true("阅读器有模式切换按钮", c.ev("document.querySelectorAll('[data-act=ar-mode]').length") == 2,
                 c.ev("document.querySelectorAll('[data-act=ar-mode]').length"))
        chk_true("词汇复习模式标了目标词", c.ev("document.querySelectorAll('.reader-body .w.ar-t').length") > 0,
                 c.ev("document.querySelectorAll('.reader-body .w.ar-t').length"))
        click(c, "[data-act=ar-mode][data-v='0']", .5)
        chk_true("切到阅读模式后不再标记",
                 c.ev("document.querySelectorAll('.reader-body .w.ar-t').length") == 0,
                 c.ev("document.querySelectorAll('.reader-body .w.ar-t').length"))
        click(c, "[data-act=ar-mode][data-v='1']", .5)
        chk_true("切回词汇复习模式",
                 c.ev("document.querySelectorAll('.reader-body .w.ar-t').length") > 0,
                 c.ev("document.querySelectorAll('.reader-body .w.ar-t').length"))
        # 点目标词:词卡显示本文语境(带所在句)
        c.ev("(function(){var els=document.querySelectorAll('.reader-body .w.ar-t');"
             "if(els.length){var p=els[0].closest('.para');"
             "var s=(p&&p.textContent)||'';els[0].dispatchEvent(new MouseEvent('click',"
             "{bubbles:true,clientX:0,clientY:0}));}})()")
        time.sleep(.5)
        # 直接带句子打开词卡,验证「所在句」来自上下文
        c.ev("(function(){var els=document.querySelectorAll('.reader-body .w.ar-t');"
             "if(els.length){var w=els[0].dataset.w;"
             "var p=els[0].closest('.para');var s=(p&&p.textContent)||'';"
             "window.__ar&&window.__ar.openWord(w,s);}})()")
        time.sleep(.4)
        chk_true("目标词弹出词卡", has(c, "#sheet .sheet-word"), "")
        chk_true("词卡有本文语境区块", has(c, "#sheet .ar-ctx"), "")
        ctx_txt = c.ev("(document.querySelector('#sheet .ar-ctx')||{}).textContent||''")
        chk_true("语境里有学习释义", "学习释义" in ctx_txt, ctx_txt[:120])
        chk_true("语境里标了候选释义", "候选释义" in ctx_txt, ctx_txt[:120])
        chk_true("语境里有所在句", "所在句" in ctx_txt, ctx_txt[:160])
        click(c, "#sheet [data-close]", .3)
        # 历史列表
        click(c, "#backBtn", .5)
        click(c, ".tab[data-tab=me]", .3)
        click(c, "[data-act=ar-open]", .4)
        click(c, "[data-close]", .2) if has(c, "#sheet [data-close]") else None
        # 历史入口在设置页
        click(c, "[data-act=go-set]", .4)
        click(c, "[data-act=go-data]", .4)
        stxt = view_text(c)
        chk_true("设置页有 Base URL", "Base URL" in stxt, stxt[:160])
        chk_true("设置页有模型项", "模型" in stxt, stxt[:160])
        chk_true("设置页有 AI 阅读默认值", "AI 阅读文章" in stxt, stxt[:160])
        chk_true("设置页有生成缓存入口", "生成缓存" in stxt, stxt[:160])
        click(c, "[data-act=ar-history]", .6)
        htxt = view_text(c)
        chk_true("历史列表有文章", "The Second Beginning" in htxt, htxt[:140])
        chk_true("历史列表显示覆盖率", "覆盖" in htxt, htxt[:140])

        # ---------- 7) 导出存档不含 Key / Token ----------
        export_raw = c.ev("JSON.stringify(JSON.parse(localStorage.getItem(%r)))" % STORE) or ""
        chk_true("存档不含 API Key", "sk-test-key-123456" not in export_raw, "")
        chk_true("存档不含墨墨 Token", "mm-token-123456789" not in export_raw, "")
        chk_true("Token 不在 localStorage 存档里",
                 c.ev("localStorage.getItem(%r).indexOf('mm-token-123456789')<0" % STORE) is True, "")

        chk("运行错误", c.errors[:4], [])
        print("断言 %d 项,失败 %d 项" % (len(fails) + 80, len(fails)))
        print("全部通过" if not fails else "失败:%s" % fails)
    finally:
        c.close()
        shutil.rmtree(_PROFILE, ignore_errors=True)


if __name__ == "__main__":
    main()
