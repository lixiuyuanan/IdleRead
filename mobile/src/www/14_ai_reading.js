  /* ---------------- AI 英语阅读文章 ---------------- */
  // 规则常量:权重、重复递减、生词密度、长度容差、特殊词权重,集中在这里,后续可调。
  var AR_WEIGHT = { unlearned: 1.0, learning: 0.7, reviewing: 0.5, mastered: 0.2 };
  var AR_DECAY = [1.0, 0.5, 0.2];
  var AR_DENSITY = {
    low: { label: '低', min: 2, max: 4 },
    standard: { label: '标准', min: 4, max: 7 },
    high: { label: '高', min: 7, max: 10 }
  };
  var AR_LEN = {
    short: { label: '短篇', min: 300, max: 400, tol: 0.10, maxTokens: 3000 },
    medium: { label: '中篇', min: 500, max: 700, tol: 0.10, maxTokens: 4800 },
    long: { label: '长篇', min: 800, max: 1200, tol: 0.10, maxTokens: 8000 }
  };
  var AR_SPECIAL_W = { proper: 0.5, abbr: 0.2, phrase: 0.5, term: 1.0 };
  var AR_STRATEGIES = {
    balanced: { label: '均衡阅读', coverage: 0.6, rule: '兼顾目标词覆盖、文章自然度和阅读体验；覆盖率目标中等（≥60% 适合词），生词率守档位，不强行使用不自然词。' },
    vocab: { label: '词汇强化', coverage: 0.75, rule: '优先使用当天目标词；覆盖率目标高（≥75%），允许重点词在不同语境合理重复 2–3 次（按递减权重），仍不许硬塞。' },
    challenge: { label: '阅读挑战', coverage: 0.55, rule: '在可理解基础上增加陌生词、复杂表达与句式；生词率可取档位上限，可引入额外陌生词，但不得超出档位上限和用户难度。' },
    easy: { label: '轻松阅读', coverage: 0.4, rule: '流畅、有趣、易理解；允许舍弃难融入的目标词；覆盖率目标较低（≥40%），句子更短，陌生词更少。' },
    deep: { label: '深度理解', coverage: 0.6, rule: '重点展示目标词的不同释义、词性与语境；优先展示 learnedSense，可在合适处展示其他常见义项；同一词可重复以对比语境；不得忽略目标释义。' }
  };
  var AR_TYPES = { auto: '自动推荐', story: '故事', science: '科普', history: '历史', biography: '人物传记', argument: '议论文' };
  var AR_DIFFICULTY = { easy: '简单', moderate: '适中', challenge: '挑战' };
  var AR_ABBR = {};
  ('ai un gdp dna rna cpu gpu ceo cfo cto usa uk eu unesco who wto nato ok tv pc app pdf url http https '
    + 'id iq eq mph km kg lb oz etc vs eg ie mr mrs ms dr prof st jr sr no fig jan feb mar apr jun jul aug sep sept oct nov dec')
    .split(/\s+/).forEach(function (w) { if (w) AR_ABBR[w] = 1; });
  var AR_POS_LABEL = { n: 'n.', v: 'v.', a: 'a.', adv: 'adv.', prep: 'prep.', pron: 'pron.',
    num: 'num.', conj: 'conj.', int: 'int.', art: 'art.', aux: 'aux.', abbr: 'abbr.', phr: 'phr.',
    pref: 'pref.', suff: 'suff.', pl: 'pl.' };
  var AR = {
    phase: 'idle', runId: 0, cancelled: false, abort: null,
    dayKey: '', dayData: null, words: [], counts: null,
    targets: null, groups: null, groupMeta: null, groupSource: '', sel: null, emptyHint: '', seriesPartial: null, refreshing: false, minimized: false,
    analysis: null, plan: null, userParams: null, budget: null,
    article: null, software: null, aiReport: null, patchInfo: null,
    draft: null, error: '', progress: '', calls: 0, logs: [],
    savedBook: null, autoSaved: false, keepAlive: false,
    cache: {}, cacheLoaded: false, cacheLoading: null,
    markMode: {}, historyOpen: false, sheetOpen: false
  };
  var AR_PROMPT_VERSION = 'ar-1.4';
  var AR_CACHE_MAX = 50;
  var AR_CACHE_DAYS = 30;
  // 选词与分组:每篇固定最多 24 词、最多 4 篇(96 词),避免一次生成六七篇拖慢速度。
  var AR_SELECT_DEFAULT = 24;
  var AR_GROUP_MAX = 24;
  var AR_MAX_GROUPS = 4;
  var AR_MAX_WORDS = AR_GROUP_MAX * AR_MAX_GROUPS;
  var AR_ANALYZE_BATCH = 48;
  // 并发度:同时最多发 AR_CONCURRENCY 个 AI 请求(分析与分组并行、多篇并发生成),原生侧线程池同宽。
  var AR_CONCURRENCY = 4;

  function arClone(o) {
    if (o == null) return o;
    try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
  }
  function arHash(str) {
    var s = String(str || ''), h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function arFmtPct(v, digits) {
    var n = +v || 0;
    var d = digits === undefined ? 1 : digits;
    return (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)) + '%';
  }
  function arPad(n) { return n < 10 ? '0' + n : String(n); }
  // 通知原生壳保持前台运行:生成期间启动前台保活服务,结束/取消/出错时关闭。
  function arKeepAlive(on, text) {
    var want = !!on;
    AR.keepAlive = want;
    sysKeepAlive(want, text);
  }
  function arKeepAliveText(text) {
    if (!AR.keepAlive) return;
    sysKeepAlive(true, text);
  }
  function arPhaseActive() {
    return AR.phase === 'fetch' || AR.phase === 'analyze' || AR.phase === 'plan'
      || AR.phase === 'generate' || AR.phase === 'check' || AR.phase === 'review' || AR.phase === 'patch';
  }
  // 加载界面点「后台运行」:收起面板继续阅读,浮条可随时点回进度。
  function arMinimizeProgress() {
    if (!arPhaseActive()) return;
    AR.minimized = true;
    closeSheet();
    showBgPill('gen', 'AI 生成中 · 查看', function () { arShowProgressSheet(); });
  }
  function arShowProgressSheet() {
    if (!arPhaseActive() && AR.phase !== 'wait') return;
    AR.minimized = false;
    hideBgPill('gen');
    showSheet(arProgressHTML(AR.progress || '正在生成阅读文章…'));
  }
  // 有限并发的任务池:结果按输入顺序返回;任一任务失败立即 reject。
  function arMapPool(items, limit, worker, runId) {
    return new Promise(function (resolve, reject) {
      var n = (items || []).length;
      var results = new Array(n);
      var next = 0, active = 0, done = 0, stopped = false;
      if (!n) { resolve(results); return; }
      function fail(err) {
        if (stopped) return;
        stopped = true;
        reject(err);
      }
      function launch() {
        if (stopped) return;
        if (runId !== undefined && arIsAborted(runId)) { fail(arAbortError()); return; }
        while (active < limit && next < n) {
          (function (idx) {
            active++;
            Promise.resolve().then(function () {
              if (runId !== undefined && arIsAborted(runId)) throw arAbortError();
              return worker(items[idx], idx);
            }).then(function (v) {
              active--;
              if (stopped) return;
              results[idx] = v;
              done++;
              if (done === n) { stopped = true; resolve(results); return; }
              launch();
            }, function (err) {
              active--;
              fail(err);
            });
          })(next++);
        }
      }
      launch();
    });
  }

  /* ---------------- 北京时间 ---------------- */
  // 墨墨所有日期是 UTC ISO,按北京时间(UTC+8)零点存储;换算不依赖设备时区。
  function arBjDate(iso) {
    if (!iso) return '';
    var ms = Date.parse(String(iso));
    if (!isFinite(ms)) return '';
    var d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + arPad(d.getUTCMonth() + 1) + '-' + arPad(d.getUTCDate());
  }
  function arBjDayStart(dayKey) { return String(dayKey || todayKey()) + 'T00:00:00+08:00'; }
  function arBjDayEnd(dayKey) { return String(dayKey || todayKey()) + 'T23:59:59+08:00'; }

  /* ---------------- 生成缓存(gencache) ---------------- */
  function arCacheLoad() {
    if (AR.cacheLoaded) return Promise.resolve(AR.cache);
    if (AR.cacheLoading) return AR.cacheLoading;
    AR.cacheLoading = idbAll('gencache').then(function (rows) {
      (rows || []).forEach(function (r) {
        if (r && r.k) AR.cache[r.k] = { data: r.data, fetchedAt: +r.fetchedAt || 0 };
      });
      AR.cacheLoaded = true;
      AR.cacheLoading = null;
      return AR.cache;
    }).catch(function () {
      AR.cacheLoaded = true;
      AR.cacheLoading = null;
      return AR.cache;
    });
    return AR.cacheLoading;
  }
  function arCacheGet(k) {
    return arCacheLoad().then(function () {
      var hit = AR.cache[k];
      return hit ? arClone(hit.data) : null;
    });
  }
  function arCachePut(k, data) {
    var rec = { k: k, data: arClone(data), fetchedAt: Date.now() };
    AR.cache[k] = { data: rec.data, fetchedAt: rec.fetchedAt };
    return idbPut('gencache', rec).catch(function () {}).then(function () {
      return arCacheClean();
    });
  }
  function arCacheDel(k) {
    delete AR.cache[k];
    return idbDel('gencache', k).catch(function () {});
  }
  function arCacheClean() {
    var keys = Object.keys(AR.cache);
    if (keys.length <= AR_CACHE_MAX) {
      var now = Date.now(), removed = false;
      for (var i = 0; i < keys.length; i++) {
        var t = +((AR.cache[keys[i]] || {}).fetchedAt) || 0;
        if (t && now - t > AR_CACHE_DAYS * 86400000) {
          delete AR.cache[keys[i]];
          idbDel('gencache', keys[i]).catch(function () {});
          removed = true;
        }
      }
      return Promise.resolve(removed);
    }
    keys.sort(function (a, b) {
      return (+((AR.cache[a] || {}).fetchedAt) || 0) - (+((AR.cache[b] || {}).fetchedAt) || 0);
    });
    var extra = keys.length - AR_CACHE_MAX, jobs = [];
    for (var j = 0; j < extra; j++) {
      delete AR.cache[keys[j]];
      jobs.push(idbDel('gencache', keys[j]).catch(function () {}));
    }
    return Promise.all(jobs);
  }
  function arCacheClear() {
    return arCacheLoad().then(function () {
      var keys = Object.keys(AR.cache);
      var jobs = keys.map(function (k) { return idbDel('gencache', k).catch(function () {}); });
      return Promise.all(jobs).then(function () {
        AR.cache = {};
        return idbAll('gencache').catch(function () { return []; });
      }).then(function (rows) {
        (rows || []).forEach(function (r) { if (r && r.k) AR.cache[r.k] = { data: r.data, fetchedAt: +r.fetchedAt || 0 }; });
      });
    });
  }

  /* ---------------- 墨墨只读适配层 ---------------- */
  function arNormTags(t) {
    var out = [];
    if (Array.isArray(t)) {
      for (var i = 0; i < t.length; i++) {
        var s = String(t[i] == null ? '' : t[i]).trim();
        if (s && out.indexOf(s) < 0) out.push(s);
      }
    } else if (typeof t === 'string') {
      var parts = t.split(/[,\s]+/);
      for (var j = 0; j < parts.length; j++) {
        var x = parts[j].trim();
        if (x && out.indexOf(x) < 0) out.push(x);
      }
    }
    return out;
  }
  function arMmKey(o) {
    if (o && o.voc_id) return 'id:' + String(o.voc_id);
    return 'sp:' + String((o && (o.voc_spelling || o.word)) || '').toLowerCase();
  }
  // 今日词归一化:get_today_items 为主,query_study_records 本地按北京日期回退。
  function arMmNormalizeToday(dayData, dayKey) {
    var today = dayKey || todayKey();
    var items = (dayData && dayData.todayItems) || [];
    var recs = (dayData && dayData.records) || [];
    var map = {}, order = [], recMap = {};
    for (var r = 0; r < recs.length; r++) {
      var rr = recs[r];
      if (!rr) continue;
      recMap[arMmKey(rr)] = rr;
      if (rr.voc_spelling) recMap['sp:' + String(rr.voc_spelling).toLowerCase()] = rr;
    }
    function ensure(k) {
      if (!map[k]) { map[k] = { key: k, tags: [] }; order.push(k); }
      return map[k];
    }
    var i, it, k, m;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (!it) continue;
      k = arMmKey(it);
      m = ensure(k);
      m.vocId = it.voc_id || m.vocId || '';
      m.word = String(it.voc_spelling || m.word || '').trim();
      m.isNew = it.is_new === true;
      m.isFinished = it.is_finished === true;
      m.order = +it.order || 0;
      if (it.first_response) m.firstResponse = String(it.first_response);
      m.source = m.isFinished ? (m.isNew ? 'today_new' : 'today_review') : 'today_unfinished';
      m.fromTodayItems = true;
    }
    for (i = 0; i < recs.length; i++) {
      var rec = recs[i];
      if (!rec) continue;
      k = arMmKey(rec);
      var lastDate = arBjDate(rec.last_study_date);
      var nextDate = arBjDate(rec.next_study_date);
      var studiedToday = lastDate === today;
      // 只认「今天到期」,next_study_date 早于今天的属于历史逾期积压,不能算今日词。
      var dueToday = !!nextDate && nextDate === today;
      if (!studiedToday && !dueToday) continue;
      if (!map[k] && rec.voc_spelling) {
        var alt = map['sp:' + String(rec.voc_spelling).toLowerCase()];
        if (alt) { k = alt.key; m = alt; }
      }
      if (!map[k]) {
        m = ensure(k);
        m.source = studiedToday ? 'today_review' : 'today_unfinished';
        m.fallback = true;
      } else {
        m = map[k];
        if (studiedToday && m.source === 'today_unfinished') {
          m.source = m.isNew ? 'today_new' : 'today_review';
          m.isFinished = true;
        }
      }
      m.vocId = rec.voc_id || m.vocId || '';
      m.word = String(rec.voc_spelling || m.word || '').trim();
      if (m.lastResponse === undefined) m.lastResponse = String(rec.last_response || '');
      if (m.studyCount === undefined) m.studyCount = Math.max(0, +rec.study_count || 0);
      if (m.tags === undefined || !m.tags.length) m.tags = arNormTags(rec.tags);
      if (!m.addDate) m.addDate = arBjDate(rec.add_date);
      if (!m.firstStudyDate) m.firstStudyDate = arBjDate(rec.first_study_date);
      if (!m.lastStudyDate) m.lastStudyDate = lastDate;
      if (!m.nextStudyDate) m.nextStudyDate = nextDate;
      if (m.isFinished === undefined) m.isFinished = studiedToday;
      if (m.isNew === undefined) m.isNew = false;
      if (dueToday) m.due = true;
      if (m.order === undefined) m.order = 0;
    }
    var list = [];
    for (i = 0; i < order.length; i++) {
      var x = map[order[i]];
      if (!x || !x.word) continue;
      if (!x.tags) x.tags = [];
      if (x.lastResponse === undefined) x.lastResponse = '';
      if (x.studyCount === undefined) x.studyCount = 0;
      if (x.isNew === undefined) x.isNew = false;
      if (x.isFinished === undefined) x.isFinished = false;
      if (!x.source) x.source = x.isNew ? 'today_new' : 'today_review';
      list.push(x);
    }
    list.sort(function (a, b) {
      var oa = +a.order || 9999, ob = +b.order || 9999;
      if (oa !== ob) return oa - ob;
      return a.word.toLowerCase() < b.word.toLowerCase() ? -1 : (a.word.toLowerCase() > b.word.toLowerCase() ? 1 : 0);
    });
    return list;
  }
  function arMmCounts(words) {
    var c = { today_new: 0, today_review: 0, today_unfinished: 0, total: 0 };
    for (var i = 0; i < (words || []).length; i++) {
      var s = words[i].source;
      if (c[s] !== undefined) c[s]++;
      c.total++;
    }
    return c;
  }
  function arWrapReq(p) {
    return p.then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; });
  }
  // 只读获取当天墨墨数据:today_items + study_records + progress(仅展示),按天缓存。
  function arMmGetDay(dayKey, force) {
    dayKey = dayKey || todayKey();
    var ck = 'mm:day:' + dayKey;
    return arCacheLoad().then(function () {
      var hit = AR.cache[ck];
      if (!force && hit && hit.data && hit.data.dayKey === dayKey) {
        var cached = arClone(hit.data);
        cached.cached = true;
        return cached;
      }
      if (!mmBound()) {
        var e = new Error('还没有绑定墨墨 Token，请到「我的 → 设置 → 数据与 API Key」绑定');
        e.auth = true;
        throw e;
      }
      // 已完成(今日真正学过的)与未完成分开取,合并去重;默认可能只返回待复习,不能漏掉今日已学。
      var p1 = arWrapReq(mmRequest('POST', '/memo/study/get_today_items', { is_finished: true, limit: 1000 }));
      var p2 = arWrapReq(mmRequest('POST', '/memo/study/get_today_items', { is_finished: false, limit: 1000 }));
      var p3 = arWrapReq(mmRequest('POST', '/memo/study/query_study_records', { limit: 1000 }));
      var p4 = arWrapReq(mmRequest('POST', '/memo/study/get_study_progress', {}));
      return Promise.all([p1, p2, p3, p4]).then(function (res) {
        var a = res[0], b = res[1], c = res[2], d = res[3];
        if (!a.ok && !b.ok && !c.ok) throw (a.e && a.e.auth) ? a.e : (b.e && b.e.auth ? b.e : (c.e && c.e.auth ? c.e : (a.e || b.e || c.e)));
        var items = [], seen = {};
        function addItems(arr) {
          for (var i = 0; i < (arr || []).length; i++) {
            var it = arr[i];
            if (!it) continue;
            var k = arMmKey(it);
            if (seen[k]) continue;
            seen[k] = 1;
            items.push(it);
          }
        }
        if (a.ok && a.v && Array.isArray(a.v.today_items)) addItems(a.v.today_items);
        if (b.ok && b.v && Array.isArray(b.v.today_items)) addItems(b.v.today_items);
        var recs = c.ok && c.v && Array.isArray(c.v.records) ? c.v.records : [];
        var progress = d.ok && d.v && d.v.progress ? d.v.progress : null;
        var data = {
          dayKey: dayKey, todayItems: items, records: recs, progress: progress,
          fetchedAt: Date.now(), source: 'api',
          todayItemsError: (a.ok || b.ok) ? '' : String((a.e && a.e.message) || a.e || b.e || ''),
          recordsError: c.ok ? '' : String((c.e && c.e.message) || c.e || '')
        };
        return arCachePut(ck, data).then(function () { return arClone(data); });
      });
    });
  }
  // 只取当天归一化后的词表(命中按天缓存)。
  function arMmTodayWords(force) {
    var dayKey = todayKey();
    return arMmGetDay(dayKey, force).then(function (day) {
      var words = arMmNormalizeToday(day, dayKey);
      return { dayKey: dayKey, day: day, words: words, counts: arMmCounts(words) };
    });
  }

  /* ---------------- 词典 / 词汇适配 ---------------- */
  function arPosOfLine(line) {
    var s = String(line || '').trim();
    var m = /^[\(\[【]?([A-Za-z][A-Za-z.()\[\]\/]{0,14}\.)\s+/.exec(s);
    if (m) return posKeyOf(m[1]) || '';
    return posKeyOf(s);
  }
  function arStripPos(line) {
    return String(line || '').trim()
      .replace(/^[\(\[【]?[A-Za-z][A-Za-z.()\[\]\/]{0,14}\.\s+/, '')
      .trim();
  }
  // 把 dict.json 的释义拆成多义项、多词性;词性统一成 n. / v. / a. 这类标签。
  function arParseSenses(head) {
    var out = [];
    var lines = posLines(lookup(head)[1] || '');
    if (!lines.length) {
      var ov = ovLines(head);
      for (var k = 0; k < ov.length; k++) lines.push({ text: ov[k].text, pos: ov[k].pos });
    }
    for (var i = 0; i < lines.length; i++) {
      var line = String(lines[i].text || '').trim();
      if (!line) continue;
      var key = lines[i].pos || arPosOfLine(line);
      var txt = arStripPos(line);
      if (!txt) txt = line;
      out.push({ pos: AR_POS_LABEL[key] || (key ? key + '.' : ''), posKey: key || '', text: txt, index: out.length });
    }
    return out;
  }
  function arConfidenceLabel(c) {
    if (c === 'confirmed') return '已确认';
    if (c === 'inferred') return '推断';
    return '候选释义';
  }
  function arLearnedSense(head, senses, rec, ctxSentence) {
    var pick = senses && senses.length ? senses[0] : null;
    // 有上下文句子时,按句内词性挑一个常见义项作候选(仍标 unknown,不假装知道用户学的义项)。
    if (!rec && pick && ctxSentence && senses.length > 1) {
      var reSave0 = WORD_RE.lastIndex;
      try {
        var gp = guessPos(String(ctxSentence), head);
        if (gp) {
          for (var si = 0; si < senses.length; si++) {
            var pk = senses[si].posKey || '';
            if ((gp === 'v' && (pk === 'v' || pk === 'vt' || pk === 'vi')) ||
                (gp === 'a' && (pk === 'a' || pk === 'adj')) ||
                (gp === 'adv' && (pk === 'adv' || pk === 'ad')) ||
                (gp === 'n' && pk === 'n')) { pick = senses[si]; break; }
          }
        }
      } catch (e) { /* 保持第一条 */ }
      WORD_RE.lastIndex = reSave0;
    }
    if (rec && rec.learnedSense && typeof rec.learnedSense === 'object' && rec.learnedSense.text) {
      var ls = rec.learnedSense;
      return {
        pos: String(ls.pos || ''), text: String(ls.text || ''),
        senseIndex: ls.senseIndex === undefined ? 0 : (+ls.senseIndex || 0),
        confidence: ls.confidence === 'confirmed' ? 'confirmed' : 'inferred',
        evidence: String(ls.evidence || '本地词卡记录')
      };
    }
    if (!pick) {
      return { pos: '', text: '', senseIndex: 0, confidence: 'unknown', evidence: '词典未收录，无法给出候选释义' };
    }
    var conf = 'unknown', evidence = '墨墨 API 不提供义项；取词典常见义项作为候选';
    // 本地笔记/语境里出现某个义项的中文关键词时,保守标为 inferred。
    if (rec) {
      var evidenceText = String(rec.note || '') + ' ' + (Array.isArray(rec.contexts) ? rec.contexts.join(' ') : '');
      if (evidenceText.trim()) {
        for (var i = 0; i < senses.length; i++) {
          var key = String(senses[i].text || '').split(/[，,；;、]/)[0].trim();
          if (key && key.length >= 2 && evidenceText.indexOf(key) >= 0) {
            pick = senses[i];
            conf = 'inferred';
            evidence = '本地笔记/语境里出现过该义项，仅作推断';
            break;
          }
        }
      }
    }
    return {
      pos: pick.pos || '', text: pick.text || '', senseIndex: pick.index || 0,
      confidence: conf, evidence: evidence
    };
  }
  // 熟悉度权重表(保守优先):输入 API 字段 + 本地 S.words 记录。
  function arFamiliarity(raw, localRec, dayKey) {
    raw = raw || {};
    var today = dayKey || todayKey();
    var tags = arNormTags(raw.tags);
    var lr = (raw.lastResponse === undefined || raw.lastResponse === '') ? '' : String(raw.lastResponse);
    var sc = Math.max(0, +raw.studyCount || 0);
    var isNew = raw.isNew === true || raw.source === 'today_new';
    // 「今天学过」只认明确信号:新学标记或本地换算出来的今天学习日期。
    var studiedToday = isNew || (!!raw.lastStudyDate && raw.lastStudyDate === today);
    var sticking = tags.indexOf('STICKING') >= 0;
    var wellFamiliar = tags.indexOf('WELL_FAMILIAR') >= 0;
    var rec = localRec || null;
    var st = rec ? (+rec.st || 0) : 0;
    var hasLocal = !!rec;
    var level = 'unlearned', reason = '墨墨与本地都无学习记录';
    if (rec && st === WELLKNOWN) { level = 'mastered'; reason = '本地已标记掌握'; }
    else if (wellFamiliar) { level = 'mastered'; reason = 'tags 含 WELL_FAMILIAR'; }
    else if (lr === 'FAMILIAR' && sc >= 3 && !sticking) { level = 'mastered'; reason = 'last_response=FAMILIAR 且 study_count≥3 且非 STICKING'; }
    else if (sc >= 2 && (lr === 'FAMILIAR' || lr === 'VAGUE')) { level = 'reviewing'; reason = 'study_count=' + sc + ' 且 last_response=' + lr; }
    else if (hasLocal && !(+rec.no) && (+rec.pass || 0) > 0) { level = 'reviewing'; reason = '本地在复习循环中(pass>0)'; }
    else if (studiedToday && (isNew || !lr || lr === 'STUDY_RESPONSE_UNSPECIFIED')) {
      level = 'learning'; reason = isNew ? '今天新学' : '今天学过且反馈未知';
    }
    else if (hasLocal && (+rec.chk || 0) > 0) { level = 'learning'; reason = '本地查过词但未毕业'; }
    else if (hasLocal && (+rec.n || 0) > 0 && !(+rec.no)) { level = 'learning'; reason = '本地词库有记录'; }
    else if (sc >= 1 && lr === 'STUDY_RESPONSE_UNSPECIFIED') { level = 'learning'; reason = '学习次数≥1 但反馈未知，保守按学习中'; }
    else if (sc >= 1) { level = 'learning'; reason = '有学习记录但信号不足，保守按学习中'; }
    // 冲突时取更保守(更高)权重,且当天刚学过不得视为已掌握。
    function raise(lv, why) {
      var order = { unlearned: 3, learning: 2, reviewing: 1, mastered: 0 };
      if (order[lv] > order[level]) { level = lv; reason = why; }
    }
    if (sticking) raise('learning', 'tags 含 STICKING，顽固词按学习中');
    if (lr === 'FORGET') raise('learning', 'last_response=FORGET，按学习中');
    if (lr === 'VAGUE' && level === 'mastered') raise('reviewing', 'last_response=VAGUE，不得判为已掌握');
    if (studiedToday && level === 'mastered') raise('reviewing', '当天刚学过，不得直接视为已掌握');
    if (isNew) raise('learning', '当天新学，按学习中');
    if (rec && (+rec.no) && level === 'mastered') raise('learning', '本地标记「不会」，不得判为已掌握');
    if (rec && st === IGNORED && level === 'unlearned') raise('mastered', '本地已忽略');
    return { level: level, weight: AR_WEIGHT[level], reason: reason };
  }
  function arWeightTable() {
    return {
      weights: arClone(AR_WEIGHT), decay: AR_DECAY.slice(),
      density: arClone(AR_DENSITY), length: arClone(AR_LEN),
      special: arClone(AR_SPECIAL_W)
    };
  }
  // 特殊词汇分类:proper / abbr / phrase / term / null。AI 标注只作建议,软件规则兜底。
  function arClassifySpecial(word, head, opts) {
    opts = opts || {};
    var w = String(word || '').trim();
    var h = String(head || headOf(w) || '').toLowerCase();
    var hint = opts.hint || '';
    if (!w) return null;
    if (/\s/.test(w)) return 'phrase';
    if (/^[A-Z]{2,}$/.test(w) && AR_ABBR[w.toLowerCase()]) return 'abbr';
    if (/^[A-Z][a-z]+\.$/.test(w)) return 'abbr';
    if (AR_ABBR[w.toLowerCase()] && w.length <= 4 && /^[A-Z]/.test(w)) return 'abbr';
    if (/^(mr|mrs|ms|dr|prof|st|jr|sr|etc|vs)\.?$/i.test(w)) return 'abbr';
    if (isProper(h)) return 'proper';
    if (/^[A-Z][a-z]+$/.test(w) && opts.allowProper !== false) return 'proper';
    if (hint === 'proper' && /^[A-Z]/.test(w)) return 'proper';
    if (hint === 'abbr' && w.length <= 6 && /^[A-Za-z.]+$/.test(w)) return 'abbr';
    if (hint === 'phrase' && /\s/.test(w)) return 'phrase';
    if (hint === 'term' && dictEntry(h)) return 'term';
    if (/(?:ology|itis|osis|ectomy|pathy|metry|scopy|plasty)$/.test(h)) return 'term';
    return null;
  }
  function arBuildWord(raw, opts) {
    opts = opts || {};
    var word = String(raw.word || raw.voc_spelling || '').trim();
    if (!word) return null;
    var head = headOf(word) || word.toLowerCase();
    var entry = dictEntry(head);
    var rec = S.words ? S.words[head] : null;
    var senses = arParseSenses(head);
    var dictMissing = !entry && !senses.length;
    var phonetic = entry ? cleanPhon(entry[0] || '') : '';
    if (!phonetic) {
      var ov = dictOverride(head);
      if (ov && ov.phon) phonetic = cleanPhon(ov.phon);
    }
    var rank = entry ? (+entry[2] || 0) : 0;
    var examTags = entry && entry[3] ? String(entry[3]).split(/\s+/).filter(Boolean) : [];
    var special = arClassifySpecial(word, head, { hint: (opts.aiSpecial && opts.aiSpecial[head]) || raw.aiSpecial || '' });
    var fam = arFamiliarity(raw, rec, opts.dayKey);
    var learned = arLearnedSense(head, senses, rec);
    return {
      word: word,
      head: head,
      vocId: raw.vocId || '',
      source: raw.source || 'local',
      isNew: !!raw.isNew,
      isFinished: !!raw.isFinished,
      due: !!raw.due,
      order: raw.order === undefined ? 0 : (+raw.order || 0),
      firstResponse: raw.firstResponse || '',
      lastResponse: raw.lastResponse || '',
      studyCount: +raw.studyCount || 0,
      tags: arNormTags(raw.tags),
      addDate: raw.addDate || '',
      firstStudyDate: raw.firstStudyDate || '',
      lastStudyDate: raw.lastStudyDate || '',
      nextStudyDate: raw.nextStudyDate || '',
      phonetic: phonetic,
      rank: rank,
      examTags: examTags,
      senses: senses,
      learnedSense: learned,
      familiarity: fam,
      special: special,
      dictMissing: dictMissing
    };
  }
  function arBuildWords(rawList, dayKey) {
    var out = [], seen = {};
    for (var i = 0; i < (rawList || []).length; i++) {
      var w = arBuildWord(rawList[i], { dayKey: dayKey });
      if (!w || seen[w.head]) continue;
      seen[w.head] = 1;
      out.push(w);
    }
    return out;
  }
  // 本地生词本兜底(墨墨今日无记录时可选)。
  function arLocalWords(limit) {
    var rows = activeWords().filter(function (x) {
      var st = +x[1].st || 0;
      return st !== IGNORED && st !== WELLKNOWN;
    });
    rows.sort(function (a, b) {
      var da = parseDay(a[1].due, new Date(0)).getTime(), db = parseDay(b[1].due, new Date(0)).getTime();
      if (da !== db) return da - db;
      return (+b[1].n || 0) - (+a[1].n || 0);
    });
    var out = [], max = Math.max(1, +limit || 30);
    for (var i = 0; i < rows.length && out.length < max; i++) {
      out.push({ word: rows[i][0], source: 'local', isNew: false, isFinished: true,
        order: i + 1, lastResponse: '', studyCount: +rows[i][1].n || 1, tags: [] });
    }
    return out;
  }
  /* ---------------- 选词与自动分组 ---------------- */
  // 选词状态存在 AR.sel:{ picked:{head:1}, seq:[按选中顺序], count, touched, dayKey, useLocal }。
  function arSelEnsure() {
    var words = AR.words || [];
    var valid = {};
    for (var i = 0; i < words.length; i++) valid[words[i].head] = 1;
    if (!AR.sel) AR.sel = { picked: {}, seq: [], count: 0, touched: false, dayKey: AR.dayKey || '', useLocal: !!AR.useLocal };
    var sel = AR.sel;
    var seq = [];
    for (var j = 0; j < (sel.seq || []).length; j++) {
      var h = sel.seq[j];
      if (valid[h] && sel.picked && sel.picked[h] && seq.indexOf(h) < 0) seq.push(h);
    }
    sel.seq = seq;
    if (sel.seq.length > AR_MAX_WORDS) {
      while (sel.seq.length > AR_MAX_WORDS) delete sel.picked[sel.seq.pop()];
    }
    var picked = {};
    for (var k = 0; k < sel.seq.length; k++) picked[sel.seq[k]] = 1;
    sel.picked = picked;
    if (sel.dayKey !== (AR.dayKey || '') || sel.useLocal !== !!AR.useLocal) {
      sel.dayKey = AR.dayKey || '';
      sel.useLocal = !!AR.useLocal;
      sel.touched = false;
      sel.picked = {};
      sel.seq = [];
    }
    if (!sel.seq.length && !sel.touched && words.length) {
      // 默认选中今天的学习词,最多 AR_MAX_WORDS(4 篇 × 24 词);超出时只取排在前面的词。
      var cap = Math.min(words.length, AR_MAX_WORDS);
      for (var m = 0; m < cap; m++) { sel.picked[words[m].head] = 1; sel.seq.push(words[m].head); }
    }
    sel.count = sel.seq.length;
    return sel;
  }
  function arSelectedWords() {
    var sel = arSelEnsure();
    var out = [], words = AR.words || [];
    for (var i = 0; i < words.length; i++) {
      if (sel.picked[words[i].head]) out.push(words[i]);
    }
    return out;
  }
  function arSelApplyCount(n) {
    var words = AR.words || [];
    var sel = arSelEnsure();
    n = clamp(Math.round(+n || 0), 0, Math.min(words.length, AR_MAX_WORDS));
    while (sel.seq.length > n) {
      var h = sel.seq.pop();
      delete sel.picked[h];
    }
    if (sel.seq.length < n) {
      for (var i = 0; i < words.length && sel.seq.length < n; i++) {
        var hh = words[i].head;
        if (!sel.picked[hh]) { sel.picked[hh] = 1; sel.seq.push(hh); }
      }
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelAll() {
    var words = AR.words || [];
    var sel = arSelEnsure();
    var cap = Math.min(words.length, AR_MAX_WORDS);
    sel.picked = {}; sel.seq = [];
    for (var i = 0; i < cap; i++) {
      sel.picked[words[i].head] = 1;
      sel.seq.push(words[i].head);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelNone() {
    var sel = arSelEnsure();
    sel.picked = {}; sel.seq = []; sel.count = 0; sel.touched = true;
    return sel;
  }
  function arSelToggle(head) {
    var sel = arSelEnsure();
    if (!head) return sel;
    if (sel.picked[head]) {
      delete sel.picked[head];
      var idx = sel.seq.indexOf(head);
      if (idx >= 0) sel.seq.splice(idx, 1);
    } else if (sel.seq.length < AR_MAX_WORDS) {
      sel.picked[head] = 1;
      sel.seq.push(head);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelRandom(n) {
    var words = (AR.words || []).slice();
    var sel = arSelEnsure();
    if (!words.length) return sel;
    if (n === undefined || n === null || !isFinite(+n)) {
      n = sel.seq.length || Math.min(words.length, AR_SELECT_DEFAULT);
    }
    n = clamp(Math.round(+n), 1, Math.min(words.length, AR_MAX_WORDS));
    for (var i = words.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = words[i]; words[i] = words[j]; words[j] = t;
    }
    var picked = {}, seq = [];
    for (var k = 0; k < n; k++) {
      picked[words[k].head] = 1;
      seq.push(words[k].head);
    }
    sel.picked = picked; sel.seq = seq; sel.count = seq.length; sel.touched = true;
    return sel;
  }
  // 固定分组:按选择顺序每 AR_GROUP_MAX 词一篇,最多 AR_MAX_GROUPS 篇(AR_MAX_WORDS 词)。
  function arGroupSplit(targets) {
    var list = (targets || []).slice(0, AR_MAX_WORDS);
    var groups = [];
    for (var i = 0; i < list.length; i += AR_GROUP_MAX) {
      groups.push(list.slice(i, i + AR_GROUP_MAX));
    }
    return groups;
  }
  function arGroupsFor(targets) {
    return arGroupSplit(targets);
  }
  // 分析失败时的本地兜底:保留可用信息,让后续分组与生成继续。
  function arFallbackAnalysis(words) {
    var ws = [];
    for (var i = 0; i < (words || []).length && i < 24; i++) ws.push(words[i].word);
    return {
      groups: ws.length ? [{ theme: '当日复习词', words: ws, note: '' }] : [],
      typeCandidates: [
        { type: 'story', score: 70, reason: '自动兜底推荐' },
        { type: 'science', score: 55, reason: '自动兜底推荐' }
      ],
      recommended: {
        type: 'story', topic: '日常与成长', titleDirection: '', narrative: '',
        length: arRecommendLen((words || []).length), difficulty: 'moderate',
        strategy: 'balanced', targetCount: clamp((words || []).length, 1, 40)
      },
      hardWords: [],
      reason: 'AI 分析输出异常，已使用本地默认分析'
    };
  }
  function arAnalysisForTargets(analysis, targets) {
    analysis = analysis || {};
    var heads = {}, words = {};
    for (var i = 0; i < (targets || []).length; i++) {
      heads[targets[i].head] = 1;
      words[String(targets[i].word || '').toLowerCase()] = 1;
    }
    function inGroup(w) {
      var lw = String(w || '').toLowerCase();
      return !!(words[lw] || heads[headOf(lw) || lw]);
    }
    var out = arClone(analysis);
    out.groups = (analysis.groups || []).map(function (g) {
      return { theme: g.theme, words: (g.words || []).filter(inGroup), note: g.note || '' };
    }).filter(function (g) { return g.words.length; });
    out.hardWords = (analysis.hardWords || []).filter(function (h) { return inGroup(h.word); });
    out.recommended = arClone(analysis.recommended || {});
    out.recommended.targetCount = clamp((targets || []).length, 1, 40);
    return out;
  }
  /* ---------------- 规则引擎:分词、权重、加权生词率 ---------------- */
  function arParaText(article) {
    if (!article) return '';
    if (typeof article === 'string') return article;
    if (Array.isArray(article.paragraphs)) return article.paragraphs.join('\n\n');
    if (Array.isArray(article.paras)) return article.paras.join('\n\n');
    if (Array.isArray(article.p)) return article.p.join('\n\n');
    return String(article.text || '');
  }
  function arParas(article) {
    if (!article) return [];
    if (Array.isArray(article.paragraphs)) return article.paragraphs.slice();
    if (Array.isArray(article.paras)) return article.paras.slice();
    if (Array.isArray(article.p)) return article.p.slice();
    if (typeof article === 'string') {
      return article.split(/\n\s*\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    return [];
  }
  function arArticleTitle(article) {
    return String((article && article.title) || '').trim();
  }
  // 粗切句:按 .?! 后跟空白切;缩写不拆。返回 {start,end,text}。
  function arSentences(text) {
    var t = String(text || ''), out = [], start = 0, m;
    var re = /([.!?]+["'”’)\]]?)\s+/g;
    while ((m = re.exec(t))) {
      var end = m.index + m[1].length;
      var before = t.slice(Math.max(0, m.index - 12), m.index + 1);
      if (ABBR_RE.test(before) || /[A-Z]\.$/.test(before)) continue;
      var piece = t.slice(start, end).trim();
      if (piece) out.push({ start: start, end: end, text: piece });
      start = re.lastIndex;
    }
    if (start < t.length) {
      var tail = t.slice(start).trim();
      if (tail) out.push({ start: start, end: t.length, text: tail });
    }
    return out;
  }
  function arSentenceOf(sents, offset) {
    for (var i = 0; i < sents.length; i++) if (offset < sents[i].end) return sents[i].text;
    return sents.length ? sents[sents.length - 1].text : '';
  }
  function arPlainToken(tok) {
    var lw = normWord(tok);
    return own(CONTRACT, lw) || lw;
  }
  function arHeadOfToken(tok) {
    var plain = arPlainToken(tok);
    return headOf(plain) || plain;
  }
  // 非目标词的本地熟悉度。返回 { weight, extra }:extra 是「额外陌生负担」用的权重。
  // 用户明确标了掌握 → 0.2(额外负担 0);词典里已会的常用词 → 0(不是生词);
  // 本地有学习记录 → 按表中档位;完全没见过 → 1.0。
  function arLocalWeight(head, surface) {
    var rec = S.words ? S.words[head] : null;
    if (rec) {
      var st = +rec.st || 0;
      if (st === WELLKNOWN || st === IGNORED) return { weight: AR_WEIGHT.mastered, extra: 0, known: true };
      if (+rec.no) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      if ((+rec.pass || 0) > 0) return { weight: AR_WEIGHT.reviewing, extra: AR_WEIGHT.reviewing, known: false };
      if ((+rec.chk || 0) > 0) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      if ((+rec.n || 0) > 0) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      return { weight: AR_WEIGHT.unlearned, extra: AR_WEIGHT.unlearned, known: false };
    }
    // 本地没有记录:词典里已经会的词不算生词(否则功能词会把生词率顶满)。
    var plain = arPlainToken(surface || head);
    if (isKnown(plain)) return { weight: 0, extra: 0, known: true };
    return { weight: AR_WEIGHT.unlearned, extra: AR_WEIGHT.unlearned, known: false };
  }
  function arDecay(n) {
    if (n <= 1) return AR_DECAY[0];
    if (n === 2) return AR_DECAY[1];
    return AR_DECAY[2];
  }
  function arSpecialOfHead(head, word, specialMap) {
    if (specialMap && specialMap[head]) return specialMap[head];
    if (isProper(head)) return 'proper';
    var raw = String(word || '');
    var low = raw.toLowerCase();
    if (AR_ABBR[low] && /^[A-Z]/.test(raw)) return 'abbr';
    if (/^(mr|mrs|ms|dr|prof|st|jr|sr)\.$/i.test(raw)) return 'abbr';
    return null;
  }
  // 加权生词率(3.4 公式)。targets 可传 NormalizedWord 数组或 {word/head} 数组。
  function arWeightedRate(article, targets, opts) {
    opts = opts || {};
    var text = arParaText(article);
    var toks = text.match(WORD_RE) || [];
    var totalWords = toks.length;
    var targetMap = {}, targetHeads = {}, targetList = (targets || []);
    for (var ti = 0; ti < targetList.length; ti++) {
      var tw = targetList[ti];
      if (!tw) continue;
      var th = tw.head || headOf(String(tw.word || tw).toLowerCase());
      if (!th) continue;
      targetMap[th] = tw;
      targetHeads[th] = 1;
    }
    var specialMap = opts.special || {};
    var names = {};
    try { names = findNames(text) || {}; } catch (e) { names = {}; }
    // 姓氏/专名补充判定:findNames 只认「只出现一次且句中大写」的词,
    // 反复出现的姓氏(Smith)也要按专名算,否则重复出现会顶满生词预算。
    // 判据:大写开头 + 词典没有收录(或词典释义带专名标记)。
    var properHeads = {};
    (text.match(WORD_RE) || []).forEach(function (tok) {
      var lw = normWord(tok);
      if (names[lw]) { properHeads[headOf(lw) || lw] = 1; return; }
      if (!/^[A-Z][a-z]{2,}$/.test(tok)) return;
      var h = headOf(lw);
      if (!h) return;
      if (isProper(h)) { properHeads[h] = 1; return; }
      // 词典收录的普通词(即使首字母大写)不当专名。
      if (dictEntry(h)) return;
      properHeads[h] = 1;
    });
    var seen = {}, burden = 0, extra = 0, unknownWords = [];
    var paras = arParas(article);
    var paraStarts = [];
    if (paras.length > 1) {
      // 粗定位每个词元所在段落,用于给不认识的词排序/提示(可选)。
      var p0 = 0;
      for (var pi = 0; pi < paras.length; pi++) {
        var wt = (paras[pi].match(WORD_RE) || []).length;
        paraStarts.push({ start: p0, end: p0 + wt });
        p0 += wt;
      }
    }
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i];
      var lw = normWord(raw);
      var plain = arPlainToken(raw);
      var head = headOf(plain) || plain;
      if (!head) continue;
      seen[head] = (seen[head] || 0) + 1;
      var nth = seen[head];
      var isTarget = !!targetHeads[head];
      var special = null, base = 0, extraBase = 0, mastered = false;
      if (isTarget) {
        var tw2 = targetMap[head];
        var fam = tw2.familiarity || null;
        base = fam && fam.weight !== undefined ? +fam.weight : AR_WEIGHT.unlearned;
        extraBase = base;
        special = tw2.special || arSpecialOfHead(head, raw, specialMap);
        mastered = base <= AR_WEIGHT.mastered;
      } else {
        var lw2 = arLocalWeight(head, raw);
        base = lw2.weight;
        extraBase = lw2.extra;
        special = arSpecialOfHead(head, raw, specialMap);
        mastered = !!lw2.known;
        if (!mastered && (names[lw] || properHeads[head])) special = 'proper';
      }
      var w = 0, ew = 0;
      if (special === 'proper') {
        // 专名只计第一次,权重 0.5,之后 ×0。
        w = nth === 1 ? AR_SPECIAL_W.proper : 0;
        ew = w;
      } else if (special === 'phrase') {
        // 固定表达整体按 0.5 计一次,不拆分重复计(此处按词元计一次)。
        w = nth === 1 ? AR_SPECIAL_W.phrase : 0;
        ew = w;
      } else if (special === 'abbr') {
        w = AR_SPECIAL_W.abbr * arDecay(nth);
        ew = w;
      } else {
        // term 按普通词权重;普通词按熟悉度 × 重复递减。
        w = base * arDecay(nth);
        ew = extraBase * arDecay(nth);
      }
      burden += w;
      if (!isTarget && !mastered) {
        // 额外陌生负担:非目标词且非已掌握,已掌握按 0。
        extra += ew;
        if (nth === 1 && unknownWords.length < 40) {
          unknownWords.push({ word: raw, head: head, weight: extraBase, special: special });
        }
      }
    }
    var wr = totalWords ? burden / totalWords * 100 : 0;
    var er = totalWords ? extra / totalWords * 100 : 0;
    return {
      totalWords: totalWords,
      paras: paras.length,
      weightedBurden: burden,
      weightedRate: wr,
      extraBurden: extra,
      extraUnknownRate: er,
      unknownWords: unknownWords,
      occurrences: seen
    };
  }
  function arDensityBand(rate, densityKey) {
    var d = AR_DENSITY[densityKey] || AR_DENSITY.standard;
    var over = rate > d.max + 0.0001;
    return { key: densityKey || 'standard', label: d.label, min: d.min, max: d.max, over: over };
  }
  // 目标词覆盖:用 headOf 识别词形变化;记录出现次数、段落、句子、词形。
  function arContextSense(head, sentence) {
    var senses = arParseSenses(head);
    if (!senses.length) return '';
    if (sentence) {
      var reSave1 = WORD_RE.lastIndex;
      try {
        var gp = guessPos(String(sentence), head);
        if (gp) {
          for (var i = 0; i < senses.length; i++) {
            var pk = senses[i].posKey || '';
            if ((gp === 'v' && (pk === 'v' || pk === 'vt' || pk === 'vi')) ||
                (gp === 'a' && (pk === 'a' || pk === 'adj')) ||
                (gp === 'adv' && (pk === 'adv' || pk === 'ad')) ||
                (gp === 'n' && pk === 'n')) { WORD_RE.lastIndex = reSave1; return senses[i].text; }
          }
        }
      } catch (e) { /* fallback */ }
      WORD_RE.lastIndex = reSave1;
    }
    return senses[0].text || '';
  }
  function arCoverage(article, targets, opts) {
    opts = opts || {};
    var paras = arParas(article);
    var targetList = targets || [];
    var byHead = {}, details = [];
    for (var ti = 0; ti < targetList.length; ti++) {
      var tw = targetList[ti];
      if (!tw) continue;
      var word = String(tw.word || tw).trim();
      var head = tw.head || headOf(word.toLowerCase()) || word.toLowerCase();
      var detail = {
        word: word, head: head,
        learnedSense: tw.learnedSense ? arClone(tw.learnedSense) : null,
        familiarity: tw.familiarity ? arClone(tw.familiarity) : null,
        used: false, forms: [], occurrences: [], unusedReason: ''
      };
      details.push(detail);
      if (!byHead[head]) byHead[head] = [];
      byHead[head].push(detail);
    }
    var usedHeads = {};
    for (var p = 0; p < paras.length; p++) {
      var text = paras[p];
      var sents = arSentences(text);
      WORD_RE.lastIndex = 0;
      var m;
      while ((m = WORD_RE.exec(text))) {
        var raw = m[0];
        var head2 = arHeadOfToken(raw);
        if (!byHead[head2]) continue;
        var sent = arSentenceOf(sents, m.index);
        var list = byHead[head2];
        for (var k = 0; k < list.length; k++) {
          var d = list[k];
          if (d.forms.indexOf(raw) < 0) d.forms.push(raw);
          if (d.occurrences.length < 40) {
            var occSense = arContextSense(head2, sent);
            d.occurrences.push({ para: p, sentence: sent, form: raw, offset: m.index, sense: occSense });
          }
          // 句内词性已知时,把候选学习释义也按该词性挑一条(仍保留 unknown 置信度)。
          if (!d.learnedSense || d.learnedSense.confidence === 'unknown') {
            var cand = arLearnedSense(head2, arParseSenses(head2), null, sent);
            if (cand && cand.text) d.learnedSense = cand;
          }
          d.used = true;
          usedHeads[head2] = (usedHeads[head2] || 0) + 1;
        }
      }
      WORD_RE.lastIndex = 0;
    }
    var usedCount = 0;
    for (var j = 0; j < details.length; j++) if (details[j].used) usedCount++;
    var total = details.length;
    return {
      details: details,
      usedCount: usedCount,
      total: total,
      coverage: total ? usedCount / total : 0,
      byHead: usedHeads
    };
  }
  function arRecommendLen(targetCount) {
    var n = +targetCount || 0;
    if (n <= 8) return 'short';
    if (n <= 12) return 'medium';
    return 'long';
  }
  function arLenRange(lenKey) {
    return AR_LEN[lenKey] || AR_LEN.short;
  }
  // 生词预算:档位目标率 × 计划词数,换算成额外陌生词槽位区间。
  function arBudget(params, targets, opts) {
    opts = opts || {};
    params = params || {};
    var densityKey = AR_DENSITY[params.density] ? params.density : 'standard';
    var d = AR_DENSITY[densityKey];
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((targets || []).length);
    var lr = AR_LEN[lenKey];
    var planWords = +params.expectedWords || Math.round((lr.min + lr.max) / 2);
    var targetList = targets || [];
    var targetBurden = 0;
    for (var i = 0; i < targetList.length; i++) {
      var fw = targetList[i] && targetList[i].familiarity && targetList[i].familiarity.weight;
      targetBurden += fw === undefined ? AR_WEIGHT.unlearned : +fw;
    }
    var minBurden = d.min / 100 * planWords;
    var maxBurden = d.max / 100 * planWords;
    var extraMin = Math.max(0, minBurden - targetBurden);
    var extraMax = Math.max(0, maxBurden - targetBurden);
    var minSlots = Math.floor(extraMin / AR_WEIGHT.unlearned);
    var maxSlots = Math.floor(extraMax / AR_WEIGHT.unlearned);
    if (maxSlots < minSlots) maxSlots = minSlots;
    return {
      density: densityKey, densityLabel: d.label,
      minRate: d.min, maxRate: d.max,
      length: lenKey, lengthLabel: lr.label,
      minWords: Math.round(lr.min * (1 - lr.tol)), maxWords: Math.round(lr.max * (1 + lr.tol)),
      planWords: planWords, targetBurden: targetBurden,
      minBurden: minBurden, maxBurden: maxBurden,
      extraMin: extraMin, extraMax: extraMax,
      newWordSlots: { min: minSlots, max: maxSlots },
      coverageTarget: (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced).coverage
    };
  }
  function arNormPara(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
  }
  function arJaccard(a, b) {
    var sa = {}, sb = {}, ca = 0, cb = 0, inter = 0;
    var wa = a.split(' ').filter(Boolean), wb = b.split(' ').filter(Boolean);
    for (var i = 0; i < wa.length; i++) { if (!sa[wa[i]]) { sa[wa[i]] = 1; ca++; } }
    for (var j = 0; j < wb.length; j++) { if (!sb[wb[j]]) { sb[wb[j]] = 1; cb++; } }
    for (var k in sa) if (sb[k]) inter++;
    var union = ca + cb - inter;
    return union ? inter / union : 0;
  }
  // 软件自动检查(第一轮,不调用 AI):空、长度、结构、目标词、重复段落、完整度、生词率、关联记录。
  function arCheckArticle(article, targets, params, opts) {
    opts = opts || {};
    params = params || {};
    var title = arArticleTitle(article);
    var paras = arParas(article);
    var text = paras.join(' ');
    var issues = [];
    function issue(type, msg, level) { issues.push({ type: type, msg: msg, level: level || 'warn' }); }
    if (!title) issue('empty_title', '标题为空', 'error');
    if (!paras.length || !text.trim()) issue('empty_body', '正文为空', 'error');
    var wordCount = wordsOf(text);
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((targets || []).length);
    var lr = AR_LEN[lenKey];
    var minW = Math.round(lr.min * (1 - lr.tol)), maxW = Math.round(lr.max * (1 + lr.tol));
    if (wordCount && (wordCount < minW || wordCount > maxW)) {
      issue('length', '词数 ' + wordCount + ' 不在' + lr.label + '范围（' + minW + '–' + maxW + '）', 'warn');
    }
    if (paras.length < 2 && wordCount > 120) issue('paras', '正文段落偏少（' + paras.length + ' 段）', 'warn');
    if (paras.length && !/[.!?]["'”’)\]]?$/.test(paras[paras.length - 1].trim())) {
      issue('truncated', '结尾似乎没有标点，可能被截断', 'warn');
    }
    var normed = paras.map(arNormPara);
    for (var i = 0; i < normed.length; i++) {
      if (!normed[i]) continue;
      for (var j = i + 1; j < normed.length; j++) {
        if (normed[i] === normed[j]) { issue('dup_para', '第 ' + (i + 1) + ' 段与第 ' + (j + 1) + ' 段重复', 'error'); break; }
        if (normed[i].length > 40 && arJaccard(normed[i], normed[j]) > 0.9) {
          issue('dup_para', '第 ' + (i + 1) + ' 段与第 ' + (j + 1) + ' 段高度相似', 'warn');
          break;
        }
      }
    }
    var cov = arCoverage(article, targets, opts);
    var wr = arWeightedRate(article, targets, opts);
    var density = arDensityBand(wr.weightedRate, params.density || (opts.density || 'standard'));
    if (density.over) {
      issue('density', '加权生词率 ' + arFmtPct(wr.weightedRate) + ' 超过' + density.label + '档上限 ' + density.max + '%', 'warn');
    }
    var coverageTarget = (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced).coverage;
    if (cov.total && cov.coverage < coverageTarget) {
      issue('coverage', '目标词覆盖率 ' + arFmtPct(cov.coverage * 100, 0) + ' 低于策略目标 ' + Math.round(coverageTarget * 100) + '%', 'warn');
    }
    // 关联记录:每个目标词要有 used 或 unusedReason。
    var detailOut = cov.details.map(function (d) {
      return {
        word: d.word, head: d.head, learnedSense: d.learnedSense, familiarity: d.familiarity,
        used: d.used, forms: d.forms, occurrences: d.occurrences,
        unusedReason: d.used ? '' : '未在文章中使用'
      };
    });
    var hardFail = issues.some(function (x) { return x.level === 'error'; });
    return {
      ok: !hardFail,
      hardFail: hardFail,
      issues: issues,
      title: title,
      paragraphs: paras,
      metrics: {
        wordCount: wordCount, paras: paras.length,
        weightedRate: wr.weightedRate, extraUnknownRate: wr.extraUnknownRate,
        weightedBurden: wr.weightedBurden, extraBurden: wr.extraBurden,
        density: density,
        coverage: cov.coverage, usedCount: cov.usedCount, totalTargets: cov.total,
        coverageTarget: coverageTarget,
        length: lenKey, lengthRange: [minW, maxW]
      },
      targetDetails: detailOut,
      unknownWords: wr.unknownWords
    };
  }
  /* ---------------- 生成记忆(genmem) ---------------- */
  function arMemoryList() {
    return idbAll('genmem').then(function (rows) {
      rows = (rows || []).filter(function (r) { return r && r.id && r.id !== 'longterm'; });
      rows.sort(function (a, b) { return (+b.createdAt || 0) - (+a.createdAt || 0); });
      return rows;
    }).catch(function () { return []; });
  }
  function arMemoryRead() {
    return idbAll('genmem').then(function (rows) {
      rows = rows || [];
      var recent = [], longterm = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || !r.id) continue;
        if (r.id === 'longterm') { longterm = r; continue; }
        recent.push(r);
      }
      recent.sort(function (a, b) { return (+b.createdAt || 0) - (+a.createdAt || 0); });
      var all = recent.length;
      var covered = longterm && +longterm.covered ? +longterm.covered : 0;
      var compressed = recent.slice(5, Math.max(5, covered));
      return {
        recent: recent.slice(0, 5),
        older: compressed,
        allCount: all,
        longterm: longterm ? { summary: String(longterm.summary || ''), updatedAt: +longterm.updatedAt || 0, covered: covered } : null
      };
    }).catch(function () { return { recent: [], older: [], allCount: 0, longterm: null }; });
  }
  function arMemoryBrief(mem) {
    if (!mem) return { recent: [], longterm: '', olderCount: 0 };
    var recent = (mem.recent || []).map(function (r) {
      return {
        title: r.title || '', type: r.type || '', topic: r.topic || '',
        style: r.style || '', narrative: r.narrative || '',
        summary: String(r.summary || '').slice(0, 200),
        usedTargets: (r.usedTargets || []).slice(0, 12),
        unusedTargets: (r.unusedTargets || []).slice(0, 8),
        strategy: r.strategy || '', difficulty: r.difficulty || ''
      };
    });
    return {
      recent: recent,
      longterm: mem.longterm ? String(mem.longterm.summary || '').slice(0, 800) : '',
      olderCount: Math.max(0, (+mem.allCount || 0) - 5)
    };
  }
  function arMemoryAdd(rec) {
    var item = arClone(rec);
    item.id = item.id || ('mem-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36));
    item.createdAt = item.createdAt || Date.now();
    return idbPut('genmem', item).catch(function () {}).then(function () {
      return arMemoryMaybeCompress();
    }).then(function () { return item; });
  }
  // 每新增 5 条或长期摘要过长时压缩一次;失败保留旧摘要,不阻塞主流程。
  function arMemoryMaybeCompress() {
    return arMemoryRead().then(function (mem) {
      var uncovered = mem.recent.slice(0, 5).filter(function (r) { return !mem.longterm || (+r.createdAt || 0) > (+mem.longterm.updatedAt || 0); });
      var old = mem.longterm;
      var oldLen = old ? String(old.summary || '').length : 0;
      if (mem.allCount < 5) return null;
      var covered = old ? +old.covered || 0 : 0;
      var should = (mem.allCount - covered >= 5) || oldLen > 1200;
      if (!should) return null;
      var batch = mem.older.slice(0, 10);
      if (!batch.length) return null;
      if (!aiKey() || !(window.Android || typeof window.Android.aiChat === 'function' || typeof window.Android.aiChatUrl === 'function' || typeof window.__aiMock === 'function')) {
        return arMemoryRuleCompress(old, batch, mem.allCount);
      }
      return arAiCompress(old ? old.summary : '', batch, {}).then(function (out) {
        if (!out || !out.summary) return arMemoryRuleCompress(old, batch, mem.allCount);
        return arMemorySaveLongterm(out.summary, mem.allCount);
      }).catch(function () {
        return arMemoryRuleCompress(old, batch, mem.allCount);
      });
    }).catch(function () { return null; });
  }
  function arMemoryRuleCompress(old, batch, covered) {
    var types = {}, topics = [];
    for (var i = 0; i < batch.length; i++) {
      var b = batch[i];
      if (b.type) types[b.type] = (types[b.type] || 0) + 1;
      if (b.topic && topics.length < 6) topics.push(b.topic);
    }
    var ts = Object.keys(types).map(function (k) { return k + '×' + types[k]; }).join('、');
    var s = (old ? String(old.summary || '') + '；' : '') + '近期生成类型：' + (ts || '未记录')
      + '；主题包括：' + (topics.join('、') || '未记录') + '。';
    if (s.length > 400) s = s.slice(s.length - 400);
    return arMemorySaveLongterm(s, covered);
  }
  function arMemorySaveLongterm(summary, covered) {
    var rec = { id: 'longterm', summary: String(summary || '').slice(0, 1200), updatedAt: Date.now(), covered: +covered || 0 };
    return idbPut('genmem', rec).catch(function () {}).then(function () { return rec; });
  }

  /* ---------------- AI 任务层 ---------------- */
  function arWordBrief(w) {
    return {
      word: w.word, head: w.head, source: w.source,
      phonetic: w.phonetic, rank: w.rank, examTags: w.examTags,
      senses: (w.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
      learnedSense: w.learnedSense ? {
        pos: w.learnedSense.pos, text: w.learnedSense.text,
        confidence: w.learnedSense.confidence, evidence: w.learnedSense.evidence
      } : null,
      familiarity: w.familiarity, special: w.special, dictMissing: !!w.dictMissing,
      lastResponse: w.lastResponse, studyCount: w.studyCount, tags: w.tags
    };
  }
  function arTargetBrief(t) {
    return {
      word: t.word, head: t.head,
      senses: (t.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
      learnedSense: t.learnedSense,
      familiarity: t.familiarity,
      special: t.special
    };
  }
  function arParamsBrief(p) {
    p = p || {};
    return {
      strategy: p.strategy || 'balanced',
      strategyLabel: (AR_STRATEGIES[p.strategy] || AR_STRATEGIES.balanced).label,
      strategyRule: (AR_STRATEGIES[p.strategy] || AR_STRATEGIES.balanced).rule,
      type: p.type || 'auto',
      typeLabel: AR_TYPES[p.type] || '自动推荐',
      topic: p.topic || '',
      length: p.length || 'auto',
      lengthLabel: p.length && p.length !== 'auto' && AR_LEN[p.length] ? AR_LEN[p.length].label : '自动',
      difficulty: p.difficulty || 'moderate',
      difficultyLabel: AR_DIFFICULTY[p.difficulty] || '适中',
      density: p.density || 'standard',
      densityLabel: (AR_DENSITY[p.density] || AR_DENSITY.standard).label,
      mark: +p.mark === 0 ? 0 : 1
    };
  }
  // 统一 AI 调用包装:记日志(不记 Key/Token)、取消检查、调用计数、可选缓存。
  function arAiCallJson(messages, opts) {
    opts = opts || {};
    var runId = opts.runId === undefined ? AR.runId : opts.runId;
    if (AR.cancelled && runId === AR.runId) {
      var ce = new Error('已取消');
      ce.abort = true;
      return Promise.reject(ce);
    }
    var t0 = Date.now();
    AR.calls++;
    return aiCallJson(messages, {
      temperature: opts.temperature, max_tokens: opts.max_tokens,
      timeout: opts.timeout || 180000, retries: opts.retries === undefined ? 1 : opts.retries,
      signal: opts.signal, json: true, model: opts.model || aiModel(),
      baseUrl: opts.baseUrl || aiBaseUrl(), reasoning_effort: opts.reasoning_effort,
      onAttempt: opts.onAttempt
    }).then(function (res) {
      AR.logs.push({
        task: opts.task || 'ai', model: opts.model || aiModel(), ok: true,
        durationMs: Date.now() - t0, usage: res.usage || null, at: Date.now()
      });
      if (AR.logs.length > 50) AR.logs.shift();
      return res;
    }).catch(function (err) {
      AR.logs.push({
        task: opts.task || 'ai', model: opts.model || aiModel(), ok: false,
        durationMs: Date.now() - t0, error: String((err && err.message) || err).slice(0, 160), at: Date.now()
      });
      if (AR.logs.length > 50) AR.logs.shift();
      // 非 JSON 输出时把原文带出来,调用方可以尝试按纯文本恢复成文章。
      if (err && !err.raw && err.text) err.raw = err.text;
      throw err;
    });
  }
  function arSchemaErr(msg) {
    var e = new Error('AI 返回内容缺少字段：' + msg);
    e.schema = true;
    return e;
  }
  function arRequire(cond, msg) { if (!cond) throw arSchemaErr(msg); }
  function arCheckAnalysis(d, wordHeads) {
    arRequire(d && typeof d === 'object', '根对象');
    arRequire(Array.isArray(d.typeCandidates), 'typeCandidates');
    arRequire(d.recommended && typeof d.recommended === 'object', 'recommended');
    var rec = d.recommended;
    arRequire(typeof rec.type === 'string' && rec.type.trim(), 'recommended.type');
    arRequire(typeof rec.topic === 'string' && rec.topic.trim(), 'recommended.topic');
    var out = arClone(d);
    out.groups = Array.isArray(d.groups) ? d.groups.filter(function (g) {
      return g && typeof g.theme === 'string' && Array.isArray(g.words);
    }).map(function (g) {
      // 只保留软件提供的候选词,AI 不能编造目标词。
      var ws = g.words.map(function (w) { return String(w || '').toLowerCase(); })
        .filter(function (w) { return !wordHeads || wordHeads[headOf(w) || w] || wordHeads[w]; });
      return { theme: g.theme, words: ws, note: String(g.note || '') };
    }) : [];
    out.typeCandidates = d.typeCandidates.filter(function (c) {
      return c && typeof c.type === 'string' && isFinite(+c.score);
    }).map(function (c) {
      return { type: c.type, score: clamp(Math.round(+c.score), 0, 100), reason: String(c.reason || '') };
    });
    out.hardWords = Array.isArray(d.hardWords) ? d.hardWords.filter(function (h) {
      return h && typeof h.word === 'string';
    }).map(function (h) { return { word: h.word, reason: String(h.reason || '') }; }) : [];
    out.reason = String(d.reason || '');
    out.recommended = {
      type: rec.type.trim(), topic: rec.topic.trim(),
      titleDirection: String(rec.titleDirection || ''),
      narrative: String(rec.narrative || ''),
      length: AR_LEN[rec.length] ? rec.length : 'short',
      difficulty: AR_DIFFICULTY[rec.difficulty] ? rec.difficulty : 'moderate',
      strategy: AR_STRATEGIES[rec.strategy] ? rec.strategy : 'balanced',
      targetCount: clamp(Math.round(+rec.targetCount || 0) || 6, 1, 40)
    };
    return out;
  }
  function arCheckPlan(d, targetHeads) {
    arRequire(d && typeof d === 'object', '根对象');
    arRequire(typeof d.chosenType === 'string' && d.chosenType.trim(), 'chosenType');
    arRequire(typeof d.topic === 'string' && d.topic.trim(), 'topic');
    arRequire(Array.isArray(d.targetWords), 'targetWords');
    var out = arClone(d);
    var tws = [];
    for (var i = 0; i < d.targetWords.length; i++) {
      var t = d.targetWords[i];
      if (!t) continue;
      var word = String(t.word || '').trim();
      if (!word) continue;
      var h = headOf(word.toLowerCase()) || word.toLowerCase();
      if (targetHeads && !targetHeads[h] && !targetHeads[word.toLowerCase()]) continue;
      tws.push({
        word: word, head: h, role: String(t.role || 'target'),
        repetitions: clamp(Math.round(+t.repetitions || 1), 1, 4),
        senseIndex: Math.max(0, Math.round(+t.senseIndex || 0))
      });
    }
    if (!tws.length) throw arSchemaErr('targetWords 为空');
    out.targetWords = tws;
    out.newWordSlots = Array.isArray(d.newWordSlots) ? d.newWordSlots.filter(function (x) {
      return x && typeof x.word === 'string' && x.word.trim();
    }).map(function (x) { return { word: x.word.trim(), reason: String(x.reason || '') }; }) : [];
    out.outline = Array.isArray(d.outline) ? d.outline.filter(function (x) {
      return x && typeof x.purpose === 'string';
    }).map(function (x, idx) {
      return { para: +x.para || idx + 1, purpose: x.purpose, targetWords: Array.isArray(x.targetWords) ? x.targetWords : [] };
    }) : [];
    out.titleDirection = String(d.titleDirection || '');
    out.narrative = String(d.narrative || '');
    out.length = AR_LEN[d.length] ? d.length : 'short';
    out.difficulty = AR_DIFFICULTY[d.difficulty] ? d.difficulty : 'moderate';
    out.strategy = AR_STRATEGIES[d.strategy] ? d.strategy : 'balanced';
    out.density = AR_DENSITY[d.density] ? d.density : 'standard';
    out.expectedWords = Math.max(50, Math.round(+d.expectedWords || 0) || 350);
    out.notes = String(d.notes || '');
    return out;
  }
  // 宽松解析生成结果:兼容字段别名与单字符串正文,缺标题时用正文开头补。
  function arCheckGenerate(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var title = String(d.title || d.Title || d.heading || '').trim();
    var rawP = d.paragraphs !== undefined ? d.paragraphs
      : (d.paras !== undefined ? d.paras
        : (d.Paragraphs !== undefined ? d.Paragraphs
          : (d.content !== undefined ? d.content
            : (d.text !== undefined ? d.text : d.body))));
    var paras = [];
    if (Array.isArray(rawP)) {
      paras = rawP.map(function (p) {
        if (p && typeof p === 'object') return String(p.text || p.content || p.paragraph || '').trim();
        return String(p == null ? '' : p).trim();
      }).filter(Boolean);
    } else if (typeof rawP === 'string') {
      paras = rawP.split(/\r?\n\s*\r?\n|\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    if (!paras.length) throw arSchemaErr('paragraphs 为空');
    if (!title) title = paras[0].split(/\s+/).slice(0, 6).join(' ');
    return { title: title.slice(0, 120), paragraphs: paras };
  }
  function arCheckReview(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var out = arClone(d);
    out.targets = (Array.isArray(d.targets) ? d.targets : []).filter(function (t) { return t && typeof t.word === 'string'; }).map(function (t) {
      return {
        word: t.word, used: !!t.used,
        forms: Array.isArray(t.forms) ? t.forms.map(String) : [],
        senses: Array.isArray(t.senses) ? t.senses.filter(function (s) { return s && typeof s === 'object'; }).map(function (s) {
          return { pos: String(s.pos || ''), text: String(s.text || ''), correct: s.correct !== false, evidence: String(s.evidence || '') };
        }) : [],
        contextOk: t.contextOk !== false,
        issues: Array.isArray(t.issues) ? t.issues.map(String) : []
      };
    });
    out.grammar = { ok: !(d.grammar && d.grammar.ok === false), issues: Array.isArray(d.grammar && d.grammar.issues) ? d.grammar.issues.map(String) : [] };
    out.coherence = { score: clamp(Math.round(+(d.coherence && d.coherence.score) || 0), 0, 100), issues: Array.isArray(d.coherence && d.coherence.issues) ? d.coherence.issues.map(String) : [] };
    out.difficulty = { actual: String((d.difficulty && d.difficulty.actual) || ''), ok: !(d.difficulty && d.difficulty.ok === false), comment: String((d.difficulty && d.difficulty.comment) || '') };
    out.learningValue = { score: clamp(Math.round(+(d.learningValue && d.learningValue.score) || 0), 0, 100), comment: String((d.learningValue && d.learningValue.comment) || '') };
    out.metrics = d.metrics && typeof d.metrics === 'object' ? arClone(d.metrics) : {};
    out.verdict = String(d.verdict || 'pass');
    out.fixes = Array.isArray(d.fixes) ? d.fixes.filter(function (f) {
      return f && typeof f.old === 'string' && typeof f.new === 'string' && f.old;
    }).map(function (f) {
      return { para: f.para === undefined ? -1 : (+f.para || -1), type: String(f.type || 'replace_sentence'), old: f.old, new: f.new, reason: String(f.reason || '') };
    }) : [];
    return out;
  }
  function arCheckPatch(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var out = {};
    if (Array.isArray(d.fixes)) {
      out.fixes = d.fixes.filter(function (f) {
        return f && typeof f.old === 'string' && typeof f.new === 'string' && f.old;
      }).map(function (f) {
        return { para: f.para === undefined ? -1 : (+f.para || -1), type: String(f.type || 'replace_sentence'), old: f.old, new: f.new, reason: String(f.reason || '') };
      });
    } else if (Array.isArray(d.paragraphs)) {
      out.paragraphs = d.paragraphs.map(function (p) { return String(p || '').trim(); }).filter(Boolean);
    } else {
      throw arSchemaErr('fixes/paragraphs');
    }
    if (typeof d.title === 'string' && d.title.trim()) out.title = d.title.trim();
    return out;
  }
  function arCheckCompress(d) {
    arRequire(d && typeof d === 'object' && typeof d.summary === 'string' && d.summary.trim(), 'summary');
    return { summary: d.summary.trim() };
  }
  // 1) 词汇分析:词数多时分批请求再合并,避免单次输出被截断导致 JSON 不完整。
  function arAiAnalyze(words, dayKey, memoryBrief, opts) {
    opts = opts || {};
    words = words || [];
    if (words.length > AR_ANALYZE_BATCH) {
      var chunks = [];
      for (var ci = 0; ci < words.length; ci += AR_ANALYZE_BATCH) {
        chunks.push(words.slice(ci, ci + AR_ANALYZE_BATCH));
      }
      if (AR.progressSheet && chunks.length > 1) {
        arSetProgress('分析词汇特点与主题倾向（' + chunks.length + ' 批并行）…', opts.runId);
      }
      return arMapPool(chunks, Math.min(AR_CONCURRENCY, chunks.length), function (chunk) {
        return arAiAnalyzeChunk(chunk, dayKey, memoryBrief, opts);
      }, opts.runId).then(function (parts) {
        var merged = null;
        for (var mi = 0; mi < chunks.length; mi++) merged = arMergeAnalysis(merged, parts[mi], chunks[mi]);
        return merged;
      });
    }
    return arAiAnalyzeChunk(words, dayKey, memoryBrief, opts);
  }
  function arMergeAnalysis(a, b, chunk) {
    if (!a) {
      var first = arClone(b || {});
      first.groups = first.groups || [];
      first.typeCandidates = first.typeCandidates || [];
      first.hardWords = first.hardWords || [];
      return first;
    }
    if (!b) return a;
    var out = a;
    (b.groups || []).forEach(function (g) {
      if (!g || !g.words || !g.words.length) return;
      for (var i = 0; i < out.groups.length; i++) {
        if (out.groups[i].theme === g.theme) {
          g.words.forEach(function (w) { if (out.groups[i].words.indexOf(w) < 0) out.groups[i].words.push(w); });
          return;
        }
      }
      out.groups.push(g);
    });
    (b.typeCandidates || []).forEach(function (c) {
      for (var i = 0; i < out.typeCandidates.length; i++) {
        if (out.typeCandidates[i].type === c.type) {
          if ((+c.score || 0) > (+out.typeCandidates[i].score || 0)) out.typeCandidates[i] = c;
          return;
        }
      }
      out.typeCandidates.push(c);
    });
    out.typeCandidates.sort(function (x, y) { return (+y.score || 0) - (+x.score || 0); });
    (b.hardWords || []).forEach(function (h) {
      if (!h || !h.word) return;
      for (var i = 0; i < out.hardWords.length; i++) if (out.hardWords[i].word === h.word) return;
      out.hardWords.push(h);
    });
    if (b.reason && out.reason.indexOf(b.reason) < 0) {
      out.reason = out.reason ? (out.reason + '；' + b.reason).slice(0, 400) : b.reason;
    }
    return out;
  }
  function arAiAnalyzeChunk(words, dayKey, memoryBrief, opts) {
    opts = opts || {};
    var wordHeads = {};
    for (var i = 0; i < words.length; i++) wordHeads[words[i].head] = 1;
    var input = {
      dayKey: dayKey,
      words: words.map(arWordBrief),
      memoryBrief: memoryBrief || { recent: [], longterm: '' }
    };
    var sys = '你是一位英语阅读教学与词汇分析专家。根据用户当天的目标词汇，分析词汇特点、语义关联、主题倾向，并推荐适合的文章类型与方案。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏，不要额外解释。'
      + '每个词的主要释义以输入里的 senses/learnedSense 为准，不得替换成冷门义项；learnedSense.confidence 为 unknown 时它只是候选释义，不要当作已确认。'
      + 'groups 里的 words 只能从输入 words 的 word 字段里选，不得编造。'
      + '输出字段：groups[{theme,words,note}], typeCandidates[{type,score,reason}], '
      + 'recommended{type,topic,titleDirection,narrative,length(short|medium|long),difficulty(easy|moderate|challenge),strategy(balanced|vocab|challenge|easy|deep),targetCount}, '
      + 'hardWords[{word,reason}], reason。';
    var user = JSON.stringify(input);
    var cacheKey = null;
    if (!opts.noCache) {
      cacheKey = 'an:' + arHash(JSON.stringify({
        day: dayKey, words: words.map(function (w) { return w.head + ':' + (w.familiarity && w.familiarity.level) + ':' + (w.learnedSense && w.learnedSense.text); }),
        model: aiModel(), prompt: AR_PROMPT_VERSION, memory: (memoryBrief && memoryBrief.longterm || '').length
      }));
    }
    function run(schemaRetried, hint) {
      var msgs = [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ];
      if (hint) msgs.push({ role: 'user', content: hint });
      return arAiCallJson(msgs, { temperature: 0.2, max_tokens: 6000, timeout: opts.timeout || 180000, retries: 1, task: 'analyze', runId: opts.runId }).then(function (res) {
        var data;
        try {
          data = arCheckAnalysis(res.data, wordHeads);
        } catch (err) {
          if (err && err.schema && !schemaRetried) {
            return run(true, '上次输出缺少必要字段（' + err.message + '）。请只输出完整合法 JSON，必须包含 groups、typeCandidates、recommended(type/topic/...)、hardWords、reason。');
          }
          throw err;
        }
        if (cacheKey) arCachePut(cacheKey, data).catch(function () {});
        return data;
      });
    }
    if (cacheKey) {
      return arCacheGet(cacheKey).then(function (hit) {
        if (hit) return hit;
        return run();
      });
    }
    return run();
  }
  // 2) 方案 / 词汇规划
  function arAiPlan(analysis, params, budget, targets, memoryBrief, opts) {
    opts = opts || {};
    var targetHeads = {};
    for (var i = 0; i < (targets || []).length; i++) targetHeads[targets[i].head] = 1;
    var input = {
      analysis: analysis,
      userParams: arParamsBrief(params),
      budget: budget,
      targets: (targets || []).map(arTargetBrief),
      memory: memoryBrief || { recent: [], longterm: '' },
      strategyRules: AR_STRATEGIES[params && params.strategy] || AR_STRATEGIES.balanced
    };
    var sys = '你是一位英语分级阅读文章策划。根据词汇分析、用户参数、生词预算和历史记忆，制定一篇文章的创作方案与词汇规划。'
      + '优先级：软件硬性规则 > 用户明确设置 > 当天词汇特点 > 历史生成记忆；不得为了多样性生成不适合当天词汇的内容。'
      + '不得改变用户选择的策略、长度、难度、生词密度、类型、主题；用户设为自动时才可以推荐。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏，不要额外解释。'
      + '输出字段：chosenType, topic, titleDirection, narrative, length(short|medium|long), difficulty(easy|moderate|challenge), '
      + 'density(low|standard|high), strategy(balanced|vocab|challenge|easy|deep), '
      + 'targetWords[{word,role,repetitions(1-3),senseIndex}], newWordSlots[{word,reason}], '
      + 'outline[{para,purpose,targetWords}], expectedWords, notes。'
      + 'targetWords 只能从输入 targets 里选；newWordSlots 数量不得超过 budget.newWordSlots.max，且优先常见实用、能靠上下文理解的词；'
      + '避免重复 memory.recent 和 memory.longterm 里的主题、人物设定、叙事结构、开头结尾套路，适当关注之前未融入的词。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.5, max_tokens: 6000, timeout: opts.timeout || 180000, retries: 1, task: 'plan', runId: opts.runId }).then(function (res) {
      return arCheckPlan(res.data, targetHeads);
    });
  }
  // 3) 生成文章
  function arAiGenerate(plan, targets, params, memoryBrief, opts) {
    opts = opts || {};
    var lenKey = plan.length && AR_LEN[plan.length] ? plan.length : 'short';
    var lr = AR_LEN[lenKey];
    var minW = Math.round(lr.min * (1 - lr.tol)), maxW = Math.round(lr.max * (1 + lr.tol));
    var input = {
      plan: plan,
      targets: (targets || []).map(function (t) {
        var tw = null;
        for (var i = 0; i < plan.targetWords.length; i++) {
          if (plan.targetWords[i].head === t.head) { tw = plan.targetWords[i]; break; }
        }
        return {
          word: t.word, head: t.head,
          senses: (t.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
          learnedSense: t.learnedSense,
          role: tw ? tw.role : 'target',
          repetitions: tw ? tw.repetitions : 1,
          senseIndex: tw ? tw.senseIndex : 0
        };
      }),
      styleGuide: {
        strategy: (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced),
        difficulty: AR_DIFFICULTY[params.difficulty] || '适中',
        density: (AR_DENSITY[params.density] || AR_DENSITY.standard)
      },
      constraints: {
        minWords: minW, maxWords: maxW, targetWords: Math.round((lr.min + lr.max) / 2),
        paragraphCount: lenKey === 'short' ? '2-3' : (lenKey === 'medium' ? '3-4' : '4-6'),
        englishOnly: true
      },
      memoryAvoid: memoryBrief ? {
        recent: (memoryBrief.recent || []).map(function (r) { return { title: r.title, type: r.type, topic: r.topic, narrative: r.narrative, summary: r.summary }; }),
        longterm: memoryBrief.longterm || ''
      } : null
    };
    var sys = '你是一位英语分级阅读作者，为中文英语学习者写自然、当代、有信息量或故事性的英文短文。'
      + '必须遵守：完整主题、逻辑连贯、段落自然衔接、语法正确、表达自然、不机械堆砌目标词、不为生词牺牲可读性、避免空洞重复。'
      + '故事类人物动机合理、情节自然、结尾完整，避免老套；知识类尽量事实准确，不编造历史/科学/社会事实。'
      + '目标词优先使用 learnedSense 里的释义与词性，允许时态/单复数/合理派生变化，确保语义符合学习目标；不合适的词可以不用，但不要硬塞。'
      + '只输出一个合法 JSON 对象：{"title":"...","paragraphs":["...","..."]}，正文必须是纯英文，不要中文、注释、markdown、标题重复。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.85, max_tokens: arGenTokens(lenKey, (targets || []).length), timeout: opts.timeout || 240000, retries: 1, task: 'generate', runId: opts.runId }).then(function (res) {
      try {
        return arCheckGenerate(res.data);
      } catch (err) {
        // 结构不合规(如 AI 返回了别的字段名):退回纯文本抢救。
        var salv = arSalvageFromText(res.text);
        if (salv) return salv;
        throw err;
      }
    }).catch(function (err) {
      if ((err && err.abort) || (opts.runId !== undefined && arIsAborted(opts.runId))) throw err;
      // 完全不是 JSON 或截断到无法修复:从原文里尽量恢复成 {title, paragraphs}。
      var salv = arSalvageFromText((err && err.raw) || (err && err.text) || '');
      if (salv) return salv;
      throw err;
    });
  }
  function arSalvageFromText(text) {
    if (!text) return null;
    var out = null;
    try { out = aiSalvageArticle(text); } catch (e) { out = null; }
    if (!out || !out.paragraphs || !out.paragraphs.length) return null;
    return { title: out.title || 'AI 阅读文章', paragraphs: out.paragraphs };
  }
  // 4) AI 质量复查
  // 生成阶段的 token 预算:按文章长度给足(含思考过程),截断时 aiCallJson 还会自动加倍。
  function arGenTokens(lenKey, targetCount) {
    var lr = AR_LEN[lenKey] || AR_LEN.short;
    return Math.max(lr.maxTokens, (targetCount || 0) * 120);
  }
  function arAiReview(article, targets, params, softwareReport, opts) {
    opts = opts || {};
    var input = {
      title: article.title,
      paragraphs: article.paragraphs,
      targets: (targets || []).map(arTargetBrief),
      learnedSenses: (targets || []).map(function (t) { return { word: t.word, learnedSense: t.learnedSense }; }),
      params: arParamsBrief(params),
      softwareReport: {
        metrics: softwareReport.metrics,
        issues: softwareReport.issues,
        targetDetails: softwareReport.targetDetails.map(function (d) {
          return { word: d.word, used: d.used, forms: d.forms, occurrences: d.occurrences.length, unusedReason: d.unusedReason };
        })
      }
    };
    var sys = '你是一位严谨的英语写作与教学审校。对给定英文文章做质量复查，重点检查：'
      + 'A 目标词使用正确性（是否使用、释义是否正确、词性是否合理、词形是否正确）；B 语境合理性；'
      + 'C 语法质量（时态、主谓一致、介词搭配、句法、拼写）；D 阅读难度是否符合预期；'
      + 'E 文章质量（连贯、逻辑、重复、结构）；F 学习价值（是否帮助复习、上下文是否清晰、目标释义是否有效复习）。'
      + '程序负责客观数据（覆盖率、加权生词率、长度、词形），你负责语义与质量；metrics 里的数字仅供参考。'
      + '优先局部修改：若只需小改，verdict 用 minor_fix，并在 fixes 里给出可在原文精确匹配的 old 与替换后的 new（只改指定句子）。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏。输出字段：'
      + 'targets[{word,used,forms,senses[{pos,text,correct,evidence}],contextOk,issues}], '
      + 'grammar{ok,issues}, coherence{score,issues}, difficulty{actual,ok,comment}, '
      + 'learningValue{score,comment}, metrics{usedCount,coverage,senseAccuracy,weightedRate}, '
      + 'verdict(pass|minor_fix|major_fix), fixes[{para,type,old,new,reason}]。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.1, max_tokens: Math.max(8000, (targets || []).length * 300), timeout: opts.timeout || 240000, retries: 1, task: 'review', runId: opts.runId }).then(function (res) {
      return arCheckReview(res.data);
    });
  }
  // 5) 局部修正
  function arAiPatch(article, fixes, targets, opts) {
    opts = opts || {};
    var input = {
      title: article.title, paragraphs: article.paragraphs,
      fixes: fixes || [], targets: (targets || []).map(arTargetBrief)
    };
    var sys = '你是一位英语文章局部修订编辑。只修改输入 fixes 指出的问题位置，保持其余内容不变、不改变情节和主题。'
      + '只输出一个合法 JSON 对象：{"fixes":[{"para":段号,"type":"replace_sentence","old":"原文中可精确匹配的旧句","new":"修改后的句子","reason":"原因"}]}。'
      + 'old 必须是原文里逐字存在的片段；不要输出 markdown。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.3, max_tokens: 3600, timeout: opts.timeout || 120000, retries: 1, task: 'patch', runId: opts.runId }).then(function (res) {
      return arCheckPatch(res.data);
    });
  }
  // 6) 记忆压缩(独立调用;失败保留旧摘要,不阻塞主流程)
  function arAiCompress(oldSummary, batch, opts) {
    opts = opts || {};
    var input = {
      oldSummary: String(oldSummary || ''),
      newMemories: (batch || []).map(function (r) {
        return {
          title: r.title || '', type: r.type || '', topic: r.topic || '',
          style: r.style || '', narrative: r.narrative || '',
          summary: String(r.summary || '').slice(0, 200),
          unusedTargets: (r.unusedTargets || []).slice(0, 8)
        };
      })
    };
    var sys = '你把阅读生成历史压缩成一段中文长期摘要（150–300 字），概括：常用文章类型、主题、人物设定、'
      + '叙事结构、开头/结尾套路、未能融入的目标词。只输出一个合法 JSON 对象：{"summary":"..."}。'
      + '不要 markdown 围栏，不要额外解释。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.3, max_tokens: 800, timeout: 60000, retries: 0, task: 'compress', runId: opts.runId }).then(function (res) {
      return arCheckCompress(res.data);
    });
  }
  // 应用局部替换:old 必须能在原文精确匹配(段落内或整段),返回 { article, applied, missed }。
  function arApplyFixes(article, fixes) {
    var title = arArticleTitle(article);
    var paras = arParas(article);
    var applied = [], missed = [];
    for (var i = 0; i < (fixes || []).length; i++) {
      var f = fixes[i];
      if (!f || !f.old || f.new === undefined) continue;
      var done = false;
      var pIdx = +f.para;
      if (pIdx >= 0 && pIdx < paras.length && paras[pIdx].indexOf(f.old) >= 0) {
        paras[pIdx] = paras[pIdx].replace(f.old, f.new);
        applied.push({ para: pIdx, old: f.old, new: f.new });
        done = true;
      }
      if (!done) {
        for (var j = 0; j < paras.length; j++) {
          if (paras[j].indexOf(f.old) >= 0) {
            paras[j] = paras[j].replace(f.old, f.new);
            applied.push({ para: j, old: f.old, new: f.new });
            done = true;
            break;
          }
        }
      }
      if (!done) missed.push(f);
    }
    return { title: title, paragraphs: paras, applied: applied, missed: missed };
  }
  /* ---------------- 生成流程编排 ---------------- */
  function arAbortError() {
    var e = new Error('已取消');
    e.abort = true;
    return e;
  }
  function arIsAborted(runId) {
    return AR.cancelled || runId !== AR.runId;
  }
  function arGuard(runId) {
    if (arIsAborted(runId)) throw arAbortError();
  }
  function arSetProgress(text, runId) {
    if (runId !== undefined && arIsAborted(runId)) return;
    AR.progress = text;
    var el = $('#arProgressText');
    if (el) el.textContent = text;
    if (AR.minimized) showBgPill('gen', 'AI 生成中 · 查看', function () { arShowProgressSheet(); });
    arKeepAliveText(text);
  }
  function arFormDefaults() {
    var st = S.settings;
    return {
      strategy: AR_STRATEGIES[st.ai_read_strategy] ? st.ai_read_strategy : 'balanced',
      length: AR_LEN[st.ai_read_len] ? st.ai_read_len : 'auto',
      difficulty: AR_DIFFICULTY[st.ai_read_difficulty] ? st.ai_read_difficulty : 'moderate',
      density: AR_DENSITY[st.ai_read_density] ? st.ai_read_density : 'standard',
      type: AR_TYPES[st.ai_read_type] ? st.ai_read_type : 'auto',
      topic: '',
      mark: +st.ai_read_mark === 0 ? 0 : 1
    };
  }
  function arActiveForm() {
    if (!AR.form) AR.form = arFormDefaults();
    return AR.form;
  }
  function arCurrentTargets() {
    if (AR.targets && AR.targets.length) return AR.targets;
    if (AR.sel) return arSelectedWords();
    return AR.words || [];
  }
  // 用户改了参数就落盘成下次默认值(不改变「本次」的当前选择)。
  function arPersistForm(form) {
    form = form || arActiveForm();
    var st = S.settings;
    if (AR_STRATEGIES[form.strategy]) st.ai_read_strategy = form.strategy;
    if (AR_LEN[form.length]) st.ai_read_len = form.length;
    if (AR_DIFFICULTY[form.difficulty]) st.ai_read_difficulty = form.difficulty;
    if (AR_DENSITY[form.density]) st.ai_read_density = form.density;
    if (AR_TYPES[form.type]) st.ai_read_type = form.type;
    st.ai_read_mark = +form.mark === 0 ? 0 : 1;
    saveNow();
  }
  function arParamsFromForm(form) {
    form = form || arActiveForm();
    return {
      strategy: AR_STRATEGIES[form.strategy] ? form.strategy : 'balanced',
      length: AR_LEN[form.length] ? form.length : 'auto',
      difficulty: AR_DIFFICULTY[form.difficulty] ? form.difficulty : 'moderate',
      density: AR_DENSITY[form.density] ? form.density : 'standard',
      type: AR_TYPES[form.type] ? form.type : 'auto',
      topic: String(form.topic || '').trim(),
      mark: +form.mark === 0 ? 0 : 1
    };
  }
  function arSpecialMap(words) {
    var m = {};
    for (var i = 0; i < (words || []).length; i++) {
      if (words[i] && words[i].special) m[words[i].head] = words[i].special;
    }
    return m;
  }
  // 第一步:取词(墨墨只读 / 本地生词本),构建 NormalizedWord。
  function arLoadWords(forceRefresh, useLocal) {
    if (useLocal) {
      var localRaw = arLocalWords(30);
      var localWords = arBuildWords(localRaw, todayKey());
      return Promise.resolve({ dayKey: todayKey(), day: null, words: localWords, counts: arMmCounts(localWords), local: true });
    }
    return arMmTodayWords(!!forceRefresh).then(function (res) {
      var words = arBuildWords(res.words, res.dayKey);
      return { dayKey: res.dayKey, day: res.day, words: words, counts: arMmCounts(words), local: false };
    });
  }
  // 开始流程:获取今日词 → 分析词汇 → 生成方案 → 展示方案(可修改)。
  function arStartFlow(forceRefresh, useLocal) {
    if (AR.phase === 'fetch' || AR.phase === 'analyze' || AR.phase === 'plan') return;
    if (!aiKey()) {
      arNoKeySheet();
      return;
    }
    var runId = ++AR.runId;
    AR.cancelled = false;
    AR.phase = 'fetch';
    AR.error = '';
    AR.analysis = null; AR.plan = null; AR.draft = null;
    AR.targets = null; AR.groups = null; AR.groupMeta = null; AR.groupSource = '';
    AR.software = null; AR.aiReport = null; AR.patchInfo = null;
    AR.savedBook = null; AR.autoSaved = false;
    AR.calls = 0; AR.logs = [];
    AR.progress = '获取墨墨今日词汇…';
    AR.progressSheet = true;
    AR.minimized = false;
    hideBgPill('gen');
    showSheet(arProgressHTML('获取墨墨今日词汇…'));
    arLoadWords(forceRefresh, useLocal).then(function (res) {
      arGuard(runId);
      AR.dayKey = res.dayKey;
      AR.dayData = res.day;
      AR.words = res.words;
      AR.counts = res.counts;
      AR.useLocal = !!res.local;
      if (!res.words.length) {
        var e = new Error(useLocal
          ? '本地生词本里还没有可用的词，先读几篇并点几个不认识的词吧'
          : '今天还没有墨墨今日学习记录：可能还没学习、未打开墨墨 App 初始化或未开启自动同步。可以稍后重试，或改用本地生词本选词。');
        e.emptyWords = true;
        throw e;
      }
      arSelEnsure();
      var targets = arSelectedWords();
      if (!targets.length) {
        var es = new Error('还没有选择目标词，请先在面板里勾选至少 1 个词，或点「随机选词」。');
        es.emptySel = true;
        throw es;
      }
      AR.targets = targets;
      AR.groups = arGroupSplit(targets);
      AR.groupMeta = [];
      AR.groupSource = 'local';
      AR.phase = 'analyze';
      arKeepAlive(true, '正在分析词汇…');
      arSetProgress('分析词汇特点与主题倾向（' + targets.length + ' 词）…', runId);
      return arMemoryRead().then(function (mem) {
        arGuard(runId);
        AR.memory = mem;
        AR.memoryBrief = arMemoryBrief(mem);
        return arAiAnalyze(targets, AR.dayKey, AR.memoryBrief, { runId: runId }).catch(function (err) {
          if (arIsAborted(runId) || (err && err.abort)) throw err;
          // 只有输出了内容但格式/结构异常才用本地默认分析继续;空正文、网络或鉴权错误照常报错。
          if (err && (err.format || err.schema)) return arFallbackAnalysis(targets);
          throw err;
        });
      });
    }).then(function (analysis) {
      arGuard(runId);
      AR.analysis = analysis;
      AR.phase = 'plan';
      arSetProgress('生成推荐方案…', runId);
      AR.phase = 'wait';
      arKeepAlive(false, '');
      if (AR.minimized) {
        AR.minimized = false;
        showBgPill('gen', 'AI 方案已就绪 · 查看', function () { hideBgPill('gen'); arShowPlanSheet(); });
        notify('AI 方案已就绪，点浮条查看');
      } else {
        hideBgPill('gen');
        arShowPlanSheet();
      }
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) {
        arHandleCancelled();
        return;
      }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      if (wasMin && !(err && (err.emptyWords || err.emptySel))) {
        notify('生成方案失败：' + arFriendlyError(err));
        return;
      }
      if (err && err.emptyWords) {
        arEmptyWordsSheet(AR.error);
      } else if (err && err.emptySel) {
        showErrorSheet('还没选词', AR.error);
      } else {
        showErrorSheet('没能生成方案', arFriendlyError(err));
      }
    });
  }
  function arFriendlyError(err) {
    var msg = String((err && err.message) || err || '请稍后再试');
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      return '网络连接失败，请检查网络后重试；浏览器里直连被拦截时请用 App';
    }
    return msg;
  }
  function arNoKeySheet() {
    showInfoSheet('还没有设置 AI API Key', '请先到「我的 → 设置 → 数据与 API Key」填写 Base URL、模型和 API Key，再回来生成。', function () {
      go('set-data');
    });
  }
  function arEmptyWordsSheet(msg) {
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">今天还没有墨墨学习记录</div>'
      + '<div class="confirm-text">' + esc(msg) + '</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn primary" data-ar-act="start-local">用本地生词本</button>'
      + '<button class="btn soft" data-ar-act="retry">重试</button>'
      + '</div>'
      + '<div class="sheet-note">在墨墨 App 开启「自动同步」并打开一次 App 后，今日词会更完整。</div>');
  }
  function arHandleCancelled() {
    var wasMin = AR.minimized;
    AR.phase = 'cancelled';
    AR.progressSheet = false;
    AR.minimized = false;
    arKeepAlive(false, '');
    hideBgPill('gen');
    if (wasMin) { notify('已取消生成'); return; }
    showInfoSheet('已取消生成', '后续请求已停止，已缓存的分析结果会保留。');
  }
  // 取消当前生成:停止后续调用(JS 忽略在途回调)。
  function arCancel() {
    if (AR.phase === 'idle' || AR.phase === 'done' || AR.phase === 'error' || AR.phase === 'cancelled') {
      AR.cancelled = true;
      return;
    }
    AR.cancelled = true;
    AR.runId++;
    if (AR.abort && AR.abort.abort) { try { AR.abort.abort(); } catch (e) {} }
    AR.phase = 'cancelled';
    arHandleCancelled();
  }
  // 多篇并发生成:最多 AR_CONCURRENCY 篇同时跑(每篇内部仍是 规划→生成→复查),结果保持原分组顺序。
  function arGenerateGroups(groups, base) {
    var total = groups.length;
    var completed = 0;
    var limit = Math.max(1, Math.min(AR_CONCURRENCY, total));
    return arMapPool(groups, limit, function (group, gi) {
      return arRunGroup({
        runId: base.runId, params: base.params, forceArt: base.forceArt,
        memoryBrief: base.memoryBrief, group: group, gi: gi, total: total,
        analysis: base.analysis, rewritten: base.rewritten
      }).then(function (part) {
        completed++;
        if (total > 1 && completed < total && !arIsAborted(base.runId)) {
          arSetProgress('并发生成 ' + total + ' 篇 · 已完成 ' + completed + '/' + total + ' 篇…', base.runId);
        }
        return { ok: true, part: part };
      }, function (err) {
        return { ok: false, err: err };
      });
    }, base.runId).then(function (arr) {
      var parts = [], failed = [];
      for (var i = 0; i < arr.length; i++) {
        var r = arr[i] || {};
        if (r.ok && r.part) parts.push(r.part);
        else if (!r.ok) failed.push({ gi: i, err: r.err, error: String((r.err && r.err.message) || r.err) });
      }
      for (var f = 0; f < failed.length; f++) {
        if (failed[f].err && failed[f].err.abort) throw failed[f].err;
      }
      if (base.runId !== undefined && arIsAborted(base.runId)) throw arAbortError();
      return { parts: parts, failed: failed };
    });
  }
  // 根据方案生成:规划(缓存) → 生成 → 软件检查 → AI 复查 → 局部修正 → 展示结果。
  // 选中的词超过 AR_GROUP_MAX 时自动拆成多篇系列文章,多篇并发后合并、自动保存。
  function arGenerateFlow(params, forceArt, runIdOverride) {
    if (!AR.words || !AR.words.length) { arStartFlow(false, AR.useLocal); return; }
    var allTargets = arCurrentTargets();
    if (!allTargets.length) {
      showErrorSheet('还没选词', '请先在面板里勾选至少 1 个词，或点「随机选词」。');
      return;
    }
    var runId = runIdOverride === undefined ? (++AR.runId) : runIdOverride;
    if (runIdOverride === undefined) AR.cancelled = false;
    AR.error = '';
    AR.userParams = params;
    AR.phase = 'generate';
    AR.progressSheet = true;
    AR.seriesPartial = null;
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.minimized = false;
    hideBgPill('gen');
    arKeepAlive(true, '正在生成 AI 文章…');
    showSheet(arProgressHTML('规划词汇分布…'));
    var groups = arGroupsFor(allTargets);
    if (groups !== AR.groups) { AR.groupMeta = []; AR.groupSource = 'local'; }
    AR.targets = allTargets;
    AR.groups = groups;
    var memoryBrief = AR.memoryBrief || { recent: [], longterm: '' };
    return arGenerateGroups(groups, {
      runId: runId, params: params, forceArt: forceArt, memoryBrief: memoryBrief, analysis: AR.analysis
    }).then(function (res) {
      arGuard(runId);
      if (res.failed.length && res.parts.length) {
        AR.seriesPartial = { error: res.failed[0].error, failedAt: res.failed[0].gi + 1,
          failedCount: res.failed.length, total: groups.length };
      }
      if (!res.parts.length) throw (res.failed[0] && res.failed[0].err) || new Error('生成失败');
      AR.phase = 'done';
      AR.progressSheet = false;
      var draft = arBuildDraft(res.parts, params, groups.length);
      AR.draft = draft;
      AR.plan = draft.plan;
      AR.software = draft.software;
      AR.aiReport = draft.aiReport;
      AR.patchInfo = draft.patchInfo;
      // 生成完即自动保存进 AI 阅读,用户不用再点保存。
      return arAutoSaveDraft(draft).catch(function () { return null; }).then(function () {
        arKeepAlive(false, '');
        if (AR.minimized) {
          AR.minimized = false;
          showBgPill('gen', 'AI 文章已生成 · 查看', function () { hideBgPill('gen'); arShowResultSheet(); });
          notify('AI 文章已生成，已自动保存到 AI 阅读');
        } else {
          hideBgPill('gen');
          arShowResultSheet();
        }
        if (AR.seriesPartial) {
          notify(AR.seriesPartial.failedCount > 1
            ? ('有 ' + AR.seriesPartial.failedCount + ' 篇生成失败，已保留其余文章')
            : ('第 ' + AR.seriesPartial.failedAt + '/' + AR.seriesPartial.total + ' 篇生成失败，已保留前面的文章'));
        }
      });
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) {
        arHandleCancelled();
        return;
      }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      // 已生成的文章不丢弃:进入结果页并标注问题。
      if (AR.draft && AR.draft.article) {
        AR.aiReport = AR.aiReport || { error: AR.error };
        if (wasMin) notify('复查没完成，文章已保留');
        else arShowResultSheet();
      } else if (wasMin) {
        notify('生成失败：' + arFriendlyError(err));
      } else {
        showErrorSheet('生成失败', arFriendlyError(err));
      }
    });
  }
  function arBuildDraft(parts, params, groupCount) {
    var dayKey = AR.dayKey || todayKey();
    var allTargets = [];
    for (var i = 0; i < parts.length; i++) {
      var ts = parts[i].targets || [];
      for (var j = 0; j < ts.length; j++) allTargets.push(ts[j]);
    }
    if (parts.length === 1) {
      var p0 = parts[0];
      return {
        id: 'ar-' + Date.now().toString(36),
        title: p0.article.title,
        article: p0.article,
        software: p0.software,
        aiReport: p0.aiReport,
        patchInfo: p0.patchInfo,
        plan: p0.plan,
        params: params,
        dayKey: dayKey,
        targets: p0.targets,
        createdAt: Date.now(),
        cachedHit: !!p0.cachedHit,
        rewritten: !!p0.rewritten
      };
    }
    var first = parts[0];
    var seriesTitle = '系列阅读（' + parts.length + ' 篇）';
    return {
      id: 'ar-' + Date.now().toString(36),
      series: true,
      seriesTitle: seriesTitle,
      title: seriesTitle,
      parts: parts,
      article: first.article,
      software: first.software,
      aiReport: first.aiReport,
      patchInfo: first.patchInfo,
      plan: first.plan,
      params: params,
      dayKey: dayKey,
      targets: allTargets,
      groupCount: groupCount || parts.length,
      createdAt: Date.now()
    };
  }
  // 规划失败时的本地兜底方案:用分析推荐 + 用户参数 + 本组词直接组一份可用的 plan。
  function arFallbackPlan(analysis, params, group) {
    params = params || {};
    var rec = (analysis && analysis.recommended) || {};
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((group || []).length);
    var lr = AR_LEN[lenKey] || AR_LEN.short;
    var type = params.type && params.type !== 'auto' ? params.type : (AR_TYPES[rec.type] ? rec.type : 'story');
    return {
      chosenType: type,
      topic: String(params.topic || rec.topic || '日常阅读').trim(),
      titleDirection: String(rec.titleDirection || ''),
      narrative: String(rec.narrative || ''),
      length: lenKey,
      difficulty: AR_DIFFICULTY[params.difficulty] ? params.difficulty : (AR_DIFFICULTY[rec.difficulty] ? rec.difficulty : 'moderate'),
      density: AR_DENSITY[params.density] ? params.density : 'standard',
      strategy: AR_STRATEGIES[params.strategy] ? params.strategy : 'balanced',
      targetWords: (group || []).map(function (t) {
        return { word: t.word, head: t.head, role: 'core', repetitions: 1, senseIndex: 0 };
      }),
      newWordSlots: [],
      outline: [],
      expectedWords: Math.round((lr.min + lr.max) / 2),
      notes: 'AI 规划输出异常，已按当前设置自动生成方案'
    };
  }
  // 生成单篇(一组目标词):规划(缓存) → 生成 → 复查修正 → 缓存。返回 part。
  function arRunGroup(st) {
    var group = st.group, params = st.params, memoryBrief = st.memoryBrief;
    var runId = st.runId, total = st.total, gi = st.gi;
    var prefix = total > 1 ? ('第 ' + (gi + 1) + '/' + total + ' 篇 · ') : '';
    var analysis = total > 1 ? arAnalysisForTargets(st.analysis, group) : (st.analysis || {});
    var budget = arBudget(params, group);
    var planKey = 'plan:' + arHash(JSON.stringify({
      an: arHash(JSON.stringify(analysis || {})),
      p: arParamsBrief(params),
      budget: budget,
      heads: group.map(function (t) { return t.head; }),
      mem: (memoryBrief.longterm || '') + '|' + (memoryBrief.recent || []).map(function (r) { return (r.title || '') + '/' + (r.topic || ''); }).join(',')
    }));
    var artKey = 'art:' + arHash(JSON.stringify({
      planKey: planKey, model: aiModel(), prompt: AR_PROMPT_VERSION, force: st.forceArt ? Date.now() : 0
    }));
    // 并发时每组各存各的 plan 和调用次数,不能共用 AR.plan / AR.calls。
    var localPlan = null;
    var callBox = { n: 0 };
    var gst = {
      runId: runId, params: params, targets: group, budget: budget, analysis: analysis,
      planKey: planKey, artKey: artKey, memoryBrief: memoryBrief,
      callBox: callBox, prefix: prefix, forceArt: !!st.forceArt, rewritten: !!st.rewritten
    };
    function makePart(out) {
      return {
        title: out.article.title,
        article: out.article,
        software: out.software,
        aiReport: out.aiReport,
        patchInfo: out.patchInfo,
        plan: localPlan || AR.plan,
        targets: group.map(function (t) { return { word: t.word, head: t.head, learnedSense: t.learnedSense }; }),
        cachedHit: !!out.cachedHit,
        rewritten: !!gst.rewritten
      };
    }
    return Promise.resolve().then(function () {
      if (st.forceArt) return null;
      return arCacheGet(artKey);
    }).then(function (hit) {
      arGuard(runId);
      if (hit && hit.draft) {
        var cached = hit.draft;
        cached.cachedHit = true;
        return cached;
      }
      return arCacheGet(planKey).then(function (ph) {
        arGuard(runId);
        if (ph) { localPlan = ph; return ph; }
        arSetProgress(prefix + 'AI 规划目标词分布与结构…', runId);
        callBox.n++;
        return arAiPlan(analysis, params, budget, group, memoryBrief, { runId: runId }).then(function (plan) {
          localPlan = plan;
          arCachePut(planKey, plan).catch(function () {});
          return plan;
        }).catch(function (err) {
          if (arIsAborted(runId) || (err && err.abort)) throw err;
          // 只有输出了内容但格式/结构异常才用本地兜底方案继续生成;空正文、网络或鉴权错误照常报错。
          if (err && (err.format || err.schema)) return arFallbackPlan(analysis, params, group);
          throw err;
        });
      }).then(function (plan) {
        arGuard(runId);
        localPlan = plan;
        AR.plan = plan;
        AR.phase = 'generate';
        arSetProgress(prefix + (gst.rewritten ? '正在重新生成文章…' : '正在生成文章…'), runId);
        callBox.n++;
        return arAiGenerate(plan, group, params, memoryBrief, { runId: runId });
      }).then(function (article) {
        arGuard(runId);
        return arReviewAndPatch(article, gst);
      }).then(function (out) {
        if (!out) return null;
        var part = makePart(out);
        var cacheObj = { plan: localPlan || AR.plan, software: out.software, aiReport: out.aiReport, patchInfo: out.patchInfo, draft: part };
        arCachePut(artKey, cacheObj).catch(function () {});
        return part;
      });
    });
  }
  // 软件检查 → AI 复查 → 应用可精确匹配的局部修正 → 必要时局部修正调用 → 重新软件检查。
  function arReviewAndPatch(article, st) {
    var params = st.params, targets = st.targets;
    var opts = { special: arSpecialMap(targets) };
    var software = arCheckArticle(article, targets, params, opts);
    AR.phase = 'check';
    AR.software = software;
    arSetProgress('软件检查：长度、生词率、覆盖率…', st.runId);
    AR.phase = 'review';
    arSetProgress('AI 质量复查…', st.runId);
    var artHash = arHash(JSON.stringify({ t: article.title, p: article.paragraphs, heads: targets.map(function (t) { return t.head; }) }));
    var reviewKey = 'review:' + arHash(JSON.stringify({ art: artHash, model: aiModel(), prompt: AR_PROMPT_VERSION }));
    return arGuardThen(st.runId, arCacheGet(reviewKey)).then(function (hit) {
      arGuard(st.runId);
      if (hit) return hit;
      if (st.callBox) st.callBox.n++;
      return arAiReview(article, targets, params, software, { runId: st.runId }).then(function (rev) {
        arCachePut(reviewKey, rev).catch(function () {});
        return rev;
      }).catch(function (err) {
        if (arIsAborted(st.runId) || (err && err.abort)) throw err;
        // 复查失败不丢弃文章,记录错误继续保存。
        return { error: String((err && err.message) || err), verdict: 'review_failed', targets: [], grammar: { ok: true, issues: [] },
          coherence: { score: 0, issues: [] }, difficulty: { actual: '', ok: true, comment: '' },
          learningValue: { score: 0, comment: '' }, metrics: {}, fixes: [] };
      });
    }).then(function (rev) {
      arGuard(st.runId);
      var patchInfo = { applied: [], missed: [], source: '' };
      var curArticle = article, curSoftware = software;
      if (rev && !rev.error && rev.fixes && rev.fixes.length) {
        var res = arApplyFixes(curArticle, rev.fixes);
        if (res.applied.length) {
          curArticle = { title: res.title, paragraphs: res.paragraphs };
          patchInfo.applied = res.applied;
          patchInfo.missed = res.missed;
          patchInfo.source = 'review';
          curSoftware = arCheckArticle(curArticle, targets, params, opts);
        }
        // 复查给的问题都匹配不到原文时,允许发起一次局部修正调用(每篇不超过 5 次)。
        if (res.missed.length && !res.applied.length && ((st.callBox ? st.callBox.n : 0) < 5) && aiKey() && !arIsAborted(st.runId)) {
          AR.phase = 'patch';
          arSetProgress('局部修正中…', st.runId);
          if (st.callBox) st.callBox.n++;
          return arAiPatch(curArticle, res.missed, targets, { runId: st.runId }).then(function (pd) {
            arGuard(st.runId);
            var pres = arApplyFixes(curArticle, pd.fixes || []);
            if (pres.applied.length) {
              curArticle = { title: pd.title || pres.title, paragraphs: pres.paragraphs };
              patchInfo.applied = pres.applied;
              patchInfo.missed = pres.missed;
              patchInfo.source = 'patch';
              curSoftware = arCheckArticle(curArticle, targets, params, opts);
            }
            return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
          }).catch(function (err) {
            if (arIsAborted(st.runId) || (err && err.abort)) throw err;
            return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
          });
        }
      }
      return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
    });
  }
  function arGuardThen(runId, p) {
    return p.then(function (v) { arGuard(runId); return v; }, function (e) { throw e; });
  }
  // 重写一次:复用分析/方案,跳过文章缓存,最多重新生成 1 次(用户手动点击可再次触发)。
  function arRewrite() {
    var allTargets = arCurrentTargets();
    if (!AR.words || !AR.words.length || !AR.userParams || !allTargets.length) {
      arStartFlow(false, AR.useLocal);
      return;
    }
    var params = AR.userParams;
    var runId = ++AR.runId;
    AR.cancelled = false;
    AR.phase = 'generate';
    // 重写时把上一轮自动保存的文章和记忆移除,避免留下重复文章。
    if (AR.autoSaved && AR.savedBook) arRemoveAutoSaved(AR.savedBook).catch(function () {});
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.draft = null;
    AR.seriesPartial = null;
    AR.progressSheet = true;
    AR.minimized = false;
    hideBgPill('gen');
    arKeepAlive(true, '正在重新生成文章…');
    showSheet(arProgressHTML('重新生成文章…'));
    var groups = arGroupsFor(allTargets);
    if (groups !== AR.groups) { AR.groupMeta = []; AR.groupSource = 'local'; }
    AR.groups = groups;
    var memoryBrief = AR.memoryBrief || { recent: [], longterm: '' };
    return arGenerateGroups(groups, {
      runId: runId, params: params, forceArt: true, memoryBrief: memoryBrief,
      analysis: AR.analysis, rewritten: true
    }).then(function (res) {
      arGuard(runId);
      if (res.failed.length && res.parts.length) {
        AR.seriesPartial = { error: res.failed[0].error, failedAt: res.failed[0].gi + 1,
          failedCount: res.failed.length, total: groups.length };
      }
      if (!res.parts.length) throw (res.failed[0] && res.failed[0].err) || new Error('生成失败');
      AR.phase = 'done';
      AR.progressSheet = false;
      var draft = arBuildDraft(res.parts, params, groups.length);
      draft.rewritten = true;
      AR.draft = draft;
      AR.plan = draft.plan;
      AR.software = draft.software;
      AR.aiReport = draft.aiReport;
      AR.patchInfo = draft.patchInfo;
      return arAutoSaveDraft(draft).catch(function () { return null; }).then(function () {
        arKeepAlive(false, '');
        if (AR.minimized) {
          AR.minimized = false;
          showBgPill('gen', 'AI 文章已生成 · 查看', function () { hideBgPill('gen'); arShowResultSheet(); });
          notify('AI 文章已重新生成，已自动保存到 AI 阅读');
        } else {
          hideBgPill('gen');
          arShowResultSheet();
        }
        if (AR.seriesPartial) {
          notify(AR.seriesPartial.failedCount > 1
            ? ('有 ' + AR.seriesPartial.failedCount + ' 篇生成失败，已保留其余文章')
            : ('第 ' + AR.seriesPartial.failedAt + '/' + AR.seriesPartial.total + ' 篇生成失败，已保留前面的文章'));
        }
      });
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) { arHandleCancelled(); return; }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      if (AR.draft && AR.draft.article) { if (!wasMin) arShowResultSheet(); }
      else if (wasMin) notify('重写失败：' + arFriendlyError(err));
      else showErrorSheet('重写失败', arFriendlyError(err));
    });
  }
  /* ---------------- UI:入口与参数面板 ---------------- */
  function arSegHTML(kind, cur, options) {
    var html = '<div class="seg ar-seg">';
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      html += '<button type="button" class="' + (o[0] === cur ? 'on' : '') + '" data-ar-seg="' + kind
        + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }
    return html + '</div>';
  }
  function arChipsHTML(kind, cur, options) {
    var html = '<div class="chips ar-chips">';
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      html += '<button type="button" class="chip' + (o[0] === cur ? ' on' : '') + '" data-ar-chip="' + kind
        + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }
    return html + '</div>';
  }
  function arTodayLineHTML() {
    var c = AR.counts;
    if (AR.useLocal) {
      return '词源：本地生词本 · 共 ' + ((AR.words && AR.words.length) || 0) + ' 词';
    }
    if (!c) return '词源：墨墨今日学习记录（尚未获取）';
    return '词源：墨墨今日学习 · 新学 ' + c.today_new + ' · 复习 ' + c.today_review
      + ' · 待复习 ' + c.today_unfinished + ' · 共 ' + c.total + ' 词';
  }
  function arOpenPanel() {
    if (!aiKey()) { arNoKeySheet(); return; }
    // 后台生成中再点 AI 按钮:直接回到进度界面,不要把进行中的任务重置成 idle。
    if (arPhaseActive()) { arShowProgressSheet(); return; }
    AR.minimized = false; hideBgPill('gen');
    if (!mmBound() && !AR.words.length) {
      // 仍可打开面板,提示绑定墨墨或使用本地生词本。
    }
    AR.phase = 'idle';
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.draft = null;
    AR.form = arFormDefaults();
    AR.words = AR.words || [];
    AR.advancedOpen = false;
    arSelEnsure();
    arShowPanelSheet();
    if (!AR.words.length) arRefreshWordsForPanel();
  }
  function arRefreshWordsForPanel(forceArg) {
    var force = forceArg === undefined ? !!AR.forceNext : !!forceArg;
    AR.forceNext = false;
    if (AR.refreshing) return;
    AR.refreshing = true;
    var box = $('#arTodayLine');
    if (box) box.textContent = '正在获取今日词汇…';
    var rbtn = document.querySelector('[data-ar-act="refresh"]');
    if (rbtn) { rbtn.disabled = true; rbtn.textContent = '刷新中…'; }
    var finishBtn = function () {
      AR.refreshing = false;
      var b2 = document.querySelector('[data-ar-act="refresh"]');
      if (b2) { b2.disabled = false; b2.textContent = '刷新今日词'; }
    };
    arLoadWords(force, false).then(function (res) {
      AR.dayKey = res.dayKey;
      AR.dayData = res.day;
      AR.words = res.words;
      AR.counts = res.counts;
      AR.useLocal = false;
      AR.targets = null;
      AR.groups = null;
      AR.groupMeta = null;
      AR.groupSource = '';
      AR.sel = null;
      arSelEnsure();
      var el = $('#arTodayLine');
      if (el) el.textContent = arTodayLineHTML();
      var hint = $('#arWordsHint');
      if (hint) {
        hint.textContent = res.words.length ? '' : '今天还没有墨墨学习记录，可以重试或用本地生词本选词。';
      }
      var localBtn = $('#arLocalBtn');
      if (localBtn) localBtn.classList.remove('hidden');
      arSelSyncUI();
      finishBtn();
      notify(res.words.length ? ('今日词已刷新，共 ' + res.words.length + ' 词') : '今天还没有墨墨学习记录');
    }).catch(function (err) {
      var msg = String((err && err.message) || err || '请稍后重试');
      // 刷新失败保留原来的词表,只提示错误;首次加载失败才清空。
      if (!(AR.words || []).length) {
        AR.counts = null;
        AR.sel = null;
      }
      var el = $('#arTodayLine');
      if (el) el.textContent = (AR.words && AR.words.length) ? arTodayLineHTML() : '获取今日词失败';
      var hint = $('#arWordsHint');
      if (hint) hint.textContent = msg;
      arSelSyncUI();
      finishBtn();
      notify('刷新失败：' + msg);
    });
  }
  function arSelHintText() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var n = sel.seq.length;
    if (!total) return '';
    if (!n) return '还没有选中目标词，至少选 1 个。';
    var est = Math.max(1, Math.ceil(n / AR_GROUP_MAX));
    var line = '已选 ' + n + ' 词，将生成 ' + est + ' 篇（每篇最多 ' + AR_GROUP_MAX + ' 词）。';
    if (total > AR_MAX_WORDS) {
      line = '词库共 ' + total + ' 词，最多选 ' + AR_MAX_WORDS + ' 词（' + AR_MAX_GROUPS + ' 篇 × ' + AR_GROUP_MAX + ' 词）；' + line;
    }
    return line;
  }
  // 不常用/已掌握:熟悉度为 mastered,或词频排名很靠后(生僻)。
  function arSelIsRare(w) {
    if (!w) return false;
    if (w.familiarity && w.familiarity.level === 'mastered') return true;
    var rec = S && S.words ? S.words[w.head] : null;
    if (rec && (+rec.st === WELLKNOWN || +rec.st === IGNORED)) return true;
    // 词频排名靠后(>20000)才算生僻,常见考试词(如 abandon 14530)不折叠。
    return !!(+w.rank && +w.rank > 20000);
  }
  function arSelDetailOn() { return !!+((S.settings || {}).ai_read_sel_detail); }
  function arSelRareOpen() { return !!+((S.settings || {}).ai_read_sel_rare_open); }
  function arSelChipHTML(w, on, detail) {
    var sense = '';
    if (detail) {
      sense = (w.learnedSense && w.learnedSense.text) || (w.senses && w.senses[0] && w.senses[0].text) || '';
      if (w.phonetic) sense = '/' + w.phonetic + '/ ' + sense;
    }
    return '<label class="ar-sel-chip' + (on ? ' on' : '') + (detail ? ' detail' : '') + '">'
      + '<input type="checkbox" data-ar-sel-head="' + esc(w.head) + '"' + (on ? ' checked' : '') + '>'
      + '<span>' + esc(w.word) + '</span>'
      + (detail ? '<em>' + esc(sense || '词典未收录') + '</em>' : '')
      + (w.source ? '<i>' + esc(arSourceShort(w.source)) + '</i>' : '')
      + '</label>';
  }
  function arSelListHTML() {
    var sel = arSelEnsure();
    var words = AR.words || [];
    if (!words.length) return '<span class="set-hint">暂无词汇</span>';
    var detail = arSelDetailOn();
    var rareOpen = arSelRareOpen();
    var main = [], rare = [];
    for (var i = 0; i < words.length; i++) {
      if (arSelIsRare(words[i])) rare.push(words[i]);
      else main.push(words[i]);
    }
    var html = '';
    for (var m = 0; m < main.length; m++) html += arSelChipHTML(main[m], !!sel.picked[main[m].head], detail);
    if (rare.length) {
      html += '<button type="button" class="ar-sel-more' + (rareOpen ? ' open' : '') + '" data-ar-act="sel-rare-toggle">'
        + '不常用 / 已掌握（' + rare.length + '）' + (rareOpen ? ' ▴' : ' ▾') + '</button>';
      if (rareOpen) {
        for (var r = 0; r < rare.length; r++) html += arSelChipHTML(rare[r], !!sel.picked[rare[r].head], detail);
      }
    }
    return html;
  }
  // 只刷新选词区,避免拖动滑块/勾选时整块面板重绘导致滚动跳动。
  // 词表签名变化(刷新后词不同但数量相同)或折叠状态变化时必须整块重建。
  function arSelWordsSig() {
    return (AR.words || []).map(function (w) { return w.head; }).join(',')
      + '|' + (arSelDetailOn() ? 1 : 0) + '|' + (arSelRareOpen() ? 1 : 0);
  }
  function arSelSyncUI() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var maxSel = Math.min(total, AR_MAX_WORDS);
    var count = $('#arSelCount');
    if (count) count.textContent = '已选 ' + sel.seq.length + ' / ' + total;
    var hint = $('#arSelHint');
    if (hint) hint.textContent = arSelHintText();
    var range = $('#arSelRange');
    if (range) {
      range.max = String(maxSel || 0);
      range.value = String(sel.seq.length);
      range.disabled = !total;
    }
    var list = $('#arSelList');
    if (list) {
      var sig = arSelWordsSig();
      if (list.getAttribute('data-sig') === sig) {
        var boxes = list.querySelectorAll('input[data-ar-sel-head]');
        for (var i = 0; i < boxes.length; i++) {
          var on = !!sel.picked[boxes[i].dataset.arSelHead];
          boxes[i].checked = on;
          var lab = boxes[i].parentNode;
          if (lab && lab.classList) lab.classList.toggle('on', on);
        }
      } else {
        list.innerHTML = arSelListHTML();
        list.setAttribute('data-sig', sig);
        list.classList.toggle('detail', arSelDetailOn());
      }
    }
    var dbtn = document.querySelector('[data-ar-act="sel-detail-toggle"]');
    if (dbtn) {
      dbtn.classList.toggle('on', arSelDetailOn());
      dbtn.textContent = arSelDetailOn() ? '收起详情' : '展开详情';
    }
    var allBtn = document.querySelector('[data-ar-act="sel-all"]');
    if (allBtn) allBtn.classList.toggle('on', maxSel > 0 && sel.seq.length === maxSel);
  }
  function arSelBlockHTML() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var max = Math.min(total, AR_MAX_WORDS);
    var picked = sel.seq.length;
    return '<div class="ai-label"><b>目标词</b><span id="arSelCount">已选 ' + picked + ' / ' + total + '</span></div>'
      + '<div class="ar-sel-bar">'
      + '<input type="range" class="ar-sel-range" id="arSelRange" min="0" max="' + max + '" value="' + picked + '"'
      + (max ? '' : ' disabled') + ' data-ar-range="sel" aria-label="选择目标词数量">'
      + '<div class="ar-sel-acts">'
      + '<button type="button" class="chip' + (max > 0 && picked === max ? ' on' : '') + '" data-ar-act="sel-all">全选</button>'
      + '<button type="button" class="chip" data-ar-act="sel-none">清空</button>'
      + '<button type="button" class="chip" data-ar-act="sel-random">随机选词</button>'
      + '<button type="button" class="chip' + (arSelDetailOn() ? ' on' : '') + '" data-ar-act="sel-detail-toggle">'
      + (arSelDetailOn() ? '收起详情' : '展开详情') + '</button>'
      + '</div></div>'
      + '<div class="set-hint" id="arSelHint">' + esc(arSelHintText()) + '</div>'
      + '<div class="ar-sel-list' + (arSelDetailOn() ? ' detail' : '') + '" id="arSelList" data-sig="' + esc(arSelWordsSig()) + '">' + arSelListHTML() + '</div>';
  }
  function arShowPanelSheet() {
    var f = arActiveForm();
    var adv = !!AR.advancedOpen;
    arSelEnsure();
    var html = '<div class="sheet-grip"></div>'
      + '<div class="confirm-title">AI 阅读文章</div>'
      + '<div class="ar-today" id="arTodayLine">' + esc(AR.words && AR.words.length ? arTodayLineHTML() : '正在获取今日词汇…') + '</div>'
      + '<div class="set-hint" id="arWordsHint">' + esc(AR.words && AR.words.length ? '' : '') + '</div>'
      + arSelBlockHTML()
      + '<div class="ai-label"><b>生成策略</b><span>默认均衡阅读</span></div>'
      + arChipsHTML('strategy', f.strategy, [
        ['balanced', '均衡阅读'], ['vocab', '词汇强化'], ['challenge', '阅读挑战'],
        ['easy', '轻松阅读'], ['deep', '深度理解']
      ])
      + '<div class="ar-strategy-note">' + esc(AR_STRATEGIES[f.strategy].rule) + '</div>'
      + '<div class="ai-label"><b>文章类型</b><span>可自动推荐</span></div>'
      + arChipsHTML('type', f.type, [
        ['auto', '自动推荐'], ['story', '故事'], ['science', '科普'],
        ['history', '历史'], ['biography', '人物传记'], ['argument', '议论文']
      ])
      + '<div class="ai-label"><b>文章主题</b><span>留空由 AI 推荐</span></div>'
      + '<input class="field" id="arTopicInput" maxlength="60" placeholder="选填，例如：退休教师重新规划生活" value="' + esc(f.topic) + '">'
      + '<button type="button" class="ar-adv-toggle" data-ar-act="adv-toggle">'
      + (adv ? '收起高级设置 ▴' : '高级设置：长度 / 难度 / 生词密度 / 标记 ▾') + '</button>'
      + '<div class="ar-adv' + (adv ? '' : ' hidden') + '" id="arAdvBox">'
      + '<div class="ai-label"><b>文章长度</b><span>自动按目标词数推荐</span></div>'
      + arChipsHTML('length', f.length, [['auto', '自动'], ['short', '短篇 300–400'], ['medium', '中篇 500–700'], ['long', '长篇 800–1200']])
      + '<div class="ai-label"><b>阅读难度</b><span>与生词密度分开</span></div>'
      + arChipsHTML('difficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']])
      + '<div class="ai-label"><b>生词密度</b><span>低 2–4% / 标准 4–7% / 高 7–10%</span></div>'
      + arChipsHTML('density', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']])
      + '<div class="set-row"><div class="set-label">目标词标记<div class="set-hint">'
      + '开启为词汇复习模式，关闭为阅读模式（阅读时可切换）</div></div>'
      + '<label class="switch"><input type="checkbox" id="arMarkSw"' + (f.mark ? ' checked' : '') + '><i></i></label></div>'
      + '</div>'
      + '<div class="sheet-actions">'
      + '<button type="button" class="btn primary wide" data-ar-act="start">获取今日词并生成方案</button>'
      + '<button type="button" class="btn soft" data-ar-act="refresh">刷新今日词</button>'
      + '<button type="button" class="btn ghost" data-ar-act="start-local" id="arLocalBtn">用本地生词本</button>'
      + '</div>'
      + '<div class="sheet-note">只读取墨墨今日词，不修改墨墨学习计划；API Key 与 Token 只存本机。</div>';
    sheetDirty = false;
    showSheet(html);
  }
  /* ---------------- UI:推荐方案 ---------------- */
  function arShowPlanSheet() {
    AR.minimized = false;
    hideBgPill('gen');
    var a = AR.analysis || {};
    var rec = a.recommended || {};
    var f = arActiveForm();
    var words = AR.targets && AR.targets.length ? AR.targets : arSelectedWords();
    var groups = AR.groups && AR.groups.length ? AR.groups : arGroupSplit(words);
    var typeOpts = [['auto', '自动推荐'], ['story', '故事'], ['science', '科普'], ['history', '历史'], ['biography', '人物传记'], ['argument', '议论文']];
    var cands = a.typeCandidates || [];
    var candHTML = '';
    if (cands.length) {
      candHTML = '<div class="ar-cands">' + cands.slice(0, 4).map(function (c, ci) {
        return '<div class="ar-cand' + (ci === 0 ? ' top' : '') + '"><span>' + esc(c.type) + '</span><b>' + Math.round(+c.score || 0) + '%</b>'
          + '<small>' + esc(c.reason || '') + '</small></div>';
      }).join('') + '</div>';
    }
    var hard = a.hardWords || [];
    var hardHTML = hard.length ? '<div class="set-hint">难融入词：' + hard.slice(0, 6).map(function (h) {
      return esc(h.word) + (h.reason ? '（' + esc(h.reason) + '）' : '');
    }).join('、') + '</div>' : '';
    var wordChips = '';
    for (var i = 0; i < words.length && i < 40; i++) {
      var w = words[i];
      wordChips += '<span class="ar-wchip" title="' + esc((w.learnedSense && w.learnedSense.text) || '') + '">'
        + esc(w.word) + '<i>' + esc(arSourceShort(w.source)) + '</i></span>';
    }
    var seriesHTML = '';
    if (groups.length > 1) {
      seriesHTML = '<div class="ai-label"><b>固定分组</b><span>'
        + words.length + ' 词 → ' + groups.length + ' 篇系列</span></div>'
        + '<div class="ar-series">' + groups.map(function (g, idx) {
          return '<div class="ar-series-row"><b>第 ' + (idx + 1) + ' 篇</b><span>' + esc(g.slice(0, 8).map(function (x) { return x.word; }).join('、'))
            + (g.length > 8 ? ' 等 ' + g.length + ' 词' : '') + '（' + g.length + ' 词）</span></div>';
        }).join('') + '</div>'
        + '<div class="set-hint">每篇固定 ' + AR_GROUP_MAX + ' 词（最后一篇为剩余词数），最多 ' + AR_MAX_GROUPS + ' 篇；分别规划、生成和复查，最后保存为一本系列文章。</div>';
    }
    var html = '<div class="sheet-grip"></div>'
      + '<div class="confirm-title">推荐方案</div>'
      + '<div class="ar-today">' + esc(arTodayLineHTML()) + '</div>'
      + '<div class="ai-label"><b>推荐类型</b><span>可修改</span></div>'
      + arChipsHTML('ptype', f.type !== 'auto' ? f.type : 'auto', typeOpts)
      + '<div class="set-hint">AI 推荐：' + esc(rec.type || '—') + (rec.titleDirection ? ' · 标题方向：' + esc(rec.titleDirection) : '') + '</div>'
      + candHTML
      + '<div class="ai-label"><b>文章主题</b><span>AI 推荐，可修改</span></div>'
      + '<input class="field" id="arPlanTopic" maxlength="60" placeholder="例如：' + esc(rec.topic || '一位退休教师重新规划生活') + '" value="' + esc(f.topic || rec.topic || '') + '">'
      + '<div class="set-hint">推荐主题：' + esc(rec.topic || '—') + (rec.narrative ? ' · 叙事：' + esc(rec.narrative) : '') + '</div>'
      + '<div class="ai-label"><b>长度 / 难度 / 生词密度 / 策略</b><span>按你的设置</span></div>'
      + '<div class="ar-plan-grid">'
      + '<div class="ar-opt-row"><span class="ar-opt-k">长度</span>'
      + arSegHTML('plength', f.length, [['auto', '自动'], ['short', '短'], ['medium', '中'], ['long', '长']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">难度</span>'
      + arSegHTML('pdifficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">生词密度</span>'
      + arSegHTML('pdensity', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">策略</span>'
      + arSegHTML('pstrategy', f.strategy, [['balanced', '均衡'], ['vocab', '强化'], ['challenge', '挑战'], ['easy', '轻松'], ['deep', '深度']]) + '</div>'
      + '</div>'
      + '<div class="set-hint">当前策略：' + esc(AR_STRATEGIES[f.strategy].label) + ' · '
      + (a.reason ? esc(a.reason) : '') + '</div>'
      + hardHTML
      + seriesHTML
      + '<div class="ai-label"><b>目标词（' + words.length + '）</b><span>来自你的选择</span></div>'
      + '<div class="ar-wlist">' + (wordChips || '<span class="set-hint">暂无</span>') + (words.length > 40 ? '<span class="ar-wchip">…</span>' : '') + '</div>'
      + '<div class="sheet-actions">'
      + '<button type="button" class="btn primary" data-ar-act="gen-plan">按此方案生成</button>'
      + '<button type="button" class="btn soft" data-ar-act="back-panel">修改参数</button>'
      + '<button type="button" class="btn ghost wide" data-ar-act="cancel">取消</button>'
      + '</div>';
    sheetDirty = false;
    showSheet(html);
  }
  function arSourceShort(s) {
    if (s === 'today_new') return '新学';
    if (s === 'today_review') return '复习';
    if (s === 'today_unfinished') return '待复习';
    if (s === 'local') return '本地';
    return '';
  }
  /* ---------------- UI:进度与结果 ---------------- */
  function arProgressHTML(text) {
    return '<div class="sheet-grip"></div><div class="busy-box">'
      + '<div class="spinner"></div><div class="busy-title">正在生成阅读文章</div>'
      + '<div class="busy-text" id="arProgressText">' + esc(text || '') + '</div>'
      + '<div class="ar-prog-acts">'
      + '<button type="button" class="btn soft small" data-ar-act="minimize">后台运行</button>'
      + '<button type="button" class="btn ghost small ar-cancel" data-ar-act="cancel">取消生成</button>'
      + '</div>'
      + '<div class="set-hint ar-prog-hint">可隐藏此界面继续阅读，完成后自动保存到 AI 阅读。</div>'
      + '</div>';
  }
  function arMetricsHTML(sw) {
    var m = sw.metrics || {};
    var rate = Math.round((+m.weightedRate || 0) * 10) / 10;
    var cov = Math.round((+m.coverage || 0) * 1000) / 10;
    return '<div class="ai-stats ar-stats">'
      + '<div><b>' + (+m.wordCount || 0) + '</b><span>词</span></div>'
      + '<div><b>' + (+m.paras || 0) + '</b><span>段</span></div>'
      + '<div><b>' + rate + '%</b><span>加权生词率</span></div>'
      + '<div><b>' + cov + '%</b><span>覆盖率</span></div>'
      + '</div>';
  }
  function arReviewSummaryHTML(rev, sw) {
    if (!rev) return '';
    var swIssues = (sw && sw.issues) || [];
    var hard = swIssues.some(function (x) { return x && x.level === 'error'; });
    var reviewHTML = '';
    if (rev.error) {
      reviewHTML = '<div class="ar-review warn">AI 复查未完成：' + esc(String(rev.error).slice(0, 120)) + '（文章已保留）</div>';
    } else {
      var parts = [];
      parts.push('AI 复查：' + (rev.verdict === 'pass' ? '通过' : (rev.verdict === 'minor_fix' ? '建议局部修改' : (rev.verdict === 'major_fix' ? '建议较大修改' : esc(String(rev.verdict || ''))))));
      if (rev.grammar && rev.grammar.ok === false && rev.grammar.issues && rev.grammar.issues.length) {
        parts.push('语法问题 ' + rev.grammar.issues.length + ' 处');
      }
      if (rev.coherence && rev.coherence.score) parts.push('连贯 ' + rev.coherence.score + ' 分');
      if (rev.learningValue && rev.learningValue.score) parts.push('学习价值 ' + rev.learningValue.score + ' 分');
      reviewHTML = '<div class="ar-review' + (hard ? ' warn' : '') + '">' + esc(parts.join(' · ')) + '</div>';
    }
    var html = reviewHTML;
    if (swIssues.length) {
      html += '<div class="ar-issues ar-sw-issues">'
        + '<div class="ar-issues-title">软件预检 · ' + swIssues.length + ' 项提示</div>'
        + swIssues.slice(0, 5).map(function (x) {
          var lvl = x && x.level === 'error' ? 'err' : 'warn';
          return '<div class="ar-issue ' + lvl + '">· ' + esc(typeof x === 'string' ? x : (x.msg || '')) + '</div>';
        }).join('') + '</div>';
    }
    var gIssues = rev.grammar && rev.grammar.issues ? rev.grammar.issues : [];
    if (gIssues.length) {
      html += '<div class="ar-issues ar-ai-issues">'
        + '<div class="ar-issues-title">AI 复查建议</div>'
        + gIssues.slice(0, 5).map(function (x) {
          return '<div class="ar-issue">· ' + esc(typeof x === 'string' ? x : (x.msg || '')) + '</div>';
        }).join('') + '</div>';
    }
    if (rev.learningValue && rev.learningValue.comment) {
      html += '<div class="set-hint">' + esc(rev.learningValue.comment) + '</div>';
    }
    return html;
  }
  function arTargetSummaryHTML(sw) {
    var list = sw.targetDetails || [];
    var used = [], unused = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].used) used.push(list[i]);
      else unused.push(list[i]);
    }
    var html = '<div class="ar-targets">'
      + '<div class="set-hint">目标词：已用 ' + used.length + ' / ' + list.length + '</div>';
    if (used.length) {
      html += '<div class="ar-wlist">' + used.slice(0, 20).map(function (d) {
        return '<span class="ar-wchip ok">' + esc(d.word) + '<i>' + d.occurrences.length + '次</i></span>';
      }).join('') + '</div>';
    }
    if (unused.length) {
      html += '<div class="set-hint">未使用：' + unused.slice(0, 12).map(function (d) {
        return esc(d.word) + (d.unusedReason ? '（' + esc(d.unusedReason) + '）' : '');
      }).join('、') + '</div>';
    }
    return html + '</div>';
  }
  function arShowResultSheet() {
    var d = AR.draft;
    if (!d) return;
    AR.minimized = false;
    hideBgPill('gen');
    var html = '<div class="sheet-grip"></div>';
    if (d.series && d.parts && d.parts.length) {
      html += '<div class="confirm-title ar-result-title">' + esc(d.seriesTitle || ('系列阅读（' + d.parts.length + ' 篇）')) + '</div>';
      html += '<div class="set-hint">已按每篇最多 ' + AR_GROUP_MAX + ' 词分成 ' + d.parts.length + ' 篇系列文章'
        + (AR.autoSaved ? '，已自动保存到 AI 阅读' : '') + '，在阅读器里可逐篇阅读。</div>';
      for (var pi = 0; pi < d.parts.length; pi++) {
        var p = d.parts[pi];
        var psw = p.software || { metrics: {}, issues: [], targetDetails: [] };
        var prev = p.aiReport;
        html += '<div class="ar-series-part">'
          + '<div class="ar-series-head"><b>第 ' + (pi + 1) + ' 篇</b><span>' + esc((p.article && p.article.title) || p.title || '') + '</span></div>'
          + arMetricsHTML(psw)
          + arReviewSummaryHTML(prev, psw)
          + arTargetSummaryHTML(psw)
          + '</div>';
      }
    } else {
      var sw = d.software || AR.software || { metrics: {}, issues: [], targetDetails: [] };
      var rev = d.aiReport || AR.aiReport;
      var patch = d.patchInfo || AR.patchInfo;
      var title = d.title || arArticleTitle(d.article);
      var patchHTML = patch && patch.applied && patch.applied.length
        ? '<div class="set-hint">已应用局部修正 ' + patch.applied.length + ' 处</div>' : '';
      html += '<div class="confirm-title ar-result-title">' + esc(title || '（无标题）') + '</div>'
        + (AR.autoSaved ? '<div class="set-hint">已自动保存到 AI 阅读。</div>' : '')
        + arMetricsHTML(sw)
        + arReviewSummaryHTML(rev, sw)
        + patchHTML
        + arTargetSummaryHTML(sw);
    }
    html += '<div class="sheet-actions">'
      + '<button type="button" class="btn primary" data-ar-act="save">开始阅读</button>'
      + '<button type="button" class="btn soft" data-ar-act="rewrite">重写一次</button>'
      + '<button type="button" class="btn ghost wide" data-ar-act="discard">放弃</button>'
      + '</div>';
    sheetDirty = false;
    showSheet(html);
  }
  // 写入书库(books, kind:'epi' + aiReading 字段)与生成记忆;不负责关闭/跳转,供自动保存与手动保存共用。
  function arPersistDraft(d) {
    if (!d) return Promise.reject(new Error('没有可保存的草稿'));
    var isSeries = !!(d.series && d.parts && d.parts.length);
    var firstSw = (isSeries ? (d.parts[0] && d.parts[0].software) : d.software) || {};
    var firstRev = (isSeries ? (d.parts[0] && d.parts[0].aiReport) : d.aiReport) || {};
    var firstPlan = (isSeries ? (d.parts[0] && d.parts[0].plan) : (d.plan || AR.plan)) || {};
    var m = firstSw.metrics || {};
    var totalWords = 0, totalParas = 0, rateSum = 0, covSum = 0;
    var partMetrics = [];
    if (isSeries) {
      for (var mi = 0; mi < d.parts.length; mi++) {
        var pmm = (d.parts[mi].software && d.parts[mi].software.metrics) || {};
        partMetrics.push(pmm);
        totalWords += +pmm.wordCount || 0;
        totalParas += +pmm.paras || 0;
        rateSum += +pmm.weightedRate || 0;
        covSum += +pmm.coverage || 0;
      }
    }
    if (isSeries && d.parts.length) {
      m = {
        wordCount: totalWords,
        paras: totalParas,
        weightedRate: Math.round(rateSum / d.parts.length * 10) / 10,
        extraUnknownRate: 0,
        coverage: Math.round(covSum / d.parts.length * 1000) / 1000,
        length: m.length,
        lengthRange: m.lengthRange
      };
    }
    var params = d.params || {};
    var details = [];
    if (isSeries) {
      for (var pi = 0; pi < d.parts.length; pi++) {
        var pd = (d.parts[pi].software && d.parts[pi].software.targetDetails) || [];
        for (var pj = 0; pj < pd.length; pj++) {
          var copy = arClone(pd[pj]);
          copy.part = pi + 1;
          details.push(copy);
        }
      }
    } else {
      details = firstSw.targetDetails || [];
    }
    var meta = {
      mark: +params.mark === 0 ? 0 : 1,
      strategy: params.strategy || 'balanced',
      type: firstPlan.chosenType || (AR.analysis && AR.analysis.recommended && AR.analysis.recommended.type) || '',
      topic: firstPlan.topic || params.topic || '',
      style: firstPlan.narrative || '',
      narrative: firstPlan.narrative || '',
      length: firstPlan.length || m.length || 'short',
      difficulty: firstPlan.difficulty || params.difficulty || 'moderate',
      density: params.density || 'standard',
      wordCount: +m.wordCount || 0,
      paras: +m.paras || 0,
      weightedRate: +m.weightedRate || 0,
      extraUnknownRate: +m.extraUnknownRate || 0,
      coverage: +m.coverage || 0,
      model: aiModel(),
      dayKey: d.dayKey || todayKey(),
      createdAt: Date.now()
    };
    if (isSeries) {
      meta.series = true;
      meta.parts = d.parts.length;
    }
    var usedTargets = [], unusedTargets = [];
    for (var i = 0; i < details.length; i++) {
      if (details[i].used) usedTargets.push(details[i].word);
      else unusedTargets.push({ word: details[i].word, reason: details[i].unusedReason || '' });
    }
    var memId = 'mem-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    var bookTitle = isSeries ? (d.seriesTitle || '系列阅读') : (d.title || meta.topic || 'AI 阅读文章');
    var summary = (isSeries ? '系列阅读 ' + d.parts.length + ' 篇' : (meta.type || '文章')) + '：' + (meta.topic || bookTitle)
      + '；使用目标词 ' + usedTargets.length + '/' + details.length + ' 个';
    if (unusedTargets.length) summary += '；未融入：' + unusedTargets.slice(0, 5).map(function (x) { return x.word; }).join('、');
    var chapters = [];
    if (isSeries) {
      for (var ci = 0; ci < d.parts.length; ci++) {
        var pp = d.parts[ci];
        var pt = (pp.article && pp.article.title) || ('第 ' + (ci + 1) + ' 篇');
        chapters.push({ t: '第 ' + (ci + 1) + ' 篇 · ' + pt, paras: arParas(pp.article) });
      }
    } else {
      chapters.push({ t: bookTitle, paras: arParas(d.article) });
    }
    var report = {
      software: { metrics: m, issues: firstSw.issues || [], length: m.length, lengthRange: m.lengthRange },
      ai: firstRev
    };
    if (isSeries) {
      report.parts = d.parts.map(function (pp, idx) {
        var psw = pp.software || {};
        var pm = psw.metrics || {};
        return {
          index: idx + 1,
          title: (pp.article && pp.article.title) || '',
          metrics: pm,
          issues: psw.issues || [],
          ai: pp.aiReport || null,
          patchInfo: pp.patchInfo || null
        };
      });
    }
    var book = {
      id: 'ep-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36),
      kind: 'epi', level: 0,
      title: bookTitle,
      added: Date.now(),
      targets: (d.targets || []).map(function (t) { return t.word; }),
      aiReading: true,
      meta: meta,
      targetDetails: details,
      report: report,
      chapters: chapters,
      memoryId: memId,
      dayKey: d.dayKey || todayKey()
    };
    var mem = {
      id: memId, dayKey: d.dayKey || todayKey(), createdAt: Date.now(),
      title: book.title, type: meta.type, topic: meta.topic, style: meta.style,
      narrative: meta.narrative, summary: summary,
      usedTargets: usedTargets, unusedTargets: unusedTargets,
      strategy: meta.strategy, difficulty: meta.difficulty, model: meta.model
    };
    return idbPut('books', book).then(function () {
      BOOKS.push(book);
      rebuildA();
      saveNow();
      AR.savedBook = book;
      arMemoryAdd(mem).catch(function () {});
      return book;
    });
  }
  // 生成完自动保存进 AI 阅读,用户无需再点保存。
  function arAutoSaveDraft(d) {
    if (!d) return Promise.resolve(null);
    if (AR.savedBook && AR.autoSaved) return Promise.resolve(AR.savedBook);
    return arPersistDraft(d).then(function (book) {
      AR.autoSaved = true;
      return book;
    });
  }
  // 放弃/重写时删除刚自动保存的文章与对应记忆。
  function arRemoveAutoSaved(book) {
    if (!book || !book.id) return Promise.resolve();
    var removed = false;
    for (var i = 0; i < BOOKS.length; i++) {
      if (BOOKS[i] && BOOKS[i].id === book.id) { BOOKS.splice(i, 1); i--; removed = true; }
    }
    if (removed) { rebuildA(); saveNow(); }
    var jobs = [idbDel('books', book.id).catch(function () {})];
    if (book.memoryId) jobs.push(idbDel('genmem', book.memoryId).catch(function () {}));
    return Promise.all(jobs);
  }
  // 保存草稿:已自动保存的直接打开阅读器;否则写库后打开。
  function arSaveDraft() {
    var d = AR.draft;
    var book = AR.savedBook;
    var stem;
    if (book && AR.autoSaved && A_MAP && A_MAP['ib:' + book.id + ':0']) {
      var params0 = (d && d.params) || AR.userParams || {};
      AR.draft = null;
      closeSheet();
      stem = 'ib:' + book.id + ':0';
      AR.markMode[stem] = params0.mark === 0 ? 0 : 1;
      openReader(stem);
      return;
    }
    if (!d) return;
    arPersistDraft(d).then(function (saved) {
      var params = d.params || {};
      AR.draft = null;
      AR.savedBook = saved;
      closeSheet();
      var s2 = 'ib:' + saved.id + ':0';
      AR.markMode[s2] = params.mark === 0 ? 0 : 1;
      openReader(s2);
      var isSeries = !!(d.series && d.parts && d.parts.length);
      notify(isSeries ? ('已保存 ' + d.parts.length + ' 篇系列文章') : '已保存到 AI 阅读');
    }).catch(function (err) {
      showErrorSheet('没存进去', (err && err.message) || '本地书库写入失败');
    });
  }
  function arDiscard() {
    var book = (AR.autoSaved && AR.savedBook) ? AR.savedBook : null;
    if (book) arRemoveAutoSaved(book).catch(function () {});
    AR.draft = null;
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.phase = 'idle';
    closeSheet();
    notify(book ? '已放弃这篇草稿（已从 AI 阅读移除）' : '已放弃这篇草稿');
  }
  /* ---------------- 阅读器:目标词标记与语境 ---------------- */
  function arAiBook() {
    if (!readerStem) return null;
    var b = bookOf(readerStem);
    if (b && b.aiReading) return b;
    return null;
  }
  // 当前章的序号(0 开始);不是书内文章返回 -1。
  function arReaderChapterIdx() {
    var m = /^ib:(.+):(\d+)$/.exec(String(readerStem || ''));
    return m ? (+m[2]) : -1;
  }
  // 系列书的 targetDetails 带 part(1 开始),阅读器按当前章取词,避免跨篇混用。
  function arSeriesHasParts(book) {
    var list = (book && book.targetDetails) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].part) return true;
    return false;
  }
  function arBookTargetDetails(book, chapterIdx) {
    var list = (book && book.targetDetails) || [];
    if (!arSeriesHasParts(book)) return list;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && (+list[i].part || 0) === chapterIdx + 1) out.push(list[i]);
    }
    return out;
  }
  function arTargetHeads(book, chapterIdx) {
    var map = {};
    var idx = chapterIdx === undefined ? arReaderChapterIdx() : chapterIdx;
    if (arSeriesHasParts(book)) {
      var partList = arBookTargetDetails(book, idx);
      for (var i = 0; i < partList.length; i++) {
        if (partList[i] && partList[i].head) map[partList[i].head] = 1;
      }
      return map;
    }
    var list = (book && book.targetDetails) || [];
    for (var j = 0; j < list.length; j++) {
      if (list[j] && list[j].head) map[list[j].head] = 1;
    }
    var ws = (book && book.targets) || [];
    for (var k = 0; k < ws.length; k++) {
      var h = headOf(String(ws[k] || '').toLowerCase());
      if (h) map[h] = 1;
    }
    return map;
  }
  // 当前正在读的 AI 文章的目标词头集合(阅读器标记用)。
  function arCurrentTargetHeads() {
    var b = arAiBook();
    if (!b) return null;
    return arTargetHeads(b, arReaderChapterIdx());
  }
  function arMarkOn() {
    if (!readerStem) return false;
    var st = AR.markMode[readerStem];
    if (st === undefined) {
      var b = arAiBook();
      st = b && b.meta && +b.meta.mark === 0 ? 0 : 1;
      if (b && b.meta && b.meta.mark !== undefined) st = +b.meta.mark === 0 ? 0 : 1;
      AR.markMode[readerStem] = st;
    }
    return st === 1;
  }
  function arSetMark(on) {
    if (!readerStem) return;
    var next = on ? 1 : 0;
    if (arMarkOn() === !!next) return;
    AR.markMode[readerStem] = next;
    renderReader(readerStem, true);
    notify(next ? '已切换到词汇复习模式' : '已切换到阅读模式');
  }
  function arToggleMark() {
    if (!readerStem) return;
    arSetMark(!arMarkOn());
  }
  // 阅读器里的模式切换(仅 AI 阅读文章):放在标题下方,一眼能看到。
  function arReaderTopExtra(art) {
    var b = arAiBook();
    if (!b) return '';
    var on = arMarkOn();
    return '<div class="ar-mode-bar">'
      + '<div class="ar-mode-seg" role="group" aria-label="阅读模式切换">'
      + '<button type="button" class="' + (on ? '' : 'on') + '" data-act="ar-mode" data-v="0">阅读模式</button>'
      + '<button type="button" class="' + (on ? 'on' : '') + '" data-act="ar-mode" data-v="1">词汇复习模式</button>'
      + '</div></div>';
  }
  // 目标词在正文里的上下文(所在句、文中含义、目标释义)。
  function arTargetContext(head) {
    var b = arAiBook();
    if (!b) return null;
    var list = arBookTargetDetails(b, arReaderChapterIdx());
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].head === head) return list[i];
    }
    return null;
  }
  function arContextHTML(head, sentence) {
    var ctx = arTargetContext(head);
    if (!ctx) return '';
    var ls = ctx.learnedSense || null;
    var conf = ls ? (ls.confidence || 'unknown') : 'unknown';
    var learnHTML = ls && ls.text
      ? '<div class="ar-ctx-row"><span class="ar-ctx-k">学习释义</span><span class="ar-ctx-v">'
        + esc((ls.pos ? ls.pos + ' ' : '') + ls.text) + '</span>'
        + '<span class="ar-ctx-tag">' + esc(arConfidenceLabel(conf)) + '</span></div>'
      : '<div class="ar-ctx-row"><span class="ar-ctx-k">学习释义</span><span class="ar-ctx-v muted">未记录</span></div>';
    var forms = (ctx.forms || []).join('、');
    var senseInText = '';
    if (sentence) {
      var occ = ctx.occurrences || [];
      for (var oi = 0; oi < occ.length; oi++) {
        if (occ[oi] && occ[oi].sentence && sentence.indexOf(occ[oi].sentence.slice(0, 24)) >= 0) {
          senseInText = String(occ[oi].sense || '');
          break;
        }
      }
      if (!senseInText && occ.length && occ[0]) senseInText = String(occ[0].sense || '');
      if (!senseInText) {
        var reSave2 = WORD_RE.lastIndex;
        try {
          var g2 = guessPos(sentence, head);
          if (g2 && ls && ls.text) senseInText = POS_NAME[g2] ? '文中作' + POS_NAME[g2] : '';
        } catch (e2) { /* ignore */ }
        WORD_RE.lastIndex = reSave2;
      }
    }
    return '<div class="ar-ctx"><div class="ar-ctx-title">本文语境</div>'
      + learnHTML
      + (senseInText ? '<div class="ar-ctx-row"><span class="ar-ctx-k">文中含义</span><span class="ar-ctx-v">' + esc(senseInText) + '</span></div>' : '')
      + (forms ? '<div class="ar-ctx-row"><span class="ar-ctx-k">文中词形</span><span class="ar-ctx-v">' + esc(forms) + '</span></div>' : '')
      + (sentence ? '<div class="ar-ctx-row"><span class="ar-ctx-k">所在句</span><span class="ar-ctx-v">' + esc(sentence) + '</span></div>' : '')
      + (ctx.used ? '' : '<div class="ar-ctx-row"><span class="ar-ctx-k">提示</span><span class="ar-ctx-v muted">这个词未在本文出现</span></div>')
      + '</div>';
  }
  // 历史列表:AI 阅读文章(按日期、标题、类型、词数、覆盖率)。
  function arBooks() {
    return BOOKS.filter(function (b) { return b && (b.aiReading || b.kind === 'epi'); })
      .sort(function (a, b) { return (+b.added || 0) - (+a.added || 0); });
  }
  function arRenderHistory() {
    current = 'ar-history';
    activeTab('me');
    setTop('AI 阅读文章', { back: true });
    var list = arBooks();
    if (!list.length) {
      $('#view').innerHTML = '<div class="empty">还没有 AI 阅读文章<br>'
        + '<span class="tiny">点阅读页右上角「AI」或从「我的」页生成一篇</span>'
        + '<div style="margin-top:14px"><button class="btn small" data-act="ar-open">去生成</button></div></div>';
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var b = list[i], meta = b.meta || {};
      var d = new Date(+b.added || Date.now());
      var chs = b.chapters || [];
      var allDone = chs.length > 0;
      for (var di = 0; di < chs.length; di++) {
        if (!(S.articles['ib:' + b.id + ':' + di] || {}).done) { allDone = false; break; }
      }
      var wc = +meta.wordCount || 0;
      if (!wc) {
        for (var wci = 0; wci < chs.length; wci++) {
          wc += wordsOf(((chs[wci] || {}).paras || []).join(' '));
        }
      }
      var info = wc + ' 词';
      if (meta.type) info += ' · ' + meta.type;
      else if (b.topic) info += ' · ' + b.topic;
      if (meta.series && +meta.parts > 1) info += ' · ' + meta.parts + ' 篇';
      info += ' · ' + (d.getMonth() + 1) + '-' + d.getDate();
      if (meta.coverage) info += ' · 覆盖 ' + Math.round((+meta.coverage) * 100) + '%';
      if (allDone) info += ' · 已读完';
      html += '<button class="fan-row" data-act="ar-open-book" data-id="' + esc(b.id) + '">'
        + '<span class="fan-dot' + (allDone ? ' done' : '') + '"></span>'
        + '<span class="grow"><b>' + esc(b.title || 'AI 阅读文章') + '</b><small>' + esc(info) + '</small></span>'
        + '<span class="chev">›</span></button>';
    }
    $('#view').innerHTML = '<div class="fan-list">' + html + '</div>';
  }
  function arOpenBook(id) {
    var stem = 'ib:' + id + ':0';
    if (!A_MAP[stem]) { notify('这篇文章不在本机'); return; }
    openReader(stem);
  }
  /* ---------------- 事件处理 ---------------- */
  function arHandleAct(act) {
    var a = act.dataset.arAct;
    var f = arActiveForm();
    if (a === 'adv-toggle') {
      AR.advancedOpen = !AR.advancedOpen;
      arShowPanelSheet();
      return true;
    }
    if (a === 'minimize') { arMinimizeProgress(); return true; }
    if (a === 'sel-detail-toggle') {
      S.settings.ai_read_sel_detail = +S.settings.ai_read_sel_detail ? 0 : 1;
      saveNow();
      arSelSyncUI();
      return true;
    }
    if (a === 'sel-rare-toggle') {
      S.settings.ai_read_sel_rare_open = +S.settings.ai_read_sel_rare_open ? 0 : 1;
      saveNow();
      arSelSyncUI();
      return true;
    }
    if (a === 'sel-all') { arSelAll(); arSelSyncUI(); return true; }
    if (a === 'sel-none') { arSelNone(); arSelSyncUI(); return true; }
    if (a === 'sel-random') {
      var selNow = arSelEnsure();
      var totalNow = (AR.words || []).length;
      var maxNow = Math.min(totalNow, AR_MAX_WORDS);
      // 随机选词:默认抽 24 词(不足 24 取全部);用户自己调过数量则按当前数量随机。
      var wantN = (selNow.touched && selNow.seq.length && selNow.seq.length < maxNow)
        ? selNow.seq.length : Math.min(maxNow, AR_SELECT_DEFAULT);
      arSelRandom(wantN);
      arSelSyncUI();
      return true;
    }
    if (a === 'refresh') {
      arRefreshWordsForPanel(true);
      return true;
    }
    if (a === 'start-local') {
      AR.useLocal = true;
      AR.targets = null;
      AR.sel = null;
      arStartFlow(false, true);
      return true;
    }
    if (a === 'start') {
      var topic = $('#arTopicInput');
      if (topic) f.topic = topic.value.trim();
      arPersistForm(f);
      AR.targets = null;
      if ((AR.words || []).length && !arSelectedWords().length) {
        showErrorSheet('还没选词', '请先在面板里勾选至少 1 个词，或点「随机选词」。');
        return true;
      }
      arStartFlow(false, AR.useLocal);
      return true;
    }
    if (a === 'back-panel') {
      arShowPanelSheet();
      return true;
    }
    if (a === 'gen-plan') {
      var pt = $('#arPlanTopic');
      if (pt) f.topic = pt.value.trim();
      if (!f.topic && AR.analysis && AR.analysis.recommended) f.topic = AR.analysis.recommended.topic || '';
      arPersistForm(f);
      arGenerateFlow(arParamsFromForm(f), false);
      return true;
    }
    if (a === 'cancel') {
      if (AR.phase === 'idle' || AR.phase === 'done') { closeSheet(); return true; }
      arCancel();
      return true;
    }
    if (a === 'save') { arSaveDraft(); return true; }
    if (a === 'rewrite') { arRewrite(); return true; }
    if (a === 'discard') { arDiscard(); return true; }
    if (a === 'ai-endpoint-save') { arSaveEndpoint(); return true; }
    if (a === 'ai-endpoint-cancel') { closeSheet(); return true; }
    return false;
  }
  function arHandleSeg(btn) {
    var kind = btn.dataset.arSeg, v = btn.dataset.v;
    var f = arActiveForm();
    if (kind === 'plength') f.length = v;
    else if (kind === 'pdifficulty') f.difficulty = v;
    else if (kind === 'pdensity') f.density = v;
    else if (kind === 'pstrategy') f.strategy = v;
    else if (kind.charAt(0) === 's') {
      // 设置页默认值:就地改存档并更新选中态。
      if (!arSaveSetting(kind, v)) return false;
      var group = btn.parentNode;
      if (group) {
        var all = group.querySelectorAll('[data-ar-seg="' + kind + '"]');
        for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === btn);
      }
      return true;
    }
    else return false;
    arShowPlanSheet();
    return true;
  }
  function arHandleChip(btn) {
    var kind = btn.dataset.arChip, v = btn.dataset.v;
    var f = arActiveForm();
    if (kind === 'strategy') f.strategy = v;
    else if (kind === 'type') f.type = v;
    else if (kind === 'length') f.length = v;
    else if (kind === 'difficulty') f.difficulty = v;
    else if (kind === 'density') f.density = v;
    else if (kind === 'ptype') f.type = v;
    else return false;
    if (kind === 'ptype') { arShowPlanSheet(); return true; }
    if (kind === 'type') { arShowPanelSheet(); return true; }
    // 面板里的 chip:就地更新选中态,不改写整块面板。
    var group = btn.parentNode;
    if (group) {
      var all = group.querySelectorAll('[data-ar-chip="' + kind + '"]');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === btn);
    }
    if (kind === 'strategy') {
      var note = document.querySelector('.ar-strategy-note');
      if (note && AR_STRATEGIES[v]) note.textContent = AR_STRATEGIES[v].rule;
    }
    return true;
  }
  function arHandleSelChange(head, checked) {
    var sel = arSelEnsure();
    if (checked) {
      if (!sel.picked[head]) {
        if (sel.seq.length >= AR_MAX_WORDS) {
          notify('最多选 ' + AR_MAX_WORDS + ' 词（' + AR_MAX_GROUPS + ' 篇 × ' + AR_GROUP_MAX + ' 词），请先取消其他词');
          arSelSyncUI();
          return false;
        }
        sel.picked[head] = 1; sel.seq.push(head);
      }
    } else if (sel.picked[head]) {
      delete sel.picked[head];
      var idx = sel.seq.indexOf(head);
      if (idx >= 0) sel.seq.splice(idx, 1);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    arSelSyncUI();
    return true;
  }
  function arHandleSelRange(val) {
    arSelApplyCount(val);
    arSelSyncUI();
    return true;
  }
  // 面板里的勾选与滑块不冒泡到点击委托,单独挂 change/input。
  var arSheetEl = $('#sheet');
  if (arSheetEl) {
    arSheetEl.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.dataset && t.dataset.arSelHead) {
        arHandleSelChange(t.dataset.arSelHead, !!t.checked);
        return;
      }
      if (t.id === 'arMarkSw') {
        var f = arActiveForm();
        f.mark = t.checked ? 1 : 0;
        arPersistForm(f);
        return;
      }
      if (t.id === 'arMarkSw2') {
        var f2 = arActiveForm();
        f2.mark = t.checked ? 1 : 0;
        arPersistForm(f2);
        return;
      }
    });
    arSheetEl.addEventListener('input', function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.arRange === 'sel') {
        arHandleSelRange(t.value);
      }
    });
  }
  /* ---------------- 设置页:AI 阅读默认值 ---------------- */
  function arSettingsHTML() {
    var st = S.settings;
    var f = arFormDefaults();
    return '<div class="card"><div class="card-title">AI 阅读文章</div>'
      + '<div class="set-row"><div class="set-label">默认生成策略<div class="set-hint">'
      + esc(AR_STRATEGIES[f.strategy].label) + '</div></div>'
      + arSegHTML('sstrategy', f.strategy, [
        ['balanced', '均衡'], ['vocab', '强化'], ['challenge', '挑战'],
        ['easy', '轻松'], ['deep', '深度']
      ]) + '</div>'
      + '<div class="set-row"><div class="set-label">默认长度<div class="set-hint">'
      + (f.length === 'auto' ? '自动' : esc(AR_LEN[f.length].label)) + '</div></div>'
      + arSegHTML('slength', f.length, [['auto', '自动'], ['short', '短'], ['medium', '中'], ['long', '长']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认难度<div class="set-hint">'
      + esc(AR_DIFFICULTY[f.difficulty]) + '</div></div>'
      + arSegHTML('sdifficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认生词密度<div class="set-hint">'
      + esc(AR_DENSITY[f.density].label) + ' ' + AR_DENSITY[f.density].min + '%–' + AR_DENSITY[f.density].max + '%</div></div>'
      + arSegHTML('sdensity', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认目标词标记<div class="set-hint">'
      + (f.mark ? '词汇复习模式' : '阅读模式') + '</div></div>'
      + '<label class="switch"><input type="checkbox" id="arMarkSw2"' + (f.mark ? ' checked' : '') + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">历史文章<div class="set-hint">'
      + arBooks().length + ' 篇 · 只存本机</div></div>'
      + '<button class="btn small soft" data-act="ar-history">查看</button></div>'
      + '<div class="set-row"><div class="set-label">生成缓存<div class="set-hint">分析、方案与文章结果会缓存，重复参数不重复请求</div></div>'
      + '<button class="btn small soft" data-act="ar-clear-cache">清空</button></div>'
      + '<div class="set-hint">墨墨只读取今日词汇，不写入墨墨学习计划；API Key 与墨墨 Token 都不进导出存档。</div>'
      + '</div>';
  }
  function arSaveSetting(kind, v) {
    var st = S.settings;
    if (kind === 'sstrategy') st.ai_read_strategy = v;
    else if (kind === 'slength') st.ai_read_len = v;
    else if (kind === 'sdifficulty') st.ai_read_difficulty = v;
    else if (kind === 'sdensity') st.ai_read_density = v;
    else return false;
    normalizeAiReadSettings();
    saveNow();
    return true;
  }
  function arEndpointSheet() {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">AI 接口地址</div>'
      + '<div class="confirm-text">填 OpenAI 兼容的 Base URL（会自动拼 /chat/completions），'
      + '也可以直接填完整端点。只支持 https。</div>'
      + '<input class="field" id="arBaseInput" maxlength="120" spellcheck="false"'
      + ' placeholder="https://api.deepseek.com/v1" value="' + esc(aiBaseUrl()) + '">'
      + '<input class="field" id="arModelInput" maxlength="60" spellcheck="false"'
      + ' placeholder="deepseek-chat" value="' + esc(aiModel()) + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn soft" data-ar-act="ai-endpoint-save">保存</button>'
      + '<button class="btn ghost" data-ar-act="ai-endpoint-cancel">取消</button>'
      + '</div>'
      + '<div class="sheet-note">只改接口和模型，API Key 仍用「AI API Key」里那一个。</div>');
  }
  function arSaveEndpoint() {
    var baseEl = $('#arBaseInput'), modelEl = $('#arModelInput');
    var base = baseEl ? baseEl.value.trim() : '';
    var model = modelEl ? modelEl.value.trim() : '';
    if (base && !/^https:\/\//i.test(base)) { notify('接口地址只支持 https'); return; }
    if (model && !/^[A-Za-z0-9._:-]+$/.test(model)) { notify('模型名里有奇怪的字符'); return; }
    if (base) S.settings.ai_base_url = base;
    if (model) S.settings.ai_model = model;
    normalizeAiReadSettings();
    saveNow();
    closeSheet();
    if (current === 'set-data') renderDataSettings();
    notify('接口地址已保存');
  }

  /* ---------------- 测试钩子(只读,供探针调用) ---------------- */
  window.__ar = {
    state: function () {
      return {
        phase: AR.phase, calls: AR.calls, dayKey: AR.dayKey,
        wordCount: (AR.words || []).length, counts: AR.counts,
        targetCount: (AR.targets || []).length, groupCount: (AR.groups || []).length,
        groupSource: AR.groupSource || '',
        selectedCount: AR.sel ? (AR.sel.seq || []).length : 0,
        hasAnalysis: !!AR.analysis, hasPlan: !!AR.plan, hasDraft: !!AR.draft,
        useLocal: !!AR.useLocal, error: AR.error
      };
    },
    words: function () { return arClone(AR.words || []); },
    targets: function () { return arClone(arCurrentTargets()); },
    sel: function () { return arClone(arSelEnsure()); },
    select: function (heads) {
      var sel = arSelEnsure();
      var want = {};
      for (var i = 0; i < (heads || []).length; i++) want[String(heads[i] || '').toLowerCase()] = 1;
      sel.picked = {}; sel.seq = [];
      for (var j = 0; j < (AR.words || []).length; j++) {
        var h = AR.words[j].head;
        if (want[h]) { sel.picked[h] = 1; sel.seq.push(h); }
      }
      sel.count = sel.seq.length;
      sel.touched = true;
      return arClone(sel);
    },
    groups: function () {
      var gs = arGroupsFor(arCurrentTargets());
      return gs.map(function (g) { return g.map(function (w) { return w.word; }); });
    },
    groupSource: function () { return AR.groupSource || 'local'; },
    groupThemes: function () { return (AR.groupMeta || []).map(function (m) { return (m && m.theme) || ''; }); },
    analysis: function () { return arClone(AR.analysis || null); },
    plan: function () { return arClone(AR.plan || null); },
    draft: function () { return arClone(AR.draft || null); },
    software: function () { return arClone(AR.software || null); },
    report: function () { return arClone(AR.aiReport || null); },
    form: function () { return arClone(arActiveForm()); },
    setForm: function (patch) {
      var f = arActiveForm();
      for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) f[k] = patch[k];
      return arClone(f);
    },
    today: function () { return arMmTodayWords(false); },
    normalize: function (day) { return arMmNormalizeToday(day || {}, day && day.dayKey); },
    weight: function (raw, local) { return arFamiliarity(raw || {}, local || null, todayKey()); },
    buildWord: function (raw) { return arBuildWord(raw || {}, { dayKey: todayKey() }); },
    senses: function (head) { return arParseSenses(headOf(String(head || ''))); },
    rate: function (article, targets, opts) { return arWeightedRate(article, targets || [], opts || {}); },
    coverage: function (article, targets, opts) { return arCoverage(article, targets || [], opts || {}); },
    check: function (article, targets, params, opts) {
      return arCheckArticle(article, targets || [], params || {}, opts || {});
    },
    budget: function (params, targets) { return arBudget(params || {}, targets || []); },
    applyFixes: function (article, fixes) { return arApplyFixes(article, fixes || []); },
    memory: function () { return arMemoryRead(); },
    clearCache: function () { return arCacheClear(); },
    open: function () { arOpenPanel(); return true; },
    start: function (opts) {
      AR.useLocal = !!(opts && opts.local);
      arStartFlow(!!(opts && opts.force), AR.useLocal);
      return true;
    },
    generate: function (params) {
      arGenerateFlow(params || arParamsFromForm(arActiveForm()), false);
      return true;
    },
    cancel: function () { arCancel(); return true; },
    minimized: function () { return !!AR.minimized; },
    selFold: function () {
      return { detail: arSelDetailOn(), rareOpen: arSelRareOpen(), rareCount: (AR.words || []).filter(arSelIsRare).length };
    },
    markMode: function () { return arMarkOn(); },
    toggleMark: function () { arToggleMark(); return true; },
    context: function (head) { return arClone(arTargetContext(headOf(String(head || ''))) || null); },
    openWord: function (word, ctx) { openWord(String(word || ''), false, String(ctx || '')); return true; },
    markKnown: function (head) {
      var h = headOf(String(head || ''));
      if (!h) return false;
      markKnown(h);
      return true;
    },
    clearWord: function (head) {
      var h = headOf(String(head || ''));
      if (h && S.words) delete S.words[h];
      dropCaches();
      saveNow();
      return true;
    }
  };






