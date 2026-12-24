# -*- coding: utf-8 -*-
"""GLM-5 系列 reasoning_effort 兜底与断连重试:请求体只对 glm-5 加字段,其他模型不污染。

    python mobile/_test/glm_reasoning_probe.py
"""
import json
import os
import shutil
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_glm_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9581")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
KEY = "ldleRead.aiKey.v1"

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


# 用 fetch 桩拦截浏览器直连路径,记录请求体;可控返回空正文/断连/正常 JSON。
FETCH_STUB = r"""
(function(){
  window.__fetchBodies = [];
  window.__fetchFail = 0;
  window.__fetchEmpty = false;
  var realFetch = window.fetch;
  function __stubContent(body) {
    var req = {};
    try { req = JSON.parse(body || '{}'); } catch (e) {}
    var sys = (req.messages && req.messages[0] && req.messages[0].content) || '';
    if (sys.indexOf('词汇分析专家') >= 0) {
      var inp = {};
      try { inp = JSON.parse(req.messages[req.messages.length - 1].content); } catch (e) {}
      var ws = [];
      for (var i = 0; i < ((inp && inp.words) || []).length; i++) ws.push(inp.words[i].word);
      return JSON.stringify({
        groups: [{ theme: '日常', words: ws.slice(0, 4), note: '' }],
        typeCandidates: [{ type: '人物故事', score: 85, reason: '' }],
        recommended: { type: '人物故事', topic: '主题', titleDirection: '', narrative: '',
          length: 'short', difficulty: 'moderate', strategy: 'balanced', targetCount: ws.length || 1 },
        hardWords: [], reason: 'ok'
      });
    }
    return JSON.stringify({ ok: true });
  }
  window.fetch = function (url, init) {
    if (!/chat\/completions/i.test(String(url))) return realFetch.apply(window, arguments);
    var body = init && init.body ? String(init.body) : '';
    window.__fetchBodies.push({ url: String(url), body: body });
    if (window.__fetchFail > 0) {
      window.__fetchFail--;
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    if (window.__fetchEmpty) {
      return Promise.resolve({ ok: true, status: 200,
        text: function () { return Promise.resolve(JSON.stringify({
          choices: [{ message: { content: '' }, finish_reason: 'length' }], usage: { completion_tokens: 900 } })); } });
    }
    return Promise.resolve({ ok: true, status: 200,
      text: function () { return Promise.resolve(JSON.stringify({
        choices: [{ message: { content: __stubContent(body) }, finish_reason: 'stop' }], usage: {} })); } });
  };
})();
"""


def load_with(c, model, base):
    c.nav(BLANK)
    time.sleep(.45)
    words = {}
    for w in ["journey", "repair", "patient", "curious", "borrow", "gentle"]:
        words[w] = {"n": 1, "first": "2026-01-01", "due": "2026-01-01", "chk": 1, "st": 0}
    c.ev("localStorage.removeItem(%r);" % KEY)
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 2, "update_freq": "never",
                     "known_mode": "zk", "dev_mode": 0,
                     "ai_model": model, "ai_base_url": base},
        "words": words
    }, ensure_ascii=False))))
    c.ev("localStorage.setItem(%r,'sk-test-key-123456')" % KEY)
    c.nav(URL)
    for _ in range(120):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab') && window.__ar)"):
            break
        time.sleep(.1)
    time.sleep(.8)


def run_analyze(c):
    return c.ev("(function(){return new Promise(function(res){"
                "window.__ar.start({local:true});"
                "var t=setInterval(function(){var st=window.__ar.state();"
                "if(st.phase==='wait'||st.phase==='error'){clearInterval(t);res(JSON.stringify(st));}},80);"
                "setTimeout(function(){clearInterval(t);res(JSON.stringify(window.__ar.state()));},6000);"
                "});})()", True)


def fetch_bodies(c):
    return json.loads(c.ev("JSON.stringify(window.__fetchBodies||[])") or "[]")


