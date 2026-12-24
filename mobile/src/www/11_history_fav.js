  /* ---------------- 历史 ---------------- */
  function renderHistory() {
    current = 'history';
    activeTab('me');
    setTop('历史记录', {
      back: true,
      action: S.history.length ? { label: '清空', fn: clearHistory } : null
    });
    var rows = S.history.filter(function (x) { return x && A_MAP[x.s]; });
    if (!rows.length) {
      $('#view').innerHTML = '<div class="empty">还没有阅读记录<br>'
        + '<span class="tiny">打开过的文章会出现在这里,最多留 ' + HISTORY_MAX + ' 篇</span></div>';
      return;
    }
    $('#view').innerHTML = '<div class="art-list">' + rows.map(function (x) {
      var a = A_MAP[x.s];
      var st = S.articles[x.s] || {};
      var meta = '<span>' + timeLabel(x.at) + '</span>'
        + '<span>' + levelName(a.l) + '</span><span>' + fmt(a.w) + ' 词</span>';
      if (st.done) meta += '<span class="art-done">已读完</span>';
      if (isFav(x.s)) meta += '<span class="fav-mark">★ 已收藏</span>';
      return '<div class="art" data-stem="' + esc(x.s) + '">'
        + '<div class="art-main"><div class="art-title">' + esc(artTitle(a)) + '</div>'
        + '<div class="art-meta">' + meta + '</div></div>'
        + '<div class="art-side">打开</div></div>';
    }).join('') + '</div>';
  }

  /* ---------------- 已读完 ---------------- */
  // 读完日期优先用 articles[stem].done_at;老数据没这个字段就拿历史里的时间兜底。
  function renderDone() {
    current = 'done';
    activeTab('me');
    setTop('已读完', { back: true });
    var histAt = {};
    for (var h = 0; h < S.history.length; h++) {
      var item = S.history[h];
      if (item && item.s) histAt[item.s] = +item.at || 0;
    }
    var rows = [];
    for (var stem in S.articles) {
      var st = S.articles[stem];
      if (!st || !st.done || !A_MAP[stem]) continue;
      var day = String(st.done_at || '').slice(0, 10);
      var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
      var ts = dm ? new Date(+dm[1], +dm[2] - 1, +dm[3]).getTime() : 0;
      if (!(ts > 0)) ts = histAt[stem] || 0;
      rows.push({ s: stem, day: day, ts: ts });
    }
    // 新的在前;两样时间都没有的排最后。
    rows.sort(function (x, y) { return y.ts - x.ts; });
    if (!rows.length) {
      $('#view').innerHTML = '<div class="empty">还没有读完的文章<br>'
        + '<span class="tiny">把文章读到最后一屏，会自动记一篇</span></div>';
      return;
    }
    $('#view').innerHTML = '<div class="art-list">' + rows.map(function (x) {
      var a = A_MAP[x.s];
      var when = x.day || (x.ts ? timeLabel(x.ts) : '');
      var meta = (when ? '<span>' + esc(when) + '</span>' : '')
        + '<span>' + levelName(a.l) + '</span><span>' + fmt(a.w) + ' 词</span>'
        + '<span class="art-done">已读完</span>';
      return '<div class="art" data-stem="' + esc(x.s) + '">'
        + '<div class="art-main"><div class="art-title">' + esc(artTitle(a)) + '</div>'
        + '<div class="art-meta">' + meta + '</div></div>'
        + '<div class="art-side">打开</div></div>';
    }).join('') + '</div>';
  }

  function clearHistory() {
    askConfirm('清空历史记录', '生词、收藏和进度不受影响。', true, function () {
      S.history = [];
      saveNow();
      renderHistory();
      notify('历史记录已清空');
    });
  }

  /* ---------------- 收藏夹 ---------------- */
  function favRowsIn(id) {
    return Object.keys(S.favorites.map).filter(function (stem) {
      return S.favorites.map[stem] === id && A_MAP[stem];
    });
  }

  function favRowHTML(stem) {
    var a = A_MAP[stem];
    var st = S.articles[stem] || {};
    var meta = '<span>' + levelName(a.l) + '</span><span>' + fmt(a.w) + ' 词</span>';
    meta += verdictHTML(a, false);
    if (st.done) meta += '<span class="art-done">已读完</span>';
    return '<div class="art" data-stem="' + esc(stem) + '">'
      + '<div class="art-main"><div class="art-title">' + esc(artTitle(a)) + '</div>'
      + '<div class="art-meta">' + meta + '</div></div>'
      + '<div class="art-side"><div class="fav-acts">'
      + '<button class="btn small ghost" data-fav-move="' + esc(stem) + '">移动</button>'
      + '<button class="btn small ghost" data-fav-remove="' + esc(stem) + '">移除</button>'
      + '</div></div></div>';
  }

  function favTabsHTML() {
    return '<div class="fav-tabs">'
      + '<button class="fav-tab' + (favTab === 'arts' ? ' on' : '') + '" data-favtab="arts">文章</button>'
      + '<button class="fav-tab' + (favTab === 'mk' ? ' on' : '') + '" data-favtab="mk">划线</button>'
      + '</div>';
  }

  function renderFavorites() {
    current = 'favs';
    activeTab('me');
    setTop('收藏夹', {
      back: true,
      action: favTab === 'arts' ? { label: '＋', fn: newFolderSheet } : null
    });
    var html = favTabsHTML();
    var html = favTabsHTML();
    if (favTab === 'mk') {
      html += marksTabHTML();
    } else {
      favFolders().forEach(function (f) {
        var rows = favRowsIn(f.id);
        html += '<div class="card fav-folder">'
          + '<div class="fav-head"><div class="grow"><b>' + esc(f.name) + '</b>'
          + '<span class="tiny muted"> · ' + rows.length + ' 篇</span></div>'
          + '<button class="btn small ghost" data-fav-rename="' + esc(f.id) + '">重命名</button>'
          + '<button class="btn small ghost" data-fav-delfolder="' + esc(f.id) + '">删除</button></div>';
        html += rows.length
          ? '<div class="art-list">' + rows.map(favRowHTML).join('') + '</div>'
          : '<div class="fav-empty">这个收藏夹还是空的<br><span class="tiny">在阅读页点右上角的星标加入</span></div>';
        html += '</div>';
      });
    }
    var y = favScroll[favTab] || 0;
    if (!y) $('#view').scrollTop = 0;
    $('#view').innerHTML = html;
    if (y) requestAnimationFrame(function () {
      if (current === 'favs') $('#view').scrollTop = y;
    });
  }

  function newFolderSheet() {
    folderNameSheet({
      title: '新建收藏夹', value: '', ok: '创建',
      onOk: function (name) {
        S.favorites.folders.push({ id: 'f' + Date.now().toString(36), name: name });
        saveNow();
        renderFavorites();
        notify('已新建「' + name + '」');
      }
    });
  }

  function renameFolderSheet(id) {
    folderNameSheet({
      title: '重命名收藏夹', value: favFolderName(id), ok: '保存',
      onOk: function (name) {
        favFolders().forEach(function (f) { if (f.id === id) f.name = name; });
        saveNow();
        renderFavorites();
        notify('已改名为「' + name + '」');
      }
    });
  }

  function folderNameSheet(opts) {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">' + esc(opts.title) + '</div>'
      + '<input class="field" id="folderNameInput" maxlength="20" placeholder="收藏夹名字" value="'
      + esc(opts.value || '') + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-close="1">取消</button>'
      + '<button class="btn primary" data-folder-ok="1">' + esc(opts.ok || '保存') + '</button></div>');
    $('#sheet')._folderOk = opts.onOk;
  }

  function deleteFolder(id) {
    var name = favFolderName(id);
    var n = favRowsIn(id).length;
    askConfirm('删除收藏夹「' + name + '」',
      (n ? '夹里的 ' + n + ' 篇收藏会一起移除。' : '')
      + '文章本身和阅读进度都不受影响。确定删除这个收藏夹吗?',
      true, function () {
        S.favorites.folders = favFolders().filter(function (f) { return f.id !== id; });
        Object.keys(S.favorites.map).forEach(function (stem) {
          if (S.favorites.map[stem] === id) delete S.favorites.map[stem];
        });
        if (!favFolders().length) favFolders().push({ id: DEFAULT_FAV.id, name: DEFAULT_FAV.name });
        saveNow();
        renderFavorites();
        notify('已删除「' + name + '」');
      });
  }

  function removeFav(stem) {
    if (!isFav(stem)) return;
    delete S.favorites.map[stem];
    saveNow();
    renderFavorites();
    notify('已取消收藏');
  }

  function moveFavSheet(stem) {
    var cur = favFolderOf(stem);
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div><div class="menu-title">移到收藏夹</div>'
      + favFolders().map(function (f) {
        return '<button class="menu-row" data-fav-to="' + esc(f.id) + '" data-fav-stem="' + esc(stem) + '">'
          + '<span class="menu-icon">' + (f.id === cur ? '✓' : '') + '</span>'
          + '<span class="grow"><b>' + esc(f.name) + '</b>'
          + '<small>' + favRowsIn(f.id).length + ' 篇</small></span>'
          + '<span class="menu-arrow">›</span></button>';
      }).join(''));
  }

  function setFavFolder(stem, id) {
    if (!A_MAP[stem] || !favFolderName(id)) return;
    S.favorites.map[stem] = id;
    saveNow();
    renderFavorites();
    notify('已移到「' + favFolderName(id) + '」');
  }

  /* ---------------- 统计 ---------------- */
  function stageBuckets() {
    var b = { '初遇': 0, '再见': 0, '熟识': 0, '掌握': 0, '不会': 0, '已忽略': 0 };
    for (var w in S.words) {
      var rec = S.words[w];
      if (!rec || typeof rec !== 'object') continue;
      var st = +rec.st || 0;
      if (st === IGNORED) b['已忽略']++;
      else if (st === WELLKNOWN) b['掌握']++;
      else if (+rec.no) b['不会']++;
      else b[stageOf(Math.max(+rec.n || 0, 1))]++;
    }
    return b;
  }
  function estimateVocab() {
    var pool = [], known = [];
    for (var w in S.words) {
      var rec = S.words[w];
      if (!rec || typeof rec !== 'object') continue;
      var st = +rec.st || 0;
      if (st === WELLKNOWN) { known.push(rankOf(w)); continue; }
      if (st === IGNORED) continue;
      if (!(+rec.no || +rec.chk)) continue;
      if (isKnown(w) || isProper(w)) continue;
      var r = rankOf(w);
      if (r) pool.push(r);
    }
    pool.sort(function (a, b) { return a - b; });
    if (pool.length < 5) return null;
    known = known.filter(Boolean).sort(function (a, b) { return a - b; });
    var q1 = quantile(pool, 0.25);
    var hi = clamp(pool[0], 500, 20000);      // 生词里最高频的那个,作上界
    var lo = known.length ? clamp(known[known.length - 1], 500, 20000) : null;
    var crossed = lo !== null && lo > hi;
    var vocab = clamp(crossed ? q1 : Math.min(q1, hi), 500, 20000);
    return { vocab: Math.round(vocab), n: pool.length, q1: Math.round(q1), band: lo !== null && !crossed, low: lo };
  }
  function quantile(sorted, p) {
    var pos = (sorted.length - 1) * p, base = Math.floor(pos), rest = pos - base;
    if (sorted[base + 1] === undefined) return sorted[base];
    return sorted[base] + (sorted[base + 1] - sorted[base]) * rest;
  }

  /* ---------------- 范围掌握度 ---------------- */
  // 按内置词表标记独立统计:一个词带几个标记就在几个范围里各算一次。
  var masteryIdxCache = null;
  var masterySel = '';
  function masteryIndex() {
    if (masteryIdxCache) return masteryIdxCache;
    var idx = {}, tagSet = {}, i;
    for (i = 0; i < MASTERY_RANGES.length; i++) {
      idx[MASTERY_RANGES[i].key] = [];
      tagSet[MASTERY_RANGES[i].key] = 1;
    }
    for (var k in DICT) {
      if (!Object.prototype.hasOwnProperty.call(DICT, k)) continue;
      var v = DICT[k];
      if (!v || typeof v !== 'object' || !v[3]) continue;
      var ts = String(v[3]).split(/\s+/);
      for (i = 0; i < ts.length; i++) {
        if (tagSet[ts[i]]) idx[ts[i]].push(k);
      }
    }
    masteryIdxCache = idx;
    return idx;
  }
  // 熟悉 = 已掌握或复习到 30/60 天;一般 = 通过过但还在 3/7 天阶段;
  // 不熟 = 标过不会、正在攒进度、或只查过没通过;未学 = 词典里有但没学。
  function masteryWordClass(rec) {
    if (!rec || typeof rec !== 'object') return 'new';
    var st = +rec.st || 0;
    if (st === IGNORED) return 'ign';
    if (st === WELLKNOWN) return 'fam';
    if (+rec.no) return 'weak';
    var pass = +rec.pass || 0;
    if (pass > 0 || rec.fg) {
      var lv = (rec.revLv === undefined || rec.revLv === null || !isFinite(+rec.revLv))
        ? -1 : clamp(Math.round(+rec.revLv), 0, 3);
      if (lv >= 3 || (lv < 0 && stabOf(rec) >= 21)) return 'fam';
      return 'gen';
    }
    if (+rec.fp > 0 || +rec.chk > 0) return 'weak';
    return 'new';
  }
  function masterySummary() {
    var idx = masteryIndex(), out = [];
    for (var i = 0; i < MASTERY_RANGES.length; i++) {
      var r = MASTERY_RANGES[i], list = idx[r.key] || [];
      var c = { fam: 0, gen: 0, weak: 0, new: 0, ign: 0 };
      for (var j = 0; j < list.length; j++) {
        c[masteryWordClass(own(S.words, list[j]))]++;
      }
      var total = c.fam + c.gen + c.weak + c.new;
      var score = total ? (c.fam + c.gen * 0.5) / total * 100 : 0;
      out.push({ key: r.key, label: r.label, c: c, total: total, score: score });
    }
    return out;
  }
  function masterySelected() {
    if (masterySel) {
      for (var i = 0; i < MASTERY_RANGES.length; i++) {
        if (MASTERY_RANGES[i].key === masterySel) return masterySel;
      }
    }
    var m = S && S.settings ? S.settings.known_mode : '';
    for (var j = 0; j < MASTERY_RANGES.length; j++) {
      if (MASTERY_RANGES[j].key === m) return m;
    }
    return 'zk';
  }
  function masteryPctText(v) {
    return (+v || 0).toFixed(2).replace(/\.?0+$/, '') + '%';
  }
  function renderMasteryHTML() {
    var list = masterySummary(), sel = masterySelected(), cur = list[0];
    for (var i = 0; i < list.length; i++) {
      if (list[i].key === sel) { cur = list[i]; break; }
    }
    if (!cur) return '';
    var c = cur.c, total = cur.total || 1;
    var wFam = c.fam / total * 100, wGen = c.gen / total * 100;
    var wWeak = c.weak / total * 100, wNew = c.new / total * 100;
    var html = '<div class="card mastery-card">'
      + '<div class="mastery-head"><div class="card-title">词汇掌握</div>'
      + '<span class="mastery-note">按词表标记独立统计</span></div>'
      + '<div class="mastery-hero">'
      + '<div class="mastery-hero-top">'
      + '<div class="mastery-scope-wrap"><span class="mastery-scope">' + esc(cur.label) + '</span>'
      + '<span class="mastery-total">共 ' + fmt(cur.total) + ' 词</span></div>'
      + '<b class="mastery-big">' + masteryPctText(cur.score) + '</b></div>'
      + '<div class="mastery-stack" aria-hidden="true">'
      + '<i class="ms-fam" style="width:' + wFam + '%"></i>'
      + '<i class="ms-gen" style="width:' + wGen + '%"></i>'
      + '<i class="ms-weak" style="width:' + wWeak + '%"></i>'
      + '<i class="ms-new" style="width:' + wNew + '%"></i>'
      + '</div>'
      + '<div class="mastery-legend">'
      + '<span><i class="ms-dot ms-fam"></i>熟悉 <b>' + fmt(c.fam) + '</b></span>'
      + '<span><i class="ms-dot ms-gen"></i>一般 <b>' + fmt(c.gen) + '</b></span>'
      + '<span><i class="ms-dot ms-weak"></i>不熟 <b>' + fmt(c.weak) + '</b></span>'
      + '<span><i class="ms-dot ms-new"></i>未学 <b>' + fmt(c.new) + '</b></span>'
      + '</div>'
      + (c.ign ? '<div class="mastery-ign">另有 ' + fmt(c.ign) + ' 词已忽略，不计入掌握度</div>' : '')
      + '</div>'
      + '<div class="mastery-list">';
    for (var j = 0; j < list.length; j++) {
      var it = list[j], on = it.key === cur.key;
      html += '<button type="button" class="mastery-row' + (on ? ' on' : '')
        + '" data-act="mastery-range" data-range="' + esc(it.key) + '"'
        + ' style="--d:' + (j * 45) + 'ms" aria-pressed="' + (on ? 'true' : 'false') + '">'
        + '<span class="mastery-label">' + esc(it.label) + '</span>'
        + '<span class="mastery-bar"><i style="width:' + it.score.toFixed(2) + '%"></i></span>'
        + '<span class="mastery-pct">' + masteryPctText(it.score) + '</span>'
        + '<span class="chev">›</span></button>';
    }
    html += '</div>'
      + '<div class="mastery-foot">掌握度 = (熟悉 + 0.5 × 一般) ÷ 范围内词数，已忽略不计入</div>'
      + '</div>';
    return html;
  }

  function renderStats() {
    current = 'stats';
    activeTab('stats');
    setTop('统计');
    var goal = Math.max(+S.settings.goal_words || 150, 1);
    var today = S.days[todayKey()] || { words: 0, checks: 0 };
    var tw = +today.words || 0;
    var week = 0, days7 = [];
    for (var i = 6; i >= 0; i--) {
      var d = addDays(new Date(), -i), k = isoDate(d);
      var v = +(((S.days[k] || {}).words) || 0);
      days7.push([d, k, v]);
      week += v;
    }
    var peak = Math.max.apply(null, days7.map(function (x) { return x[2]; }).concat([1]));
    var doneN = 0;
    for (var s in S.articles) if (S.articles[s] && S.articles[s].done && A_MAP[s]) doneN++;
    var totalReadWords = Object.keys(S.read_words || {}).length;
    var b = stageBuckets();
    var est = estimateVocab();

    var html = renderMasteryHTML();
    html += '<div class="stat-grid" style="margin-top:10px">'
      + statCard('今日', fmt(tw), '目标 ' + fmt(goal) + ' 词 · 查词 ' + (+today.checks || 0) + ' 次')
      + statCard('达标天数', metDays() + ' 天', '连续 ' + streak() + ' 天')
      + statCard('近 7 天', fmt(week), '平均 ' + fmt(Math.round(week / 7)) + ' 词/天')
      + statCard('累计', fmt(S.total_words || 0), '已读 ' + doneN + ' 篇')
      + '</div>';

    html += '<div class="card" style="margin-top:10px">'
      + '<div class="card-title">近 7 天每天读了多少词</div>'
      + '<div class="bar-box">'
      + days7.map(function (x, idx) {
        var d = x[0], v = x[2];
        var pct = v ? Math.max(4, Math.round(v / peak * 100)) : 0;
        var label = (d.getMonth() + 1) + '/' + d.getDate();
        return '<div class="bar' + (idx === 6 ? ' today' : '') + '" title="' + isoDate(d) + ' · ' + v + ' 词">'
          + '<i style="height:' + pct + '%;--d:' + (idx * 35) + 'ms"></i><span>' + label + '</span></div>';
      }).join('')
      + '</div>'
      + '<div class="tiny faint" style="margin-top:8px">峰值 ' + fmt(peak) + ' 词 · 今天 ' + fmt(tw) + ' 词</div>'
      + '</div>';

    html += '<div class="card" style="margin-top:10px">'
      + '<div class="card-title">生词本</div>'
      + '<div class="meta-grid">'
      + Object.keys(b).map(function (k) {
        return '<div class="meta-cell"><b>' + b[k] + '</b><span>' + k + '</span></div>';
      }).join('')
      + '</div>'
      + '<div class="tiny muted" style="margin-top:10px">读过 ' + fmt(totalReadWords)
      + ' 个词 · 生词本 ' + fmt(activeWords().length) + ' 个词</div>'
      + '</div>';

    if (est) {
      html += '<div class="card" style="margin-top:10px">'
        + '<div class="card-title">词汇量估计</div>'
        + '<div class="stat-v">≈ ' + fmt(est.vocab) + ' <small>词</small></div>'
        + '<div class="tiny muted" style="margin-top:6px">按你标为生词的 ' + est.n + ' 个词反推,'
        + '取下界;标得越多越准。</div></div>';
    }

    html += '<div class="set-foot">读闲书,长词汇 · 本地运行,数据只存这台手机</div>';
    $('#view').innerHTML = html;
  }
  function statCard(k, v, sub) {
    return '<div class="stat"><div class="stat-k">' + esc(k) + '</div>'
      + '<div class="stat-v">' + esc(v) + '</div>'
      + '<div class="stat-sub">' + esc(sub) + '</div></div>';
  }

