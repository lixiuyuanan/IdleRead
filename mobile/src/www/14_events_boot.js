  /* ---------------- 事件 ---------------- */
  var viewEl = $('#view');
  // 手机上滚动时浏览器也可能补一个 click，先记下手指位移再决定认不认。
  var tapGuard = { x: 0, y: 0, moved: false, when: 0 };
  var swipe = { on: false, x: 0, y: 0, dx: 0, v: 0, locked: '', mode: '',
                lastX: 0, lastT: 0 };
  function swipeMode() {
    if (swap.busy || readerStem) return '';
    if (document.body.classList.contains('reader')) return '';
    if (!$('#sheet').classList.contains('hidden')) return '';
    if (current === 'read' || current === 'review') return 'levels';
    if (TAB_IDS.indexOf(current) >= 0) return 'tabs';
    return '';
  }
  viewEl.addEventListener('touchstart', function (e) {
    var t = e.touches[0];
    if (!t) return;
    stopTopBtnScroll();        // 手指一落就交还控制权,回顶动画不许跟人抢滚动
    stopTtsScroll();
    tapGuard.x = t.clientX; tapGuard.y = t.clientY;
    tapGuard.moved = false;
    tapGuard.when = Date.now();
    swipe.on = false;
    swipe.locked = '';
    swipe.mode = swipeMode();
    if (!swipe.mode) return;
    swipe.on = true;
    swipe.x = t.clientX;
    swipe.y = t.clientY;
    swipe.dx = 0;
    swipe.v = 0;
    swipe.lastX = t.clientX;
    swipe.lastT = Date.now();
  }, { passive: true });
  document.addEventListener('touchmove', function (e) {
    var t = e.touches[0];
    if (!t) return;
    // 位移记录要在 swipe.on 判断之前:不翻页的页面(阅读页等)也要防滚动补 click。
    if (Math.abs(t.clientX - tapGuard.x) > 10 || Math.abs(t.clientY - tapGuard.y) > 10) {
      tapGuard.moved = true;
    }
    if (!swipe.on) return;
    var dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    var now = Date.now();
    var dt = now - swipe.lastT;
    if (dt > 0) {
      swipe.v = (t.clientX - swipe.lastX) / dt;
      swipe.lastX = t.clientX;
      swipe.lastT = now;
    }
    if (!swipe.locked) {
      if (Math.abs(dx) < SWAP_LOCK && Math.abs(dy) < SWAP_LOCK) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        // 认成上下滚动,本次不再翻页。
        swipe.on = false;
        return;
      }
      swipe.locked = 'h';
      swapStart(swipe.mode, dx < 0 ? 1 : -1);
    }
    swipe.dx = dx;
    if (e.cancelable) e.preventDefault();   // 翻页期间锁住页面滚动
    swapFollow(dx);
  }, { passive: false });
  document.addEventListener('touchend', function (e) {
    if (!swipe.on) return;
    var claimed = swipe.locked === 'h';
    var t = e.changedTouches && e.changedTouches[0];
    var dx = t ? (t.clientX - swipe.x) : swipe.dx;
    swipe.on = false;
    swipe.locked = '';
    if (!claimed) return;
    // 只有真翻页才吃掉这次点击,普通 tap 照常响应。
    tapGuard.moved = true;
    var w = swap.w;
    var far = Math.abs(dx) >= w * SWAP_RATIO;
    var flick = Math.abs(swipe.v) >= SWAP_VEL && ((swipe.v < 0) === (dx < 0));
    swapSettle(!swap.edge && (far || flick));
  }, { passive: true });
  document.addEventListener('touchcancel', function () {
    var claimed = swipe.on && swipe.locked === 'h';
    swipe.on = false;
    swipe.locked = '';
    if (claimed) swapSettle(false);
  }, { passive: true });
  window.stepLevel = stepLevel;

  // 长按译文删除;独立监听,不碰 .para 的点击和朗读播放头。
  var trPress = { timer: 0, x: 0, y: 0 };
  function cancelTransPress() {
    if (trPress.timer) {
      clearTimeout(trPress.timer);
      trPress.timer = 0;
    }
  }
  viewEl.addEventListener('touchstart', function (e) {
    cancelTransPress();
    if (!readerStem) return;
    var t = e.touches[0];
    var el = e.target.closest && e.target.closest('.trans[data-tr]');
    if (!t || !el || el.hidden) return;
    var stem = readerStem, idx = +el.dataset.tr;
    trPress.x = t.clientX;
    trPress.y = t.clientY;
    trPress.timer = setTimeout(function () {
      trPress.timer = 0;
      if (readerStem !== stem) return;
      var sel = window.getSelection && window.getSelection();
      if (sel && sel.removeAllRanges) sel.removeAllRanges();
      tapGuard.moved = true;
      deleteTransAt(stem, idx);
    }, 600);
  }, { passive: true });
  viewEl.addEventListener('touchmove', function (e) {
    if (!trPress.timer) return;
    var t = e.touches[0];
    if (!t) return;
    if (Math.abs(t.clientX - trPress.x) > 10 || Math.abs(t.clientY - trPress.y) > 10) {
      cancelTransPress();
    }
  }, { passive: true });
  viewEl.addEventListener('touchend', cancelTransPress, { passive: true });
  viewEl.addEventListener('touchcancel', cancelTransPress, { passive: true });
  viewEl.addEventListener('contextmenu', function (e) {
    if (e.target.closest && e.target.closest('.trans')) e.preventDefault();
    if (pop.on) e.preventDefault();
  });

  // 长按正文单词:弹自己的划线菜单。500ms 内没移动才算长按,和上下滚动区分开。
  // 弹出之后手指不用抬起,接着左右拖就直接扩选;松手后手柄照旧能细调。
  var lp = { timer: 0, x: 0, y: 0, fired: false, id: -1, a: 0, b: 0, dragging: false };
  function cancelLongPress() {
    if (lp.timer) {
      clearTimeout(lp.timer);
      lp.timer = 0;
    }
  }
  function lpEndDrag() {
    if (!lp.dragging) return;
    lp.dragging = false;
    if (popEl) popEl.classList.remove('dragging');   // 把手柄的命中区放回来
  }
  viewEl.addEventListener('touchstart', function (e) {
    cancelLongPress();
    // 第二根手指落下:退出拖动,也不再重新计时,免得又弹一次菜单。
    if (e.touches.length > 1) {
      lpEndDrag();
      lp.fired = false;
      lp.id = -1;
      return;
    }
    if (!readerStem || swap.busy) return;
    var t = e.touches[0];
    var span = e.target.closest && e.target.closest('.para .w');
    var paraEl = span && span.closest('.para');
    if (!t || !span || !paraEl) return;
    lp.x = t.clientX;
    lp.y = t.clientY;
    lp.fired = false;
    lp.dragging = false;
    lp.id = t.identifier;
    var stem = readerStem;
    lp.timer = setTimeout(function () {
      lp.timer = 0;
      if (readerStem !== stem) return;
      lp.fired = true;
      popOpenFor(span, paraEl);
      // 记下起手那个词的区间,后面按这个锚点往两头扩。
      if (pop.on) {
        var r = selRange();
        lp.a = r[0];
        lp.b = r[1];
      }
    }, 500);
  }, { passive: true });
  viewEl.addEventListener('touchmove', function (e) {
    if (!lp.timer) return;
    var t = e.touches[0];
    if (!t) return;
    if (Math.abs(t.clientX - lp.x) > 10 || Math.abs(t.clientY - lp.y) > 10) cancelLongPress();
  }, { passive: true });
  var lpRaf = 0, lpTX = 0, lpTY = 0;
  function applyLpDrag() {
    if (!lp.fired || !pop.on) return;
    var off = offsetAt(lpTX, lpTY);
    if (off === null) return;                       // 拖到行间空白:这次不动
    var lo = Math.min(off, lp.a), hi = Math.max(off, lp.b);
    if (lo === hi) return;
    pop.ranges = [[lo, hi]];
    syncSel();
  }
  function flushLpDrag() {
    if (!lpRaf) return;
    cancelAnimationFrame(lpRaf);
    lpRaf = 0;
    applyLpDrag();
  }
  // 长按之后的同一次手势继续拖动 = 扩选。必须非 passive,否则拦不住滚动和翻页。
  // 只在同一根手指(identifier 相同)上生效,拖动期间给 #pop 挂 dragging 让手柄不吃命中。
  // 触点换算按帧合并,避免 120Hz 触摸事件把重排塞满主线程。
  viewEl.addEventListener('touchmove', function (e) {
    if (!lp.fired || !pop.on) return;
    var t = null;
    for (var i = 0; i < e.touches.length; i++) {
      if (e.touches[i].identifier === lp.id) { t = e.touches[i]; break; }
    }
    if (!t) return;
    var dx = t.clientX - lp.x, dy = t.clientY - lp.y;
    if (!lp.dragging) {
      // 竖着走就是滚动,不抢这一下,菜单留在原地等松手。
      if (Math.abs(dy) > Math.abs(dx)) return;
      if (Math.abs(dx) < 8) return;
      lp.dragging = true;
      if (popEl) popEl.classList.add('dragging');
    }
    if (e.cancelable) e.preventDefault();
    lpTX = t.clientX;
    lpTY = t.clientY;
    if (!lpRaf) {
      lpRaf = requestAnimationFrame(function () {
        lpRaf = 0;
        applyLpDrag();
      });
    }
  }, { passive: false });
  viewEl.addEventListener('touchend', function (e) {
    cancelLongPress();
    if (lp.fired && pop.on) flushLpDrag();
    lpEndDrag();
    // 长按直接拖动扩选:松手同样吸附到整词,和拖手柄走一套规则。
    if (lp.fired && pop.on) snapSelToWords();
    // 长按(或拖动)之后浏览器还要补一次 click;菜单是页面自己画的,这次补击直接吃掉。
    if (lp.fired) {
      lp.fired = false;
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });
  viewEl.addEventListener('touchcancel', function () {
    cancelLongPress();
    if (lpRaf) { cancelAnimationFrame(lpRaf); lpRaf = 0; }
    lpEndDrag();
    lp.fired = false;
  }, { passive: true });
  document.addEventListener('touchstart', function (e) {
    if (!pop.on) return;
    if (e.target.closest && e.target.closest('#pop, .sel-hd')) return;
    closePop();
  }, { passive: true });
  var popEl = $('#pop');
  if (popEl) popEl.addEventListener('click', function (e) {
    var b = e.target.closest('[data-pop]');
    if (b) popAct(b.dataset.pop);
  });
  // 拖两端手柄改选区:触点用 caretRangeFromPoint 换成段内字符偏移,拖出这一段就截断到段首/段尾。
  // 拖的时候给 #pop 挂 dragging 把手柄改成不吃命中,否则测到的是手柄自己。
  var hdRaf = 0, hdTX = 0, hdTY = 0;
  function applyHandleDrag() {
    if (!hd.on) return;
    var off = offsetAt(hdTX, hdTY);
    if (off === null) return;
    var r = selRange(), len = popParaText().length;
    var lo = hd.side === 'l' ? Math.min(off, r[1] - 1) : r[0];
    var hi = hd.side === 'r' ? Math.max(off, r[0] + 1) : r[1];
    lo = clamp(lo, 0, len);
    hi = clamp(hi, 0, len);
    if (hi <= lo || (lo === r[0] && hi === r[1])) return;
    pop.ranges = [[lo, hi]];
    syncSel();
  }
  function flushHandleDrag() {
    if (!hdRaf) return;
    cancelAnimationFrame(hdRaf);
    hdRaf = 0;
    applyHandleDrag();
  }
  function handleStart(e) {
    if (!pop.on || pop.note || hd.on) return;
    var t = e.touches[0];
    if (!t) return;
    hd.on = true;
    hd.side = e.currentTarget.dataset.hd;
    if (popEl) popEl.classList.add('dragging');
    if (e.cancelable) e.preventDefault();
  }
  function handleMove(e) {
    if (!hd.on) return;
    var t = e.touches[0];
    if (!t) return;
    if (e.cancelable) e.preventDefault();   // 拖手柄不许带动页面滚动,也不给翻页
    hdTX = t.clientX;
    hdTY = t.clientY;
    if (!hdRaf) {
      hdRaf = requestAnimationFrame(function () {
        hdRaf = 0;
        applyHandleDrag();
      });
    }
  }
  function handleEnd(e) {
    if (!hd.on) return;
    flushHandleDrag();
    hd.on = false;
    hd.side = '';
    if (popEl) popEl.classList.remove('dragging');
    // 松手即吸附到整词:画面上本来就是整词高亮,发出文本也得是整词。
    snapSelToWords();
    // 松手后浏览器会在落点补一次 click,浮层正跟着选区跑,很容易被它点到「记笔记」。
    if (e && e.cancelable) e.preventDefault();
  }
  $$('.sel-hd').forEach(function (el) {
    el.addEventListener('touchstart', handleStart, { passive: false });
    el.addEventListener('touchmove', handleMove, { passive: false });
    el.addEventListener('touchend', handleEnd, { passive: false });
    el.addEventListener('touchcancel', handleEnd, { passive: false });
  });
  // 记笔记时点别处、键盘收起都算失焦:直接落库,不弹提示。
  if (popEl) popEl.addEventListener('focusout', function (e) {
    if (e.target && e.target.id === 'popNote') savePopNote();
  });
  function tapIsSwipe() {
    var moved = tapGuard.moved;
    tapGuard.moved = false;
    return moved;
  }
  viewEl.addEventListener('click', function (e) {
    var ctx = e.target.closest('.ctx');
    if (ctx && current === 'review') {
      if (tapGuard.moved) { tapGuard.moved = false; return; }
      var trBtn = e.target.closest('[data-ctx-tr]');
      if (trBtn) { toggleCtxZh(ctx, +trBtn.dataset.ctxTr); return; }
      var ctxStem = ctx.dataset.stem;
      var ctxIdx = +ctx.dataset.para;
      if (e.target.closest('.ctx-src') || !revCloze) {
        openReaderAt(ctxStem, ctxIdx, revWord);
        return;
      }
      revReveal = !revReveal;
      renderReview(revWord, { keep: true, keepScroll: true });
      return;
    }
    if (tapIsSwipe()) return;
    // 复习卡片例句里点任意单词:弹对应单词卡,不触发卡片翻面。
    var exw = e.target.closest('[data-fc-exw]');
    if (exw && current === 'flash') {
      var exBox = exw.closest('.fc-ex');
      openWord(exw.dataset.fcExw, false, exBox ? exBox.textContent : '');
      return;
    }
    // 滑动过渡进行中(含动画)不接受任何跳转,否则 ghost 与 #view 的内容会错乱。
    if (swap.busy) return;
    // 复习主页搜词的建议行:开卡片顺手收键盘。
    var fcW = e.target.closest('[data-fc-word]');
    if (fcW) {
      var fcQ = $('#fcSearchQ');
      if (fcQ) fcQ.blur();
      openWord(fcW.dataset.fcWord, false, '');
      return;
    }
    // 菜单还开着时,正文单词的那次补击不算点词(正常已由 touchend 拦掉)。
    if (pop.on && e.target.closest('.para .w')) { tapIsSwipe(); return; }
    // 朗读中点正文 = 拖动播放头，优先于词典和译文展开
    if (tts.on && readerStem) {
      var tapPara = e.target.closest('.para');
      if (tapPara) {
        var tapIdx = +tapPara.dataset.para;
        var artTts = A_MAP[tts.stem];
        if (artTts && artTts.p && tapIdx >= 0 && tapIdx < artTts.p.length) {
          var off = tapCharOffset(tapPara, e.clientX, e.clientY);
          tts.idx = tapIdx;
          tts.sent = off >= 0 ? sentenceAt(artTts.p[tapIdx], off) : 0;
          speakUnit();
        }
        return;
      }
    }
    // 单词:阅读正文里的点查
    var w = e.target.closest('.w');
    if (w && readerStem) {
      e.stopPropagation();
      if (autoSpeakOn()) speakWordOnce(w.dataset.w);
      openWord(w.dataset.w, true, tapSentence(w.closest('.para'), e.clientX, e.clientY));
      return;
    }
    // 段落空白处:展开/收起这一段译文
    var p = e.target.closest('[data-para]');
    if (p && !e.target.closest('.w')) {
      var tr = document.querySelector('.trans[data-tr="' + p.dataset.para + '"]');
      if (tr) tr.hidden = !tr.hidden;
      else if (readerStem && A_MAP[readerStem] && missingTrans(A_MAP[readerStem]).length) {
        notify('这段还没有译文,点右上「AI 译」');
      }
      return;
    }
    // 书架:展开/收起一本书;先判删除,避免点删除时也展开
    var db = e.target.closest('[data-del-book]');
    if (db) { deleteBook(db.dataset.delBook); return; }
    var rb = e.target.closest('[data-reread-book]');
    if (rb) { rereadBook(rb.dataset.rereadBook); return; }
    var bh = e.target.closest('[data-book-toggle]');
    if (bh) {
      var bk = bh.dataset.bookToggle, grp = bh.parentNode;
      var b = groupOfKey(bk);
      openBooks[bk] = !openBooks[bk];
      // 只动这一组:整架 renderRead() 会把几百行全重建,点一次 30ms、逐本点开要 2 秒。
      if (!b || !grp || !grp.classList) { renderRead(); return; }
      grp.classList.toggle('open', !!openBooks[bk]);
      var body = grp.querySelector('.book-body');
      if (openBooks[bk]) { if (!body) grp.insertAdjacentHTML('beforeend', bookBodyHTML(b)); }
      else if (body) grp.removeChild(body);
      return;
    }
    var gl = e.target.closest('[data-goal]');
    if (gl) { setGoal(gl.dataset.goal); return; }
    var transBtn = e.target.closest('[data-trans-provider]');
    if (transBtn) {
      S.settings.trans_provider = transBtn.dataset.transProvider === 'deepseek'
        ? 'deepseek' : 'bing';
      saveNow();
      renderDataSettings();
      return;
    }
    var mmSyncBtn = e.target.closest('[data-mm-sync]');
    if (mmSyncBtn) {
      S.settings.mm_sync = mmSyncBtn.dataset.mmSync === 'manual' ? 'manual' : 'auto';
      saveNow();
      renderDataSettings();
      if (S.settings.mm_sync === 'auto') setTimeout(mmTick, 100);
      return;
    }
    var themeBtn = e.target.closest('.seg [data-theme]');
    if (themeBtn) {
      S.settings.theme = themeBtn.dataset.theme;
      applyTheme(true);
      saveNow();
      // 只切选中态,不重建页面:颜色过渡才能作用在当前 DOM 上。
      var tBtns = document.querySelectorAll('.seg [data-theme]');
      for (var ti = 0; ti < tBtns.length; ti++) {
        tBtns[ti].classList.toggle('on', tBtns[ti] === themeBtn);
      }
      return;
    }
    var fset = e.target.closest('[data-fset]');
    if (fset) {
      S.settings.font_size = nearestOf(fset.dataset.fset, FONT_SIZES, 19);
      applyReaderFont();
      saveNow();
      renderAppearance();
      return;
    }
    var lhset = e.target.closest('[data-lhset]');
    if (lhset) {
      S.settings.line_height = nearestOf(lhset.dataset.lhset, LINE_HEIGHTS, 1.78);
      applyReaderFont();
      saveNow();
      renderAppearance();
      return;
    }
    var ffset = e.target.closest('[data-ffset]');
    if (ffset) {
      S.settings.reader_font = ffset.dataset.ffset === 'sans' ? 'sans' : 'serif';
      applyReaderFont();
      saveNow();
      renderAppearance();
      return;
    }
    var ft = e.target.closest('[data-favtab]');
    if (ft && ft.dataset.favtab !== favTab) {
      favScroll[favTab] = $('#view').scrollTop;
      favTab = ft.dataset.favtab;
      renderFavorites();
      // 划线从右进、文章从左回,方向感和层级推入/返回一致。
      if (ANIM_ON) playViewAnim(favTab === 'mk' ? 'anim-push' : 'anim-pop');
      return;
    }
    var favRemove = e.target.closest('[data-fav-remove]');
    if (favRemove) { removeFav(favRemove.dataset.favRemove); return; }
    var favMove = e.target.closest('[data-fav-move]');
    if (favMove) { moveFavSheet(favMove.dataset.favMove); return; }
    var favRename = e.target.closest('[data-fav-rename]');
    if (favRename) { renameFolderSheet(favRename.dataset.favRename); return; }
    var favDel = e.target.closest('[data-fav-delfolder]');
    if (favDel) { deleteFolder(favDel.dataset.favDelfolder); return; }
    var rr = e.target.closest('[data-reread]');
    if (rr) { rereadArticle(rr.dataset.reread); return; }
    var stem = e.target.closest('[data-stem]');
    if (stem) { openReader(stem.dataset.stem, true); return; }
    var wf = e.target.closest('[data-wb-filter]');
    if (wf) {
      wbFilter = wf.dataset.wbFilter;
      wbLimit = 80;
      renderWords();
      return;
    }
    var wr = e.target.closest('[data-word]');
    if (wr) { openWord(wr.dataset.word, false); return; }
    var rw = e.target.closest('[data-rev-word]');
    if (rw) { reviewWord(rw.dataset.revWord); return; }

    var act = e.target.closest('[data-act]');
    if (!act) return;
    var a = act.dataset.act;
    if (a === 'mastery-range') {
      var mr = act.dataset.range || '';
      if (mr) {
        masterySel = mr;
        var keepStatsY = $('#view').scrollTop;
        renderStats();
        $('#view').scrollTop = keepStatsY;
      }
    }
    else if (a === 'go-words') go('words');
    else if (a === 'go-done') go('done');
    else if (a === 'go-history') go('history');
    else if (a === 'go-favs') go('favs');
    else if (a === 'go-set') go('set');
    else if (a === 'go-dev') go('set-dev');
    else if (a === 'dev-tap') devTap();
    else if (a === 'dev-export') exportDevLogs();
    else if (a === 'dev-clear') clearDevLogs();
    else if (a === 'dev-off') {
      S.settings.dev_mode = 0;
      saveNow();
      go('set');
      notify('开发者选项已关闭');
    }
    else if (a === 'go-appearance') go('set-appearance');
    else if (a === 'go-voice') go('set-voice');
    else if (a === 'go-data') go('set-data');
    else if (a === 'go-dict') go('set-dict');
    else if (a === 'go-update') go('set-update');
    else if (a === 'go-mirror') go('set-mirror');
    else if (a === 'mirror-sync') syncMirrors();
    else if (a === 'mirror-refresh') {
      mirrorSync = { state: 'busy', text: '正在更新下载源…' };
      renderUpdate();
      syncMirrors();
    }
    else if (a === 'mirror-reset') {
      resetMirrors();
      mirrorSync = { state: 'ok', text: '已恢复默认清单' };
      renderMirrorSettings();
    }
    else if (a === 'update-check') runUpdateCheck();
    else if (a === 'up-ch-stable') setUpdateChannel('stable');
    else if (a === 'up-ch-beta') setUpdateChannel('beta');
    else if (a === 'topic') {
      var lv = +act.dataset.lv || readLevel;
      topicPick[lv] = +act.dataset.topic || 0;
      var keepY = $('#view').scrollTop;
      $('#view').innerHTML = levelListHTML(lv);
      $('#view').scrollTop = keepY;
    }
    else if (a === 'update-download') downloadLatestPage(-1);
    else if (a === 'update-mirror1') downloadLatestPage(0);
    else if (a === 'update-mirror2') downloadLatestPage(1);
    else if (a === 'update-home') openGH(GH_HOME);
    else if (a === 'update-release') openGH(GH_RELEASES);
    else if (a === 'update-view') go('set-update');
    else if (a === 'apk-install') {
      if (window.Android && typeof window.Android.installVerified === 'function') {
        window.Android.installVerified();
      } else notify('请在安装版 App 中操作');
    }
    else if (a === 'apk-pause') pauseApkDownload();
    else if (a === 'apk-resume') resumeApkDownload();
    else if (a === 'dict-download') startDictDownload();
    else if (a === 'dict-pause') pauseDictDownload();
    else if (a === 'dict-resume') resumeDictDownload();
    else if (a === 'dict-del') deleteDict();
    else if (a === 'dictbig-download') startDictBigDownload();
    else if (a === 'dictbig-pause') pauseDictBigDownload();
    else if (a === 'dictbig-resume') resumeDictBigDownload();
    else if (a === 'dictbig-del') deleteDictBig();
    else if (a === 'ud-import') importUserDict();
    else if (a === 'ud-del') deleteUserDict(act.dataset.id);
    else if (a === 'update-banner-close') {
      if (latestRel) { S.settings.update_skip = latestRel.version; saveNow(); }
      var bn = e.target.closest('.up-banner');
      if (bn) bn.remove();
    }
    else if (a === 'update-copy-hash') {
      var h = updateHash();
      if (!h) { notify('还没拿到哈希'); return; }
      if (window.Android && typeof window.Android.copyText === 'function') {
        window.Android.copyText(h);
        notify('哈希已复制');
      } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(h).then(function () { notify('哈希已复制'); });
      } else notify('当前环境不能复制');
    }
    else if (a === 'go-about') go('set-about');
    else if (a === 'ar-open') { arOpenPanel(); }
    else if (a === 'ar-open-book') { arOpenBook(act.dataset.id); }
    else if (a === 'ar-toggle-mark') { arToggleMark(); }
    else if (a === 'ar-mode') { arSetMark(act.dataset.v === '1'); }
    else if (a === 'finish') finishArticle(readerStem);
    else if (a === 'clear-trans') clearArticleTrans(readerStem);
    else if (a === 'reread') rereadCurrent();
    else if (a === 'next') nextArticle();
    else if (a === 'prev') prevArticle();
    else if (a === 'toc') tocSheet();
    else if (a === 'mk-tr' || a === 'mk-go' || a === 'mk-del') {
      var mkCard = e.target.closest('.mk-card');
      if (mkCard) markCardAct(a, mkCard);
    }
    else if (a === 'wb-more') { wbLimit += 200; renderWordbookList(); }
    else if (a === 'fc-start') {
      if (fcTodayRemaining() <= 0 && fcStudyPoolCount() > 0) notify('提高复习量后可继续背词');
      else fcStart();
    }
    else if (a === 'fc-pass') fcJudge('pass');
    else if (a === 'fc-fuzzy') fcJudge('fuzzy');
    else if (a === 'fc-fail') fcJudge('no');
    else if (a === 'fc-reveal') fcReveal();
    else if (a === 'fc-undo') fcUndoLast();
    else if (a === 'fc-home') fcEnd();
    else if (a === 'fc-limit-dec' || a === 'fc-limit-inc') {
      var nextLim = fcReviewLimit() + (a === 'fc-limit-inc' ? 5 : -5);
      S.settings.review_limit = clamp(nextLim, 5, 500);
      saveNow();
      if (current === 'flash') renderFlash();
    }
    else if (a === 'fc-order') {
      var nextOrd = act.dataset.order;
      if (nextOrd === 'new' || nextOrd === 'random' || nextOrd === 'due') {
        S.settings.review_order = nextOrd;
        saveNow();
        if (current === 'flash') renderFlash();
      }
    }
    else if (a === 'rev-go') {
      var inp = $('#revInput');
      reviewWord(inp ? inp.value.trim() : '');
    } else if (a === 'rev-reroll') renderReview(revWord, { reroll: true });
    else if (a === 'rev-no') {
      markUnknown(headOf(revWord)); dropCaches();
      notify('已标为「我不会」');
      renderReview(revWord, { keep: true, keepScroll: true });
    } else if (a === 'rev-known') {
      markKnown(headOf(revWord)); dropCaches();
      notify('已标记为「已掌握」');
      renderReview(revWord, { keep: true, keepScroll: true });
    } else if (a === 'goal-inc' || a === 'goal-dec') {
      var g = clamp((+S.settings.goal_words || 150) + (a === 'goal-inc' ? 25 : -25), 25, 1000);
      S.settings.goal_words = g;
      saveNow();
      renderAppearance();
    } else if (a === 'rate-inc' || a === 'rate-dec') {
      var r = clamp(Math.round((((+S.settings.tts_rate) || 0.9) + (a === 'rate-inc' ? 0.05 : -0.05)) * 100) / 100, 0.5, 2);
      S.settings.tts_rate = r;
      applyVoiceSettings();
      saveNow();
      renderVoiceSettings();
    } else if (a === 'pitch-inc' || a === 'pitch-dec') {
      var p = clamp(Math.round((((+S.settings.tts_pitch) || 1.0) + (a === 'pitch-inc' ? 0.05 : -0.05)) * 100) / 100, 0.5, 2);
      S.settings.tts_pitch = p;
      applyVoiceSettings();
      saveNow();
      renderVoiceSettings();
    } else if (a === 'tts-demo') {
      speakDemo();
    } else if (a === 'tts-engine') {
      if (window.Android && typeof window.Android.ttsOpenSettings === 'function') window.Android.ttsOpenSettings();
      else notify('这台设备上没有可打开的语音设置');
    } else if (a === 'tts-pack-download') {
      startTtsPackDownload();
    } else if (a === 'tts-pause') {
      pauseTtsPackDownload();
    } else if (a === 'tts-resume') {
      resumeTtsPackDownload();
    } else if (a === 'tts-store') {
      if (window.Android && typeof window.Android.openTtsStore === 'function') window.Android.openTtsStore();
      else notify('请到应用商店搜索「Speech Services by Google」');
    } else if (a === 'tts-download') {
      if (window.Android && typeof window.Android.openStore === 'function') window.Android.openStore('com.google.android.tts');
      else notify('请到应用商店搜索「Speech Services by Google」');
    } else if (a === 'app-restart') {
      flushOnHide();   // 先把位置、进度和设置写干净,再让原生重建 Activity
      if (window.Android && typeof window.Android.restartApp === 'function') {
        window.Android.restartApp('voice');
      } else notify('当前环境不能重启');
    } else if (a === 'import') {
      var fi = $('#importFile');
      if (fi) fi.click();
    } else if (a === 'import-book') {
      pickBookFile();
    } else if (a === 'manage-books') {
      manageBooksSheet();
    } else if (a === 'ai-key') {
      keySheet({});
    } else if (a === 'ai-endpoint' || a === 'ai-model') {
      arEndpointSheet();
    } else if (a === 'ar-history') {
      go('ar-history');
    } else if (a === 'ar-clear-cache') {
      arCacheClear().then(function () { notify('生成缓存已清空'); });
    } else if (a === 'mm-key') {
      mmKeySheet();
    } else if (a === 'mm-sync') {
      mmFlush(true);
    } else if (a === 'mm-unbind') {
      mmUnbind();
    } else if (a === 'export') exportState();
    else if (a === 'reset') {
      askConfirm('清空进度', '全部记录、生词和统计都会删除。', true, function () {
        S = defaultState();
        dropCaches();
        ctxCache.clear();
        revWord = ''; revList = []; revBatch = []; revRanked = null;
        saveNow();
        applyTheme();
        applyReaderFont();
        readLevel = null;
        go('read');
        notify('进度已清空');
      });
    }
  });

  /* ---------------- 正文回到顶部 ---------------- */
  // 滚过一屏才出现,回到顶部附近再淡出。两个阈值分开是为了留滞回:
  // 在 600 上下反复蹭时不会一闪一闪。
  var TOP_BTN_SHOW = 600, TOP_BTN_HIDE = 80;
  var topBtnLive = false, topBtnOn = false, topBtnRaf = 0, topBtnAnim = 0;

  function reduceMotion() {
    var mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    return !!(mq && mq.matches);
  }
  // 能不能出现在页面上:只有正文阅读态,且没有弹层/划线浮层/横向换档在办。
  function topBtnLiveNow() {
    if (!readerStem) return false;
    if (swap.busy || swap.dragging || swipe.on) return false;
    if (pop.on) return false;
    return $('#sheet').classList.contains('hidden');
  }
  function syncTopBtn() {
    var el = $('#topBtn');
    if (!el) return;
    var live = topBtnLiveNow();
    if (live !== topBtnLive) {
      topBtnLive = live;
      if (live) el.classList.remove('hidden');
      else {
        el.classList.add('hidden');
        el.classList.remove('show');
        topBtnOn = false;
      }
    }
    if (!live) return;
    var y = $('#view').scrollTop;
    var on = y > (topBtnOn ? TOP_BTN_HIDE : TOP_BTN_SHOW);
    if (on !== topBtnOn) {
      topBtnOn = on;
      el.classList.toggle('show', on);
    }
  }
  // #view 的 scroll 会连子节点的一起冒上来,按帧合并,别每像素算一次。
  function queueTopBtn() {
    if (topBtnRaf) return;
    topBtnRaf = requestAnimationFrame(function () {
      topBtnRaf = 0;
      syncTopBtn();
    });
  }
  function stopTopBtnScroll() {
    if (!topBtnAnim) return;
    cancelAnimationFrame(topBtnAnim);
    topBtnAnim = 0;
  }
  // 自己缓动而不是 scrollTo({behavior:'smooth'}):要能被手指随时打断,
  // 也只作用在 #view 上(列表页、等级条都不受影响)。
  function scrollReaderTop() {
    var view = $('#view');
    var from = view.scrollTop;
    if (from <= 0) return;
    stopTopBtnScroll();
    stopTtsScroll();
    if (!ANIM_ON || reduceMotion()) {
      view.scrollTop = 0;
      syncTopBtn();
      return;
    }
    var dur = Math.min(420, Math.max(220, Math.round(from * 0.3)));
    var t0 = 0;
    var step = function (ts) {
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / dur);
      var e = 1 - Math.pow(1 - p, 3);
      view.scrollTop = Math.round(from * (1 - e));
      // 中途退出正文就撒手,别和返回后的列表抢滚动位置。
      if (p < 1 && readerStem) {
        topBtnAnim = requestAnimationFrame(step);
        return;
      }
      topBtnAnim = 0;
      view.scrollTop = 0;
      syncTopBtn();
    };
    topBtnAnim = requestAnimationFrame(step);
  }
  $('#topBtn').innerHTML = ICONS.top;
  $('#topBtn').addEventListener('click', function () {
    if (!topBtnLiveNow()) return;
    scrollReaderTop();         // 内部先停旧动画,连续点也不会叠出两条缓动
  });

  viewEl.addEventListener('scroll', function (e) {
    cancelTransPress();
    queueTopBtn();
    if (pop.on && !hd.on && !lp.dragging) closePop();
    if (swap.busy) return;
    if (readerStem) {
      clearTimeout(readPosTimer);
      readPosTimer = setTimeout(captureReadPos, 400);
    }
    if (current === 'read' && !readerStem) {
      clearTimeout(homePosTimer);
      homePosTimer = setTimeout(function () {
        if (current !== 'read' || readerStem) return;
        S.settings.home_pos = { l: readLevel, y: viewEl.scrollTop };
        save();
      }, 300);
    }
    var top = $('#topbar');
    // 列表页一律不要分隔线;只有读文章滚动时才亮(阅读态)。
    if (top) top.classList.toggle('solid', !!readerStem && viewEl.scrollTop > 6);
  }, true);

  // 等级条不在 #view 里,横滚位置和点击都单独挂。
  $('#levelStrip').addEventListener('scroll', function (e) {
    var box = e.target;
    if (!box || !box.classList || !box.classList.contains('chips')) return;
    levelStripScroll = box.scrollLeft;
    syncChipsEdge(box);
  }, true);
  $('#levelStrip').addEventListener('click', function (e) {
    if (swap.busy) return;
    var chip = e.target.closest('.chip[data-level]');
    if (!chip) return;
    var l = +chip.dataset.level;
    if (l === readLevel) return;
    // 和底部 tab 一样走滑动过渡;方向按 chip 在条上的先后。点选不居中,条子保持原位。
    var order = levelOrder();
    var dir = order.indexOf(l) > order.indexOf(readLevel) ? 1 : -1;
    if (!slideTo('levels', dir, l, true)) selectLevel(l);
  });

  // 导入文件在每次渲染「我的」后重新挂一次。
  viewEl.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'importFile') {
      importState(e.target.files && e.target.files[0]);
      e.target.value = '';
      return;
    }
    // 自动检查更新的频率:换档就落盘,不用保存按钮。
    if (e.target && e.target.id === 'updateFreq') {
      S.settings.update_freq = String(e.target.value || 'launch');
      saveNow();
      return;
    }
    // 设置页:AI 阅读默认目标词标记。
    if (e.target && e.target.id === 'arMarkSw2') {
      S.settings.ai_read_mark = e.target.checked ? 1 : 0;
      if (AR.form) AR.form.mark = S.settings.ai_read_mark;
      saveNow();
      var hint = document.querySelector('#arMarkSw2').closest('.set-row');
      if (hint) {
        var h = hint.querySelector('.set-hint');
        if (h) h.textContent = e.target.checked ? '词汇复习模式' : '阅读模式';
      }
      return;
    }
    // 用户词典显示设置:按词典 id 独立保存。
    if (e.target && e.target.dataset && e.target.dataset.udPref) {
      udSetPref(e.target.dataset.udId, e.target.dataset.udPref, e.target.checked);
      return;
    }
    // 划线笔记:失焦就落盘,不弹提示、不重渲染,免得打断打字。
    if (e.target && e.target.dataset && e.target.dataset.mkNote) {
      saveMarkNote(e.target.dataset.mkNote, e.target.value);
    }
  });
  // 打字停顿半秒也存一次,手指懒得点别处也不丢。
  var mkType = 0;
  viewEl.addEventListener('input', function (e) {
    if (!e.target || !e.target.dataset || !e.target.dataset.mkNote) return;
    var id = e.target.dataset.mkNote, val = e.target.value;
    clearTimeout(mkType);
    mkType = setTimeout(function () { saveMarkNote(id, val); }, 500);
  });
  // 选书用的输入框在 #view 外,单独挂一次。
  var bookFileEl = $('#bookFile');
  if (bookFileEl) bookFileEl.addEventListener('change', function () {
    importBookFile(bookFileEl.files && bookFileEl.files[0]);
    bookFileEl.value = '';
  });

  // 退到后台/进程被回收前先落盘,不然防抖里的位置和进度会丢。
  function flushOnHide() {
    clearTimeout(readPosTimer);
    readPosTimer = 0;
    captureReadPos();
    if (current === 'read' && !readerStem) S.settings.home_pos = { l: readLevel, y: viewEl.scrollTop };
    saveNow();
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) flushOnHide();
  });
  window.addEventListener('pagehide', flushOnHide);

  // Android 返回键:由外壳调用。
  window.appBack = function () {
    if (!$('#sheet').classList.contains('hidden')) {
      if (wordBackOne()) return true;
      closeSheet();
      return true;
    }
    if (pop.on) { closePop(); return true; }
    if (readerStem) { stopTTS(); closeReader(); return true; }
    if (current === 'read' && !readerStem) return false;
    goBack();
    return true;
  };

  /* 文件管理器「打开方式」送进来的书:原生侧存成一次性地址,
     这里取回字节后走和「＋→导入图书」完全相同的那条链路。 */
  window.__nativeImport = function (name, url) {
    fetch(url).then(function (r) {
      if (!r.ok) throw new Error('文件已经失效,再走一次「打开方式」');
      return r.arrayBuffer();
    }).then(function (buf) {
      importBookFile(new File([buf], name || 'book.txt'));
    }).catch(function (err) {
      showErrorSheet('导入失败', err && err.message ? err.message : String(err));
    });
  };

  // 原生重启时带的落点:点「语音设置 → 重启」后直接回到那一页,不用再翻一次设置。
  window.__nativeRoute = function (name) {
    if (name === 'voice' && booted) go('set-voice');
  };

  /* ---------------- 走起 ---------------- */
  boot();

  // 词性规则评测用;正常启动没有 posdebug 参数就不挂。
  if (/[?&]posdebug=1/.test(location.search)) {
    // 段落内每个词的起始偏移,坐标系与 tapCharOffset 一致(art.p[i] 逐字对应)。
    window.__posTokens = function (stem, para) {
      var art = A_MAP[stem], text = art && art.p && art.p[para];
      var out = [], m;
      if (!text) return out;
      WORD_RE.lastIndex = 0;
      while ((m = WORD_RE.exec(text))) out.push({ word: m[0], off: m.index });
      WORD_RE.lastIndex = 0;
      return out;
    };
    // 全部走生产函数:同一段落文本、同一句区间、同一个 guessPos。
    window.__posProbe = function (stem, para, off) {
      var art = A_MAP[stem], text = art && art.p && art.p[para];
      if (!text) return null;
      var ranges = sentenceRanges(text), sent = '', i, t, surface = '';
      for (i = 0; i < ranges.length; i++) {
        if (off < ranges[i].end) {
          sent = text.slice(ranges[i].start, ranges[i].end).trim();
          break;
        }
      }
      WORD_RE.lastIndex = 0;
      while ((t = WORD_RE.exec(text))) {
        if (t.index === off) { surface = t[0]; break; }
        if (WORD_RE.lastIndex > off) break;
      }
      WORD_RE.lastIndex = 0;
      if (!sent || !surface) return null;
      var head = headOf(surface);
      var seen = {}, poss = [];
      posLines(lookup(head)[1]).forEach(function (x) {
        if (x.pos && !seen[x.pos]) { seen[x.pos] = 1; poss.push(x.pos); }
      });
      var major = 0;
      ['n', 'v', 'a', 'adv'].forEach(function (g) { if (seen[g]) major++; });
      return {
        word: surface, head: head, poss: poss, major: major,
        proper: isProper(head), stop: !!POS_STOP[String(head).toLowerCase()],
        abbr: /^[A-Z]{2,}$/.test(surface),
        para: para, off: off, sent: sent, guess: guessPos(sent, head)
      };
    };
    // 调规则用:直接喂一个句子切片,看生产函数给什么、各条信号几分。
    window.__posGuess = function (sent, word) { return guessPos(sent, word); };
    window.__posTrace = function (sent, word) {
      var g = guessPos(sent, word);
      return { guess: g, trace: POS_TRACE };
    };
  }

  // 词典解耦评测用;正常启动没有 dictdebug 参数就不挂。
  if (/[?&]dictdebug=1/.test(location.search)) {
    window.__dictDebug = function (word) {
      var head = headOf(word);
      return JSON.stringify({
        head: head, builtin: lookup(head), display: dictDisplay(head),
        order: dictOrder(), installed: dictInstalled(),
        loading: dictDisplay(head).loading
      });
    };
    window.__dictOpen = function (word, ctx) { openWord(word, false, ctx || ''); };
    window.__sheetState = function () {
      return sheetWord ? JSON.stringify({
        src: sheetWord.src, shown: sheetWord.shown,
        h: Math.round($('#sheet').getBoundingClientRect().height)
      }) : '';
    };
    // 同一篇文章里每个词头的分级结果;用来证明切词典前后难度完全一致。
    window.__dictCheck = function (stem) {
      var art = A_MAP[stem];
      if (!art) return null;
      var seen = {}, out = [];
      for (var i = 0; i < art.p.length; i++) {
        var toks = art.p[i].match(WORD_RE) || [];
        for (var j = 0; j < toks.length; j++) {
          var h = headOf(toks[j]);
          if (!h || seen[h]) continue;
          seen[h] = 1;
          out.push({ h: h, learn: isLearning(toks[j]), known: isKnown(toks[j]),
                     rank: rankOf(toks[j]), tags: tagsOf(toks[j]) });
        }
      }
      return JSON.stringify(out);
    };
  }
})();
