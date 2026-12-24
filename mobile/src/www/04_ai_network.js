  /* ---------------- DeepSeek ---------------- */
  function aiKey() {
    try { return String(localStorage.getItem(AI_KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function setAiKey(k) {
    try {
      if (k) localStorage.setItem(AI_KEY_STORE, k);
      else localStorage.removeItem(AI_KEY_STORE);
    } catch (e) { /* 隐私模式下存不了,只影响本次 */ }
  }
  function maskedKey() {
    var k = aiKey();
    if (!k) return '';
    if (k.length <= 10) return '已保存';
    return k.slice(0, 4) + '…' + k.slice(-4);
  }
  function transProvider() {
    return S && S.settings && S.settings.trans_provider === 'deepseek'
      ? 'deepseek' : 'bing';
  }

  function aiBaseUrl() {
    var v = S && S.settings && S.settings.ai_base_url;
    v = typeof v === 'string' ? v.trim() : '';
    return v || AI_BASE_DEFAULT;
  }
  function aiModel() {
    var v = S && S.settings && S.settings.ai_model;
    v = typeof v === 'string' ? v.trim() : '';
    return v || AI_MODEL;
  }
  // 只拼 OpenAI 兼容的 chat/completions 端点;允许用户直接填完整端点。只接受 https。
  // 按需求文档:Base URL 去掉末尾斜杠后直接接 /chat/completions(带 /v1 的也走这条)。
  function aiEndpoint(baseUrl) {
    var b = String(baseUrl || '').trim();
    if (!b) return AI_API;
    if (/\/chat\/completions$/i.test(b)) return b;
    return b.replace(/\/+$/, '') + '/chat/completions';
  }
  function aiUrlValid(url) {
    return /^https:\/\/[^\s\/]+/i.test(String(url || '').trim());
  }
  // 自定义接口时,旧版原生壳只有 aiChat(固定 DeepSeek 地址),不能悄悄换回默认地址。
  function aiNeedsCustomBridge(url) {
    return !!url && url !== AI_API && url !== aiEndpoint(AI_BASE_DEFAULT);
  }
  function aiDefaultEffort(model) {
    var m = String(model || '');
    if (!/^glm-5/i.test(m)) return '';
    if (/^glm-5\.(3|4)/i.test(m)) return 'low';
    return 'high';
  }
  function aiCall(messages, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var key = opts.key || aiKey();
      if (!key) { reject(new Error('还没有设置 AI API Key，请到「我的 → 设置 → 数据与 API Key」填写')); return; }
      var model = opts.model || aiModel();
      var url = opts.baseUrl ? aiEndpoint(opts.baseUrl) : aiEndpoint(aiBaseUrl());
      if (!aiUrlValid(url)) { reject(new Error('AI 接口地址无效，只支持 https 地址')); return; }
      var payload = {
        model: model, messages: messages, stream: false,
        temperature: opts.temperature === undefined ? 0.3 : opts.temperature,
        max_tokens: opts.max_tokens || 4000
      };
      if (opts.json) payload.response_format = { type: 'json_object' };
      // 智谱 GLM-5 系列默认强制深度思考,不传 reasoning_effort 会耗尽 max_tokens 导致正文为空;
      // 5.3/5.4 支持 low/high/max,默认用 low 降低思考耗时;旧版 5.x 仍用 high 兜底,其他模型不写。
      var effort = opts.reasoning_effort || aiDefaultEffort(model);
      if (effort) payload.reasoning_effort = effort;
      var body = JSON.stringify(payload);
      function done(data) {
        data = data || {};
        var out = { text: String(data.content || ''), usage: data.usage || null,
          finish: data.finish || '', reasoning: String(data.reasoning || '') };
        if (opts.withUsage) {
          resolve(out);
        } else {
          resolve(out.text);
        }
      }
      if (typeof window.__aiMock === 'function') {
        try {
          Promise.resolve(window.__aiMock(messages, opts)).then(function (data) {
            if (typeof data === 'string') done({ content: data });
            else done(data);
          }).catch(reject);
        } catch (e) { reject(e); }
        return;
      }
      if (window.Android && (typeof window.Android.aiChatUrl === 'function'
          || typeof window.Android.aiChat === 'function')) {
        var hasUrlBridge = typeof window.Android.aiChatUrl === 'function';
        if (!hasUrlBridge && aiNeedsCustomBridge(url)) {
          reject(new Error('当前安装包不支持自定义 AI 接口，请更新到最新版'));
          return;
        }
        var id = 'ai' + (++aiSeq) + '-' + Date.now();
        var timer = setTimeout(function () {
          if (!aiWait[id]) return;
          delete aiWait[id];
          reject(new Error('请求超时,请检查网络后重试'));
        }, opts.timeout || 180000);
        aiWait[id] = {
          resolve: function (data) { clearTimeout(timer); done(data); },
          reject: function (err) { clearTimeout(timer); reject(err); }
        };
        try {
          if (hasUrlBridge) window.Android.aiChatUrl(id, url, body, key);
          else window.Android.aiChat(id, body, key);
        }
        catch (e) {
          clearTimeout(timer);
          delete aiWait[id];
          reject(new Error('无法连接网络组件'));
        }
        return;
      }
      // 浏览器里直接调;Android 外壳会走上面的原生桥,避开 CORS。
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      if (ctrl && opts.signal) {
        if (opts.signal.aborted) ctrl.abort();
        else opts.signal.addEventListener('abort', function () { ctrl.abort(); });
      }
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: body,
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.text().then(function (raw) {
          if (!r.ok) throw new Error('接口返回 ' + r.status + ' ' + raw.slice(0, 160));
          var obj = JSON.parse(raw);
          var ch0 = obj && obj.choices && obj.choices[0];
          var msg0 = ch0 && ch0.message;
          var txt = msg0 && msg0.content;
          if (!txt) {
            if (ch0 && ch0.finish_reason === 'length') {
              var le = new Error('接口没有返回内容（输出被长度限制截断）');
              le.truncated = true;
              throw le;
            }
            throw new Error('接口没有返回内容');
          }
          done({ content: String(txt), usage: obj.usage || null,
            finish: ch0.finish_reason || '', reasoning: (msg0 && msg0.reasoning_content) || '' });
        });
      }).catch(function (e) {
        if (e && e.truncated) { reject(e); return; }
        var msg = String(e && e.message || e);
        if (e && e.name === 'AbortError') { reject(new Error('已取消')); return; }
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
          msg = '浏览器直连被拦截了;装成 App 后会走系统网络';
        }
        reject(new Error(msg));
      });
    });
  }
  // AI 网关统一入口:OpenAI 兼容 JSON 任务,带格式/网络重试、取消、不记 Key。
  // opts: { model, baseUrl, temperature, max_tokens, timeout, signal, retries, json, withUsage, onAttempt }
  // 输出被长度截断(finish_reason=length 或 JSON 不完整)时自动把 max_tokens 放大重试,最多 2 次;
  // 仍截断时返回已解析出的部分对象(truncated=true),交给上层尽量修复或降级处理。
  function aiCallJson(messages, opts) {
    opts = opts || {};
    var retries = opts.retries === undefined ? 1 : opts.retries;
    var netRetried = 0, jsonRetried = 0, tokRetried = 0;
    var maxTok = opts.max_tokens || 4000;
    // DeepSeek 输出上限 8192,其他(如 GLM-5)放宽到 3 万;截断时自动加大,不写死小上限。
    var TOK_CAP = /deepseek/i.test(String(opts.model || aiModel())) ? 8192 : 30000;
    if (maxTok > TOK_CAP) maxTok = TOK_CAP;
    var lastPartial = null;
    function grow(mt) { return Math.min(TOK_CAP, Math.max(mt * 2, mt + 4000)); }
    function once(msgs, mt) {
      if (opts.signal && opts.signal.aborted) return Promise.reject(new Error('已取消'));
      return aiCall(msgs, {
        key: opts.key, model: opts.model, baseUrl: opts.baseUrl,
        temperature: opts.temperature, max_tokens: mt,
        timeout: opts.timeout, json: opts.json !== false, withUsage: true,
        signal: opts.signal, reasoning_effort: opts.reasoning_effort
      }).then(function (res) {
        var text = typeof res === 'string' ? res : (res && res.text) || '';
        var usage = (res && res.usage) || null;
        var finish = (res && res.finish) || '';
        var obj = aiExtractJson(text);
        var truncated = finish === 'length';
        if (truncated) {
          if (obj) lastPartial = { data: obj, text: text, usage: usage, finish: finish, truncated: true };
          var te = new Error('AI 输出被长度限制截断，格式不完整');
          te.format = true; te.truncated = true; te.raw = text;
          throw te;
        }
        if (!obj) {
          var e = new Error('AI 返回的格式不对，不是合法 JSON');
          e.format = true;
          e.truncated = aiLooksTruncated(text);
          e.raw = text;
          throw e;
        }
        return { data: obj, text: text, usage: usage, finish: finish, truncated: false,
          reasoning: (res && res.reasoning) || '' };
      }).catch(function (err) {
        if (err && err.abort) throw err;
        var truncatedErr = !!(err && err.truncated);
        if (truncatedErr && tokRetried < 2 && mt < TOK_CAP) {
          tokRetried++;
          if (opts.onAttempt) opts.onAttempt('tokens');
          return once(msgs, grow(mt));
        }
        if (err && err.format && jsonRetried < 1) {
          jsonRetried++;
          if (opts.onAttempt) opts.onAttempt('retry');
          var hint = truncatedErr
            ? 'Your previous reply was cut off or was not valid JSON. Reply again with ONLY one complete valid JSON object, no markdown fences, no extra text.'
            : 'Your previous reply was not valid JSON. Reply again with ONLY a single valid JSON object, no markdown fences, no extra text.';
          return once(msgs.concat([{ role: 'user', content: hint }]), grow(mt));
        }
        if (lastPartial && truncatedErr) return lastPartial;
        if (!err.format && !(err && err.abort) && netRetried < retries && aiNetError(err)) {
          netRetried++;
          if (opts.onAttempt) opts.onAttempt('net');
          return once(msgs, mt);
        }
        throw err;
      });
    }
    return once(messages, maxTok);
  }
  // 粗判 JSON 文本是否明显被截断:括号不配对 / 末尾停在字符串或冒号里。
  function aiLooksTruncated(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    var lo = t.indexOf('{');
    if (lo < 0) return false;
    var depth = 0, inStr = false, esc = false;
    for (var i = lo; i < t.length; i++) {
      var c = t.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') depth--;
    }
    if (depth !== 0 || inStr) return true;
    return /[:,]\s*$/.test(t) || /```\s*$/.test(t);
  }
  // 从模型文本里抠出 JSON 对象:去 ```json 围栏,取第一个 { 到最后一个 }。
  // 输出被截断时尽量补齐括号和引号,返回还能用的部分对象。
  function aiExtractJson(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    t = t.replace(/^\s*```[a-zA-Z0-9_-]*\s*/, '').replace(/\s*```\s*$/, '').trim();
    var lo = t.indexOf('{');
    if (lo < 0) return null;
    // 末尾被截断时没有闭合 },先尝试修复截断部分;否则取完整 {...}。
    var hi = t.lastIndexOf('}');
    if (hi > lo && !aiLooksTruncated(t.slice(lo))) {
      var cand = t.slice(lo, hi + 1);
      try {
        var obj = JSON.parse(cand);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
      } catch (e) { /* 尝试修复截断 */ }
    }
    var rep = aiRepairJson(t.slice(lo));
    if (rep) return rep;
    if (hi > lo) {
      try {
        var obj2 = JSON.parse(t.slice(lo, hi + 1));
        if (obj2 && typeof obj2 === 'object' && !Array.isArray(obj2)) return obj2;
      } catch (e2) { /* ignore */ }
    }
    return null;
  }
  // 模型不按 JSON 输出时,从纯文本里尽量抠出文章:{title, paragraphs}。
  // 支持:JSON 片段(带 title/paragraphs 键)、Markdown 标题 + 段落、带 Title:/Paragraph 标号的纯文本。
  function aiSalvageArticle(text) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    raw = raw.replace(/^\s*```[a-zA-Z0-9_-]*\s*/, '').replace(/\s*```\s*$/, '').trim();
    // 1) 尽量从文本里找 title 和 paragraphs 字段(即使外层不是合法 JSON)。
    var title = '';
    var mt = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
    if (mt) {
      try { title = JSON.parse('"' + mt[1] + '"'); } catch (e) { title = mt[1]; }
    }
    var paras = [];
    // 2) 若像 JSON 片段,逐个抠出 "..." 字符串(转义还原)。
    var arrM = /"paragraphs"\s*:\s*\[([\s\S]*)/.exec(raw);
    if (arrM) {
      var seg = arrM[1];
      var re = /"((?:[^"\\]|\\.)*)"/g, m, lastEnd = 0;
      while ((m = re.exec(seg))) {
        var s = '';
        try { s = JSON.parse('"' + m[1] + '"'); } catch (e2) { s = m[1]; }
        s = String(s || '').trim();
        if (s && s.length > 12) paras.push(s);
        lastEnd = re.lastIndex;
        if (paras.length >= 40) break;
      }
      // 输出被截断时最后一段可能没有闭合引号,把尾部残段也收进来。
      var tail = seg.slice(lastEnd);
      var tq = tail.indexOf('"');
      if (tq >= 0 && paras.length < 40) {
        var rest = tail.slice(tq + 1).replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
        if (rest.length > 12) paras.push(rest);
      }
    }
    // 3) 去掉 JSON 外壳/键名/花括号,剩余文本按空行切段;第一行短文本当标题。
    if (!paras.length) {
      var body = raw;
      body = body.replace(/^\s*\{?\s*"?(title|paragraphs)"?\s*:?\s*/i, '');
      body = body.replace(/^\s*"\s*paragraphs\s*"\s*:\s*\[/i, '');
      body = body.replace(/^\s*\[/, '').replace(/\]\s*\}?\s*$/, '').replace(/\}\s*$/, '');
      // 行首行尾的引号与逗号(JSON 数组里的段)
      var lines = body.split(/\r?\n/);
      var cur = [];
      function flushCur() {
        var t = cur.join(' ').replace(/^[\s",{}[\]]+|[\s",{}[\]]+$/g, '').trim();
        if (t && t.length > 8) paras.push(t);
        cur = [];
      }
      function isChatter(s) {
        // 模型常见开场白/收尾话术,不能当正文段落。
        if (/^```/.test(s)) return true;
        if (/^(here('s| is)|sure[,.!]?|of course|below is|this is the|note:|以下是|好的|下面|这是)/i.test(s)) return true;
        if (/[:：]$/.test(s) && s.length < 80) return true;
        return false;
      }
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li].trim();
        if (!ln) { flushCur(); continue; }
        if (isChatter(ln)) { if (cur.length) flushCur(); continue; }
        if (!title && /^#+\s+/.test(ln)) { title = ln.replace(/^#+\s+/, '').trim(); continue; }
        if (!title && /^(title|标题)\s*[:：]\s*/i.test(ln)) { title = ln.replace(/^(title|标题)\s*[:：]\s*/i, '').trim(); continue; }
        // 去掉段首的 "paragraphs": [ 或 1. / Paragraph 1: 标号
        ln = ln.replace(/^\s*"paragraphs"\s*:\s*\[/, '').replace(/^["'\s]+|["',\s]+$/g, '');
        ln = ln.replace(/^(paragraph|para|段)\s*\d*\s*[:：.]\s*/i, '').replace(/^\d+[.)、]\s+/, '');
        if (!ln) continue;
        if (!title && cur.length === 0 && paras.length === 0 && ln.length <= 90 && !/[.!?]$/.test(ln) && lines.slice(li + 1).some(function (x) { return x.trim(); })) {
          title = ln.replace(/^["'\s]+|["',\s]+$/g, '');
          continue;
        }
        cur.push(ln);
        if (cur.join(' ').length > 700) flushCur();
      }
      flushCur();
    }
    // 段落清理:去掉中文说明段、空段;没有正文就返回 null。
    function cjkRatio(s) {
      var cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
      var lat = (s.match(/[A-Za-z]/g) || []).length;
      return cjk + lat ? cjk / (cjk + lat) : 0;
    }
    paras = paras.map(function (p) { return String(p || '').replace(/\s+/g, ' ').trim(); })
      .filter(function (p) {
        return p.length > 20 && /[A-Za-z]/.test(p) && cjkRatio(p) < 0.35;
      });
    if (!paras.length) return null;
    if (!title) title = paras[0].split(/\s+/).slice(0, 6).join(' ');
    return { title: String(title || '').trim().slice(0, 120), paragraphs: paras };
  }
  function aiRepairJson(raw) {
    var s = String(raw || '');
    var inStr = false, esc = false, stack = [], lastSafe = -1;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if (c === '"') { inStr = false; lastSafe = i + 1; }
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{' || c === '[') { stack.push(c === '{' ? '}' : ']'); continue; }
      if (c === '}' || c === ']') {
        if (!stack.length) break;
        stack.pop();
        lastSafe = i + 1;
        if (!stack.length) break;
        continue;
      }
      if (/[0-9A-Za-z.+\-]/.test(c)) {
        var nxt = s.charAt(i + 1);
        if (!nxt || /[\s,}\]]/.test(nxt)) lastSafe = i + 1;
      }
    }
    if (lastSafe <= 0) return null;
    var head = s.slice(0, lastSafe);
    var st = [], str = false, es = false;
    for (var j = 0; j < head.length; j++) {
      var ch = head.charAt(j);
      if (str) {
        if (es) es = false;
        else if (ch === '\\') es = true;
        else if (ch === '"') str = false;
        continue;
      }
      if (ch === '"') { str = true; continue; }
      if (ch === '{') st.push('}');
      else if (ch === '[') st.push(']');
      else if (ch === '}' || ch === ']') st.pop();
    }
    head = head.replace(/[\s,]+$/, '');
    // 去掉尾部悬空的 "key":
    head = head.replace(/,?\s*"[^"\\]*(?:\\.[^"\\]*)*"\s*:\s*$/, '');
    head = head.replace(/[\s,:]+$/, '');
    for (var k = st.length - 1; k >= 0; k--) head += st[k];
    try {
      var obj = JSON.parse(head);
      return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : null;
    } catch (e) { return null; }
  }


  // 原生外壳把结果回调到这里。
  window.__aiResult = function (id, payload) {
    var waiter = aiWait[id];
    if (!waiter) return;
    delete aiWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve({ content: String(obj.content || ''), usage: obj.usage || null,
        finish: String(obj.finish || ''), reasoning: String(obj.reasoning || '') });
      else if (obj && obj.truncated) {
        var te = new Error(obj.error || '输出被长度限制截断');
        te.truncated = true;
        waiter.reject(te);
      }
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('请求结果看不懂'));
    }
  };

  // 有道公开词典(免 Key):一次点击一个请求,只拿词性 + 中文释义。
  window.__dictResult = function (id, payload) {
    var waiter = dictWait[id];
    if (!waiter) return;
    delete dictWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve(String(obj.content || ''));
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('请求结果看不懂'));
    }
  };

  function youdaoDict(word) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.dictWord !== 'function') {
        reject(new Error('当前环境不能调用联网词典'));
        return;
      }
      var id = 'dw' + (++dictSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!dictWait[id]) return;
        delete dictWait[id];
        reject(new Error('联网词典请求超时'));
      }, 20000);
      dictWait[id] = {
        resolve: function (text) { clearTimeout(timer); resolve(text); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.dictWord(id, String(word || '')); }
      catch (e) {
        clearTimeout(timer);
        delete dictWait[id];
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (raw) {
      var obj;
      try { obj = JSON.parse(raw); }
      catch (e) { throw new Error('词典返回的内容看不懂'); }
      var arr = obj && obj.trs, trs = [];
      for (var i = 0; arr && i < arr.length; i++) {
        var tran = cleanText((arr[i] || {}).tran);
        if (!tran) continue;
        trs.push({ pos: cleanText(arr[i].pos), tran: tran });
      }
      if (!trs.length) throw new Error('词典没给出释义');
      return { phon: cleanPhon(obj.phon), trs: trs };
    });
  }

  /* ---------------- 检查更新 ---------------- */
  // 版本号比较:1.5.10 > 1.5.9。缺位当 0 处理。
  function verCmp(a, b) {
    var x = String(a || '0').split('.'), y = String(b || '0').split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var m = parseInt(x[i], 10), n = parseInt(y[i], 10);
      m = isNaN(m) ? 0 : m; n = isNaN(n) ? 0 : n;
      if (m !== n) return m > n ? 1 : -1;
    }
    return 0;
  }

  window.__updateResult = function (id, payload) {
    var waiter = upWait[id];
    if (!waiter) return;
    delete upWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve(obj);
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('检查结果异常，请稍后重试'));
    }
  };

  // 更新通道:stable / beta。只认这两个值,存档里写坏了也当正式版。
  function updateChannel() {
    return S && S.settings && S.settings.update_channel === 'beta' ? 'beta' : 'stable';
  }

  // 原生壳读 GitHub Release;接口不通时原生会退到重定向地址取 tag,再退到镜像。
  // 通道一起传下去:正式版走 releases/latest,测试版走 releases 列表挑最大的预发布与正式版中较高者。
  function checkUpdate(forceCh) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.checkUpdate !== 'function') {
        reject(new Error('请在安装版 App 中检查更新'));
        return;
      }
      var channel = forceCh || updateChannel();
      var id = 'up' + (++upSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!upWait[id]) return;
        delete upWait[id];
        reject(new Error('检查更新超时'));
      }, 15000);
      upWait[id] = {
        resolve: function (o) { clearTimeout(timer); if (o) o.ch = updateChannel(); resolve(o); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.checkUpdate(id, channel); }
      catch (e) {
        clearTimeout(timer);
        delete upWait[id];
        reject(new Error('无法连接网络组件'));
      }
    });
  }

  // 只更新内存里的最新版;下载按钮直接吃这份缓存。
  // ch 记下这份结果是哪条通道查出来的,换通道后旧缓存一律不用。
  function rememberRelease(rel) {
    latestRel = { version: rel.version, url: rel.url || '', notes: rel.notes || '',
                  sha: rel.sha || '', size: +rel.size || 0,
                  pre: rel.pre === true, ch: rel.ch || '' };
  }

  // 检查成功后的公共收尾:记时间、存缓存。返回去掉 v 的版本号。
  function applyRelease(rel) {
    var version = String(rel && rel.version || '').replace(/^v/i, '');
    if (!version) return '';
    S.settings.update_last = Date.now();
    saveNow();
    rememberRelease({ version: version, url: rel.url, notes: rel.notes,
                      sha: rel.sha, size: rel.size, pre: rel.pre, ch: rel.ch });
    return version;
  }

  // 手动检查:有新版弹层,没新版提示;失败给一行提示。
  function runUpdateCheck() {
    if (upBusy) return;
    upBusy = true;
    setUpdateBusy(true);
    checkUpdate().then(function (rel) {
      var version = applyRelease(rel);
      upBusy = false;
      if (!version) {
        notify('未获取到版本号，请稍后重试');
      } else if (verCmp(version, APP_VERSION) > 0) {
        updateSheet(version);
      } else if (verCmp(version, APP_VERSION) < 0) {
        notify('远程版本 v' + version + ' 低于当前版本，不提供降级');
      } else {
        notify('已是最新版本 ' + APP_VERSION);
      }
      if (current === 'set-update') renderUpdate();
    }).catch(function (e) {
      upBusy = false;
      notify(String(e && e.message || e).indexOf('安装版 App') >= 0
        ? '请在安装版 App 中检查更新' : '检查失败,请检查网络后重试');
      if (current === 'set-update') renderUpdate();
    });
  }

  // 启动后的静默检查:不弹 toast,失败不出声,更新时间只记成功。
  // 测试版通道只查正式版:正式版高于当前测试版时照样提示,不因新的预发布打扰。
  function autoUpdateCheck() {
    if (upAutoDone || !S) return;
    upAutoDone = true;
    var ch = updateChannel();
    var freq = String(S.settings.update_freq || 'launch');
    if (freq === 'never') return;
    if (freq !== 'launch') {
      var due = Date.now() - (+S.settings.update_last || 0) >= (+freq) * 86400000;
      if (!due) return;
    }
    if (upBusy) return;
    var bannerBefore = updateBannerHTML();
    checkUpdate(ch === 'beta' ? 'stable' : null).then(function (rel) {
      if (ch === 'beta') {
        var v0 = rel ? String(rel.version || '').replace(/^v/i, '') : '';
        // 只认高于当前测试版的正式版;预发布和更低的正式版都不打扰、也不缓存。
        if (!v0 || rel.pre === true || verCmp(v0, APP_VERSION) <= 0) return;
      }
      var version = applyRelease(rel);
      if (!version || !rel.url) return;
      // 首页已经画完了才补提示条;不在别的页面打扰,提示条由下次回首页时自然带出。
      if (!bannerBefore && updateBannerHTML() && current === 'read' && !readerStem) renderRead();
      // 当前页直接弹更新框:压在最顶层,但别盖掉已经打开的面板。
      if (verCmp(version, APP_VERSION) > 0
          && S.settings.update_skip !== version
          && !upPopupSeen
          && $('#sheet').classList.contains('hidden')) {
        upPopupSeen = true;
        updateSheet(version);
      }
    }).catch(function () { /* 静默 */ });
  }

  function updateSheet(version) {
    var notes = cleanText(latestRel && latestRel.notes || '').slice(0, 300);
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">发现新版本 v' + esc(version) + '</div>'
      + '<div class="confirm-text">当前 ' + esc(APP_VERSION) + '</div>'
      + (notes ? '<div class="about-row"><p>' + esc(notes) + '</p></div>' : '')
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-sheet-act="update-later">稍后</button>'
      + '<button class="btn primary" data-sheet-act="update-download">下载安装</button>'
      + '</div>');
    $('#sheet').classList.add('sheet-top');
    $('#backdrop').classList.add('sheet-top');
  }

  // 点下载(官方/镜像):有缓存直接下;没缓存先静默查一次。
  // 同版本也放行 —— 重装、换机都要能下;失败只提示,不开浏览器。
  function downloadLatestPage(mirrorIdx) {
    if (upBusy) return;
    var ch = updateChannel();
    var rel = latestRel;
    // 缓存必须来自同一条通道:换了通道就重新查,别把正式版的包当测试版装。
    if (rel && rel.url && rel.ch === ch) {
      if (verCmp(rel.version, APP_VERSION) < 0) {
        notify('远程版本 v' + rel.version + ' 低于当前版本，不提供降级');
        return;
      }
      startApkDownload(rel.url);
      return;
    }
    upBusy = true;
    setUpdateBusy(true);
    checkUpdate().then(function (r) {
      var version = String(r && r.version || '').replace(/^v/i, '');
      if (version) {
        S.settings.update_last = Date.now();
        saveNow();
        rememberRelease({ version: version, url: r.url, notes: r.notes,
                          sha: r.sha, size: r.size, pre: r.pre, ch: r.ch });
      }
      upBusy = false;
      if (version && verCmp(version, APP_VERSION) < 0) {
        notify('远程版本 v' + version + ' 低于当前版本，不提供降级');
        if (current === 'set-update') renderUpdate();
        return;
      }
      if (!r.url) {
        notify('检查失败,暂时拿不到下载地址,请稍后重试');
        if (current === 'set-update') renderUpdate();
        return;
      }
      if (current === 'set-update') renderUpdate();
      startApkDownload(r.url);
    }).catch(function () {
      upBusy = false;
      notify('检查失败,暂时拿不到下载地址,请稍后重试');
      if (current === 'set-update') renderUpdate();
    });
  }

  function openGH(url) {
    if (window.Android && typeof window.Android.openUrl === 'function') {
      window.Android.openUrl(url);
    } else if (window.open) {
      window.open(url, '_blank');
    }
  }

  // 只改「检查新版本」按钮的文案,不整页重绘(重绘会丢滚动位置)。
  function setUpdateBusy(busy) {
    var btn = document.querySelector('[data-act="update-check"]');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? '检查中…' : '检查';
  }

  /* ---------------- 镜像源：列表、同步、取用 ---------------- */

  function mirrorName(prefix) {
    return String(prefix).replace(/^https:\/\//i, '').replace(/\/+$/, '');
  }

  // 当前生效的前缀数组，交给原生做测速选源。
  function mirrorPrefixes() {
    var out = [];
    for (var i = 0; i < GH_MIRRORS.length; i++) {
      if (GH_MIRRORS[i] && GH_MIRRORS[i].prefix) out.push(GH_MIRRORS[i].prefix);
    }
    return out;
  }

  function mirrorsJson() { return JSON.stringify(mirrorPrefixes()); }

  // 把一份清单洗成 [{name,prefix}]；洗不出东西就返回 false，保持原样。
  // 同步是「合并」不是「替换」：远端测过的排前面，内置的只要没重名就留着，
  // 免得远端某个时间点测漏了几条，用户反而候选变少。
  function applyMirrorList(list, updated) {
    var clean = [];
    var seen = {};
    for (var i = 0; i < list.length && clean.length < 16; i++) {
      var item = list[i];
      var prefix = '';
      if (typeof item === 'string') prefix = item;
      else if (item && item.prefix) prefix = String(item.prefix);
      prefix = prefix.replace(/^\s+|\s+$/g, '');
      if (!/^https:\/\//i.test(prefix)) continue;
      if (prefix.charAt(prefix.length - 1) !== '/') prefix += '/';
      if (seen[prefix]) continue;
      seen[prefix] = 1;
      clean.push({ name: mirrorName(prefix), prefix: prefix });
    }
    if (!clean.length) return false;
    for (var k = 0; k < DEFAULT_MIRRORS.length && clean.length < 16; k++) {
      var def = DEFAULT_MIRRORS[k];
      if (seen[def.prefix]) continue;
      seen[def.prefix] = 1;
      clean.push({ name: def.name, prefix: def.prefix });
    }
    S.mirrors = { list: clean, updated: updated || '' };
    GH_MIRRORS = clean;
    saveNow();
    return true;
  }

  function resetMirrors() {
    S.mirrors = null;
    GH_MIRRORS = DEFAULT_MIRRORS.slice();
    saveNow();
  }

  // 启动时把上次同步到的清单装上；坏了就静默回落到内置那份。
  function applySavedMirrors() {
    var saved = S && S.mirrors;
    if (!saved || !saved.list || !saved.list.length) {
      GH_MIRRORS = DEFAULT_MIRRORS.slice();
      return;
    }
    var clean = [];
    for (var i = 0; i < saved.list.length && clean.length < 16; i++) {
      var item = saved.list[i];
      var prefix = item && item.prefix ? String(item.prefix) : '';
      if (!/^https:\/\//i.test(prefix)) continue;
      if (prefix.charAt(prefix.length - 1) !== '/') prefix += '/';
      clean.push({ name: mirrorName(prefix), prefix: prefix });
    }
    GH_MIRRORS = clean.length ? clean : DEFAULT_MIRRORS.slice();
  }

  function syncMirrors() {
    if (!window.Android || typeof window.Android.syncMirrors !== 'function') {
      notify('请在安装版 App 中同步');
      return;
    }
    mirrorSync = { state: 'busy', text: '正在同步…' };
    paintMirrorSync();
    window.Android.syncMirrors(mirrorsJson());
  }

  // 原生回报同步结果：json 是远端清单原文，error 非空表示没拉到。
  window.__mirrorSync = function (json, error) {
    var msg = String(error || '');
    if (msg) {
      mirrorSync = { state: 'fail', text: '同步失败：' + msg };
      paintMirrorSync();
      return;
    }
    var data = null;
    try { data = JSON.parse(json); } catch (e) { data = null; }
    var list = data ? (data.mirrors || data.list) : null;
    if (!list || !list.length) {
      mirrorSync = { state: 'fail', text: '同步失败：清单是空的' };
      paintMirrorSync();
      return;
    }
    var ok = applyMirrorList(list, data.updated || '');
    mirrorSync = ok
      ? { state: 'ok', text: '已更新，现在有 ' + GH_MIRRORS.length + ' 个源' }
      : { state: 'fail', text: '同步失败：清单格式不对' };
    if (ok) mirrorCheck = { state: 'ok', at: Date.now() };
    if (ok && current === 'set-update') notify('下载源已更新：' + GH_MIRRORS.length + ' 个源');
    if (current === 'set-mirror') renderMirrorSettings();
    else if (current === 'set-update') renderUpdate();
    else paintMirrorSync();
  };

  /* 远端镜像清单是否比本地生效的这份新。只查不用：真正替换要用户点「同步」。 */
  function localMirrorsUpdated() {
    return (S.mirrors && S.mirrors.updated) || MIRRORS_BUILT_AT;
  }

  function checkMirrorsStale(force) {
    if (!window.Android || typeof window.Android.checkMirrors !== 'function') return;
    if (!force && mirrorCheck.at && Date.now() - mirrorCheck.at < 5 * 60 * 1000) return;
    mirrorCheck = { state: 'checking', at: Date.now() };
    window.Android.checkMirrors(mirrorsJson());
  }

  window.__mirrorCheck = function (json, error) {
    if (error) { mirrorCheck = { state: 'fail', at: Date.now() }; return; }
    var data = null;
    try { data = JSON.parse(json); } catch (e) { data = null; }
    var remote = data && data.updated ? String(data.updated) : '';
    var stale = !!remote && remote > localMirrorsUpdated();
    var was = mirrorCheck.state;
    mirrorCheck = { state: stale ? 'stale' : 'ok', at: Date.now() };
    if (stale !== (was === 'stale') && current === 'set-update') renderUpdateIfHere();
  };

  function paintMirrorSync() {
    var box = $('#mirrorSyncLine');
    if (!box) return;
    if (!mirrorSync || !mirrorSync.text) {
      box.setAttribute('hidden', '');
      box.textContent = '';
      return;
    }
    box.removeAttribute('hidden');
    box.className = 'apk-state' + (mirrorSync.state === 'fail' ? ' warn' : '');
    box.textContent = mirrorSync.text;
  }

  /* ---------------- 应用内下载 ---------------- */

  function startApkDownload(url) {
    var version = String((latestRel && latestRel.version) || '').replace(/^v/i, '');
    var name = 'IdleRead' + (version ? '-' + version : '') + '.apk';
    if (window.Android && typeof window.Android.downloadApk === 'function') {
      apkState = { state: 'downloading', text: '正在测速选源', pct: 0 };
      paintApkState();
      // 哈希一起交给原生:下完立刻比对,不用页面再算一遍。
      // 镜像列表也一起给：原生会逐条测速，挑最快的几条一起下。
      window.Android.downloadApk(url, name, updateHash(), mirrorsJson());
    } else {
      notify('请在安装版 App 中操作');
      var m = GH_MIRRORS[0];
      openGH(m ? m.prefix + url : url);
    }
  }

  function pauseApkDownload() {
    if (!window.Android || typeof window.Android.pauseApkDownload !== 'function') return;
    window.Android.pauseApkDownload();
  }

  function resumeApkDownload() {
    if (!window.Android || typeof window.Android.resumeApkDownload !== 'function') return;
    window.Android.resumeApkDownload();
  }

  // 原生桥回报下载进度:只动进度条和百分比,不重绘整页。
  window.__apkProgress = function (done, total) {
    var d = +done || 0, t = +total || 0;
    var pct = t > 0 ? Math.min(99, Math.round(d / t * 100)) : 0;
    apkState = { state: 'downloading', pct: pct,
                 text: t > 0 ? '正在下载 ' + pct + '%' : '正在下载…' };
    paintApkState();
  };

  // 原生桥回报校验/安装结果。
  window.__apkResult = function (state, text) {
    var prev = apkState || {};
    var name = String(state || '');
    apkState = { state: name, text: String(text || ''),
                 pct: name === 'ok' || name === 'installing' ? 100 : (prev.pct || 0) };
    if (name === 'badhash' || name === 'fail') notify(apkState.text || '下载没成功');
    paintApkState();
    if (name === 'ok') installReadySheet();
  };

  // 校验通过后的落点:底部弹「安装包已就绪」。不弹系统通知,也不 toast。
  // 当时有别的面板开着就先记下,等那面板关了再补弹(closeSheet 里接)。
  var pendingInstallSheet = false;
  function installReadySheet() {
    if (!$('#sheet').classList.contains('hidden')) {
      pendingInstallSheet = true;
      return;
    }
    pendingInstallSheet = false;
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">安装包已就绪</div>'
      + '<div class="confirm-text">SHA-256 校验通过，可以安装。</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-sheet-act="install-later">稍后</button>'
      + '<button class="btn primary" data-sheet-act="install-now">立即安装</button>'
      + '</div>');
    $('#sheet').classList.add('sheet-top');
    $('#backdrop').classList.add('sheet-top');
  }

  // 状态配色:通过/正在安装走绿,校验失败/缺权限走红,其余中性。
  var APK_TONE = { ok: 'ok', installing: 'ok', badhash: 'warn',
                   fail: 'warn', permission: 'warn' };

  // 进度条 + 状态行 + 暂停/安装按钮常驻渲染(空则 hidden),点下载后只原地改,不重绘整页。
  function apkStateHTML() {
    var has = !!(apkState && apkState.text);
    var tone = has ? (APK_TONE[apkState.state] || '') : '';
    var pct = apkPercent();
    var st = has ? apkState.state : '';
    var ready = st === 'ok';
    var downloading = st === 'downloading';
    var paused = st === 'paused';
    return '<div class="apk-panel" id="apkPanel"' + (has ? '' : ' hidden') + '>'
      + '<div class="apk-bar' + (tone ? ' ' + tone : '') + '" id="apkBar">'
      + '<i id="apkBarFill" style="width:' + pct + '%"></i></div>'
      + '<div class="apk-line">'
      + '<span class="apk-state' + (tone ? ' ' + tone : '') + '" id="apkState">'
      + (has ? esc(apkState.text) : '') + '</span>'
      + '<button class="btn small soft" id="apkPauseBtn" data-act="apk-pause"'
      + (downloading ? '' : ' hidden') + '>暂停</button>'
      + '<button class="btn small primary" id="apkResumeBtn" data-act="apk-resume"'
      + (paused ? '' : ' hidden') + '>继续</button>'
      + '<button class="btn small primary" id="apkInstallBtn" data-act="apk-install"'
      + (ready ? '' : ' hidden') + '>安装</button>'
      + '</div>'
      + '<div class="apk-tip" id="apkTip"' + (downloading || paused ? '' : ' hidden') + '>'
      + (paused ? '已暂停，已下载部分会保留，点「继续」可续传'
                : '下载期间请勿退出 App；切到后台或熄屏可能导致中断')
      + '</div></div>';
  }

  function apkPercent() {
    if (!apkState) return 0;
    if (apkState.state === 'ok' || apkState.state === 'installing') return 100;
    return Math.max(0, Math.min(100, +apkState.pct || 0));
  }

  function paintApkState() {
    var panel = $('#apkPanel');
    if (!panel || !apkState) return;
    var has = !!apkState.text;
    if (has) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');

    var st = apkState.state;
    var tone = APK_TONE[st] || '';
    var text = $('#apkState');
    if (text) {
      text.className = 'apk-state' + (tone ? ' ' + tone : '');
      text.textContent = apkState.text || '';
    }
    var bar = $('#apkBar');
    if (bar) bar.className = 'apk-bar' + (tone ? ' ' + tone : '');
    var fill = $('#apkBarFill');
    if (fill) fill.style.width = apkPercent() + '%';

    var install = $('#apkInstallBtn');
    if (install) {
      if (st === 'ok') install.removeAttribute('hidden');
      else install.setAttribute('hidden', '');
    }
    var pause = $('#apkPauseBtn');
    if (pause) {
      if (st === 'downloading') pause.removeAttribute('hidden');
      else pause.setAttribute('hidden', '');
    }
    var resume = $('#apkResumeBtn');
    if (resume) {
      if (st === 'paused') resume.removeAttribute('hidden');
      else resume.setAttribute('hidden', '');
    }
    var tip = $('#apkTip');
    if (tip) {
      var showTip = st === 'downloading' || st === 'paused';
      if (showTip) tip.removeAttribute('hidden');
      else tip.setAttribute('hidden', '');
      tip.textContent = st === 'paused'
        ? '已暂停，已下载部分会保留，点「继续」可续传'
        : '下载期间请勿退出 App；切到后台或熄屏可能导致中断';
    }
  }

  // 首页顶部的新版本提示条:检查到新版且没被 × 掉才显示。
  function updateBannerHTML() {
    var r = latestRel;
    if (!r || !r.version || verCmp(r.version, APP_VERSION) <= 0
        || S.settings.update_skip === r.version) return '';
    return '<div class="up-banner">发现新版本 ' + esc(r.version)
      + '<span class="grow"></span>'
      + '<button class="btn small soft" data-act="update-view">查看</button>'
      + '<button class="up-close" data-act="update-banner-close" aria-label="忽略">×</button>'
      + '</div>';
  }

  window.__bingResult = function (id, payload) {
    var waiter = bingWait[id];
    if (!waiter) return;
    delete bingWait[id];
    var obj;
    try { obj = typeof payload === 'string' ? JSON.parse(payload) : payload; }
    catch (e) { waiter.reject(new Error('请求结果看不懂')); return; }
    waiter.resolve(obj || { ok: false, error: '请求失败' });
  };

  function bingTranslate(text) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.bingTranslate !== 'function') {
        reject(new Error('当前环境不能调用免费翻译'));
        return;
      }
      var id = 'bing' + (++bingSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!bingWait[id]) return;
        delete bingWait[id];
        reject(new Error('免费翻译请求超时'));
      }, 70000);
      bingWait[id] = {
        resolve: function (obj) { clearTimeout(timer); resolve(obj); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.bingTranslate(id, String(text || '')); }
      catch (e) {
        delete bingWait[id];
        clearTimeout(timer);
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (obj) {
      if (!obj || !obj.ok) {
        var msg = (obj && obj.error) || '请求失败';
        var err = new Error(msg);
        if (/429|403|太频繁|人机验证/.test(msg)) err.fatal = true;
        throw err;
      }
      var zh = cleanText(String(obj.content || ''));
      if (!zh) throw new Error('译文是空的');
      return zh;
    });
  }

  function translateChunkBing(paras, index, total) {
    var out = [], items = [];
    for (var i = 0; i < paras.length; i++) {
      out[i] = '';
      if (String(paras[i] || '').trim()) items.push({ i: i, text: String(paras[i]) });
    }
    if (!items.length) return Promise.resolve(out);
    function one(it, k, retry) {
      setBusyText('第 ' + (index + 1) + '/' + total + ' 块 · '
        + (items.length > 1 ? (k + 1) + '/' + items.length + ' · ' : '')
        + (retry ? '重试…' : '翻译中…'));
      return bingTranslate(it.text).catch(function (err) {
        if (err && err.fatal) throw err;
        if (!retry) return one(it, k, 1);
        throw err;
      });
    }
    var chain = Promise.resolve();
    items.forEach(function (it, k) {
      chain = chain.then(function () { return one(it, k, 0); })
        .then(function (zh) {
          out[it.i] = zh;
          if (k < items.length - 1) {
            return new Promise(function (resolve) { setTimeout(resolve, 300); });
          }
        });
    });
    return chain.then(function () { return out; });
  }

  function parseJsonArray(text, n) {
    var t = String(text || '').trim();
    t = t.replace(/^\s*```[a-zA-Z]*\s*/, '').replace(/\s*```\s*$/, '');
    var lo = t.indexOf('['), hi = t.lastIndexOf(']');
    if (lo < 0 || hi <= lo) return null;
    try {
      var arr = JSON.parse(t.slice(lo, hi + 1));
      if (!Array.isArray(arr) || arr.length !== n) return null;
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var x = arr[i];
        if (x && typeof x === 'object') x = x.zh || x.chinese || x.translation || '';
        var zh = typeof x === 'string' ? cleanText(x) : '';
        if (!zh) return null;
        out.push(zh);
      }
      return out;
    } catch (e) { return null; }
  }

