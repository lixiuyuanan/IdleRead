  /* ---------------- SRS ---------------- */
  function stabOf(rec) {
    var v = parseFloat(rec && rec.stab);
    if (!isFinite(v) || v <= 0) v = 1;
    return clamp(v, 0.5, 365);
  }
  function interval(stab) {
    if (stab < 1) return 0;
    return Math.max(1, Math.round(stab));
  }
  function dueOf(rec, fallback) {
    var last = parseDay((rec && (rec.last || rec.first || rec.due)) || fallback, new Date());
    return addDays(last, interval(stabOf(rec)));
  }
  function ensureSrs(rec, day) {
    day = day || new Date();
    if (!rec.stab) rec.stab = 1;
    if (!rec.last) rec.last = String(rec.first || isoDate(day)).slice(0, 10);
    if (rec.chk === undefined) rec.chk = (+rec.n || 0) >= 1 ? 1 : 0;
    if (rec.pass === undefined) rec.pass = 0;
    rec.due = isoDate(dueOf(rec, day));
    return rec;
  }
  function onCheck(rec) {
    var day = new Date();
    ensureSrs(rec, day);
    rec.stab = Math.round(Math.max(0.5, stabOf(rec) * 0.6) * 1000) / 1000;
    rec.last = isoDate(day);
    rec.chk = (+rec.chk || 0) + 1;
    rec.pass = 0;
    rec.due = isoDate(dueOf(rec, day));
    return rec;
  }
  function onPass(rec) {
    var day = new Date();
    ensureSrs(rec, day);
    rec.stab = Math.round(Math.min(365, Math.max(1, stabOf(rec)) * 1.8) * 1000) / 1000;
    rec.last = isoDate(day);
    rec.pass = (+rec.pass || 0) + 1;
    rec.due = isoDate(dueOf(rec, day));
    return rec;
  }
  function dueLabel(rec, todayMs) {
    if (!rec) return '—';
    var st = +rec.st || 0;
    if (st === IGNORED || st === WELLKNOWN) return '—';
    // 两边都归到当天零点再比;直接拿 due 的零点减“现在”会少算一天。
    var t0 = todayMs;
    if (t0 === undefined) t0 = parseDay(todayKey(), new Date(0)).getTime();
    var n = Math.round((parseDay(rec.due, new Date(t0)).getTime() - t0) / 86400000);
    if (n === 0) return '今天到期';
    if (n < 0) return '逾期 ' + (-n) + ' 天';
    return n + ' 天后';
  }

  /* ---------------- 存档 ---------------- */
  function freshSettings() {
    var s = {};
    for (var k in DEFAULT_SETTINGS) {
      var v = DEFAULT_SETTINGS[k];
      s[k] = Array.isArray(v) ? v.slice()
        : (v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v);
    }
    return s;
  }
  function defaultState() {
    return {
      version: 4, settings: freshSettings(), articles: {}, days: {}, words: {},
      read_words: {}, total_words: 0, last_stem: null, hidden_books: {},
      favorites: { folders: [{ id: DEFAULT_FAV.id, name: DEFAULT_FAV.name }], map: {} },
      readPos: {},
      marks: [],
      history: [],
      mirrors: null      // 同步源镜像清单；null 表示用内置那份
    };
  }
  /* 把 JSON 解析出来的普通对象换成无原型对象。
     普通对象的原型链上有 constructor / toString / valueOf 这些名字,词典里
     恰好有 constructor 这个词:直接 words['constructor'] 会拿到
     Object.prototype.constructor,界面上就渲染成
     「function Object() { [native code] }」,释义还会显示「词典未收录」。
     去掉原型之后,任何 x[k] 都不可能再命中内置成员。 */
  function bare(o) {
    if (!o || typeof o !== 'object') return Object.create(null);
    var n = Object.create(null), k;
    for (k in o) {
      if (Object.prototype.hasOwnProperty.call(o, k)) n[k] = o[k];
    }
    return n;
  }
  function loadState() {
    var base = defaultState();
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return base;
      var obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        if (obj.settings) for (var k in base.settings) {
          if (obj.settings[k] !== undefined) base.settings[k] = obj.settings[k];
        }
        ['articles', 'days', 'words', 'read_words', 'readPos'].forEach(function (k) {
          if (obj[k] && typeof obj[k] === 'object') base[k] = obj[k];
        });
        base.total_words = +obj.total_words || 0;
        base.last_stem = obj.last_stem || null;
        if (obj.hidden_books && typeof obj.hidden_books === 'object') base.hidden_books = obj.hidden_books;
        if (obj.favorites && typeof obj.favorites === 'object') base.favorites = obj.favorites;
        if (Array.isArray(obj.marks)) base.marks = obj.marks;
        if (Array.isArray(obj.history)) base.history = obj.history;
        if (obj.mirrors && typeof obj.mirrors === 'object'
            && Array.isArray(obj.mirrors.list)) base.mirrors = obj.mirrors;
      }
    } catch (e) { /* 存档坏了就当新档,不弹窗挡人 */ }
    return base;
  }
  function normalizeState() {
    var st = S.settings;
    st.font_size = nearestOf(st.font_size, FONT_SIZES, 19);
    st.line_height = nearestOf(st.line_height, LINE_HEIGHTS, 1.78);
    st.reader_font = st.reader_font === 'sans' ? 'sans' : 'serif';
    st.goal_words = clamp(Math.round(+st.goal_words || 150), 25, 1000);
    st.review_limit = clamp(Math.round(+st.review_limit || 30), 5, 500);
    if (st.review_order !== 'new' && st.review_order !== 'random') st.review_order = 'due';
    if (st.theme !== 'light' && st.theme !== 'dark' && st.theme !== 'eye') st.theme = 'auto';
    if (!TAG_MODES[st.known_mode]) st.known_mode = 'zk';
    if (!Array.isArray(st.recent)) st.recent = [];
    if (!S.words || typeof S.words !== 'object') S.words = {};
    if (!S.articles || typeof S.articles !== 'object') S.articles = {};
    if (!S.days || typeof S.days !== 'object') S.days = {};
    if (!S.read_words || typeof S.read_words !== 'object') S.read_words = {};
    if (!S.readPos || typeof S.readPos !== 'object') S.readPos = {};
    if (!S.hidden_books || typeof S.hidden_books !== 'object') S.hidden_books = {};
    // 这几张表都用「词/文章名」当键,得挡掉原型链上的 constructor 之类。
    S.words = bare(S.words);
    S.articles = bare(S.articles);
    S.days = bare(S.days);
    S.read_words = bare(S.read_words);
    S.readPos = bare(S.readPos);
    S.hidden_books = bare(S.hidden_books);
    delete S.deleted_books;
    delete S.deleted_articles;
    var fav = S.favorites;
    if (!fav || typeof fav !== 'object') fav = S.favorites = {};
    if (!Array.isArray(fav.folders)) fav.folders = [];
    fav.folders = fav.folders.filter(function (f) { return f && f.id; });
    if (!fav.folders.length) fav.folders.push({ id: DEFAULT_FAV.id, name: DEFAULT_FAV.name });
    if (!fav.map || typeof fav.map !== 'object') fav.map = {};
    var ids = {};
    fav.folders.forEach(function (f) { ids[f.id] = 1; });
    Object.keys(fav.map).forEach(function (s) {
      if (!ids[fav.map[s]]) fav.map[s] = fav.folders[0].id;
    });
    if (!Array.isArray(S.history)) S.history = [];
    S.history = S.history.filter(function (x) { return x && typeof x.s === 'string'; })
      .slice(0, HISTORY_MAX);
    normalizeMarks();
    normalizeAiReadSettings();
  }
  // AI 阅读文章相关设置:缺省补默认值,写坏的值回落到默认,不丢用户已填的 Base URL / 模型。
  function normalizeAiReadSettings() {
    var st = S.settings;
    if (typeof st.ai_base_url !== 'string' || !st.ai_base_url.trim()) st.ai_base_url = AI_BASE_DEFAULT;
    else st.ai_base_url = st.ai_base_url.trim();
    if (typeof st.ai_model !== 'string' || !st.ai_model.trim()) st.ai_model = AI_MODEL;
    else st.ai_model = st.ai_model.trim();
    if (['balanced', 'vocab', 'challenge', 'easy', 'deep'].indexOf(st.ai_read_strategy) < 0) {
      st.ai_read_strategy = 'balanced';
    }
    if (['auto', 'short', 'medium', 'long'].indexOf(st.ai_read_len) < 0) st.ai_read_len = 'auto';
    if (['easy', 'moderate', 'challenge'].indexOf(st.ai_read_difficulty) < 0) {
      st.ai_read_difficulty = 'moderate';
    }
    if (['low', 'standard', 'high'].indexOf(st.ai_read_density) < 0) st.ai_read_density = 'standard';
    if (typeof st.ai_read_type !== 'string' || !st.ai_read_type.trim()) st.ai_read_type = 'auto';
    st.ai_read_mark = +st.ai_read_mark === 0 ? 0 : 1;
  }
  // 划线记录:文章 stem + 段落号 + 句范围 + 段内字符偏移;旧存档没这个字段就是空。
  function normalizeMarks() {
    if (!Array.isArray(S.marks)) S.marks = [];
    S.marks = S.marks.filter(function (m) {
      return !!(m && typeof m.i === 'string' && typeof m.s === 'string'
        && +m.p >= 0 && Array.isArray(m.r) && m.r.length);
    }).map(function (m) {
      var rs = [];
      for (var i = 0; i < m.r.length; i++) {
        var a = +m.r[i][0] || 0, b = +m.r[i][1] || 0;
        if (b > a) rs.push([a, b]);
      }
      m.r = rs;
      m.p = +m.p;
      m.a = +m.a || 0;
      m.b = +m.b || 0;
      m.n = typeof m.n === 'string' ? m.n.slice(0, 800) : '';
      m.t = +m.t || 0;
      return m;
    });
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 180);
  }
  function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* 满了也只丢本次 */ }
    if (booted) scheduleTabBadge();
  }
  function dropCaches() {
    knownCache.clear();
    hiCache.clear();
    hintCache.clear();
    cachesRev++;
  }

  /* ---------------- 收藏 / 历史 ---------------- */
  function favFolders() { return S.favorites.folders; }
  function favFolderName(id) {
    var list = favFolders();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i].name;
    return '';
  }
  function favFolderOf(stem) { return S.favorites.map[stem] || ''; }
  function isFav(stem) { return !!favFolderOf(stem); }
  function favCount() {
    return Object.keys(S.favorites.map).filter(function (s) { return !!A_MAP[s]; }).length;
  }
  function ensureDefaultFolder() {
    if (!favFolders().length) favFolders().push({ id: DEFAULT_FAV.id, name: DEFAULT_FAV.name });
    return favFolders()[0].id;
  }
  function toggleFav(stem) {
    var art = A_MAP[stem];
    if (!art) return;
    if (isFav(stem)) {
      delete S.favorites.map[stem];
      notify('已取消收藏');
    } else {
      var id = ensureDefaultFolder();
      S.favorites.map[stem] = id;
      notify('已收藏到「' + favFolderName(id) + '」');
    }
    saveNow();
  }

  function recordHistory(stem) {
    var list = (S.history || []).filter(function (x) { return x && x.s !== stem; });
    list.unshift({ s: stem, at: Date.now() });
    S.history = list.slice(0, HISTORY_MAX);
  }
  function timeLabel(ts) {
    var d = new Date(+ts || 0);
    if (!isFinite(d.getTime()) || !+ts) return '';
    var t = (d.getHours() < 10 ? '0' : '') + d.getHours() + ':'
      + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    var key = isoDate(d);
    if (key === todayKey()) return '今天 ' + t;
    if (key === isoDate(addDays(new Date(), -1))) return '昨天 ' + t;
    return (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }

  /* ---------------- 本地书库(IndexedDB) ---------------- */
  function idbOpen() {
    if (idbPromise) return idbPromise;
    idbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('这台设备不支持本地书库')); return; }
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('ai')) db.createObjectStore('ai', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('sc')) db.createObjectStore('sc', { keyPath: 'k' });
        if (!db.objectStoreNames.contains('genlogs')) db.createObjectStore('genlogs', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('genmem')) db.createObjectStore('genmem', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('gencache')) db.createObjectStore('gencache', { keyPath: 'k' });
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('本地书库打不开')); };
    });
    return idbPromise;
  }
  function idbTx(store, mode, fn) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(store, mode);
        var os = tx.objectStore(store);
        var out;
        try { out = fn(os); } catch (e) { reject(e); return; }
        tx.oncomplete = function () { resolve(out && out.result !== undefined ? out.result : out); };
        tx.onerror = function () { reject(tx.error || new Error('本地书库写入失败')); };
        tx.onabort = function () { reject(tx.error || new Error('本地书库操作取消')); };
      });
    });
  }
  function idbPut(store, val) {
    return idbTx(store, 'readwrite', function (os) { return os.put(val); });
  }
  function idbDel(store, key) {
    return idbTx(store, 'readwrite', function (os) { return os.delete(key); });
  }
  function idbAll(store) {
    return idbTx(store, 'readonly', function (os) { return os.getAll(); });
  }

  function loadExtras() {
    return Promise.all([idbAll('books'), idbAll('ai')]).then(function (res) {
      BOOKS = (res[0] || []).filter(function (b) {
        return b && b.id && b.chapters && b.chapters.length;
      });
      BOOKS.sort(function (a, b) { return (+a.added || 0) - (+b.added || 0); });
      AI_TR = {};
      (res[1] || []).forEach(function (r) { if (r && r.k) AI_TR[r.k] = r; });
    }).catch(function () {
      BOOKS = [];
      AI_TR = {};
    });
  }

  // 复习句子的中文缓存:开页时捞一次,写满上限就不再落盘。
  function loadSentCache() {
    return idbAll('sc').then(function (rows) {
      (rows || []).forEach(function (r) { if (r && r.k && r.z) scCache[r.k] = r.z; });
    }).catch(function () {});
  }
  function keepSentTrans(sent, zh) {
    scCache[sent] = zh;
    if (sentCacheCount() > SC_CACHE_MAX) return;
    idbPut('sc', { k: sent, z: zh }).catch(function () {});
  }
  // 重译的词义也放在 sc 库里,别把句子译文的上限挤掉。
  function sentCacheCount() {
    var keys = Object.keys(scCache), n = 0;
    for (var i = 0; i < keys.length; i++) if (keys[i].slice(0, 3) !== 'dw:') n++;
    return n;
  }
  function dictOverrideKey(head) {
    return 'dw:' + String(head || '').toLowerCase();
  }
  function ovLines(head) {
    var ov = dictOverride(head);
    if (!ov) return [];
    return ov.trs.map(function (t) {
      var pos = cleanText((t && t.pos) || '');
      var tran = cleanText((t && t.tran) || '');
      return { pos: posKeyOf(pos), text: (pos ? pos + ' ' : '') + tran };
    }).filter(function (x) { return !!x.text; });
  }
  // 联网重译过的词优先显示覆盖结果;内置词典文件本身不动。
  function dictOverride(head) {
    var raw = scCache[dictOverrideKey(head)];
    if (raw && String(raw).charAt(0) === '{') {
      try {
        var obj = JSON.parse(raw);
        var trs = obj && obj.trs;
        if (trs && trs.length) {
          return { phon: String(obj.phon || ''), trs: Array.prototype.slice.call(trs) };
        }
      } catch (e) { /* 坏数据当没有,回内置词典 */ }
    }
    // 1.5.6 只存了一串整词译文,兼容成一条不带词性的释义。
    var legacy = scCache['w:' + String(head || '').toLowerCase()];
    if (legacy && String(legacy).charAt(0) !== '{') {
      return { phon: '', trs: [{ pos: '', tran: String(legacy) }] };
    }
    return null;
  }
  function saveDictOverride(head, obj) {
    var key = dictOverrideKey(head), val = JSON.stringify(obj || {});
    scCache[key] = val;
    idbPut('sc', { k: key, z: val }).catch(function () {});
  }
  function dropDictOverride(head) {
    var keys = [dictOverrideKey(head), 'w:' + String(head || '').toLowerCase()];
    for (var i = 0; i < keys.length; i++) {
      delete scCache[keys[i]];
      idbDel('sc', keys[i]).catch(function () {});
    }
  }
  // 只影响释义显示:生词判定、挖空、词频统计仍然看内置词典。
  // 释义优先级:联网重译覆盖 > 当前默认词典(ECDICT/内置) > 另一本兜底。
  function defLinesOf(head, src) {
    var lines = ovLines(head);
    if (lines.length) return lines;
    var dd = src ? dictDisplayFor(head, src) : dictDisplay(head);
    return dd.e ? defLinesFrom(dd.text) : posLines(dd.text);
  }
  function defText(head, src) {
    var lines = ovLines(head);
    if (lines.length) return lines.map(function (x) { return x.text; }).join(' / ');
    return (src ? dictDisplayFor(head, src) : dictDisplay(head)).text;
  }
  // 换行后同一词性/标签的后续义项没有前缀;显示时并回一行,用「、」分隔。
  var DEF_GROUP_RE = /^(\[[^\]]{1,24}\]|【[^】]{1,24}】|〔[^〕]{1,24}〕|[A-Za-z][A-Za-z.]{0,10}\.)\s*/;
  function defLineStartsGroup(line) {
    var s = String(line || '');
    // 带英文的「过去式/复数」等变体说明单独成组,不并进上一条形容词义项。
    return DEF_GROUP_RE.test(s) || /[A-Za-z]/.test(s);
  }
  // ECDICT 契约用换行分段;内置词典仍走原来的 posLines(保证逐篇零变化)。
  function defLinesFrom(text) {
    var t = String(text || '');
    if (!t) return [];
    var parts = t.indexOf('\n') >= 0 ? t.split(/\n+/) : t.split(/\s+\/\s+/);
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var line = parts[i].trim();
      if (!line) continue;
      if (!out.length || defLineStartsGroup(line)) {
        out.push({ text: line, pos: posKeyOf(line) });
      } else {
        out[out.length - 1].text += '、' + line;
      }
    }
    return out;
  }
  // 命中本句词性时整组前移并高亮。
  function orderDefLines(lines, guess) {
    if (!guess || !lines.length) return lines;
    var groups = [], cur = null;
    for (var i = 0; i < lines.length; i++) {
      var ln = lines[i];
      if (!cur || defLineStartsGroup(ln.text) || ln.pos) { cur = [ln]; groups.push(cur); }
      else cur.push(ln);
    }
    var pick = -1;
    for (var g = 0; g < groups.length; g++) {
      if (groups[g][0].pos === guess) { pick = g; break; }
    }
    if (pick < 0) return lines;
    var out = groups[pick].slice();
    for (var j = 0; j < out.length; j++) out[j].on = 1;
    for (var k = 0; k < groups.length; k++) {
      if (k === pick) continue;
      for (var m = 0; m < groups[k].length; m++) out.push(groups[k][m]);
    }
    return out;
  }

  /* ---------------- 完整词典(ECDICT)显示层 ---------------- */
  // 只给释义/音标用。难度相关(tagsOf/rankOf/isLearning/isKnown/inTableOf)一律读内置 DICT。
  function dictBridge(fn) {
    return !!(window.Android && typeof window.Android[fn] === 'function');
  }
  /* ---------------- 用户词典(MDX / StarDict) ---------------- */
  function userDictBridge(fn) {
    return !!(window.Android && typeof window.Android[fn] === 'function');
  }
  function userDictErrorText(code) {
    var c = String(code || '');
    if (c === 'encrypted') return '这本词典有加密，无法导入';
    if (c === 'toolarge') return '文件太大';
    if (c === 'badzip' || c === 'nofiles') return 'zip 里没找到 StarDict 文件';
    if (c === 'unsupported') return '不支持这个文件';
    return '词典无法解析';
  }
  function userDictMemoClear() {
    userDictMemo = {};
    userDictMemoKeys = [];
    dictMemo = {};
  }
  function userDictMemoPut(key, val) {
    if (!Object.prototype.hasOwnProperty.call(userDictMemo, key)) {
      userDictMemoKeys.push(key);
      if (userDictMemoKeys.length > 600) {
        delete userDictMemo[userDictMemoKeys.shift()];
      }
    }
    userDictMemo[key] = val;
  }
  function udSourceId(src) {
    var s = String(src || '');
    return s.indexOf('u:') === 0 ? s.slice(2) : '';
  }
  function udDictName(id) {
    var d = userDictById(id);
    return (d && d.name) || '用户词典';
  }
  // 可用来源:所有用户词典(导入顺序) + ECDICT + 大词库(已装) + 内置。
  // 已保存顺序里仍可用的先保留;新增来源插到默认相对位置,不追加到末尾。
  function dictOrder() {
    var avail = [];
    for (var i = 0; i < userDicts.length; i++) {
      if (userDicts[i] && userDicts[i].id) avail.push('u:' + userDicts[i].id);
    }
    if (dictInstalled()) avail.push('ecdict');
    if (dictBigInstalled()) avail.push('ecdict_big');
    avail.push('builtin');
    var saved = (S && S.settings && S.settings.dict_order) || [];
    var out = [];
    for (var s = 0; s < saved.length; s++) {
      var k = String(saved[s] || '');
      if (avail.indexOf(k) >= 0 && out.indexOf(k) < 0) out.push(k);
    }
    for (var a = 0; a < avail.length; a++) {
      var src = avail[a];
      if (out.indexOf(src) >= 0) continue;
      var at = -1;
      for (var n = a + 1; n < avail.length; n++) {
        var idx = out.indexOf(avail[n]);
        if (idx >= 0) { at = idx; break; }
      }
      if (at >= 0) out.splice(at, 0, src);
      else out.push(src);
    }
    return out;
  }
  function userDictLookupIn(id, head) {
    var did = String(id || '');
    if (!did || !userDictBridge('userDictLookupIn')) return null;
    var key = String(headOf(head) || '').toLowerCase();
    if (!key) return null;
    var ck = did + '|' + key;
    if (Object.prototype.hasOwnProperty.call(userDictMemo, ck)) {
      var hit = userDictMemo[ck];
      return hit && hit.miss ? null : hit;
    }
    var res = null;
    try {
      var o = JSON.parse(window.Android.userDictLookupIn(did, key) || '');
      if (o && o.loading) return { loading: true, name: udDictName(did) };
      if (o && o.ok) {
        var text = cleanUdText(o.trans);
        if (text) {
          res = { text: text, phon: cleanPhon(o.phon),
                  name: String(o.name || udDictName(did)) };
        }
      }
    } catch (e) { res = null; }
    userDictMemoPut(ck, res || { miss: true });
    return res;
  }
  function userDictLookup(head) {
    if (!userDictActive) return null;
    return userDictLookupIn(userDictActive, head);
  }
  function userDictPhon(head) {
    var dd = dictDisplay(head);
    return dd && dd.phon ? dd.phon : '';
  }
  function refreshUserDict() {
    var prev = userDictActive;
    var prevOrder = dictOrder().join(',');
    if (!userDictBridge('userDictList')) {
      userDicts = [];
      userDictActive = '';
    } else {
      try {
        var o = JSON.parse(window.Android.userDictList() || '');
        if (o && o.ok) {
          userDicts = o.dicts || [];
          userDictActive = String(o.active || '');
        }
      } catch (e) { /* 桥异常时按未启用的状态继续 */ }
    }
    if (prev !== userDictActive || prevOrder !== dictOrder().join(',')) userDictMemoClear();
  }
  function userDictById(id) {
    for (var i = 0; i < userDicts.length; i++) {
      if (String(userDicts[i].id || '') === String(id || '')) return userDicts[i];
    }
    return null;
  }
  function udPrefs() {
    var p = S && S.settings && S.settings.userdict_prefs;
    if (!p || typeof p !== 'object' || Array.isArray(p)) {
      p = S.settings.userdict_prefs = {};
    }
    return p;
  }
  function udPrefFor(id) {
    var key = String(id || '');
    var p = udPrefs()[key];
    var enOnly = !!userDictEnOnly[key];
    return {
      en: enOnly ? 1 : (p && +p.en === 1 ? 1 : 0),
      ex: p && +p.ex === 0 ? 0 : 1,
      enOnly: enOnly
    };
  }
  function udSetPref(id, key, on) {
    if (key !== 'en' && key !== 'ex') return;
    var p = udPrefs();
    var k = String(id || '');
    if (!p[k] || typeof p[k] !== 'object') p[k] = {};
    p[k][key] = on ? 1 : 0;
    saveNow();
  }
  function udDropPref(id) {
    var p = udPrefs();
    delete p[String(id || '')];
    delete userDictEnOnly[String(id || '')];
  }
  function importUserDict() {
    if (!userDictBridge('pickUserDict')) { notify('请在安装版 App 中操作'); return; }
    if (userDictImporting) return;
    userDictImporting = true;
    var b = document.querySelector('[data-act=ud-import]');
    if (b) b.disabled = true;
    try {
      window.Android.pickUserDict();
    } catch (e) {
      userDictImporting = false;
      if (b) b.disabled = false;
      notify(userDictErrorText('openfail'));
    }
  }
  function deleteUserDict(id) {
    if (!userDictBridge('userDictDelete')) { notify('请在安装版 App 中操作'); return; }
    var d = userDictById(id);
    askConfirm('删除词典「' + ((d && d.name) || '') + '」', '会清掉这本词典。', true, function () {
      try {
        udPendingDelete = String(id || '');
        window.Android.userDictDelete(String(id || ''));
      } catch (e) { notify(userDictErrorText('openfail')); }
    });
  }
  function userDictAfterChange() {
    refreshUserDict();
    if (current === 'set-dict') renderDictSettings();
  }
  function userDictResult(raw) {
    if (raw && typeof raw === 'object') return raw;
    try { return JSON.parse(String(raw || '')) || {}; } catch (e) { return {}; }
  }
  window.__userDictImportResult = function (json) {
    userDictImporting = false;
    var o = userDictResult(json);
    userDictAfterChange();
    var b = document.querySelector('[data-act=ud-import]');
    if (b) b.disabled = false;
    if (o.ok) notify('已导入');
    else if (!o.cancel) notify(userDictErrorText(o.error));
  };
  window.__userDictActiveResult = function (json) {
    var o = userDictResult(json);
    userDictAfterChange();
    if (!o.ok) notify(userDictErrorText(o.error));
  };
  window.__userDictDeleteResult = function (json) {
    var o = userDictResult(json);
    if (o.ok && udPendingDelete) {
      udDropPref(udPendingDelete);
      udPendingDelete = '';
    }
    userDictAfterChange();
    if (o.ok) {
      // 删除只摘掉这一本,其它词典的顺序保持不变。
      S.settings.dict_order = dictOrder();
      saveNow();
      userDictMemoClear();
    }
    if (!o.ok) notify(userDictErrorText(o.error));
  };
  function dictInstalled() { return !!(dictState && dictState.installed); }
  // 线上包按前两个字母分片(ab/ch/a_/__);这里只需和原生同口径地分组做「已热」判断。
  function dictShardLetter(head) {
    var s = String(head || '').toLowerCase();
    function ch(i) { var c = s.charAt(i); return /[a-z]/.test(c) ? c : '_'; }
    return ch(0) + (s.length > 1 ? ch(1) : '_');
  }
  // 完整词典按词头收录,变形词(exoplanets)不一定有;查不到就按内置词表/后缀规则试原形。
  function ecdictCandidates(head) {
    var out = [head];
    function add(x) { if (x && out.indexOf(x) < 0) out.push(x); }
    add(lemmaOwn(head));
    var vs = stemVariants(head);
    for (var i = 0; i < vs.length; i++) add(lemmaOwn(vs[i]) || vs[i]);
    return out;
  }
  function ecdictRaw(head) {
    if (!dictInstalled() || !dictBridge('dictLookup')) return null;
    var cands = ecdictCandidates(String(head || '').toLowerCase());
    for (var i = 0; i < cands.length; i++) {
      try {
        var o = JSON.parse(window.Android.dictLookup(cands[i]) || '');
        if (o && o.ok) return o;
      } catch (e) { /* 单个候选失败不影响其余 */ }
    }
    return null;
  }
  function dictBigInstalled() { return !!(dictBigState && dictBigState.installed); }
  // 大词库按前三个字母分片(com/con/a__/___),和原生 3 字母口径一致。
  function dictBigShardLetter(head) {
    var s = String(head || '').toLowerCase();
    function ch(i) { var c = s.charAt(i); return /[a-z]/.test(c) ? c : '_'; }
    return ch(0) + ch(1) + ch(2);
  }
  function ecdictBigRaw(head) {
    if (!dictBigInstalled() || !dictBridge('dictBigLookup')) return null;
    var cands = ecdictCandidates(String(head || '').toLowerCase());
    for (var i = 0; i < cands.length; i++) {
      try {
        var o = JSON.parse(window.Android.dictBigLookup(cands[i]) || '');
        if (o && o.ok) return o;
      } catch (e) { /* 单个候选失败不影响其余 */ }
    }
    return null;
  }
  // 某个来源的加载还没完成时,500ms 后再清缓存重画一次。
  function scheduleDictRetry(head) {
    if (dictRetryTimer && dictRetryHead === head) return;
    if (dictRetryTimer) clearTimeout(dictRetryTimer);
    dictRetryHead = head;
    dictRetryTimer = setTimeout(function () {
      dictRetryTimer = 0;
      var h = dictRetryHead;
      dictRetryHead = '';
      dictMemo = {};
      if (sheetWord && sheetWord.head === h
          && !(sheetPager && (sheetPager.track || sheetPager.animating))) {
        refreshWordSheet();
      }
    }, 500);
  }
  function udDisplayFor(id, head, builtin, warm) {
    var src = 'u:' + id;
    var ud = userDictLookupIn(id, head);
    if (ud && ud.loading) {
      scheduleDictRetry(head);
      return { phon: '', text: '', loading: true, e: false, src: src, id: id };
    }
    if (!ud || !ud.text) {
      return { phon: '', text: '', loading: false, e: false, src: src, id: id, miss: true };
    }
    var ph = ud.phon || builtin[0];
    if (!ph && warm && dictInstalled() && dictBridge('dictLookup')) {
      var raw = ecdictRaw(head);
      if (raw) ph = cleanPhon(raw.phon);
    }
    return { phon: ph, text: ud.text, loading: false, e: true, src: src, id: id };
  }
  function ecdictDisplay(head, builtin, warm, big) {
    var src = big ? 'ecdict_big' : 'ecdict';
    var ok = big ? dictBigInstalled() : dictInstalled();
    var fn = big ? 'dictBigLookup' : 'dictLookup';
    if (!ok || !dictBridge(fn)) {
      return { phon: '', text: '', loading: false, e: false, src: src, miss: true };
    }
    if (!warm) {
      if (big) warmDictBig(head); else warmDict(head);
      return { phon: '', text: '', loading: true, e: false, src: src };
    }
    var raw = big ? ecdictBigRaw(head) : ecdictRaw(head);
    var ePhon = raw ? cleanPhon(raw.phon) : '';
    var eText = raw ? cleanText(raw.trans) : '';
    if (!eText && !ePhon) {
      return { phon: '', text: '', loading: false, e: false, src: src, miss: true };
    }
    return { phon: ePhon || builtin[0], text: eText, loading: false, e: true, src: src };
  }
  // 按词典优先度自动落位:排第一且收录该词的来源。缓存 key 带上顺序。
  function dictDisplay(head) {
    var order = dictOrder();
    var key = 'a|' + order.join(',') + '|' + head;
    var hit = dictMemo[key];
    if (hit) return hit;
    var builtin = lookup(head);
    var warm = !!dictShardWarm[dictShardLetter(head)];
    for (var i = 0; i < order.length; i++) {
      var src = order[i], res;
      if (src === 'builtin') {
        if (String(builtin[1] || '').trim() || builtin[0]) {
          res = { phon: builtin[0], text: builtin[1], loading: false, e: false, src: 'builtin' };
          dictMemo[key] = res;
          return res;
        }
        continue;
      }
      if (src === 'ecdict' || src === 'ecdict_big') {
        var bigSrc = src === 'ecdict_big';
        if (bigSrc ? !dictBigInstalled() : !dictInstalled()) continue;
        res = ecdictDisplay(head, builtin,
                            bigSrc ? !!dictBigShardWarm[dictBigShardLetter(head)] : warm,
                            bigSrc);
        if (res.loading) return res;
        if (res.text || res.phon) {
          dictMemo[key] = res;
          return res;
        }
        continue;
      }
      var id = udSourceId(src);
      if (!id) continue;
      res = udDisplayFor(id, head, builtin, warm);
      if (res.loading) return res;
      if (res.text) {
        dictMemo[key] = res;
        return res;
      }
    }
    var empty = { phon: '', text: '', loading: false, e: false, src: 'builtin', miss: true };
    dictMemo[key] = empty;
    return empty;
  }
  // 严格指定来源:u:<id> 只查该本、ecdict 只查完整词典、builtin 只查内置。
  // 未收录返回空(miss),不回退。
  function dictDisplayFor(head, src) {
    var s = String(src || '');
    if (s === 'user') s = userDictActive ? 'u:' + userDictActive : 'builtin';
    if (s.indexOf('u:') !== 0 && s !== 'ecdict' && s !== 'ecdict_big') s = 'builtin';
    var key = 'f|' + s + '|' + head;
    var hit = dictMemo[key];
    if (hit) return hit;
    var builtin = lookup(head);
    var warm = !!dictShardWarm[dictShardLetter(head)];
    var res;
    if (s === 'builtin') {
      res = { phon: builtin[0], text: builtin[1], loading: false, e: false, src: 'builtin' };
    } else if (s === 'ecdict' || s === 'ecdict_big') {
      var bigSrc = s === 'ecdict_big';
      res = ecdictDisplay(head, builtin,
                          bigSrc ? !!dictBigShardWarm[dictBigShardLetter(head)] : warm,
                          bigSrc);
    } else {
      res = udDisplayFor(udSourceId(s), head, builtin, warm);
    }
    if (!res.loading) dictMemo[key] = res;
    return res;
  }
  // 首次用到某个首字母分片:先让页面画出「正在加载词典…」,下一拍再同步叫醒原生解析。
  function warmDict(head) {
    var k = dictShardLetter(head);
    if (dictShardWarm[k] || dictWarmPending[k]) return;
    dictWarmPending[k] = 1;
    setTimeout(function () {
      ecdictRaw(head);
      dictShardWarm[k] = 1;
      dictWarmPending[k] = 0;
      dictMemo = {};
      if (sheetWord && !(sheetPager && (sheetPager.track || sheetPager.animating))
          && dictShardLetter(sheetWord.head) === k) refreshWordSheet();
    }, 0);
  }
  function warmDictBig(head) {
    var k = dictBigShardLetter(head);
    if (dictBigShardWarm[k] || dictBigWarmPending[k]) return;
    dictBigWarmPending[k] = 1;
    setTimeout(function () {
      ecdictBigRaw(head);
      dictBigShardWarm[k] = 1;
      dictBigWarmPending[k] = 0;
      dictMemo = {};
      if (sheetWord && !(sheetPager && (sheetPager.track || sheetPager.animating))
          && dictBigShardLetter(sheetWord.head) === k) refreshWordSheet();
    }, 0);
  }
  function refreshDictState() {
    if (!dictBridge('dictStatus')) { dictState = null; return; }
    try {
      dictState = JSON.parse(window.Android.dictStatus() || '') || null;
    } catch (e) { dictState = null; }
    dictMemo = {};
  }
  function refreshDictBigState() {
    if (!dictBridge('dictBigStatus')) { dictBigState = null; return; }
    try {
      dictBigState = JSON.parse(window.Android.dictBigStatus() || '') || null;
    } catch (e) { dictBigState = null; }
    dictMemo = {};
  }

  function bookArticle(book, bookIndex, ch, i) {
    var paras = (ch.paras && ch.paras.length) ? ch.paras : paragraphsFromText(ch.text || '');
    var stem = 'ib:' + book.id + ':' + i;
    var tr = cleanTrans(((AI_TR['tr:' + stem] || {}).c) || ch.c || []);
    var level = book.level === 0 ? 0 : 90;
    var rec = {
      s: stem, l: level, q: (level === 0 ? 400000 : 500000) + bookIndex * 2000 + i,
      t: ch.t || ('第 ' + (i + 1) + ' 章'), w: wordsOf(paras.join(' ')),
      p: paras, c: tr, k: true, ib: 1, bk: book.id
    };
    if (level === 90) {
      rec.b = book.id;
      rec.bt = book.title || '导入图书';
      rec.cn = i + 1;
    }
    return rec;
  }

  function levelSortKey(l) { return l === 8 ? 3.5 : l; }
  function sortA(a, b) {
    var qa = (a.o === undefined) ? a.q : a.o;
    var qb = (b.o === undefined) ? b.q : b.o;
    return (levelSortKey(a.l) - levelSortKey(b.l)) || (qa - qb) || (a.s < b.s ? -1 : 1);
  }

  function rebuildA() {
    A = CORE_A.filter(function (a) {
      return !(a.l === 90 && a.b && S && S.hidden_books && S.hidden_books[a.b]);
    });
    for (var i = 0; i < BOOKS.length; i++) {
      var b = BOOKS[i];
      for (var j = 0; j < b.chapters.length; j++) A.push(bookArticle(b, i, b.chapters[j], j));
    }
    A.sort(sortA);
    A_MAP = {};
    for (var k = 0; k < A.length; k++) A_MAP[A[k].s] = A[k];
    sentences = null;
    ctxCache.clear();
    dropCaches();
  }

  function bookOf(stem) {
    var a = A_MAP[stem];
    if (!a || !a.bk) return null;
    for (var i = 0; i < BOOKS.length; i++) if (BOOKS[i].id === a.bk) return BOOKS[i];
    return null;
  }
  function importedBookCount() {
    return BOOKS.filter(function (b) { return b.kind !== 'epi'; }).length;
  }

