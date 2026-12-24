  /* ---------------- 墨墨背单词同步 ---------------- */
  function mmToken() {
    try { return String(localStorage.getItem(MM_KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function mmSetToken(k) {
    try {
      if (k) localStorage.setItem(MM_KEY_STORE, k);
      else localStorage.removeItem(MM_KEY_STORE);
    } catch (e) { /* 隐私模式下存不了,只影响本次 */ }
    mmAuthFail = false;
    mmFailN = 0;
    mmNextAt = 0;
  }
  function mmMasked() {
    var k = mmToken();
    if (!k) return '';
    if (k.length <= 10) return '已保存';
    return k.slice(0, 4) + '…' + k.slice(-4);
  }
  function mmBound() { return !!mmToken(); }
  function mmSyncMode() {
    return S && S.settings && S.settings.mm_sync === 'manual' ? 'manual' : 'auto';
  }
  function mmCardBtnOn() {
    return !(S && S.settings && S.settings.mm_card_btn === 0);
  }
  function mmState() {
    try {
      var raw = localStorage.getItem(MM_QUEUE_STORE);
      var st = raw ? JSON.parse(raw) : null;
      if (!st || typeof st !== 'object') st = {};
      if (!Array.isArray(st.queue)) st.queue = [];
      if (!st.done || typeof st.done !== 'object') st.done = {};
      if (!st.last || typeof st.last !== 'object') st.last = null;
      return st;
    } catch (e) {
      return { queue: [], done: {}, last: null };
    }
  }
  function mmSaveState(st) {
    try {
      localStorage.setItem(MM_QUEUE_STORE, JSON.stringify({
        queue: st.queue || [], done: st.done || {}, last: st.last || null
      }));
    } catch (e) { /* 存不了只影响补发 */ }
  }
  function mmSame(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
  }
  function mmQueued(word) {
    var q = mmState().queue;
    for (var i = 0; i < q.length; i++) if (mmSame(q[i].w, word)) return true;
    return false;
  }
  function mmDone(word) {
    var d = mmState().done;
    for (var k in d) {
      if (Object.prototype.hasOwnProperty.call(d, k) && mmSame(k, word)) return true;
    }
    return false;
  }
  function mmEnqueue(word) {
    var w = String(word || '').trim();
    if (!w) return 'empty';
    var st = mmState();
    for (var i = 0; i < st.queue.length; i++) {
      if (mmSame(st.queue[i].w, w)) return 'exists';
    }
    st.queue.push({ w: w, at: Date.now() });
    for (var k in st.done) {
      if (Object.prototype.hasOwnProperty.call(st.done, k) && mmSame(k, w)) delete st.done[k];
    }
    mmSaveState(st);
    return 'queued';
  }
  function mmErrMsg(parsed) {
    if (!parsed) return '';
    var errs = parsed.errors;
    if (Array.isArray(errs) && errs.length) {
      var out = [];
      for (var i = 0; i < errs.length; i++) {
        var e = errs[i];
        var s = typeof e === 'string' ? e : (e && (e.message || e.msg || e.code)) || '';
        if (s) out.push(String(s));
      }
      if (out.length) return out.join('；').slice(0, 180);
    }
    return String(parsed.message || parsed.error || parsed.msg || '').slice(0, 180);
  }
  function mmRequest(method, path, body, tokenOverride) {
    return new Promise(function (resolve, reject) {
      var token = String(tokenOverride || mmToken() || '').trim();
      if (!token) { reject(new Error('还没有绑定墨墨 Token')); return; }
      if (!window.Android || typeof window.Android.maimemoCall !== 'function') {
        reject(new Error('当前环境不能连接墨墨'));
        return;
      }
      var id = 'mm' + (++mmSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!mmWait[id]) return;
        delete mmWait[id];
        reject(new Error('墨墨请求超时'));
      }, 40000);
      mmWait[id] = {
        resolve: function (obj) { clearTimeout(timer); resolve(obj); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try {
        window.Android.maimemoCall(id, method, path, body ? JSON.stringify(body) : '', token);
      } catch (e) {
        delete mmWait[id];
        clearTimeout(timer);
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (res) {
      res = res || {};
      if (res.error) throw new Error(String(res.error));
      var status = +res.status || 0;
      var raw = String(res.body || '');
      var parsed = null;
      if (raw) {
        try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
      }
      if (status === 401) {
        var ae = new Error('墨墨 Token 已失效，请重新绑定');
        ae.auth = true;
        throw ae;
      }
      if (status < 200 || status >= 300) {
        throw new Error(mmErrMsg(parsed) || ('墨墨接口返回 ' + status));
      }
      if (parsed && parsed.success === false) {
        throw new Error(mmErrMsg(parsed) || '墨墨接口返回失败');
      }
      return parsed && parsed.data !== undefined ? parsed.data : (parsed || {});
    });
  }
  window.__mmResult = function (id, payload) {
    var waiter = mmWait[id];
    if (!waiter) return;
    delete mmWait[id];
    var obj;
    try { obj = typeof payload === 'string' ? JSON.parse(payload) : payload; }
    catch (e) { waiter.reject(new Error('请求结果看不懂')); return; }
    waiter.resolve(obj || {});
  };
  function mmTestToken(token) {
    return mmRequest('POST', '/memo/study/get_study_progress', {}, token);
  }
  function mmFlush(manual) {
    if (mmBusy) return Promise.resolve(false);
    if (!mmBound()) return Promise.resolve(false);
    var st0 = mmState();
    if (!st0.queue.length) return Promise.resolve(false);
    if (manual) { mmFailN = 0; mmNextAt = 0; }
    mmBusy = true;
    if (S && current === 'set-data') renderDataSettings();
    var words = [], seen = {};
    var batch = st0.queue.slice(0, 1000);
    for (var i = 0; i < batch.length; i++) {
      var w = String(batch[i].w || '').trim();
      if (!w) continue;
      var k = w.toLowerCase();
      if (seen[k]) continue;
      seen[k] = 1;
      words.push(w);
    }
    var validWords = [], missing = [], added = 0, dup = 0;
    return mmRequest('POST', '/memo/vocabulary/query', { spellings: words })
      .then(function (data) {
        var voc = (data && data.voc) || [];
        var map = {};
        for (var j = 0; j < voc.length; j++) {
          var v = voc[j];
          if (v && v.id && v.spelling) map[String(v.spelling).toLowerCase()] = v.id;
        }
        var ids = [];
        for (var m = 0; m < words.length; m++) {
          var id = map[words[m].toLowerCase()];
          if (id) { ids.push(id); validWords.push(words[m]); }
          else missing.push(words[m]);
        }
        if (!ids.length) return { added: 0 };
        var payload = { words: ids.map(function (x) { return { id: x }; }), advance: false };
        return mmRequest('POST', '/memo/study/add_words', payload);
      })
      .then(function (res) {
        added = Math.max(0, +((res && res.added_count) || 0));
        dup = Math.max(0, validWords.length - added);
        var st = mmState(), proc = {}, now = Date.now();
        for (var a = 0; a < words.length; a++) proc[words[a].toLowerCase()] = 1;
        st.queue = st.queue.filter(function (job) {
          return !proc[String(job.w || '').toLowerCase()];
        });
        for (var b = 0; b < validWords.length; b++) st.done[validWords[b]] = now;
        var dkeys = Object.keys(st.done);
        if (dkeys.length > 1000) {
          dkeys.sort(function (x, y) { return (+st.done[x] || 0) - (+st.done[y] || 0); });
          for (var c = 0; c < dkeys.length - 900; c++) delete st.done[dkeys[c]];
        }
        st.last = {
          at: now, ok: true, added: added, dup: dup,
          missing: missing.length, missingWords: missing.slice(0, 5), error: ''
        };
        mmSaveState(st);
        mmAuthFail = false;
        mmFailN = 0;
        mmNextAt = 0;
        if (sheetWord && !$('#sheet').classList.contains('hidden')
            && $('#sheet').querySelector('.sheet-word')) {
          refreshWordSheet();
        }
        return true;
      })
      .catch(function (err) {
        var st = mmState();
        st.last = {
          at: Date.now(), ok: false, added: 0, dup: 0, missing: 0,
          missingWords: [], error: String((err && err.message) || '同步失败').slice(0, 120)
        };
        mmSaveState(st);
        if (err && err.auth) {
          mmAuthFail = true;
        } else if (!manual) {
          mmFailN++;
          mmNextAt = Date.now() + Math.min(120000, 10000 * Math.pow(2, Math.min(4, mmFailN - 1)));
        }
        return false;
      })
      .then(function (ok) {
        mmBusy = false;
        if (S && current === 'set-data') renderDataSettings();
        return ok;
      });
  }
  function mmTick() {
    if (!S || !mmBound()) return;
    if (mmSyncMode() !== 'auto') return;
    if (mmBusy || mmAuthFail) return;
    if (Date.now() < mmNextAt) return;
    if (!mmState().queue.length) return;
    mmFlush(false);
  }
  function mmBoot() {
    if (mmTimer) return;
    mmTimer = setInterval(mmTick, 10000);
    if (mmBound() && mmSyncMode() === 'auto' && mmState().queue.length) {
      setTimeout(mmTick, 1200);
    }
    if (document.addEventListener) {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) mmTick();
      });
    }
  }
  function mmTime(ts) {
    var d = new Date(+ts || 0);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function mmKeySheet() {
    var stored = mmBound();
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">墨墨开放 API</div>'
      + '<div class="confirm-text">在墨墨 App 的「我的 → 更多设置 → 实验功能 → 开放 API」复制 Token。'
      + 'Token 只保存在这台手机，不写进导出的存档。</div>'
      + '<input class="field" id="mmKeyInput" type="password" autocomplete="off" spellcheck="false"'
      + ' placeholder="' + (stored ? '已保存 ' + esc(mmMasked()) + '，输入新 Token 可覆盖' : '粘贴 Token') + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn soft" data-mm-act="test">测试连接</button>'
      + '<button class="btn primary" data-mm-act="save">保存</button>'
      + (stored ? '<button class="btn ghost wide" data-mm-act="clear">解绑</button>' : '')
      + '</div>'
      + '<div class="sheet-note">先在墨墨 App 开启「自动同步」。</div>');
  }
  function mmBind(token, testOnly) {
    token = String(token || '').trim();
    if (!token) { notify('先粘贴墨墨 Token'); return; }
    showBusy('正在连接墨墨', '验证 Token…');
    mmTestToken(token).then(function () {
      mmSetToken(token);
      if (S && current === 'set-data') renderDataSettings();
      if (testOnly) {
        showInfoSheet('连接成功', '墨墨 Token 已验证，可在单词卡同步单词。');
      } else {
        closeSheet();
      }
      if (mmSyncMode() === 'auto') setTimeout(mmTick, 300);
      return true;
    }).catch(function (err) {
      showErrorSheet('连接失败', (err && err.message) || String(err));
    });
  }
  function mmUnbind() {
    askConfirm('解绑墨墨', '解绑后单词卡不再显示同步按钮，待同步的词会保留，重新绑定后继续。', true, function () {
      mmSetToken('');
      if (S && current === 'set-data') renderDataSettings();
    });
  }
  function mmSettingsHTML() {
    if (!mmBound()) {
      return '<div class="card"><div class="card-title">墨墨背单词</div>'
        + '<div class="set-row"><div class="set-label">开放 API Token<div class="set-hint">未绑定</div></div>'
        + '<button class="btn small soft" data-act="mm-key">绑定</button></div></div>';
    }
    var st = mmState();
    var qN = st.queue.length;
    var mode = mmSyncMode();
    var last = st.last;
    var lastHTML = '';
    if (last) {
      if (last.ok === false) {
        lastHTML = '上次同步失败：' + esc(String(last.error || '请稍后重试').slice(0, 80))
          + ' · ' + mmTime(last.at);
      } else {
        var parts = ['新增 ' + (+last.added || 0)];
        if (+last.dup) parts.push('已有 ' + (+last.dup));
        if (+last.missing) parts.push('未收录 ' + (+last.missing));
        lastHTML = '上次同步：' + parts.join(' · ') + ' · ' + mmTime(last.at);
      }
    }
    return '<div class="card"><div class="card-title">墨墨背单词</div>'
      + '<div class="set-row"><div class="set-label">开放 API Token<div class="set-hint">'
      + '已绑定 ' + esc(mmMasked()) + ' · 只存在本机</div></div>'
      + '<button class="btn small" data-act="mm-key">更换</button></div>'
      + '<div class="set-row"><div class="set-label">单词卡同步按钮<div class="set-hint">'
      + '显示「同步到墨墨」按钮</div></div>'
      + '<label class="switch"><input type="checkbox" id="mmCardBtnSw"'
      + (mmCardBtnOn() ? ' checked' : '') + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">同步方式<div class="set-hint">'
      + (mode === 'auto' ? '每 10 秒发送一次，重开应用会补发' : '在下方点「立即同步」发送')
      + '</div></div><div class="seg">'
      + '<button class="' + (mode === 'auto' ? 'on' : '') + '" data-mm-sync="auto">自动</button>'
      + '<button class="' + (mode === 'manual' ? 'on' : '') + '" data-mm-sync="manual">手动</button>'
      + '</div></div>'
      + '<div class="set-row"><div class="set-label">待同步<div class="set-hint">'
      + (mmBusy ? '正在同步…' : (qN ? qN + ' 个词等待发送' : '没有待同步的词'))
      + '</div></div><button class="btn small'
      + (mmBusy || !qN ? ' faded' : ' primary')
      + '" data-act="mm-sync"' + (mmBusy || !qN ? ' disabled' : '') + '>'
      + (mmBusy ? '同步中…' : '立即同步') + '</button></div>'
      + (lastHTML ? '<div class="set-hint">' + lastHTML + '</div>' : '')
      + '<div class="set-row"><div class="set-label">解绑<div class="set-hint">待同步的词不会丢失</div></div>'
      + '<button class="btn small danger" data-act="mm-unbind">解绑</button></div>'
      + '</div>';
  }
  function mmWordBtnHTML(head, noWide) {
    if (!mmBound() || !mmCardBtnOn()) return '';
    var q = mmQueued(head), d = mmDone(head);
    var label = q ? '已加入同步' : (d ? '已同步墨墨' : '同步到墨墨');
    return '<button class="btn soft' + (noWide ? '' : ' wide') + (q ? ' faded' : '') + '" data-sheet-act="mm"'
      + (q ? ' disabled' : '') + '>' + label + '</button>';
  }
