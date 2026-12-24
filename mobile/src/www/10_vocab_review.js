  /* ---------------- 生词本 ---------------- */
  function activeWords() {
    var out = [];
    for (var w in S.words) {
      var rec = S.words[w];
      if (rec && typeof rec === 'object') out.push([w, rec]);
    }
    return out;
  }
  function sortWords(rows) {
    var today = todayKey(), i;
    for (i = 0; i < rows.length; i++) {
      var r = rows[i][1], st = +r.st || 0;
      var dueRaw = r.due instanceof Date ? isoDate(r.due) : String(r.due || '').slice(0, 10);
      // 缺 due 的词在原逻辑里按“现在”排在今天到期之后;用 today+'~' 保持同一顺序。
      rows[i][2] = st === IGNORED || st === WELLKNOWN ? 1 : 0;
      rows[i][3] = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : today + '~';
      rows[i][4] = +r.n || 0;
    }
    rows.sort(function (a, b) {
      if (a[2] !== b[2]) return a[2] - b[2];
      if (a[3] !== b[3]) return a[3] < b[3] ? -1 : 1;
      return b[4] - a[4];
    });
    return rows;
  }
  function matchesFilter(rec, f) {
    if (f === 'all') return true;
    var st = +rec.st || 0;
    if (f === 'known') return st === WELLKNOWN || stageText(rec) === '掌握';
    if (f === 'ignored') return st === IGNORED;
    if (f === 'no') return !!+rec.no && st !== WELLKNOWN && st !== IGNORED;
    return stageText(rec) === f;
  }
  function filteredWords() {
    var q = wbQuery.trim().toLowerCase();
    var rows = activeWords().filter(function (x) {
      var rec = x[1];
      if (!matchesFilter(rec, wbFilter)) return false;
      if (!q) return true;
      if (x[0].indexOf(q) >= 0) return true;
      var mean = defText(x[0]);
      return mean && mean.toLowerCase().indexOf(q) >= 0;
    });
    return sortWords(rows);
  }

  function wordRowHTML(w, rec, todayMs) {
    var mean = defText(w) || '词典未收录';
    if (mean.length > 36) mean = mean.slice(0, 36) + '…';
    return '<div class="word-row" data-word="' + esc(w) + '">'
      + '<div class="word-main"><div class="word-en">' + esc(wordLabel(w)) + '</div>'
      + '<div class="word-cn ellipsis">' + esc(mean) + '</div></div>'
      + '<div class="word-side"><span class="stage ' + stageClass(rec) + '">'
      + esc(stageText(rec)) + '</span><div style="margin-top:4px">' + esc(dueLabel(rec, todayMs)) + '</div></div>'
      + '</div>';
  }

  function renderWordbookList() {
    var rows = filteredWords();
    var shown = rows.slice(0, wbLimit);
    var todayMs = parseDay(todayKey(), new Date(0)).getTime();
    var html = '';
    var q = wbQuery.trim();
    if (q && !S.words[headOf(q)] && defText(q)) {
      var h = headOf(q);
      html += '<div class="dict-hit" data-word="' + esc(h) + '">'
        + '<div class="tiny muted">词典里找到 · 点开可加入生词本</div>'
        + '<div class="row" style="margin-top:6px"><div class="grow">'
        + '<div class="word-en">' + esc(h) + '</div>'
        + '<div class="word-cn">' + esc((defText(h) || '').slice(0, 80)) + '</div>'
        + '</div><span class="btn small soft">查看</span></div></div>';
    }
    if (!rows.length) {
      html += '<div class="empty">' + (q ? '没找到「' + esc(q) + '」' : '生词本还是空的')
        + '<br><span class="tiny">阅读时点一下不认识的词,它就会出现在这里</span></div>';
    } else {
      html += '<div class="word-list">' + shown.map(function (x) { return wordRowHTML(x[0], x[1], todayMs); }).join('') + '</div>';
      if (rows.length > shown.length) {
        html += '<button class="btn ghost block" style="margin-top:10px" data-act="wb-more">显示更多('
          + (rows.length - shown.length) + ')</button>';
      }
    }
    $('#wbList').innerHTML = html;
    var count = $('#wbCount');
    if (count) count.textContent = rows.length + ' 个词' + (rows.length > shown.length
      ? ' · 显示 ' + shown.length : '');
  }

  function renderWords() {
    current = 'words';
    activeTab('me');
    setTop('生词本', { back: true });
    var filters = [
      ['all', '全部'], ['no', '不会'], ['初遇', '初遇'], ['再见', '再见'],
      ['熟识', '熟识'], ['掌握', '掌握'], ['ignored', '已忽略']
    ];
    $('#view').innerHTML = '<div class="sticky-tools">'
      + '<div class="tiny muted" id="wbCount" style="padding:2px 2px 6px"></div>'
      + '<div class="search-wrap">'
      + '<input class="field" id="wbInput" type="search" placeholder="搜索单词或释义" value="' + esc(wbQuery) + '">'
      + ICONS.search + '</div>'
      + '<div class="chips" style="padding-top:8px">'
      + filters.map(function (f) {
        return '<button class="chip' + (wbFilter === f[0] ? ' on' : '') + '" data-wb-filter="'
          + f[0] + '">' + f[1] + '</button>';
      }).join('') + '</div></div>'
      + '<div id="wbList"></div>';
    renderWordbookList();
    var inp = $('#wbInput');
    var timer = 0;
    inp.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        wbQuery = inp.value;
        wbLimit = 80;
        renderWordbookList();
      }, 140);
    });
  }

  /* ---------------- 语境复习 ---------------- */
  function splitSentences(text) {
    text = String(text || '').trim();
    if (!text) return [];
    var out = [], start = 0, m;
    SENT_SPLIT_RE.lastIndex = 0;
    while ((m = SENT_SPLIT_RE.exec(text))) {
      var before = text.slice(Math.max(0, m.index - 12), m.index);
      if (ABBR_RE.test(before) || /[A-Z]\.$/.test(before)) continue;
      var end = m.index + (m[1] ? 1 : 0);
      var seg = text.slice(start, end).trim();
      start = SENT_SPLIT_RE.lastIndex;
      if (!seg) continue;
      var first = seg[0];
      if (out.length && (first.toLowerCase() === first || ',;:)]}'.indexOf(first) >= 0)) {
        out[out.length - 1] = (out[out.length - 1] + ' ' + seg).trim();
      } else {
        out.push(seg);
      }
    }
    var tail = text.slice(start).trim();
    if (tail) {
      if (out.length && (tail[0].toLowerCase() === tail[0] || ',;:)]}'.indexOf(tail[0]) >= 0)) {
        out[out.length - 1] = (out[out.length - 1] + ' ' + tail).trim();
      } else out.push(tail);
    }
    return out;
  }

  function allSentences() {
    if (sentences) return sentences;
    sentences = [];
    for (var i = 0; i < A.length; i++) {
      var art = A[i];
      for (var p = 0; p < art.p.length; p++) {
        var ss = splitSentences(art.p[p]);
        for (var j = 0; j < ss.length; j++) sentences.push([art.s, ss[j]]);
      }
    }
    return sentences;
  }

  function ctxPool(word) {
    var head = headOf(word);
    if (ctxCache.has(head)) return ctxCache.get(head);
    var pool = [], seen = {};
    var all = allSentences();
    for (var i = 0; i < all.length; i++) {
      var sent = all[i][1];
      var toks = sent.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var hit = false;
      for (var t = 0; t < toks.length; t++) {
        if (headOf(toks[t]) === head) { hit = true; break; }
      }
      if (!hit) continue;
      var key = all[i][0] + '\u0001' + sent;
      if (seen[key]) continue;
      seen[key] = 1;
      pool.push([all[i][0], sent]);
    }
    if (ctxCache.size > 24) ctxCache.clear();
    ctxCache.set(head, pool);
    return pool;
  }

  function ctxSource(stem) {
    var art = A_MAP[stem] || {};
    if (art.bt) {
      return '《' + art.bt + '》' + (art.cn ? ' 第 ' + art.cn + ' 章' : '');
    }
    var t = String(art.t || stem).replace(/^\d+-\d+\s*/, '');
    return t.length > 26 ? t.slice(0, 26) + '…' : t;
  }

  function ctxPara(stem, sent) {
    var art = A_MAP[stem];
    if (!art || !art.p) return 0;
    for (var k = 0; k < art.p.length; k++) {
      if (String(art.p[k]).indexOf(sent) >= 0) return k;
    }
    return 0;
  }

  function rankContexts(word, head) {
    if (revRanked && revRanked.word === head && revRanked.rev === cachesRev) return revRanked.list.slice();
    var pool = ctxPool(head);
    if (pool.length > 800) pool = sample(pool, 800);
    var scored = [];
    for (var i = 0; i < pool.length; i++) {
      var sent = pool[i][1];
      var toks = sent.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var unknown = 0, hits = 0;
      for (var t = 0; t < toks.length; t++) {
        var h = headOf(toks[t]);
        if (h === head) hits++;
        else if (!isProper(h) && !isKnown(h)) unknown++;
      }
      if (!hits) continue;
      var score = unknown + Math.abs(toks.length - 16) / 50 + Math.max(0, hits - 2) * 0.25;
      scored.push([score, sent.length, pool[i][0], sent]);
    }
    scored.sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
    var top = scored.slice(0, 90).map(function (x) { return [x[2], x[3]]; });
    if (revRanked && revRanked.word !== head) revRanked = null;
    revRanked = { word: head, rev: cachesRev, list: top };
    return top.slice();
  }

  function sample(arr, n) {
    var a = arr.slice(), out = [];
    n = Math.min(n, a.length);
    for (var i = 0; i < n; i++) {
      var j = i + Math.floor(Math.random() * (a.length - i));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
      out.push(a[i]);
    }
    return out;
  }

  function clozeText(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      if (headOf(m[0]) === head) {
        out += esc(sent.slice(pos, m.index)) + '______';
        pos = WORD_RE.lastIndex;
      }
    }
    out += esc(sent.slice(pos));
    return out;
  }
  function markedText(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      if (headOf(m[0]) === head) {
        out += esc(sent.slice(pos, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
        pos = WORD_RE.lastIndex;
      }
    }
    out += esc(sent.slice(pos));
    return out;
  }

  function reviewWord(word) {
    if (!word) return;
    revWord = String(word).toLowerCase().trim();
    revList = []; revBatch = []; revReveal = false; revRanked = null;
    if (S) {
      S.settings.last_review = revWord;
      var rec = S.settings.recent || (S.settings.recent = []);
      rec = rec.filter(function (x) { return x !== revWord; });
      rec.unshift(revWord);
      S.settings.recent = rec.slice(0, 10);
      save();
    }
    if (current !== 'review') {
      reviewFrom = VIEWS[current] ? current : 'me';
      go('review');
    } else {
      // 先归零再重绘:写完 innerHTML 再写 scrollTop 会把整页同步排版塞进点击回调里。
      $('#view').scrollTop = 0;
      renderReview(revWord, { reroll: true });
    }
  }

  function renderReview(word, opts) {
    opts = opts || {};
    current = 'review';
    activeTab('me');
    setTop('语境复习', { back: true });
    if (word !== undefined) revWord = word || '';
    if (!revWord && S.settings.last_review) revWord = S.settings.last_review;
    var scroll = opts.keepScroll ? $('#view').scrollTop : 0;
    var rec = revWord ? S.words[headOf(revWord)] : null;
    var recent = (S.settings.recent || []).filter(function (w) {
      return w !== revWord && lookup(w)[1];
    }).slice(0, 8);
    var html = '<div class="review-search">'
      + '<input class="field" id="revInput" type="search" autocapitalize="off" '
      + 'placeholder="输入一个词,回看它在全书里的句子" value="' + esc(revWord) + '">'
      + '<button class="btn primary" data-act="rev-go">复习</button></div>';
    if (recent.length) {
      html += '<div class="recent">' + recent.map(function (w) {
        return '<button class="chip" data-rev-word="' + esc(w) + '">' + esc(w) + '</button>';
      }).join('') + '</div>';
    }
    if (!revWord) {
      html += '<div class="empty">输入一个词开始<br><span class="tiny">也可以从阅读页点词,或在生词本里点一行</span></div>';
      $('#view').innerHTML = html;
      attachRevInput();
      if (opts.keepScroll && scroll) requestAnimationFrame(function () {
        if (current === 'review') $('#view').scrollTop = scroll;
      });
      return;
    }

    var head = headOf(revWord);
    var lk = lookup(head);
    var rov = dictOverride(head);
    var meta = [];
    if (rec) {
      var readN = +(((S.read_words || {})[head] || {}).n || 0);
      meta.push('遇到 ' + (+rec.n || 0) + ' 次');
      meta.push('读过 ' + readN + ' 篇');
      meta.push(stageText(rec));
      meta.push(dueLabel(rec));
    } else {
      meta.push('还没标过');
    }
    if (lk[1]) meta.push(isProper(head) ? '专名' : '');
    meta = meta.filter(Boolean);

    var hide = revCloze && !revReveal;
    var total = ctxPool(head).length;
    var list;
    if (!opts.reroll && revList.length && revList._word === head) {
      list = revList.slice();
    } else {
      var ranked = rankContexts(revWord, head);
      // 换一批时优先避开上一批;同一批只留几条旧的补满。
      var avoid = revList._word === head ? revBatch.slice() : [];
      list = pickBatch(ranked, avoid);
      list._word = head;
      revList = list;
      revBatch = list.slice();
    }

    var revPhon = hide ? '' : phonText((rov && rov.phon) || userDictPhon(head) || lk[0]);
    html += '<div class="rev-head">'
      + '<div class="rev-word" data-word="' + esc(head) + '">'
      + (hide ? '＿＿＿＿＿＿' : esc(wordLabel(head)))
      + (revPhon ? ' <span class="rev-phon">' + esc(revPhon) + '</span>' : '')
      + '</div>'
      + '<div class="rev-mean">' + (hide ? '先想想它的意思,点句子看答案'
        : esc(defText(head) || (rec ? '词典未收录' : '这个词还没在词典里'))) + '</div>'
      + '<div class="rev-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>'
      + '</div>'
      + '<div class="rev-tools">'
      + '<button class="btn small soft" data-act="rev-reroll">随机切换</button>'
      + '<label class="switch"><input type="checkbox" id="revCloze"' + (revCloze ? ' checked' : '')
      + '><i></i>挖空自测</label>'
      + '</div>'
      + '<div class="rev-marks">'
      + '<button class="btn small danger" data-act="rev-no">我不会</button>'
      + '<button class="btn ok small" data-act="rev-known">已掌握</button>'
      + '</div>'
      + '<div class="filter-note">语境 ' + list.length + ' 条 · 共 ' + total + ' 句'
      + (total > list.length ? ' · 点「随机切换」换一批' : ' · 已全部显示') + '</div>';

    if (!list.length) {
      html += '<div class="empty">语料里暂时找不到这个词的句子<br><span class="tiny">词典里可能有它,但读过的书里还没出现过</span></div>';
    } else {
      for (var i = 0; i < list.length; i++) {
        var stem = list[i][0], sent = list[i][1];
        html += '<div class="ctx" data-ctx="1" data-stem="' + esc(stem)
          + '" data-para="' + ctxPara(stem, sent) + '">'
          + '<div class="ctx-src">' + esc(ctxSource(stem)) + '<span class="ctx-side">'
          + (revCloze ? '' : '<button class="ctx-tr" data-ctx-tr="' + i + '">译</button>')
          + '<span class="ctx-go">原文 ›</span></span></div>'
          + '<div class="ctx-text">' + (hide ? clozeText(sent, head) : markedText(sent, head)) + '</div>'
          + '<div class="ctx-zh" data-ctx-zh hidden></div>'
          + '</div>';
      }
    }
    if (hide) html += '<div class="reveal-hint">点任意句子显示答案</div>';

    $('#view').innerHTML = html;
    attachRevInput();
    var sw = $('#revCloze');
    if (sw) sw.addEventListener('change', function () {
      revCloze = sw.checked;
      revReveal = false;
      renderReview(revWord, { keep: true, keepScroll: true });
    });
    if (opts.keepScroll && scroll) requestAnimationFrame(function () {
      if (current === 'review') $('#view').scrollTop = scroll;
    });
  }

  function attachRevInput() {
    var inp = $('#revInput');
    if (!inp) return;
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        reviewWord(inp.value.trim());
      }
    });
  }

  function pickBatch(ranked, avoid) {
    var out;
    if (avoid && avoid.length) {
      var keys = {};
      avoid.forEach(function (x) { keys[x[0] + '\u0001' + x[1]] = 1; });
      var fresh = ranked.filter(function (x) { return !keys[x[0] + '\u0001' + x[1]]; });
      var old = ranked.filter(function (x) { return keys[x[0] + '\u0001' + x[1]]; });
      if (fresh.length >= REVIEW_CONTEXTS) {
        out = sample(fresh, REVIEW_CONTEXTS);
      } else {
        out = fresh.concat(sample(old, Math.min(REVIEW_CONTEXTS - fresh.length, old.length)));
        shuffle(out);
      }
    } else {
      out = sample(ranked, REVIEW_CONTEXTS);
    }
    return out;
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------------- 背单词卡片 ---------------- */
  function dueQueue(noFirst) {
    var today = parseDay(todayKey());
    var rows = activeWords().filter(function (x) {
      var st = +x[1].st || 0;
      if (st === IGNORED || st === WELLKNOWN) return false;
      return parseDay(x[1].due, new Date(0)).getTime() <= today.getTime();
    });
    rows.sort(function (a, b) {
      if (noFirst) {
        var na = +a[1].no ? 1 : 0, nb = +b[1].no ? 1 : 0;
        if (na !== nb) return nb - na;
      }
      var da = parseDay(a[1].due, new Date(0)).getTime();
      var db = parseDay(b[1].due, new Date(0)).getTime();
      if (da !== db) return da - db;
      return (+b[1].chk || 0) - (+a[1].chk || 0);
    });
    return rows.map(function (x) { return x[0]; });
  }

  // 今日已背(会)词数,按天累计;存进 S.days,导出/重启都不丢。
  function fcTodayDone() {
    return +((S.days[todayKey()] || {}).rev || 0);
  }

  var FC_ACTIVE = 5;
  var FC_LADDER = [3, 7, 30, 60];

  function fcReviewLimit() {
    return clamp(Math.round(+S.settings.review_limit || 30), 5, 500);
  }
  function fcReviewOrder() {
    var o = S.settings.review_order;
    return (o === 'new' || o === 'random') ? o : 'due';
  }
  function fcIsTodayNo(w) {
    var rec = S.words[w];
    return !!(rec && rec.fd === todayKey() && +rec.fn);
  }
  function fcTodayPulled() {
    var day = todayDay(), arr = Array.isArray(day.fcPulled) ? day.fcPulled : [];
    if (!Array.isArray(day.fcPulled)) {
      var seen = {}, out = [], today = todayKey(), w;
      function add(x) {
        if (typeof x === 'string' && x && !seen[x]) { seen[x] = 1; out.push(x); }
      }
      for (w in S.words) {
        if (S.words[w] && S.words[w].fg === today) add(w);
      }
      var oa = Array.isArray(day.fcAct) ? day.fcAct : [];
      var oq = Array.isArray(day.fcQue) ? day.fcQue : [];
      for (var i = 0; i < oa.length; i++) add(oa[i]);
      for (var j = 0; j < oq.length; j++) add(oq[j]);
      day.fcPulled = out;
      arr = out;
    }
    return arr;
  }
  function fcProgress(head) {
    var rec = S.words[head];
    if (!rec || rec.fd !== todayKey()) return { pct: 0, hadNo: false, hadFuzzy: false };
    var pct = +rec.fp || 0;
    if (!isFinite(pct)) pct = 0;
    return { pct: clamp(Math.round(pct), 0, 100), hadNo: !!+rec.fn, hadFuzzy: !!+rec.ff };
  }
  function fcSaveProgress(head, state) {
    var rec = S.words[head] || ensureWord(head);
    rec.fd = todayKey();
    rec.fp = clamp(Math.round(+state.pct || 0), 0, 100);
    rec.fn = state.hadNo ? 1 : 0;
    rec.ff = state.hadFuzzy ? 1 : 0;
    return rec;
  }

  // 待复习候选:到期词 + 生词本里未背会过的新词。当天点过「不会」的词排最前,
  // 其余按设置里的复习顺序(新词优先 / 历史优先 / 随机抽取)排列。
  function fcStudyPool(excludeMap) {
    var due = dueQueue(true);
    var seen = {}, today = todayKey(), i;
    var dueNo = [], dueRest = [], freshNo = [], freshRest = [];
    for (i = 0; i < due.length; i++) {
      var w = due[i], r = S.words[w];
      if (!r || r.fg === today) continue;
      if (excludeMap && excludeMap[w]) { seen[w] = 1; continue; }
      if (seen[w]) continue;
      seen[w] = 1;
      (fcIsTodayNo(w) ? dueNo : dueRest).push(w);
    }
    var fresh = activeWords().filter(function (x) {
      var rec = x[1], st = +rec.st || 0, key = x[0];
      if (st === IGNORED || st === WELLKNOWN) return false;
      if (+rec.pass || 0) return false;
      if (rec.fg === today) return false;
      if (seen[key]) return false;
      if (excludeMap && excludeMap[key]) return false;
      return true;
    });
    sortWords(fresh);
    for (i = 0; i < fresh.length; i++) {
      (fcIsTodayNo(fresh[i][0]) ? freshNo : freshRest).push(fresh[i][0]);
    }
    var order = fcReviewOrder();
    var out = dueNo.concat(freshNo);
    if (order === 'random') {
      var rest = dueRest.concat(freshRest);
      shuffle(rest);
      out = out.concat(rest);
    } else if (order === 'new') {
      out = out.concat(freshRest, dueRest);
    } else {
      out = out.concat(dueRest, freshRest);
    }
    var uniq = [], us = {};
    for (i = 0; i < out.length; i++) {
      if (!out[i] || us[out[i]]) continue;
      us[out[i]] = 1;
      uniq.push(out[i]);
    }
    return uniq;
  }
  // 今天还没拉进计划、但按复习量和顺序应该补进来的词。
  function fcPlanNewWords(excludeMap, prePool) {
    var cands = prePool
      ? prePool.filter(function (w) { return !(excludeMap && excludeMap[w]); })
      : fcStudyPool(excludeMap);
    var pulled = fcTodayPulled();
    var used = {}, i;
    for (i = 0; i < pulled.length; i++) used[pulled[i]] = 1;
    var slots = Math.max(0, fcReviewLimit() - pulled.length);
    var out = [];
    for (i = 0; i < cands.length; i++) {
      var w = cands[i], already = !!used[w];
      if (fcIsTodayNo(w)) {
        // 当天标过不会的词直接加进来;名额还够就占名额,不够也额外进池。
        out.push(w);
        if (!already && slots > 0) slots--;
        used[w] = 1;
        continue;
      }
      if (slots <= 0 || already) continue;
      used[w] = 1;
      out.push(w);
      slots--;
    }
    return out;
  }
  function fcTodayRemaining() {
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    return sess.act.length + sess.que.length + fcPlanNewWords(excluded).length;
  }
  // 只要数量:单趟扫一遍词表,不排序、不建中间数组。待复习池 = 非忽略/非掌握、
  // 今天没点过「会」、且(已到期 或 还没过关)的词。
  function fcStudyPoolCount() {
    var words = (S && S.words) || {}, today = todayKey();
    var todayMs = parseDay(today, new Date(0)).getTime();
    var n = 0, w, rec, st;
    for (w in words) {
      rec = words[w];
      if (!rec || typeof rec !== 'object') continue;
      st = +rec.st || 0;
      if (st === IGNORED || st === WELLKNOWN) continue;
      if (rec.fg === today) continue;
      if ((+rec.pass || 0) === 0 || parseDay(rec.due, new Date(0)).getTime() <= todayMs) n++;
    }
    return n;
  }
  function fcValidWord(w) {
    if (typeof w !== 'string' || !w) return false;
    var rec = S.words[w];
    if (!rec) return false;
    var st = +rec.st || 0;
    if (st === IGNORED || st === WELLKNOWN) return false;
    if (rec.fg === todayKey()) return false;
    return true;
  }
  function fcSaveSession() {
    var day = todayDay();
    day.fcAct = fc.active.slice();
    day.fcQue = fc.queue.slice();
  }
  function fcClearSession() {
    var day = todayDay();
    delete day.fcAct;
    delete day.fcQue;
  }
  function fcLoadSession() {
    var day = todayDay();
    var act = Array.isArray(day.fcAct) ? day.fcAct.slice() : [];
    var que = Array.isArray(day.fcQue) ? day.fcQue.slice() : [];
    var seen = {};
    function ok(w) {
      if (typeof w !== 'string' || seen[w] || !fcValidWord(w)) return false;
      seen[w] = 1;
      return true;
    }
    act = act.filter(ok);
    que = que.filter(ok);
    while (act.length < FC_ACTIVE && que.length) act.push(que.shift());
    return { act: act, que: que };
  }
  function fcHasPaused() {
    var s = fcLoadSession();
    return !!(s.act.length || s.que.length);
  }

  function fetchOneSentence(sent, cb) {
    if (scCache[sent]) { cb(scCache[sent]); return; }
    translateChunk([sent], 0, 1).then(function (arr) {
      var zh = String((arr && arr[0]) || '').trim();
      if (zh) keepSentTrans(sent, zh);
      cb(zh);
    }).catch(function () { cb(''); });
  }

  // 结束复习或切走时把还在响的词头停掉。文章正在朗读就不碰(那时词头本来也没读),
  // 也不走 stopTTS()——那会重置文章的 tts 状态机。
  function fcStopWord() {
    if (tts.on || fc.phase !== 'ask') return;
    if (TTS_ON && window.Android && typeof window.Android.ttsStop === 'function') {
      window.Android.ttsStop();
    }
  }

  /* 复习页的纵向进出。和 playViewAnim 一样只挂 @keyframes、播完即摘:
     #view 的 transform 平时留给 swap 手势,类留着会挡住 tab 横滑。 */
  var fcAnimTimer = 0;
  var fcEndTimer = 0;
  var fcUndo = null;
  function fcSnapshot(head) {
    var dk = todayKey();
    var hadWord = Object.prototype.hasOwnProperty.call(S.words, head);
    var hadDay = Object.prototype.hasOwnProperty.call(S.days, dk);
    return {
      head: head, hadWord: hadWord,
      word: hadWord ? JSON.parse(JSON.stringify(S.words[head])) : null,
      dayKey: dk, hadDay: hadDay,
      day: hadDay ? JSON.parse(JSON.stringify(S.days[dk])) : null,
      active: fc.active.slice(), queue: fc.queue.slice(),
      phase: fc.phase, revealed: fc.revealed, done: fc.done,
      missCount: fc.missCount, suppressEnter: fc.suppressEnter
    };
  }
  function fcUndoLast() {
    var s = fcUndo;
    if (!s || current !== 'flash') return;
    fcUndo = null;
    fcStopWord();
    if (s.hadWord) S.words[s.head] = s.word;
    else delete S.words[s.head];
    if (s.hadDay) S.days[s.dayKey] = s.day;
    else delete S.days[s.dayKey];
    fc.active = s.active;
    fc.queue = s.queue;
    fc.phase = s.phase;
    fc.revealed = s.revealed;
    fc.done = s.done;
    fc.missCount = s.missCount;
    fc.lock = 0;
    fc.suppressEnter = !!s.suppressEnter;
    dropCaches();
    fcSaveSession();
    saveNow();
    scheduleTabBadge();
    renderFlash();
    notify('已撤销上一步');
  }
  function fcPlayAnim(cls, ms) {
    var v = $('#view');
    if (!v) return;
    clearTimeout(fcAnimTimer);
    var had = v.classList.contains('fc-rise') || v.classList.contains('fc-fall');
    v.classList.remove('fc-rise', 'fc-fall');
    if (reduceMotion()) { fcAnimTimer = 0; return; }
    if (had) void v.offsetWidth;     // 同一段动画连播两次才需要强制回流重放
    v.classList.add(cls);
    fcAnimTimer = setTimeout(function () {
      fcAnimTimer = 0;
      var el = $('#view');
      if (el) el.classList.remove('fc-rise', 'fc-fall');
    }, ms);
  }

  function fcOpenCard() {
    renderFlash();
    var v = $('#view');
    if (v) v.scrollTop = 0;
    if (autoSpeakOn()) speakWordOnce(fc.active[0]);
  }

  function fcStart() {
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    var fresh = fcPlanNewWords(excluded);
    if (!sess.act.length && !sess.que.length && !fresh.length) { renderFlash(); return; }
    if (fresh.length) {
      var day = todayDay();
      var pulled = fcTodayPulled();
      var seenPulled = {};
      for (i = 0; i < pulled.length; i++) seenPulled[pulled[i]] = 1;
      var noNew = [], otherNew = [];
      for (i = 0; i < fresh.length; i++) {
        var w = fresh[i];
        if (fcIsTodayNo(w)) noNew.push(w); else otherNew.push(w);
        if (!seenPulled[w]) { pulled.push(w); seenPulled[w] = 1; }
      }
      day.fcPulled = pulled;
      sess.que = noNew.concat(sess.que, otherNew);
    }
    while (sess.act.length < FC_ACTIVE && sess.que.length) sess.act.push(sess.que.shift());
    if (!sess.act.length && sess.que.length) sess.act.push(sess.que.shift());
    if (!sess.act.length) { renderFlash(); return; }
    fc.active = sess.act;
    fc.queue = sess.que;
    fc.phase = 'ask';
    fc.revealed = false;
    fc.done = 0;
    fc.missCount = 0;
    fc.lock = 0;
    fcUndo = null;
    fcSaveSession();
    saveNow();
    fc.suppressEnter = true;
    fcOpenCard();
    fc.suppressEnter = false;
    // 卡片从下方升起:复习是「进入」下一件事,和停在主页区分开。
    fcPlayAnim('fc-rise', 280);
  }

  function fcReveal() {
    if (fc.phase !== 'ask' || fc.revealed) return;
    fc.revealed = true;
    renderFlash();
  }

  function fcRotate() {
    if (fc.active.length > 1) fc.active.push(fc.active.shift());
    fcSaveSession();
  }

  function fcAdvance() {
    fc.revealed = false;
    if (!fc.active.length) {
      fc.phase = 'done';
      fcClearSession();
      saveNow();
      scheduleTabBadge();
      renderFlash();
      return;
    }
    fc.phase = 'ask';
    fc.suppressEnter = false;
    fcOpenCard();
  }

  function fcScheduleOnGraduate(rec, direct, hadNo, hadFuzzy) {
    var today = todayKey();
    var lv = rec.revLv;
    if (lv === undefined || lv === null || !isFinite(+lv)) {
      var oldStab = stabOf(rec);
      lv = oldStab >= 21 ? 3 : oldStab >= 8 ? 2 : oldStab >= 2 ? 1 : 0;
    }
    lv = clamp(Math.round(+lv || 0), 0, 3);
    var knownBefore = (+rec.pass || 0) > 0;
    var days, nextLv = lv;
    if (direct) {
      days = FC_LADDER[lv];
      nextLv = Math.min(3, lv + 1);
    } else if (hadNo) {
      if (knownBefore) { days = 3; nextLv = 1; }
      else { days = 1; nextLv = 0; }
    } else if (hadFuzzy) {
      days = Math.max(1, Math.round(FC_LADDER[lv] * 0.6));
      nextLv = lv;
    } else {
      days = FC_LADDER[lv];
      nextLv = Math.min(3, lv + 1);
    }
    return { days: days, lv: nextLv };
  }

  function fcGraduate(head, opts) {
    opts = opts || {};
    var rec = S.words[head] || ensureWord(head);
    var st = fcProgress(head);
    var direct = !!opts.direct;
    var hadNo = !!st.hadNo || !!opts.hadNo;
    var hadFuzzy = !!st.hadFuzzy || !!opts.hadFuzzy;
    var plan = fcScheduleOnGraduate(rec, direct, hadNo, hadFuzzy);
    var today = todayKey();
    onPass(rec);
    rec.no = 0;
    rec.fg = today;
    rec.fd = today;
    rec.fp = 0;
    rec.fn = 0;
    rec.ff = 0;
    rec.fs = 0;
    rec.fm = 0;
    rec.revLv = plan.lv;
    rec.stab = plan.days;
    rec.last = today;
    rec.due = isoDate(addDays(new Date(), plan.days));
    var day = todayDay();
    day.rev = (+day.rev || 0) + 1;
    fc.done++;
    dropCaches();
    fc.active.shift();
    if (fc.queue.length) fc.active.push(fc.queue.shift());
    fcSaveSession();
    saveNow();
    scheduleTabBadge();
    fcAdvance();
  }

  function fcEnd() {
    // 先让当前内容沉下去,落完再换回今日 —— 和开始的升起对称。
    // 落下途中重复点「结束」不再叠加,免得 timer 越排越多。
    if (fcEndTimer) return;
    fcUndo = null;
    fcStopWord();
    fcPlayAnim('fc-fall', 200);
    fcEndTimer = setTimeout(function () {
      fcEndTimer = 0;
      // 不管切没切走都要摘类:fc-fall 是 both,留在 #view 上会让
      // 紧接着渲染的任何页面都停在 opacity:0。
      clearTimeout(fcAnimTimer);
      fcAnimTimer = 0;
      var v = $('#view');
      if (v) v.classList.remove('fc-rise', 'fc-fall');
      fc.phase = 'list'; fc.active = []; fc.queue = []; fc.revealed = false; fc.suppressEnter = false;
      // 落下途中切到别的 tab 了:状态照样清掉,但别把人拉回复习页。
      if (current === 'flash') renderFlash();
    }, 190);
  }

  function fcJudge(kind) {
    var head = fc.active[0];
    if (!head || fc.phase !== 'ask') return;
    if (Date.now() < (fc.lock || 0)) return;
    fc.lock = Date.now() + 160;
    fcUndo = fcSnapshot(head);
    var st = fcProgress(head);
    if (kind === 'pass') {
      if (st.pct === 0 && !st.hadNo && !st.hadFuzzy) {
        // 今天第一次见就点「会」:直接通过,按熟练阶梯往后排。
        fcGraduate(head, { direct: true });
      } else {
        st.pct = Math.min(100, st.pct + 35);
        if (st.pct >= 100) {
          fcGraduate(head, { hadNo: st.hadNo, hadFuzzy: st.hadFuzzy });
        } else {
          fcSaveProgress(head, st);
          fcRotate();
          saveNow();
          fcAdvance();
        }
      }
    } else if (kind === 'fuzzy') {
      st.hadFuzzy = true;
      if (st.pct > 50) st.pct = Math.max(0, st.pct - 10);
      else st.pct = Math.min(50, st.pct + 20);
      fcSaveProgress(head, st);
      fcRotate();
      saveNow();
      fcAdvance();
    } else if (kind === 'no') {
      markUnknown(head);
      st.hadNo = true;
      st.pct = 20;
      fcSaveProgress(head, st);
      fcRotate();
      saveNow();
      scheduleTabBadge();
      fcAdvance();
    }
  }

  function fcTrimWords(sent, max) {
    var s = String(sent || '').trim();
    var toks = s.split(/\s+/);
    if (toks.length <= max) return s;
    return toks.slice(0, max).join(' ') + '…';
  }
  function fcExampleHTML(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      out += esc(sent.slice(pos, m.index));
      var hit = headOf(m[0]) === head;
      out += '<span class="fc-exw' + (hit ? ' hit' : '') + '" data-fc-exw="' + esc(m[0]) + '">'
        + esc(m[0]) + '</span>';
      pos = WORD_RE.lastIndex;
    }
    out += esc(sent.slice(pos));
    return out;
  }
  function fcExamples(head) {
    var pool = ctxPool(head), list = [], seen = {};
    for (var i = 0; i < pool.length && i < 400; i++) {
      var s = String(pool[i][1] || '').trim();
      if (!s) continue;
      var key = s.toLowerCase();
      if (seen[key]) continue;
      var toks = s.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var hit = false;
      for (var t = 0; t < toks.length; t++) {
        if (headOf(toks[t]) === head) { hit = true; break; }
      }
      if (!hit) continue;
      seen[key] = 1;
      list.push({ s: s, n: toks.length });
    }
    list.sort(function (a, b) {
      var sa = a.n <= 30 ? 0 : 1, sb = b.n <= 30 ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return Math.abs(a.n - 14) - Math.abs(b.n - 14);
    });
    var out = [];
    for (var j = 0; j < list.length && out.length < 2; j++) out.push(fcTrimWords(list[j].s, 30));
    return out;
  }
  function fcMeaningHTML(head) {
    var gs = wordSenses(head), html = '';
    if (!gs.length) {
      var t = defText(head);
      return t ? '<div class="fc-sense"><span class="fc-sense-text">' + esc(t) + '</span></div>' : '';
    }
    for (var i = 0; i < gs.length; i++) {
      html += '<div class="fc-sense">'
        + (gs[i].pos ? '<span class="fc-pos-tag">' + esc(gs[i].pos) + '</span>' : '')
        + '<span class="fc-sense-text">' + esc(gs[i].text) + '</span></div>';
    }
    return html;
  }

  function fcCardHTML() {
    var head = fc.active[0] || '';
    var lk = lookup(head);
    var rov = dictOverride(head);
    var phon = phonText((rov && rov.phon) || userDictPhon(head) || lk[0]);
    var st = fcProgress(head);
    var remaining = fc.active.length + fc.queue.length;
    var html = '<div class="fc-bar"><span class="fc-pos">今日剩余单词 <b>' + remaining + '</b></span>'
      + '<span class="fc-bar-acts">'
      + (fcUndo ? '<button class="btn small ghost" data-act="fc-undo">撤销</button>' : '')
      + '<button class="btn small ghost" data-act="fc-home">结束</button></span></div>'
      + '<div class="fc-stage">'
      + '<div class="card fc-card' + (fc.revealed ? ' revealed' : (fc.suppressEnter ? '' : ' enter'))
      + '" data-act="fc-reveal">'
      + '<div class="fc-word">' + esc(wordLabel(head)) + '</div>'
      + (phon ? '<div class="fc-phon">' + esc(phon) + '</div>' : '');
    if (!fc.revealed) {
      html += '<div class="fc-hint">轻触查看翻译</div>';
    } else {
      var examples = fcExamples(head);
      html += '<div class="fc-reveal"><div class="fc-mean">' + fcMeaningHTML(head) + '</div>';
      if (examples.length) {
        html += '<div class="fc-examples">';
        for (var i = 0; i < examples.length; i++) {
          html += '<div class="fc-ex" style="--d:' + (90 + i * 60) + 'ms">'
            + fcExampleHTML(examples[i], head) + '</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    html += '</div>';
    if (fc.revealed) {
      var pct = st.pct;
      html += '<div class="fc-judge">'
        + '<button class="fc-jbtn ok" data-act="fc-pass">'
        + '<span class="fc-jlabel">会</span>'
        + '<span class="fc-pbar" data-pct="' + pct + '"><i style="width:' + pct + '%"></i></span></button>'
        + '<button class="fc-jbtn fuzzy" data-act="fc-fuzzy">模糊</button>'
        + '<button class="fc-jbtn no" data-act="fc-fail">不会</button>'
        + '</div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------------- 复习主页搜词 ---------------- */
  // 固定短语/专名的展示写法:字典键一律小写,只在界面按原名大小写显示。
  var WORD_LABEL = {
    "arknights": "Arknights",
    "arknights: endfield": "Arknights: Endfield"
  };
  function wordLabel(w) {
    var k = String(w || "").toLowerCase();
    // WORD_LABEL 也是普通对象,直接索引会把 constructor 取成 Object 函数,
    // 渲染出来就是「function Object() { [native code] }」。
    return (Object.prototype.hasOwnProperty.call(WORD_LABEL, k) ? WORD_LABEL[k] : '') || w;
  }
  // 候选池 = 生词本 ∪ 内置词典 ∪ 重译过的词。每次重绘复习主页重建一次,
  // 这样刚查过的词马上能搜到;建池只是一次 3 万多次字符串比较,不值得做缓存失效逻辑。
  var fcPoolCache = null;
  var fcZhCache = null;                 // 中文搜释义用的 [词, 释义] 表,首次中文查询时建一次
  var fcSearch = { q: '', list: [] };   // q 保留用户原样输入(大小写不动),list 是当前结果
  function isZhQuery(q) { return /[\u4e00-\u9fff]/.test(String(q || '')); }
  function fcPool() {
    if (fcPoolCache) return fcPoolCache;
    // 去重表加 '#' 前缀:词典里确实有 constructor 这种词,裸键会被原型链当成「已存在」丢掉。
    var seen = {}, out = [], k;
    function add(w) {
      w = String(w || '').toLowerCase();
      if (!w || seen['#' + w]) return;
      seen['#' + w] = 1;
      out.push(w);
    }
    for (k in S.words) add(k);
    for (k in DICT) add(k);
    // scCache 里整句译文是拿句子做键的,只有 'dw:' / 'w:' 开头的才是重译过的词。
    for (k in scCache) {
      if (k.indexOf('dw:') === 0) add(k.slice(3));
      else if (k.indexOf('w:') === 0) add(k.slice(2));
    }
    fcPoolCache = out;
    return out;
  }
  // 中文结果的排序权重:考试档和词频取「更靠后」的那个。
  // 这样 abandon(gk,词频 14530) 排在 disclaimer(gre,1558) 前面,
  // 而 disease(zk,1351) 和 ill(xx,4320) 同档,再看释义长短决胜。
  function zhScore(rank, tags) {
    var t = 9, ts = String(tags || '').split(/\s+/);
    for (var i = 0; i < ts.length; i++) {
      var k = TIER_ORDER.indexOf(ts[i]);
      if (k >= 0 && k < t) t = k;
    }
    var band = rank ? Math.min(9, Math.floor(rank / 3000)) : 9;
    return t > band ? t : band;
  }
  // 中文搜词:反向查释义。词典是静态的,表只建一次;6 万多条 indexOf 真机也跟手。
  function fcZhPool() {
    if (fcZhCache) return fcZhCache;
    var out = [];
    for (var k in DICT) {
      var v = DICT[k];
      if (v && typeof v === 'object' && v[1]) {
        out.push([k, String(v[1]), +v[2] || 0, zhScore(+v[2] || 0, v[3])]);
      }
    }
    fcZhCache = out;
    return out;
  }
  // 命中位置在释义里是不是一个完整义项:是的话记下它是第几个义项(越靠前越相关)。
  // 边界要认空白:首条义项前面是词性前缀 "vt. ",不是分隔符。
  var ZH_SEP_RE = /[，,；;、\/]/;
  var ZH_EDGE_RE = /[\s，,；;、\/：:]/;
  function zhItemIndex(def, at, len) {
    if (at > 0 && !ZH_EDGE_RE.test(def.charAt(at - 1))) return 999;
    var tail = at + len < def.length ? def.charAt(at + len) : '';
    // 「美丽的/疾病地」这类派生后缀仍算义项开头,不要因为多一个字就判成嵌在词中。
    if (tail && !ZH_EDGE_RE.test(tail) && '的地得性化者们子儿'.indexOf(tail) < 0) return 999;
    var n = 0;
    for (var i = 0; i < at; i++) if (ZH_SEP_RE.test(def.charAt(i))) n++;
    return n > 99 ? 99 : n;
  }
  function fcZhRun(q) {
    var pool = fcZhPool(), hits = [];
    for (var i = 0; i < pool.length; i++) {
      var at = pool[i][1].indexOf(q);
      if (at >= 0) {
        hits.push([pool[i][0], at, pool[i][1].length, pool[i][2], pool[i][3],
                   zhItemIndex(pool[i][1], at, q.length)]);
      }
    }
    // 完整义项命中的靠前;同一档里先看「考试档/词频」权重,再看词频、释义长短。
    hits.sort(function (a, b) {
      if (a[5] !== b[5]) return a[5] - b[5];
      if (a[4] !== b[4]) return a[4] - b[4];
      var ra = a[3] || 1e9, rb = b[3] || 1e9;
      if (ra !== rb) return ra - rb;
      var ea = a[1] === 0 ? 0 : 1, eb = b[1] === 0 ? 0 : 1;
      if (ea !== eb) return ea - eb;
      if (a[2] !== b[2]) return a[2] - b[2];
      if (a[0].length !== b[0].length) return a[0].length - b[0].length;
      return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
    });
    var out = [];
    for (var j = 0; j < hits.length; j++) out.push(hits[j][0]);
    return out;
  }
  // 前缀匹配,不防抖:3 万条同步过滤在真机上也是跟手的。
  function fcSearchRun(raw) {
    var q = String(raw || '').toLowerCase();
    if (!q) return [];
    if (isZhQuery(q)) return fcZhRun(q);
    var pool = fcPool(), hits = [];
    function prefix(s) {
      var out = [];
      for (var i = 0; i < pool.length; i++) {
        var w = pool[i];
        if (w.indexOf(s) === 0) { out.push(w); continue; }
        // 短语条目(Arknights: Endfield)单独一个键,按其中任一词也能搜到。
        if (w.indexOf(" ") >= 0 || w.indexOf(":") >= 0) {
          var parts = w.split(/[\s:]+/);
          for (var j = 0; j < parts.length; j++) {
            if (parts[j] && parts[j].indexOf(s) === 0) { out.push(w); break; }
          }
        }
      }
      return out;
    }
    hits = prefix(q);
    // 带重音的输入(cliché/café)词典里是折成 ASCII 的,原样查不到再折一次。
    if (!hits.length) {
      var fq = foldAccents(q);
      if (fq !== q) { q = fq; hits = prefix(fq); }
    }
    hits.sort(function (a, b) {
      var ea = a === q ? 0 : 1, eb = b === q ? 0 : 1;
      if (ea !== eb) return ea - eb;                     // 完全匹配永远第一
      // 固定短语/专名(Arknights / Arknights: Endfield)只要整键以查询开头就排在普通前缀词前,
      // 否则会被 arkansas 这类词挤到后面。
      var pa = (own(WORD_LABEL, a) && a.indexOf(q) === 0) ? 0 : 1;
      var pb = (own(WORD_LABEL, b) && b.indexOf(q) === 0) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      var wa = S.words[a] ? 0 : 1, wb = S.words[b] ? 0 : 1;
      if (wa !== wb) return wa - wb;                     // 生词本里的靠前
      var ra = rankOf(a) || 999999, rb = rankOf(b) || 999999;
      if (ra !== rb) return ra - rb;                     // 词频序号小的靠前
      if (a.length !== b.length) return a.length - b.length;
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    return hits;
  }
  // 建议行那半行浅色中文:释义只取第一段,顺手去掉 [计] [医] 这类领域标记。
  // 中文查询时截命中位置附近的一段,免得命中的义项在第二行看不到。
  function fcSearchDef(w) {
    var t = String(defText(w) || lookup(w)[1] || '');
    var q = fcSearch.q;
    if (isZhQuery(q)) {
      var at = t.indexOf(q);
      if (at >= 0) {
        var start = Math.max(0, at - 6), end = Math.min(t.length, at + q.length + 10);
        var seg = t.slice(start, end).replace(/[\/;；\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        return (start > 0 ? '…' : '') + seg + (end < t.length ? '…' : '');
      }
    }
    t = t.split(/[\/;；\n]/)[0];
    t = t.replace(/^\s*(\[[^\]]*\]\s*)+/, '').trim();
    var gs = wordSenses(w);
    if (gs.length) t = (gs[0].pos ? gs[0].pos + ' ' : '') + gs[0].text;
    if (t.length > 18) t = t.slice(0, 18) + '…';
    return t || '词典未收录';
  }
  function fcSugHTML() {
    if (!fcSearch.q) return '';
    var hits = fcSearch.list;
    var zh = isZhQuery(fcSearch.q);
    if (!hits.length) return '<div class="fc-sug-none">' + (zh ? '没有找到匹配的词' : '没有匹配的单词') + '</div>';
    var rows = hits.slice(0, 12), html = '';
    for (var i = 0; i < rows.length; i++) {
      var w = rows[i], rec = S.words[w];
      html += '<button class="fc-sug-row" data-fc-word="' + esc(w) + '">'
        + '<span class="fc-sug-w">' + esc(wordLabel(w)) + '</span>'
        + '<span class="fc-sug-d">' + esc(fcSearchDef(w)) + '</span>'
        + (rec ? '<span class="fc-sug-tag">'
            + (+rec.st === WELLKNOWN ? '已学' : '生词') + '</span>' : '')
        + '</button>';
    }
    if (hits.length > 12) html += '<div class="fc-sug-more">还有 ' + (hits.length - 12) + ' 个</div>';
    return html;
  }
  function fcSearchHTML() {
    fcPoolCache = null;                  // 每次重绘复习主页重建候选池
    fcSearch.list = fcSearchRun(fcSearch.q);
    var sug = fcSugHTML();
    return '<div class="card fc-search">'
      + '<input class="fc-search-q" id="fcSearchQ" type="search" value="' + esc(fcSearch.q) + '"'
      + ' placeholder="搜单词或中文释义" autocomplete="off" autocorrect="off"'
      + ' autocapitalize="off" spellcheck="false">'
      + '<div class="fc-sug" id="fcSug"' + (sug ? '' : ' hidden') + '>' + sug + '</div>'
      + '</div>';
  }
  // 只换建议容器,不重绘整页:renderFlash() 会把输入框一起换掉,焦点和光标就丢了。
  function paintFcSug() {
    var box = $('#fcSug');
    if (!box) return;
    var sug = fcSugHTML();
    box.innerHTML = sug;
    if (sug) box.removeAttribute('hidden');
    else box.setAttribute('hidden', '');
  }
  function fcListHTML() {
    var search = fcSearchHTML();         // 搜索卡常驻,没到期也能查词
    // 首页一次算完:池子只排一次序,会话只读一次,别重绘时反复扫生词本。
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    var pool = fcStudyPool();
    var poolN = pool.length;
    var todayN = fcTodayDone();
    var remaining = sess.act.length + sess.que.length + fcPlanNewWords(excluded, pool).length;
    var limit = fcReviewLimit();
    var order = fcReviewOrder();
    if (!poolN && !remaining) {
      return search + '<div class="empty">今天没有要复习的词<br><span class="tiny">'
        + (todayN ? '今日已复习 ' + todayN + ' 词 · ' : '')
        + '读文章时点几个不认识的词,它们会出现在这里</span></div>';
    }
    var paused = !!(sess.act.length || sess.que.length);
    var full = remaining <= 0 && poolN > 0;
    var html = search
      + '<div class="card fc-hero">'
      + '<button class="btn primary fc-start' + (full ? ' faded' : '') + '" data-act="fc-start">'
      + (full ? '今日已达复习量' : (paused ? '继续复习' : '开始复习')) + '</button>'
      + '<div class="fc-home-stats">'
      + '<div class="fc-stat"><div class="fc-stat-k">设置复习量</div>'
      + '<div class="fc-stat-v"><span>' + limit + '</span>'
      + '<span class="fc-stepper">'
      + '<button type="button" data-act="fc-limit-dec" aria-label="减少复习量">−</button>'
      + '<button type="button" data-act="fc-limit-inc" aria-label="增加复习量">＋</button>'
      + '</span></div></div>'
      + '<div class="fc-stat"><div class="fc-stat-k">待复习数量</div>'
      + '<div class="fc-stat-v" id="fcPendingNum">' + remaining + '<small>词</small></div></div>'
      + '</div></div>'
      + '<div class="card fc-order"><div class="fc-order-title">复习顺序</div>'
      + '<div class="fc-order-opts">'
      + '<button type="button" class="fc-order-btn' + (order === 'new' ? ' on' : '')
      + '" data-act="fc-order" data-order="new">新词优先</button>'
      + '<button type="button" class="fc-order-btn' + (order === 'due' ? ' on' : '')
      + '" data-act="fc-order" data-order="due">历史优先</button>'
      + '<button type="button" class="fc-order-btn' + (order === 'random' ? ' on' : '')
      + '" data-act="fc-order" data-order="random">随机抽取</button>'
      + '</div></div>';
    if (full) html += '<div class="fc-limit-note">今日已复习 ' + todayN + ' 词，提高复习量可继续背词</div>';
    return html;
  }
  function fcDoneHTML() {
    return '<div class="card fc-hero"><div class="fc-count">这一轮复习完了</div>'
      + '<div class="fc-sum"><span>本轮复习 <b>' + fc.done + '</b></span>'
      + '<span>今日已复习 <b>' + fcTodayDone() + '</b></span></div>'
      + '<button class="btn primary block" data-act="fc-home">回到今日</button>'
      + (fcUndo ? '<button class="btn ghost block" data-act="fc-undo">撤销上一步</button>' : '')
      + '</div>';
  }
  var tabBadgeTimer = 0;
  function updateTabBadge() {
    var el = document.querySelector('#tabbar [data-tab="flash"] .tab-badge');
    if (!el) return;
    var n = 0;
    try { n = fcStudyPoolCount(); } catch (e) { n = 0; }
    if (n > 0) {
      el.textContent = n > 100 ? '99+' : String(n);
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }
  function scheduleTabBadge() {
    if (tabBadgeTimer) return;
    tabBadgeTimer = setTimeout(function () { tabBadgeTimer = 0; updateTabBadge(); }, 60);
  }
  function renderFlash() {
    current = 'flash';
    activeTab('flash');
    setTop('复习', {});
    var meta = $('#topMeta');
    if (meta) {
      meta.textContent = '今日已复习 ' + fcTodayDone();
      meta.classList.remove('hidden');
    }
    // 换内容前把复习页的进出动画收干净:fc-fall 是 both,类留在 #view 上
    // 新内容会继承 opacity:0,整页直接看不见。
    clearTimeout(fcAnimTimer);
    fcAnimTimer = 0;
    clearTimeout(fcEndTimer);
    fcEndTimer = 0;
    var viewBox = $('#view');
    if (viewBox) viewBox.classList.remove('fc-rise', 'fc-fall');
    var html = fc.phase === 'ask' ? fcCardHTML()
      : fc.phase === 'done' ? fcDoneHTML() : fcListHTML();
    $('#view').innerHTML = html;
    var q = $('#fcSearchQ');
    if (q) {
      // 每次输入只重算建议,不碰整页,输入框的焦点和光标位置都留着。
      q.addEventListener('input', function () {
        fcSearch.q = String(q.value || '').trim();
        fcSearch.list = fcSearchRun(fcSearch.q);
        paintFcSug();
      });
      // 回车:排序已保证完全匹配排第一,有就开它,没有就开第一条。
      q.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.keyCode !== 13) return;
        e.preventDefault();
        var w = fcSearch.q ? fcSearch.list[0] : '';
        if (!w) return;
        q.blur();
        openWord(w, false, '');
      });
    }
    updateTabBadge();
  }

  function toggleCtxZh(ctx, i) {
    var box = ctx.querySelector('[data-ctx-zh]');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    var row = revList[i];
    if (!row) return;
    box.hidden = false;
    box.textContent = scCache[row[1]] || '';
    if (box.textContent) return;
    box.textContent = '翻译中…';
    fetchOneSentence(row[1], function (zh) {
      if (!box.parentNode) return;
      box.textContent = zh || '译文没取到,稍后再试';
    });
  }

