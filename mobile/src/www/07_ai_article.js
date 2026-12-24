  /* ---------------- AI 翻译 ---------------- */
  function aiTranslateSheet(stem) {
    var art = A_MAP[stem];
    if (!art) return;
    var provider = transProvider();
    if (provider === 'deepseek' && !aiKey()) {
      keySheet({ after: function () { aiTranslateSheet(stem); } });
      return;
    }
    var miss = missingTrans(art);
    if (!miss.length) {
      showTrans = !showTrans;
      renderReader(stem, true);
      return;
    }
    var have = art.p.length - miss.length;
    var label = provider === 'deepseek' ? 'DeepSeek 翻译' : 'Bing 翻译（免费）';
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">补齐这篇的译文</div>'
      + '<div class="confirm-text">还有 ' + miss.length + ' 段没有中文。会用 ' + label + ','
      + '只发送这些英文段落,完成后存在本机。' + (have ? '已有 ' + have + ' 段译文会保留。' : '') + '</div>'
      + '<div class="sheet-actions">'
      + (have ? '<button class="btn ghost" data-trans-act="view">先看已有译文</button>' : '')
      + '<button class="btn primary' + (have ? '' : ' wide') + '" data-trans-act="go">开始翻译</button>'
      + '</div>'
      + '<div class="sheet-note">'
      + (provider === 'deepseek'
        ? 'AI 译文可能有误,只当阅读辅助。'
        : '免费接口，偏直译，有频率限制。')
      + '</div>');
  }

  function translateChunk(paras, index, total) {
    if (transProvider() === 'deepseek') return translateChunkDeepSeek(paras, index, total);
    return translateChunkBing(paras, index, total);
  }

  function translateChunkDeepSeek(paras, index, total) {
    var n = paras.length;
    var payload = JSON.stringify(paras, null, 1);
    var prompt = 'Translate each English paragraph below into natural, faithful Simplified Chinese.\n\n'
      + 'OUTPUT FORMAT: return ONLY a JSON array of strings, no markdown, no explanation. '
      + 'The array must contain EXACTLY ' + n + ' items, one per input paragraph, in the same order. '
      + 'Never merge or split paragraphs. If a paragraph is a heading, still return one item.\n\n'
      + 'RULES: Simplified Chinese, read like a published translation; keep names natural; '
      + 'keep numbers and punctuation faithful; no notes or bracketed glosses.\n\n'
      + 'INPUT — a JSON array of ' + n + ' English paragraphs:\n' + payload;
    var budget = Math.max(1200, Math.min(8000, Math.round(payload.length * 1.4)));
    function attempt(k) {
      setBusyText('第 ' + (index + 1) + '/' + total + ' 块 · ' + (k ? '重试…' : '正在翻译…'));
      return aiCall([
        { role: 'system', content: 'You are a professional English-to-Chinese literary translator for graded readers. Follow the output format exactly.' },
        { role: 'user', content: prompt }
      ], { temperature: 0.3, max_tokens: budget }).then(function (raw) {
        var arr = parseJsonArray(raw, n);
        if (!arr) throw new Error('段落数对不上(要 ' + n + ' 段)');
        return arr;
      }).catch(function (err) {
        if (k < 1) return attempt(k + 1);
        throw err;
      });
    }
    return attempt(0);
  }

  function aiTranslateArticle(stem) {
    if (aiBusy) {
      // 同一篇正在后台翻译:点回进度界面;别的文章正在翻译:提示一下。
      if (aiTransActive && aiTransStem === stem) aiTransReopen();
      else if (aiTransActive) notify('另一篇正在后台翻译，完成后会提示');
      return;
    }
    var art = A_MAP[stem];
    if (!art) return;
    var todo = missingTrans(art);
    if (!todo.length) { aiTranslateSheet(stem); return; }
    var provider = transProvider();
    if (provider === 'deepseek' && !aiKey()) {
      keySheet({ after: function () { aiTranslateArticle(stem); } });
      return;
    }
    aiBusy = true;
    aiTransActive = true;
    aiTransBg = false;
    aiTransStem = stem;
    aiTransLastText = '正在翻译…';
    hideBgPill('trans');
    sysKeepAlive(true, '正在翻译文章…');
    if (!art.c) art.c = [];
    for (var z = 0; z < art.p.length; z++) if (art.c[z] === undefined) art.c[z] = '';
    var maxSeg = provider === 'deepseek' ? 24 : 8;
    var maxChars = provider === 'deepseek' ? 8200 : 3000;
    var chunks = [], cur = [], chars = 0;
    for (var i = 0; i < todo.length; i++) {
      var idx = todo[i], text = art.p[idx];
      if (cur.length && (cur.length >= maxSeg || chars + text.length > maxChars)) {
        chunks.push(cur); cur = []; chars = 0;
      }
      cur.push({ idx: idx, text: text });
      chars += text.length;
    }
    if (cur.length) chunks.push(cur);
    showBusy('AI 翻译中', '共 ' + todo.length + ' 段,分 ' + chunks.length + ' 块发送…', { bg: true });
    var done = 0, chain = Promise.resolve();
    chunks.forEach(function (chunk, ci) {
      chain = chain.then(function () {
        return translateChunk(chunk.map(function (x) { return x.text; }), ci, chunks.length)
          .then(function (arr) {
            for (var j = 0; j < chunk.length; j++) art.c[chunk[j].idx] = arr[j];
            done += chunk.length;
            setBusyText('已翻 ' + done + '/' + todo.length + ' 段…');
          });
      });
    });
    chain.then(function () {
      var rec = { k: 'tr:' + stem, stem: stem, c: art.c.slice(), at: Date.now() };
      AI_TR[rec.k] = rec;
      return idbPut('ai', rec).then(function () {
        showTrans = true;
        var wasBg = aiTransBg;
        aiBusy = false;
        aiTransActive = false;
        aiTransBg = false;
        sysKeepAlive(false, '');
        if (readerStem === stem) renderReader(stem, true);
        if (wasBg) {
          hideBgPill('trans');
          showBgPill('trans', '译文已补好 · 查看', function () {
            hideBgPill('trans');
            aiOpenTranslated(stem);
          });
          notify('译文已补好，已保存到本机');
        } else {
          closeSheet();
          notify('译文已补好,点段落可以单独收起');
        }
      });
    }).catch(function (err) {
      aiBusy = false;
      var wasBg = aiTransBg;
      aiTransActive = false;
      aiTransBg = false;
      sysKeepAlive(false, '');
      // 翻好的先存下来,下次只补没翻的。
      if (done) {
        var rec2 = { k: 'tr:' + stem, stem: stem, c: art.c.slice(), at: Date.now() };
        AI_TR[rec2.k] = rec2;
        idbPut('ai', rec2).catch(function () {});
      }
      if (readerStem === stem) renderReader(stem, true);
      if (wasBg) {
        hideBgPill('trans');
        notify('翻译没完成：' + (done ? '已保存前 ' + done + ' 段。' : '') + (err.message || err));
        return;
      }
      showErrorSheet('翻译没完成', (done ? '已保存前 ' + done + ' 段。' : '') + (err.message || err));
    });
  }

  // 后台翻译完成后点浮条:直接打开那篇文章并显示译文。
  function aiOpenTranslated(stem) {
    if (!A_MAP[stem]) { notify('这篇文章不在本机'); return; }
    var curStem = readerStem;
    if (curStem && curStem !== stem) { try { closeSheet(); } catch (e) {} }
    if (curStem !== stem) openReader(stem);
    // openReader 会把 showTrans 重置为 false,要在打开之后再打开译文显示。
    showTrans = true;
    if (readerStem === stem) renderReader(stem, true);
  }

  function aiNetError(err) {
    var msg = String((err && err.message) || err || '');
    return /超时|网络|未能连接|无法连接|直连被拦截|Failed to fetch|NetworkError|Load failed|timeout|ECONN|socket|RemoteDisconnected|Connection reset|reset by peer|Broken pipe|unexpected end|EOF|terminated|connection.*(?:closed|abort)/i.test(msg);
  }
