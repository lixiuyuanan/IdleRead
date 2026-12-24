# -*- coding: utf-8 -*-
"""1.8.0 墨墨同步:绑定、单词卡按钮、10 秒自动发送、手动同步、重启补发。

    python mobile/_test/maimemo_sync_probe.py
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
_PROFILE = os.path.join(HERE, "profile_mm_%d" % os.getpid())
os.environ["IDLEREAD_CDP_PROFILE"] = _PROFILE
os.environ.setdefault("IDLEREAD_CDP_PORT", "9555")
from cdp import CDP  # noqa: E402

URL = "http://127.0.0.1:8765/index.html"
BLANK = "http://127.0.0.1:8765/app.css"
STORE = "ldleRead.mobile.v1"
MM_KEY = "ldleRead.mmToken.v1"
MM_QUEUE = "ldleRead.mmQueue.v1"
STEM = "xx-001"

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


STUB = r"""
(function(){
  window.__mmCalls = [];
  window.__mmMode = 'ok';
  var json = function (o) { return JSON.stringify(o); };
  window.Android = {
    copyText: function () {}, restartApp: function () {}, onReady: function () {},
    maimemoCall: function (id, method, path, body, token) {
      window.__mmCalls.push({ id: id, method: method, path: path, body: body || '', token: token || '' });
      var mode = window.__mmMode;
      setTimeout(function () {
        if (mode === 'neterr') {
          window.__mmResult(id, json({ ok: false, error: '网络错误' }));
          return;
        }
        if (mode === 'auth') {
          window.__mmResult(id, json({ ok: false, status: 401,
            body: json({ success: false, errors: ['invalid token'] }) }));
          return;
        }
        var req = {};
        try { req = JSON.parse(body || '{}'); } catch (e) {}
        if (path === '/memo/study/get_study_progress') {
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [],
              data: { progress: { finished: 1, total: 2, study_time: 1000 } } }) }));
          return;
        }
        if (path === '/memo/vocabulary/query') {
          var voc = [];
          (req.spellings || []).forEach(function (w) {
            if (String(w).toLowerCase().indexOf('zzz') !== 0) {
              voc.push({ id: 'id-' + String(w).toLowerCase(), spelling: w });
            }
          });
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: { voc: voc } }) }));
          return;
        }
        if (path === '/memo/study/add_words') {
          var n = (req.words || []).length;
          var added = (mode === 'dup' && n > 0) ? n - 1 : n;
          window.__mmResult(id, json({ ok: true, status: 200,
            body: json({ success: true, errors: [], data: { added_count: added } }) }));
          return;
        }
        window.__mmResult(id, json({ ok: false, status: 404, body: '{}' }));
      }, 30);
    }
  };
})();
"""


def boot(c):
    c.nav(BLANK)
    time.sleep(.4)
    c.ev("localStorage.removeItem(%r);localStorage.removeItem(%r);" % (MM_KEY, MM_QUEUE))
    c.ev("localStorage.setItem(%r,%s)" % (STORE, json.dumps(json.dumps({
        "version": 4,
        "settings": {"onboarded": 1, "last_level": 1, "update_freq": "never"},
        "words": {}
    }, ensure_ascii=False))))
    c.nav(URL)
    for _ in range(100):
        if c.ev("!!(document.querySelector('#app') && !document.querySelector('#app')"
                ".classList.contains('hidden') && document.querySelector('.tab'))"):
            break
        time.sleep(.1)
    time.sleep(.5)


def click(c, sel, wait=.25):
    c.ev("(function(){var e=document.querySelector(%s);if(e)e.click();})()" % json.dumps(sel))
    time.sleep(wait)


def has(c, sel):
    return bool(c.ev("!!document.querySelector(%s)" % json.dumps(sel)))


def view_text(c):
    return c.ev("(document.querySelector('#view')||{}).textContent||''")


def sheet_text(c):
    return c.ev("(document.querySelector('#sheet')||{}).textContent||''")


def open_data_settings(c):
    click(c, ".tab[data-tab=me]", .25)
    click(c, "[data-act=go-set]", .3)
    click(c, "[data-act=go-data]", .3)


def open_article(c):
    click(c, ".tab[data-tab=read]", .2)
    click(c, "#levelStrip .chip[data-level='1']", .35)
    ok = c.ev("(function(){var e=document.querySelector('[data-stem=\"%s\"]');"
              "if(!e)return 0;e.click();return 1;})()" % STEM)
    time.sleep(.6)
    return ok == 1 and has(c, ".reader-body")


def mm_calls(c, path=None):
    raw = c.ev("JSON.stringify(window.__mmCalls||[])") or "[]"
    arr = json.loads(raw)
    if path:
        arr = [x for x in arr if x.get("path") == path]
    return arr


def mm_state(c):
    raw = c.ev("localStorage.getItem(%r)||'{}'" % MM_QUEUE) or "{}"
    return json.loads(raw)


def wait_until(fn, seconds=3, step=.1):
    end = time.time() + seconds
    while time.time() < end:
        if fn():
            return True
        time.sleep(step)
    return False


def main():
    c = CDP()
    try:
        c.call("Page.addScriptToEvaluateOnNewDocument", source=STUB)
        boot(c)

        # 1) 未绑定时只显示绑定入口,不显示其他选项
        open_data_settings(c)
        txt = view_text(c)
        chk_true("API 页有墨墨背单词", "墨墨背单词" in txt, txt[:100])
        chk_true("未绑定状态", "未绑定" in txt, txt[:100])
        chk_true("未绑定不显示选项", not has(c, "#mmCardBtnSw")
                 and not has(c, "[data-mm-sync]") and not has(c, "[data-act=mm-sync]"))
        chk_true("未绑定不在存储里", not c.ev("!!localStorage.getItem(%r)" % MM_KEY))

        # 2) 错误 Token 被拒绝,不保存
        c.ev("window.__mmMode='auth'")
        click(c, "[data-act=mm-key]", .3)
        c.ev("document.querySelector('#mmKeyInput').value='bad-token'")
        click(c, "[data-mm-act=save]", .3)
        wait_until(lambda: "连接失败" in sheet_text(c), 2)
        chk_true("坏 Token 提示连接失败", "连接失败" in sheet_text(c), sheet_text(c)[:80])
        chk_true("坏 Token 不落盘", not c.ev("!!localStorage.getItem(%r)" % MM_KEY))
        click(c, "#sheet [data-close]", .3)

        # 3) 正确 Token 绑定,出现选项
        c.ev("window.__mmMode='ok'")
        click(c, "[data-act=mm-key]", .3)
        c.ev("document.querySelector('#mmKeyInput').value='test-token-123456'")
        click(c, "[data-mm-act=save]", .4)
        chk_true("绑定成功回设置页", wait_until(
            lambda: "已绑定" in view_text(c) and has(c, "#mmCardBtnSw"), 3))
        chk("Token 存本机", c.ev("localStorage.getItem(%r)" % MM_KEY), "test-token-123456")
        chk_true("Token 不进存档", "test-token-123456" not in (
            c.ev("localStorage.getItem(%r)" % STORE) or ""))
        chk_true("有单词卡按钮选项且默认开", c.ev(
            "document.querySelector('#mmCardBtnSw').checked === true"))
        chk_true("同步方式默认自动", has(c, "[data-mm-sync=auto].on"))
        chk_true("设置页有立即同步", has(c, "[data-act=mm-sync]"))
        chk_true("显示没有待同步", "没有待同步的词" in view_text(c))

        # 4) 单词卡按钮出现并入队,自动模式 10 秒内发送
        chk_true("打开文章", open_article(c))
        c.ev("document.querySelector('.reader-body .w').click()")
        time.sleep(.4)
        chk_true("单词卡打开", has(c, "#sheet .sheet-word"))
        chk_true("单词卡有同步按钮", has(c, "#sheet [data-sheet-act=mm]")
                 and "同步到墨墨" in sheet_text(c), sheet_text(c)[-80:])
        before = len(mm_calls(c))
        click(c, "#sheet [data-sheet-act=mm]", .3)
        st = mm_state(c)
        chk("入队 1 个词", len(st.get("queue") or []), 1)
        word = st["queue"][0]["w"]
        chk_true("入队后按钮变已加入", "已加入同步" in sheet_text(c)
                 and c.ev("document.querySelector('#sheet [data-sheet-act=mm]').disabled === true"))
        chk_true("入队不弹提示", "show" not in (c.ev(
            "document.querySelector('#toast').className") or ""))
        time.sleep(1.0)
        chk("自动模式不会立刻发送", len(mm_calls(c)), before)
        ok = wait_until(lambda: len(mm_calls(c, "/memo/study/add_words")) >= 1, 12)
        chk_true("10 秒内自动发送", ok, len(mm_calls(c)))
        wait_until(lambda: len(mm_state(c).get("queue") or []) == 0, 3)
        calls = mm_calls(c)
        qcall = [x for x in calls if x["path"] == "/memo/vocabulary/query"]
        acall = [x for x in calls if x["path"] == "/memo/study/add_words"]
        qbody = json.loads(qcall[-1]["body"])
        abody = json.loads(acall[-1]["body"])
        chk("查词拼写", word.lower() in [s.lower() for s in qbody.get("spellings", [])], True)
        chk("查词带 Bearer Token", acall[-1]["token"], "test-token-123456")
        chk("加入词数", len(abody.get("words") or []), 1)
        chk("voc_id 正确", (abody.get("words") or [{}])[0].get("id"), "id-" + word.lower())
        chk("advance=false", abody.get("advance"), False)
        st = mm_state(c)
        chk("队列清空", len(st.get("queue") or []), 0)
        chk_true("已同步记录写入", word in (st.get("done") or {}))
        chk_true("同步完成不弹提示", "show" not in (c.ev(
            "document.querySelector('#toast').className") or ""))
        chk_true("单词卡按钮变已同步", "已同步墨墨" in sheet_text(c), sheet_text(c)[-60:])

        # 5) 设置页显示上次结果
        click(c, "#backdrop", .3)
        open_data_settings(c)
        chk_true("设置页显示上次同步", "上次同步：新增 1" in view_text(c), view_text(c)[-160:])

        # 6) 切手动模式:入队后不自动发,点立即同步才发
        click(c, "[data-mm-sync=manual]", .3)
        chk_true("手动模式选中", has(c, "[data-mm-sync=manual].on"))
        chk("手动模式已落盘", c.ev(
            "JSON.parse(localStorage.getItem(%r)).settings.mm_sync" % STORE), "manual")
        chk_true("回到文章", open_article(c))
        c.ev("document.querySelector('.reader-body .w').click()")
        time.sleep(.35)
        click(c, "#sheet [data-sheet-act=mm]", .25)
        st = mm_state(c)
        chk("手动模式入队", len(st.get("queue") or []), 1)
        word2 = st["queue"][0]["w"]
        before2 = len(mm_calls(c))
        time.sleep(10.8)
        chk("手动模式 10 秒不自动发", len(mm_calls(c)), before2)
        click(c, "#backdrop", .3)
        open_data_settings(c)
        click(c, "[data-act=mm-sync]", .4)
        chk_true("手动同步发送成功", wait_until(
            lambda: len(mm_calls(c, "/memo/study/add_words")) >= 2, 3))
        wait_until(lambda: len(mm_state(c).get("queue") or []) == 0, 3)
        st = mm_state(c)
        chk("手动同步清空队列", len(st.get("queue") or []), 0)
        chk_true("手动同步记录", word2 in (st.get("done") or {}))

        # 7) 墨墨未收录的词单独统计
        c.ev("localStorage.setItem(%r, JSON.stringify({queue:[{w:'zzzmissing',at:Date.now()}," % MM_QUEUE +
             "{w:'apple',at:Date.now()}],done:{},last:null}))")
        open_data_settings(c)
        click(c, "[data-act=mm-sync]", .5)
        wait_until(lambda: "未收录" in view_text(c), 3)
        chk_true("未收录汇总", "未收录 1" in view_text(c), view_text(c)[-160:])
        wait_until(lambda: len(mm_state(c).get("queue") or []) == 0, 3)
        st = mm_state(c)
        chk("未收录词也移出队列", len(st.get("queue") or []), 0)

        # 8) 自动模式 + 重开应用补发
        click(c, "[data-mm-sync=auto]", .3)
        c.ev("localStorage.setItem(%r, JSON.stringify({queue:[{w:'banana',at:Date.now()}],done:{},last:null}))" % MM_QUEUE)
        c.ev("window.__mmCalls=[]")
        c.nav(URL)
        time.sleep(.5)
        chk_true("重开后自动补发", wait_until(
            lambda: len(mm_calls(c, "/memo/study/add_words")) >= 1, 4), len(mm_calls(c)))
        wait_until(lambda: len(mm_state(c).get("queue") or []) == 0, 3)
        chk("补发队列清空", len((mm_state(c).get("queue") or [])), 0)

        chk("运行错误", c.errors, [])
        print("失败 %d 项" % len(fails))
        print("全部通过" if not fails else "失败: " + ", ".join(fails))
    finally:
        c.close()


if __name__ == "__main__":
    main()