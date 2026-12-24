  /* ---------------- 我的 / 设置 ---------------- */
  var GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
    + ' stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/>'
    + '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06'
    + 'a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09'
    + 'a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06'
    + 'a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09'
    + 'a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06'
    + 'a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09'
    + 'a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06'
    + 'a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09'
    + 'a1.65 1.65 0 0 0-1.51 1z"/></svg>';

  function meRow(act, ico, title, sub) {
    var icon = ico.indexOf('<svg') === 0 ? ico : esc(ico);
    return '<button class="me-row" data-act="' + act + '">'
      + '<span class="me-ico">' + icon + '</span>'
      + '<span class="grow"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span>'
      + '<span class="chev">›</span></button>';
  }

  function renderMe() {
    current = 'me';
    activeTab('me');
    setTop('我的');
    var doneN = 0;
    for (var s in S.articles) if (S.articles[s] && S.articles[s].done && A_MAP[s]) doneN++;
    var readN = Object.keys(S.read_words || {}).length;
    var wordsN = activeWords().length;
    var aiN = arBooks().length;
    var favN = favCount();
    var histN = S.history.length;

    $('#view').innerHTML = '<div class="card profile-card">'
      + '<div class="profile"><div class="profile-mark" data-act="dev-tap">闲</div>'
      + '<div><div class="profile-name">闲读</div>'
      + '<div class="profile-sub">已读 ' + doneN + ' 篇 · 读过 ' + fmt(readN) + ' 个词</div></div></div>'
      + '<div class="profile-stats">'
      + '<div data-act="go-done"><b>' + doneN + '</b><span>已读完</span></div>'
      + '<div data-act="go-words"><b>' + fmt(readN) + '</b><span>读过词</span></div>'
      + '<div data-act="ar-history"><b>' + aiN + '</b><span>AI 文章</span></div>'
      + '</div></div>'
      + goalCardHTML()
      + '<div class="card">'
      + meRow('ar-open', 'AI', 'AI 阅读文章', '按今天背的单词生成一篇适合读的文章')
      + meRow('ar-history', '览', 'AI 阅读历史', arBooks().length ? arBooks().length + ' 篇已生成' : '还没有生成过')
      + meRow('go-words', '词', '生词本', wordsN ? wordsN + ' 个词 · 到期的优先复习' : '还没有生词')
      + meRow('go-history', '记', '历史记录', histN ? '最近 ' + histN + ' 篇 · 最多留 ' + HISTORY_MAX + ' 篇' : '还没有阅读记录')
      + meRow('go-favs', '★', '收藏夹', favN ? favN + ' 篇收藏' : '还没有收藏')
      + meRow('go-set', GEAR_SVG, '设置', '外观、数据与 API Key、关于')
      + '</div>'
      + '<div class="set-foot">闲读 · 手机版 ' + APP_VERSION + '<br>读闲书,长词汇</div>';
  }

  function goalCardHTML() {
    var m = mode();
    return '<div class="card goal-card"><div class="card-title">学习目标</div>'
      + '<div class="goal-grid">' + MODE_ORDER.map(function (k) {
        var cls = 'goal m-' + k + (m === k ? ' on' : '');
        return '<button class="' + cls + '" data-goal="' + k + '">'
          + '<span class="goal-name">' + MODE_LABELS[k] + '</span></button>';
      }).join('') + '</div></div>';
  }

  function setGoal(k) {
    if (!TAG_MODES[k] || mode() === k) return;
    S.settings.known_mode = k;
    dropCaches();
    saveNow();
    notify('学习目标已改为「' + MODE_LABELS[k] + '」');
    renderMe();
  }

  // 设置页入口不带左侧图标,只留文字与右侧箭头。
  function setEntry(act, label, hint) {
    return '<button class="me-row set-entry" data-act="' + act + '">'
      + '<span class="grow"><b>' + esc(label) + '</b><small>' + esc(hint) + '</small></span>'
      + '<span class="chev">›</span></button>';
  }

  function renderSettings() {
    current = 'set';
    activeTab('me');
    setTop('设置', { back: true });
    $('#view').innerHTML = '<div class="card"><div class="card-title">阅读与外观</div>'
      + setEntry('go-appearance', '外观设置', '字号与字体')
      + setEntry('go-voice', '语音朗读', '朗读')
      + '</div>'
      + '<div class="card"><div class="card-title">数据与更新</div>'
      + setEntry('go-data', '数据与 API Key', '存档与 Key')
      + setEntry('go-dict', '词典与数据', '词典')
      + setEntry('go-update', '软件更新与发布地址', '更新')
      + setEntry('go-mirror', '下载镜像源', '镜像')
      + '</div>'
      + '<div class="card"><div class="card-title">其他</div>'
      + setEntry('go-about', '关于(必读)', '用法声明')
      + (S.settings.dev_mode ? setEntry('go-dev', '开发者选项', '生成记录与诊断') : '')
      + '</div><div class="set-foot">闲读 · 手机版 ' + APP_VERSION + '</div>';
  }

  var devRenderSeq = 0;
  function renderDevSettings() {
    current = 'set-dev';
    activeTab('me');
    setTop('开发者选项', { back: true });
    var seq = ++devRenderSeq;
    $('#view').innerHTML = '<div class="empty">正在读取生成记录…</div>';
    idbAll('genlogs').then(function (rows) {
      if (seq !== devRenderSeq || current !== 'set-dev') return;
      rows = (rows || []).sort(function (a, b) { return (+b.ts || 0) - (+a.ts || 0); });
      var head = '<div class="card dev-card"><div class="card-title">生成记录</div>'
        + '<div class="dev-note">连点「我的」页的「闲」图标 10 次开启；关闭后这里和设置入口都会消失。</div>'
        + '<div class="dev-acts">'
        + '<button class="btn small" data-act="dev-export">导出 JSON</button>'
        + '<button class="btn small danger" data-act="dev-clear">清空记录</button>'
        + '<button class="btn small ghost" data-act="dev-off">关闭开发者选项</button>'
        + '</div></div>';
      if (!rows.length) {
        $('#view').innerHTML = head + '<div class="empty">还没有生成记录</div>';
        return;
      }
      var html = '';
      for (var i = 0; i < rows.length && i < 30; i++) html += devLogHTML(rows[i]);
      $('#view').innerHTML = head + html;
    }).catch(function () {
      if (seq !== devRenderSeq || current !== 'set-dev') return;
      $('#view').innerHTML = '<div class="empty">生成记录读取失败</div>';
    });
  }
  var DEV_STYLE_LABELS = {
    daily: '日常', science: '科普', culture: '文化', story: '故事', dialog: '对话'
  };
  function devStyleLabel(r) {
    if (r.style === 'custom') return String(r.custom || '').trim() || '自定义';
    return DEV_STYLE_LABELS[r.style] || r.style || '';
  }
  function devLogHTML(r) {
    var d = new Date(+r.ts || Date.now());
    var t = (d.getMonth() + 1) + '-' + d.getDate() + ' '
      + (d.getHours() < 10 ? '0' : '') + d.getHours() + ':'
      + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    var rate = Math.round((+r.rate || 0) * 1000) / 10;
    var rateS = Math.round((+r.rateStatic || 0) * 1000) / 10;
    var tokens = r.usage && r.usage.total_tokens ? r.usage.total_tokens : 0;
    var secs = r.durationMs ? (r.durationMs / 1000).toFixed(1) : '0';
    var targets = (r.targets || []).join(' / ');
    var missing = (r.missing || []).join(' / ');
    return '<div class="card dev-card">'
      + '<div class="dev-cap">' + esc(t) + ' · 第 ' + (+r.attempt || 1) + ' 稿 · '
      + (r.saved ? '已保存' : '未保存') + '</div>'
      + '<div class="dev-title">' + esc(r.title || '（无标题）') + '</div>'
      + '<div class="dev-meta">' + esc(devStyleLabel(r))
      + ' · ' + (+r.count || 0) + ' 个词'
      + (r.topic ? ' · 主题「' + esc(r.topic) + '」' : '') + '</div>'
      + '<div class="dev-row"><span>覆盖</span><b>' + (r.used || []).length + ' / ' + (+r.count || 0) + '</b></div>'
      + '<div class="dev-row"><span>超纲词率（静态）</span><b>' + rateS + '%</b></div>'
      + '<div class="dev-row"><span>个人生词率</span><b>' + rate + '%</b></div>'
      + '<div class="dev-row"><span>篇幅 / 段数</span><b>' + (+r.length || 0) + ' 词 · ' + (+r.paras || 0) + ' 段</b></div>'
      + '<div class="dev-row"><span>难度判语</span><b>' + esc(r.verdict || '') + '</b></div>'
      + '<div class="dev-row"><span>请求 / 耗时</span><b>' + (+r.calls || 1) + ' 次 · ' + secs + ' s</b></div>'
      + '<div class="dev-row"><span>token</span><b>' + (tokens || '未返回') + '</b></div>'
      + '<div class="dev-row"><span>版本</span><b>' + esc(r.promptVersion || '') + '</b></div>'
      + '<div class="dev-words">目标：' + esc(targets || '—')
      + (missing ? '<br>未出现：<em>' + esc(missing) + '</em>' : '') + '</div>'
      + '</div>';
  }

  function devTap() {
    if (S.settings.dev_mode) return;
    devTaps++;
    clearTimeout(devTapTimer);
    devTapTimer = setTimeout(function () { devTaps = 0; }, 1600);
    if (devTaps < 10) return;
    devTaps = 0;
    clearTimeout(devTapTimer);
    S.settings.dev_mode = 1;
    saveNow();
    notify('开发者选项已开启');
    renderMe();
  }
  function exportDevLogs() {
    idbAll('genlogs').then(function (rows) {
      rows = (rows || []).sort(function (a, b) { return (+a.ts || 0) - (+b.ts || 0); });
      if (!rows.length) { notify('还没有生成记录'); return; }
      var payload = {
        app: APP_VERSION, promptVersion: AR_PROMPT_VERSION,
        exportedAt: new Date().toISOString(), count: rows.length, logs: rows
      };
      var text = JSON.stringify(payload, null, 2);
      var name = 'IdleRead-genlogs-' + isoDate(new Date()) + '.json';
      if (window.Android && typeof window.Android.saveText === 'function') {
        window.Android.saveText(name, text);
      } else if (window.Android && typeof window.Android.copyText === 'function') {
        window.Android.copyText(text);
        notify('生成记录已复制');
      } else {
        notify('当前环境不能导出');
      }
    }).catch(function () { notify('导出失败'); });
  }
  function clearDevLogs() {
    askConfirm('清空生成记录', '只删除本机的生成日志，不影响已保存的 AI 文章。', true, function () {
      idbAll('genlogs').then(function (rows) {
        var jobs = (rows || []).map(function (r) {
          return idbDel('genlogs', r.id).catch(function () {});
        });
        Promise.all(jobs).then(function () {
          renderDevSettings();
          notify('生成记录已清空');
        });
      }).catch(function () { notify('清空失败'); });
    });
  }

  var voiceInfoTimer = 0;
  function voiceInfoView(info) {
    var engine = info && info.engine ? String(info.engine) : '';
    var voice = info && info.voice ? String(info.voice) : '';
    var loc = info && info.locale ? String(info.locale) : '';
    return { voice: voice, cur: engine ? engine + (loc ? ' · ' + loc : '') : '未就绪' };
  }
  function paintVoiceInfo(info) {
    var v = voiceInfoView(info);
    var chip = $('#ttsEngineChip');
    if (chip) chip.textContent = v.cur;
    var hint = $('#ttsVoiceHint');
    if (hint) hint.textContent = v.voice;
    var pack = $('#ttsPackCard');
    if (pack) pack.innerHTML = ttsPackCard(info);
  }
  function refreshVoiceInfoSoon() {
    if (warmingPages) return;
    clearTimeout(voiceInfoTimer);
    // 等转场彻底落位后再问原生,别抢动画帧;拿到后只改文字,不整页重排。
    voiceInfoTimer = setTimeout(function () {
      voiceInfoTimer = 0;
      var fresh = refreshTtsVoiceInfo();
      if (fresh && current === 'set-voice') paintVoiceInfo(fresh);
    }, 420);
  }

  function renderVoiceSettings() {
    current = 'set-voice';
    activeTab('me');
    setTop('语音朗读', { back: true });
    var rate = +S.settings.tts_rate || 0.9;
    var pitch = +S.settings.tts_pitch || 1.0;
    // 用启动时预热好的缓存,不在这里同步等系统 TTS 服务。
    var info = ttsVoiceInfo();
    var v = voiceInfoView(info);
    $('#view').innerHTML = '<div class="card"><div class="card-title">声音</div>'
      + '<div class="set-row"><div class="set-label">自动朗读<div class="set-hint">'
      + '点词和复习卡自动发音</div></div>'
      + '<label class="switch"><input type="checkbox" id="autoSpeakSw"'
      + (autoSpeakOn() ? ' checked' : '') + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">当前引擎'
      + (v.voice ? '<div class="set-hint" id="ttsVoiceHint">' + esc(v.voice) + '</div>' : '')
      + '</div><span class="chip" id="ttsEngineChip">' + esc(v.cur) + '</span></div>'
      + setRow('语速', stepper('rate', rate.toFixed(2) + '×'), '0.90 左右比较舒服')
      + setRow('音高', stepper('pitch', pitch.toFixed(2) + '×'), '1.00 原声')
      + '</div>'
      + '<div class="card"><div class="card-title">试听与引擎</div>'
      + setRow('听一句', '<button class="btn small" data-act="tts-demo">试听</button>', '')
      + setRow('系统语音设置', '<button class="btn small" data-act="tts-engine">打开</button>', '换引擎、选音色')
      + setRow('重启应用', '<button class="btn small" data-act="app-restart">重启</button>', '换引擎没生效时点')
      + '</div>'
      + '<div id="ttsPackCard">' + ttsPackCard(info) + '</div>';
    var asw = $('#autoSpeakSw');
    if (asw) asw.addEventListener('change', function () {
      S.settings.auto_speak = asw.checked ? 1 : 0;
      saveNow();
    });
    refreshVoiceInfoSoon();
  }

  /* ---------------- Google 语音引擎离线包 ---------------- */
  // 引擎包放 GitHub prerelease（不是 App 版本，不影响更新检查）。
  // 手机上 GitHub 直连常常不通，所以默认走镜像前缀；SHA-256 兜住完整性。
  var TTS_PACK_URL = GH_HOME + '/releases/download/tts-20260928/GoogleTTS-20260928-universal.apk';
  var TTS_PACK_NAME = 'GoogleTTS-20260928-universal.apk';
  var TTS_PACK_SHA = 'a70efe5f1e435de3ff9f121806e93ed0c2dd844adb18ab6cef42d13e2fbb9485';
  var ttsPack = null;   // {state, text, pct}

  // 靠 com.google.android.tts 这个包名判断，不看显示名（各家 ROM 翻译不一样）。
  function ttsPackCard(info) {
    var selected = !!(info && info.googleSelected);
    var installed = selected || !!(info && info.google);
    var head = '<div class="card"><div class="card-title">Google 语音引擎</div>';
    if (selected) {
      return head
        + '<div class="about-row"><b>已启用</b><p>当前首选引擎就是 Google 语音，英文发音最自然</p></div>'
        + '</div>';
    }
    if (installed) {
      return head
        + '<div class="about-row"><b>已安装，但首选引擎不是它</b><p>去系统语音设置里改一下</p></div>'
        + '<button class="btn primary block" data-act="tts-engine">去系统语音设置</button>'
        + '</div>';
    }
    return head
      + '<div class="about-row"><b>1 · 安装</b><p>Speech Services by Google，两个按钮任选一个</p></div>'
      + '<div class="about-row"><b>2 · 首选引擎</b><p>系统设置 → 无障碍 → 文字转语音 → 选「Google 语音识别和语音合成」</p></div>'
      + '<div class="about-row"><b>3 · 语言</b><p>返回上一级 → 语言 → 英语（英国）或英语（美国）</p></div>'
      + '<button class="btn primary block" data-act="tts-pack-download">镜像下载安装（约 36 MB）</button>'
      + '<button class="btn soft block" data-act="tts-store">从 Google 商店安装</button>'
      + '<div class="set-hint" style="margin-top:8px">下载前自动挑最快镜像，可暂停续传；'
      + '校验 SHA-256 后安装。小米无需关 MIUI 优化，建议 Wi-Fi。</div>'
      + ttsPackStateHTML()
      + '</div>';
  }

  window.__ttsPackProgress = function (done, total) {
    var d = +done || 0, t = +total || 0;
    var pct = t > 0 ? Math.min(99, Math.round(d / t * 100)) : 0;
    ttsPack = { state: 'downloading', pct: pct,
                text: t > 0 ? '正在下载 ' + pct + '%' : '正在下载…' };
    paintTtsPack();
  };

  window.__ttsPackResult = function (state, text) {
    var prev = ttsPack || {};
    var name = String(state || '');
    ttsPack = { state: name, text: String(text || ''),
                pct: name === 'ok' ? 100 : (prev.pct || 0) };
    if (name === 'fail' || name === 'badhash' || name === 'unsupported') {
      notify(ttsPack.text || '安装没成功');
    }
    // 成功就整页重画；下载中还藏着入口；其它状态（暂停/失败/缺权限）放回来让用户重试或换商店。
    if (name !== 'ok' && name !== 'downloading') setTtsButtons(true);
    paintTtsPack();
    if (name === 'ok') {
      // 装完重画这一页，卡片会自动变成「已安装，但没选中」
      setTimeout(function () {
        if (current === 'set-voice') renderVoiceSettings();
      }, 700);
    }
  };

  // 下载/校验/安装期间收起两个入口，避免重复点。
  function setTtsButtons(visible) {
    var ids = ['[data-act=tts-pack-download]', '[data-act=tts-store]'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.querySelector(ids[i]);
      if (!el) continue;
      if (visible) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    }
  }

  function ttsPackPct() {
    if (!ttsPack) return 0;
    if (ttsPack.state === 'ok') return 100;
    return Math.max(0, Math.min(100, +ttsPack.pct || 0));
  }

  function ttsPackTone() {
    if (!ttsPack) return '';
    if (ttsPack.state === 'ok') return ' ok';
    if (ttsPack.state === 'fail' || ttsPack.state === 'badhash'
        || ttsPack.state === 'unsupported' || ttsPack.state === 'permission') return ' warn';
    return '';
  }

  // 面板常驻（无内容时 hidden），这样点下载后能原地更新进度，不用重绘整页。
  function ttsPackStateHTML() {
    var has = !!(ttsPack && ttsPack.text);
    var tone = has ? ttsPackTone() : '';
    var st = has ? ttsPack.state : '';
    var downloading = st === 'downloading';
    var paused = st === 'paused';
    return '<div class="apk-panel" id="ttsPackPanel"' + (has ? '' : ' hidden') + '>'
      + '<div class="apk-bar' + tone + '" id="ttsPackBar"><i id="ttsPackFill" style="width:'
      + ttsPackPct() + '%"></i></div>'
      + '<div class="apk-line"><span class="apk-state' + tone + '" id="ttsPackText">'
      + (has ? esc(ttsPack.text) : '') + '</span>'
      + '<button class="btn small soft" id="ttsPackPause" data-act="tts-pause"'
      + (downloading ? '' : ' hidden') + '>暂停</button>'
      + '<button class="btn small primary" id="ttsPackResume" data-act="tts-resume"'
      + (paused ? '' : ' hidden') + '>继续</button>'
      + '</div>'
      + '<div class="apk-tip" id="ttsPackTip"' + (downloading || paused ? '' : ' hidden') + '>'
      + (paused ? '已暂停，已下载部分会保留，点「继续」可续传'
                : '下载期间请勿退出 App；切到后台或熄屏可能导致中断')
      + '</div></div>';
  }

  function paintTtsPack() {
    var panel = $('#ttsPackPanel');
    if (!panel || !ttsPack) return;
    var tone = ttsPackTone();
    var st = ttsPack.state;
    if (ttsPack.text) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
    var bar = $('#ttsPackBar');
    if (bar) bar.className = 'apk-bar' + tone;
    var fill = $('#ttsPackFill');
    if (fill) fill.style.width = ttsPackPct() + '%';
    var label = $('#ttsPackText');
    if (label) {
      label.className = 'apk-state' + tone;
      label.textContent = ttsPack.text || '';
    }
    var pause = $('#ttsPackPause');
    if (pause) {
      if (st === 'downloading') pause.removeAttribute('hidden');
      else pause.setAttribute('hidden', '');
    }
    var resume = $('#ttsPackResume');
    if (resume) {
      if (st === 'paused') resume.removeAttribute('hidden');
      else resume.setAttribute('hidden', '');
    }
    var tip = $('#ttsPackTip');
    if (tip) {
      var showTip = st === 'downloading' || st === 'paused';
      if (showTip) tip.removeAttribute('hidden');
      else tip.setAttribute('hidden', '');
      tip.textContent = st === 'paused'
        ? '已暂停，已下载部分会保留，点「继续」可续传'
        : '下载期间请勿退出 App；切到后台或熄屏可能导致中断';
    }
  }

  function startTtsPackDownload() {
    if (!window.Android || typeof window.Android.downloadTtsPack !== 'function') {
      notify('请在安装版 App 中操作');
      return;
    }
    ttsPack = { state: 'downloading', pct: 0, text: '正在测速选源' };
    setTtsButtons(false);
    paintTtsPack();
    // 传原始地址 + 全部镜像：原生逐条测速，挑最快的几条并发下。
    window.Android.downloadTtsPack(TTS_PACK_URL, TTS_PACK_NAME, TTS_PACK_SHA, mirrorsJson());
  }

  function pauseTtsPackDownload() {
    if (!window.Android || typeof window.Android.pauseTtsPackDownload !== 'function') return;
    window.Android.pauseTtsPackDownload();
  }

  function resumeTtsPackDownload() {
    if (!window.Android || typeof window.Android.resumeTtsPackDownload !== 'function') return;
    window.Android.resumeTtsPackDownload();
  }

  /* ---------------- 词典与数据(完整 ECDICT 按需下载) ---------------- */
  function dictSizeText() {
    var n = +DICT_PACK_SIZE || 0;
    if (n <= 0) return '体积以实际下载为准';
    return (n / 1048576).toFixed(0) + ' MB';
  }
  function dictEntriesText() {
    var n = (dictInstalled() && +dictState.entries) ? +dictState.entries : +DICT_PACK_ENTRIES;
    return n > 0 ? fmt(n) + ' 词条' : '词条数以安装后为准';
  }
  function dictInstallPct() {
    if (!dictInstall) return 0;
    if (dictInstall.state === 'ok') return 100;
    return Math.max(0, Math.min(100, +dictInstall.pct || 0));
  }
  function dictInstallTone() {
    if (!dictInstall) return '';
    if (dictInstall.state === 'ok') return ' ok';
    if (dictInstall.state === 'badhash' || dictInstall.state === 'fail') return ' warn';
    return '';
  }
  function dictPanelHTML() {
    var has = !!(dictInstall && dictInstall.text);
    var tone = has ? dictInstallTone() : '';
    var st = has ? dictInstall.state : '';
    var downloading = st === 'downloading';
    var paused = st === 'paused';
    return '<div class="apk-panel" id="dictPanel"' + (has ? '' : ' hidden') + '>'
      + '<div class="apk-bar' + tone + '" id="dictBar"><i id="dictFill" style="width:'
      + dictInstallPct() + '%"></i></div>'
      + '<div class="apk-line"><span class="apk-state' + tone + '" id="dictText">'
      + (has ? esc(dictInstall.text) : '') + '</span>'
      + '<button class="btn small soft" id="dictPause" data-act="dict-pause"'
      + (downloading ? '' : ' hidden') + '>暂停</button>'
      + '<button class="btn small primary" id="dictResume" data-act="dict-resume"'
      + (paused ? '' : ' hidden') + '>继续</button>'
      + '</div>'
      + '<div class="apk-tip" id="dictTip"' + (downloading || paused ? '' : ' hidden') + '>'
      + (paused ? '已暂停，已下载部分会保留，点「继续」可续传'
                : '下载期间请勿退出 App；建议连 Wi-Fi')
      + '</div></div>';
  }
  function paintDict() {
    var panel = $('#dictPanel');
    if (!panel || !dictInstall) return;
    var tone = dictInstallTone(), st = dictInstall.state;
    if (dictInstall.text) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
    var bar = $('#dictBar');
    if (bar) bar.className = 'apk-bar' + tone;
    var fill = $('#dictFill');
    if (fill) fill.style.width = dictInstallPct() + '%';
    var label = $('#dictText');
    if (label) { label.className = 'apk-state' + tone; label.textContent = dictInstall.text || ''; }
    var pause = $('#dictPause');
    if (pause) { if (st === 'downloading') pause.removeAttribute('hidden'); else pause.setAttribute('hidden', ''); }
    var resume = $('#dictResume');
    if (resume) { if (st === 'paused') resume.removeAttribute('hidden'); else resume.setAttribute('hidden', ''); }
    var tip = $('#dictTip');
    if (tip) {
      var show = st === 'downloading' || st === 'paused';
      if (show) tip.removeAttribute('hidden'); else tip.setAttribute('hidden', '');
      tip.textContent = st === 'paused' ? '已暂停，已下载部分会保留，点「继续」可续传'
        : '下载期间请勿退出 App；建议连 Wi-Fi';
    }
  }
  function setDictButtons(visible) {
    var el = document.querySelector('[data-act=dict-download]');
    if (!el) return;
    if (visible) el.removeAttribute('hidden'); else el.setAttribute('hidden', '');
  }
  function startDictDownload() {
    if (!dictBridge('dictInstall')) { notify('请在安装版 App 中操作'); return; }
    dictInstall = { state: 'downloading', pct: 0, text: '正在测速选源' };
    setDictButtons(false);
    paintDict();
    // 传原始地址 + 全部镜像 + 期望 SHA(空串表示跳过校验)。
    window.Android.dictInstall(DICT_PACK_URL, mirrorsJson(), DICT_PACK_SHA);
  }
  function pauseDictDownload() {
    if (dictBridge('dictPauseDownload')) window.Android.dictPauseDownload();
  }
  function resumeDictDownload() {
    if (dictBridge('dictResumeDownload')) window.Android.dictResumeDownload();
  }
  function deleteDict() {
    if (!dictBridge('dictDelete')) { notify('请在安装版 App 中操作'); return; }
    window.Android.dictDelete();
    dictState = null;
    dictInstall = null;
    dictShardWarm = {};
    dictMemo = {};
    userDictMemoClear();
    refreshDictState();
    renderDictSettings();
    notify('已删除完整词典');
  }
  // ---------------- 第三本大词库(全量 ECDICT,三字母分片) ----------------
  function dictBigSizeText() {
    var n = +DICT_BIG_PACK_SIZE || 0;
    if (n <= 0) return '体积以实际下载为准';
    return (n / 1048576).toFixed(0) + ' MB';
  }
  function dictBigEntriesText() {
    var n = (dictBigInstalled() && +dictBigState.entries) ? +dictBigState.entries : +DICT_BIG_PACK_ENTRIES;
    return n > 0 ? fmt(n) + ' 词条' : '词条数以安装后为准';
  }
  function dictBigInstallPct() {
    if (!dictBigInstall) return 0;
    if (dictBigInstall.state === 'ok') return 100;
    return Math.max(0, Math.min(100, +dictBigInstall.pct || 0));
  }
  function dictBigInstallTone() {
    if (!dictBigInstall) return '';
    if (dictBigInstall.state === 'ok') return ' ok';
    if (dictBigInstall.state === 'badhash' || dictBigInstall.state === 'fail') return ' warn';
    return '';
  }
  function dictBigPanelHTML() {
    var has = !!(dictBigInstall && dictBigInstall.text);
    var tone = has ? dictBigInstallTone() : '';
    var st = has ? dictBigInstall.state : '';
    var downloading = st === 'downloading';
    var paused = st === 'paused';
    return '<div class="apk-panel" id="dictBigPanel"' + (has ? '' : ' hidden') + '>'
      + '<div class="apk-bar' + tone + '" id="dictBigBar"><i id="dictBigFill" style="width:'
      + dictBigInstallPct() + '%"></i></div>'
      + '<div class="apk-line"><span class="apk-state' + tone + '" id="dictBigText">'
      + (has ? esc(dictBigInstall.text) : '') + '</span>'
      + '<button class="btn small soft" id="dictBigPause" data-act="dictbig-pause"'
      + (downloading ? '' : ' hidden') + '>暂停</button>'
      + '<button class="btn small primary" id="dictBigResume" data-act="dictbig-resume"'
      + (paused ? '' : ' hidden') + '>继续</button>'
      + '</div>'
      + '<div class="apk-tip" id="dictBigTip"' + (downloading || paused ? '' : ' hidden') + '>'
      + (paused ? '已暂停，已下载部分会保留，点「继续」可续传'
                : '下载期间请勿退出 App；建议连 Wi-Fi')
      + '</div></div>';
  }
  function paintDictBig() {
    var panel = $('#dictBigPanel');
    if (!panel || !dictBigInstall) return;
    var tone = dictBigInstallTone(), st = dictBigInstall.state;
    if (dictBigInstall.text) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
    var bar = $('#dictBigBar');
    if (bar) bar.className = 'apk-bar' + tone;
    var fill = $('#dictBigFill');
    if (fill) fill.style.width = dictBigInstallPct() + '%';
    var label = $('#dictBigText');
    if (label) { label.className = 'apk-state' + tone; label.textContent = dictBigInstall.text || ''; }
    var pause = $('#dictBigPause');
    if (pause) { if (st === 'downloading') pause.removeAttribute('hidden'); else pause.setAttribute('hidden', ''); }
    var resume = $('#dictBigResume');
    if (resume) { if (st === 'paused') resume.removeAttribute('hidden'); else resume.setAttribute('hidden', ''); }
    var tip = $('#dictBigTip');
    if (tip) {
      var show = st === 'downloading' || st === 'paused';
      if (show) tip.removeAttribute('hidden'); else tip.setAttribute('hidden', '');
      tip.textContent = st === 'paused' ? '已暂停，已下载部分会保留，点「继续」可续传'
        : '下载期间请勿退出 App；建议连 Wi-Fi';
    }
  }
  function setDictBigButtons(visible) {
    var el = document.querySelector('[data-act=dictbig-download]');
    if (!el) return;
    if (visible) el.removeAttribute('hidden'); else el.setAttribute('hidden', '');
  }
  function startDictBigDownload() {
    if (!dictBridge('dictBigInstall')) { notify('请在安装版 App 中操作'); return; }
    dictBigInstall = { state: 'downloading', pct: 0, text: '正在测速选源' };
    setDictBigButtons(false);
    paintDictBig();
    window.Android.dictBigInstall(DICT_BIG_PACK_URL, mirrorsJson(), DICT_BIG_PACK_SHA);
  }
  function pauseDictBigDownload() {
    if (dictBridge('dictBigPauseDownload')) window.Android.dictBigPauseDownload();
  }
  function resumeDictBigDownload() {
    if (dictBridge('dictBigResumeDownload')) window.Android.dictBigResumeDownload();
  }
  function deleteDictBig() {
    if (!dictBridge('dictBigDelete')) { notify('请在安装版 App 中操作'); return; }
    window.Android.dictBigDelete();
    dictBigState = null;
    dictBigInstall = null;
    dictBigShardWarm = {};
    dictMemo = {};
    userDictMemoClear();
    refreshDictBigState();
    renderDictSettings();
    notify('已删除大词库');
  }
  function dictUpdateAvailable() {
    return dictInstalled() && DICT_PACK_VERSION
      && verCmp(dictState.version, DICT_PACK_VERSION) < 0;
  }
  function dictBigUpdateAvailable() {
    return dictBigInstalled() && DICT_BIG_PACK_VERSION
      && verCmp(dictBigState.version, DICT_BIG_PACK_VERSION) < 0;
  }
  // 注意:__dictResult 已被联网词典(dictWord)占用,词典包下载回调另起 __dictPack* 一组。
  window.__dictPackProgress = function (done, total) {
    var d = +done || 0, t = +total || 0;
    var pct = t > 0 ? Math.min(99, Math.round(d / t * 100)) : 0;
    dictInstall = { state: 'downloading', pct: pct,
                    text: t > 0 ? '正在下载 ' + pct + '%' : '正在下载…' };
    paintDict();
  };
  window.__dictPackResult = function (state, text) {
    var name = String(state || '');
    var prev = dictInstall || {};
    dictInstall = { state: name, text: String(text || ''),
                    pct: name === 'ok' ? 100 : (prev.pct || 0) };
    if (name === 'ok') {
      refreshDictState();
      dictShardWarm = {};
      dictMemo = {};
      userDictMemoClear();
      notify('完整词典已安装');
      if (current === 'set-dict') {
        setTimeout(function () { if (current === 'set-dict') renderDictSettings(); }, 300);
      }
      return;
    }
    if (name === 'badhash' || name === 'fail') notify(dictInstall.text || '下载没成功');
    if (current === 'set-dict') { setDictButtons(true); paintDict(); }
  };
  window.__dictBigPackProgress = function (done, total) {
    var d = +done || 0, t = +total || 0;
    var pct = t > 0 ? Math.min(99, Math.round(d / t * 100)) : 0;
    dictBigInstall = { state: 'downloading', pct: pct,
                       text: t > 0 ? '正在下载 ' + pct + '%' : '正在下载…' };
    paintDictBig();
  };
  window.__dictBigPackResult = function (state, text) {
    var name = String(state || '');
    var prev = dictBigInstall || {};
    dictBigInstall = { state: name, text: String(text || ''),
                       pct: name === 'ok' ? 100 : (prev.pct || 0) };
    if (name === 'ok') {
      refreshDictBigState();
      dictBigShardWarm = {};
      dictMemo = {};
      userDictMemoClear();
      notify('大词库已安装');
      if (current === 'set-dict') {
        setTimeout(function () { if (current === 'set-dict') renderDictSettings(); }, 300);
      }
      return;
    }
    if (name === 'badhash' || name === 'fail') notify(dictBigInstall.text || '下载没成功');
    if (current === 'set-dict') { setDictBigButtons(true); paintDictBig(); }
  };

  function udPrefPanelHTML(d) {
    var id = String(d.id || '');
    var p = udPrefFor(id);
    return '<div class="ud-pref">'
      + (p.enOnly ? ''
        : '<label class="switch"><input type="checkbox" data-ud-pref="en" data-ud-id="'
          + esc(id) + '"' + (p.en ? ' checked' : '') + '><i></i>英文释义</label>')
      + '<label class="switch"><input type="checkbox" data-ud-pref="ex" data-ud-id="'
      + esc(id) + '"' + (p.ex ? ' checked' : '') + '><i></i>例句</label>'
      + '</div>';
  }
  function dpRowHTML(src, first) {
    var id = udSourceId(src), name, meta;
    if (id) {
      var d = userDictById(id) || {};
      var fmtName = String(d.format || '').toLowerCase() === 'mdx' ? 'MDX' : 'StarDict';
      name = d.name || d.id || '未命名';
      meta = fmtName + ' · ' + fmt(+d.entries || 0) + ' 词条';
    } else if (src === 'ecdict') {
      name = '完整英汉词典 ECDICT';
      meta = '已安装 · ' + dictEntriesText();
    } else if (src === 'ecdict_big') {
      name = 'ECDICT 大词库';
      meta = '已安装 · ' + dictBigEntriesText();
    } else {
      name = '内置基础词典';
      meta = fmt(DICT_BASE_COUNT) + ' 词 · 自带';
    }
    return '<div class="dp-row" data-src="' + esc(src) + '">'
      + '<div class="dp-main"><b>' + esc(name) + '</b>'
      + '<span class="dp-meta">' + esc(meta) + '</span></div>'
      + (first ? '<span class="badge">默认</span>' : '')
      + '<span class="dp-grip" role="button" aria-label="拖动排序">≡</span></div>';
  }
  function dictPriorityHTML() {
    var order = dictOrder();
    var h = '<div class="card"><div class="card-title">词典优先度</div><div class="dp-list">';
    for (var i = 0; i < order.length; i++) h += dpRowHTML(order[i], i === 0);
    h += '</div><div class="set-foot">拖动 ≡ 调整顺序；单词卡按顺序找第一本收录该词的词典。</div></div>';
    return h;
  }
  function userDictRowsHTML() {
    if (!userDicts.length) {
      return '<div class="about-row"><b>未导入</b>'
        + '<p>支持未加密的 MDX，或打包成 zip 的 StarDict。</p></div>';
    }
    var h = '';
    for (var i = 0; i < userDicts.length; i++) {
      var d = userDicts[i] || {};
      var id = String(d.id || '');
      var fmtName = String(d.format || '').toLowerCase() === 'mdx' ? 'MDX' : 'StarDict';
      h += '<div class="ud-dict"><div class="set-row"><div class="set-label">'
        + esc(d.name || d.id || '未命名')
        + '<div class="set-hint">' + fmtName + ' · ' + fmt(+d.entries || 0) + ' 词条</div></div>'
        + '<button class="btn small danger" data-act="ud-del" data-id="' + esc(id) + '">删除</button></div>'
        + udPrefPanelHTML(d)
        + '</div>';
    }
    return h;
  }
  function userDictCardHTML() {
    return '<div class="card"><div class="card-title dict-title"><span>我的词典</span>'
      + '<button class="btn small soft" data-act="ud-import">导入</button></div>'
      + userDictRowsHTML() + '</div>';
  }

  var dpDrag = null;
  function bindDictPrioDrag() {
    var list = document.querySelector('#view .dp-list');
    if (!list) return;
    list.addEventListener('touchstart', function (e) {
      var grip = e.target.closest ? e.target.closest('.dp-grip') : null;
      if (!grip || e.touches.length !== 1) return;
      var row = grip.closest('.dp-row');
      if (!row) return;
      dpDrag = { row: row, list: list, y0: e.touches[0].clientY, on: false };
      e.preventDefault();
    }, { passive: false });
    list.addEventListener('touchmove', function (e) {
      var d = dpDrag;
      if (!d || e.touches.length !== 1) return;
      var y = e.touches[0].clientY;
      if (!d.on) {
        if (Math.abs(y - d.y0) < 4) return;
        d.on = true;
        d.row.classList.add('dragging');
      }
      e.preventDefault();
      var rows = Array.prototype.slice.call(d.list.querySelectorAll('.dp-row'));
      var before = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r === d.row) continue;
        var rect = r.getBoundingClientRect();
        if (y < rect.top + rect.height / 2) { before = r; break; }
      }
      d.list.insertBefore(d.row, before);
      d.row.style.transform = '';
      var rr = d.row.getBoundingClientRect();
      d.row.style.transform = 'translateY('
        + (y - (rr.top + rr.height / 2)) + 'px)';
    }, { passive: false });
    function drop() {
      var d = dpDrag;
      dpDrag = null;
      if (!d) return;
      d.row.style.transform = '';
      d.row.classList.remove('dragging');
      if (!d.on) return;
      var rows = Array.prototype.slice.call(d.list.querySelectorAll('.dp-row'));
      var order = [];
      for (var i = 0; i < rows.length; i++) order.push(String(rows[i].dataset.src || ''));
      order = order.filter(Boolean);
      S.settings.dict_order = order;
      saveNow();
      userDictMemoClear();
      renderDictSettings();
    }
    list.addEventListener('touchend', drop);
    list.addEventListener('touchcancel', function () {
      var d = dpDrag;
      dpDrag = null;
      if (d) {
        d.row.style.transform = '';
        d.row.classList.remove('dragging');
      }
      renderDictSettings();
    });
  }

  function renderDictSettings() {
    current = 'set-dict';
    activeTab('me');
    setTop('词典与数据', { back: true });
    if (!warmingPages) {
      refreshDictState();
      refreshDictBigState();
      refreshUserDict();
    }
    var installed = dictInstalled();
    var bigInstalled = dictBigInstalled();
    var ver = (installed && dictState.version) ? String(dictState.version) : DICT_PACK_VERSION;
    var bigVer = (bigInstalled && dictBigState.version) ? String(dictBigState.version) : DICT_BIG_PACK_VERSION;
    var html = dictPriorityHTML() + userDictCardHTML()
      + '<div class="card"><div class="card-title">内置基础词典</div>'
      + '<div class="about-row"><b>' + fmt(DICT_BASE_COUNT) + ' 词 · 自带</b>'
      + '<p>难度标注和词频基于这本，不能删除。</p></div></div>';
    html += '<div class="card"><div class="card-title">完整英汉词典 ECDICT</div>';
    if (!installed) {
      html += '<div class="about-row"><b>未安装 · v' + esc(DICT_PACK_VERSION) + '</b><p>'
        + esc(dictEntriesText()) + ' · ' + esc(dictSizeText()) + '；中文义项一行一条</p></div>'
        + '<button class="btn primary block" data-act="dict-download">下载完整词典</button>';
    } else {
      html += '<div class="about-row"><b>已安装 · v' + esc(ver) + '</b><p>'
        + esc(dictEntriesText()) + '</p></div>';
      if (dictUpdateAvailable()) {
        html += '<div class="about-row"><b>有新版本 v' + esc(DICT_PACK_VERSION) + '</b>'
          + '<p>中文义项改为一行一条，查找更清楚。</p></div>'
          + '<button class="btn primary block" data-act="dict-download">更新词典</button>';
      }
      html += '<div class="set-row"><div class="set-label">词典文件</div>'
        + '<button class="btn small danger" data-act="dict-del">删除</button></div>';
    }
    html += dictPanelHTML() + '</div>'
      + '<div class="set-foot">ECDICT（MIT）· Wiktionary（CC BY-SA）；难度标注不受影响。建议 Wi-Fi。</div>';
    html += '<div class="card"><div class="card-title">ECDICT 大词库 <span class="tiny muted">可选</span></div>';
    if (!bigInstalled) {
      html += '<div class="about-row"><b>未安装 · v' + esc(DICT_BIG_PACK_VERSION) + '</b><p>'
        + esc(dictBigEntriesText()) + ' · ' + esc(dictBigSizeText())
        + '；含短语、专名和网络释义</p></div>'
        + '<button class="btn primary block" data-act="dictbig-download">下载大词库</button>';
    } else {
      html += '<div class="about-row"><b>已安装 · v' + esc(bigVer) + '</b><p>'
        + esc(dictBigEntriesText()) + '</p></div>';
      if (dictBigUpdateAvailable()) {
        html += '<div class="about-row"><b>有新版本 v' + esc(DICT_BIG_PACK_VERSION) + '</b></div>'
          + '<button class="btn primary block" data-act="dictbig-download">更新大词库</button>';
      }
      html += '<div class="set-row"><div class="set-label">词典文件</div>'
        + '<button class="btn small danger" data-act="dictbig-del">删除</button></div>';
    }
    html += dictBigPanelHTML() + '</div>'
      + '<div class="set-foot">大词库收录 340 万条，主要补收短语、专名和生僻词；ECDICT（MIT）· Wiktionary（CC BY-SA）。</div>';
    $('#view').innerHTML = html;
    bindDictPrioDrag();
  }
  function speakDemo() {
    if (!TTS_ON) return;
    if (!window.Android || typeof window.Android.ttsSayWord !== 'function') return;
    if (typeof window.Android.ttsStatus === 'function'
        && String(window.Android.ttsStatus() || '') !== 'ok') { notify('语音引擎还没准备好'); return; }
    applyVoiceSettings();
    window.Android.ttsSayWord('This is how it sounds.');
  }

  function renderAppearance() {
    current = 'set-appearance';
    activeTab('me');
    setTop('外观设置', { back: true });
    var goal = +S.settings.goal_words || 150;
    var font = nearestOf(S.settings.font_size, FONT_SIZES, 19);
    var lh = nearestOf(S.settings.line_height, LINE_HEIGHTS, 1.78);
    var ff = S.settings.reader_font === 'sans' ? 'sans' : 'serif';
    var theme = S.settings.theme || 'auto';
    var pill = !!+S.settings.cont_pill;
    function seg(attr, cur, opts) {
      return '<div class="seg">' + opts.map(function (o) {
        return '<button class="' + (String(o[0]) === String(cur) ? 'on' : '')
          + '" data-' + attr + '="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</div>';
    }
    $('#view').innerHTML = '<div class="card"><div class="card-title">阅读</div>'
      + '<div class="set-row"><div class="set-label">正文字号</div>'
      + seg('fset', font, FONT_SIZES.map(function (v) { return [v, v]; })) + '</div>'
      + '<div class="set-row"><div class="set-label">行距</div>'
      + seg('lhset', lh, LINE_HEIGHTS.map(function (v) {
        return [v, v === 2 ? '2.0' : String(v)];
      })) + '</div>'
      + '<div class="set-row"><div class="set-label">字体</div>'
      + seg('ffset', ff, [['serif', '衬线'], ['sans', '无衬线']]) + '</div>'
      + setRow('每日目标', stepper('goal', fmt(goal) + ' 词'), '')
      + '<div class="set-row"><div class="set-label">接着读浮条<div class="set-hint">'
      + '可上下拖</div></div>'
      + '<label class="switch"><input type="checkbox" id="contPillSw"' + (pill ? ' checked' : '')
      + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">外观</div>'
      + '<div class="seg">' + [['auto', '跟随'], ['light', '浅色'], ['dark', '深色'], ['eye', '护眼']].map(function (x) {
        return '<button class="' + (theme === x[0] ? 'on' : '') + '" data-theme="' + x[0] + '">' + x[1] + '</button>';
      }).join('') + '</div></div></div>';
    var csw = $('#contPillSw');
    if (csw) csw.addEventListener('change', function () {
      S.settings.cont_pill = csw.checked ? 1 : 0;
      saveNow();
      contPill.open = null;
      renderContPill();
    });
  }

  function renderDataSettings() {    current = 'set-data';
    activeTab('me');
    setTop('数据与 API Key', { back: true });
    var provider = transProvider();
    var transHint = provider === 'deepseek'
      ? (aiKey() ? '更顺,但每次翻译会消耗 DeepSeek 额度。'
        : 'DeepSeek 还没设置 Key,翻译前会先让你填。')
      : '免费、不用 Key；偏直译。';
    $('#view').innerHTML = '<div class="card"><div class="card-title">翻译</div>'
      + '<div class="seg">'
      + '<button class="' + (provider === 'bing' ? 'on' : '')
      + '" data-trans-provider="bing">Bing 翻译（免费）</button>'
      + '<button class="' + (provider === 'deepseek' ? 'on' : '')
      + '" data-trans-provider="deepseek">DeepSeek</button></div>'
      + '<div class="set-hint">' + transHint + '</div></div>'
      + '<div class="card"><div class="card-title">AI</div>'
      + '<div class="set-row"><div class="set-label">AI API Key（OpenAI 兼容）<div class="set-hint">'
      + (aiKey() ? '已保存 ' + esc(maskedKey()) + ' · 只存在本机' : '未设置')
      + '</div></div><button class="btn small' + (aiKey() ? '' : ' soft') + '" data-act="ai-key">'
      + (aiKey() ? '更换' : '设置') + '</button></div>'
      + '<div class="set-row"><div class="set-label">接口 Base URL<div class="set-hint">'
      + esc(aiBaseUrl()) + '</div></div>'
      + '<button class="btn small soft" data-act="ai-endpoint">修改</button></div>'
      + '<div class="set-row"><div class="set-label">模型<div class="set-hint">'
      + esc(aiModel()) + '</div></div>'
      + '<button class="btn small soft" data-act="ai-model">修改</button></div>'
      + '<div class="set-hint">DeepSeek 之外的模型只要是 OpenAI 兼容接口，填 Base URL 和模型名就能用。</div>'
      + '</div>'
      + arSettingsHTML()
      + mmSettingsHTML()
      + '<div class="card"><div class="card-title">存档</div>'
      + '<div class="set-row"><div class="set-label">导入桌面存档<div class="set-hint">从桌面版 ldleRead.json 导入</div></div>'
      + '<button class="btn small" data-act="import">选择文件</button></div>'
      + '<div class="set-row"><div class="set-label">导出存档<div class="set-hint">进度、生词、设置；不含导入的书</div></div>'
      + '<button class="btn small" data-act="export">导出</button></div>'
      + '<div class="set-row"><div class="set-label">清空进度<div class="set-hint">只删本机的阅读记录,不能撤销</div></div>'
      + '<button class="btn small danger" data-act="reset">清空</button></div>'
      + '<input type="file" id="importFile" accept=".json,application/json" hidden></div>';
    var mmSw = $('#mmCardBtnSw');
    if (mmSw) mmSw.addEventListener('change', function () {
      S.settings.mm_card_btn = mmSw.checked ? 1 : 0;
      saveNow();
    });
  }

  function updateFreqSel() {
    var cur = String(S.settings.update_freq || 'launch');
    var opts = [['launch', '登录时'], ['3', '三天'], ['7', '七天'], ['never', '永不']];
    return '<select id="updateFreq" class="freq-sel">' + opts.map(function (o) {
      return '<option value="' + o[0] + '"' + (cur === o[0] ? ' selected' : '')
        + '>' + o[1] + '</option>';
    }).join('') + '</select>';
  }

  function fmtBytes(n) {
    if (!n) return '';
    if (n >= 1048576) return (n / 1048576).toFixed(2) + ' MB';
    if (n >= 1024) return (n / 1024).toFixed(1) + ' KB';
    return n + ' B';
  }

  function updateHash() {
    return latestRel && latestRel.sha
      ? String(latestRel.sha).replace(/^sha256:/i, '') : '';
  }

  // 镜像源：内置一份兜底，用户可以同步远端维护的清单。
  function renderMirrorSettings() {
    current = 'set-mirror';
    activeTab('me');
    setTop('下载镜像源', { back: true });
    var synced = S.mirrors && S.mirrors.list && S.mirrors.list.length;
    var updated = (S.mirrors && S.mirrors.updated) || '';
    var rows = '';
    for (var i = 0; i < GH_MIRRORS.length; i++) {
      rows += '<div class="mirror-row"><span class="mirror-name">'
        + esc(GH_MIRRORS[i].name) + '</span>'
        + '<span class="muted">#' + (i + 1) + '</span></div>';
    }
    $('#view').innerHTML = '<div class="card"><div class="card-title">当前清单</div>'
      + setRow('来源', '<span class="chip">' + (synced ? '同步源' : '内置')
        + '</span>', updated ? '更新于 ' + esc(updated) : '还没同步过远端清单')
      + setRow('可用源', '<span class="chip">' + GH_MIRRORS.length + ' 个</span>', '')
      + '<div class="set-row"><div class="set-label">同步远端清单</div>'
      + '<button class="btn small primary" data-act="mirror-sync">同步</button></div>'
      + '<div class="apk-state" id="mirrorSyncLine" hidden></div>'
      + (synced ? '<button class="btn soft block" data-act="mirror-reset">恢复默认清单</button>' : '')
      + '</div>'
      + '<div class="card"><div class="card-title">清单明细</div>'
      + '<div class="mirror-list">' + rows + '</div>'
      + '<div class="set-hint" style="margin-top:8px">顺序与速度无关。</div>'
      + '</div>';
    paintMirrorSync();
  }

  // 更新通道两选开关:只动字和边框,不铺底色。
  function channelSegHTML() {
    var beta = updateChannel() === 'beta';
    return '<div class="ch-seg">'
      + '<button class="ch-opt' + (beta ? '' : ' on') + '" data-act="up-ch-stable"'
      + (beta ? '' : ' aria-current="true"') + '>正式版</button>'
      + '<button class="ch-opt' + (beta ? ' on' : '') + '" data-act="up-ch-beta"'
      + (beta ? ' aria-current="true"' : '') + '>测试版</button>'
      + '</div>';
  }

  function setUpdateChannel(ch) {
    ch = ch === 'beta' ? 'beta' : 'stable';
    if (ch === updateChannel()) return;
    S.settings.update_channel = ch;
    // 换通道就不认旧缓存:正式版的包不能拿来当测试版下载,反之亦然。
    latestRel = null;
    saveNow();
    if (current === 'set-update') renderUpdate();
  }

  // 页面重开时问原生:有没有校验好、等着装的包。有就让「安装」按钮直接可用,
  // 但不主动弹面板(只有刚下载完校验通过那一刻才弹)。
  function syncApkReady() {
    if (!window.Android || typeof window.Android.apkReady !== 'function') return;
    var st = apkState && apkState.state;
    if (st === 'downloading' || st === 'paused' || st === 'installing') return;
    var name = '';
    try { name = window.Android.apkReady(); } catch (e) { name = ''; }
    if (name) apkState = { state: 'ok', text: '安装包已下载并校验通过', pct: 100 };
  }

  function renderUpdate() {
    current = 'set-update';
    activeTab('me');
    setTop('软件更新与发布地址', { back: true });
    if (!warmingPages) syncApkReady();
    var rel = latestRel;
    var beta = updateChannel() === 'beta';
    var newVer = !!rel && verCmp(rel.version, APP_VERSION) > 0;
    var oldVer = !!rel && verCmp(rel.version, APP_VERSION) < 0;
    var hash = updateHash();
    var verify;
    if (rel && rel.url) {
      verify = '<div class="hash-box"><div class="hash-line"><b>'
        + esc('IdleRead-' + rel.version + '.apk') + '</b>'
        + (rel.size ? '<span class="muted"> · ' + esc(fmtBytes(rel.size)) + '</span>' : '')
        + '</div>'
        + (hash ? '<div class="hash-line mono">' + esc(hash) + '</div>'
          + '<button class="btn small soft" data-act="update-copy-hash">复制哈希</button>'
          : '<div class="hash-line muted">未获取到 SHA-256，可到发布页核对</div>')
        + '</div>';
    } else {
      verify = '<div class="set-hint">先检查新版本</div>';
    }
    // 远端清单比本地新（或正在更新/更新失败）时，顶部给一条提示，别让用户守着旧源。
    var staleShow = mirrorCheck.state === 'stale'
      || (mirrorSync && (mirrorSync.state === 'busy' || mirrorSync.state === 'fail'));
    var staleBar = staleShow
      ? '<div class="card"><div class="set-row"><div class="set-label">下载源提示'
        + '<div class="set-hint">当前下载源已过期，请点击更新</div></div>'
        + '<button class="btn small primary" data-act="mirror-refresh">更新</button></div>'
        + '<div class="set-hint" id="mirrorSyncLine" hidden></div></div>'
      : '';
    $('#view').innerHTML = staleBar + '<div class="card"><div class="card-title">版本</div>'
      + setRow('当前版本', '<span class="chip">' + esc(APP_VERSION)
        + ' (' + APP_CODE + ')</span>', '')
      + setRow('更新通道', channelSegHTML(), beta ? '只提示正式版更新' : '')
      + (beta ? '<div class="set-hint ch-note warn" id="chBetaNote">'
        + '测试版本可能存在问题，非开发人员不建议使用。</div>' : '')
      + (newVer ? setRow('最新版本', '<span class="chip">v' + esc(rel.version) + '</span>'
        + (rel.pre ? '<span class="ch-badge">测试版</span>'
          : (beta ? '<span class="ch-badge">正式版</span>' : '')), '') : '')
      + (oldVer ? '<div class="apk-state warn" id="chNoDown">远程版本 v' + esc(rel.version)
        + ' 低于当前版本，不提供降级</div>' : '')
      + '<div class="set-row"><div class="set-label">检查新版本</div>'
      + '<div class="up-check">'
      + (beta ? '' : updateFreqSel())
      + '<button class="btn small' + (newVer ? ' soft' : '') + '" data-act="update-check">'
      + (upBusy ? '检查中…' : (newVer ? '再查一次' : '检查')) + '</button></div></div>'
      + '</div>'
      + '<div class="card"><div class="card-title">安装包</div>'
      + setRow('下载', '<button class="btn small" data-act="update-download"'
        + (oldVer ? ' disabled' : '') + '>下载</button>',
        oldVer ? '远程版本更低，不提供降级' : '')
      + setRow('镜像源', '<button class="btn small soft" data-act="go-mirror">管理</button>',
        GH_MIRRORS.length + ' 个候选')
      + '<div class="set-label" style="margin-top:10px">文件校验</div>'
      + verify
      + apkStateHTML()
      + '</div>'
      + '<div class="card"><div class="card-title">发布地址</div>'
      + setRow('项目主页', '<button class="btn small" data-act="update-home">打开</button>',
        'github.com/lixiuyuanan/IdleRead')
      + setRow('发布页', '<button class="btn small" data-act="update-release">打开</button>',
        'github.com/lixiuyuanan/IdleRead/releases')
      + '</div>'
      + '<div class="set-foot">闲读 · 手机版 ' + esc(APP_VERSION) + '</div>';
    paintMirrorSync();
    // 等转场落位后再查远端清单,别让回调在推入动画中途整页重画。
    if (!warmingPages) setTimeout(function () {
      if (current === 'set-update') checkMirrorsStale(false);
    }, 420);
  }

  function renderUpdateIfHere() {
    if (current !== 'set-update') return;
    if (viewTransiting()) {
      setTimeout(renderUpdateIfHere, 150);
      return;
    }
    renderUpdate();
  }

  function renderAbout() {
    current = 'set-about';
    activeTab('me');
    setTop('关于(必读)', { back: true });
    $('#view').innerHTML = '<div class="card about"><div class="card-title">使用方法</div>'
      + aboutRow('阅读', '顶部难度条可以左右拖动,点书架或某一等级进入。书架和导入的书可以折叠,点书名展开章节;点右边的「删除 / 移除」整理书架,内置书移除后还能在「＋」→「管理图书」里恢复。右上角「＋」可以导书。点正文里的词查义,会自动进生词本;读完点文末「我读完了」,本篇词汇会进「读过池」,并更新词的出现次数。')
      + aboutRow('导入图书', '支持 TXT 和 EPUB。EPUB 按书里的目录和 spine 分章,有 DRM 保护的书不能导入。TXT 会自动认「第几章 / Chapter N」这类标题;没有章节标记的长文按篇幅分。右上角「＋」里的「复制导入规则（必看！）」可以把这些规则复制给 AI,让它直接生成能导入的 TXT。')
      + aboutRow('AI', '翻译默认用免费的 Bing 翻译;想更顺可以在「我的 → 设置 → 数据与 API Key」里切到 DeepSeek,并填一次 Key。阅读页右上角「AI」按今天背的单词生成一篇适合读的英语文章;有缺译文时右上角会变成「AI 译」。生成结果只存本机,不用 AI 时完全离线。')
      + aboutRow('生词本', '按阶段、到期日和出现次数查看;可以搜索单词或释义,也可以按阶段筛选。点一行改熟练度或去复习。')
      + aboutRow('背单词', '卡片上方显示单词和音标,轻触卡片任意处查看翻译和例句;例句里的单词可以直接点开单词卡。看完翻译后选择「会 / 模糊 / 不会」,进度条在「会」按钮里。复习量、选词顺序和待复习数量都在复习首页调整;当天标过不会的词会直接回到当天待复习。')
      + aboutRow('复习进度与间隔', '进度上限 100%:点「会」+35%;「模糊」在 50% 以下 +20%,到 50% 封顶,超过 50% 时 -10%;点「不会」回到 20%。新词首次直接点「会」排 3 天后,连续直接会依次排 7 / 30 / 60 天(60 天封顶);新词当天点过不会,学完后排在第二天;复习时点不会并学完后排 3 天,之后再按 3 / 7 / 30 / 60 递进;点过模糊的复习间隔按 0.6 倍提前。')
      + aboutRow('语境复习', '输入一个词,挑出全书里的 15 条原句。句子按 i+1 排序,生词越少越靠前;点「随机切换」换一批。开「挖空自测」先遮住答案,点句子显示。')
      + aboutRow('历史与 AI 文章', '历史最多留最近 200 篇,可以一键清空。AI 生成的文章都在「我的 → AI 阅读历史」,可以正常点词、朗读和复习。阅读页右上角的星标仍可收藏当前文章。')
      + aboutRow('统计与设置', '统计看今天读了多少词、达标天数、近 7 天和累计词量。设置分七页:外观设置、语音朗读、词典与数据、数据与 API Key、软件更新与发布地址、下载镜像源、关于。')
      + '</div>'
      + '<div class="card about"><div class="card-title">数据与隐私</div>'
      + '<p>阅读记录、生词、收藏、历史、导入的书和设置只保存在这台手机上,不登录、不上传、没有统计埋点。</p>'
      + '<p>只有你主动点「AI 译」「生成文章」或「测试连接」时才会联网:选免费翻译时,英文段落发给 cn.bing.com;选 DeepSeek 时,英文段落和 API Key 发给 api.deepseek.com。除了自动检查更新,不点就不联网。</p>'
      + '<p>自动检查更新开启时,启动后会访问 GitHub 的发布信息,只取版本号和哈希,不上传任何本地数据;在「软件更新与发布地址」里选「永不」后,完全不自动联网。</p>'
      + '<p>AI Key 单独保存,不写进导出的存档。换手机或重装前,建议先用「导出存档」留一份进度;导入的书请保留原文件。</p></div>'
      + '<div class="card about"><div class="card-title">版权与使用声明</div>'
      + '<p>自带文章仅供学习与功能演示,版权归原作者和出版方所有。</p>'
      + '<p>请只阅读你合法拥有或有权阅读的文本;请勿传播盗版或未授权内容。</p>'
      + '<p>本工具是个人自用软件,不提供内容分发,不用于商业用途。</p>'
      + '<p>若权利人认为某些内容不宜收录,删除对应文件或卸载应用即可。</p></div>'
      + '<div class="set-foot">闲读 · 手机版 ' + APP_VERSION + '</div>';
  }
  function setRow(label, right, hint) {
    return '<div class="set-row"><div class="set-label">' + esc(label)
      + (hint ? '<div class="set-hint">' + esc(hint) + '</div>' : '') + '</div>'
      + right + '</div>';
  }
  function stepper(kind, text) {
    return '<div class="stepper">'
      + '<button data-act="' + kind + '-dec">−</button><span>' + esc(text) + '</span>'
      + '<button data-act="' + kind + '-inc">+</button></div>';
  }
  function aboutRow(title, text) {
    return '<div class="about-row"><b>' + esc(title) + '</b><p>' + esc(text) + '</p></div>';
  }

