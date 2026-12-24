  /* ---------------- 单词面板 ---------------- */
  function openWord(surface, countCheck, ctx, fromRelated) {
    surface = String(surface || '').toLowerCase().replace(/^[^a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+|[^a-z'\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+$/g, '');
    if (!surface) return;
    var head = headOf(surface);
    var rec = ensureWord(head);
    if (countCheck) {
      onCheck(rec);
      todayDay().checks = (+todayDay().checks || 0) + 1;
      dropCaches();
    }
    var prevSnap = null;
    if (fromRelated) {
      if (sheetWord) {
        prevSnap = { word: sheetWord, scroll: ($('#sheet') ? $('#sheet').scrollTop : 0) };
      }
    } else {
      wordStack = [];
    }
    sheetWord = { head: head, surface: surface, ctx: String(ctx || ''),
                  src: dictDisplay(head).src, shown: '', auto: true,
                  udMore: {}, showEx: null, more: false };
    if (prevSnap) {
      wordStack.push(prevSnap);
      if (wordStack.length > 24) wordStack.shift();
    }
    sheetDirty = false;
    showSheet(wordSheetHTML());
    var sbox = $('#sheet');
    if (sbox) sbox.scrollTop = 0;
    save();
  }
  function wordBackOne() {
    if (!sheetWord || !wordStack.length) return false;
    var sbox = $('#sheet');
    if (!sbox || !sbox.querySelector('.sheet-word')) return false;
    if (sheetPager && (sheetPager.track || sheetPager.animating)) return false;
    var snap = wordStack.pop();
    sheetWord = snap.word;
    sbox.innerHTML = wordSheetHTML();
    sbox.scrollTop = snap.scroll || 0;
    return true;
  }

  function sheetDictName(src) {
    var s = String(src || '');
    if (s.indexOf('u:') === 0) return udDictName(s.slice(2));
    if (s === 'user') return udDictName(userDictActive);
    if (s === 'ecdict_big') return 'ECDICT 大词库';
    return s === 'ecdict' ? 'ECDICT' : '内置词典';
  }
  function sheetDictSources() {
    return dictOrder();
  }

  // 用户词典(MDX)结构化:去词头/变形行,拆义项、词性、中英文和例句。
  var UD_CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/;
  var UD_MARK_RE = /^\u0001([PLETD])\s*([\s\S]*)$/;
  var UD_POS_ZH = {
    noun: '名', verb: '动', adjective: '形', adverb: '副',
    preposition: '介', pronoun: '代', conjunction: '连', interjection: '叹',
    number: '数', article: '冠', abbreviation: '缩', determiner: '限',
    auxiliary: '助', prefix: '前', suffix: '后', phrase: '短语',
    n: '名', v: '动', vt: '动', vi: '动', adj: '形', a: '形',
    adv: '副', ad: '副', prep: '介', pron: '代', conj: '连', int: '叹',
    num: '数', art: '冠', abbr: '缩', aux: '助'
  };
  function udPosKey(s) {
    var t = String(s || '').trim().toLowerCase();
    if (/^(noun|verb|adjective|adverb|preposition|pronoun|conjunction|interjection|number|determiner|article|auxiliary verb|modal verb|abbreviation|prefix|suffix|phrase)$/.test(t)) return t;
    var m = t.match(/^(n|v|vt|vi|adj|a|adv|ad|prep|pron|conj|int|num|art|abbr|aux)\.$/);
    return m ? m[1] : '';
  }
  function udPosLabel(s) {
    var t = String(s || '').trim(), k = udPosKey(t);
    return (k && UD_POS_ZH[k]) || t;
  }
  function udClassifyText(t) {
    t = String(t || '').trim();
    return { k: UD_CJK_RE.test(t) ? 'zh'
      : (/[A-Za-z]/.test(t) ? 'en' : 'other'), t: t };
  }
  function udInflectionCore(core) {
    core = String(core || '').replace(/^[\(（]|[\)）]$/g, '').trim();
    if (!core || UD_CJK_RE.test(core)) return false;
    if (/^(past and past participle|past participle|present participle|past tense|plural|pl\.|comparative|superlative|third person singular|abbr\.)(?=\s|$)/i.test(core)) return true;
    return /^[a-z]+(?:\s*[,，]\s*[a-z'\-]+)+$/i.test(core) && core.length <= 40;
  }
  function udIsInflection(s, headKey) {
    var core = String(s || '').trim();
    if (!core || UD_CJK_RE.test(core)) return false;
    if (/^[\(（][\s\S]*[\)）]$/.test(core)) {
      var inner = core.slice(1, -1).trim();
      if (udInflectionCore(inner)) return true;
      if (headKey && inner.toLowerCase() === headKey) return true;
    }
    if (udInflectionCore(core)) return true;
    if (headKey && core.toLowerCase().indexOf(headKey) === 0) {
      var pm = core.match(/[\(（]([^\)）]*)[\)）]\s*$/);
      if (pm && udInflectionCore(pm[1])) return true;
    }
    return false;
  }
  function udParseLines(head, text) {
    var out = [];
    var headKey = String(head || '').trim().toLowerCase();
    var rows = String(text || '').split(/\n+/);
    var tail = false, pending = '';
    function pushBody(s) {
      var sm = s.match(/^[■●◆]\s*(.*)$/);
      if (sm) {
        var body = sm[1].trim();
        if (!body) return;
        if (udPosKey(body)) { out.push({ k: 'sense', t: body }); return; }
        out.push({ k: 'li' });
        s = body;
      }
      var labels = [], rest = s, m;
      while ((m = rest.match(/^[\[【]([^\]】]+)[\]】]\s*/))) {
        labels.push(m[1].trim());
        rest = rest.slice(m[0].length);
      }
      if (!rest) {
        if (labels.length) out.push({ k: 'label', labels: labels, t: '' });
        return;
      }
      var it = udClassifyText(rest);
      it.labels = labels;
      out.push(it);
    }
    for (var i = 0; i < rows.length; i++) {
      var s = rows[i].replace(/\s+$/, '').trim();
      if (!s) continue;
      var mm = s.match(UD_MARK_RE);
      if (tail) {
        out.push({ k: 'other', t: mm ? String(mm[2] || '').trim() : s });
        continue;
      }
      if (mm) {
        var kind = mm[1], body = String(mm[2] || '').trim();
        pending = '';
        if (kind === 'D') {
          tail = true;
          out.push({ k: 'tail', t: body });
          continue;
        }
        if (kind === 'P') {
          if (body) out.push({ k: 'pos', t: body });
          continue;
        }
        if (kind === 'L') {
          out.push({ k: 'li' });
          if (body) pushBody(body);
          continue;
        }
        if (body) out.push({ k: kind === 'E' ? 'exen' : 'exzh', t: body });
        else pending = kind;
        continue;
      }
      if (tail) { out.push({ k: 'other', t: s }); continue; }
      if (pending) {
        out.push({ k: pending === 'E' ? 'exen' : 'exzh', t: s });
        pending = '';
        continue;
      }
      var low = s.toLowerCase().replace(/\s+/g, ' ');
      if (low === headKey || low.replace(/\s*\d+$/, '') === headKey) continue;
      if (udIsInflection(s, headKey)) continue;
      if (udPosKey(s)) { out.push({ k: 'pos', t: s }); continue; }
      pushBody(s);
    }
    return out;
  }
  function udLabelHTML(labels) {
    if (!labels || !labels.length) return '';
    return '<span class="ud-label">[' + esc(labels.join('] [')) + ']</span>';
  }
  function udGroupHTML(items, gi, showEn, showEx, bilingual) {
    var expanded = !!(sheetWord && sheetWord.udMore && sheetWord.udMore[gi]);
    var defEn = '', defZh = [], defLabels = [], labels = [];
    var exs = [], others = [], tail = null, defSeen = false, mode = '';
    function pushEx(en) {
      exs.push({ en: en || '', zh: '', labels: labels });
      labels = [];
      mode = 'ex';
    }
    function attachZh(t) {
      var last = exs[exs.length - 1];
      if (last && last.en && !last.zh) last.zh = t;
      else exs.push({ en: '', zh: t, labels: [] });
      mode = 'def';
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.k === 'label') { labels = labels.concat(it.labels || []); continue; }
      if (it.k === 'tail') { tail = it.t; mode = ''; continue; }
      if (it.k === 'other') { others.push(it.t); continue; }
      if (it.k === 'pos' || it.k === 'sense' || it.k === 'li') continue;
      if (it.k === 'en') {
        if (!defSeen) {
          defSeen = true;
          defEn = it.t;
          defLabels = labels;
          labels = [];
          mode = 'def';
        } else pushEx(it.t);
        continue;
      }
      if (it.k === 'exen') { pushEx(it.t); continue; }
      if (it.k === 'exzh') { attachZh(it.t); continue; }
      if (it.k === 'zh') {
        if (mode === 'ex') { attachZh(it.t); continue; }
        defZh.push(it.t);
        labels = [];
        mode = 'def';
      }
    }
    var out = '', i;
    if (tail != null) {
      if (tail) out += '<div class="ud-tail">' + esc(tail) + '</div>';
      for (i = 0; i < others.length; i++) {
        out += '<div class="ud-other">' + esc(others[i]) + '</div>';
      }
      return out ? '<div class="ud-sense-wrap">' + out + '</div>' : '';
    }
    for (i = 0; i < defZh.length; i++) {
      out += '<div class="ud-zh">' + esc(defZh[i]) + '</div>';
    }
    if (defEn && showEn) {
      out += '<div class="ud-def">' + udLabelHTML(defLabels)
        + '<span class="ud-en">' + esc(defEn) + '</span></div>';
    }
    for (i = 0; i < others.length; i++) {
      out += '<div class="ud-other">' + esc(others[i]) + '</div>';
    }
    if (showEx) {
      var vis = [];
      for (i = 0; i < exs.length; i++) {
        var ex = exs[i];
        if (bilingual ? (ex.en && ex.zh) : !!ex.en) vis.push(ex);
      }
      var shown = 0;
      for (i = 0; i < vis.length; i++) {
        if (!expanded && shown >= 2) break;
        var x = vis[i];
        out += '<div class="ud-ex">'
          + '<div class="ud-ex-en">' + udLabelHTML(x.labels) + esc(x.en) + '</div>'
          + (x.zh ? '<div class="ud-ex-zh">' + esc(x.zh) + '</div>' : '')
          + '</div>';
        shown++;
      }
      if (vis.length > shown) {
        out += '<button class="lnk ud-more" data-sheet-act="ud-more" data-i="' + gi
          + '">还有 ' + (vis.length - shown) + ' 条例句</button>';
      }
    }
    return out ? '<div class="ud-sense-wrap">' + out + '</div>' : '';
  }
  function udRenderHTML(head, text, dictId) {
    var items = udParseLines(head, text);
    if (!items.length) return '';
    var hasZh = UD_CJK_RE.test(String(text || ''));
    var uid = String(dictId || userDictActive || '');
    var pref = udPrefFor(uid);
    if (hasZh) delete userDictEnOnly[uid];
    else userDictEnOnly[uid] = 1;
    var showEn = !hasZh ? true : pref.en === 1;
    var showEx = sheetWord && sheetWord.showEx != null
      ? !!sheetWord.showEx : pref.ex === 1;
    var sections = [{ pos: '', groups: [] }];
    var sec = sections[0], group = null;
    function newGroup(sense) {
      group = { sense: sense || '', items: [] };
      sec.groups.push(group);
    }
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (it.k === 'pos') {
        sec = { pos: it.t, groups: [] };
        sections.push(sec);
        group = null;
        continue;
      }
      if (it.k === 'li' || it.k === 'sense' || it.k === 'tail') {
        newGroup(it.k === 'sense' ? it.t : '');
        if (it.k === 'tail') group.items.push(it);
        continue;
      }
      if (!group) newGroup('');
      group.items.push(it);
    }
    var html = '<div class="ud-ex-toggle"><label class="switch">'
      + '<input type="checkbox" data-sheet-act="ud-ex"' + (showEx ? ' checked' : '')
      + '><i></i>显示例句</label></div>';
    var body = '', gi = 0;
    for (var si = 0; si < sections.length; si++) {
      var sc = sections[si];
      if (sc.pos) body += '<div class="ud-pos">' + esc(udPosLabel(sc.pos)) + '</div>';
      for (var gj = 0; gj < sc.groups.length; gj++) {
        var gr = sc.groups[gj];
        if (gr.sense) body += '<div class="ud-sense">' + esc(gr.sense) + '</div>';
        body += udGroupHTML(gr.items, gi++, showEn, showEx, hasZh);
      }
    }
    if (!body) return '';
    return html + body;
  }

  /* ---------------- 释义 / 词形 / 相关词 ---------------- */
  // 一行释义拆成「汉字词性 + 中文释义」,同一词性的义项并到一组。
  function senseLineParse(line) {
    var s = String(line || '').trim();
    if (!s) return null;
    var m = /^[\(\[【]?([A-Za-z][A-Za-z.()\[\]\/]{0,14}\.)\s*([\s\S]*)$/.exec(s);
    if (m) {
      var keys = posZhKeys(m[1]);
      if (keys.length) {
        return { key: keys[0], keys: keys, pos: posZhTag(m[1]), text: (m[2] || '').trim() };
      }
    }
    return { key: '', keys: [], pos: '', text: s };
  }
  function cleanSenseText(t) {
    t = String(t || '').replace(/^[：:；;，,\s]+|[：:；;，,\s]+$/g, '');
    t = t.replace(/[，,]\s*/g, '；').replace(/；{2,}/g, '；');
    return t.trim();
  }
  function wordSenses(head, src) {
    var lines = defLinesOf(head, src), groups = [], map = {};
    for (var i = 0; i < lines.length; i++) {
      var p = senseLineParse(lines[i].text);
      if (!p) continue;
      var txt = cleanSenseText(p.text);
      if (!txt) continue;
      if (!p.pos) {
        groups.push({ key: '', keys: [], pos: '', text: txt });
        continue;
      }
      var gk = p.keys.join('/') || p.pos;
      var g = map[gk];
      if (!g) {
        g = { key: p.key || '', keys: p.keys.slice(), pos: p.pos, text: txt };
        map[gk] = g;
        groups.push(g);
      } else if (g.text.indexOf(txt) < 0) {
        g.text += '；' + txt;
      }
    }
    return groups;
  }
  function senseRowsHTML(head, src, guess) {
    var groups = wordSenses(head, src), html = '';
    var gkey = guess ? posShortKey(guess) : '';
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var on = !!(gkey && g.keys.indexOf(gkey) >= 0);
      html += '<div class="ws-sense' + (on ? ' on' : '') + '">'
        + (g.pos ? '<span class="ws-pos">' + esc(g.pos) + '</span>' : '')
        + '<span class="ws-txt">' + esc(g.text) + '</span></div>';
    }
    return html;
  }
  function wordPosSet(head, src) {
    var set = {}, keys = majors(head).slice(), groups = wordSenses(head, src);
    for (var i = 0; i < groups.length; i++) {
      for (var j = 0; j < groups[i].keys.length; j++) keys.push(groups[i].keys[j]);
    }
    for (var k = 0; k < keys.length; k++) {
      var key = keys[k];
      if (key === 'vt' || key === 'vi' || key === 'v' || key === 'vbl') set.v = 1;
      else if (key === 'a' || key === 'adj') set.a = 1;
      else if (key === 'adv' || key === 'ad') set.a = 1;
      else if (key === 'n') set.n = 1;
      if (key === 'adv' || key === 'ad') set.adv = 1;
    }
    return set;
  }

  // lemma.json 是「变形 → 原形」,运行时反过来建一张原形 → 变形表。
  var wsLemmaRev = null;
  var wsFormsCache = Object.create(null);
  function wsRevForms(head) {
    if (!wsLemmaRev) {
      wsLemmaRev = Object.create(null);
      for (var k in LEMMA) {
        if (!Object.prototype.hasOwnProperty.call(LEMMA, k)) continue;
        var v = LEMMA[k];
        if (typeof v !== 'string' || !v || v === k) continue;
        if (!wsLemmaRev[v]) wsLemmaRev[v] = [];
        wsLemmaRev[v].push(k);
      }
    }
    return wsLemmaRev[head] || [];
  }
  var WS_COMP_IRREG = { better: 1, worse: 1, further: 1, farther: 1, more: 1, less: 1, elder: 1, later: 1 };
  var WS_SUP_IRREG = { best: 1, worst: 1, furthest: 1, farthest: 1, most: 1, least: 1, eldest: 1, latest: 1 };
  function wsVerbOrder(f) {
    var low = f.toLowerCase();
    if (/ed$/.test(low)) return 0;
    if (/ing$/.test(low)) return 1;
    if (/s$/.test(low)) return 2;
    return 3;
  }
  function wsFormKinds(form, pset) {
    var low = String(form || '').toLowerCase();
    var hasN = !!pset.n, hasV = !!pset.v, hasA = !!pset.a;
    var sEnd = /(?:s|es|ies)$/.test(low) && !/(?:ss|us|is)$/.test(low) && low.length > 2;
    if (hasV) {
      if (/ing$/.test(low) || /ed$/.test(low)) return ['verb'];
      if (hasA && (WS_SUP_IRREG[low] || /est$/.test(low))) return ['sup'];
      if (hasA && (WS_COMP_IRREG[low] || /er$/.test(low))) return ['comp'];
      if (sEnd) return hasN ? ['verb', 'plural'] : ['verb'];
      return ['verb'];
    }
    if (hasN) {
      if (hasA && (WS_SUP_IRREG[low] || WS_COMP_IRREG[low])) {
        return [WS_SUP_IRREG[low] ? 'sup' : 'comp'];
      }
      return ['plural'];
    }
    if (hasA) {
      if (WS_SUP_IRREG[low] || /est$/.test(low)) return ['sup'];
      if (WS_COMP_IRREG[low] || /er$/.test(low)) return ['comp'];
    }
    return ['other'];
  }
  function wordForms(head, src) {
    var key = head + '|' + (src || '');
    if (Object.prototype.hasOwnProperty.call(wsFormsCache, key)) return wsFormsCache[key];
    var pset = wordPosSet(head, src);
    var forms = wsRevForms(head), seen = {}, buckets = { verb: [], plural: [], comp: [], sup: [], other: [] };
    for (var i = 0; i < forms.length; i++) {
      var f = String(forms[i] || '').trim();
      if (!f || f === head || /'/.test(f) || seen[f]) continue;
      seen[f] = 1;
      var kinds = wsFormKinds(f, pset);
      for (var j = 0; j < kinds.length; j++) buckets[kinds[j]].push(f);
    }
    var res = { rows: [], forms: [] };
    var labels = { verb: '动词变化', plural: '复数', comp: '比较级', sup: '最高级', other: '其他词形' };
    ['verb', 'plural', 'comp', 'sup', 'other'].forEach(function (k) {
      var arr = buckets[k];
      if (!arr.length) return;
      arr.sort(k === 'verb'
        ? function (a, b) { return (wsVerbOrder(a) - wsVerbOrder(b)) || (a < b ? -1 : a > b ? 1 : 0); }
        : function (a, b) { return a < b ? -1 : a > b ? 1 : 0; });
      res.forms = res.forms.concat(arr);
      res.rows.push({ k: k, label: labels[k], text: arr.join(' · ') });
    });
    wsFormsCache[key] = res;
    return res;
  }
  function wordFormsHTML(head, src) {
    var wf = wordForms(head, src);
    if (!wf.rows.length) return '';
    var html = '<div class="ws-sec ws-forms"><div class="ws-sec-title">词形变化</div>';
    for (var i = 0; i < wf.rows.length; i++) {
      html += '<div class="ws-form-row"><span class="ws-k">' + esc(wf.rows[i].label)
        + '</span><span class="ws-v">' + esc(wf.rows[i].text) + '</span></div>';
    }
    return html + '</div>';
  }

  var wsDictKeys = null;
  var wsRelCache = Object.create(null);
  var WS_REL_SUF = ['ation', 'ition', 'ment', 'ness', 'ity', 'ing', 'ed', 'er', 'est',
    'ly', 'ful', 'less', 'ous', 'ive', 'able', 'ible', 'ance', 'ence', 'ship',
    'hood', 'ism', 'ist', 'ize', 'ise', 'ify', 'al', 'ic', 'y'];
  var WS_DERIV_RE = /^(?:s|es|ed|d|ing|er|ers|or|ors|r|est|ly|ness|ment|ments|tion|tions|ation|ations|sion|sions|ity|ities|ous|ful|less|ive|able|ible|ence|ance|ship|hood|ism|ist|ize|ise|ify|fy|cation|fication|cian|al|ally)$/;
  function wsRelRoots(head) {
    var roots = [head];
    function add(r) {
      if (r && r.length >= 3 && roots.indexOf(r) < 0) roots.push(r);
    }
    for (var i = 0; i < WS_REL_SUF.length; i++) {
      var suf = WS_REL_SUF[i];
      if (head.length - suf.length >= 3 && head.slice(-suf.length) === suf) {
        add(head.slice(0, -suf.length));
        if (suf === 'y') add(head.slice(0, -1) + 'i');
      }
    }
    // schedule → schedul(er), create → creat(ion/or) 这类去 e 再派生。
    if (head.length >= 4 && head.charAt(head.length - 1) === 'e') add(head.slice(0, -1));
    return roots;
  }
  function wsShortDef(w) {
    var gs = wordSenses(w);
    if (!gs.length) {
      var t = defText(w) || '';
      return t.length > 26 ? t.slice(0, 26) + '…' : t;
    }
    var g = gs[0], t = g.text.length > 26 ? g.text.slice(0, 26) + '…' : g.text;
    return (g.pos ? g.pos + ' ' : '') + t;
  }
  function wordRelated(head) {
    if (Object.prototype.hasOwnProperty.call(wsRelCache, head)) return wsRelCache[head];
    if (!wsDictKeys) wsDictKeys = Object.keys(DICT);
    var forms = wsRevForms(head), formMap = Object.create(null);
    for (var f = 0; f < forms.length; f++) formMap[forms[f]] = 1;
    var roots = wsRelRoots(head);
    var found = [];
    for (var i = 0; i < wsDictKeys.length; i++) {
      var w = wsDictKeys[i];
      if (w === head || formMap[w] || !/^[a-z]+$/.test(w)) continue;
      // 变形词归到「词形变化」,别混进相关词里点开又跳回原形。
      var lw = lemmaOwn(w);
      if (lw && lw !== w) continue;
      if (!DICT[w] || typeof DICT[w] !== 'object') continue;
      var hit = false;
      for (var r = 0; r < roots.length; r++) {
        var root = roots[r];
        if (w.indexOf(root) !== 0) continue;
        var rest = w.slice(root.length);
        if (!rest || WS_DERIV_RE.test(rest)
            || (rest.charAt(0) === root.charAt(root.length - 1) && WS_DERIV_RE.test(rest.slice(1)))) {
          hit = true;
          break;
        }
      }
      if (hit) found.push(w);
    }
    found.sort(function (a, b) {
      var ra = rankOf(a) || 999999, rb = rankOf(b) || 999999;
      if (ra !== rb) return ra - rb;
      return a.length !== b.length ? a.length - b.length : (a < b ? -1 : a > b ? 1 : 0);
    });
    var out = [];
    for (var j = 0; j < found.length && out.length < 8; j++) {
      out.push({ w: found[j], d: wsShortDef(found[j]) });
    }
    wsRelCache[head] = out;
    return out;
  }
  function wordRelatedHTML(head) {
    var list = wordRelated(head);
    if (!list.length) return '';
    var html = '<div class="ws-sec ws-related"><div class="ws-sec-title">相关词</div><div class="ws-rel-list">';
    for (var i = 0; i < list.length; i++) {
      html += '<button type="button" class="ws-rel" data-sheet-act="rel" data-w="' + esc(list[i].w) + '">'
        + '<span class="ws-rel-w">' + esc(wordLabel(list[i].w)) + '</span>'
        + '<span class="ws-rel-d">' + esc(list[i].d) + '</span></button>';
    }
    return html + '</div></div>';
  }
  function wordExtraHTML(head, src) {
    return wordFormsHTML(head, src) + wordRelatedHTML(head);
  }
  // 启动后空闲时预建词形反查表和相关词索引,第一次打开单词卡就不用临时扫全词典。
  function wsWarmCaches() {
    wsRevForms('');
    if (!wsDictKeys) wsDictKeys = Object.keys(DICT);
  }

  function wordSheetHTML(srcOverride) {
    if (!sheetWord) return '';
    var head = sheetWord.head, surface = sheetWord.surface;
    var src, dd;
    if (srcOverride) {
      src = srcOverride;
      dd = dictDisplayFor(head, src);
    } else if (sheetWord.auto) {
      dd = dictDisplay(head);
      src = dd.src || 'builtin';
      sheetWord.src = src;
      sheetWord.shown = src;
    } else {
      src = sheetWord.src || 'builtin';
      dd = dictDisplayFor(head, src);
    }
    var rec = S.words[head] || {};
    if (dd.loading) warmDict(head);
    var ov = dictOverride(head);
    var phon = phonText((ov && ov.phon) || dd.phon);
    var sayBtn = TTS_ON
      ? '<button class="icon-btn on sheet-say" data-sheet-act="say" aria-label="朗读">' + ICONS.speakerOn + '</button>'
      : '';
    var stage = stageText(rec);
    var rank = rankOf(head);
    var lines = defLinesOf(head, src);
    var loading = !!dd.loading;
    var bare = !loading && !lines.length;   // 词典和重译缓存都没有释义(加载中不算)
    var srcs = sheetDictSources();
    var srcHTML = '<div class="dict-src">' + esc(sheetDictName(dd.src))
      + (srcs.length >= 2 ? '<span class="dict-src-hint"> · 左右滑切换</span>' : '') + '</div>';

    var guess = sheetWord.ctx ? guessPos(sheetWord.ctx, head) : '';
    // 本句词性命中的整组提到最前(ECDICT 2.x 一组只有第一条带词性);
    // lines 本身不动,重译/恢复词典不受影响。
    var ordered = orderDefLines(lines, guess);
    var badges = '<span class="badge ' + (stage === '不会' ? 'red' : 'blue') + '">' + esc(stage) + '</span>'
      + '<span class="badge">' + esc(dueLabel(rec)) + '</span>';
    var moreBadges = '<span class="badge">遇到 ' + (+rec.n || 0) + ' 次</span>';
    if (rank) moreBadges += '<span class="badge">词频 ' + fmt(rank) + '</span>';
    if (rec.first) moreBadges += '<span class="badge">首遇 ' + esc(rec.first) + '</span>';
    if (isProper(head)) moreBadges += '<span class="badge">专名</span>';
    var actions = '<button class="btn danger" data-sheet-act="no">我不会</button>'
      + '<button class="btn ok" data-sheet-act="known">已掌握</button>';
    var extra = '';
    var st = +rec.st || 0;
    if (st === WELLKNOWN || st === IGNORED) {
      extra = '<button class="btn ghost wide" data-sheet-act="restore">恢复为生词</button>';
    } else if (S.words[head]) {
      extra = '<button class="btn ghost wide" data-sheet-act="clear">清除这个词的记录</button>';
    }
    var moreOpen = !!sheetWord.more;
    var moreActions = '<button class="btn soft" data-sheet-act="review">语境复习</button>'
      + '<button class="btn dim" data-sheet-act="ignore">忽略此词</button>'
      + mmWordBtnHTML(head, true)
      + extra;
    var trBox = '';
    if (bare) {
      trBox = '<div class="sheet-tr">'
        + (sheetWord.trBusy ? '<span class="faint">联网词典查询中…</span>'
          : '<span class="sheet-miss" data-sheet-act="tr">该词汇未收录，点我翻译</span>')
        + (sheetWord.trFail ? '<div class="faint">稍后再试</div>' : '')
        + '</div>';
    }
    // 有释义的词:低调给一个「重译」,查过之后旁边再给「恢复词典」。
    var meanHTML = '';
    if (loading) {
      meanHTML = '<div class="sheet-mean"><span class="faint">正在加载词典…</span></div>';
    } else {
      var isUserSrc = dd.src === 'user' || dd.src.indexOf('u:') === 0;
      var udHTML = (isUserSrc && !ov)
        ? udRenderHTML(head, dd.text, dd.id || udSourceId(dd.src) || userDictActive) : '';
      if (udHTML) {
        meanHTML = '<div class="sheet-mean ud-body">' + udHTML + '</div>';
      } else if (lines.length) {
        // 释义统一按汉字词性分组,不再直接展示 a. / adj. 这类英文缩写。
        var senseHTML = senseRowsHTML(head, src, guess);
        if (senseHTML) {
          meanHTML = '<div class="sheet-mean ws-mean">' + senseHTML + '</div>';
        } else {
          meanHTML = '<div class="sheet-mean">' + ordered.map(function (x) {
            return '<div class="mean-line' + (x.on ? ' on' : '') + '">' + esc(x.text) + '</div>';
          }).join('') + '</div>';
        }
      }
    }
    var extraHTML = wordExtraHTML(head, src);
    var ovRow = bare ? '' : '<div class="sheet-ov">'
      + '<button class="lnk" data-sheet-act="redict">重译</button>'
      + (ov ? '<button class="lnk" data-sheet-act="undict">恢复词典</button>'
        + '<span class="tiny muted">现在显示的是联网释义</span>' : '')
      + (sheetWord.trBusy ? '<span class="tiny muted">联网词典查询中…</span>' : '')
      + (sheetWord.trFail && !bare ? '<span class="tiny muted">稍后再试</span>' : '')
      + '</div>';
    var backHTML = wordStack.length
      ? '<div class="sheet-nav"><button type="button" class="sheet-back" data-sheet-act="back">‹ 返回</button></div>'
      : '';
    // AI 阅读文章:目标词在词卡顶部加「本文语境」区块(学习释义、文中含义、所在句)。
    var arCtxHTML = '';
    try {
      arCtxHTML = arContextHTML(head, sheetWord.ctx || '');
    } catch (e) { arCtxHTML = ''; }
    return '<div class="sheet-grip"></div>'
      + backHTML
      + arCtxHTML
      + '<div class="sheet-head">'
      + '<div class="sheet-word">' + esc(wordLabel(head))
      + (surface !== head ? ' <span class="tiny muted">' + esc(surface) + '</span>' : '') + '</div>'
      + sayBtn + '</div>'
      + (phon ? '<div class="sheet-phon">' + esc(phon) + '</div>' : '')
      + (guess ? '<div class="pos-note">本句里作' + POS_NAME[guess] + '</div>' : '')
      + srcHTML
      + meanHTML
      + extraHTML
      + ovRow
      + trBox
      + '<div class="sheet-meta">' + badges + '</div>'
      + '<div class="sheet-actions">' + actions
      + '<button type="button" class="sheet-more-toggle' + (moreOpen ? ' open' : '')
      + '" data-sheet-act="more" aria-expanded="' + (moreOpen ? 'true' : 'false') + '">'
      + '<span>' + (moreOpen ? '收起' : '更多操作') + '</span><span class="chev">›</span></button>'
      + '<div class="sheet-more' + (moreOpen ? '' : ' hidden') + '">'
      + '<div class="sheet-meta-extra">' + moreBadges + '</div>'
      + '<div class="sheet-more-btns">' + moreActions + '</div>'
      + '</div></div>';
  }

  // 点一次只发一个请求:先问联网词典,拿不到再退回免费翻译,还不行只留一行提示。
  function fetchDictMeaning() {
    if (!sheetWord || sheetWord.trBusy) return;
    var head = sheetWord.head;
    sheetWord.trBusy = true;
    sheetWord.trFail = false;
    refreshWordSheet();
    function done(obj, zh) {
      if (!sheetWord || sheetWord.head !== head) return;
      sheetWord.trBusy = false;
      if (obj) saveDictOverride(head, obj);
      else if (zh) saveDictOverride(head, { phon: '', trs: [{ pos: '', tran: zh }] });
      else sheetWord.trFail = true;
      refreshWordSheet();
    }
    youdaoDict(head).then(function (obj) { done(obj, ''); }, function () {
      translateChunk([head], 0, 1).then(function (arr) {
        done(null, String((arr && arr[0]) || '').trim());
      }).catch(function () { done(null, ''); });
    });
  }

  function refreshWordSheet() {
    if (!sheetWord) return;
    if (sheetPager && (sheetPager.track || sheetPager.animating)) return;
    sheetDirty = true;
    var scroll = $('#sheet').scrollTop;
    $('#sheet').innerHTML = wordSheetHTML();
    $('#sheet').scrollTop = scroll;
    var shown = sheetWord.auto
      ? dictDisplay(sheetWord.head).src
      : dictDisplayFor(sheetWord.head, sheetWord.src || 'builtin').src;
    sheetWord.src = shown;
    sheetWord.shown = shown;
  }

  function markUnknown(head) {
    var rec = ensureWord(head);
    rec.no = 1;
    rec.st = 0;
    rec.stab = 0.5;
    rec.last = todayKey();
    rec.chk = Math.max(+rec.chk || 0, 1);
    rec.n = Math.max(+rec.n || 0, 1);
    rec.first = rec.first || todayKey();
    ensureSrs(rec);
    // 当天标「不会」的词直接回到今天的待复习池,不再等第二天;进度从 20% 起算。
    rec.due = todayKey();
    delete rec.fg;
    rec.fd = todayKey();
    rec.fp = 20;
    rec.fn = 1;
    rec.ff = 0;
    dropCaches();
    scheduleTabBadge();
    saveNow();
  }
  function markKnown(head) {
    var rec = ensureWord(head);
    rec.no = 0;
    rec.st = WELLKNOWN;
    rec.n = Math.max(+rec.n || 0, 12);
    rec.stab = 365;
    rec.last = todayKey();
    rec.first = rec.first || todayKey();
    ensureSrs(rec);
    dropCaches();
    saveNow();
  }
  function markIgnored(head) {
    var rec = ensureWord(head);
    rec.no = 0;
    rec.st = IGNORED;
    rec.n = Math.max(+rec.n || 0, 1);
    rec.first = rec.first || todayKey();
    ensureSrs(rec);
    dropCaches();
    saveNow();
  }
  function restoreWord(head) {
    var rec = ensureWord(head);
    rec.st = 0;
    rec.no = 0;
    rec.n = Math.max(+rec.n || 0, 1);
    rec.stab = 1;
    rec.last = todayKey();
    ensureSrs(rec);
    dropCaches();
    saveNow();
  }

  function refreshCurrentView() {
    if (readerStem) { renderReader(readerStem, true); return; }
    if (current === 'words') renderWordbookList();
    else if (current === 'done') renderDone();
    else if (current === 'flash') renderFlash();
    else if (current === 'review') renderReview(revWord, { keep: true, keepScroll: true });
    else if (current === 'stats') renderStats();
    else if (current === 'read') renderRead();
  }

  /* ---------------- 面板控件 ---------------- */
  var sheetAnim = 0, sheetSwapTimer = 0;
  function showSheet(html) {
    var sheet = $('#sheet'), back = $('#backdrop');
    sheet.classList.remove('sheet-top');
    back.classList.remove('sheet-top');
    closePop();
    var token = ++sheetAnim;
    // 内容换新时子元素做一次上浮淡入;等面板真正开始滑入后再播,别在屏幕外空跑。
    clearTimeout(sheetSwapTimer);
    var hadSwap = sheet.classList.contains('sheet-swap');
    sheet.classList.remove('sheet-swap');
    if (hadSwap) void sheet.offsetWidth;
    sheet.innerHTML = html;
    sheet.classList.remove('hidden');
    back.classList.remove('hidden');
    syncTopBtn();              // 弹层一开就把回到顶部收掉,别压在面板边上
    // 先渲染一帧再加 show,否则 transition 会被合并掉。
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        // 如果中间已经关闭 / 换成别的内容,别再把旧面板弹出来。
        if (token !== sheetAnim) return;
        sheet.classList.add('sheet-swap');
        sheetSwapTimer = setTimeout(function () { sheet.classList.remove('sheet-swap'); }, 220);
        sheet.classList.add('show');
        back.classList.add('show');
      });
    });
  }
  function closeSheet() {
    var sheet = $('#sheet'), back = $('#backdrop');
    // 后台任务进行中用户点遮罩关掉加载面板:转成后台运行,浮条可点回。
    if (sheet && !sheet.classList.contains('hidden')) {
      if ($('#arProgressText') && !AR.minimized && arPhaseActive()) {
        AR.minimized = true;
        showBgPill('gen', 'AI 生成中 · 查看', function () { arShowProgressSheet(); });
      } else if ($('#busyText') && aiTransActive && !aiTransBg) {
        aiTransBg = true;
        showBgPill('trans', 'AI 翻译中 · 查看', aiTransReopen);
      }
    }
    sheetAnim++;
    var closeToken = sheetAnim;
    wordStack = [];
    sheet.classList.remove('sheet-top');
    back.classList.remove('sheet-top');
    if (sheet.classList.contains('hidden')) return;
    sheet.classList.remove('show');
    back.classList.remove('show');
    setTimeout(function () {
      if (sheetAnim !== closeToken || sheet.classList.contains('show')) return;
      sheet.classList.add('hidden');
      back.classList.add('hidden');
      syncTopBtn();
      // 换词后的列表刷新等面板收完再做,别和退场动画抢主线程。
      if (sheetDirty) {
        sheetDirty = false;
        refreshCurrentView();
      }
      // 下载校验通过时被别的面板挡住的「安装包已就绪」,等这层收完再补弹。
      if (pendingInstallSheet) setTimeout(installReadySheet, 200);
    }, 210);
  }
  function askConfirm(title, text, danger, onYes) {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">' + esc(title) + '</div>'
      + '<div class="confirm-text">' + esc(text) + '</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-confirm="no">取消</button>'
      + '<button class="btn ' + (danger ? 'danger' : 'primary') + '" data-confirm="yes">确定</button>'
      + '</div>');
    var sheet = $('#sheet');
    sheet._confirm = function (yes) {
      closeSheet();
      if (yes && onYes) onYes();
    };
  }

  function showBusy(title, text, opts) {
    opts = opts || {};
    var acts = opts.bg
      ? '<div class="ar-prog-acts">'
        + '<button type="button" class="btn soft small" data-trans-act="bg">后台运行</button>'
        + '</div><div class="set-hint ar-prog-hint">可隐藏此界面继续阅读，翻好后自动保存译文。</div>'
      : '';
    showSheet('<div class="sheet-grip"></div><div class="busy-box">'
      + '<div class="spinner"></div><div class="busy-title">' + esc(title) + '</div>'
      + '<div class="busy-text" id="busyText">' + esc(text || '') + '</div>' + acts + '</div>');
  }
  function setBusyText(text) {
    var el = $('#busyText');
    if (el) el.textContent = text;
    if (aiTransActive) {
      aiTransLastText = String(text || '');
      if (aiTransBg) showBgPill('trans', 'AI 翻译中 · 查看', aiTransReopen);
      sysKeepAlive(true, '正在翻译：' + aiTransLastText);
    }
  }
  function aiTransReopen() {
    aiTransBg = false;
    hideBgPill('trans');
    showBusy('AI 翻译中', aiTransLastText || '正在翻译…', { bg: true });
  }
  function showInfoSheet(title, text, after) {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">' + esc(title) + '</div>'
      + '<div class="confirm-text">' + esc(text) + '</div>'
      + '<button class="btn primary block" data-close="1">知道了</button>');
    $('#sheet')._closeAfter = after || null;
  }
  function showErrorSheet(title, text) {
    showInfoSheet(title, text || '请稍后再试', null);
  }

  function onboardSheet() {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">欢迎来到闲读</div>'
      + '<div class="confirm-text">第一次用？花 1 分钟看一下操作指引：点词查义、朗读、语境复习都在里面。</div>'
      + '<button class="onboard-guide" data-onboard="guide">我是新用户，查看指引</button>'
      + '<button class="onboard-skip" data-onboard="skip">我是老用户，直接跳过</button>');
  }

  function keySheet(opts) {
    opts = opts || {};
    var after = opts.after || null;
    var stored = aiKey();
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">DeepSeek API Key</div>'
      + '<div class="confirm-text">填一次就能在手机里用 AI 翻译。Key 只存在这台手机,'
      + '不会写进导出的存档;只有你点 AI 时才会发给 DeepSeek。</div>'
      + '<input class="field" id="aiKeyInput" type="password" autocomplete="off" spellcheck="false"'
      + ' placeholder="' + (stored ? '已保存 ' + esc(maskedKey()) + ',输入新 Key 可覆盖' : 'sk-…') + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn soft" data-key-act="test">测试连接</button>'
      + '<button class="btn primary" data-key-act="save">保存</button>'
      + (stored ? '<button class="btn ghost wide" data-key-act="clear">清除已保存的 Key</button>' : '')
      + '</div>'
      + '<div class="sheet-note">在 platform.deepseek.com 创建 Key。平时阅读完全离线,不用联网。</div>');
    $('#sheet')._afterKey = after;
  }

  function pickBookFile() {
    var f = $('#bookFile');
    if (!f) return;
    f.value = '';
    f.click();
  }

  function importBookFile(file) {
    if (!file) return;
    pendingBook = null;
    showBusy('正在导入图书', '读取文件…');
    parseBookFile(file).then(function (book) {
      book.id = 'bk-' + Date.now().toString(36);
      book.kind = 'book';
      book.level = 90;
      book.added = Date.now();
      book.title = String(book.title || '导入图书').trim().slice(0, 60) || '导入图书';
      if (!book.chapters.length) throw new Error('没读到章节');
      pendingBook = book;
      previewBook();
    }).catch(function (err) {
      pendingBook = null;
      showErrorSheet('导入失败', err && err.message ? err.message : String(err));
    });
  }

  function previewBook() {
    if (!pendingBook) return;
    var chs = pendingBook.chapters, words = 0;
    chs.forEach(function (c) { words += wordsOf((c.paras || []).join(' ')); });
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">加入书架</div>'
      + '<div class="confirm-text">已经分好 ' + chs.length + ' 章,共 ' + fmt(words)
      + ' 词。书名可以改,导入后随时能删。</div>'
      + '<input class="field" id="bookTitleInput" value="' + esc(pendingBook.title) + '" maxlength="60">'
      + '<div class="import-preview">' + chs.slice(0, 4).map(function (c, i) {
        return '<div><span class="tiny faint">' + (i + 1) + '</span> ' + esc(c.t || ('第 ' + (i + 1) + ' 章')) + '</div>';
      }).join('') + (chs.length > 4 ? '<div class="tiny faint">… 还有 ' + (chs.length - 4) + ' 章</div>' : '')
      + '</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-close="1">取消</button>'
      + '<button class="btn primary" data-import-act="save">放进书架</button></div>'
      + '<div class="sheet-note">只导入文字，不导入图片。</div>');
  }

  function savePendingBook() {
    if (!pendingBook) return;
    var inp = $('#bookTitleInput');
    if (inp && inp.value.trim()) pendingBook.title = inp.value.trim().slice(0, 60);
    var book = pendingBook;
    showBusy('正在放进书架', '写入本地书库…');
    idbPut('books', book).then(function () {
      BOOKS.push(book);
      BOOKS.sort(function (a, b) { return (+a.added || 0) - (+b.added || 0); });
      pendingBook = null;
      rebuildA();
      openBooks[book.id] = true;
      readLevel = 90;
      S.settings.last_level = 90;
      saveNow();
      closeSheet();
      go('read');
      notify('《' + book.title + '》已加入书架');
    }).catch(function (err) {
      showErrorSheet('没存进去', (err && err.message) || '本地书库写入失败');
    });
  }

  function builtinBooks() {
    var seen = {}, out = [];
    CORE_A.forEach(function (a) {
      if (a.l !== 90 || !a.b || seen[a.b]) return;
      seen[a.b] = 1;
      out.push({ id: a.b, title: a.bt || a.t || a.b });
    });
    return out;
  }
  function bookWords(b) {
    var words = 0;
    (b.chapters || []).forEach(function (c) { words += wordsOf((c.paras || []).join(' ')); });
    return words;
  }
  function manageBooksSheet() {
    sheetDirty = false;
    var hidden = S && S.hidden_books ? S.hidden_books : {};
    var hiddenRows = builtinBooks().filter(function (b) { return hidden[b.id]; });
    if (!BOOKS.length && !hiddenRows.length) {
      showInfoSheet('还没有导入的书', '在阅读页右上角「＋」里选「导入图书」,支持 TXT、EPUB。');
      return;
    }
    var rows = BOOKS.slice().sort(function (a, b) { return (+b.added || 0) - (+a.added || 0); });
    var html = '<div class="sheet-grip"></div><div class="menu-title">管理图书</div>';
    if (rows.length) {
      html += '<div class="manage-cap">导入的书</div>'
        + rows.map(function (b) {
          return '<div class="manage-row">'
            + '<div class="grow"><div class="manage-title ellipsis">《' + esc(b.title) + '》</div>'
            + '<div class="manage-sub">' + (b.kind === 'epi' ? 'AI 阅读' : (b.chapters.length + ' 章'))
            + ' · ' + fmt(bookWords(b)) + ' 词</div></div>'
            + '<button class="btn small danger" data-del-book="' + esc(b.id) + '">删除</button></div>';
        }).join('');
    }
    if (hiddenRows.length) {
      html += '<div class="manage-cap">已收起的内置书</div>'
        + hiddenRows.map(function (b) {
          return '<div class="manage-row">'
            + '<div class="grow"><div class="manage-title ellipsis">《' + esc(b.title) + '》</div>'
            + '<div class="manage-sub">内置 · 进度还在</div></div>'
            + '<button class="btn small soft" data-restore-book="' + esc(b.id) + '">恢复</button></div>';
        }).join('');
    }
    html += '<div class="sheet-note">删导入书会清进度和译文；内置书只是收起。</div>';
    showSheet(html);
  }

  function hideBuiltinBook(id) {
    var title = id;
    for (var i = 0; i < CORE_A.length; i++) if (CORE_A[i].b === id) { title = CORE_A[i].bt || CORE_A[i].t || id; break; }
    askConfirm('收起《' + title + '》',
      '这本书会从书架收起,内置原文和阅读进度都还在。要找回时,点阅读页右上角「＋」→「管理图书」。',
      false, function () {
        var wasReading = readerStem && A_MAP[readerStem] && A_MAP[readerStem].b === id;
        if (!S.hidden_books) S.hidden_books = {};
        S.hidden_books[id] = title;
        delete openBooks[id];
        if (wasReading) {
          readerStem = null;
          document.body.classList.remove('reader');
        }
        rebuildA();
        if (S.last_stem && !A_MAP[S.last_stem]) S.last_stem = null;
        saveNow();
        if (current === 'me') renderMe();
        else go('read');
        notify('已收起《' + title + '》');
      });
  }

  function restoreBuiltinBook(id) {
    if (!S.hidden_books || !S.hidden_books[id]) return;
    var title = S.hidden_books[id];
    delete S.hidden_books[id];
    rebuildA();
    saveNow();
    closeSheet();
    go('read');
    notify('《' + title + '》已回到书架');
  }

  function deleteBook(id, after) {
    var book = null;
    for (var i = 0; i < BOOKS.length; i++) if (BOOKS[i].id === id) { book = BOOKS[i]; break; }
    if (!book) { hideBuiltinBook(id); return; }
    askConfirm('删除《' + book.title + '》',
      '这本书会从书架移除,它在本机的阅读进度和 AI 译文缓存也一起删掉。内置文章不受影响。',
      true, function () {
        var wasReading = readerStem && A_MAP[readerStem] && A_MAP[readerStem].bk === id;
        // 清掉这本书各章的阅读记录,统计里的「已读篇数」也会跟着减。
        Object.keys(A_MAP).forEach(function (stem) {
          if (A_MAP[stem] && A_MAP[stem].bk === id) delete S.articles[stem];
        });
        idbDel('books', id).catch(function () {});
        Object.keys(AI_TR).forEach(function (k) {
          if (k.indexOf('tr:ib:' + id + ':') === 0) {
            delete AI_TR[k];
            idbDel('ai', k).catch(function () {});
          }
        });
        BOOKS = BOOKS.filter(function (b) { return b.id !== id; });
        delete openBooks[id];
        if (wasReading) {
          readerStem = null;
          document.body.classList.remove('reader');
        }
        rebuildA();
        if (S.last_stem && !A_MAP[S.last_stem]) S.last_stem = null;
        saveNow();
        if (current === 'me') renderMe();
        else go('read');
        notify('已删除《' + book.title + '》');
        if (after) after();
      });
  }

  // 单词卡左右滑:跟手三页,落位后按新内容高度升降。
  var sheetPager = {
    on: false, blocked: false, axis: '', x0: 0, y0: 0, dx: 0,
    lastX: 0, lastT: 0, v: 0, w: 0, oldH: 0, scroll: 0,
    curPage: null, track: null, animating: false, heightAnimating: false, seq: 0
  };
  function sheetPagerReduced() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function clearSheetInline() {
    var sheet = $('#sheet');
    sheet.style.transition = '';
    sheet.style.height = '';
    sheet.style.overflow = '';
  }
  function buildSheetSwap() {
    var p = sheetPager, sheet = $('#sheet');
    var srcs = sheetDictSources();
    var cur = sheetWord.src || 'builtin';
    var at = srcs.indexOf(cur);
    if (at < 0) at = 0;
    p.w = sheet.clientWidth;
    p.scroll = sheet.scrollTop;
    var cs = window.getComputedStyle(sheet);
    var padL = parseFloat(cs.paddingLeft) || 0;
    var padR = parseFloat(cs.paddingRight) || 0;
    var prev = srcs[(at - 1 + srcs.length) % srcs.length];
    var next = srcs[(at + 1) % srcs.length];
    var track = document.createElement('div');
    track.className = 'sheet-swap';
    track.style.width = (p.w * 3) + 'px';
    track.style.marginLeft = (-padL) + 'px';
    track.style.marginRight = (-padR) + 'px';
    function makePage(html) {
      var page = document.createElement('div');
      page.className = 'sheet-swap-page';
      page.style.width = p.w + 'px';
      page.style.boxSizing = 'border-box';
      page.style.paddingLeft = padL + 'px';
      page.style.paddingRight = padR + 'px';
      if (html != null) page.innerHTML = html;
      return page;
    }
    var prevPage = makePage(wordSheetHTML(prev));
    var curPage = makePage(null);
    var nextPage = makePage(wordSheetHTML(next));
    track.appendChild(prevPage);
    track.appendChild(curPage);
    track.appendChild(nextPage);
    clearTimeout(sheetSwapTimer);
    sheet.classList.remove('sheet-swap');
    sheet.style.transition = 'none';
    sheet.style.height = p.oldH + 'px';
    sheet.style.overflow = 'hidden';
    sheet.appendChild(track);
    // 把当前卡片原地挪进中间页:节点始终连在文档里,touch 序列不会被浏览器取消。
    var kids = [], n;
    for (n = sheet.firstChild; n; n = n.nextSibling) {
      if (n !== track) kids.push(n);
    }
    for (var i = 0; i < kids.length; i++) curPage.appendChild(kids[i]);
    p.track = track;
    p.curPage = curPage;
    track.style.transform = 'translateX(' + (-p.w) + 'px)';
    sheet.scrollTop = 0;
  }
  function unwrapSheetSwap() {
    var p = sheetPager, sheet = $('#sheet');
    if (p.curPage) {
      while (p.curPage.firstChild) sheet.appendChild(p.curPage.firstChild);
    }
    if (p.track && p.track.parentNode) p.track.parentNode.removeChild(p.track);
    p.track = null;
    p.curPage = null;
  }
  function moveSheetSwap(dx) {
    if (sheetPager.track) {
      sheetPager.track.style.transform = 'translateX(' + (-sheetPager.w + dx) + 'px)';
    }
  }
  function cancelSheetPager() {
    var p = sheetPager, sheet = $('#sheet');
    p.seq++;
    p.on = false;
    p.axis = '';
    p.dx = 0;
    p.v = 0;
    p.animating = false;
    p.heightAnimating = false;
    if (p.track) {
      unwrapSheetSwap();
      sheet.scrollTop = p.scroll;
    }
    p.track = null;
    clearSheetInline();
  }
  function reboundSheetPager() {
    var p = sheetPager;
    if (!p.track) return;
    p.animating = true;
    p.track.style.transition = 'transform 200ms cubic-bezier(.22,.61,.36,1)';
    p.track.style.transform = 'translateX(' + (-p.w) + 'px)';
    var token = ++p.seq;
    setTimeout(function () {
      if (token !== p.seq) return;
      var sheet = $('#sheet');
      unwrapSheetSwap();
      sheet.scrollTop = p.scroll;
      p.animating = false;
      clearSheetInline();
    }, 210);
  }
  function animateSheetHeight(oldH) {
    var p = sheetPager, sheet = $('#sheet');
    p.animating = false;
    p.heightAnimating = true;
    sheet.style.transition = 'none';
    sheet.style.height = oldH + 'px';
    sheet.style.overflow = 'hidden';
    sheet.style.height = 'auto';
    var newH = Math.min(sheet.scrollHeight, window.innerHeight * 0.82);
    sheet.style.height = oldH + 'px';
    void sheet.offsetHeight;
    sheet.style.transition = 'height 200ms cubic-bezier(.22,.61,.36,1)';
    sheet.style.height = newH + 'px';
    var token = ++p.seq;
    setTimeout(function () {
      if (token !== p.seq) return;
      clearSheetInline();
      p.heightAnimating = false;
    }, 230);
  }
  function applySheetSource(dir, instant) {
    var p = sheetPager, sheet = $('#sheet');
    var srcs = sheetDictSources();
    if (!sheetWord || srcs.length < 2) { cancelSheetPager(); return; }
    var cur = sheetWord.shown || sheetWord.src || 'builtin';
    var at = srcs.indexOf(cur);
    if (at < 0) at = 0;
    var next = srcs[(at + (dir > 0 ? 1 : -1) + srcs.length) % srcs.length];
    var shown = dictDisplayFor(sheetWord.head, next).src;
    sheetWord.src = shown;
    sheetWord.shown = shown;
    sheetWord.auto = false;
    p.track = null;
    sheetDirty = true;
    sheet.innerHTML = wordSheetHTML();
    sheet.scrollTop = 0;
    if (instant || sheetPagerReduced()) {
      clearSheetInline();
      p.animating = false;
      return;
    }
    animateSheetHeight(p.oldH);
  }
  function commitSheetPager(dir) {
    var p = sheetPager;
    if (!p.track) { applySheetSource(dir, false); return; }
    p.animating = true;
    var target = dir > 0 ? 2 : 0;
    p.track.style.transition = 'transform 200ms cubic-bezier(.22,.61,.36,1)';
    p.track.style.transform = 'translateX(' + (-target * p.w) + 'px)';
    var token = ++p.seq;
    setTimeout(function () {
      if (token !== p.seq) return;
      applySheetSource(dir, false);
    }, 210);
  }
  $('#sheet').addEventListener('touchstart', function (e) {
    var sheet = $('#sheet'), p = sheetPager;
    p.on = false;
    p.blocked = false;
    p.axis = '';
    if (e.touches.length !== 1 || !sheet.querySelector('.sheet-word')
        || p.animating || sheet.querySelector('.sheet-swap')
        || e.target.closest('button,a,input,textarea,select,label,.sheet-actions,.sheet-ov')) {
      return;
    }
    if (!sheetWord) return;
    if (p.heightAnimating) {
      p.seq++;
      clearSheetInline();
      p.heightAnimating = false;
    }
    var t = e.touches[0];
    if (!t) return;
    if (dictOverride(sheetWord.head)) {
      p.blocked = true;
      p.x0 = t.clientX;
      p.y0 = t.clientY;
      return;
    }
    if (sheetDictSources().length < 2) return;
    p.on = true;
    p.x0 = t.clientX;
    p.y0 = t.clientY;
    p.dx = 0;
    p.v = 0;
    p.lastX = t.clientX;
    p.lastT = Date.now();
    p.w = sheet.clientWidth;
    p.oldH = sheet.getBoundingClientRect().height;
    p.scroll = sheet.scrollTop;
  }, { passive: true });
  $('#sheet').addEventListener('touchmove', function (e) {
    var p = sheetPager;
    if (p.animating) return;
    if (p.blocked || !p.on) return;
    var t = e.touches[0];
    if (!t) return;
    var sheet = $('#sheet');
    if (p.w !== sheet.clientWidth) { cancelSheetPager(); return; }
    var dx = t.clientX - p.x0, dy = t.clientY - p.y0;
    if (!p.axis) {
      if (Math.abs(dx) < SWAP_LOCK && Math.abs(dy) < SWAP_LOCK) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        p.on = false;
        p.axis = 'v';
        return;
      }
      p.axis = 'h';
      if (!sheetPagerReduced()) buildSheetSwap();
    }
    if (p.axis !== 'h') return;
    e.preventDefault();
    p.dx = dx;
    var now = Date.now();
    if (now > p.lastT) p.v = (t.clientX - p.lastX) / (now - p.lastT);
    p.lastX = t.clientX;
    p.lastT = now;
    moveSheetSwap(dx);
  }, { passive: false });
  $('#sheet').addEventListener('touchend', function (e) {
    var p = sheetPager;
    var t = e.changedTouches && e.changedTouches[0];
    if (p.blocked) {
      p.blocked = false;
      if (!t) return;
      var bx = t.clientX - p.x0, by = t.clientY - p.y0;
      if (Math.abs(bx) >= 50 && Math.abs(bx) > Math.abs(by) * 1.5) {
        notify('先点「恢复词典」再切换来源');
      }
      return;
    }
    if (!p.on) return;
    p.on = false;
    if (p.axis !== 'h') { p.axis = ''; return; }
    p.axis = '';
    if (!t) { cancelSheetPager(); return; }
    if (p.w !== $('#sheet').clientWidth) { cancelSheetPager(); return; }
    var dx = t.clientX - p.x0;
    var dir = dx < 0 ? 1 : -1;
    var commit = Math.abs(dx) >= p.w * 0.3
      || (Math.abs(p.v) >= 0.5 && ((dx < 0 && p.v < 0) || (dx > 0 && p.v > 0)));
    if (!commit) {
      if (p.track) reboundSheetPager();
      else { p.dx = 0; p.v = 0; }
      return;
    }
    if (sheetPagerReduced() || !p.track) applySheetSource(dir, sheetPagerReduced());
    else commitSheetPager(dir);
  }, { passive: true });

  var bgPillEl = $('#bgPill');
  if (bgPillEl) bgPillEl.addEventListener('click', bgPillClick);
  $('#sheet').addEventListener('click', function (e) {
    // 更新弹层:下载安装 / 稍后。data-act 的委托在 #view 上,够不到 #sheet。
    var upBtn = e.target.closest('[data-sheet-act="update-download"],'
      + '[data-sheet-act="update-later"]');
    if (upBtn) {
      closeSheet();
      if (upBtn.dataset.sheetAct === 'update-download') downloadLatestPage(false);
      return;
    }
    // 「安装包已就绪」:立即安装走原生;稍后只关面板,页面上的「安装」按钮还在。
    var instBtn = e.target.closest('[data-sheet-act="install-now"],'
      + '[data-sheet-act="install-later"]');
    if (instBtn) {
      var installNow = instBtn.dataset.sheetAct === 'install-now';
      closeSheet();
      if (installNow) {
        if (window.Android && typeof window.Android.installVerified === 'function') {
          window.Android.installVerified();
        } else notify('请在安装版 App 中操作');
      }
      return;
    }
    var folderOk = e.target.closest('[data-folder-ok]');
    if (folderOk) {
      var fi = $('#folderNameInput');
      var name = fi ? fi.value.trim().slice(0, 20) : '';
      if (!name) { notify('收藏夹名字不能为空'); return; }
      var fn = $('#sheet')._folderOk;
      $('#sheet')._folderOk = null;
      closeSheet();
      if (fn) fn(name);
      return;
    }
    var favTo = e.target.closest('[data-fav-to]');
    if (favTo) {
      var target = favTo.dataset.favTo, fstem = favTo.dataset.favStem;
      closeSheet();
      setFavFolder(fstem, target);
      return;
    }
    var onboard = e.target.closest('[data-onboard]');
    if (onboard) {
      var toGuide = onboard.dataset.onboard === 'guide';
      closeSheet();
      if (toGuide) setTimeout(function () { go('set-about'); }, 210);
      return;
    }
    var close = e.target.closest('[data-close]');
    if (close) {
      var afterClose = $('#sheet')._closeAfter;
      $('#sheet')._closeAfter = null;
      closeSheet();
      if (afterClose) setTimeout(afterClose, 210);
      return;
    }
    var keyAct = e.target.closest('[data-key-act]');
    // AI 阅读文章:参数面板 / 方案 / 进度 / 结果 的事件。
    var arAct = e.target.closest('[data-ar-act]');
    if (arAct) {
      if (arHandleAct(arAct)) return;
    }
    var arSeg = e.target.closest('[data-ar-seg]');
    if (arSeg) {
      if (arHandleSeg(arSeg)) return;
    }
    var arChip = e.target.closest('[data-ar-chip]');
    if (arChip) {
      if (arHandleChip(arChip)) return;
    }
    if (keyAct) {
      var inp = $('#aiKeyInput');
      var typed = inp ? inp.value.trim() : '';
      var kind = keyAct.dataset.keyAct;
      if (kind === 'clear') {
        setAiKey('');
        notify('已清除 API Key');
        closeSheet();
        if (current === 'set-data') renderDataSettings();
        return;
      }
      if (kind === 'save') {
        if (!typed || typed.length < 8) { notify('请填入完整的 API Key'); return; }
        setAiKey(typed);
        var afterSave = $('#sheet')._afterKey;
        closeSheet();
        notify('API Key 已保存在本机');
        if (current === 'set-data') renderDataSettings();
        if (afterSave) setTimeout(afterSave, 230);
        return;
      }
      if (kind === 'test') {
        var testKey = typed || aiKey();
        if (!testKey) { notify('先填一个 API Key'); return; }
        showBusy('正在测试连接', '只发一句 OK,确认网络和 Key 能不能用…');
        aiCall([{ role: 'user', content: 'Reply with exactly: OK' }],
          { key: testKey, temperature: 0, max_tokens: 8, timeout: 45000 }).then(function (txt) {
          setAiKey(testKey);
          var afterTest = $('#sheet')._afterKey || null;
          showInfoSheet('连接成功', 'DeepSeek 返回:' + String(txt || '').slice(0, 40), afterTest);
        }).catch(function (err) {
          showErrorSheet('连接失败', err.message || String(err));
        });
        return;
      }
      return;
    }
    var mmAct = e.target.closest('[data-mm-act]');
    if (mmAct) {
      var ma = mmAct.dataset.mmAct;
      if (ma === 'clear') { mmUnbind(); return; }
      var mmInp = $('#mmKeyInput');
      var mmTyped = mmInp ? mmInp.value.trim() : '';
      if (ma === 'test' && !mmTyped) mmTyped = mmToken();
      if (!mmTyped) { notify('先粘贴墨墨 Token'); return; }
      mmBind(mmTyped, ma === 'test');
      return;
    }
    var importAct = e.target.closest('[data-import-act]');
    if (importAct && importAct.dataset.importAct === 'save') { savePendingBook(); return; }
    var transAct = e.target.closest('[data-trans-act]');
    if (transAct) {
      if (transAct.dataset.transAct === 'view') {
        closeSheet();
        showTrans = true;
        if (readerStem) renderReader(readerStem, true);
      } else if (transAct.dataset.transAct === 'bg') {
        // 后台运行:隐藏加载界面继续阅读,浮条可点回进度。
        aiTransBg = true;
        closeSheet();
        showBgPill('trans', 'AI 翻译中 · 查看', aiTransReopen);
      } else if (transAct.dataset.transAct === 'go') {
        aiTranslateArticle(readerStem);
      }
      return;
    }
    var del = e.target.closest('[data-del-book]');
    if (del) { deleteBook(del.dataset.delBook); return; }
    var restore = e.target.closest('[data-restore-book]');
    if (restore) { restoreBuiltinBook(restore.dataset.restoreBook); return; }
    var tocRow = e.target.closest('[data-toc-stem]');
    if (tocRow) {
      var tStem = tocRow.dataset.tocStem;
      closeSheet();
      if (tStem !== readerStem) openReader(tStem, true);
      return;
    }
    var menuAct = e.target.closest('[data-menu-act]');
    if (menuAct) {
      var m = menuAct.dataset.menuAct;
      if (m === 'import-book') { closeSheet(); setTimeout(pickBookFile, 210); }
      else if (m === 'import-rules') copyImportRules();
      else if (m === 'manage-books') { manageBooksSheet(); }
      return;
    }
    var ttsAct = e.target.closest('[data-tts-act]');
    if (ttsAct) {
      var ta = ttsAct.dataset.ttsAct;
      if (ta === 'open') {
        closeSheet();
        if (window.Android && typeof window.Android.ttsOpenSettings === 'function') {
          window.Android.ttsOpenSettings();
        }
      } else if (ta === 'guide-go') {
        closeSheet();
        go('set-voice');
      } else {
        closeSheet();
      }
      return;
    }
    var cf = e.target.closest('[data-confirm]');
    if (cf) {
      var fn = $('#sheet')._confirm;
      if (fn) fn(cf.dataset.confirm === 'yes');
      return;
    }
    var b = e.target.closest('[data-sheet-act]');
    if (!b || !sheetWord) return;
    var act = b.dataset.sheetAct;
    var head = sheetWord.head;
    if (act === 'say') { speakWordOnce(head); return; }
    if (act === 'rel') {
      var relW = b.dataset.w || '';
      if (relW) openWord(relW, false, '', true);
      return;
    }
    if (act === 'back') { wordBackOne(); return; }
    if (act === 'more') {
      sheetWord.more = !sheetWord.more;
      refreshWordSheet();
      return;
    }
    if (act === 'tr' || act === 'redict') { fetchDictMeaning(); return; }
    if (act === 'undict') {
      dropDictOverride(head);
      sheetWord.trFail = false;
      refreshWordSheet();
      return;
    }
    if (act === 'ud-ex') {
      // 只改当前卡片;关闭后按这本词典的例句设置重新开始。
      var exId = udSourceId(sheetWord.src);
      var curEx = sheetWord.showEx != null ? !!sheetWord.showEx
        : udPrefFor(exId).ex === 1;
      sheetWord.showEx = curEx ? 0 : 1;
      refreshWordSheet();
      return;
    }
    if (act === 'ud-more') {
      var moreId = udSourceId(sheetWord.src);
      var sx = sheetWord.showEx != null ? !!sheetWord.showEx
        : udPrefFor(moreId).ex === 1;
      if (!sx) return;
      sheetWord.udMore = sheetWord.udMore || {};
      sheetWord.udMore[b.dataset.i] = 1;
      refreshWordSheet();
      return;
    }
    if (act === 'no') { markUnknown(head); refreshWordSheet(); }
    else if (act === 'known') { markKnown(head); refreshWordSheet(); }
    else if (act === 'ignore') { markIgnored(head); refreshWordSheet(); }
    else if (act === 'mm') {
      if (!mmBound()) return;
      mmEnqueue(head);
      refreshWordSheet();
      return;
    }
    else if (act === 'restore') { restoreWord(head); refreshWordSheet(); }
    else if (act === 'review') {
      var w = head;
      sheetDirty = false;
      closeSheet();
      reviewWord(w);
    } else if (act === 'clear') {
      askConfirm('清除这个词', '把「' + head + '」的遇到次数、阶段和复习进度全部删掉?这个操作不能撤销。', true, function () {
        delete S.words[head];
        dropCaches();
        saveNow();
        refreshCurrentView();
        notify('已清除「' + head + '」');
      });
    }
  });