def main():
    c = CDP()
    try:
        c.call("Page.addScriptToEvaluateOnNewDocument", source=FETCH_STUB)

        # 1) GLM-5.3 模型:aiCall 请求体带 reasoning_effort=low(降低思考耗时)
        load_with(c, "glm-5.3-flash", "https://open.bigmodel.cn/api/paas/v4")
        c.ev("window.__fetchBodies=[];")
        st = json.loads(run_analyze(c) or "{}")
        bodies = fetch_bodies(c)
        chk_true("GLM-5 发出了请求", len(bodies) >= 1, len(bodies))
        b0 = json.loads(bodies[0]["body"]) if bodies else {}
        chk("GLM-5 请求带 reasoning_effort", b0.get("reasoning_effort"), "low")
        chk("GLM-5 模型名正确", b0.get("model"), "glm-5.3-flash")
        chk("GLM-5 请求地址正确", bodies[0]["url"] if bodies else "", "https://open.bigmodel.cn/api/paas/v4/chat/completions")
        chk_true("GLM-5 分析正常出方案", st.get("phase") == "wait", str(st)[:120])

        # 2) DeepSeek 默认模型:请求体不含 reasoning_effort
        load_with(c, "deepseek-chat", "https://api.deepseek.com/v1")
        c.ev("window.__fetchBodies=[];")
        run_analyze(c)
        bodies = fetch_bodies(c)
        b0 = json.loads(bodies[0]["body"]) if bodies else {}
        chk_true("DeepSeek 请求不带 reasoning_effort", "reasoning_effort" not in b0, str(list(b0.keys())))

        # 3) 其他模型名 glm-4-flash 不注入
        load_with(c, "glm-4-flash-250414", "https://open.bigmodel.cn/api/paas/v4")
        c.ev("window.__fetchBodies=[];")
        run_analyze(c)
        bodies = fetch_bodies(c)
        b0 = json.loads(bodies[0]["body"]) if bodies else {}
        chk_true("GLM-4 请求不带 reasoning_effort", "reasoning_effort" not in b0, str(list(b0.keys())))

        # 4) 断连(Failed to fetch)触发网络重试:首次失败后第二次成功
        load_with(c, "glm-5.3-flash", "https://open.bigmodel.cn/api/paas/v4")
        c.ev("(function(){return new Promise(function(res){window.__ar.clearCache().then(function(){res(1);});});})()", True)
        time.sleep(.3)
        c.ev("window.__fetchBodies=[];window.__fetchFail=1;window.__fetchEmpty=false;")
        st = json.loads(run_analyze(c) or "{}")
        bodies = fetch_bodies(c)
        chk_true("断连后会重试(请求≥2 次)", len(bodies) >= 2, len(bodies))
        chk_true("重试请求仍带 reasoning_effort",
                 len(bodies) >= 2 and json.loads(bodies[1]["body"]).get("reasoning_effort") == "low", "")
        chk_true("断连重试后出方案", st.get("phase") == "wait", str(st)[:120])

        # 5) 空正文(思考吃光 max_tokens):不应静默成功,应有明确错误
        load_with(c, "glm-5.3-flash", "https://open.bigmodel.cn/api/paas/v4")
        c.ev("(function(){return new Promise(function(res){window.__ar.clearCache().then(function(){res(1);});});})()", True)
        time.sleep(.3)
        c.ev("window.__fetchBodies=[];window.__fetchFail=0;window.__fetchEmpty=true;")
        st = json.loads(run_analyze(c) or "{}")
        chk_true("空正文给出明确失败", st.get("phase") == "error" and "接口没有返回内容" in (st.get("error") or ""),
                 str(st)[:160])

        chk("运行错误", c.errors[:3], [])
        print("断言 %d 项,失败 %d 项" % (len(fails) + 10, len(fails)))
        print("全部通过" if not fails else "失败:%s" % fails)
        if fails:
            sys.exit(1)
    finally:
        c.close()
        shutil.rmtree(_PROFILE, ignore_errors=True)


if __name__ == "__main__":
    main()
