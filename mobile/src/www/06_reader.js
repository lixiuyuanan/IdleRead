  /* ---------------- 跟手翻页 ---------------- */
  var SWAP_RATIO = 0.6;   // 拖过 60% 屏宽算完成
  var SWAP_VEL = 0.5;     // 或同向速度 ≥ 0.5 px/ms
  var SWAP_DAMP = 0.3;    // 首尾页继续向外拖的阻尼
  var SWAP_MS = 200;
  var SWAP_LOCK = 8;      // 先走 8px 再判横竖

  // dir=1 看后一页(目标页从右边进来),dir=-1 看前一页。
  function swapTarget(mode, dir, key) {
    if (mode === 'levels') {
      // 语境复习页(从生词本/我的进来)左滑退回阅读列表,不然进去就是死胡同。
      if (key === undefined && current === 'review') {
        return dir < 0 ? { page: 'read' } : null;
      }
      var order = levelOrder(), i = order.indexOf(readLevel);
      if (i < 0) return null;
      if (key === undefined) {
        // 同一档内先按主题分类走,走完再进下一档,最后一档走完接底部「复习」tab。
        var steps = topicSteps(readLevel), cur = topicPick[readLevel] || 0;
        var si = steps.indexOf(cur);
        if (si < 0) si = 0;
        if (dir > 0) {
          if (si < steps.length - 1) return { level: readLevel, topic: steps[si + 1] };
          var nx = order[i + 1];
          if (nx === undefined) return { tab: 'flash' };
          return { level: nx, topic: 0 };
        }
        if (si > 0) return { level: readLevel, topic: steps[si - 1] };
        var pv = order[i - 1];
        if (pv === undefined) return null;
        var ps = topicSteps(pv);
        return { level: pv, topic: ps[ps.length - 1] };
      }
      var lv = +key;
      if (lv === undefined || order.indexOf(lv) < 0) return null;
      return { level: lv };
    }
    var ids = TABS.map(function (t) { return t.id; });
    var j = ids.indexOf(current);
    if (j < 0) return null;
    var name = (key === undefined) ? ids[j + dir] : key;
    if (!name || ids.indexOf(name) < 0) return null;
    return { tab: name };
  }

  function swapSnap() {
    var bar = $('.chips');
    var on = $('#tabbar').querySelector('.tab.on');
    return {
      current: current, level: readLevel, topic: topicPick[readLevel] || 0, action: topAction,
      ai: topAiAction,
      title: $('#topTitle').textContent,
      back: !$('#backBtn').classList.contains('hidden'),
      tab: on ? on.dataset.tab : '',
      scroll: viewEl.scrollTop,
      strip: bar ? bar.scrollLeft : 0,
      last_level: S.settings.last_level,
      home_pos: S.settings.home_pos
    };
  }

  function swapTx(el, x) { if (el) el.style.transform = 'translateX(' + x + 'px)'; }

  // 等级条在 #view 外面,翻页时本来就不动;拖动期间只切选中态,不滚条子,居中留到落位。
  function paintLevelStrip(l, scroll) {
    var box = $('#levelStrip .chips');
    if (!box) return;
    $$('.chip', box).forEach(function (c) {
      c.classList.toggle('on', +c.dataset.level === +l);
    });
    if (scroll !== undefined) box.scrollLeft = scroll;
    syncChipsEdge(box);
  }

  // 旧页整体搬进 ghost(连监听和状态一起走),#view 用来渲染目标页,两者一起平移。
  // 搬走后触摸还在 document 上冒泡,所以手势监听挂在 document 而不是 #view。
  function swapStart(mode, dir, key, noCenter) {
    swap.busy = true;
    swap.dragging = true;
    swap.noCenter = !!noCenter;
    swap.willCommit = false;
    // 转场动画播到一半就开始拖的话,立刻摘掉动画类,不然会盖住手势的 transform。
    clearTimeout(viewAnimTimer);
    viewEl.classList.remove('anim-push', 'anim-pop');
    // 两层转场可能还留着上一页的 ghost,同样立刻清掉,别让它跟着一起滑。
    clearTimeout(viewSwapTimer);
    var staleGhost = document.querySelector('.view-ghost-anim');
    if (staleGhost && staleGhost.parentNode) staleGhost.parentNode.removeChild(staleGhost);
    swap.dir = +dir > 0 ? 1 : -1;
    swap.w = Math.max(120, viewEl.clientWidth || window.innerWidth);
    swap.ghost = null;
    swap.cur = null;
    swap.tgt = null;
    swap.snap = null;
    swap.tgtTop = null;
    swap.stripOn = false;
    swap.tgtTab = false;
    var tgt = swapTarget(mode, swap.dir, key);
    if (!tgt) {
      swap.edge = true;
      swap.cur = viewEl;
      return;
    }
    swap.edge = false;
    swap.mode = mode;
    swap.tgtTab = !!(tgt.tab || tgt.page);
    swap.snap = swapSnap();
    var r = viewEl.getBoundingClientRect();
    var g = document.createElement('div');
    g.className = 'view-ghost';
    g.style.left = r.left + 'px';
    g.style.top = r.top + 'px';
    g.style.width = r.width + 'px';
    g.style.height = r.height + 'px';
    while (viewEl.firstChild) g.appendChild(viewEl.firstChild);
    document.body.appendChild(g);
    g.scrollTop = swap.snap.scroll;
    swap.ghost = g;
    swap.cur = g;
    swap.tgt = viewEl;
    swap.stripOn = !$('#levelStrip').classList.contains('hidden');
    // 整页切换(tab 或 page):顶栏、tab 高亮、等级条都按旧页摆,落位再切。
    if (tgt.tab) go(tgt.tab);
    else if (tgt.page) {
      go(tgt.page);
      // 从阅读滑进来的,返回键要能退回阅读而不是掉到「我的」。
      if (tgt.page === 'review') reviewFrom = swap.snap.current || 'read';
    }
    else selectLevel(tgt.level, tgt.topic);
    if (tgt.tab || tgt.page) {
      // 顶栏标题和 tab 高亮先按旧页留着,动画落位再切,回弹时不会闪一下。
      var on = $('#tabbar').querySelector('.tab.on');
      swap.tgtTop = {
        title: $('#topTitle').textContent,
        back: !$('#backBtn').classList.contains('hidden'),
        action: topAction,
        ai: topAiAction,
        tab: on ? on.dataset.tab : ''
      };
      setTop(swap.snap.title, { back: swap.snap.back, action: swap.snap.action, ai: swap.snap.ai });
      activeTab(swap.snap.tab);
    }
    if (mode === 'levels') {
      // 目标是切到统计页时等级条必须一路收起;再 remove 一次会先收后展闪一下。
      // 整页目标(tab / 复习页)同理:目标页自己已经把条子摆好,别再插手。
      if (!swap.tgtTab) {
        $('#levelStrip').classList.remove('hidden');
        // 手势换档:转场里仍显示旧档,落位再切。点 chip 换档不能画回旧档——
        // selectLevel 已把选中态落到新档并居中,再画回旧档会让蓝色选中框 A-B-A 来回跳。
        if (!swap.noCenter) paintLevelStrip(swap.snap.level, swap.snap.strip);
      }
    } else {
      $('#levelStrip').classList.toggle('hidden', !swap.stripOn);
    }
    swapTx(g, 0);
    swapTx(viewEl, swap.dir * swap.w);
  }

  // 拖动中「这一下会不会落位」的实时判定:与 touchend 的提交条件完全一致(far || flick)。
  // 只读状态,不碰 DOM;swapFollow 用它驱动选中框,swapSettle 用它兜底。
  function swapWillCommit(dx) {
    if (swap.edge) return false;
    var far = Math.abs(dx) >= swap.w * SWAP_RATIO;
    var flick = Math.abs(swipe.v) >= SWAP_VEL && ((swipe.v < 0) === (dx < 0));
    return far || flick;
  }

  function swapFollow(dx) {
    if (swap.edge) { swapTx(viewEl, dx * SWAP_DAMP); return; }
    swapTx(swap.cur, dx);
    swapTx(swap.tgt, dx + swap.dir * swap.w);
    // 选中框跟手:跨过提交阈值立刻画到目标档,退回阈值内画回原档。
    // 只在状态翻转时动一次 .on,不重排 DOM;难度条本身不滚,居中留到落位。
    var now = swapWillCommit(dx);
    if (now !== swap.willCommit) {
      swap.willCommit = now;
      if (swap.mode === 'levels' && swap.stripOn && !swap.tgtTab && !swap.noCenter) {
        paintLevelStrip(now ? readLevel : swap.snap.level, swap.snap.strip);
      }
    }
  }

  // 走完剩余行程;动画期间不再跟手。
  function swapSettle(commit) {
    swap.dragging = false;
    // 起手落位前先把选中框定到最终状态:touchend 的判定才是权威,
    // 最后一次 touchmove 与抬手之间可能差几毫秒(快速甩动),不能让条子停在旧结论上。
    if (swap.snap && swap.mode === 'levels' && swap.stripOn && !swap.tgtTab && !swap.noCenter) {
      swap.willCommit = !!commit;
      paintLevelStrip(commit ? readLevel : swap.snap.level, swap.snap.strip);
    }
    var d = swap.dir, w = swap.w;
    var ms = reduceMotion() ? 0 : SWAP_MS;
    var els = swap.tgt ? [swap.cur, swap.tgt] : [swap.cur];
    els.forEach(function (el) {
      el.style.transition = ms ? ('transform ' + ms + 'ms ease-out') : 'none';
    });
    if (ms) void viewEl.offsetWidth;
    requestAnimationFrame(function () {
      swapTx(swap.cur, commit ? -d * w : 0);
      if (swap.tgt) swapTx(swap.tgt, commit ? 0 : d * w);
    });
    setTimeout(function () { swapEnd(commit); }, ms + 20);
  }

  function swapEnd(commit) {
    var g = swap.ghost, s = swap.snap, tt = swap.tgtTop, so = swap.stripOn;
    if (!commit && g) {
      // 目标页只是预览,直接丢掉;旧页搬回 #view 才能保住原有节点。
      viewEl.innerHTML = '';
      while (g.firstChild) viewEl.appendChild(g.firstChild);
    }
    if (g && g.parentNode) g.parentNode.removeChild(g);
    viewEl.style.transition = '';
    viewEl.style.transform = '';
    swap.ghost = null;
    swap.cur = null;
    swap.tgt = null;
    swap.snap = null;
    swap.tgtTop = null;
    swap.stripOn = false;
    swap.noCenter = false;
    swap.willCommit = false;
    swap.edge = false;
    swap.dragging = false;
    swap.busy = false;
    syncTopBtn();              // 换档落位/回弹后按新页面重判
    if (commit) {
      // 落位才切标题、tab 高亮和等级条选中,起拖时都还按旧页留着。
      if (tt) {
        setTop(tt.title, { back: tt.back, action: tt.action, ai: tt.ai });
        activeTab(tt.tab);
      }
      var listPage = !readerStem && current === 'read';
      $('#levelStrip').classList.toggle('hidden', !listPage);
      if (listPage) {
        paintLevelStrip(readLevel);
        // 换档落位后把选中的 chip 居中;点 chip 起的换档开局已居中,这里再跑一遍是幂等的。
        centerLevelChip();
      }
      // 跨页/切 tab 落位后回到默认展开;同页换档保留收起状态。
      if (s && s.current !== current) contPill.open = null;
      renderContPill();     // 落位后按新页面重新摆浮条
      return;
    }
    if (!s) { renderContPill(); return; }
    // 回弹:旧页放回原位,标题、tab 高亮、列表位置和设置全部还原。
    current = s.current;
    readLevel = s.level;
    topicPick[s.level] = s.topic || 0;   // 回弹时把主题筛选也放回去
    S.settings.last_level = s.last_level;
    S.settings.home_pos = s.home_pos;
    saveNow();
    viewEl.scrollTop = s.scroll;
    levelStripScroll = s.strip;
    $('#levelStrip').classList.toggle('hidden', !so);
    if (s.current === 'read') paintLevelStrip(s.level, s.strip);
    activeTab(s.tab);
    setTop(s.title, { back: s.back, action: s.action, ai: s.ai });
    renderContPill();       // 回弹后浮条也要回到原页面状态
  }

  // 底部 tab 点击走同一套滑动过渡;没有邻居或正在忙就返回 false。
  function slideTo(mode, dir, key, noCenter) {
    if (swap.busy || !swapTarget(mode, dir, key)) return false;
    swapStart(mode, dir, key, noCenter);
    // 起始位要先画出一帧,否则同一任务里改 transform 不会触发过渡。
    requestAnimationFrame(function () {
      if (swap.busy) swapSettle(true);
    });
    return true;
  }

  function stepLevel(dir) { slideTo('levels', dir); }

  function restoreHomePos() {
    var pos = S.settings.home_pos;
    if (!pos || +pos.l !== readLevel || !(+pos.y > 0)) return;
    $('#view').scrollTop = Math.min(+pos.y || 0, $('#view').scrollHeight);
  }

  // 返回刚量到的可滚范围,让调用方顺手判边缘,省掉再一次强制布局。
  function centerLevelChip() {
    var bar = $('.chips');
    if (!bar) return -1;
    var on = bar.querySelector('.chip.on');
    if (!on) return -1;
    // offsetLeft 相对外层容器,直接算会带上边距,用实测矩形才准。
    var br = bar.getBoundingClientRect(), cr = on.getBoundingClientRect();
    var delta = (cr.left + cr.width / 2) - (br.left + br.width / 2);
    var max = Math.max(0, bar.scrollWidth - bar.clientWidth);
    levelStripScroll = clamp(bar.scrollLeft + delta, 0, max);
    bar.scrollLeft = levelStripScroll;
    return max;
  }

  // 到头就不再画那边渐隐:书架选中时左边那颗蓝色 chip 不该被底色盖成米色。
  function syncChipsEdge(el, max) {
    if (!el) return;
    if (max === undefined || max < 0) max = Math.max(0, el.scrollWidth - el.clientWidth);
    el.classList.toggle('at-start', el.scrollLeft <= 2);
    el.classList.toggle('at-end', el.scrollLeft >= max - 2);
  }

  function renderRead(scrollToSelected) {
    current = 'read';
    readerStem = null;
    document.body.classList.remove('reader');
    activeTab('read');
    setTop('阅读', {
      ai: { fn: arOpenPanel },
      action: { label: '＋ 导入', fn: readMenuSheet }
    });
    if (readLevel === null) {
      var lv = +S.settings.last_level;
      readLevel = (lv === 90 || lv === 8 || (lv >= 1 && lv <= 7)) ? lv : 2;
    }
    $('#view').innerHTML = levelListHTML(readLevel);
    renderLevelStrip(scrollToSelected);
  }

  // 等级条在顶栏下面单独一行,不进 #view:翻页、上下滚动都不会把它带跑。
  function renderLevelStrip(scrollToSelected) {
    var strip = $('#levelStrip');
    if (!strip) return;
    var box = $('#levelStrip .chips');
    if (!box) return;
    // 手势换档途中(swap.busy 且不是点 chip):选中态由实时提交判定驱动 ——
    // 没跨阈值按旧档、跨了按目标档,跟手指同步;居中不做,滚动锁在起拖位置,
    // 免得拖动中条子自己跑。点 chip(noCenter)和普通渲染仍按 readLevel。
    var dragging = !!(swap.busy && !swap.noCenter && swap.snap);
    var sel = dragging ? (swap.willCommit ? readLevel : swap.snap.level) : readLevel;
    box.innerHTML = levelOrder().map(function (l) {
      return '<button class="chip' + (sel === l ? ' on' : '') + '" data-level="' + l + '">'
        + levelName(l) + ' ' + levelCount(l) + '</button>';
    }).join('');
    strip.classList.remove('hidden');
    var max = (scrollToSelected && !dragging) ? centerLevelChip() : -1;
    box.scrollLeft = dragging ? swap.snap.strip : levelStripScroll;
    syncChipsEdge(box, max);
    // 启动时 #app 还藏着,量不到宽度,等显示出布局后再算一次到头状态。
    requestAnimationFrame(function () { syncChipsEdge(box, -1); });
  }

  /* ---------------- 阅读器 ---------------- */
  function hasTrans(art, i) {
    return !!(art && art.c && art.c[i] && String(art.c[i]).trim());
  }
  function missingTrans(art) {
    var out = [];
    if (!art || !art.p) return out;
    for (var i = 0; i < art.p.length; i++) if (!hasTrans(art, i)) out.push(i);
    return out;
  }
  function saveTransOverride(stem, art) {
    var rec = { k: 'tr:' + stem, stem: stem, c: art.c.slice(), at: Date.now() };
    AI_TR[rec.k] = rec;
    idbPut('ai', rec).catch(function () {});
  }
  // 空串也要占位,启动时 hit.c.length 才能压住内置译文。
  function ensureTransList(art) {
    if (!Array.isArray(art.c)) art.c = [];
    for (var i = 0; i < art.p.length; i++) {
      if (typeof art.c[i] !== 'string') art.c[i] = '';
    }
    art.c.length = art.p.length;
    return art.c;
  }
  function deleteTransAt(stem, idx) {
    var art = A_MAP[stem];
    if (!art || !art.p || idx < 0 || idx >= art.p.length || !hasTrans(art, idx)) return;
    askConfirm('删除这段译文', '只删这一段，之后点右上「AI 译」可以只补这一段。', true, function () {
      ensureTransList(art);
      art.c[idx] = '';
      saveTransOverride(stem, art);
      if (readerStem === stem) renderReader(stem, true);
      notify('已删除这段译文，点右上「AI 译」可重翻');
    });
  }
  function clearArticleTrans(stem) {
    var art = A_MAP[stem];
    if (!art || !art.p) return;
    askConfirm('清除本篇译文', '这篇的译文会全部清空（包括内置译文），之后可以点「AI 译」重译。免费接口有限额，别反复清空重译。', true, function () {
      var c = [];
      for (var i = 0; i < art.p.length; i++) c.push('');
      art.c = c;
      saveTransOverride(stem, art);
      showTrans = false;
      if (readerStem === stem) renderReader(stem, true);
      notify('已清除译文，点右上「AI 译」可重译');
    });
  }
  function setReaderTop(art) {
    var miss = missingTrans(art).length;
    var toggle = function () {
      showTrans = !showTrans;
      renderReader(readerStem, true);
    };
    setTop(artTitle(art), {
      back: true,
      action: miss
        ? { label: 'AI 译', fn: function () { aiTranslateSheet(readerStem); } }
        : { label: showTrans ? '原文' : '译', active: showTrans, fn: toggle }
    });
    var fb = $('#favBtn');
    var on = isFav(art.s);
    fb.innerHTML = on ? ICONS.starOn : ICONS.star;
    fb.classList.toggle('on', on);
    fb.setAttribute('aria-label', on ? '取消收藏' : '收藏');
    fb.classList.remove('hidden');
    var tb = $('#ttsBtn');
    if (TTS_ON && nativeTTS()) {
      tb.classList.remove('hidden');
      syncTTSBtn();
    } else {
      tb.classList.add('hidden');
    }
  }
  function toggleFavCurrent() {
    if (!readerStem || !A_MAP[readerStem]) return;
    toggleFav(readerStem);
    setReaderTop(A_MAP[readerStem]);
  }

  function nativeTTS() {
    return !!(window.Android && typeof window.Android.ttsSpeak === 'function');
  }
  // 自动朗读总开关:只管「点词」「复习卡开卡」两处自动发声,
  // 扬声器按钮、单词卡「发音」、试听都走手动路径,不受它影响。
  function autoSpeakOn() {
    return !!+((S && S.settings && S.settings.auto_speak) || 0);
  }
  // 查词时顺手把单词读一遍。引擎不可用就不发声，不弹提示——查词本身还能用。
  function speakWordOnce(word) {
    if (!TTS_ON || !word) return;
    if (tts.on) return;
    if (!window.Android || typeof window.Android.ttsSayWord !== 'function') return;
    if (typeof window.Android.ttsStatus === 'function'
        && String(window.Android.ttsStatus() || '') !== 'ok') return;
    applyVoiceSettings();
    window.Android.ttsSayWord(String(word));
  }
  // 只给朗读用：返回每句在段落里的 [start, end)，与 art.p[i] 的下标一一对应。
  // 不合并小写续句——多切一刀只是多停顿一次，不会读错内容。
  function sentenceRanges(text) {
    var out = [], start = 0, m;
    SENT_SPLIT_RE.lastIndex = 0;
    while ((m = SENT_SPLIT_RE.exec(text))) {
      var before = text.slice(Math.max(0, m.index - 12), m.index);
      if (ABBR_RE.test(before) || /[A-Z]\.$/.test(before)) continue;
      var end = m.index + (m[1] ? 1 : 0);
      out.push({ start: start, end: end });
      start = SENT_SPLIT_RE.lastIndex;
    }
    if (start < text.length) out.push({ start: start, end: text.length });
    return out;
  }
  // 点到的字符在段落文本里的偏移；art.p[i] 与段落 textContent 是逐字对应的。
  // 文本节点和累计偏移在首次用到时建一次索引,拖选时每帧都查也不用重走 TreeWalker。
  function tapCharOffset(paraEl, x, y) {
    var range = null;
    if (document.caretRangeFromPoint) {
      range = document.caretRangeFromPoint(x, y);
    } else if (document.caretPositionFromPoint) {
      var pos = document.caretPositionFromPoint(x, y);
      if (pos) range = { startContainer: pos.offsetNode, startOffset: pos.offset };
    }
    if (!range || !range.startContainer || !paraEl.contains(range.startContainer)) return -1;
    var node = range.startContainer;
    if (node.nodeType === 3 && typeof node._tapOff === 'number') {
      return node._tapOff + range.startOffset;
    }
    var idx = paraEl._tapIdx;
    if (!idx) {
      idx = { nodes: [] };
      var walker = document.createTreeWalker(paraEl, NodeFilter.SHOW_TEXT, null, false);
      var cur, total = 0;
      while ((cur = walker.nextNode())) {
        cur._tapOff = total;
        idx.nodes.push(cur);
        total += cur.textContent.length;
      }
      paraEl._tapIdx = idx;
    }
    for (var i = 0; i < idx.nodes.length; i++) {
      if (idx.nodes[i] === node) return idx.nodes[i]._tapOff + range.startOffset;
    }
    return -1;
  }
  function sentenceAt(text, offset) {
    var ranges = sentenceRanges(text);
    for (var i = 0; i < ranges.length; i++) {
      if (offset < ranges[i].end) return i;
    }
    return Math.max(0, ranges.length - 1);
  }
  // 段落里每个词 span 的字符区间;朗读高亮和跳转高亮共用。段落 DOM 渲染后不再改词,
  // 结果挂在段落元素上复用,拖选/高亮时不用每次重建。
  function wordSpans(paraEl) {
    if (paraEl._wspans) return paraEl._wspans;
    var out = [], pos = 0, kids = paraEl.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      var len = (node.textContent || '').length;
      if (node.nodeType === 1 && node.classList && node.classList.contains('w')) {
        out.push({ el: node, start: pos, end: pos + len });
      }
      pos += len;
    }
    paraEl._wspans = out;
    return out;
  }
  // 点词时取它所在的句子,交给单词卡判断词性。
  function tapSentence(paraEl, x, y) {
    if (!paraEl || !readerStem) return '';
    var art = A_MAP[readerStem];
    if (!art || !art.p) return '';
    var idx = +paraEl.dataset.para;
    var text = art.p[idx];
    if (!text) return '';
    var off = tapCharOffset(paraEl, x, y);
    if (off < 0) return '';
    var ranges = sentenceRanges(text);
    for (var i = 0; i < ranges.length; i++) {
      if (off < ranges[i].end) return text.slice(ranges[i].start, ranges[i].end).trim();
    }
    return '';
  }
  function syncTTSBtn() {
    var btn = $('#ttsBtn');
    if (!btn) return;
    btn.classList.toggle('on', tts.on);
    btn.innerHTML = tts.on ? ICONS.speakerOn : ICONS.speaker;
    btn.setAttribute('aria-label', tts.on ? '停止朗读' : '朗读');
  }
  function ttsClearGap() {
    if (ttsGap) { clearTimeout(ttsGap); ttsGap = 0; }
  }
  function toggleTTS() {
    if (tts.on) stopTTS();
    else startTTS();
  }
  function ttsUnavailableSheet(reason) {
    var canOpen = window.Android && typeof window.Android.ttsOpenSettings === 'function';
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">朗读用不了</div>'
      + '<div class="confirm-text">' + esc(reason) + '。闲读用的是手机自带的语音引擎，'
      + '装一个带英文语音的引擎（比如系统自带的语音合成）就能用。</div>'
      + '<div class="sheet-actions">'
      + (canOpen ? '<button class="btn primary wide" data-tts-act="open">打开语音设置</button>' : '')
      + '<button class="btn ghost wide" data-tts-act="ok">知道了</button>'
      + '</div>');
  }
  var ttsInfoCache = null;
  function ttsVoiceInfoFresh() {
    if (!window.Android || typeof window.Android.ttsVoiceInfo !== 'function') return null;
    try { return JSON.parse(window.Android.ttsVoiceInfo() || 'null'); } catch (e) { return null; }
  }
  // 进语音设置页不要在点击回调里同步问原生 TTS(首次会去起服务,能卡几十毫秒);
  // 启动空闲时预热缓存,页面先用缓存画,回头再悄悄刷新。
  function ttsVoiceInfo() {
    return ttsInfoCache;
  }
  function refreshTtsVoiceInfo() {
    var info = ttsVoiceInfoFresh();
    if (info) ttsInfoCache = info;
    return info;
  }
  function applyVoiceSettings() {
    if (!window.Android || typeof window.Android.ttsSetVoice !== 'function') return;
    var rate = +S.settings.tts_rate || 0.9;
    var pitch = +S.settings.tts_pitch || 1.0;
    window.Android.ttsSetVoice(rate, pitch);
  }
  // 第一次点朗读时弹一次,把人引到语音设置页。
  function maybeVoiceGuide() {
    if (!TTS_ON || S.settings.ttsGuide) return false;
    S.settings.ttsGuide = 1;
    saveNow();
    voiceGuideSheet();
    return true;
  }
  function voiceGuideSheet() {
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">先把朗读调顺</div>'
      + '<div class="confirm-text">安卓自带的语音引擎往往比较生硬。想听得自然，推荐装「Speech Services by Google」，再选英文音色。配置路线在语音设置页里也有一份。</div>'
      + '<div class="about-row"><b>1 · 安装</b><p>Speech Services by Google</p></div>'
      + '<div class="about-row"><b>2 · 打开系统语音设置</b><p>本页「系统语音设置 → 打开」</p></div>'
      + '<div class="about-row"><b>3 · 首选引擎</b><p>选「Google 语音识别和语音合成」</p></div>'
      + '<div class="about-row"><b>4 · 语言</b><p>返回上一级 → 语言 → 英语（英国）或英语（美国）</p></div>'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-tts-act="guide-later">先这样用</button>'
      + '<button class="btn primary" data-tts-act="guide-go">去语音设置</button>'
      + '</div>');
  }
  function startTTS() {
    if (!TTS_ON || !nativeTTS() || !readerStem) return;
    var st = 'ok';
    if (typeof window.Android.ttsStatus === 'function') st = String(window.Android.ttsStatus() || 'ok');
    if (st !== 'ok') {
      if (st === 'initializing') { notify('语音引擎还在启动，稍等一下再点'); return; }
      ttsUnavailableSheet(st);
      return;
    }
    var art = A_MAP[readerStem];
    if (!art || !art.p || !art.p.length) return;
    var view = $('#view');
    var top = view.getBoundingClientRect().top - 8;
    var paras = $$('.para', view);
    var start = 0;
    for (var i = 0; i < paras.length; i++) {
      if (paras[i].getBoundingClientRect().top >= top) {
        start = +paras[i].dataset.para || 0;
        break;
      }
    }
    maybeVoiceGuide();
    tts.on = true;
    tts.stem = readerStem;
    tts.idx = start;
    tts.sent = 0;
    syncTTSBtn();
    applyVoiceSettings();
    speakUnit();
  }
  // 朗读跟随滚动:自己缓动,手指一落或点回到顶部就交还控制权。
  var ttsScrollRaf = 0;
  function stopTtsScroll() {
    if (!ttsScrollRaf) return;
    cancelAnimationFrame(ttsScrollRaf);
    ttsScrollRaf = 0;
  }
  function scrollTtsIntoView(first, last) {
    var view = $('#view');
    if (!view || !first) return;
    var vr = view.getBoundingClientRect();
    var fr = first.getBoundingClientRect();
    var lr = last ? last.getBoundingClientRect() : fr;
    if (fr.top >= vr.top + 44 && lr.bottom <= vr.bottom - 20) return;
    var target = view.scrollTop + (fr.top + lr.bottom) / 2 - (vr.top + vr.height / 2);
    target = Math.max(0, Math.min(view.scrollHeight - view.clientHeight, Math.round(target)));
    if (!ANIM_ON || reduceMotion()) {
      stopTtsScroll();
      view.scrollTop = target;
      return;
    }
    stopTopBtnScroll();
    stopTtsScroll();
    var from = view.scrollTop, dist = target - from;
    if (Math.abs(dist) < 2) return;
    var dur = Math.min(460, Math.max(240, Math.round(Math.abs(dist) * 0.45)));
    var t0 = 0;
    var step = function (ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      view.scrollTop = Math.round(from + dist * e);
      if (p < 1 && tts.on && readerStem) {
        ttsScrollRaf = requestAnimationFrame(step);
        return;
      }
      ttsScrollRaf = 0;
    };
    ttsScrollRaf = requestAnimationFrame(step);
  }
  // 朗读按句高亮:段落只留很淡的底,当前这句的每个词标出来。
  function markTtsSent(idx, sent) {
    $$('.para.tts-cur').forEach(function (el) { el.classList.remove('tts-cur'); });
    $$('.w.tts-sent').forEach(function (el) { el.classList.remove('tts-sent'); });
    var el = $('.para[data-para="' + idx + '"]');
    if (!el) return;
    el.classList.add('tts-cur');
    var art = A_MAP[tts.stem];
    if (!art || !art.p) return;
    var ranges = sentenceRanges(art.p[idx] || '');
    var r = ranges[sent];
    if (!r) return;
    var first = null, last = null;
    wordSpans(el).forEach(function (s) {
      if (s.end <= r.start || s.start >= r.end) return;
      s.el.classList.add('tts-sent');
      if (!first) first = s.el;
      last = s.el;
    });
    if (!first) return;
    scrollTtsIntoView(first, last);
  }
  function speakUnit() {
    ttsClearGap();
    if (!tts.on) return;
    var art = A_MAP[tts.stem];
    if (!art || !art.p || tts.idx < 0 || tts.idx >= art.p.length) { stopTTS(); return; }
    var ranges = sentenceRanges(art.p[tts.idx]);
    if (!ranges.length || tts.sent >= ranges.length) {
      tts.idx++;
      tts.sent = 0;
      if (tts.idx >= art.p.length) { stopTTS(); notify('朗读结束'); return; }
      return speakUnit();
    }
    var text = art.p[tts.idx].slice(ranges[tts.sent].start, ranges[tts.sent].end).trim();
    if (!text) { tts.sent++; return speakUnit(); }
    markTtsSent(tts.idx, tts.sent);
    window.Android.ttsSpeak(text);
  }
  function stopTTS() {
    ttsClearGap();
    stopTtsScroll();
    tts.on = false;
    tts.stem = '';
    tts.idx = 0;
    tts.sent = 0;
    $$('.para.tts-cur').forEach(function (el) { el.classList.remove('tts-cur'); });
    $$('.w.tts-sent').forEach(function (el) { el.classList.remove('tts-sent'); });
    if (TTS_ON && window.Android && typeof window.Android.ttsStop === 'function') {
      window.Android.ttsStop();
    }
    syncTTSBtn();
  }
  window.onTTS = function (state, payload) {
    if (!TTS_ON) return;
    if (state === 'start') return;
    if (state === 'done') {
      if (!tts.on) return;
      tts.sent++;
      ttsClearGap();
      ttsGap = setTimeout(function () { ttsGap = 0; speakUnit(); }, 120);
      return;
    }
    if (state === 'error') {
      // 文章没在朗读时,这个 error 只可能来自词头朗读(复习卡/点词):静默,别弹提示也别动状态机。
      if (!tts.on) return;
      stopTTS();
      notify(payload || '朗读不可用');
    }
  };
  /* ---------------- 每篇的退出位置 ---------------- */
  function readPosOf(stem) {
    var p = S.readPos ? S.readPos[stem] : null;
    if (!p || typeof p !== 'object') return null;
    var i = +p.p;
    if (!(i >= 0)) return null;
    // o 允许负值:首段顶边还在视口上沿之下也是合法位置。
    var o = +p.o || 0;
    if (o > 9999) o = 9999;
    if (o < -9999) o = -9999;
    return { p: i, o: o };
  }
  function readPosPut(stem, pos) {
    if (!S.readPos || typeof S.readPos !== 'object') S.readPos = {};
    if (!pos) { delete S.readPos[stem]; save(); return; }
    S.readPos[stem] = { p: pos.p, o: Math.round(pos.o), t: Date.now() };
    var keys = Object.keys(S.readPos);
    if (keys.length > READPOS_MAX) {
      keys.sort(function (a, b) {
        return (+((S.readPos[a] || {}).t) || 0) - (+((S.readPos[b] || {}).t) || 0);
      });
      for (var i = 0; i < keys.length - READPOS_MAX; i++) delete S.readPos[keys[i]];
    }
    save();
  }
  // 锚点 = 视口上沿那一段,o = 该段被滚出视口的高度。回到顶部视作没有位置。
  function captureReadPos() {
    if (!readerStem || swap.busy) return;
    var view = $('#view');
    if (view.scrollTop <= 2) { readPosPut(readerStem, null); return; }
    var paras = $$('.para[data-para]', view);
    if (!paras.length) return;
    var top = view.getBoundingClientRect().top;
    // 首段还没滚出视口时循环会立刻 break,所以 elTop 要先取第一段,不能留 0。
    var el = paras[0], elTop = paras[0].getBoundingClientRect().top;
    for (var i = 0; i < paras.length; i++) {
      var r = paras[i].getBoundingClientRect();
      if (r.top > top + 2) break;
      el = paras[i]; elTop = r.top;
    }
    readPosPut(readerStem, { p: +el.dataset.para || 0, o: top - elTop });
  }
  // 冷启动回到「上次被清后台时正在读的那篇」。退出阅读器就清掉,免得下次又跳进去。
  // 位置本身不用这里记,readPos 那套已经在管。
  function setResumeStem(stem) {
    if (!S || !S.settings) return;
    if (S.settings.resume_stem === stem) return;
    S.settings.resume_stem = stem || '';
    saveNow();
  }
  function resumeReaderOnBoot() {
    var stem = S.settings && S.settings.resume_stem;
    if (!stem) return;
    if (!A_MAP[stem]) { S.settings.resume_stem = ''; saveNow(); return; }
    // 第三参数:冷启动恢复不播推入动画,不然像用户刚点进来。
    openReader(stem, true, true);
  }
  function applyReadPos(stem) {
    var view = $('#view');
    var pos = readPosOf(stem);
    if (!pos) { view.scrollTop = 0; return; }
    var el = $('.para[data-para="' + pos.p + '"]', view);
    if (el) {
      // 用实测矩形算,不依赖 offsetParent:#view 是滚动容器,滚到该段上方 pos.o 处。
      var vr = view.getBoundingClientRect(), er = el.getBoundingClientRect();
      var y = view.scrollTop + (er.top - vr.top) + pos.o;
      view.scrollTop = y < 0 ? 0 : y;
      return;
    }
    var art = A_MAP[stem];
    var total = (art && art.p && art.p.length) || 1;
    var max = Math.max(0, view.scrollHeight - view.clientHeight);
    view.scrollTop = Math.min(max, (pos.p / total) * max);
  }

  // keepPos:所有文章入口都恢复到上次退出位置;文中跳转(openReaderAt)和
  // 上/下一篇、从头再读不走这里,各自保持落点/顶部语义。
  // noAnim:冷启动恢复用,不播推入动画。
  function openReader(stem, keepPos, noAnim) {
    var art = A_MAP[stem];
    if (!art) return;
    clearTimeout(readPosTimer);
    readPosTimer = 0;
    if (readerStem && readerStem !== stem) captureReadPos();
    stopTTS();
    if (!readerStem) {
      readerFrom = current;
      listScroll = $('#view').scrollTop;
    }
    var wasReader = !!readerStem;
    readerStem = stem;
    current = 'read';
    S.last_stem = stem;
    setResumeStem(stem);
    recordHistory(stem);
    save();
    document.body.classList.add('reader');
    $('#levelStrip').classList.add('hidden');
    renderContPill();          // 正文页不显示浮条
    showTrans = false;
    renderReader(stem, false);
    // 先归零:applyReadPos 是在当前 scrollTop 上叠加的,不清零会带着上一页的位置跳。
    $('#view').scrollTop = 0;
    if (keepPos) {
      applyReadPos(stem);
      // 字体加载可能让首帧段高变化,下一帧再锚一次;布局没变时是幂等的,不会二次跳。
      requestAnimationFrame(function () {
        if (readerStem === stem) applyReadPos(stem);
      });
    } else $('#view').scrollTop = 0;
    // 列表→文章是层级进入,推入一帧;文章内跳转(目录)不再动画。
    if (ANIM_ON && !wasReader && !swap.busy && !noAnim) playViewAnim('anim-push');
    syncTopBtn();              // 进来时按落点判断,上次留在半途就继续亮着
  }
  // 跳转后的高亮:有词就用 jump-word,整段兜底用 jump-hl;语境复习和划线共用这一套。
  function flashSpans(el, nodes) {
    var vr = $('#view').getBoundingClientRect();
    var target = nodes.length ? nodes[0] : el;
    var er = target.getBoundingClientRect();
    $('#view').scrollTop += er.top - vr.top - Math.round(vr.height * 0.35);
    if (nodes.length) {
      nodes.forEach(function (n) { n.classList.add('jump-word'); });
      setTimeout(function () {
        nodes.forEach(function (n) { n.classList.remove('jump-word'); });
      }, 2400);
    } else {
      el.classList.add('jump-hl');
      setTimeout(function () { el.classList.remove('jump-hl'); }, 1800);
    }
  }
  function openReaderAt(stem, para, word) {
    openReader(stem);
    if (!readerStem) return;
    para = +para;
    if (!(para >= 0)) return;
    var el = $('.para[data-para="' + para + '"]');
    if (!el) return;
    var head = word ? headOf(word) : '';
    var marks = [];
    if (head) {
      wordSpans(el).forEach(function (s) {
        if (headOf(s.el.dataset.w) === head) marks.push(s.el);
      });
    }
    flashSpans(el, marks);
  }
  var stripRiseTimer = 0;
  function closeReader(viaTab) {
    captureReadPos();
    stopTTS();
    closePop();
    readerStem = null;
    setResumeStem('');
    document.body.classList.remove('reader');
    syncTopBtn();              // 退出正文立刻收起,不等滑出动画
    contPill.open = null;
    if (viaTab) { renderContPill(); return; }
    var back = (readerFrom && VIEWS[readerFrom]) ? readerFrom : 'read';
    // 进正文挂了一帧 anim-push(见 openReader),出正文必须有对应的 pop,
    // 否则进出不对称:正文和列表的视图名都是 read,go() 的 viewSwapKind
    // 看到 prev===name 直接跳过转场,退出时就是硬切一下。
    var sameView = (back === current);
    go(back, false);          // go() 里会重新摆浮条
    $('#view').scrollTop = listScroll;
    if (ANIM_ON && sameView) playViewAnim('anim-pop');
    if (back === 'read') {
      var strip = $('#levelStrip');
      if (strip && ANIM_ON && !reduceMotion()) {
        strip.classList.remove('strip-drop');
        void strip.offsetWidth;
        strip.classList.add('strip-drop');
        clearTimeout(stripRiseTimer);
        stripRiseTimer = setTimeout(function () { strip.classList.remove('strip-drop'); }, 240);
      }
    }
  }
  function rereadArticle(stem) {
    var art = A_MAP[stem];
    if (!art) return;
    var rec = articleRec(stem);
    rec.done = false;
    rec.read = [];
    delete rec.done_at;
    readPosPut(stem, null);
    save();
    openReader(stem);
    notify('从头再读一遍');
  }
  function rereadCurrent() {
    if (!readerStem) return;
    var rec = articleRec(readerStem);
    rec.done = false;
    rec.read = [];
    delete rec.done_at;
    readPosPut(readerStem, null);
    save();
    renderReader(readerStem, false);
    notify('从头再读一遍');
  }
  function rereadBook(id) {
    var arts = A.filter(function (a) { return (a.bk || a.b) === id; });
    arts.forEach(function (a) {
      var rec = articleRec(a.s);
      rec.done = false;
      rec.read = [];
      delete rec.done_at;
    });
    save();
    renderRead(true);
    notify('这本书可以重新读了');
  }

  function countMarks(art) {
    var c = hintCache.get(art.s);
    if (c && c.rev === cachesRev) return c;
    var seen = {}, hint = 0, learn = 0;
    for (var i = 0; i < art.p.length; i++) {
      var toks = art.p[i].match(WORD_RE) || [];
      for (var j = 0; j < toks.length; j++) {
        var w = toks[j], key = w.toLowerCase();
        if (seen[key]) continue;
        seen[key] = 1;
        var tag = hiTag(w);
        if (tag === 'hint') hint++;
        else if (tag === 'learn') learn++;
      }
    }
    var out = { rev: cachesRev, hint: hint, learn: learn };
    hintCache.set(art.s, out);
    return out;
  }

  /* ---------------- 难易度体检(照搬桌面版 audit.py 的生词率与分档) ---------------- */
  var VERDICT_BANDS = [[0.02, '太简单', 'ez'], [0.035, '合适', 'ok'],
                       [0.08, '吃力', 'mid'], [Infinity, '太难', 'no']];
  var STOP_SET = {};
  ('a an the and but or so if because while when where what who whom whose why how '
    + 'then than now just only very too also still again once soon later always never '
    + 'sometimes often usually here there this that these those he she it they we you i '
    + 'his her its their our my your him them us me '
    + 'is are was were be been being am do does did have has had will would can could '
    + 'may might must shall should '
    + 'not no yes all some any many much more most other another each both few several '
    + 'such same own last next first second third '
    + 'at in on for with from to of by about after before over under up down out off '
    + 'one two three four five six seven eight nine ten '
    + 'morning evening night day week month year time way man men woman women '
    + 'girl boy child children old new little big small good bad great long short '
    + 'said says asked told came went looked saw').split(/\s+/)
    .forEach(function (w) { STOP_SET[w] = 1; });

  /* 缩写先展开再判断(don't → do):词典里没有 don't,
     不展开的话对话体文章的生词率会凭空高一截。和桌面版 audit.py 同一张表。 */
  var CONTRACT = {
    "don't": "do", "doesn't": "do", "didn't": "do", "can't": "can", "won't": "will",
    "shan't": "shall", "ain't": "be", "mustn't": "must", "needn't": "need",
    "wouldn't": "would", "couldn't": "could", "shouldn't": "should", "isn't": "is",
    "aren't": "are", "wasn't": "was", "weren't": "were", "haven't": "have",
    "hasn't": "have", "hadn't": "have", "i'm": "i", "i've": "i", "i'll": "i",
    "i'd": "i", "you'd": "you", "he'd": "he", "she'd": "she", "it'd": "it",
    "we'd": "we", "they'd": "they", "that'd": "that",
    "it's": "it", "that's": "that", "there's": "there", "he's": "he", "she's": "she",
    "we'll": "we", "they'll": "they", "he'll": "he", "she'll": "she", "it'll": "it",
    "you'll": "you", "that'll": "that", "there'll": "there",
    "we're": "we", "they're": "they", "you're": "you", "let's": "let",
    "there're": "there", "who've": "who", "you've": "you", "we've": "we",
    "they've": "they", "what's": "what", "where's": "where", "when's": "when",
    "why's": "why", "how's": "how", "who's": "who", "could've": "could",
    "would've": "would", "should've": "should", "might've": "might", "must've": "must",
    "who'd": "who", "who'll": "who", "who're": "who"
  };

  function normWord(word) {
    return String(word || '').toLowerCase().replace(/’/g, "'");
  }

  /* 生词率口径的预处理:去网址、折叠重音、剥掉数字后的序数/复数尾巴。只影响统计。 */
  function foldLatin(text) {
    var s = String(text || '').replace(URL_RE, ' ');
    s = foldAccents(s);
    return s.replace(ORD_RE, '$1');
  }

  /* 人名/地名不进词典,靠大写比例认:全程大写的词才算专名,句首才大写的不算。
     只出现一次的词,若那次出现在句中大写,也按专名处理。 */
  function findNames(text) {
    text = foldLatin(text);
    var cap = {}, mid = {}, total = {};
    var sents = text.split(/\n+|[.!?]["'”’]?[ \t]+/);
    for (var s = 0; s < sents.length; s++) {
      var sent = sents[s];
      if (sent.length > 3 && sent === sent.toUpperCase()) continue;
      var sw = sent.match(WORD_RE) || [];
      for (var i = 0; i < sw.length; i++) {
        var w = sw[i], lw = normWord(w);
        if (lw.length < 2 || lw === 'i') continue;
        total[lw] = (total[lw] || 0) + 1;
        if (w[0] !== w[0].toLowerCase()) {
          cap[lw] = (cap[lw] || 0) + 1;
          if (i > 0) mid[lw] = (mid[lw] || 0) + 1;
        }
      }
    }
    var names = {};
    for (var key in total) {
      var t = total[key];
      if (STOP_SET[key]) continue;
      if (t === 1) {
        if (mid[key]) names[key] = 1;
        continue;
      }
      if ((cap[key] || 0) / t >= 0.9 || (mid[key] || 0) / t >= 0.5) names[key] = 1;
    }
    return names;
  }

  function verdictBand(rate) {
    for (var i = 0; i < VERDICT_BANDS.length; i++) {
      if (rate <= VERDICT_BANDS[i][0]) return VERDICT_BANDS[i];
    }
    return VERDICT_BANDS[VERDICT_BANDS.length - 1];
  }

  function auditOf(art) {
    var hit = auditCache.get(art.s);
    if (hit && hit.rev === cachesRev) return hit;
    var text = foldLatin(art.p.join(' '));
    var names = findNames(text);
    var book = bookOf(art.s);
    var epi = !!(book && book.kind === 'epi');
    var targets = {};
    if (epi) {
      // 系列书每章只按本篇目标词算,不把整本系列的目标词都算进来。
      var tlist = book.targetDetails || [];
      var hasPart = false, ti;
      for (ti = 0; ti < tlist.length; ti++) if (tlist[ti] && tlist[ti].part) { hasPart = true; break; }
      if (hasPart) {
        var sm = /^ib:(.+):(\d+)$/.exec(String(art.s || ''));
        var cno = sm ? (+sm[2] + 1) : 1;
        tlist.forEach(function (d) {
          if (!d || (+d.part || 0) !== cno) return;
          var dlw = String(d.word || '').toLowerCase();
          if (dlw) { targets[dlw] = 1; targets[headOf(dlw)] = 1; }
          if (d.head) targets[d.head] = 1;
        });
      } else {
        (book.targets || []).forEach(function (w) {
          var lw = String(w || '').toLowerCase();
          if (lw) { targets[lw] = 1; targets[headOf(lw)] = 1; }
        });
      }
    }
    var toks = text.match(WORD_RE) || [], unk = 0, scored = 0;
    for (var i = 0; i < toks.length; i++) {
      var w = toks[i], lw = normWord(w);
      if (w.length < 2 || names[lw]) continue;
      var plain = own(CONTRACT, lw) || lw;
      var isTarget = targets[headOf(plain)] === 1 || targets[lw] === 1;
      if (!isTarget) scored++;
      if (isKnown(plain) || isTarget) continue;
      unk++;
    }
    var rate = scored ? unk / scored : 0;
    var band = epi ? [0, '定制', 'epi'] : verdictBand(rate);
    var out = { rev: cachesRev, rate: rate, name: band[1], cls: band[2] };
    auditCache.set(art.s, out);
    return out;
  }

  function verdictHTML(art, withRate) {
    var a = auditOf(art);
    return '<span class="vd ' + a.cls + '">' + a.name
      + (withRate ? ' ' + (Math.round(a.rate * 1000) / 10) + '%' : '') + '</span>';
  }

  function tokensHTML(text, rs) {
    var out = '', pos = 0, m;
    // AI 阅读文章:词汇复习模式下给目标词加标记类(阅读模式不加)。
    var arHeads = null;
    try { arHeads = arMarkOn() ? arCurrentTargetHeads() : null; } catch (e) { arHeads = null; }
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(text))) {
      out += esc(text.slice(pos, m.index));
      var w = m[0], cls = hiTag(w);
      if (rs && rs.length && rangesHit(rs, m.index, m.index + w.length)) cls += (cls ? ' ' : '') + 'mk';
      if (arHeads) {
        var ah = arHeadOfToken(w);
        if (ah && arHeads[ah]) cls += (cls ? ' ' : '') + 'ar-t';
      }
      out += '<span class="w' + (cls ? ' ' + cls : '') + '" data-w="' + esc(w) + '">'
        + esc(w) + '</span>';
      pos = WORD_RE.lastIndex;
    }
    out += esc(text.slice(pos));
    return out;
  }

  function renderReader(stem, keepScroll) {
    var art = A_MAP[stem];
    if (!art) { closeReader(); return; }
    closePop();
    var scroll = keepScroll ? $('#view').scrollTop : 0;
    var st = articleRec(stem);
    var marks = countMarks(art);
    var meta = '<span>' + levelName(art.l) + '</span><span>' + fmt(art.w) + ' 词</span>';
    meta += verdictHTML(art, true);
    if (marks.hint) meta += '<span>' + marks.hint + ' 个提示词</span>';
    if (marks.learn) meta += '<span>' + marks.learn + ' 个学习词</span>';
    if (st.done) meta += '<span class="art-done">已读完</span>';
    var body = '', anyTrans = false;
    var mkRs = paraMarkRanges(stem);
    for (var i = 0; i < art.p.length; i++) {
      var tr = art.c && art.c[i] ? art.c[i] : '';
      if (tr && String(tr).trim()) anyTrans = true;
      body += '<p class="para" data-para="' + i + '">'
        + tokensHTML(art.p[i], mkRs[i]) + '</p>';
      if (tr) {
        body += '<div class="trans" data-tr="' + i + '"' + (showTrans ? '' : ' hidden') + '>'
          + esc(tr) + '</div>';
      }
    }
    var seq = readerSequence(art);
    var at = seq.indexOf(art);
    var chapter = !!(art.b || art.bk);
    var nav = '<div class="reader-nav">'
      + '<button class="btn ghost" data-act="prev"' + (at > 0 ? '' : ' disabled') + '>'
      + (chapter ? '上一章' : '上一篇') + '</button>'
      + '<button class="btn nav-toc" data-act="toc">目录</button>'
      + '<button class="btn soft" data-act="next"'
      + (at >= 0 && at + 1 < seq.length ? '' : ' disabled') + '>'
      + (chapter ? '下一章' : '下一篇') + '</button></div>';
    var foot;
    if (st.done) {
      foot = '<div class="done-card"><b>这篇读完了</b>'
        + (st.done_at ? '完成于 ' + esc(st.done_at) : '')
        + '<div class="done-again"><button class="btn small soft" data-act="reread">再读一遍</button></div>'
        + '</div>' + nav;
    } else {
      foot = '<button class="btn primary block" data-act="finish">我读完了</button>'
        + '<div class="tiny muted center">读完才计入今天,也才会更新词的出现次数</div>'
        + nav;
    }
    if (anyTrans) {
      foot += '<button class="btn ghost small block" data-act="clear-trans">清除本篇译文</button>'
        + '<div class="tiny muted center">长按某段译文可以只删那一段</div>';
    }
    if (missingTrans(art).length) {
      body += '<div class="trans-tip">这篇还有 ' + missingTrans(art).length
        + ' 段没有译文 · 点右上「AI 译」补齐译文</div>';
    }
    var arModeHTML = '';
    try { arModeHTML = arReaderTopExtra(art); } catch (e) { arModeHTML = ''; }
    $('#view').innerHTML = '<div class="reader-wrap">'
      + '<div class="reader-head"><div class="reader-title">' + esc(artTitle(art)) + '</div>'
      + '<div class="reader-meta">' + meta + '</div>' + arModeHTML + '</div>'
      + '<div class="reader-body">' + body + '</div>'
      + '<div class="reader-end">' + foot + '</div></div>';
    setReaderTop(art);
    $('#view').scrollTop = scroll;
    if (tts.on && tts.stem === stem) markTtsSent(tts.idx, tts.sent);
  }

  /* ---------------- 目录面板 ---------------- */
  function tocSheet() {
    var art = A_MAP[readerStem];
    if (!art) return;
    var list = readerSequence(art);
    if (!list.length) return;
    var chapter = !!(art.b || art.bk);
    var doneN = 0, i;
    for (i = 0; i < list.length; i++) if ((S.articles[list[i].s] || {}).done) doneN++;
    var rows = '';
    for (i = 0; i < list.length; i++) {
      var a = list[i], st = S.articles[a.s] || {};
      rows += '<div class="toc-row' + (a.s === art.s ? ' on' : '') + '"'
        + ' data-toc-stem="' + esc(a.s) + '">'
        + '<span class="toc-no">' + (chapter ? (a.cn || (i + 1)) : (i + 1)) + '</span>'
        + '<span class="toc-name">' + esc(a.t || a.s) + '</span>'
        + '<span class="toc-state' + (st.done ? ' read' : '') + '">'
        + (st.done ? '已读完' : '未读') + '</span></div>';
    }
    var tocBook = bookOf(art.s);
    var tocTitle = chapter ? (bookTitleOf(art) || (tocBook && tocBook.title) || '目录') : levelName(art.l);
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">' + esc(tocTitle)
      + '</div>'
      + '<div class="tiny muted center toc-sum">共 ' + list.length + ' '
      + (chapter ? '章' : '篇') + ' · 已读 ' + doneN + '</div>'
      + '<div class="toc-list">' + rows + '</div>');
    var sheet = $('#sheet');
    sheet.scrollTop = 0;
    var on = $('.toc-row.on', sheet);
    if (on) {
      // 面板还在下滑动画里,但 transform 对 row 与 sheet 是同一个位移,差值不受影响。
      sheet.scrollTop += on.getBoundingClientRect().top - sheet.getBoundingClientRect().top
        - (sheet.clientHeight - on.offsetHeight) / 2;
    }
  }

  function finishArticle(stem) {
    var art = A_MAP[stem];
    if (!art) return;
    stopTTS();
    var rec = articleRec(stem);
    if (rec.done) { notify('这篇已经读完了'); return; }
    rec.done = true;
    rec.done_at = todayKey();
    rec.times = (+rec.times || 0) + 1;
    rec.read = [];
    for (var i = 0; i < art.p.length; i++) rec.read.push(i);
    var n = +art.w || wordsOf(art.p.join(' '));
    addWords(n);

    // 全文出现过的词:词频次数 +1,并记一次"遇到没查"。
    var seen = {};
    for (var p = 0; p < art.p.length; p++) {
      var toks = art.p[p].match(WORD_RE) || [];
      for (var j = 0; j < toks.length; j++) {
        var h = headOf(toks[j]);
        if (!h || seen[h]) continue;
        seen[h] = 1;
        var wr = S.words[h];
        if (!wr) continue;
        var ws = +wr.st || 0;
        if (ws === IGNORED || ws === WELLKNOWN) continue;
        wr.n = (+wr.n || 0) + 1;
        onPass(wr);
      }
    }
    // 全文词种进「读过」池。
    var pool = S.read_words || (S.read_words = {});
    var heads = {}, uniq = 0, fresh = 0, day = todayKey();
    for (var q = 0; q < art.p.length; q++) {
      var ts = art.p[q].match(WORD_RE) || [];
      for (var k = 0; k < ts.length; k++) {
        var hd = headOf(ts[k]);
        if (!hd || heads[hd] || isProper(hd)) continue;
        heads[hd] = 1;
        var rr = pool[hd];
        if (!rr || typeof rr !== 'object') {
          rr = pool[hd] = { n: 0, first: day, last: day };
          fresh++;
        }
        rr.n = (+rr.n || 0) + 1;
        rr.last = day;
        uniq++;
      }
    }
    dropCaches();
    saveNow();
    renderReader(stem, true);
    notify('读完 +' + fmt(n) + ' 词 · 读过 ' + fmt(uniq) + ' 个词(新 ' + fresh + ')');
  }

  function readerSequence(art) {
    if (!art) return [];
    if (art.bk) return A.filter(function (a) { return a.bk === art.bk; });
    if (art.b) return A.filter(function (a) { return a.b === art.b; });
    return A.filter(function (a) { return a.l === art.l; });
  }

  function stepArticle(delta) {
    if (!readerStem) return;
    stopTTS();
    var art = A_MAP[readerStem];
    var list = readerSequence(art);
    var idx = list.indexOf(art);
    var next = idx < 0 ? -1 : idx + delta;
    if (next < 0) { notify('已经是第一篇了'); return; }
    if (next >= list.length) {
      notify((art.b || art.bk) ? '已经是这本书的最后一章了' : '已经是最后一篇了');
      return;
    }
    openReader(list[next].s);
    $('#view').scrollTop = 0;
  }
  function nextArticle() { stepArticle(1); }
  function prevArticle() { stepArticle(-1); }

