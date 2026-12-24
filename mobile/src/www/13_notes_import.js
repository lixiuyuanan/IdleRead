  /* ---------------- 导入 / 导出 ---------------- */
  function exportState() {
    var text = JSON.stringify(S, null, 1);
    var name = 'ldleRead-' + todayKey() + '.json';
    if (window.Android && typeof window.Android.saveText === 'function') {
      try {
        window.Android.saveText(name, text);
        notify('已导出到手机的「下载」目录');
        return;
      } catch (e) { /* 退回浏览器下载 */ }
    }
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
      notify('已导出 ' + name);
    } catch (e) {
      notify('导出失败,可以改用桌面版备份');
    }
  }

  function importState(file) {
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () {
      var obj;
      try { obj = JSON.parse(String(fr.result || '')); } catch (e) { notify('这个文件不是有效的存档'); return; }
      if (!obj || typeof obj !== 'object' || (!obj.words && !obj.articles && !obj.days)) {
        notify('看起来不是闲读的存档'); return;
      }
      askConfirm('导入存档', '会替换现有进度、生词和设置。', false, function () {
        var base = defaultState();
        base.settings = freshSettings();
        if (obj.settings) for (var k in base.settings) {
          if (obj.settings[k] !== undefined) base.settings[k] = obj.settings[k];
        }
        ['articles', 'days', 'words', 'read_words', 'readPos'].forEach(function (k) {
          if (obj[k] && typeof obj[k] === 'object') base[k] = obj[k];
        });
        base.total_words = +obj.total_words || 0;
        base.last_stem = obj.last_stem || null;
        if (obj.hidden_books && typeof obj.hidden_books === 'object') base.hidden_books = obj.hidden_books;
        if (Array.isArray(obj.marks)) base.marks = obj.marks;   // 旧存档没这个字段就是空数组
        S = base;
        normalizeState();
        dropCaches();
        ctxCache.clear();
        revList = []; revBatch = []; revRanked = null; revWord = '';
        saveNow();
        applyTheme();
        applyReaderFont();
        go('me');
        notify('存档导入完成');
      });
    };
    fr.readAsText(file, 'utf-8');
  }

  /* ---------------- 荧光划线 + 笔记 ---------------- */
  // 一条划线记录 = 一篇文章某一段里的同一句话:句范围 a/b 定卡片, r 存段内被划的区间。
  function rangesHit(rs, s, e) {
    for (var i = 0; i < rs.length; i++) if (s < rs[i][1] && e > rs[i][0]) return true;
    return false;
  }
  function mergeRanges(rs) {
    var xs = [];
    for (var i = 0; i < rs.length; i++) {
      var a = +rs[i][0], b = +rs[i][1];
      if (b > a) xs.push([a, b]);
    }
    xs.sort(function (x, y) { return x[0] - y[0]; });
    var out = [];
    for (var j = 0; j < xs.length; j++) {
      var last = out.length ? out[out.length - 1] : null;
      if (last && xs[j][0] <= last[1]) last[1] = Math.max(last[1], xs[j][1]);
      else out.push([xs[j][0], xs[j][1]]);
    }
    return out;
  }
  function markById(id) {
    for (var i = 0; i < S.marks.length; i++) if (S.marks[i].i === id) return S.marks[i];
    return null;
  }
  // 只留还能对上原文的记录:删过的书、改过的段落自然消失。
  function liveMarks() {
    return S.marks.filter(function (m) {
      var a = A_MAP[m.s];
      return !!(a && a.p && a.p[+m.p] && m.r.length);
    }).sort(function (x, y) { return (+y.t || 0) - (+x.t || 0); });
  }
  function paraMarkRanges(stem) {
    var out = {};
    S.marks.forEach(function (m) {
      if (m.s !== stem) return;
      var p = +m.p;
      if (!out[p]) out[p] = [];
      out[p] = out[p].concat(m.r);
    });
    return out;
  }
  function markRangesOf(stem, para) {
    var out = [];
    S.marks.forEach(function (m) {
      if (m.s === stem && +m.p === para) out = out.concat(m.r);
    });
    return out;
  }
  // 选区「覆盖」某条划线:要么整条被选区包住,要么选区完全落在它的某一段里。
  // 只搭边不算,免得拖半个词就冒出「取消划线」。
  function coveredIds(rs) {
    var out = [];
    if (rs[1] <= rs[0]) return out;
    for (var i = 0; i < S.marks.length; i++) {
      var m = S.marks[i];
      if (m.s !== pop.stem || +m.p !== pop.para || !m.r.length) continue;
      var lo = m.r[0][0], hi = m.r[0][1], inside = false;
      for (var j = 0; j < m.r.length; j++) {
        lo = Math.min(lo, m.r[j][0]); hi = Math.max(hi, m.r[j][1]);
        if (rs[0] >= m.r[j][0] && rs[1] <= m.r[j][1]) inside = true;
      }
      if (inside || (rs[0] <= lo && rs[1] >= hi)) out.push(m.i);
    }
    return out;
  }
  // 记笔记时落在哪条:优先选区开头所在的那条,否则取第一条被覆盖的。
  function noteTarget(cov, rs) {
    for (var i = 0; i < cov.length; i++) {
      var m = markById(cov[i]);
      if (m && rangesHit(m.r, rs[0], rs[0] + 1)) return m.i;
    }
    return cov.length ? cov[0] : '';
  }
  // 同文同段同句子视为一条:再划线就并进已有记录,收藏夹里不会出现重复卡片。
  function saveMarkRanges(stem, para, ranges, sent) {
    var rs = mergeRanges(ranges);
    if (!rs.length || !sent) return null;
    var found = null;
    for (var i = 0; i < S.marks.length; i++) {
      var m = S.marks[i];
      if (m.s === stem && +m.p === para && +m.a === sent.start && +m.b === sent.end) {
        found = m;
        break;
      }
    }
    if (found) found.r = mergeRanges(found.r.concat(rs));
    else {
      found = { i: 'm' + Date.now().toString(36) + (mkSeq++), s: stem, p: para,
                a: sent.start, b: sent.end, r: rs, n: '', t: Date.now() };
      S.marks.unshift(found);
    }
    saveNow();
    return found;
  }
  function deleteMark(id) {
    S.marks = S.marks.filter(function (m) { return m.i !== id; });
    saveNow();
  }

  function paintParaMarks(para) {
    var el = $('.para[data-para="' + para + '"]');
    if (!el || !readerStem) return;
    var rs = markRangesOf(readerStem, para);
    wordSpans(el).forEach(function (s) {
      s.el.classList.toggle('mk', rangesHit(rs, s.start, s.end));
    });
  }
  var selPainted = [];
  function clearSel() {
    for (var i = 0; i < selPainted.length; i++) {
      if (selPainted[i] && selPainted[i].classList) selPainted[i].classList.remove('sel');
    }
    selPainted = [];
  }
  function popParaText() {
    var art = A_MAP[pop.stem];
    return art && art.p ? (art.p[pop.para] || '') : '';
  }
  function popParaEl() {
    var el = pop.el;
    if (el && el.parentNode && +el.dataset.para === pop.para) return el;
    el = $('.para[data-para="' + pop.para + '"]');
    pop.el = el;
    return el;
  }
  // 拖选手柄始终以一段连续的区间工作;已有划线的 r 可能是多段,只在落库时才拆开。
  function selRange() {
    var rs = mergeRanges(pop.ranges);
    return rs.length ? [rs[0][0], rs[rs.length - 1][1]] : [0, 0];
  }
  function selEls() {
    if (!pop.on) return [];
    var el = popParaEl();
    if (!el) return [];
    var rs = mergeRanges(pop.ranges);
    var key = pop.para + ':' + (rs.length ? rs[0][0] + ':' + rs[rs.length - 1][1] : '0:0');
    if (pop._selKey === key && pop._selEl === el && pop._sel) return pop._sel;
    var out = [];
    wordSpans(el).forEach(function (s) {
      if (rangesHit(rs, s.start, s.end)) out.push(s.el);
    });
    pop._selKey = key;
    pop._selEl = el;
    pop._sel = out;
    return out;
  }
  function paintSel(els) {
    clearSel();
    els = els || selEls();
    for (var i = 0; i < els.length; i++) {
      els[i].classList.add('sel');
      selPainted.push(els[i]);
    }
  }
  // 一次读完首尾词的位置,手柄和菜单都按同一份几何算,拖动时不再反复重排。
  function selGeom(els) {
    if (!els || !els.length) return null;
    var a = els[0].getBoundingClientRect();
    var b = els[els.length - 1].getBoundingClientRect();
    return {
      l: { x: a.left, y: a.bottom + 7 },
      r: { x: b.right, y: b.bottom + 7 },
      a: { x: (a.left + b.right) / 2, y: Math.min(a.top, b.top), b: Math.max(a.bottom, b.bottom) }
    };
  }
  // 手柄贴在选区首尾两端的外侧;多行时左端跟第一行、右端跟最后一行。
  function positionHandles(geom) {
    var show = pop.on && !pop.note;
    var l = $('.sel-hd[data-hd="l"]'), r = $('.sel-hd[data-hd="r"]');
    if (!show || !geom) {
      if (l) l.hidden = true;
      if (r) r.hidden = true;
      return;
    }
    if (l) {
      l.hidden = false;
      l.style.left = Math.round(geom.l.x - 22) + 'px';
      l.style.top = Math.round(geom.l.y - 22) + 'px';
    }
    if (r) {
      r.hidden = false;
      r.style.left = Math.round(geom.r.x - 22) + 'px';
      r.style.top = Math.round(geom.r.y - 22) + 'px';
    }
  }
  function popText() {
    var text = popParaText(), rs = mergeRanges(pop.ranges), parts = [];
    for (var i = 0; i < rs.length; i++) parts.push(text.slice(rs[i][0], rs[i][1]));
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }
  // 触点落到段内哪个字符:-1 表示这次不动(还在本段框里但没踩着文字)。
  function offsetAt(x, y) {
    var el = popParaEl();
    var text = popParaText();
    if (!el || !text.length) return null;
    var off = tapCharOffset(el, x, y);
    if (off >= 0) return clamp(off, 0, text.length);
    var r = el.getBoundingClientRect();
    if (y < r.top || x < r.left) return 0;
    if (y > r.bottom || x > r.right) return text.length;
    return null;
  }
  // 高亮和手柄都是整词粒度,但拖拽算的是字符偏移:松手时把两端吸到整词边界,
  // 否则会出现「画面整词、发出半词」(officials and → cials and)。
  // 落在空格/标点上不动,吸完再保证 start < end。
  function snapSelToWords() {
    if (!pop.on) return;
    var el = popParaEl();
    if (!el) return;
    var r = selRange(), start = r[0], end = r[1];
    if (end <= start) return;
    var spans = wordSpans(el), i;
    for (i = 0; i < spans.length; i++) {
      if (start > spans[i].start && start < spans[i].end) { start = spans[i].start; break; }
    }
    for (i = 0; i < spans.length; i++) {
      if (end > spans[i].start && end < spans[i].end) { end = spans[i].end; break; }
    }
    if (end <= start) return;
    if (start === r[0] && end === r[1]) return;
    pop.ranges = [[start, end]];
    syncSel();
  }
  // 拖完之后重算覆盖关系,菜单和手柄都按新选区走。
  function syncSel() {
    var rs = selRange();
    var txt = popText();
    if (txt !== pop.trText) {
      pop.trText = txt;
      pop.zh = '';
      pop.fail = false;
      // 选区一变,在途的译文就作废;busy 留着,等它自己回来收尾,不另发请求。
      if (pop.busy) pop.trSeq++;
    }
    pop.cov = coveredIds(rs);
    pop.id = noteTarget(pop.cov, rs);
    pop.confirm = false;
    var els = selEls();
    var geom = selGeom(els);
    paintSel(els);
    renderPop(geom);
  }

  function unmarkLabel(n, sure) {
    var what = n > 1 ? '取消 ' + n + ' 条划线' : '取消划线';
    return sure ? (n > 1 ? '确认取消 ' + n + ' 条划线' : '确认取消划线') : what;
  }
  function popItems() {
    if (pop.cov.length) {
      return [['sentence', '选中全句'], ['copy', '复制'], ['trans', '翻译'],
              ['note', '✎记笔记'], ['unmark', unmarkLabel(pop.cov.length, pop.confirm)]];
    }
    return [['sentence', '选中全句'], ['copy', '复制'],
            ['trans', '翻译'], ['mark', '✎划线']];
  }
  function popHTML() {
    if (pop.note) {
      var m = markById(pop.id);
      return '<button class="pop-x" data-pop="note-done">×</button>'
        + '<textarea class="pop-note" id="popNote" rows="3" maxlength="800" '
        + 'placeholder="给这句记点笔记">' + esc(m ? m.n : '') + '</textarea>';
    }
    var html = '<div class="pop-items">' + popItems().map(function (x) {
      return '<button class="pop-i' + (x[0] === 'unmark' && pop.confirm ? ' warn' : '')
        + '" data-pop="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
    if (pop.busy || pop.zh) {
      html += '<div class="pop-zh' + (pop.fail ? ' fail' : '') + '">'
        + (pop.busy ? '翻译中…' : esc(pop.zh)) + '</div>';
    }
    return '<button class="pop-x" data-pop="close">×</button>' + html;
  }
  function positionPop(geom, dims) {
    var el = $('#pop');
    var a = geom && geom.a;
    if (!a) return;
    // 菜单尺寸没变时直接用缓存,避免每帧读 offsetWidth/offsetHeight 触发重排。
    var w = dims ? dims.w : el.offsetWidth;
    var h = dims ? dims.h : el.offsetHeight;
    var vw = window.innerWidth || 390, vh = window.innerHeight || 844;
    var left = clamp(a.x - w / 2, 10, Math.max(10, vw - w - 10));
    var top = a.y - h - 12;
    if (top < 62) top = (a.b || a.y) + 26;
    top = clamp(top, 62, Math.max(62, vh - h - 12));
    el.style.left = Math.round(left) + 'px';
    el.style.top = Math.round(top) + 'px';
  }
  var popHideTimer = 0;
  function renderPop(geom) {
    var el = $('#pop'), body = $('#popBody');
    if (!el || !body) return;
    if (!pop.on) {
      if (el.classList.contains('hidden')) {
        if (body._popKey) { body.innerHTML = ''; body._popKey = ''; }
        el._popDims = null;
        positionHandles(null);
        return;
      }
      // 退场 140ms 后再真正隐藏,期间不吃点击。
      clearTimeout(popHideTimer);
      el.classList.remove('pop-in');
      el.classList.add('pop-out');
      popHideTimer = setTimeout(function () {
        if (pop.on) return;
        el.classList.add('hidden');
        el.classList.remove('pop-out');
        body.innerHTML = '';
        body._popKey = '';
        el._popDims = null;
      }, 140);
      positionHandles(null);
      return;
    }
    clearTimeout(popHideTimer);
    var wasOpen = !el.classList.contains('hidden') && !el.classList.contains('pop-out');
    var html = popHTML();
    var key = html + '@' + (window.innerWidth || 390);
    var dims = null;
    if (body._popKey !== key) {
      body.innerHTML = html;
      body._popKey = key;
    } else if (el._popDims && el._popDims.key === key) {
      dims = el._popDims;
    }
    el.classList.remove('hidden', 'pop-out');
    if (!dims) {
      dims = { w: el.offsetWidth, h: el.offsetHeight, key: key };
      el._popDims = dims;
    }
    var g = geom || selGeom(selEls());
    positionPop(g, dims);
    positionHandles(g);
    if (!wasOpen) {
      el.classList.remove('pop-in');
      el.classList.add('pop-in');
    }
  }
  function resetPop() {
    pop.on = false; pop.stem = ''; pop.para = -1; pop.ranges = [];
    pop.cov = []; pop.id = ''; pop.zh = ''; pop.fail = false; pop.busy = false;
    pop.note = false; pop.confirm = false;
    pop.el = null; pop._selKey = ''; pop._selEl = null; pop._sel = null;
    pop.trSeq++;                 // 关掉浮层会作废所有在途译文
    pop.trOwn = 0;
    pop.trText = '';
  }
  function closePop() {
    if (pop.note) savePopNote();
    resetPop();
    clearSel();
    renderPop();
    syncTopBtn();              // 划线浮层收起后按当前滚动位置还原
  }
  function popOpenFor(span, paraEl) {
    if (!readerStem || swap.busy) return;
    var seg = null;
    wordSpans(paraEl).forEach(function (s) { if (s.el === span) seg = s; });
    if (!seg) return;
    resetPop();
    pop.stem = readerStem;
    pop.para = +paraEl.dataset.para;
    pop.ranges = [[seg.start, seg.end]];
    pop.on = true;
    syncTopBtn();              // 长按浮层打开时先收起
    syncSel();
  }
  // 选区跨句就按句拆成多条记录,每张收藏卡片仍然只装一句话。
  function doMark() {
    var r = selRange(), rs = sentenceRanges(popParaText()), made = null;
    for (var i = 0; i < rs.length; i++) {
      if (r[1] <= rs[i].start || r[0] >= rs[i].end) continue;
      var m = saveMarkRanges(pop.stem, pop.para,
        [[Math.max(r[0], rs[i].start), Math.min(r[1], rs[i].end)]], rs[i]);
      if (m && !made) made = m;
    }
    if (!made) return;
    paintParaMarks(pop.para);
    syncSel();
    clearSel();     // 刚划完先看黄色,手柄留着继续微调
    notify('已划线');
  }
  function dropPopMark() {
    var para = pop.para, ids = pop.cov.slice();
    if (!ids.length) return;
    S.marks = S.marks.filter(function (m) { return ids.indexOf(m.i) < 0; });
    saveNow();
    closePop();
    paintParaMarks(para);
    notify(ids.length > 1 ? '已取消 ' + ids.length + ' 条划线' : '已取消划线');
  }
  function copyPopText() {
    var t = popText();
    if (!t) return;
    if (window.Android && typeof window.Android.copyText === 'function') {
      window.Android.copyText(t);
    } else notify('当前环境不能复制');
  }
  function translatePopText() {
    var t = popText();
    if (!t || pop.busy) return;
    if (scCache[t]) {
      pop.zh = scCache[t]; pop.fail = false;
      pop.trSeq++; pop.trOwn = 0; pop.trText = t;
      renderPop();
      return;
    }
    var mySeq = pop.trSeq = (pop.trSeq || 0) + 1;
    pop.trOwn = mySeq;
    pop.trText = t;
    pop.busy = true;
    pop.zh = '';
    renderPop();
    // 只有本次请求还是当前持有者时才收尾:关浮层/换选区/新请求都会换令牌。
    function done(zh) {
      if (pop.trSeq !== mySeq) {
        if (pop.trOwn === mySeq) {
          pop.trOwn = 0;
          pop.busy = false;
          if (pop.on) renderPop();
        }
        return;
      }
      pop.trOwn = 0;
      pop.busy = false;
      if (zh) keepSentTrans(t, zh);
      if (!pop.on || popText() !== t) return;
      pop.fail = !zh;
      pop.zh = zh || '译文没取到,稍后再试';
      renderPop();
    }
    translateChunk([t], 0, 1).then(function (arr) {
      done(String((arr && arr[0]) || '').trim());
    }, function () {
      done('');
    });
  }
  // 笔记不要手动保存:点 ×、失焦、关掉浮层都写进同一条,也不弹提示。
  function savePopNote() {
    var m = markById(pop.id), el = $('#popNote');
    if (m && el) { m.n = String(el.value).slice(0, 800); saveNow(); }
  }
  function popAct(act) {
    if (act === 'close') { closePop(); return; }
    if (act === 'sentence') {
      var r = selRange(), rs = sentenceRanges(popParaText());
      var lo = r[0], hi = r[1];
      for (var i = 0; i < rs.length; i++) {
        if (r[1] > rs[i].start && r[0] < rs[i].end) {
          lo = Math.min(lo, rs[i].start);
          hi = Math.max(hi, rs[i].end);
        }
      }
      pop.ranges = [[lo, hi]];
      syncSel();
      return;
    }
    if (act === 'copy') { copyPopText(); return; }
    if (act === 'trans') { translatePopText(); return; }
    if (act === 'mark') { doMark(); return; }
    if (act === 'unmark') {
      if (!pop.confirm) { pop.confirm = true; renderPop(); return; }
      dropPopMark();
      return;
    }
    if (act === 'note') {
      pop.note = true;
      renderPop();
      var box = $('#popNote');
      if (box) box.focus();
      return;
    }
    if (act === 'note-done') { savePopNote(); pop.note = false; renderPop(); }
  }

  /* ---- 收藏页「划线」tab ---- */
  function markSnipHTML(text, rs, base) {
    var out = '', pos = 0;
    for (var i = 0; i < rs.length; i++) {
      var a = Math.max(+rs[i][0], base) - base;
      var b = Math.min(+rs[i][1], base + text.length) - base;
      if (b <= a || a < pos) continue;
      out += esc(text.slice(pos, a)) + '<b class="mk-hl">' + esc(text.slice(a, b)) + '</b>';
      pos = b;
    }
    return out + esc(text.slice(pos));
  }
  function markCardHTML(m) {
    var art = A_MAP[m.s];
    var sent = String(art.p[+m.p]).slice(+m.a, +m.b);
    var sure = mkConfirm === m.i;
    return '<div class="mk-card" data-mk="' + esc(m.i) + '">'
      + '<div class="mk-sent">' + markSnipHTML(sent, m.r, +m.a) + '</div>'
      + '<textarea class="mk-note" data-mk-note="' + esc(m.i) + '" rows="1" maxlength="800" '
      + 'placeholder="给这句记点笔记">' + esc(m.n || '') + '</textarea>'
      + '<div class="mk-zh" data-mk-zh="' + esc(m.i) + '" hidden></div>'
      + '<div class="mk-row"><span class="mk-meta">' + esc(artTitle(art)) + ' · '
      + esc(timeLabel(+m.t)) + '</span>'
      + '<button class="lnk" data-act="mk-tr">翻译</button>'
      + '<button class="lnk" data-act="mk-go">查看原文</button>'
      + '<button class="lnk del' + (sure ? ' sure' : '') + '" data-act="mk-del">'
      + (sure ? '确认删除' : '删除') + '</button></div></div>';
  }
  function marksTabHTML() {
    var list = liveMarks();
    if (!list.length) {
      return '<div class="card"><div class="fav-empty">还没有划线<br>'
        + '<span class="tiny">阅读时长住一个词,再拖两端就能划出整句</span></div></div>';
    }
    return '<div class="card mk-sec"><div class="card-title">✎划线句子 '
      + '<span class="tiny muted">' + list.length + ' 条</span></div>'
      + list.map(markCardHTML).join('') + '</div>';
  }
  function saveMarkNote(id, text) {
    var m = markById(id);
    if (!m) return false;
    m.n = String(text || '').slice(0, 800);
    saveNow();
    return true;
  }
  function markCardAct(act, card) {
    var m = markById(card.dataset.mk);
    if (!m) return;
    if (act === 'mk-del') {
      if (mkConfirm !== m.i) { mkConfirm = m.i; renderFavorites(); return; }
      mkConfirm = '';
      deleteMark(m.i);
      renderFavorites();
      notify('已删除划线');
      return;
    }
    if (act === 'mk-go') { openMarkOrigin(m.i); return; }
    if (act === 'mk-tr') { translateMarkCard(m, card); }
  }
  function translateMarkCard(m, card) {
    var box = card.querySelector('[data-mk-zh]');
    if (!box || mkZhBusy) return;
    var sent = String(A_MAP[m.s].p[+m.p]).slice(+m.a, +m.b).trim();
    if (!sent) return;
    box.hidden = false;
    if (scCache[sent]) { box.textContent = scCache[sent]; return; }
    mkZhBusy = m.i;
    box.textContent = '翻译中…';
    fetchOneSentence(sent, function (zh) {
      mkZhBusy = '';
      if (box.parentNode) box.textContent = zh || '译文没取到,稍后再试';
    });
  }
  function openMarkOrigin(id) {
    var m = markById(id);
    if (!m) return;
    openReader(m.s);
    if (!readerStem) return;
    var el = $('.para[data-para="' + (+m.p) + '"]');
    if (!el) return;
    var nodes = [];
    wordSpans(el).forEach(function (s) {
      if (rangesHit(m.r, s.start, s.end)) nodes.push(s.el);
    });
    flashSpans(el, nodes);
  }

