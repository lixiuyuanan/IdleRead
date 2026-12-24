  /* ---------------- 句内词性 ---------------- */
  // 只用来给单词卡挑释义:规则保守,拿不准就完全不标,不影响生词判定。
  var POS_NAME = { n: '名词', v: '动词', a: '形容词', adv: '副词',
    prep: '介词', pron: '代词', num: '数词', conj: '连词', int: '感叹词', art: '冠词' };
  function wordSet(s) {
    var o = {};
    s.split(' ').forEach(function (w) { if (w) o[w] = 1; });
    return o;
  }
  var POS_DET = wordSet('the a an this that these those my your his her its our their '
    + 'some any no each every another such many much more most less least several few');
  var POS_PREP = wordSet('of in on at for with from by about into over under between among '
    + 'through during without within against across behind beyond despite except inside '
    + 'outside toward towards upon via like than till once around above below alongside '
    + 'past onto atop throughout after before');
  var POS_MODAL = wordSet('can could will would shall should may might must');
  var POS_NEG = wordSet("cannot can't couldn't shouldn't won't wouldn't don't doesn't "
    + "didn't isn't aren't wasn't weren't haven't hasn't hadn't mustn't needn't daren't "
    + 'not never neither nobody');
  var POS_SUBJ = wordSet('i you we they he she it');
  var POS_OBJ = wordSet('me him her them us you it');
  var POS_BE = wordSet('is are was were be been being am');
  var POS_HAVE = wordSet('have has had do does did');
  // 完成时助动词单独一份:do/does/did 后面接原形,不能按"后面是分词"处理。
  var POS_HAVEAUX = wordSet('have has had');
  var POS_DEG = wordSet('very so too quite rather extremely really equally just purely simply');
  var POS_CONJ = wordSet('and or but nor yet');
  var POS_REL = wordSet('that which who whom whose');
  var POS_SUBJCONJ = wordSet('when while whereas although though unless until since whether');
  var POS_WHEADV = wordSet('where how why there');
  // 动词后面缺宾语的那个成分:back/down/home 这类方向词按副词处理(go home / scale back)。
  var POS_PART = wordSet('back down off out away up home');
  // 夹在中间的时间/程度副词:主谓之间、be 之后、比较级之前都会落到 adv。
  var POS_ADVFIX = wordSet('now then well far much little all both either neither also '
    + 'even here thus instead always never often once again rather just '
    + 'today yesterday tonight nowadays');
  var POS_QUANTPRON = wordSet('one two three most all some none several many few both each');
  var POS_IDIOMPRP = wordSet('according thanks due');   // according to / thanks to / due to 已经介词化
  var POS_STOP = wordSet('the a an this that these those of in on at for with from by about '
    + 'into over under between among through during without within against to can could will '
    + 'would shall should may might must i you we they he she it is are was were be been '
    + 'being have has had do does did and or but if than as so very too also just only not '
    + 'there here');

  // 词典释义按 " / " 分段,每段开头是 n. / v. / a. / adv. 这类词性标签。
  function posKeyOf(tag) {
    var s = String(tag || '').trim();
    // 词性可能只写「n」不带点;补上点再匹配,免得把 "nasty" 这种词当成 n.。
    if (s && s.charAt(s.length - 1) !== '.') s += '.';
    var m = /^(n|vt|vi|v|a|adj|adv|ad|prep|pron|num|conj|int|art|aux|abbr|pl|pref|suff|vbl|phr)\./i.exec(s);
    if (!m) return '';
    var p = m[1].toLowerCase();
    if (p === 'vt' || p === 'vi' || p === 'vbl') return 'v';
    if (p === 'adj' || p === 'ad') return p === 'ad' ? 'adv' : 'a';
    if (p === 'pref') return 'pref';
    if (p === 'suff') return 'suff';
    return p;
  }
  // 单词卡统一用汉字词性标签,不再把 a. / adj. 这类英文缩写直接露给用户。
  var POS_ZH_SHORT = {
    n: '名', v: '动', vt: '动', vi: '动', vbl: '动',
    a: '形', adj: '形', adv: '副', ad: '副',
    prep: '介', pron: '代', num: '数', conj: '连', int: '叹', interj: '叹',
    art: '冠', aux: '助', abbr: '缩', pl: '复', pref: '前',
    suff: '后', phr: '短语', comb: '组', pers: '人', na: '名/形'
  };
  function posShortKey(tag) {
    var s = String(tag || '').trim().toLowerCase()
      .replace(/^[\(\[【]+|[\)\]】]+$/g, '').replace(/\.$/, '');
    if (!s) return '';
    if (Object.prototype.hasOwnProperty.call(POS_ZH_SHORT, s)) return s;
    var k = posKeyOf(s);
    if (k && Object.prototype.hasOwnProperty.call(POS_ZH_SHORT, k)) return k;
    return '';
  }
  // 释义分组和句子词性高亮统一用大类键:vt/vi/vbl→v、adj→a、ad→adv。
  function posCanonKey(k) {
    if (k === 'vt' || k === 'vi' || k === 'v' || k === 'vbl') return 'v';
    if (k === 'a' || k === 'adj') return 'a';
    if (k === 'ad' || k === 'adv') return 'adv';
    if (k === 'interj') return 'int';
    return k;
  }
  function posZhTag(tag) {
    var s = String(tag || '').trim();
    if (!s) return '';
    var parts = s.split(/[\/、]/), out = [], keys = [];
    for (var i = 0; i < parts.length; i++) {
      var k = posShortKey(parts[i]);
      if (!k) continue;
      var z = POS_ZH_SHORT[k];
      if (z && out.indexOf(z) < 0) out.push(z);
      if (keys.indexOf(k) < 0) keys.push(k);
    }
    return out.join('/');
  }
  function posZhKeys(tag) {
    var s = String(tag || '').trim();
    if (!s) return [];
    var parts = s.split(/[\/、]/), keys = [];
    for (var i = 0; i < parts.length; i++) {
      var k = posCanonKey(posShortKey(parts[i]));
      if (k && keys.indexOf(k) < 0) keys.push(k);
    }
    return keys;
  }
  function posLines(def) {
    return String(def || '').split(/\s+\/\s+/).map(function (x) { return x.trim(); })
      .filter(Boolean).map(function (line) {
        return { text: line, pos: posKeyOf(line) };
      });
  }

  /* 词典里真有哪些四大类(带缓存):相邻词互推时也要用,别把释义再解析一遍。 */
  var POS_MJ = {};
  function majors(head) {
    if (!head) return [];
    var c = POS_MJ[head];
    if (c) return c;
    var arr = [];
    posLines(lookup(head)[1]).forEach(function (x) {
      if ((x.pos === 'n' || x.pos === 'v' || x.pos === 'a' || x.pos === 'adv')
        && arr.indexOf(x.pos) < 0) arr.push(x.pos);
    });
    POS_MJ[head] = arr;
    return arr;
  }
  function canMaj(head, g) {
    var arr = majors(head), i;
    for (i = 0; i < arr.length; i++) if (arr[i] === g) return 1;
    return 0;
  }
  /* 形态线索:全是通用后缀/单复数,不列具体单词。 */
  function posPlural(w) {
    return w.length > 3 && /(?:ies|es|s)$/.test(w) && !/(?:ss|us|is|as|os|ous|bus)$/.test(w);
  }
  /* 光加 -s 的不规则复数只能列出来:people Act / when people take 后面照样是谓语。 */
  function posPluralX(w) {
    return posPlural(w) || /^(?:people|men|women|children|feet|teeth|geese|dice|police)$/.test(w);
  }
  function posNounMorph(w) {
    return /(?:tion|sion|ment|ness|ity|ety|ance|ence|ship|hood|ism|ist|dom|cy|ure|er)$/.test(w);
  }
  function posAdjMorph(w) {
    return /(?:ous|ful|less|ive|able|ible|ical|ic|ary|ish|ent|ant|al|ar|ward|wards)$/.test(w);
  }
  function posAdvMorph(w) { return w.length > 4 && /ly$/.test(w); }
  /* 相邻词的粗略类别,只在能确定时给结论,否则空(并列、主谓互推用)。 */
  function roughCls(w, h) {
    if (!w || !h) return '';
    if (canMaj(h, 'adv') && posAdvMorph(w) && !canMaj(h, 'n')) return 'adv';
    if (posPlural(w)) return canMaj(h, 'n') ? 'n' : (canMaj(h, 'v') ? 'v' : '');
    if (posNounMorph(w) && canMaj(h, 'n') && !/(?:ing|ed)$/.test(w)) return 'n';
    if (posAdjMorph(w) && canMaj(h, 'a')) return 'a';
    if (/(?:ize|ise|ify)$/.test(w) && canMaj(h, 'v')) return 'v';
    if (canMaj(h, 'n') && !canMaj(h, 'v') && !canMaj(h, 'a') && !canMaj(h, 'adv')) return 'n';
    if (canMaj(h, 'v') && !canMaj(h, 'n') && !canMaj(h, 'a')) return 'v';
    if (canMaj(h, 'a') && !canMaj(h, 'n') && !canMaj(h, 'v')) return 'a';
    return '';
  }

  // 评测台用:带 posdebug 参数才留痕,正常启动只是两个模块内变量。
  var POS_DEBUG = /[?&]posdebug=1/.test(location.search);
  var POS_TRACE = null;

  /* 判断一个词在句中的词性:先按标点/虚词切出名词短语,看这个词是中心词还是定语,
     再用助动词/be/have/限定词/介词/所有格/wh/连字符这些通用线索定位,最后才看后缀。
     候选只允许词典里真有的四大类;0 分或平分就弃权。 */
  function guessPos(sent, word) {
    var txt = String(sent || ''), toks = [], m, i;
    // 每次调用都先清掉上一次的痕迹,弃权时才不会看到旧数据。
    if (POS_DEBUG) POS_TRACE = null;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(txt))) {
      toks.push({ w: m[0], h: headOf(m[0]), a: m.index, b: m.index + m[0].length });
    }
    if (toks.length < 2) return '';
    // 卡片传进来的是 head,不能再引理一次:building→build、laying→lay 这类二次还原
    // 会让下面的匹配落空。先按原词找,找不到才走 headOf。
    var head = String(word || '').toLowerCase().trim().replace(/’/g, "'").replace(/'s$/, '');
    var at = -1;
    for (i = 0; i < toks.length; i++) if (toks[i].h === head) { at = i; break; }
    if (at < 0) {
      head = headOf(word);
      for (i = 0; i < toks.length; i++) if (toks[i].h === head) { at = i; break; }
    }
    if (at < 0) return '';
    var low = function (j) {
      // 弯引号先换成直引号:can’t / who’s 在词表里是按 ASCII 撇登记的,不换就查不到。
      return toks[j] ? toks[j].w.toLowerCase().replace(/[^a-z'’]/g, '').replace(/’/g, "'") : '';
    };
    // 两个词之间的原文:标点算小句边界,单个连字符算复合词接缝。
    var gap = function (j) {
      return (j > 0 && toks[j]) ? txt.slice(toks[j - 1].b, toks[j].a) : ' ';
    };
    var w = low(at), prev = low(at - 1), next = low(at + 1), prev2 = low(at - 2);
    var isCmp = /^(more|most|less|least)$/.test(w);   // 级别标记,不是限定词也不是形容词
    // 每次调用都先留个空壳,免得提前返回时看到上一次的痕迹。
    if (POS_DEBUG) POS_TRACE = { w: w, head: head, at: at, early: '',
      ctx: [prev2, prev, w, next, low(at + 2)].join(' ') };
    if (!w || POS_STOP[w]) return '';
    var dbg = function (why) { if (POS_DEBUG) POS_TRACE.early = why; };
    // 介词化的短语、代词化的量词、从句连词:这些位置不该给 n/v/a/adv。
    if (POS_IDIOMPRP[w] && next === 'to') { dbg('idiom'); return ''; }
    if (POS_QUANTPRON[w] && next === 'of') { dbg('quant'); return ''; }
    if (POS_SUBJCONJ[w]) { dbg('conj'); return ''; }
    var avail = {};
    var mj = majors(head);
    for (i = 0; i < mj.length; i++) avail[mj[i]] = 1;
    if (!avail.n && !avail.v && !avail.a && !avail.adv) return '';
    var isFun = function (j) {
      var t = low(j);
      if (!t) return true;
      if (POS_STOP[t] || POS_DET[t] || POS_PREP[t] || POS_MODAL[t] || POS_NEG[t] || POS_BE[t]
        || POS_HAVE[t] || POS_CONJ[t] || POS_SUBJ[t] || POS_OBJ[t] || POS_REL[t]
        || POS_WHEADV[t] || POS_SUBJCONJ[t] || POS_IDIOMPRP[t]) return true;
      if (/'s$|’s$/.test(toks[j].w.toLowerCase()) && !POS_SUBJ[t]) return true;
      return roughCls(t, toks[j].h) === 'adv';
    };
    var punctAt = function (j) {
      return /[,.;:!?"'“”‘’()\[\]—–…]/.test(gap(j));
    };
    var isBoundary = function (j) { return isFun(j) || (j > at && punctAt(j)); };
    // 动词后的小品词按副词处理(scale back / bring down / carved out / top-down)。
    if (POS_PART[w] && avail.adv && prev && !isFun(at - 1)) return 'adv';
    // 所有格:光秃秃的 '(scientists')或 's 结尾。剥掉 's 剩下代词/助动词时是缩写
    // (it's / who's),不是所有格——搞混会漏掉 who's producing 这种进行时。
    var possStem = /'s$/.test(prev) ? prev.replace(/'s$/, '') : '';
    var contraction = !!possStem && (POS_SUBJ[possStem] || POS_REL[possStem]
      || POS_BE[possStem] || POS_HAVE[possStem] || POS_MODAL[possStem]);
    // 结尾撇号不再被 WORD_RE 吃进词里(scientists’ 只剩 scientists),改看两词之间的原文。
    // 词缝里的 ’ 也可能是引号的右半边:前面还有没合上的单引号,这一撇就是闭合不是所有格。
    // ‘desire paths’—or ‘desire lines’—these 这种跨词的引号,靠相邻一个词看不出来。
    var openQuote = function (j) {
      var n = 0, k, q, g, ch;
      for (k = 1; k < j; k++) {
        g = gap(k);
        for (q = 0; q < g.length; q++) {
          ch = g.charAt(q);
          if (ch === '‘') n++;
          else if (ch === '’') { if (n > 0) n--; }
          else if (ch === "'") { if (n > 0) n--; else n++; }
        }
      }
      return n;
    };
    var aposPrev = at > 0 && /^[’']/.test(gap(at)) && !openQuote(at);
    // 这一撇确实是引号的右半边时,前一个词是引号里的标题,不是复数主语。
    var quoteEnd = at > 0 && /^[’']/.test(gap(at)) && !!openQuote(at);
    var possPrev = aposPrev || (possStem !== '' && !contraction);
    // 主语后面挂助动词缩写:i've found / we'll see / she'd rather。
    // 've 'll 'd 后面必定是动词词形,'m 're 相当于 be。
    var clitic = (function () {
      var mm = /'(ve|re|m|ll|d|s)$/.exec(prev);
      if (!mm || mm.index === 0) return '';
      var stem = prev.slice(0, mm.index);
      return (POS_SUBJ[stem] || POS_REL[stem] || POS_BE[stem] || POS_HAVE[stem]
        || POS_MODAL[stem]) ? mm[1] : '';
    })();
    var hardAux = clitic === 've' || clitic === 'll' || clitic === 'd';
    // 's 缩写两头跑:who's producing 是 has/进行,it's good / there's another 是 be。
    // 后面那个词真是分词形态(ing 或词典里对不上原形)才当 has,否则按 be。
    var nextPart = /ing$/.test(next) || (!!next && headOf(next) !== next
      && /(?:ed|d|t|n|en)$/.test(next));
    var cliticBe = clitic === 're' || clitic === 'm' || (clitic === 's' && !nextPart);
    // more/most/less/least 挂在名词前是比较级标记,不是限定词。
    var prevCmp = /^(?:more|most|less|least)$/.test(prev);
    // 光杆所有格复数(victorians' makes up):撇号落在词与词之间,词形本身就是复数。
    var prevPlural = posPluralX(prev);
    // be/have 和分词之间常夹一个副词:is now found / has long been。
    // 逗号后面的副词是评述全句的(Ultimately, desire paths),不算这种夹心结构。
    var midAdv = (POS_ADVFIX[prev] || posAdvMorph(prev)) && !punctAt(at);
    // 副词后面又跟一个副词/比较级标记时,它修饰的是后面那个词(energy use far more sustainable)。
    var advChain = midAdv && !!next && (POS_ADVFIX[next] || POS_DEG[next] || isCmp || posAdvMorph(next));
    var advBefore = midAdv && !advChain;
    var bePrev = POS_BE[prev] || (midAdv && POS_BE[prev2]) || cliticBe;
    var havePrev = POS_HAVE[prev] || (midAdv && POS_HAVE[prev2]) || hardAux;
    // where/how/why 引导从句时就是关系副词;只有被限定词撑着(the where and when)才是名词。
    if (POS_WHEADV[w] && avail.adv && !(POS_DET[prev] || possPrev || posPlural(w))) return 'adv';
    // 往右收集连续实词:段内最后一个通常是中心名词,前面的都是定语。
    var end = at;
    while (end + 1 < toks.length && !isBoundary(end + 1)) end++;
    var isHead = (end === at), after = low(end + 1);
    var prevReal = at > 0 && !isFun(at - 1);
    var nextReal = at + 1 < toks.length && !isFun(at + 1);
    // 量词代词化:限定词撑着后面却没宾语(quite a few)、或者直接当主语接情态动词(one must),
    // 这种不是四大类里的任何一类,弃权。
    // 介词后面的 all/both 带逗号(After all,)、或者后面不接名词的 one(no one / past one)
    // 同样是代词/固定短语,该弃权。
    if (POS_QUANTPRON[w] && ((POS_DET[prev] && !nextReal) || POS_MODAL[next]
      || (POS_PREP[prev] && at > 0 && punctAt(at + 1))
      || ((POS_DET[prev] || POS_PREP[prev]) && !posPlural(next) && !POS_DET[next]
        && roughCls(next, toks[at + 1] ? toks[at + 1].h : '') !== 'n'))) {
      dbg('quantPron'); return '';
    }
    // 句子开头的光杆介词插入语(Of course, / For example,):整块是状语,别按中心名词判。
    if (POS_PREP[prev] && !POS_DET[prev2] && !possPrev && isHead && !nextReal
      && (at === 1 || punctAt(at - 1)) && at > 0 && punctAt(at + 1)) {
      dbg('prepSet'); return '';
    }
    // 介词表里的词直接管着宾语(half past seven / feel like a personal attack),
    // 而自己前面没有冠词/所有格撑着(the past / the like)时,它就是介词——四大类装不下,弃权。
    if (POS_PREP[w] && prevReal && !POS_DET[prev] && !possPrev
      && (nextReal || POS_DET[next] || POS_OBJ[next])) {
      dbg('prepUse'); return '';
    }
    var sc = { n: 0, v: 0, a: 0, adv: 0 };
    var pg = prev ? roughCls(prev, toks[at - 1].h) : '';
    var ng = next ? roughCls(next, toks[at + 1].h) : '';
    var coord = (POS_CONJ[prev] && prev2) ? roughCls(prev2, toks[at - 2].h) : '';
    // 单数名词主语 + 第三人称单数谓语(The fire burns brightly / Water boils at...)。
    // -s 词同时可能是复数名词,这里只在前面确实是单数主语名词时给动词加分。
    var prevNounHead = at > 0 ? toks[at - 1].h : '';
    var subjHeadCtx = at === 1 || !prev2 || POS_DET[prev2] || possPrev
      || canMaj(toks[at - 2].h, 'a') || canMaj(toks[at - 2].h, 'n');
    var singSubj = prevReal && !!prevNounHead && canMaj(prevNounHead, 'n')
      && !posPluralX(prev) && !POS_DET[prev] && !possPrev && subjHeadCtx
      && !(POS_PREP[prev2] && !POS_DET[prev2]);
    var thirdS = /s$/.test(w) && !/(?:ss|us|is|as|os)$/.test(w)
      && headOf(w) !== w && canMaj(headOf(w), 'v');
    if (thirdS && singSubj) sc.v += 5;
    // that 既可能是指示限定词也可能是关系代词:前面是实词(或逗号)时是从句引导词,
    // 后面的词就不该享受"限定词后接名词"的加分。
    var relThat = prev === 'that' && at > 1 && !isFun(at - 2);
    var dashL = /-$/.test(gap(at));          // 复合词右半边:carbon-negative
    var dashR = at + 1 < toks.length && /^-/.test(gap(at + 1));   // 左半边:top-down
    /* --- 动词:谓语 / 不定式 / 完成 / 被动 / 带宾语的 -ing --- */
    // 词典里对不上原形 = 屈折形式(found/built/grown),be 后面是分词而不是表语形容词。
    var infl = !!w && headOf(w) !== w && !posPlural(w);
    // "those planned by ..." 是省了关系代词的被动从句,不是"限定词+名词"。
    var partPassive = infl && next === 'by';
    // 分词形态:词典里对不上原形(found/been/grown)或过去式尾。
    // nothing/ceiling 这类词典原形不是分词,have 后面只有长成这样才是完成时。
    var partForm = infl || /(?:ed|d|t)$/.test(w);
    // 这几条是硬语法线索(不定式、助动词、关系代词、复数主语后面必有谓语),
    // 给到 5 分才压得过"段首名词/定语"那些统计性加分。
    // be 后面接 to 是"主语+系表+不定式"(was shocked to learn),不是动词。
    // to 和动词之间夹个副词也算(to seamlessly cover),但复数词不可能是原形(to silly mistakes)。
    // to 后面只剩介词或什么都没有(go to school / go to bed)时,to 是介词,后面是名词。
    // 反过来,next 才是 to 时:只有 to 前面那个词自己能当主语,后面这个才是动词原形;
    // "leads smart people to develop" 里的 people 前面挂着定语,它是被不定式修饰的名词。
    var prevGoverned = prevReal && !!prev2 && !POS_SUBJ[prev2] && !POS_MODAL[prev2]
      && !POS_NEG[prev2] && !POS_HAVE[prev2] && !POS_DET[prev2] && !POS_CONJ[prev2]
      && !POS_PREP[prev2] && !POS_REL[prev2] && !posPluralX(prev2) && !/(?:ed|ing)$/.test(prev2);
    var toInf = prev === 'to' && !!next && !POS_PREP[next];
    if ((next === 'to' && !bePrev && !POS_DET[prev] && !possPrev && !prevGoverned) || toInf
      || (advBefore && prev2 === 'to' && !posPlural(w))
      || POS_MODAL[prev] || POS_NEG[prev]) sc.v += 5;
    if (havePrev && partForm) sc.v += 4;
    if (clitic === 'll' || clitic === 'd') sc.v += 5;       // we'll see / she'd rather
    if (POS_OBJ[prev] && nextReal) sc.v += 5;               // make us fade away
    if (POS_SUBJ[prev]) sc.v += 4;                            // i think / we must
    if (POS_REL[prev] && (prev !== 'that' || relThat)) sc.v += 5;
    if (contraction && !cliticBe) sc.v += 4;             // who's producing / it's coming
    // 复数主语后面通常是谓语;固定副词(now/then 这类)除外。
    // 主语和谓语之间夹个副词时要往前多看一个词(walkers consistently deviate)。
    // 后面是虚词时不算"宾语",但从句引导词(where/when/that)、程度副词/比较级
    // (delays matter so acutely)、介词短语(deviate from formal walkways)后面照样是谓语。
    var nextClausal = !!(next && (POS_WHEADV[next] || POS_SUBJCONJ[next] || POS_REL[next]));
    var subjIdx = (advBefore && at > 1 && !isFun(at - 2)) ? at - 2 : at - 1;
    var subjWord = subjIdx > 0 ? low(subjIdx) : '';
    var subjPre = subjIdx > 0 ? low(subjIdx - 1) : '';
    // 名词短语的尾巴:整段最后一个实词是限定词开头或复数名词,这段就是"定语+中心名词"。
    var npTail = !isHead && (POS_DET[low(end)] || posPluralX(low(end)));
    // 主语自己前面挂着副词时(often takes place),那个 -s 是第三人称单数而不是复数名词。
    if (((subjIdx === at - 1 && prevReal) || advBefore)
      && posPluralX(/'$/.test(subjWord) ? subjWord.replace(/'$/, '') : subjWord)
      && !(POS_ADVFIX[subjPre] || posAdvMorph(subjPre))
      && (nextReal || nextClausal || POS_DEG[next] || POS_ADVFIX[next] || posAdvMorph(next)
        || (POS_PREP[next] && at + 2 < toks.length && !isFun(at + 2)))
      && !(npTail && avail.a && !infl) && !POS_ADVFIX[w] && !posAdvMorph(w)) sc.v += 5;
    // 单数主语 + 动词第三人称单数(praise leads smart people):-s 词对不上原形、
    // 前面是光杆单数名词、后面整段又是名词短语时,它是谓语动词,不是复数名词。
    if (/s$/.test(w) && headOf(w) !== w && npTail && canMaj(headOf(w), 'v')
      && prevReal && !POS_DET[prev] && !possPrev && !posPluralX(prev)
      && canMaj(toks[at - 1].h, 'n') && !canMaj(toks[at - 1].h, 'a')) sc.v += 5;
    // 主语+谓语+复数宾语(i play games / engineers develop techniques):
    // 前一个词自己挂在主语/情态/过去式动词后面且是原形,这个复数词只能是宾语。
    var prevVerb = prevReal && !posPluralX(prev) && !POS_DET[prev] && !possPrev && !POS_ADVFIX[prev]
      && headOf(prev) === prev && canMaj(toks[at - 1].h, 'v')
      && at > 1 && (POS_SUBJ[prev2] || POS_MODAL[prev2] || POS_NEG[prev2] || POS_REL[prev2]
        || POS_HAVE[prev2] || posPluralX(prev2) || /ed$/.test(prev2));
    if (prevVerb && posPlural(w) && avail.n) sc.n += 5;
    if (bePrev) {
      if (next === 'to' && !/ing$/.test(w) && avail.a) sc.a += 4;   // was shocked to learn
      else if (/ing$/.test(w) || infl) sc.v += 4;           // is now entering / is now found
      else if (/ed$/.test(w)) sc.v += 4;
      else if (!POS_ADVFIX[w]) sc.a += 4;                   // work is complex
    }
    if (next === 'by' && (/(?:ed|d|t)$/.test(w) || infl)) sc.v += 4;   // 被动的施事由 by 引出
    if (/ing$/.test(w) && (!prev || POS_PREP[prev] || POS_SUBJCONJ[prev]
      || (POS_CONJ[prev] && coord === 'v') || midAdv)) sc.v += 4;
    // 逗号后孤零零一个 -ing:伴随状语,不是名词(thrives on ..., limiting emissions)。
    if (/ing$/.test(w) && at > 0 && punctAt(at) && !isFun(at - 1)) sc.v += 4;
    if (advBefore) { sc.v += 3; sc.a += 2; }                 // often takes / deeply worried
    // 主语 + 夹心副词 + 原形动词(i often talk / and even live longer):副词后面等着谓语。
    if (advBefore && avail.v && !infl && !posPlural(w)
      && (POS_SUBJ[prev2] || POS_MODAL[prev2] || POS_NEG[prev2] || POS_REL[prev2]
        || POS_CONJ[prev2] || posPluralX(prev2))) sc.v += 4;
    // 句首评述副词后面跟一个原形动词再接副词:Yet look closely at...(祈使句)。
    if (midAdv && advChain && avail.v && !possPrev && !POS_DET[prev2]) sc.v += 3;
    // 并列谓语:and/or 后面那个 -ed/-ing 形式,和前面那个动词同级(erected..., or posted signs)。
    if (POS_CONJ[prev] && (/(?:ing|ed)$/.test(w) || infl) && nextReal) sc.v += 4;
    // 并列谓语另一种写法:and/or 后面是原形,后面要么直接挂状语(and finish at four),
    // 要么带着自己的宾语(or play basketball with them)。
    var coordVerb = POS_CONJ[prev] && avail.v && !infl && !posPlural(w) && !posNounMorph(w)
      && !posAdjMorph(w) && (POS_PREP[next] || POS_PART[next] || POS_ADVFIX[next]
        || posAdvMorph(next)
        || (nextReal && (POS_PREP[low(at + 2)] || POS_DET[low(at + 2)] || POS_OBJ[low(at + 2)])));
    if (coordVerb) sc.v += 4;
    // 名词+形容词+名词:形容词不会被名词修饰,所以中间这个是谓语(demand significant amounts)。
    // 段尾得真是名词,否则是 energy use far more sustainable 这种副词接在后面的情况。
    if (!isHead && ng === 'a' && prevReal && pg !== 'a' && !posAdjMorph(w) && !coord
      && (posPlural(low(end)) || roughCls(low(end), toks[end].h) === 'n')) sc.v += 4;
    if (at === 0 && (/(?:ed|d|t)$/.test(w) || infl) && !possPrev) sc.v += 3;  // Known to urbanists, ...
    // 前一个是限定式过去式动词(前面跟着主语/助动词,或者自己就是句首),
    // 后面挂个 -ing 是它的补足语(i started posting them),不是名词。
    var prevFinite = /ed$/.test(prev) && !POS_CONJ[prev] && !POS_DET[prev]
      && (at > 1 ? (POS_SUBJ[prev2] || POS_MODAL[prev2] || POS_NEG[prev2] || POS_HAVE[prev2]
        || POS_REL[prev2] || POS_BE[prev2] || prevPlural) : true);
    if (prevFinite && /ing$/.test(w)) sc.v += 4;
    // 谓语+宾语:前面是实义主语、后面跟着限定词/宾格/复数名词。
    // 前面自己就是谓语(rel/modal/aux/主语代词/分词/to 后的原形)时,这个词是宾语(wire fences、use power)。
    var prevIsVerb = at > 1 && (POS_REL[prev2] || POS_MODAL[prev2] || POS_NEG[prev2]
      || POS_HAVE[prev2] || POS_BE[prev2] || POS_SUBJ[prev2] || prev2 === 'to'
      || /(?:ing|ed)$/.test(prev));
    if (isHead && prevReal && pg !== 'n' && !prevIsVerb
      && (POS_DET[next] || POS_OBJ[next] || posPlural(next))) sc.v += 3;
    // -and/or 之后紧跟 -ate/-ize 这类纯动词形:并列谓语(designate)。
    if (/(?:ize|ise|ify|ate)$/.test(w) && avail.v && (POS_CONJ[prev] || POS_REL[prev]
      || POS_SUBJ[prev] || POS_MODAL[prev] || POS_NEG[prev]
      || (prevReal && posPlural(prev)))) sc.v += 5;
    /* --- 名词:名词短语的中心词 --- */
    if (isHead) {
      // have/has/had 后面不成分词的光杆词是宾语(had fun),不是动词。
      if (POS_HAVEAUX[prev] && !partForm && avail.n) sc.n += 4;
      if ((POS_DET[prev] && !relThat && !partPassive && !prevCmp) || (possPrev && !partPassive)
        || pg === 'a') sc.n += 4;
      if (POS_PREP[prev] || prev === 'to') sc.n += 3;      // into action / go to school
      if (after && (POS_PREP[after] || POS_REL[after] || POS_BE[after]
        || POS_HAVE[after] || POS_MODAL[after]) && !(POS_PREP[prev] && POS_PREP[next])) {
        sc.n += 3;  // the hope that / amount of
      }
      if (!after) sc.n += 2;
      // the + 程度副词 + X:形容词名词化(At the very least)。
      if (POS_DEG[prev] && POS_DET[prev2]) sc.n += 5;
      if (prevReal && sc.v < 3) sc.n += 3;                  // 复合名词中心词:campus landscape
      if (coord && !coordVerb) sc[coord] += 3;              // 并列项跟着前一项走
      // 名词 + to 不定式(the way to do):词典里没动词大类,那它就是名词。
      if (next === 'to' && !avail.v && !bePrev) sc.n += 3;
    } else {
      sc.n += 2;
    }
    // 自带所有格尾巴的词一定是名词(10 minute's break)。
    var selfStem = /'s$|’s$/.test(toks[at].w) ? w.replace(/'s$|’s$/, '') : '';
    if (!!selfStem && !(POS_SUBJ[selfStem] || POS_REL[selfStem] || POS_BE[selfStem]
      || POS_HAVE[selfStem] || POS_MODAL[selfStem]) && avail.n) sc.n += 5;
    // 限定词/介词/to + 形容词 + 复数名词:中心名词是复数,不是比较级尾巴(a few mistakes)。
    if (!isHead && posPlural(w) && avail.n && pg === 'a'
      && (POS_DET[prev2] || POS_PREP[prev2] || prev2 === 'to' || prevCmp)) sc.n += 5;
    if (posPlural(w) && ng === 'v') sc.n += 4;      // millions of pedestrians navigate
    // 一串复数并列;引号刚合上的那个词是标题不是并列主语('Smiling Victorians' makes up)。
    if (posPlural(w) && prevReal && posPlural(prev) && !quoteEnd) sc.n += 5;
    if (at > 0 && /^[A-Z]/.test(toks[at].w) && isHead && !isFun(at - 1)) sc.n += 3;
    if (posNounMorph(w) && !infl && (isHead || !avail.a)) sc.n += 2;
    // 复合词左半边:后面接名词的高/净/反(night-、high-)是修饰语,接小品词的(top-down)是名词。
    if (dashR) {
      if (avail.a && !POS_PART[next]) sc.a += 5; else sc.n += 4;
    }
    // 紧贴在复数/名词前面、词典里同时有动词大类的光杆词是名词作定语(desire paths / wire fences),
    // 不是谓语;前面自己就是复数主语时也不行(engineers develop techniques 是谓语+宾语)。
    // 前面是虚词时更不可能是定语:主语代词后面是谓语(i play games),连词后面也是(or play)。
    // 所有格撑着的不算复数主语:The farmers' market 里的 farmers' 是定语,不是主语。
    // 有 a. 大类的(old paper / human movement)交给下面形容词那条,这里不碰;
    // to 后面是动词原形(to use power),-ing 直接带宾语是分行结构(limiting emissions)。
    if (!isHead && prevReal && avail.v && !avail.a && prev !== 'to' && !/ing$/.test(w)
      && !posAdjMorph(w) && !advBefore && (!posPlural(prev) || possPrev) && !POS_SUBJ[prev]
      && !POS_CONJ[prev] && (posPlural(next) || ng === 'n')) sc.n += 5;
    /* --- 形容词:定语位置,或有程度副词/be 撑着 --- */
    // more/most 后面跟形容词时是比较级(become more human),这条要先定,免得被定语加分抢走。
    var cmpAdv = isCmp && avail.adv && next && !posPlural(next) && !POS_DET[next]
      && !POS_PREP[next] && (ng === 'a' || ng === 'adv' || posAdjMorph(next)
        || posAdvMorph(next) || (toks[at + 1] && canMaj(toks[at + 1].h, 'a')));
    if (!isHead) {
      if (avail.a && !(isCmp && cmpAdv) && !(advBefore && avail.v && !infl && !posPlural(w))) sc.a += 4;
      else if (sc.v < 3 && !advBefore) sc.n += 3;
    }
    // 往回找最近的 be:中间只允许限定词和虚词(i'm 13 years old)。
    var beAhead = false;
    for (var bi = at - 2; bi >= 0 && bi > at - 5; bi--) {
      var bj = low(bi);
      if (POS_BE[bj] || /'(m|re|s)$/.test(bj)) { beAhead = true; break; }
      if (!POS_DET[bj] && !isFun(bi)) break;
    }
    // 数量短语后面的表语形容词(i'm 13 years old)。
    if (beAhead && isHead && avail.a && posPlural(prev) && !nextReal) sc.a += 4;
    if (dashL && avail.a && !POS_PART[w]) sc.a += 4;
    if (POS_DEG[prev] && !isCmp) sc.a += 4;
    if (prevCmp && avail.a) sc.a += 4;                       // more human / most efficient
    if (posAdjMorph(w)) sc.a += 2;
    if (/est$/.test(w) && POS_DET[prev]) sc.a += 3;
    if (coord === 'a' && /(?:ing|ed)$/.test(w) && avail.a) sc.a += 5;   // awkward and frustrating
    // 介词后面光秃秃一个 -ing 是动名词(preoccupied with looking for),不是名词。
    if (/ing$/.test(w) && infl && POS_PREP[prev] && !POS_DET[prev2] && !possPrev) sc.n = 0;
    /* --- 副词 --- */
    if (posAdvMorph(w)) sc.adv += 2;
    if (POS_ADVFIX[w] && avail.adv) {
      if (at === 0 || bePrev || havePrev || POS_MODAL[prev] || POS_NEG[prev]
        || POS_CONJ[prev]) sc.adv += 5;
      if (prevReal && nextReal) sc.adv += 5;          // 夹在主谓之间
      if (POS_DET[next] || POS_DEG[next] || ng === 'adv' || ng === 'v') sc.adv += 3;
      if (POS_PREP[next] && prevReal) sc.adv += 3;   // both in their labs
      if (after === 'and' || after === 'or') sc.adv += 3;   // both ... and
    }
    // at/in + half + past:时间说法里的 half 是副词(at half past seven)。
    if (POS_PREP[prev] && POS_PREP[next] && avail.adv && !POS_DET[prev2] && !possPrev) sc.adv += 5;
    // 动词后面紧跟介词的光杆词是方式副词:must think hard about...
    // 词典里没有名词大类、前面又确实是动词(情态/助动词/主语代词之后)才敢这么判;
    // 后面直接跟 be/助动词的是从句成分(transforming what was once),不是副词。
    if (avail.adv && !avail.n && prevReal && !nextReal && !POS_DET[next]
      && !POS_BE[next] && !POS_HAVE[next] && !POS_MODAL[next] && !POS_NEG[next]
      && (POS_MODAL[prev2] || POS_HAVE[prev2] || POS_SUBJ[prev2] || POS_REL[prev2]
        || roughCls(prev, toks[at - 1].h) === 'v')) sc.adv += 4;
    // more/most/less/least 后面不是名词时是级别标记,不是限定词(more human)。
    if (cmpAdv) sc.adv += 5;
    if (nextReal && /(?:ing|ed)$/.test(next) && ng === 'v') sc.adv += 3;  // well spent
    if (POS_DEBUG) {
      POS_TRACE = { w: w, head: head, at: at, isHead: isHead, after: after, mj: mj.join('/'),
        prev: prev, next: next, prev2: prev2, end: end, pg: pg, ng: ng, coord: coord,
        relThat: relThat, dashL: dashL, dashR: dashR, possPrev: possPrev, midAdv: midAdv,
        bePrev: bePrev, havePrev: havePrev, prevReal: prevReal, nextReal: nextReal, infl: infl,
        clitic: clitic, prevCmp: prevCmp, prevPlural: prevPlural, prevFinite: prevFinite,
        cmpAdv: cmpAdv, partForm: partForm,
        ctx: [prev2, prev, w, next, low(at + 2)].join(' '),
        sc: { n: sc.n, v: sc.v, a: sc.a, adv: sc.adv } };
    }
    var best = '', bestN = 0, tie = false;
    ['n', 'v', 'a', 'adv'].forEach(function (g) {
      if (!avail[g]) return;
      if (sc[g] > bestN) { best = g; bestN = sc[g]; tie = false; }
      else if (sc[g] === bestN && sc[g] > 0) tie = true;
    });
    if (bestN < 3) { dbg('weak'); return ''; }
    if (tie) { dbg('tie'); return ''; }
    return best;
  }
  function tagset() {
    var m = mode();
    if (m === 'rank') return null;
    // 空数组也是有效设定(小学档只认基础词),别用 || 回落到 zk。
    return TAG_MODES[m] ? TAG_MODES[m] : TAG_MODES.zk;
  }
  function isLearning(word) {
    var m = mode();
    var tags = tagsOf(word), i, k;
    if (m === 'advanced') {
      // 求索:只划没进任何分级表的词;ky/toefl/gre 这些有档可依的不算。
      for (i = 0; i < tags.length; i++) if (TIER_ORDER.indexOf(tags[i]) >= 0) return false;
      return true;
    }
    var want = GOAL_TIER[m];
    if (!want) return false;
    var ti = TIER_ORDER.indexOf(want), hitGoal = false;
    for (i = 0; i < tags.length; i++) {
      k = TIER_ORDER.indexOf(tags[i]);
      if (k < 0) continue;
      if (k < ti) return false;      // 更低档已包含,不算本档新词
      if (k === ti) hitGoal = true;
    }
    return hitGoal;
  }
  function mode() {
    var m = S && S.settings.known_mode;
    return (m === 'rank' || TAG_MODES[m]) ? m : 'zk';
  }
  function knownRank() {
    return clamp(parseInt(S && S.settings.known_rank, 10) || 1400, 500, 20000);
  }

  function isKnown(word) {
    var h = headOf(word);
    var hit = knownCache.get(h);
    if (hit !== undefined) return hit;
    var val = computeKnown(h);
    knownCache.set(h, val);
    return val;
  }

  function computeKnown(h) {
    var rec = S.words[h];
    if (rec) {
      var st = +rec.st || 0;
      if (st === IGNORED || st === WELLKNOWN) return true;
      if (+rec.no) return false;
    }
    if (isProper(h)) return true;
    var inTable = inTableOf(h);
    if (rec) {
      var chk = +rec.chk || 0, pas = +rec.pass || 0;
      var graduated = chk ? (pas >= Math.max(3, chk * 2)) : (pas >= 3);
      if (chk > 0 && !inTable && !graduated) return false;
      if (pas >= 3) return true;
    }
    return inTable;
  }

  /* 词表判定:词频保底 ∪ 累积考试标签。派生词带自己的词条却没带标签时
     (traveling / cancelled),退一步查去掉词尾的原形。 */
  function inTableOf(h) {
    var cands = [h].concat(stemVariants(h).filter(function (c) { return c !== h; }));
    var rankMode = mode() === 'rank';
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i], rank = rankOf(c);
      if (rankMode) {
        if (rank && rank <= knownRank()) return true;
        continue;
      }
      if (rank && rank <= KNOWN_FLOOR) return true;
      var want = tagset(), tags = tagsOf(c);
      for (var j = 0; j < tags.length; j++) {
        if (want.indexOf(tags[j]) >= 0) return true;
      }
    }
    return false;
  }

  function hiTag(word) {
    var key = String(word || '').toLowerCase();
    var hit = hiCache.get(key);
    if (hit !== undefined) return hit;
    var tag = computeHiTag(word);
    hiCache.set(key, tag);
    return tag;
  }
  function computeHiTag(word) {
    var rec = S.words[headOf(word)];
    if (!rec) {
      if (isKnown(word)) return '';
      if (isProper(headOf(word))) return '';
      // 大写开头又没点过的词,多半是人名/地名。词典对 Wendy 这类名字的
      // 词频不可靠,靠大小写兜一下,免得正文里一半名字都带虚线。
      if (/^[A-Z]/.test(word) && word.length > 1) return '';
      if (isLearning(word)) return 'learn';
      var r = rankOf(word);
      return (!r || r > HINT_RANK) ? 'hint' : '';
    }
    if (+rec.no) return 'no';
    var st = +rec.st || 0;
    if (st === IGNORED || st === WELLKNOWN) return '';
    if (isKnown(word)) return '';
    var n = Math.max(+rec.n || 0, 1);
    if (n >= 8) return '';
    var name = stageOf(n);
    var idx = 0;
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i][1] === name) idx = i;
    return 's' + (idx + 1);
  }

  function stageOf(n) {
    var label = '';
    for (var i = 0; i < STAGES.length; i++) if (n >= STAGES[i][0]) label = STAGES[i][1];
    return label;
  }
  function stageText(rec) {
    var st = +rec.st || 0;
    if (st === WELLKNOWN) return '已掌握';
    if (st === IGNORED) return '已忽略';
    if (+rec.no) return '不会';
    return stageOf(Math.max(+rec.n || 0, 1));
  }
  function stageClass(rec) {
    var t = stageText(rec);
    if (t === '已掌握') return 'known';
    if (t === '已忽略') return 'known';
    if (t === '不会') return 'no';
    var map = { '初遇': 's1', '再见': 's2', '熟识': 's3', '掌握': 's4' };
    return map[t] || '';
  }
  function isLeech(rec) {
    if (!rec) return false;
    var st = +rec.st || 0;
    if (st === IGNORED || st === WELLKNOWN) return false;
    var chk = +rec.chk || 0;
    return chk >= 4 && chk > (+rec.pass || 0);
  }

