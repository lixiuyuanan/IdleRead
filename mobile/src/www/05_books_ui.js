  /* ---------------- 图书解析 ---------------- */
  function cleanBookText(t) { return cleanText(t); }

  function sentenceChunks(block, target) {
    var parts = String(block || '').match(/[^.!?。！？]+[.!?。！？]+["”’']?|[^.!?。！？]+$/g) || [block];
    var out = [], buf = [], n = 0;
    for (var i = 0; i < parts.length; i++) {
      var s = parts[i].trim();
      if (!s) continue;
      buf.push(s);
      n += wordsOf(s);
      if (n >= target) {
        out.push(buf.join(' '));
        buf = [];
        n = 0;
      }
    }
    if (buf.length) out.push(buf.join(' '));
    return out;
  }

  function paragraphsFromText(text, target) {
    target = target || 95;
    var t = cleanBookText(text);
    if (!t) return [];
    var blocks = t.split(/\n\s*\n/).map(function (b) {
      return b.replace(/\n+/g, ' ').replace(/[ \t]{2,}/g, ' ').trim();
    }).filter(Boolean);
    if (blocks.length < 2) {
      var lines = t.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
      if (lines.length > 3) blocks = lines;
    }
    var out = [];
    for (var i = 0; i < blocks.length; i++) {
      if (wordsOf(blocks[i]) <= 145) out.push(blocks[i]);
      else out = out.concat(sentenceChunks(blocks[i], target));
    }
    return out.filter(function (x) { return wordsOf(x) >= 1; });
  }

  var TXT_HEAD_CN = /^第\s*[0-9零〇一二三四五六七八九十百千万两]+\s*[章节回卷部篇集](?:\s|[:：、.·—-]|$)[^\n]{0,40}$/;
  var TXT_HEAD_SPECIAL = /^(?:序章|序言|前言|引子|楔子|尾声|后记|附录|番外|prologue|epilogue)\s*[^\n]{0,36}$/i;
  var TXT_HEAD_EN = /^(?:chapter|part|book|section)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b[^\n]{0,50}$/i;
  var TXT_HEAD_NUM = /^\d{1,3}[.、]\s*[^\n]{1,36}$/;

  function isTxtHeading(line, prevBlank) {
    var t = String(line || '').trim();
    if (!t || t.length > 62) return false;
    if (TXT_HEAD_CN.test(t) || TXT_HEAD_SPECIAL.test(t) || TXT_HEAD_EN.test(t)) return true;
    if (prevBlank && TXT_HEAD_NUM.test(t) && wordsOf(t) <= 8) return true;
    return false;
  }

  function txtChapters(text, fallbackTitle) {
    var t = cleanBookText(text);
    var lines = t.split('\n');
    var heads = [];
    for (var i = 0; i < lines.length; i++) {
      var prev = i === 0 || !lines[i - 1].trim();
      if (isTxtHeading(lines[i], prev)) heads.push(i);
    }
    // 一两个目录行不算章节,至少要有两章才拆。
    if (heads.length < 2) heads = [];
    var chapters = [];
    if (heads.length) {
      var intro = lines.slice(0, heads[0]).join('\n').trim();
      if (wordsOf(intro) >= 40) chapters.push({ t: '前言', paras: paragraphsFromText(intro) });
      for (var h = 0; h < heads.length; h++) {
        var title = lines[heads[h]].trim().replace(/\s+/g, ' ');
        var end = h + 1 < heads.length ? heads[h + 1] : lines.length;
        var body = lines.slice(heads[h] + 1, end).join('\n').trim();
        if (wordsOf(body) < 8) continue;
        chapters.push({ t: title.slice(0, 60), paras: paragraphsFromText(body) });
      }
    }
    if (!chapters.length) {
      var all = paragraphsFromText(t);
      if (!all.length) return [];
      var words = wordsOf(all.join(' '));
      // 没有章节标记的大文件按 1800 词左右切,免得一页塞十万词。
      if (words > 4500) {
        var cur = [], n = 0, part = 1;
        for (var p = 0; p < all.length; p++) {
          cur.push(all[p]);
          n += wordsOf(all[p]);
          if (n >= 1800) {
            chapters.push({ t: fallbackTitle + ' · ' + part, paras: cur });
            cur = []; n = 0; part++;
          }
        }
        if (cur.length) chapters.push({ t: fallbackTitle + ' · ' + part, paras: cur });
      } else {
        chapters.push({ t: fallbackTitle, paras: all });
      }
    }
    return chapters.filter(function (c) { return c.paras && c.paras.length; });
  }

  // 复制给 AI 的导入规则,和上面的解析代码保持一致;改解析先同步改这里。
  var IMPORT_RULES_TEXT = [
    '请生成一个纯文本 .txt 文件,给「闲读」App 导入图书用。规则如下:',
    '',
    '1) 文件格式:只要纯文本 .txt;不要 Word/PDF/EPUB;不要目录、页码、插图说明、页眉页脚。',
    '2) 编码:推荐 UTF-8;App 也能自动识别 UTF-8 BOM、UTF-16 LE/BE(带 BOM)、GB18030/GBK。',
    '3) 章节标题:必须单独占一行,且至少要有 2 个章节标题才会拆章(只有 1 个不拆)。标题行不超过 62 个字符。可识别的写法:',
    '   - 「第X章」「第X节」「第X回」「第X卷」「第X部」「第X篇」「第X集」,X 是阿拉伯数字或中文数字(零〇一二三四五六七八九十百千万两),后面可以跟空格、冒号、顿号、点、·、—、-,或直接结束;整行不超过 40 字。例:第一章、第 12 章 归途、第3节:出发',
    '   - 序章、序言、前言、引子、楔子、尾声、后记、附录、番外、prologue、epilogue 开头,后面不超过 36 字',
    '   - Chapter / Part / Book / Section + 数字、罗马数字或英文数字单词(one…twenty),后面不超过 50 个字符。例:Chapter 1、CHAPTER IV、Part Two',
    '   - 「1. 标题」「1、标题」这种数字编号,整行不超过 36 字且不超过 8 个单词,并且这一行前面必须有一个空行',
    '4) 每章正文至少 8 个单词,太短的会被丢掉;第一个章节标题之前的内容如果超过 40 词,会作为「前言」保留。',
    '5) 段落:用空行分段;段内不要手动硬换行(单个换行会被合并成一个空格);连续空格会被合并;单段超过 145 词会被按句子(. ! ? 。 ! ?)自动切成约 95 词的小段,所以建议每段控制在 145 词以内。',
    '6) 如果整篇没有任何章节标题:会按段落整篇处理;全文超过 4500 词时按每约 1800 词自动切分。',
    '7) 按以上规则输出完整正文,不要加解释、不要加 Markdown 标记,直接给 .txt 内容。'
  ].join('\n');

  function decodeBytes(buf) {
    var u8 = new Uint8Array(buf);
    try {
      if (u8[0] === 0xEF && u8[1] === 0xBB && u8[2] === 0xBF) {
        return new TextDecoder('utf-8').decode(u8.subarray(3));
      }
      if (u8[0] === 0xFF && u8[1] === 0xFE) return new TextDecoder('utf-16le').decode(u8.subarray(2));
      if (u8[0] === 0xFE && u8[1] === 0xFF) return new TextDecoder('utf-16be').decode(u8.subarray(2));
      try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
      catch (e) { return new TextDecoder('gb18030').decode(u8); }
    } catch (e) {
      return new TextDecoder('utf-8').decode(u8);
    }
  }

  function readFileBuf(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(new Error('文件读不出来')); };
      fr.readAsArrayBuffer(file);
    });
  }

  function u16(buf, off) { return new DataView(buf).getUint16(off, true); }
  function u32(buf, off) { return new DataView(buf).getUint32(off, true); }

  function zipEntries(buf) {
    var u8 = new Uint8Array(buf), len = u8.length;
    var eocd = -1;
    for (var i = len - 22; i >= Math.max(0, len - 65557); i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) {
        eocd = i; break;
      }
    }
    if (eocd < 0) throw new Error('这个 EPUB 不是有效的压缩包');
    var count = u16(buf, eocd + 10);
    var pos = u32(buf, eocd + 16);
    var entries = [];
    for (var k = 0; k < count && pos + 46 <= len; k++) {
      if (u32(buf, pos) !== 0x02014b50) break;
      var method = u16(buf, pos + 10);
      var compSize = u32(buf, pos + 20);
      var rawSize = u32(buf, pos + 24);
      var nameLen = u16(buf, pos + 28);
      var extraLen = u16(buf, pos + 30);
      var cmtLen = u16(buf, pos + 32);
      var local = u32(buf, pos + 42);
      var name = new TextDecoder('utf-8').decode(u8.subarray(pos + 46, pos + 46 + nameLen));
      entries.push({ name: name, method: method, compSize: compSize, size: rawSize, local: local });
      pos += 46 + nameLen + extraLen + cmtLen;
    }
    return entries;
  }

  function zipRead(buf, entry) {
    if (entry.method === 0) {
      var start = entry.local + 30 + u16(buf, entry.local + 26) + u16(buf, entry.local + 28);
      return Promise.resolve(buf.slice(start, start + entry.compSize));
    }
    if (entry.method !== 8) return Promise.reject(new Error('EPUB 里有不支持的压缩方式'));
    if (typeof DecompressionStream !== 'function') {
      return Promise.reject(new Error('系统 WebView 太旧,解不开 EPUB'));
    }
    var s = entry.local + 30 + u16(buf, entry.local + 26) + u16(buf, entry.local + 28);
    var data = new Uint8Array(buf.slice(s, s + entry.compSize));
    try {
      var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).arrayBuffer();
    } catch (e) {
      return Promise.reject(new Error('EPUB 解压失败'));
    }
  }

  function dirOf(path) {
    var i = String(path || '').lastIndexOf('/');
    return i < 0 ? '' : path.slice(0, i + 1);
  }
  function resolveHref(base, href) {
    // 只认包内相对路径:绝对 URL、盘符、越出包根的 .. 一律作废,返回空串。
    var h = String(href || '');
    try { h = decodeURIComponent(h.replace(/#.*$/, '')).replace(/\\/g, '/'); }
    catch (e) { return ''; }
    h = h.replace(/^\s+|\s+$/g, '');
    if (!h || h.indexOf(':') >= 0) return '';
    if (h.charAt(0) === '/') h = h.slice(1);
    var parts = ((base || '') + h).split('/'), out = [];
    for (var i = 0; i < parts.length; i++) {
      if (!parts[i] || parts[i] === '.') continue;
      if (parts[i] === '..') {
        if (!out.length) return '';
        out.pop();
      } else out.push(parts[i]);
    }
    return out.join('/');
  }

  function parseXml(text, type) {
    var doc = new DOMParser().parseFromString(text, type || 'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('EPUB 里的说明文件坏了');
    return doc;
  }

  /* 一个 spine 文档算一章,不在文档内部再按标题切:章节边界以 TOC/spine 为准,
     这样 nav/ncx 给的标题才对得上。图片、图注、脚本、样式、导航都不算正文。 */
  function htmlChapters(html, fallbackTitle, preferTitle) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var body = doc.body;
    if (!body) return [];
    Array.prototype.slice.call(body.querySelectorAll(
      'script,style,nav,svg,img,figure,figcaption,audio,video,iframe,object,embed'
    )).forEach(function (n) {
      if (n.parentNode) n.parentNode.removeChild(n);
    });
    var nodes = Array.prototype.slice.call(
      body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre'));
    var blocks = [], heading = '';
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.querySelector && n.querySelector('h1,h2,h3,h4,h5,h6,p,li,blockquote,pre')) continue;
      var txt = String(n.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt) continue;
      if (/^H[1-6]$/.test(n.tagName)) {
        if (!heading && txt.length <= 80) heading = txt;
        continue;
      }
      blocks.push(txt);
    }
    if (!blocks.length) {
      var plain = String(body.textContent || '').replace(/\s+/g, ' ').trim();
      blocks = paragraphsFromText(plain);
    }
    if (!blocks.length) return [];
    var t = String(preferTitle || heading || fallbackTitle || '').replace(/\s+/g, ' ').trim();
    return [{
      t: t.slice(0, 80),
      paras: paragraphsFromText(blocks.join('\n\n'))
    }];
  }

  // EPUB3:nav.xhtml 里 epub:type="toc"(或 role/class 带 toc)的 <a>。
  function parseNavToc(html, navPath) {
    var out = {};
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var navs = Array.prototype.slice.call(doc.querySelectorAll('nav'));
    var pick = null;
    for (var i = 0; i < navs.length; i++) {
      var mark = String(navs[i].getAttribute('epub:type') || '') + ' '
        + String(navs[i].getAttribute('role') || '') + ' '
        + String(navs[i].className || '');
      if (/(^|\s)doc-toc(\s|$)|(^|\s)toc(\s|$)/.test(mark)) { pick = navs[i]; break; }
    }
    if (!pick) pick = navs[0];
    if (!pick) return out;
    var base = dirOf(navPath);
    Array.prototype.slice.call(pick.querySelectorAll('a')).forEach(function (a) {
      var path = resolveHref(base, a.getAttribute('href'));
      var label = String(a.textContent || '').replace(/\s+/g, ' ').trim();
      if (!path || !label || out[path]) return;
      out[path] = label.slice(0, 80);
    });
    return out;
  }

  // EPUB2:toc.ncx 的 navPoint/navLabel + content@src。
  function parseNcxToc(xml, ncxPath) {
    var out = {};
    var doc;
    try { doc = new DOMParser().parseFromString(xml, 'text/xml'); } catch (e) { return out; }
    if (!doc || doc.getElementsByTagName('parsererror').length) return out;
    var base = dirOf(ncxPath);
    var points = Array.prototype.slice.call(doc.getElementsByTagName('navPoint'));
    for (var i = 0; i < points.length; i++) {
      var lab = points[i].getElementsByTagName('navLabel')[0];
      var src = points[i].getElementsByTagName('content')[0];
      var path = resolveHref(base, src && src.getAttribute('src'));
      var label = lab ? String(lab.textContent || '').replace(/\s+/g, ' ').trim() : '';
      if (!path || !label || out[path]) continue;
      out[path] = label.slice(0, 80);
    }
    return out;
  }

  // 英文按词、汉字按字,和 Java 版 EpubParser.wordCount 同口径。
  function bookWordCount(text) {
    var s = String(text || '');
    var han = (s.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g) || []).length;
    return wordsOf(s) + han;
  }

  // 正文 <60 词的章节并进下一章(标题沿用短章),末章过短并进上一章(标题保留上一章)。
  function mergeShortChapters(list) {
    while (list.length > 1) {
      var at = -1;
      for (var i = 0; i < list.length; i++) {
        if (bookWordCount(list[i].paras.join(' ')) < 60) { at = i; break; }
      }
      if (at < 0) return;
      if (at + 1 < list.length) {
        list[at] = { t: list[at].t, paras: list[at].paras.concat(list[at + 1].paras) };
        list.splice(at + 1, 1);
      } else {
        list[at - 1] = { t: list[at - 1].t, paras: list[at - 1].paras.concat(list[at].paras) };
        list.splice(at, 1);
      }
    }
  }

  function epubBook(buf, fileTitle, onStep) {
    // 头部再兜一道:直接调用时不经过 parseBookFile 也拦得住。
    if (buf && (+buf.byteLength || 0) > EPUB_MAX_BYTES) {
      return Promise.reject(new Error(EPUB_TOO_BIG));
    }
    var entries = zipEntries(buf);
    var byName = {};
    entries.forEach(function (e) { byName[e.name] = e; });
    function find(name) {
      if (byName[name]) return byName[name];
      var lower = String(name).toLowerCase();
      for (var k in byName) if (k.toLowerCase() === lower) return byName[k];
      return null;
    }
    // DRM:encryption.xml 里只要出现 EncryptionMethod 就拒(和 Java 版同口径,宁可误拒)。
    var enc = find('META-INF/encryption.xml');
    var gate = enc ? zipRead(buf, enc).then(function (ab) {
      if (decodeBytes(ab).indexOf('EncryptionMethod') >= 0) {
        throw new Error('这本书有 DRM 保护，无法导入');
      }
    }) : Promise.resolve();
    return gate.then(function () {
      var cont = find('META-INF/container.xml');
      if (!cont) throw new Error('EPUB 缺少 container.xml');
      onStep('正在读目录…');
      return zipRead(buf, cont);
    }).then(function (ab) {
      var doc = parseXml(decodeBytes(ab));
      var root = doc.querySelector('rootfile');
      if (!root) throw new Error('EPUB 目录里没有 OPF');
      var opfPath = resolveHref('', root.getAttribute('full-path'));
      var opfEntry = opfPath && find(opfPath);
      if (!opfEntry) throw new Error('EPUB 找不到内容清单');
      return zipRead(buf, opfEntry).then(function (ab2) {
        var opf = parseXml(decodeBytes(ab2));
        var title = fileTitle;
        var tEl = opf.getElementsByTagName('dc:title')[0] || opf.getElementsByTagName('title')[0];
        if (tEl && tEl.textContent.trim()) title = tEl.textContent.trim();
        var items = {};
        Array.prototype.slice.call(opf.getElementsByTagName('item')).forEach(function (it) {
          items[it.getAttribute('id')] = {
            href: it.getAttribute('href') || '',
            type: it.getAttribute('media-type') || '',
            props: it.getAttribute('properties') || ''
          };
        });
        var base = dirOf(opfPath);
        var docs = [];
        Array.prototype.slice.call(opf.getElementsByTagName('itemref')).forEach(function (ref) {
          var it = items[ref.getAttribute('idref')];
          if (!it || !/html|xml/i.test(it.type)) return;
          var p = resolveHref(base, it.href);
          if (p) docs.push(p);
        });
        // 目录:EPUB3 nav 优先,其次 spine@toc 指向的 ncx,最后按媒体类型兜底。
        var navPath = '';
        for (var nid in items) {
          if (/(^|\s)nav(\s|$)/.test(items[nid].props)) {
            navPath = resolveHref(base, items[nid].href);
            if (navPath) break;
          }
        }
        var navEnt = navPath && find(navPath);
        var tocStep = navEnt ? zipRead(buf, navEnt).then(function (raw) {
          return parseNavToc(decodeBytes(raw), navPath);
        }).catch(function () { return {}; }) : Promise.resolve({});
        return tocStep.then(function (toc) {
          if (!Object.keys(toc).length) {
            var spineEl = opf.getElementsByTagName('spine')[0];
            var tocId = spineEl ? String(spineEl.getAttribute('toc') || '') : '';
            var ncxPath = '';
            if (tocId && items[tocId]) ncxPath = resolveHref(base, items[tocId].href);
            if (!ncxPath) {
              for (var iid in items) {
                if (/x-dtbncx\+xml/i.test(items[iid].type)) {
                  ncxPath = resolveHref(base, items[iid].href);
                  break;
                }
              }
            }
            var ncxEnt = ncxPath && find(ncxPath);
            if (ncxEnt) {
              return zipRead(buf, ncxEnt).then(function (raw) {
                return parseNcxToc(decodeBytes(raw), ncxPath);
              }).catch(function () { return {}; });
            }
          }
          return toc;
        }).then(function (toc) {
          var chapters = [];
          var seq = Promise.resolve();
          docs.forEach(function (path, idx) {
            seq = seq.then(function () {
              var ent = find(path);
              if (!ent) return;
              onStep('正在拆书 ' + (idx + 1) + '/' + docs.length + '…');
              return zipRead(buf, ent).then(function (raw) {
                var fallback = '第 ' + (idx + 1) + ' 章';
                var got = htmlChapters(decodeBytes(raw), fallback, toc[path]);
                got.forEach(function (ch) {
                  if (ch.paras && ch.paras.length) chapters.push(ch);
                });
              }).catch(function () { /* 单章坏掉不影响整本 */ });
            });
          });
          return seq.then(function () {
            if (!chapters.length) throw new Error('这本书里没提取到正文');
            var totalChars = 0;
            for (var ti = 0; ti < chapters.length; ti++) {
              totalChars += chapters[ti].paras.join(' ').length;
            }
            if (totalChars > EPUB_MAX_CHARS) throw new Error(EPUB_TOO_LONG);
            mergeShortChapters(chapters);
            chapters.forEach(function (c, i) {
              if (!c.t || c.t === title) c.t = '第 ' + (i + 1) + ' 章';
            });
            return { title: title, chapters: chapters };
          });
        });
      });
    });
  }

  function parseBookFile(file) {
    var name = String(file.name || '导入图书').replace(/\.[^.]+$/, '');
    var ext = (String(file.name || '').match(/\.([^.]+)$/) || [])[1];
    ext = ext ? ext.toLowerCase() : '';
    var isEpub = (EPUB_ON && ext === 'epub') || /epub/i.test(String(file.type || ''));
    // 先看文件大小再读:40MB 以上连 ArrayBuffer 都不建,免得 WebView 直接 OOM。
    if (isEpub && +file.size > EPUB_MAX_BYTES) {
      return Promise.reject(new Error(EPUB_TOO_BIG));
    }
    return readFileBuf(file).then(function (buf) {
      if (isEpub) return epubBook(buf, name, setBusyText);
      var text = decodeBytes(buf);
      setBusyText('正在分章…');
      var chapters = txtChapters(text, name);
      if (!chapters.length) throw new Error('没读到正文;请确认是纯文本 TXT');
      return { title: name, chapters: chapters };
    });
  }
  function todayDay() {
    var k = todayKey();
    if (!S.days[k]) S.days[k] = { words: 0, checks: 0 };
    return S.days[k];
  }
  function addWords(n) {
    todayDay().words = (+todayDay().words || 0) + n;
    S.total_words = (+S.total_words || 0) + n;
  }
  function articleRec(stem) {
    if (!S.articles[stem]) S.articles[stem] = { read: [], done: false };
    return S.articles[stem];
  }
  function wordRec(head) {
    return S.words[head];
  }
  function ensureWord(head) {
    var rec = S.words[head];
    if (!rec) {
      rec = S.words[head] = { n: 1, first: todayKey(), contexts: [], note: '' };
      ensureSrs(rec);
      // 新词第一次是「查词」,chk 由 onCheck 记 1;这里先归零,
      // 否则首查会变成 2 次,复习排序和「反复查」判断都偏高。
      rec.chk = 0;
    }
    return rec;
  }
  function metDays() {
    var goal = Math.max(+S.settings.goal_words || 150, 1), n = 0;
    for (var k in S.days) if ((+S.days[k].words || 0) >= goal) n++;
    return n;
  }
  function streak() {
    var d = new Date();
    if (!(S.days[isoDate(d)] && +S.days[isoDate(d)].words)) d = addDays(d, -1);
    var n = 0;
    while (S.days[isoDate(d)] && +S.days[isoDate(d)].words) {
      n++; d = addDays(d, -1);
    }
    return n;
  }

  /* ---------------- 启动 ---------------- */
  function setBoot(text) {
    var el = $('#bootText');
    if (el) el.textContent = text;
  }
  function boot() {
    setBoot('正在装书…');
    fetch('data/articles.json').then(function (r) {
      if (!r.ok) throw new Error('articles');
      return r.json();
    }).then(function (obj) {
      CORE_A = (obj && obj.articles) || [];
      CORE_A.sort(sortA);
      setBoot('正在装词典…');
      return fetch('data/dict.json');
    }).then(function (r) {
      if (!r.ok) throw new Error('dict');
      return r.json();
    }).then(function (obj) {
      DICT = obj || {};
      setBoot('正在装词形…');
      return fetch('data/lemma.json');
    }).then(function (r) {
      if (!r.ok) throw new Error('lemma');
      return r.json();
    }).then(function (obj) {
      LEMMA = obj || {};
      setBoot('正在打开书架…');
      return loadExtras().then(loadSentCache);
    }).then(function () {
      // 内置文章如果之前用 AI 翻译过,直接把缓存贴回去。
      CORE_A.forEach(function (art) {
        var hit = AI_TR['tr:' + art.s];
        if (hit && hit.c && hit.c.length) art.c = hit.c;
        cleanTrans(art.c);
      });
      S = loadState();
      normalizeState();
      refreshDictState();      // 问原生要一次完整词典安装状态;浏览器里没有桥就当作未安装
      refreshDictBigState();   // 第三本大词库的独立安装状态
      refreshUserDict();       // 启动时缓存一份用户词典启用状态,查词层直接读
      applySavedMirrors();
      applyTheme();
      applyReaderFont();
      buildTabs();
      rebuildA();
      booted = true;
      go('read');
      var appEl = $('#app');
      appEl.classList.remove('hidden');
      appEl.classList.add('app-in');
      // 启动动画播完就摘掉,别让 .app 一直带着动画的 transform 层叠上下文。
      var dropAppIn = function (e) {
        if (e && (e.target !== appEl || e.animationName !== 'appIn')) return;
        appEl.removeEventListener('animationend', dropAppIn);
        appEl.classList.remove('app-in');
      };
      appEl.addEventListener('animationend', dropAppIn);
      setTimeout(dropAppIn, 1000);
      $('#boot').classList.add('boot-out');
      setTimeout(function () { $('#boot').classList.add('hidden'); }, 230);
      // 要等 #app 显示后才有布局尺寸;冷启动只恢复这一次,之后切 tab / 返回都按常规回到顶部。
      restoreHomePos();
      if (S.settings.home_pos) centerLevelChip();
      syncChipsEdge($('#levelStrip .chips'));
      // 上次是直接清后台退出的:回到那篇文章的原位置,列表位置留给返回键。
      resumeReaderOnBoot();
      // 冷启动时 go() 早于 #app 显示,量不到底栏高度,这里补摆一次浮条。
      renderContPill();
      mmBoot();
      // 自动检查更新:等首屏画完、不影响启动手感;静默,失败不出声。
      setTimeout(autoUpdateCheck, 1800);
      // 启动后空闲时分两段预热词形反查和掌握度索引,每段都短,不跟首屏抢主线程。
      var warmForms = function () {
        try { wsWarmCaches(); } catch (e) { /* 预热失败不影响功能 */ }
      };
      var warmMastery = function () {
        try { masteryIndex(); } catch (e) { /* 预热失败不影响功能 */ }
      };
      var warmTts = function () {
        try { refreshTtsVoiceInfo(); } catch (e) { /* 预热失败不影响功能 */ }
      };
      if (window.requestIdleCallback) {
        window.requestIdleCallback(function () {
          warmForms();
          window.requestIdleCallback(function () {
            warmMastery();
            window.requestIdleCallback(function () {
              warmTts();
              warmPagesIdle([renderSettings, renderHistory, renderDone, renderWords,
                renderFavorites, arRenderHistory, renderVoiceSettings, renderUpdate,
                renderDataSettings, renderDictSettings, renderAppearance,
                renderMirrorSettings, renderAbout]);
            }, { timeout: 3000 });
          }, { timeout: 3000 });
        }, { timeout: 2000 });
      } else {
        setTimeout(function () {
          warmForms();
          setTimeout(function () {
            warmMastery();
            setTimeout(function () {
              warmTts();
              warmPagesIdle([renderSettings, renderHistory, renderDone, renderWords,
                renderFavorites, arRenderHistory, renderVoiceSettings, renderUpdate,
                renderDataSettings, renderDictSettings, renderAppearance,
                renderMirrorSettings, renderAbout]);
            }, 700);
          }, 700);
        }, 900);
      }
      setTimeout(function () {
        if (!S || +S.settings.onboarded) return;
        // 先落盘再弹,进程被杀也不会重复引导。
        S.settings.onboarded = 1;
        saveNow();
        onboardSheet();
      }, 400);
      if (window.Android && typeof window.Android.onReady === 'function') {
        try { window.Android.onReady(); } catch (e) { /* 外壳没接上也不影响页面 */ }
      }
    }).catch(function (err) {
      setBoot('数据没找到:' + (err && err.message ? err.message : '载入失败'));
    });
  }

  /* ---------------- 主题 / 字号 ---------------- */
  var mediaDark = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  // 系统当前是否深色:原生壳的 systemDark() 最可靠(应用主题固定 Light 时 matchMedia 恒为 false)。
  function sysIsDark() {
    if (window.Android && typeof window.Android.systemDark === 'function') {
      try { return !!window.Android.systemDark(); } catch (e) { /* 用 matchMedia 兜底 */ }
    }
    return !!(mediaDark && mediaDark.matches);
  }
  var themeFadeTimer = 0;
  function applyTheme(animate) {
    if (!S) return;
    var root = document.documentElement;
    var pref = S.settings.theme || 'auto';
    var eye = pref === 'eye';
    var dark = !eye && (pref === 'dark' || (pref === 'auto' && sysIsDark()));
    if (animate && !reduceMotion()) {
      root.classList.add('theme-fading');
      clearTimeout(themeFadeTimer);
      themeFadeTimer = setTimeout(function () { root.classList.remove('theme-fading'); }, 260);
    }
    root.dataset.theme = eye ? 'eye' : (dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', eye ? '#f7f2e8' : (dark ? '#0a0a0a' : '#ffffff'));
    if (window.Android && typeof window.Android.setTheme === 'function') {
      try { window.Android.setTheme(dark); } catch (e) { /* 外壳没接上也不影响页面 */ }
    }
  }
  // 原生 onConfigurationChanged 在系统明暗切换时回调这里,自动模式立即重算。
  window.__sysThemeChanged = function () {
    if (S && (S.settings.theme || 'auto') === 'auto') applyTheme(true);
  };
  function applyReaderFont() {
    var st = S.settings;
    var size = nearestOf(st.font_size, FONT_SIZES, 19);
    var root = document.documentElement.style;
    root.setProperty('--reader', size + 'px');
    root.setProperty('--reader-lh', String(nearestOf(st.line_height, LINE_HEIGHTS, 1.78)));
    root.setProperty('--reader-font', READER_FONTS[st.reader_font === 'sans' ? 'sans' : 'serif']);
  }
  if (mediaDark && mediaDark.addEventListener) {
    mediaDark.addEventListener('change', function () {
      if (S && (S.settings.theme || 'auto') === 'auto') applyTheme(true);
    });
  }

  /* ---------------- 图标 ---------------- */
  var ICONS = {
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    top: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h14"/><path d="M12 20V9"/><path d="M6.5 14.5L12 9l5.5 5.5"/></svg>',
    read: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 016.5 3H20v16H6.5A2.5 2.5 0 004 21.5z"/><path d="M4 5.5v16"/><path d="M8 7h8M8 11h6"/></svg>',
    words: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h9a4 4 0 014 4v12H9a4 4 0 01-4-4z"/><path d="M5 4v12a4 4 0 004 4"/><path d="M9 8h6M9 12h5"/></svg>',
    review: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 109-9"/><path d="M3 4v5h5"/><path d="M12 8v4l3 2"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    flash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="7.5" width="13" height="13" rx="3"/><path d="M7.5 4h9a3 3 0 013 3v9"/><path d="M7 14h6"/></svg>',
    me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
    starOn: '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8z"/></svg>',
    speaker: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 9.5h3.4L12 6v12l-4.6-3.5H4z"/></svg>',
    speakerOn: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 9.5h3.4L12 6v12l-4.6-3.5H4z"/><path d="M15.2 8.6a5 5 0 010 6.8M17.8 6.2a8.4 8.4 0 010 11.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>'
  };
  var TABS = [
    { id: 'read', label: '阅读', icon: 'read' },
    { id: 'flash', label: '复习', icon: 'flash' },
    { id: 'stats', label: '统计', icon: 'stats' },
    { id: 'me', label: '我的', icon: 'me' }
  ];

  function buildTabs() {
    $('#tabbar').innerHTML = TABS.map(function (t) {
      return '<button class="tab' + (t.id === 'read' ? ' on' : '') + '" data-tab="' + t.id + '">'
        + ICONS[t.icon] + (t.id === 'flash' ? '<span class="tab-badge hidden"></span>' : '')
        + '<span>' + t.label + '</span></button>';
    }).join('');
    $('#tabbar').addEventListener('click', function (e) {
      var b = e.target.closest('.tab');
      if (!b || swap.busy) return;
      var name = b.dataset.tab;
      if (readerStem) { closeReader(true); go(name); return; }
      var ids = TABS.map(function (t) { return t.id; });
      var i = ids.indexOf(current), j = ids.indexOf(name);
      if (i >= 0 && j >= 0 && i !== j && slideTo('tabs', j > i ? 1 : -1, name)) return;
      go(name);
    });
    $('#backBtn').innerHTML = ICONS.back;
    $('#backBtn').addEventListener('click', goBack);
    $('#aiBtn').addEventListener('click', function () {
      if (topAiAction && topAiAction.fn) topAiAction.fn();
    });
    $('#actionBtn').addEventListener('click', function () {
      if (topAction && topAction.fn) topAction.fn();
    });
    $('#favBtn').addEventListener('click', toggleFavCurrent);
    $('#ttsBtn').addEventListener('click', toggleTTS);
    $('#backdrop').addEventListener('click', closeSheet);
    updateTabBadge();
  }

  function goBack() {
    if (readerStem) { closeReader(); return; }
    // 所有 set-xxx 子页都退回设置主页；以前是白名单,漏掉 set-voice/set-mirror 会掉到阅读。
    if (current.indexOf('set-') === 0) { goPop('set'); return; }
    if (current === 'review') { goPop(reviewFrom || 'me'); return; }
    if (current === 'ar-history') { goPop('me'); return; }
    if (current === 'words' || current === 'history' || current === 'done'
        || current === 'favs' || current === 'set') {
      goPop('me');
      return;
    }
    goPop('read');
  }

  function setTop(title, opts) {
    if (warmingPages) return;
    opts = opts || {};
    $('#topTitle').textContent = title || '';
    var topMeta = $('#topMeta');
    if (topMeta) {
      if (title === '复习' && current === 'flash') {
        topMeta.textContent = '今日已复习 ' + (S ? fcTodayDone() : 0);
        topMeta.classList.remove('hidden');
      } else {
        topMeta.classList.add('hidden');
        topMeta.textContent = '';
      }
    }
    var back = $('#backBtn'), act = $('#actionBtn'), aiBtn = $('#aiBtn');
    back.classList.toggle('hidden', !opts.back);
    $('#favBtn').classList.add('hidden');
    $('#ttsBtn').classList.add('hidden');
    aiBtn.classList.toggle('hidden', !opts.ai);
    topAiAction = opts.ai || null;
    act.classList.add('text');
    if (opts.action) {
      act.classList.remove('hidden');
      act.textContent = opts.action.label || '操作';
      act.classList.toggle('on', !!opts.action.active);
      act.classList.toggle('plus', opts.action.label === '＋');
      topAction = opts.action;
    } else {
      act.classList.add('hidden');
      act.classList.remove('plus');
      topAction = null;
    }
  }
  function activeTab(name) {
    if (warmingPages) return;
    $$('.tab').forEach(function (t) { t.classList.toggle('on', t.dataset.tab === name); });
  }

  var VIEWS = {
    read: '阅读', flash: '复习', stats: '统计', me: '我的',
    words: '生词本', review: '语境复习',
    history: '历史记录', done: '已读完', favs: '收藏夹', set: '设置', 'set-appearance': '外观设置',
    'set-voice': '语音朗读', 'set-data': '数据与 API Key',
    'set-update': '软件更新与发布地址', 'set-mirror': '下载镜像源', 'set-about': '关于',
    'set-dict': '词典与数据', 'set-dev': '开发者选项', 'ar-history': 'AI 阅读文章'
  };
  var TAB_IDS = ['read', 'flash', 'stats', 'me'];

  var ANIM_ON = true;            // 三档转场总开关,要回退改成 false
  var viewAnimTimer = 0;
  var viewAnimEndFn = null;
  // 返回键那一次跳转:子页→子页也算往回走,用轻推退场而不是从右推入。
  var popNext = false;
  // 动画类播完必须摘掉:残留的 transform 会让 #view 一直是一个层叠上下文。
  // 收尾认 animationend,别用卡死的毫秒数——慢机上动画被定时器提前掐掉会直接跳回终点。
  function stopViewAnimWatch() {
    clearTimeout(viewAnimTimer);
    if (viewAnimEndFn) {
      viewEl.removeEventListener('animationend', viewAnimEndFn);
      viewAnimEndFn = null;
    }
  }
  function endViewAnim() {
    stopViewAnimWatch();
    viewEl.classList.remove('anim-push', 'anim-pop');
  }
  function watchViewAnim(cls) {
    stopViewAnimWatch();
    var want = cls === 'anim-push' ? 'viewPushIn'
      : (cls === 'anim-pop' ? 'viewPopIn' : '');
    if (!want) {
      viewAnimTimer = setTimeout(endViewAnim, 320);
      return;
    }
    viewAnimEndFn = function (e) {
      if (e.target !== viewEl || e.animationName !== want) return;
      endViewAnim();
    };
    viewEl.addEventListener('animationend', viewAnimEndFn);
    viewAnimTimer = setTimeout(endViewAnim, 1000);
  }
  // 只给 #view 换内容时临时挂动画类;#view 的 transform 平时留给 swap 手势,
  // 所以用 @keyframes、播完即摘,拖动开始时也要立刻摘(见 swapStart)。
  function playViewAnim(cls) {
    var had = viewEl.classList.contains('anim-push') || viewEl.classList.contains('anim-pop');
    stopViewAnimWatch();
    viewEl.classList.remove('anim-push', 'anim-pop');
    if (reduceMotion()) return;
    if (had) void viewEl.offsetWidth;
    viewEl.classList.add(cls);
    watchViewAnim(cls);
  }

  /* 两层转场:旧页整体搬进 ghost 留在原地平移出去,#view 渲染新页从侧面推入。
     只有 go() 走这套;tab 之间仍是 slideTo,文章内跳转不再动画。 */
  var viewSwapTimer = 0;
  var swapGhost = null;
  var swapGhostEndFn = null;

  function endViewSwap() {
    clearTimeout(viewSwapTimer);
    if (swapGhostEndFn && swapGhost) {
      swapGhost.removeEventListener('animationend', swapGhostEndFn);
    }
    swapGhostEndFn = null;
    if (swapGhost && swapGhost.parentNode) swapGhost.parentNode.removeChild(swapGhost);
    swapGhost = null;
  }

  function viewTransiting() {
    return !!(swapGhost || viewEl.classList.contains('anim-push') || viewEl.classList.contains('anim-pop'));
  }
  function viewSwapKind(prev, name) {
    if (!ANIM_ON || reduceMotion() || swap.busy || swap.dragging || prev === name) return '';
    var prevTab = TAB_IDS.indexOf(prev) >= 0, isTab = TAB_IDS.indexOf(name) >= 0;
    if (prevTab && !isTab) return 'push';
    if (prev === 'set' && name.indexOf('set-') === 0) return 'push';
    if (!prevTab && isTab) return 'pop';
    if (prev.indexOf('set-') === 0 && name === 'set') return 'pop';
    if (!prevTab && !isTab) return popNext ? 'pop' : 'push';
    return '';
  }

  function detachViewForSwap(oldScroll) {
    endViewSwap();
    endViewAnim();
    var old = document.querySelector('.view-ghost-anim');
    if (old && old.parentNode) old.parentNode.removeChild(old);
    var st = oldScroll || 0;
    var r = viewEl.getBoundingClientRect();
    var g = document.createElement('div');
    g.className = 'view-ghost view-ghost-anim';
    g.style.left = r.left + 'px';
    g.style.top = r.top + 'px';
    g.style.width = r.width + 'px';
    g.style.height = r.height + 'px';
    // 用内层 translateY 还原旧页滚动位置,不写 scrollTop,避免幽灵层在转场前触发同步排版。
    var inner = document.createElement('div');
    if (st) inner.style.transform = 'translateY(' + (-st) + 'px)';
    while (viewEl.firstChild) inner.appendChild(viewEl.firstChild);
    g.appendChild(inner);
    // 挂在 #app 里,即使 .app 临时成了层叠上下文,#view(z1) 也始终压在旧页(z0)上面。
    $('#app').appendChild(g);
    return g;
  }

  function playViewSwap(g, kind) {
    var had = viewEl.classList.contains('anim-push') || viewEl.classList.contains('anim-pop');
    stopViewAnimWatch();
    viewEl.classList.remove('anim-push', 'anim-pop');
    if (had) void viewEl.offsetWidth;
    if (kind === 'push') viewEl.classList.add('anim-push');
    else viewEl.classList.add('anim-pop');
    g.style.animation = (kind === 'push' ? 'viewGhostOut var(--t-push)'
      : 'viewGhostBack var(--t-pop)') + ' var(--ease-out) both';
    watchViewAnim(kind === 'push' ? 'anim-push' : 'anim-pop');
    swapGhost = g;
    swapGhostEndFn = function (e) {
      if (e.target !== g) return;
      if (e.animationName !== (kind === 'push' ? 'viewGhostOut' : 'viewGhostBack')) return;
      endViewSwap();
    };
    g.addEventListener('animationend', swapGhostEndFn);
    // 兜底:系统跳过动画/不派发 animationend 时,1s 后也要把幽灵层清掉。
    viewSwapTimer = setTimeout(function () {
      if (swapGhost === g) endViewSwap();
    }, 1000);
  }

  /* 空闲时把设置子页在屏外排一次版:页面 CSS/字体首次组合的冷排版成本在空闲时付掉,
     用户点进去时首帧不用再等 10ms 级排版。临时借 #view 的 id 让渲染函数画到隐藏容器,
     期间屏蔽顶栏、底栏和原生查询等副作用。 */
  var warmingPages = false;
  var warmView = null;
  var warmRetryTimer = 0;
  function warmPage(fn) {
    if (warmingPages || !S || !booted) return false;
    if (!fn) return true;
    var real = $('#view');
    if (!real) return false;
    if (!warmView) {
      warmView = document.createElement('div');
      warmView.className = 'view';
      warmView.setAttribute('aria-hidden', 'true');
      warmView.style.cssText = 'position:fixed;left:-10000px;top:0;visibility:hidden;'
        + 'pointer-events:none;z-index:-1;';
      document.body.appendChild(warmView);
    }
    var w = real.clientWidth || window.innerWidth || 390;
    var h = real.clientHeight || window.innerHeight || 640;
    warmView.style.width = w + 'px';
    warmView.style.height = h + 'px';
    var savedCurrent = current;
    var realId = real.id;
    real.id = 'view-live';
    warmView.id = 'view';
    warmingPages = true;
    try {
      fn();
      // 隐藏容器里也把 content-visibility:auto 的块临时展开,否则关于页长文和列表行
      // 在预热时仍会被跳过排版,首次进页面才补排就晚了。
      var cvs = warmView.querySelectorAll('.card.about > .about-row, .card.about > p, .art, .word-row');
      for (var ci = 0; ci < cvs.length; ci++) cvs[ci].style.contentVisibility = 'visible';
      void warmView.offsetHeight;
      void warmView.scrollHeight;
    } catch (e) {
      /* 预热失败不影响正常使用 */
    } finally {
      warmingPages = false;
      warmView.id = 'view-warm';
      real.id = realId;
      current = savedCurrent;
    }
    return true;
  }
  function warmPagesIdle(queue) {
    if (!queue || !queue.length) return;
    var idx = 0;
    function next() {
      if (idx >= queue.length) {
        if (warmView && warmView.parentNode) warmView.parentNode.removeChild(warmView);
        warmView = null;
        return;
      }
      if (warmingPages) return;
      if (viewTransiting() || swap.busy || swap.dragging || pop.on || readerStem
          || !$('#sheet').classList.contains('hidden')) {
        warmRetryTimer = setTimeout(function () {
          if (window.requestIdleCallback) window.requestIdleCallback(next, { timeout: 2500 });
          else next();
        }, 350);
        return;
      }
      var ok = false;
      try { ok = warmPage(queue[idx]); } catch (e) { ok = true; }
      if (ok) idx++;
      setTimeout(function () {
        if (window.requestIdleCallback) window.requestIdleCallback(next, { timeout: 2500 });
        else next();
      }, 90);
    }
    if (window.requestIdleCallback) window.requestIdleCallback(next, { timeout: 2500 });
    else setTimeout(next, 120);
  }

  function go(name, resetScroll) {
    if (!booted) return;
    if (!VIEWS[name]) name = 'read';
    var prev = current;
    current = name;
    // 切走复习页:词头还在读就停掉(tab 点击、横滑落位、返回键都从 go 过)。
    if (prev === 'flash' && name !== 'flash') fcStopWord();
    var kind = viewSwapKind(prev, name);
    // 先归零滚动再动 DOM:此时旧页布局还干净,归零不会强制重排;
    // 等新页 innerHTML 填完再写 scrollTop 会把整页同步排版塞进点击回调里。
    var oldScroll = viewEl.scrollTop;
    if (resetScroll !== false) viewEl.scrollTop = 0;
    var oldView = kind ? detachViewForSwap(oldScroll) : null;
    // 生词本/已读完/历史/收藏/设置都从「我的」进来,底部高亮留在「我的」。
    activeTab(TAB_IDS.indexOf(name) >= 0 ? name
      : (name === 'me' || name === 'words' || name === 'history' || name === 'done'
        || name === 'favs' || name === 'ar-history'
        || name.indexOf('set') === 0 ? 'me' : ''));
    document.body.classList.remove('reader');
    readerStem = null;
    syncTopBtn();              // 非正文页一律收起回到顶部
    setTop(VIEWS[name], { back: TAB_IDS.indexOf(name) < 0 });
    if (name === 'read') renderRead();
    else if (name === 'flash') renderFlash();
    else if (name === 'words') renderWords();
    else if (name === 'review') renderReview(revWord, { keep: true });
    else if (name === 'stats') renderStats();
    else if (name === 'history') renderHistory();
    else if (name === 'done') renderDone();
    else if (name === 'favs') { favTab = 'arts'; renderFavorites(); }
    else if (name === 'set') renderSettings();
    else if (name === 'set-appearance') renderAppearance();
    else if (name === 'set-voice') renderVoiceSettings();
    else if (name === 'set-data') renderDataSettings();
    else if (name === 'set-update') renderUpdate();
    else if (name === 'set-mirror') renderMirrorSettings();
    else if (name === 'set-dict') renderDictSettings();
    else if (name === 'set-dev') renderDevSettings();
    else if (name === 'set-about') renderAbout();
    else if (name === 'ar-history') arRenderHistory();
    else renderMe();
    // 转场:从一级页进子页从右推入,退回 tab 从左轻推,tab 之间瞬切;
    // swap 手势内部调用的不动画。
    if (oldView) playViewSwap(oldView, kind);
    if (name !== 'read') $('#levelStrip').classList.add('hidden');
    // 换页后浮条回到「按页面决定」的状态:只在阅读列表展开,其它页面隐藏。
    contPill.open = null;
    // 浮条测量和角标统计放下一帧,别挡在转场起步前。
    requestAnimationFrame(function () {
      if (current !== name) return;
      renderContPill();
    });
    scheduleTabBadge();
  }

  // 返回键走的跳转都从这里过:让动画方向和「往前进」相反。
  function goPop(name) {
    popNext = true;
    try { go(name); } finally { popNext = false; }
  }

  /* ---------------- 阅读列表 ---------------- */
  function levelCount(l) {
    var n = 0;
    for (var i = 0; i < A.length; i++) if (A[i].l === l) n++;
    return n;
  }
  function levelArts(l) {
    return A.filter(function (a) { return a.l === l; });
  }
  // 主题标签:一篇一个内容类(1 科普 2 人物 3 社会 4 文化 5 故事 6 新闻),7 是「考试真题」筛选。
  var TOPIC_NAMES = { 1: '科普', 2: '人物', 3: '社会', 4: '文化', 5: '故事', 6: '新闻', 7: '考试真题' };
  var TOPIC_EXAM = 7;
  var topicPick = {};   // level -> 当前筛选(0=全部)
  function topicOf(a) { return (a && a.tp) || 0; }
  function isExamArt(a) {
    return !!a && (a.e === 1 || (a.e === undefined && a.o !== undefined && a.o !== null));
  }
  function topicsIn(arts) {
    var seen = {}, hasExam = false;
    for (var i = 0; i < arts.length; i++) {
      var t = topicOf(arts[i]);
      if (t) seen[t] = 1;
      if (isExamArt(arts[i])) hasExam = true;
    }
    var out = [];
    for (var k = 1; k <= 6; k++) if (seen[k]) out.push(k);
    if (hasExam) out.push(TOPIC_EXAM);
    return out;
  }
  function byTopic(arts, pick) {
    if (!pick) return arts;
    if (pick === -1) return arts.filter(function (a) { return !topicOf(a); });
    return arts.filter(function (a) {
      return pick === TOPIC_EXAM ? isExamArt(a) : topicOf(a) === pick;
    });
  }
  function hasUntagged(arts) {
    for (var i = 0; i < arts.length; i++) if (!topicOf(arts[i])) return true;
    return false;
  }
  function topicChipsHTML(l, arts, pick) {
    var list = topicsIn(arts);
    if (!list.length && !hasUntagged(arts)) return '';
    var html = '<div class="chips topic-chips">'
      + '<button class="chip' + (pick ? '' : ' on') + '" data-act="topic" data-lv="' + l + '" data-topic="0">全部</button>';
    for (var i = 0; i < list.length; i++) {
      html += '<button class="chip' + (pick === list[i] ? ' on' : '') + '" data-act="topic" data-lv="' + l
        + '" data-topic="' + list[i] + '">' + TOPIC_NAMES[list[i]] + '</button>';
    }
    // 自己导入的书没有标签,单独一档,免得筛任何类都像"书不见了"。
    if (hasUntagged(arts)) {
      html += '<button class="chip' + (pick === -1 ? ' on' : '') + '" data-act="topic" data-lv="' + l
        + '" data-topic="-1">未分类</button>';
    }
    return html + '</div>';
  }
  function levelListHTML(l) {
    var all = levelArts(l);
    var pick = topicPick[l] || 0;
    var arts = byTopic(all, pick);
    var doneN = arts.filter(function (a) { return (S.articles[a.s] || {}).done; }).length;
    var out = updateBannerHTML();
    // 「接着读」不再占列表顶部:改成浮条(#contPill),跨页面都能点到。
    out += '<div class="sec-head"><span class="sec-title">' + levelName(l) + '</span>'
      + '<span class="sec-note">' + arts.length + ' 篇 · 已读 ' + doneN + '</span></div>';
    out += topicChipsHTML(l, all, pick);
    out += l === 90 ? shelfHTML(arts) : artListHTML(arts, true);
    return out;
  }
  function levelName(l) { if (l === 0) return 'AI 阅读'; return LEVEL_NAMES[l] || (l + ' 级'); }
  function bookTitleOf(a) { return (a.bt || '').trim(); }
  function artTitle(a) {
    return a && a.bt ? '《' + a.bt + '》 ' + (a.t || a.s) : ((a && (a.t || a.s)) || '');
  }

  /* ---------------- 接着读浮条 ---------------- */
  // 只在阅读/书架列表页显示:展开成卡片,可手动收起成窄条;其他页面完全隐藏。
  // 卡片和窄条两个节点常驻 DOM,收起/展开只切容器类,由 CSS 过渡处理;
  // 不新建/删除节点,连续快速点击也不会叠出多重阴影。
  var contPill = { open: null, drag: false, moved: false, y0: 0, top0: 0, top: 0,
                   min: 0, max: 0, kind: '', stem: '', shown: false, cardH: 0 };
  var CONT_IN = 220;    // 从屏幕外滑进来
  var CONT_OUT = 160;   // 滑出去
  // 默认纵向位置:0=顶栏下沿 1=底栏上沿。0.89 落在「列表页原来位置到底栏」的中点。
  var CONT_Y_DEFAULT = 0.89;

  function contPillStem() {
    var stem = S && S.last_stem;
    return stem && A_MAP[stem] ? stem : '';
  }
  function contPillEnsure() {
    var el = $('#contPill');
    if (!el) return null;
    if (!el.querySelector('.cont-card')) {
      el.innerHTML = '<div class="cont-card">'
        + '<div class="grow"><div class="cont-k">接着读</div><div class="cont-t"></div></div>'
        + '<button class="cont-fold" data-act="cont-fold" aria-label="收起">›</button>'
        + '</div>'
        + '<div class="cont-rail"><button class="cont-chev" data-act="cont-open" aria-label="展开">‹</button></div>';
    }
    return el;
  }
  // 可放的纵向范围:顶栏(有难度条再加一条)之下、底部 tab 之上。
  var contPillH = { strip: 48, bar: 58, h: 76 };
  function contPillSpan() {
    var strip = $('#levelStrip');
    if (strip && !strip.classList.contains('hidden') && strip.offsetHeight > 0) {
      contPillH.strip = strip.offsetHeight;
    }
    var bar = $('#tabbar');
    if (bar && bar.offsetHeight > 0) contPillH.bar = bar.offsetHeight;
    var top = 60 + contPillH.strip;
    var bottom = (window.innerHeight || 640) - contPillH.bar - 10;
    return { top: top + 6, bottom: Math.max(top + 60, bottom) };
  }
  // 把卡片实测高度写进容器的 --cont-h,窄条靠着 stretch 跟卡片等高。
  function contPillMeas(el, node) {
    if (!el || !node || !node.classList || !node.classList.contains('cont-card')) return;
    var h = node.offsetHeight;
    if (h > 0 && h !== contPill.cardH) {
      contPill.cardH = h;
      el.style.setProperty('--cont-h', h + 'px');
    }
  }
  function contPillPlace() {
    var el = contPillEnsure();
    if (!el || el.classList.contains('hidden') || !S) return;
    contPillMeas(el, el.querySelector('.cont-card'));
    var sp = contPillSpan();
    var h = el.offsetHeight || 0;
    if (h > contPillH.h) contPillH.h = h;      // 换了大字号就跟着长
    var hRef = contPillH.h;
    var min = sp.top, max = Math.max(min, sp.bottom - hRef);
    var ratio = +S.settings.cont_pill_y;
    if (!(ratio >= 0 && ratio <= 1)) ratio = CONT_Y_DEFAULT;
    contPill.min = min;
    contPill.max = max;
    contPill.top = Math.round(min + (max - min) * ratio);
    el.style.top = contPill.top + 'px';
  }
  // 浮条该是什么形态:'' 表示隐藏。只在阅读/书架列表页出现,进正文也隐藏。
  function contPillWant() {
    if (!S || !+S.settings.cont_pill) return '';
    if (!contPillStem() || readerStem) return '';
    if (current !== 'read' || document.body.classList.contains('reader')) return '';
    if (contPill.open === false) return 'rail';
    return 'card';
  }
  // 只切形态类,节点常驻;快速连点只是让 CSS 过渡改向,不会叠层。
  function contPillSet(kind) {
    var el = contPillEnsure();
    if (!el) return null;
    var stem = contPillStem();
    var t = el.querySelector('.cont-t');
    if (t) {
      var title = stem ? artTitle(A_MAP[stem]) : '';
      if (t.textContent !== title) t.textContent = title;
    }
    contPill.kind = kind;
    contPill.stem = stem;
    el.classList.toggle('is-card', kind === 'card');
    el.classList.toggle('is-rail', kind === 'rail');
    el.setAttribute('data-kind', kind);
    contPillMeas(el, el.querySelector('.cont-card'));
    return el;
  }
  // 时长走 CSS 变量,这样 .dragging 的 transition:none 还能盖住它。
  function contPillDur(ms) {
    var el = $('#contPill');
    if (el) el.style.setProperty('--cont-in', (reduceMotion() ? 1 : ms) + 'ms');
  }
  // 刚换完形态的那一帧标题可能还没按折行算好高度,下一帧再量一次。
  function contPillRelayout() {
    requestAnimationFrame(function () {
      if (contPill.shown && !contPill.drag) contPillPlace();
    });
  }
  function renderContPill() {
    var el = contPillEnsure();
    if (!el || !S) return;
    // 换页途中浮条不动,等 swapEnd 落位后再同步。
    if (swap.busy) return;
    var want = contPillWant();
    if (!want) {
      if (!contPill.shown) { el.classList.add('hidden'); return; }
      contPill.shown = false;
      contPillDur(CONT_OUT);
      el.classList.add('hidden');
      return;
    }
    var wasShown = contPill.shown;
    contPillSet(want);
    if (wasShown) {
      contPillPlace();
      return;
    }
    contPill.shown = true;
    contPillDur(CONT_IN);
    el.classList.remove('hidden');
    contPillPlace();
    contPillRelayout();
  }
  (function bindContPill() {
    var el = contPillEnsure();
    if (!el) return;
    el.addEventListener('click', function (e) {
      if (contPill.moved) return;        // 拖动收尾那一下会补一个 click,吃掉
      var t = e.target;
      if (t.closest('[data-act="cont-fold"]')) {
        if (contPill.kind === 'card') { contPill.open = false; renderContPill(); }
        return;
      }
      if (t.closest('[data-act="cont-open"]')) {
        if (contPill.kind === 'rail') { contPill.open = true; renderContPill(); }
        return;
      }
      // 收起状态只有展开图标,点不进去;必须先展开成卡片才能接着读。
      if (contPill.kind !== 'card' || !t.closest('.cont-card')) return;
      var stem = contPillStem();
      if (stem) openReader(stem, true);   // 接着读:回到上次退出位置
    });
    el.addEventListener('touchstart', function (e) {
      if (el.classList.contains('hidden') || !contPill.kind) return;
      var t = e.touches[0];
      if (!t) return;
      contPillPlace();
      contPill.drag = true;
      contPill.moved = false;
      contPill.y0 = t.clientY;
      contPill.top0 = contPill.top || el.offsetTop || 0;
      el.classList.add('dragging');
    }, { passive: true });
    el.addEventListener('touchmove', function (e) {
      if (!contPill.drag) return;
      var t = e.touches[0];
      if (!t) return;
      var dy = t.clientY - contPill.y0;
      if (!contPill.moved && Math.abs(dy) < 6) return;   // 小抖动不算拖动
      contPill.moved = true;
      if (e.cancelable) e.preventDefault();
      contPill.top = Math.round(clamp(contPill.top0 + dy, contPill.min, contPill.max));
      el.style.top = contPill.top + 'px';
    }, { passive: false });
    el.addEventListener('touchend', function () {
      if (!contPill.drag) return;
      contPill.drag = false;
      el.classList.remove('dragging');
      if (!contPill.moved) return;
      var span = Math.max(1, contPill.max - contPill.min);
      S.settings.cont_pill_y = Math.round(clamp((contPill.top - contPill.min) / span, 0, 1) * 1000) / 1000;
      save();
    }, { passive: true });
    window.addEventListener('resize', contPillPlace);
  })();

  function artRowHTML(a) {
    var st = S.articles[a.s] || {};
    var meta = '<span>' + fmt(a.w) + ' 词</span>';
    if (a.bk) meta += '<span>第 ' + (a.cn || 1) + ' 章</span>';
    else meta += '<span>' + levelName(a.l) + '</span>';
    meta += verdictHTML(a, false);
    if (st.done) meta += '<span class="art-done">已读完</span>';
    if (+st.times > 1) meta += '<span>读过 ' + st.times + ' 遍</span>';
    if (isFav(a.s)) meta += '<span class="fav-mark">★ 已收藏</span>';
    if (a.c && a.c.some(function (x) { return x && String(x).trim(); })) meta += '<span>有译文</span>';
    return '<div class="art" data-stem="' + esc(a.s) + '">'
      + '<div class="art-main"><div class="art-title">' + esc(a.t || a.s) + '</div>'
      + '<div class="art-meta">' + meta + '</div></div>'
      + '<div class="art-side">' + (st.done
        ? '<button class="btn small soft" data-reread="' + esc(a.s) + '">再读一遍</button>'
        : '<div>阅读</div>')
      + '</div></div>';
  }

  function doneLast(arts) {
    var fresh = [], done = [];
    arts.forEach(function (a) {
      ((S.articles[a.s] || {}).done ? done : fresh).push(a);
    });
    done.sort(function (x, y) {
      return (+(S.articles[y.s] || {}).times || 1) - (+(S.articles[x.s] || {}).times || 1);
    });
    return fresh.concat(done);
  }

  function artListHTML(arts, sortDone) {
    if (!arts.length) return '<div class="empty">这个等级还没有文章</div>';
    var list = sortDone ? doneLast(arts) : arts;
    return '<div class="art-list">' + list.map(artRowHTML).join('') + '</div>';
  }

  var shelfGroups = null;   // 最近一次书架渲染的分组,展开某本时只重画那一组

  function shelfGroupsOf(arts) {
    var groups = [], cur = null;
    for (var i = 0; i < arts.length; i++) {
      var a = arts[i], key = a.b || ('x:' + bookTitleOf(a));
      if (!cur || cur.key !== key) {
        cur = { key: key, title: bookTitleOf(a) || '未命名图书', imported: !!a.bk,
          id: a.bk || a.b || '', arts: [] };
        groups.push(cur);
      }
      cur.arts.push(a);
    }
    for (var n = 0; n < groups.length; n++) {
      groups[n].arts.sort(function (x, y) {
        var cx = (x.cn === undefined || x.cn === null) ? 1000000 : x.cn;
        var cy = (y.cn === undefined || y.cn === null) ? 1000000 : y.cn;
        return (cx - cy) || (x.q - y.q);
      });
    }
    groups.sort(function (x, y) {
      return String(x.title).localeCompare(String(y.title), 'zh-Hans-CN', { numeric: true });
    });
    return groups;
  }

  function bookBodyHTML(b) {
    return '<div class="book-body">' + artListHTML(b.arts) + '</div>';
  }

  function bookGroupHTML(b) {
    var open = !!openBooks[b.key];
    var done = b.arts.filter(function (x) { return (S.articles[x.s] || {}).done; }).length;
    var allDone = b.arts.length > 0 && done === b.arts.length;
    return '<div class="book-group' + (open ? ' open' : '') + '">'
      + '<div class="book-head" data-book-toggle="' + esc(b.key) + '">'
      + '<span class="chev">›</span><span class="book-name">《' + esc(b.title) + '》</span>'
      + '<span class="book-meta">' + b.arts.length + ' 章 · 已读 ' + done + '</span>'
      + (allDone && b.id ? '<button class="book-reread" data-reread-book="' + esc(b.id) + '">再读一遍</button>' : '')
      + (b.id ? '<button class="book-del" data-del-book="' + esc(b.id) + '"'
        + (b.imported ? '' : ' data-keep="1"') + '>' + (b.imported ? '删除' : '移除') + '</button>' : '')
      + '</div>'
      + (open ? bookBodyHTML(b) : '')
      + '</div>';
  }

  function groupOfKey(key) {
    var gs = shelfGroups || [];
    for (var i = 0; i < gs.length; i++) if (gs[i].key === key) return gs[i];
    return null;
  }

  function shelfHTML(arts) {
    if (!arts.length) {
      var hidden = S && S.hidden_books ? Object.keys(S.hidden_books).length : 0;
      return '<div class="empty">书架还是空的<br><span class="tiny">'
        + (hidden ? '内置书已收起 · 点右上角「＋」→「管理图书」恢复' : '点右上角「＋」导入自己的书')
        + '</span></div>';
    }
    shelfGroups = shelfGroupsOf(arts);
    var html = '';
    for (var g = 0; g < shelfGroups.length; g++) html += bookGroupHTML(shelfGroups[g]);
    return html;
  }

  function hiddenBookCount() {
    return S && S.hidden_books ? Object.keys(S.hidden_books).length : 0;
  }
  function readMenuSheet() {
    var n = importedBookCount() + hiddenBookCount();
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="menu-title">阅读</div>'
      + '<button class="menu-row" data-menu-act="import-book">'
      + '<span class="menu-icon">⇩</span><span class="grow"><b>导入图书</b>'
      + '<small>支持 TXT、EPUB</small></span><span class="menu-arrow">›</span></button>'
      + '<button class="menu-row" data-menu-act="import-rules">'
      + '<span class="menu-icon">≡</span><span class="grow"><b>复制导入规则（必看！）</b>'
      + '<small>复制给 AI，生成可导入的 TXT</small></span><span class="menu-arrow">›</span></button>'
      + (n ? '<button class="menu-row" data-menu-act="manage-books">'
        + '<span class="menu-icon">▤</span><span class="grow"><b>管理图书</b>'
        + '<small>删除导入的书,恢复内置书</small></span><span class="menu-arrow">›</span></button>' : '')
      + '<div class="sheet-note">只存本机，不改内置文章。</div>');
  }

  function copyImportRules() {
    var done = function () { notify('导入规则已复制'); closeSheet(); };
    if (window.Android && typeof window.Android.copyText === 'function') {
      window.Android.copyText(IMPORT_RULES_TEXT);
      done();
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(IMPORT_RULES_TEXT).then(done);
    } else {
      notify('当前环境不能复制');
    }
  }

  // 书架排在最前,后面是各难度档。chips 和左右滑动共用同一顺序。
  function levelOrder() {
    return [90, 1, 2, 3, 8, 4, 5, 6, 7].filter(function (l) {
      return l === 90 || levelCount(l) > 0;
    });
  }

  function selectLevel(l, topic) {
    readLevel = +l;
    if (topic !== undefined && topic !== null) topicPick[readLevel] = +topic;
    S.settings.last_level = readLevel;
    S.settings.home_pos = { l: readLevel, y: 0 };
    saveNow();
    // 先归零再重绘,避免 innerHTML 后写 scrollTop 触发同步整页排版。
    if ($('#view').scrollTop) $('#view').scrollTop = 0;
    renderRead(true);
  }

  // 一个难度里"可滑过的页"顺序:全部 → 6 个内容类 → 考试真题 → 未分类。
  // 跟手翻页按这个顺序走完当前档,再进下一档的第一个分类(全部)。
  function topicSteps(l) {
    var arts = levelArts(l);
    var out = [0].concat(topicsIn(arts));
    if (hasUntagged(arts)) out.push(-1);
    return out;
  }

