/* 闲读 · 手机版
 * 单页应用:内置语料与词典在 www/data/ 下,进度存在本机 localStorage。
 * 导入的图书、AI 译文存在 IndexedDB;联网只发生在你主动点 AI 的时候。
 */
(function () {
  'use strict';

  /* ---------------- 常量 ---------------- */
  var STAGES = [[1, '初遇'], [4, '再见'], [8, '熟识'], [12, '掌握']];
  var STAGE_STAB = { '初遇': 0.5, '再见': 2.0, '熟识': 8.0, '掌握': 21.0 };
  var IGNORED = 98, WELLKNOWN = 99;
  var KNOWN_FLOOR = 800;
  var HINT_RANK = 6000;
  var REVIEW_CONTEXTS = 15;
  var LEVEL_NAMES = { 1: '小学', 2: '中考', 3: '高中', 8: '高中3500词', 4: '四级',
    5: '六级', 6: '考研一', 7: '考研二', 90: '书架' };
  var MODE_LABELS = { xx: '小学', zk: '初中', gk: '高中', cet4: '四级',
    cet6: '六级', advanced: '求索' };
  var MODE_ORDER = ['xx', 'zk', 'gk', 'cet4', 'cet6', 'advanced'];
  // 学习目标只决定“默认已掌握”的词：上一个难度及更低的全部词汇。
  // 小学没有更低档，只靠最常用基础词(KNOWN_FLOOR)保底。
  var TAG_MODES = {
    xx: [], zk: ['xx'], gk: ['xx', 'zk'],
    cet4: ['xx', 'zk', 'gk'], cet6: ['xx', 'zk', 'gk', 'cet4'],
    advanced: ['xx', 'zk', 'gk', 'cet4', 'cet6']
  };
  // 正文划线 = 当前档的“新增词”：带本档标签、不带任何更低档标签。
  // 更低档已覆盖的词不划线，优先突出新词；求索只划没进任何分级表的词。
  var TIER_ORDER = ['xx', 'zk', 'gk', 'cet4', 'cet6', 'ky', 'toefl', 'ielts', 'gre'];
  var GOAL_TIER = { xx: 'xx', zk: 'zk', gk: 'gk', cet4: 'cet4', cet6: 'cet6' };
  var MASTERY_RANGES = [
    { key: 'xx', label: '小学' },
    { key: 'zk', label: '初中' },
    { key: 'gk', label: '高中' },
    { key: 'cet4', label: '四级' },
    { key: 'cet6', label: '六级' },
    { key: 'ky', label: '考研' }
  ];
  var STORE_KEY = 'ldleRead.mobile.v1';
  var AI_KEY_STORE = 'ldleRead.aiKey.v1';
  var MM_KEY_STORE = 'ldleRead.mmToken.v1';
  var MM_QUEUE_STORE = 'ldleRead.mmQueue.v1';
  var DB_NAME = 'ldleRead.mobile';
  var DB_VER = 4;
  var AI_API = 'https://api.deepseek.com/chat/completions';
  var AI_MODEL = 'deepseek-chat';
  var AI_BASE_DEFAULT = 'https://api.deepseek.com/v1';
  var HISTORY_MAX = 200;
  var READPOS_MAX = 300;
  var DEFAULT_FAV = { id: 'def', name: '默认收藏' };
  var DEFAULT_SETTINGS = {
    goal_words: 150, font_size: 19, theme: 'auto', known_mode: 'zk',
    line_height: 1.78, reader_font: 'serif',
    known_rank: 1400, show_trans: false, recent: [], last_review: '',
    tts_rate: 0.9, tts_pitch: 1.0, ttsGuide: 0, auto_speak: 1,
    last_level: 2, home_pos: null, trans_provider: 'bing', onboarded: 0,
    resume_stem: '',       // 被清后台时正在读的文章;冷启动据此回到原位置
    cont_pill: 1,          // 接着读浮条:1 显示 / 0 关闭(外观设置里可关)
    cont_pill_y: 0.89,     // 浮条纵向位置,0=最上 1=最下
    review_no_first: true,
    review_limit: 30,      // 每日复习量(今天最多从待复习池拉多少个词)
    review_order: 'due',   // 复习选词顺序:new 新词优先 / due 历史优先 / random 随机抽取
    update_freq: 'launch', // 自动检查更新:launch / 3 / 7 / never
    update_last: 0,        // 上次成功检查的时间戳 ms
    update_skip: '',       // 点 × 忽略的版本号
    update_channel: 'stable', // 更新通道:stable 自动查正式版 / beta 只手动查测试版
    dict_order: [],           // 词典优先度:['u:<id>',...,'ecdict','ecdict_big','builtin']
    userdict_prefs: {},       // 每本用户词典的显示设置:{id:{en:0|1,ex:0|1}}
    mm_sync: 'auto',          // 墨墨同步:auto 每 10 秒发一次 / manual 在设置里手动同步
    mm_card_btn: 1,           // 墨墨绑定后,单词卡是否显示「同步到墨墨」
    ai_base_url: AI_BASE_DEFAULT, // AI 接口:OpenAI 兼容 Base URL(Key 仍在 localStorage 单独存)
    ai_model: AI_MODEL,       // AI 模型名
    ai_read_strategy: 'balanced', // AI 阅读文章:生成策略
    ai_read_len: 'auto',      // 长度:auto / short / medium / long
    ai_read_difficulty: 'moderate', // 难度:easy / moderate / challenge
    ai_read_density: 'standard',    // 生词密度:low / standard / high
    ai_read_type: 'auto',     // 文章类型:auto / 具体类型
    ai_read_mark: 1,          // 目标词标记:1 词汇复习模式 / 0 阅读模式
    ai_read_sel_detail: 0,    // 选词列表是否展开单词详情:0 折叠 / 1 展开
    ai_read_sel_rare_open: 0, // 选词列表「不常用 / 已掌握」分组是否展开:0 折叠 / 1 展开
    dev_mode: 0               // 连点「闲」10 次开启,只在设置里多一个开发者入口
  };
  // 正文字号/行距只认这几档,老存档里的其他值在 normalizeState 里就近归位。
  var FONT_SIZES = [17, 19, 21, 23];
  var LINE_HEIGHTS = [1.6, 1.78, 2];
  var READER_FONTS = {
    serif: 'Georgia, "Noto Serif", "Source Serif Pro", serif',
    sans: '"Noto Sans", Roboto, "Droid Sans", "Microsoft YaHei UI", "PingFang SC", sans-serif'
  };
  function nearestOf(v, list, def) {
    var n = +v;
    if (!isFinite(n)) return def;
    var best = list[0];
    for (var i = 1; i < list.length; i++) {
      if (Math.abs(list[i] - n) < Math.abs(best - n)) best = list[i];
    }
    return best;
  }

  // 词内撇号连着字母才算一个词:rock’n’roll 不拆,结尾撇号(man' / 'I')不吃进词里。
  var WORD_RE = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+(?:[’'][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+)*/g;
  // 重音字母折回 ASCII 再查词:cliché→cliche、Ødegaard→odegaard,不然会被截成 clich/degaard。
  var ACC_FOLD = { 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'ß': 'ss', 'đ': 'd', 'ð': 'd',
    'ł': 'l', 'þ': 'th', 'ı': 'i' };
  function foldAccents(s) {
    s = String(s || '').toLowerCase();
    if (s.normalize) s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return s.replace(/[æœøßđðłþı]/g, function (c) { return ACC_FOLD[c] || c; });
  }
  var URL_RE = /(?:https?:\/\/|www\.)\S+/ig;
  var ORD_RE = /(\d)(?:st|nd|rd|th|s)\b/ig;
  var SENT_SPLIT_RE = /(?<=[.!?])(["”’']?)\s+/g;
  var ABBR_RE = /\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|vs|etc|al|No|Fig|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|e\.g|i\.e)\.$/i;
  var SUFFIXES = [['ies', 'y'], ['es', ''], ['s', ''], ['ed', 'e'], ['ed', ''], ['d', ''],
    ['ing', 'e'], ['ing', ''], ['er', 'e'], ['er', ''], ['est', 'e'], ['est', '']];
  var BAD_LEMMA = {
    i: 'zoning', s: 'yrs', t: 'youngest', d: 'wrought', r: 'younger',
    feed: 'fee', number: 'numb', does: 'doe', rent: 'rend', bit: 'bite',
    ground: 'grind'
  };
  var PROPER_RE = /[（(](专名|人名|女子名|男子名|姓氏|地名|国名|城市名|州名|河名|山名|书名|片名|品牌名|公司名|缩写)/;

  /* ---------------- 运行时 ---------------- */
  var CORE_A = [];            // 内置语料
  var A = [];                 // 内置 + 导入 + AI 文章
  var A_MAP = {};             // stem → 文章
  var DICT = {};              // 词 → [音标, 释义, 词频, 考试标签]
  var LEMMA = {};             // 变形 → 原形
  var BOOKS = [];             // IndexedDB 里的导入图书 / AI 文章
  var AI_TR = {};             // 主题 → {c:[段落译文]}
  var S = null;               // 存档
  var current = 'read';
  var readerStem = null;
  var showTrans = false;
  var readLevel = null;
  var levelStripScroll = 0;   // 难度条左右拖动的位置
  var homePosTimer = 0;
  var openBooks = {};         // 书架里的折叠状态
  var pendingBook = null;
  var aiBusy = false;
  var aiTransActive = false;   // AI 翻译进行中(含后台运行)
  var aiTransBg = false;       // 翻译加载界面已隐藏到后台
  var aiTransStem = '';
  var aiTransLastText = '';
  var aiSeq = 0;
  var aiWait = {};
  var devTaps = 0, devTapTimer = 0;
  var bingWait = {};
  var bingSeq = 0;
  var mmWait = {};
  var mmSeq = 0;
  var mmBusy = false;
  var mmTimer = 0;
  var mmAuthFail = false;
  var mmFailN = 0;
  var mmNextAt = 0;
  var dictWait = {};
  var dictSeq = 0;
  var upWait = {};
  var upSeq = 0;
  var upBusy = false;
  var upAutoDone = false;   // launch 模式:一次启动最多自动查一次
  var upPopupSeen = false;  // 本次启动是否已经自动弹过更新框(不落盘)
  var idbPromise = null;
  var wbQuery = '', wbFilter = 'all', wbLimit = 80;
  var revWord = '', revList = [], revBatch = [], revReveal = false, revCloze = false;
  var revRanked = null;       // {word, rev, list}
  var revScroll = 0;
  var reviewFrom = 'me';
  // 背单词流程:phase = list(今日主页) / ask(当前单词) / done(本轮结束)。
  // active 是当前复习池(最多 5 个词,active[0] 是卡面),queue 是还没拉进池的词。
  var fc = { active: [], queue: [], phase: 'list', revealed: false,
             done: 0, missCount: 0, lock: 0, suppressEnter: false };
  var scCache = {};           // 原句 → 中文,只存本机,不进导出存档
  var SC_CACHE_MAX = 900;
  var readerFrom = 'read';
  var listScroll = 0;         // 进阅读页前的列表位置,返回时还原
  var readPosTimer = 0;       // 阅读页滚动防抖
  var APP_VERSION = '1.9.8.2';
  var APP_CODE = 82;
  // 更新走 GitHub Release。仓库改名只改这两行,其余地址都是从这里拼出来的。
  // 安装包地址不写死:每个版本的资产名带版本号(IdleRead-1.6.0.apk),只能从接口拿。
  var GH_HOME = 'https://github.com/lixiuyuanan/IdleRead';
  var GH_RELEASES = GH_HOME + '/releases';
  // 完整英汉词典 ECDICT 按需下载。难度标注永远走内置词表,这份只做释义来源。
  // SHA 已填真值:正式构建必须校验。只有本地测试临时把 SHA 置空才走跳过分支。
  var DICT_PACK_VERSION = '2.1.0';
  var DICT_PACK_URL = GH_HOME + '/releases/download/dict-2.1.0/ecdict-shards.zip';
  var DICT_PACK_SHA = 'ddc8964528225782478ec5ee8c1da0ae8683f9155c433f6e2514a91b440d9944';
  var DICT_PACK_SIZE = 15747804;     // 字节(以线上资产 Content-Length 为准)
  var DICT_PACK_ENTRIES = 768738;    // 预装显示用;安装后以 manifest 的 entries 为准
  // 第三本大词库:ECDICT stardict.csv 全量(含短语/专名),三字母分片,可选下载。
  var DICT_BIG_PACK_VERSION = '1.1.0';
  var DICT_BIG_PACK_URL = GH_HOME + '/releases/download/dict-big-1.1.0/ecdict-big-shards.zip';
  var DICT_BIG_PACK_SHA = '8f86e39644e947aebd07274c7ff8cdfa68cc85534ce7c7f941d948aa265cc58e';
  var DICT_BIG_PACK_SIZE = 63551868;
  var DICT_BIG_PACK_ENTRIES = 3386023;
  // 数据口径:只留含汉字的释义(纯英文已剔除),多义项用 " / " 分隔;只收原形,
  // 变形靠 headOf/lemma 归一;不含 tag 列,不参与难度判定。
  var DICT_BASE_COUNT = 66503;       // 内置 dict.json 词条数
  // 镜像只做前缀拼接。2026-12-24 实测保留 5 个：均支持任意偏移 Range 分块，
  // 连续多轮随机分块全部成功；直连由原生自动垫底。
  // 旧源（gh-proxy.org、gh-proxy.com、gh.ddlc.top、ghproxy.cxkpro.top 等）
  // 实测超时或 429，已从内置清单移出。
  var DEFAULT_MIRRORS = [
    { name: 'g.blfrp.cn', prefix: 'https://g.blfrp.cn/' },
    { name: 'ghproxy.monkeyray.net', prefix: 'https://ghproxy.monkeyray.net/' },
    { name: 'ghgo.de5.net', prefix: 'https://ghgo.de5.net/' },
    { name: 'ghproxy.imciel.com', prefix: 'https://ghproxy.imciel.com/' },
    { name: 'github.tbap.top', prefix: 'https://github.tbap.top/' }
  ];
  // 内置清单的生成日期：用户没同步过远端清单时，用它和远端 updated 比新旧。
  var MIRRORS_BUILT_AT = '2026-12-24';
  // 当前生效的镜像列表（同步成功后会被替换）。
  var GH_MIRRORS = DEFAULT_MIRRORS.slice();
  // 镜像同步的临时状态：{state, text}
  var mirrorSync = null;
  // 远端清单新旧检查：{state: ''|'checking'|'stale'|'ok'|'fail', at: 毫秒}
  var mirrorCheck = { state: '', at: 0 };
  // 最近一次检查到的版本;只在内存里,不写存档。{version,url,notes}
  var latestRel = null;
  // 应用内下载安装的实时状态:{state, text}。state 由原生桥推过来。
  var apkState = null;
  // 跟手翻页的手势状态;busy 期间锁页面滚动、不接新的滑动。
  var swap = { busy: false, dragging: false, mode: '', dir: 1, w: 0, edge: false,
               ghost: null, cur: null, tgt: null, snap: null, tgtTop: null, stripOn: false,
               willCommit: false };
  // 朗读功能总开关:置 false 则按钮不出现、不碰原生桥,随时可整块回退
  var TTS_ON = true;
  // EPUB 解析开关:关掉就退回只认 TXT(IMPORT 入口的 accept 不用跟着改)。
  var EPUB_ON = true;
  // 两道体积门:文件 40MB、正文 400 万字符(后者与 Java EpubParser.MAX_TEXT_CHARS 同口径)。
  var EPUB_MAX_BYTES = 40 * 1024 * 1024;
  var EPUB_MAX_CHARS = 4000000;
  var EPUB_TOO_BIG = '这本书太大了（超过 40MB），暂不支持导入';
  var EPUB_TOO_LONG = '这本书太长了（正文超过 400 万字符），暂不支持导入';
  var tts = { on: false, stem: '', idx: 0, sent: 0, seq: 0 };
  var ttsGap = 0;
  var sheetWord = null, sheetDirty = false;
  var wordStack = [];         // 单词卡相关词跳转历史:返回上一词用
  // 完整词典(ECDICT)运行时状态。dictState 来自原生 dictStatus();
  // dictInstall 是下载面板状态;dictShardWarm 记住哪些首字母分片已确认加载过。
  var dictState = null;
  var dictInstall = null;
  var dictShardWarm = {};
  var dictWarmPending = {};
  // 第三本大词库(3 字母分片)的独立状态。
  var dictBigState = null;
  var dictBigInstall = null;
  var dictBigShardWarm = {};
  var dictBigWarmPending = {};
  var dictMemo = {};          // 显示的拆词结果缓存,切词典/装删时清空
  var dictRetryTimer = 0, dictRetryHead = '';
  // 用户词典(MDX / StarDict)状态。多本可同时打开,按来源键 u:<id> 查词。
  var userDicts = [];
  var userDictActive = '';    // 旧接口 active;新流程按 dictOrder 排序
  var userDictImporting = false;
  var userDictMemo = {};
  var userDictMemoKeys = [];
  var userDictEnOnly = {};    // 运行时推断:哪本词典只有英文(用于隐藏英文释义开关)
  var udPendingDelete = '';   // 等原生回调确认后清理 prefs
  // 长按划线的浮层状态:ranges = 当前选中的段内字符区间(可拖手柄改),cov = 被选区覆盖的划线 id。
  var pop = { stem: '', para: -1, ranges: [], cov: [], id: '', on: false,
              busy: false, zh: '', fail: false, note: false, confirm: false,
              // 译文请求令牌:选区一变就作废旧回包,免得旧译文串到新选区上。
              trSeq: 0, trOwn: 0, trText: '' };
  var hd = { on: false, side: '' };   // 正在拖哪一端的手柄
  var mkSeq = 0;             // 划线 id 的自增后缀
  var mkConfirm = '';        // 收藏卡里「删除」二次确认中的那条 id
  var mkZhBusy = '';
  var favTab = 'arts';       // 收藏页当前 tab:arts=文章 / mk=划线
  var favScroll = { arts: 0, mk: 0 };   // 两个 tab 各自的滚动位置
  var topAction = null;
  var topAiAction = null;
  var saveTimer = 0;
  var booted = false;

  var headCache = new Map();
  var knownCache = new Map();
  var hiCache = new Map();
  var hintCache = new Map();  // stem → {rev, hint, learn}
  var auditCache = new Map(); // stem → {rev, rate, name, cls} 难易度体检
  var ctxCache = new Map();
  var sentences = null;
  var cachesRev = 0;

  /* ---------------- 工具 ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  /* 乱码防御:联网词典、免费/DeepSeek 译文、导入的 txt 都可能带进零宽字符、
     控制符或没解开的字面 \r\n。规则与 tools/lint_text.py 对齐,改这里要同步改那边。
     真正的换行要留着:译文是一段一句的。 */
  var ZW_RE = /[\u200b\u200c\u200d\u2060\ufeff\u00ad]/g;
  var CTL_RE = /[\u0000-\u0008\u000e-\u001f\u007f-\u009f]/g;
  var LIT_ESC_RE = /\\r\\n|\\r|\\n/g;
  function cleanText(s) {
    if (s == null) return '';
    var t = String(s);
    if (!t) return '';
    if (t.indexOf('\r') >= 0) t = t.replace(/\r\n?/g, '\n');
    t = t.replace(ZW_RE, '').replace(CTL_RE, '')
      .replace(LIT_ESC_RE, '\n');
    if (t.indexOf('\ufffd') >= 0) t = t.replace(/\ufffd+/g, '');
    return t.replace(/[\u00a0\t\f\u000b]+/g, ' ')
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/[ \t]+(\n|$)/g, '$1').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  // 用户词典文本里的 \u0001 是 MDX 解析器留下的结构标记,清洗时要保住。
  function cleanUdText(s) {
    return cleanText(String(s == null ? '' : s).replace(/\u0001/g, '\ue000'))
      .replace(/\ue000/g, '\u0001');
  }
  // 音标专用:ECDICT 把长音符 ɜː 写成了一串反斜杠加冒号、把 ɡ 写成了 ^。
  function cleanPhon(s) {
    return cleanText(s).replace(/\\{1,}:/g, 'ɜː').replace(/\^/g, 'ɡ')
      // 开头的 . / , 是旧式次重音标记,换成 IPA 的 ˌ;ɒ 统一写成 ɔ(用户看到的两处不一致)。
      .replace(/^\s*[.,]\s*/, 'ˌ').replace(/^ˌ['ˈ]/, 'ˌ').replace(/ɒ/g, 'ɔ');
  }
  // 整段译文列表的原地清洗。老数据(IndexedDB 里 1.5.9 之前存的)也走这一道;
  // 先用一个便宜的探测挡住绝大多数干净段落,别在启动路径上做无谓的正则。
  var DIRTY_RE = /[\u200b\u200c\u200d\u2060\ufeff\u00ad\r\ufffd\u0000-\u0008\u007f-\u009f]|\\[rn]/;
  function cleanTrans(list) {
    if (!list || !list.length) return list;
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (typeof x === 'string' && DIRTY_RE.test(x)) list[i] = cleanText(x);
    }
    return list;
  }

  function fmt(n) { return Number(n || 0).toLocaleString('zh-CN'); }
  function wordsOf(text) { return (String(text || '').match(WORD_RE) || []).length; }
  function notify(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 1900);
  }
  // 通知原生壳开启/更新/关闭前台保活(生成文章、翻译共用),浏览器里静默跳过。
  function sysKeepAlive(on, text) {
    try {
      if (window.Android && typeof window.Android.aiKeepAlive === 'function') {
        window.Android.aiKeepAlive(!!on, String(text || ''));
      }
    } catch (e) {}
  }
  // 后台任务浮条:同时只显示一个(生成/翻译),点它执行对应回调。
  var bgPill = { kind: '', fn: null };
  function showBgPill(kind, text, fn) {
    var el = $('#bgPill');
    if (!el) return;
    bgPill.kind = kind;
    bgPill.fn = fn || null;
    el.innerHTML = '<i class="bg-pill-dot"></i><span>' + esc(text) + '</span>';
    el.classList.remove('hidden');
  }
  function hideBgPill(kind) {
    if (kind && bgPill.kind && bgPill.kind !== kind) return;
    var el = $('#bgPill');
    if (el) el.classList.add('hidden');
    bgPill.kind = '';
    bgPill.fn = null;
  }
  function bgPillClick() {
    var fn = bgPill.fn;
    if (!fn) return;
    fn();
  }

  function isoDate(d) {
    var m = d.getMonth() + 1, day = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' : '') + m + '-' + (day < 10 ? '0' : '') + day;
  }
  var todayKeyCache = '', todayKeyAt = 0;
  function todayKey() {
    var now = Date.now();
    if (todayKeyCache && now - todayKeyAt < 5000) return todayKeyCache;
    var s = isoDate(new Date(now));
    todayKeyCache = s;
    todayKeyAt = now;
    return s;
  }
  function parseDay(value, fallback) {
    if (value instanceof Date) return value;
    var s = String(value || '').slice(0, 10);
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
    return fallback || new Date();
  }
  function addDays(d, n) {
    var x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }
  function dayDiff(a, b) {
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }

  /* ---------------- 词形 / 词典 ---------------- */
  function stemVariants(w) {
    var out = [];
    for (var i = 0; i < SUFFIXES.length; i++) {
      var suf = SUFFIXES[i][0], add = SUFFIXES[i][1];
      if (w.length > suf.length && w.slice(-suf.length) === suf && w.length - suf.length >= 3) {
        out.push(w.slice(0, -suf.length) + add);
      }
    }
    if (w.length > 4 && w[w.length - 1] === w[w.length - 2] && 'aeiou'.indexOf(w[w.length - 1]) < 0) {
      out.push(w.slice(0, -1));
    }
    return out;
  }

  function headOf(word) {
    var key = String(word || '').toLowerCase().trim().replace(/’/g, "'").replace(/'s$/, '');
    var hit = headCache.get(key);
    if (hit !== undefined) return hit;
    // 缩写先还原再走词典:dict.json 里没有 we'll/didn't 这类写法,不还原会被当成生词。
    // 不规则项(i'll/can't/shan't)查表,'ll / n't 的规则项直接剥后缀。
    var w = own(CONTRACT, key) || key;
    if (!dictOwn(w) && !lemmaOwn(w)) {
      var folded = foldAccents(w);
      if (folded !== w) w = folded;
    }
    if (!dictOwn(w)) {
      if (/'ll$/.test(w)) w = w.slice(0, -3);
      else if (/n't$/.test(w)) w = w.slice(0, -3);
    }
    var bad = own(BAD_LEMMA, w);
    var base = w;
    var lw = lemmaOwn(w);
    if (lw && lw !== bad) {
      base = lw;
    } else {
      var de = dictOwn(w);
      if (de && (de[2] || de[3])) {
        base = w;
      } else {
        var vs = stemVariants(w);
        for (var i = 0; i < vs.length; i++) {
          var cand = lemmaOwn(vs[i]) || vs[i];
          var e = dictOwn(cand);
          if (e && (e[2] || e[3])) { base = cand; break; }
        }
      }
    }
    if (headCache.size > 60000) headCache.clear();
    headCache.set(key, base);
    return base;
  }

  // 所有「词 → 值」的查找表都是普通对象,原型链上有 constructor / toString /
  // valueOf 这些名字。词典里恰好有 constructor 这个词,直接 x[k] 会拿到
  // Object.prototype 上的内置成员(界面上就显示成 function Object() {...})。
  // 取值一律走这里,只认自有属性。
  function own(o, k) {
    return (o && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : null;
  }
  function dictOwn(key) { return own(DICT, key); }
  function lemmaOwn(key) { return own(LEMMA, key); }
  function dictEntry(head) {
    var v = dictOwn(head);
    return (v && typeof v === 'object') ? v : null;
  }
  function rankOf(word) {
    var v = dictEntry(headOf(word));
    return v && v[2] ? +v[2] || 0 : 0;
  }
  function tagsOf(word) {
    var v = dictEntry(headOf(word));
    if (v && v[3]) return String(v[3]).split(/\s+/).filter(Boolean);
    return [];
  }
  function lookup(word) {
    var v = dictEntry(headOf(word));
    if (v) return [cleanPhon(v[0]), cleanText(v[1])];
    var raw = dictOwn(String(word || '').toLowerCase());
    if (typeof raw === 'string') return ['', cleanText(raw)];
    return ['', ''];
  }
  // 词典音标没带斜杠,显示时统一包一层。ASCII 撇号是历史遗留的主重音标记,换成 IPA 的 ˈ。
  function phonText(p) {
    var s = cleanPhon(p);
    if (!s) return '';
    s = s.replace(/^[\[\/]+|[\]\/]+$/g, '').trim();
    if (!s) return '';
    return '/' + s.replace(/'/g, 'ˈ') + '/';
  }
  function isProper(head) {
    var v = dictEntry(head);
    return !!(v && v[1] && PROPER_RE.test(String(v[1])));
  }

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

  /* ---------------- DeepSeek ---------------- */
  function aiKey() {
    try { return String(localStorage.getItem(AI_KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function setAiKey(k) {
    try {
      if (k) localStorage.setItem(AI_KEY_STORE, k);
      else localStorage.removeItem(AI_KEY_STORE);
    } catch (e) { /* 隐私模式下存不了,只影响本次 */ }
  }
  function maskedKey() {
    var k = aiKey();
    if (!k) return '';
    if (k.length <= 10) return '已保存';
    return k.slice(0, 4) + '…' + k.slice(-4);
  }
  function transProvider() {
    return S && S.settings && S.settings.trans_provider === 'deepseek'
      ? 'deepseek' : 'bing';
  }

  function aiBaseUrl() {
    var v = S && S.settings && S.settings.ai_base_url;
    v = typeof v === 'string' ? v.trim() : '';
    return v || AI_BASE_DEFAULT;
  }
  function aiModel() {
    var v = S && S.settings && S.settings.ai_model;
    v = typeof v === 'string' ? v.trim() : '';
    return v || AI_MODEL;
  }
  // 只拼 OpenAI 兼容的 chat/completions 端点;允许用户直接填完整端点。只接受 https。
  // 按需求文档:Base URL 去掉末尾斜杠后直接接 /chat/completions(带 /v1 的也走这条)。
  function aiEndpoint(baseUrl) {
    var b = String(baseUrl || '').trim();
    if (!b) return AI_API;
    if (/\/chat\/completions$/i.test(b)) return b;
    return b.replace(/\/+$/, '') + '/chat/completions';
  }
  function aiUrlValid(url) {
    return /^https:\/\/[^\s\/]+/i.test(String(url || '').trim());
  }
  // 自定义接口时,旧版原生壳只有 aiChat(固定 DeepSeek 地址),不能悄悄换回默认地址。
  function aiNeedsCustomBridge(url) {
    return !!url && url !== AI_API && url !== aiEndpoint(AI_BASE_DEFAULT);
  }
  function aiDefaultEffort(model) {
    var m = String(model || '');
    if (!/^glm-5/i.test(m)) return '';
    if (/^glm-5\.(3|4)/i.test(m)) return 'low';
    return 'high';
  }
  function aiCall(messages, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var key = opts.key || aiKey();
      if (!key) { reject(new Error('还没有设置 AI API Key，请到「我的 → 设置 → 数据与 API Key」填写')); return; }
      var model = opts.model || aiModel();
      var url = opts.baseUrl ? aiEndpoint(opts.baseUrl) : aiEndpoint(aiBaseUrl());
      if (!aiUrlValid(url)) { reject(new Error('AI 接口地址无效，只支持 https 地址')); return; }
      var payload = {
        model: model, messages: messages, stream: false,
        temperature: opts.temperature === undefined ? 0.3 : opts.temperature,
        max_tokens: opts.max_tokens || 4000
      };
      if (opts.json) payload.response_format = { type: 'json_object' };
      // 智谱 GLM-5 系列默认强制深度思考,不传 reasoning_effort 会耗尽 max_tokens 导致正文为空;
      // 5.3/5.4 支持 low/high/max,默认用 low 降低思考耗时;旧版 5.x 仍用 high 兜底,其他模型不写。
      var effort = opts.reasoning_effort || aiDefaultEffort(model);
      if (effort) payload.reasoning_effort = effort;
      var body = JSON.stringify(payload);
      function done(data) {
        data = data || {};
        var out = { text: String(data.content || ''), usage: data.usage || null,
          finish: data.finish || '', reasoning: String(data.reasoning || '') };
        if (opts.withUsage) {
          resolve(out);
        } else {
          resolve(out.text);
        }
      }
      if (typeof window.__aiMock === 'function') {
        try {
          Promise.resolve(window.__aiMock(messages, opts)).then(function (data) {
            if (typeof data === 'string') done({ content: data });
            else done(data);
          }).catch(reject);
        } catch (e) { reject(e); }
        return;
      }
      if (window.Android && (typeof window.Android.aiChatUrl === 'function'
          || typeof window.Android.aiChat === 'function')) {
        var hasUrlBridge = typeof window.Android.aiChatUrl === 'function';
        if (!hasUrlBridge && aiNeedsCustomBridge(url)) {
          reject(new Error('当前安装包不支持自定义 AI 接口，请更新到最新版'));
          return;
        }
        var id = 'ai' + (++aiSeq) + '-' + Date.now();
        var timer = setTimeout(function () {
          if (!aiWait[id]) return;
          delete aiWait[id];
          reject(new Error('请求超时,请检查网络后重试'));
        }, opts.timeout || 180000);
        aiWait[id] = {
          resolve: function (data) { clearTimeout(timer); done(data); },
          reject: function (err) { clearTimeout(timer); reject(err); }
        };
        try {
          if (hasUrlBridge) window.Android.aiChatUrl(id, url, body, key);
          else window.Android.aiChat(id, body, key);
        }
        catch (e) {
          clearTimeout(timer);
          delete aiWait[id];
          reject(new Error('无法连接网络组件'));
        }
        return;
      }
      // 浏览器里直接调;Android 外壳会走上面的原生桥,避开 CORS。
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      if (ctrl && opts.signal) {
        if (opts.signal.aborted) ctrl.abort();
        else opts.signal.addEventListener('abort', function () { ctrl.abort(); });
      }
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: body,
        signal: ctrl ? ctrl.signal : undefined
      }).then(function (r) {
        return r.text().then(function (raw) {
          if (!r.ok) throw new Error('接口返回 ' + r.status + ' ' + raw.slice(0, 160));
          var obj = JSON.parse(raw);
          var ch0 = obj && obj.choices && obj.choices[0];
          var msg0 = ch0 && ch0.message;
          var txt = msg0 && msg0.content;
          if (!txt) {
            if (ch0 && ch0.finish_reason === 'length') {
              var le = new Error('接口没有返回内容（输出被长度限制截断）');
              le.truncated = true;
              throw le;
            }
            throw new Error('接口没有返回内容');
          }
          done({ content: String(txt), usage: obj.usage || null,
            finish: ch0.finish_reason || '', reasoning: (msg0 && msg0.reasoning_content) || '' });
        });
      }).catch(function (e) {
        if (e && e.truncated) { reject(e); return; }
        var msg = String(e && e.message || e);
        if (e && e.name === 'AbortError') { reject(new Error('已取消')); return; }
        if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
          msg = '浏览器直连被拦截了;装成 App 后会走系统网络';
        }
        reject(new Error(msg));
      });
    });
  }
  // AI 网关统一入口:OpenAI 兼容 JSON 任务,带格式/网络重试、取消、不记 Key。
  // opts: { model, baseUrl, temperature, max_tokens, timeout, signal, retries, json, withUsage, onAttempt }
  // 输出被长度截断(finish_reason=length 或 JSON 不完整)时自动把 max_tokens 放大重试,最多 2 次;
  // 仍截断时返回已解析出的部分对象(truncated=true),交给上层尽量修复或降级处理。
  function aiCallJson(messages, opts) {
    opts = opts || {};
    var retries = opts.retries === undefined ? 1 : opts.retries;
    var netRetried = 0, jsonRetried = 0, tokRetried = 0;
    var maxTok = opts.max_tokens || 4000;
    // DeepSeek 输出上限 8192,其他(如 GLM-5)放宽到 3 万;截断时自动加大,不写死小上限。
    var TOK_CAP = /deepseek/i.test(String(opts.model || aiModel())) ? 8192 : 30000;
    if (maxTok > TOK_CAP) maxTok = TOK_CAP;
    var lastPartial = null;
    function grow(mt) { return Math.min(TOK_CAP, Math.max(mt * 2, mt + 4000)); }
    function once(msgs, mt) {
      if (opts.signal && opts.signal.aborted) return Promise.reject(new Error('已取消'));
      return aiCall(msgs, {
        key: opts.key, model: opts.model, baseUrl: opts.baseUrl,
        temperature: opts.temperature, max_tokens: mt,
        timeout: opts.timeout, json: opts.json !== false, withUsage: true,
        signal: opts.signal, reasoning_effort: opts.reasoning_effort
      }).then(function (res) {
        var text = typeof res === 'string' ? res : (res && res.text) || '';
        var usage = (res && res.usage) || null;
        var finish = (res && res.finish) || '';
        var obj = aiExtractJson(text);
        var truncated = finish === 'length';
        if (truncated) {
          if (obj) lastPartial = { data: obj, text: text, usage: usage, finish: finish, truncated: true };
          var te = new Error('AI 输出被长度限制截断，格式不完整');
          te.format = true; te.truncated = true; te.raw = text;
          throw te;
        }
        if (!obj) {
          var e = new Error('AI 返回的格式不对，不是合法 JSON');
          e.format = true;
          e.truncated = aiLooksTruncated(text);
          e.raw = text;
          throw e;
        }
        return { data: obj, text: text, usage: usage, finish: finish, truncated: false,
          reasoning: (res && res.reasoning) || '' };
      }).catch(function (err) {
        if (err && err.abort) throw err;
        var truncatedErr = !!(err && err.truncated);
        if (truncatedErr && tokRetried < 2 && mt < TOK_CAP) {
          tokRetried++;
          if (opts.onAttempt) opts.onAttempt('tokens');
          return once(msgs, grow(mt));
        }
        if (err && err.format && jsonRetried < 1) {
          jsonRetried++;
          if (opts.onAttempt) opts.onAttempt('retry');
          var hint = truncatedErr
            ? 'Your previous reply was cut off or was not valid JSON. Reply again with ONLY one complete valid JSON object, no markdown fences, no extra text.'
            : 'Your previous reply was not valid JSON. Reply again with ONLY a single valid JSON object, no markdown fences, no extra text.';
          return once(msgs.concat([{ role: 'user', content: hint }]), grow(mt));
        }
        if (lastPartial && truncatedErr) return lastPartial;
        if (!err.format && !(err && err.abort) && netRetried < retries && aiNetError(err)) {
          netRetried++;
          if (opts.onAttempt) opts.onAttempt('net');
          return once(msgs, mt);
        }
        throw err;
      });
    }
    return once(messages, maxTok);
  }
  // 粗判 JSON 文本是否明显被截断:括号不配对 / 末尾停在字符串或冒号里。
  function aiLooksTruncated(text) {
    var t = String(text || '').trim();
    if (!t) return true;
    var lo = t.indexOf('{');
    if (lo < 0) return false;
    var depth = 0, inStr = false, esc = false;
    for (var i = lo; i < t.length; i++) {
      var c = t.charAt(i);
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') depth--;
    }
    if (depth !== 0 || inStr) return true;
    return /[:,]\s*$/.test(t) || /```\s*$/.test(t);
  }
  // 从模型文本里抠出 JSON 对象:去 ```json 围栏,取第一个 { 到最后一个 }。
  // 输出被截断时尽量补齐括号和引号,返回还能用的部分对象。
  function aiExtractJson(text) {
    var t = String(text || '').trim();
    if (!t) return null;
    t = t.replace(/^\s*```[a-zA-Z0-9_-]*\s*/, '').replace(/\s*```\s*$/, '').trim();
    var lo = t.indexOf('{');
    if (lo < 0) return null;
    // 末尾被截断时没有闭合 },先尝试修复截断部分;否则取完整 {...}。
    var hi = t.lastIndexOf('}');
    if (hi > lo && !aiLooksTruncated(t.slice(lo))) {
      var cand = t.slice(lo, hi + 1);
      try {
        var obj = JSON.parse(cand);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
      } catch (e) { /* 尝试修复截断 */ }
    }
    var rep = aiRepairJson(t.slice(lo));
    if (rep) return rep;
    if (hi > lo) {
      try {
        var obj2 = JSON.parse(t.slice(lo, hi + 1));
        if (obj2 && typeof obj2 === 'object' && !Array.isArray(obj2)) return obj2;
      } catch (e2) { /* ignore */ }
    }
    return null;
  }
  // 模型不按 JSON 输出时,从纯文本里尽量抠出文章:{title, paragraphs}。
  // 支持:JSON 片段(带 title/paragraphs 键)、Markdown 标题 + 段落、带 Title:/Paragraph 标号的纯文本。
  function aiSalvageArticle(text) {
    var raw = String(text || '').trim();
    if (!raw) return null;
    raw = raw.replace(/^\s*```[a-zA-Z0-9_-]*\s*/, '').replace(/\s*```\s*$/, '').trim();
    // 1) 尽量从文本里找 title 和 paragraphs 字段(即使外层不是合法 JSON)。
    var title = '';
    var mt = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
    if (mt) {
      try { title = JSON.parse('"' + mt[1] + '"'); } catch (e) { title = mt[1]; }
    }
    var paras = [];
    // 2) 若像 JSON 片段,逐个抠出 "..." 字符串(转义还原)。
    var arrM = /"paragraphs"\s*:\s*\[([\s\S]*)/.exec(raw);
    if (arrM) {
      var seg = arrM[1];
      var re = /"((?:[^"\\]|\\.)*)"/g, m, lastEnd = 0;
      while ((m = re.exec(seg))) {
        var s = '';
        try { s = JSON.parse('"' + m[1] + '"'); } catch (e2) { s = m[1]; }
        s = String(s || '').trim();
        if (s && s.length > 12) paras.push(s);
        lastEnd = re.lastIndex;
        if (paras.length >= 40) break;
      }
      // 输出被截断时最后一段可能没有闭合引号,把尾部残段也收进来。
      var tail = seg.slice(lastEnd);
      var tq = tail.indexOf('"');
      if (tq >= 0 && paras.length < 40) {
        var rest = tail.slice(tq + 1).replace(/\\"/g, '"').replace(/\\n/g, ' ').trim();
        if (rest.length > 12) paras.push(rest);
      }
    }
    // 3) 去掉 JSON 外壳/键名/花括号,剩余文本按空行切段;第一行短文本当标题。
    if (!paras.length) {
      var body = raw;
      body = body.replace(/^\s*\{?\s*"?(title|paragraphs)"?\s*:?\s*/i, '');
      body = body.replace(/^\s*"\s*paragraphs\s*"\s*:\s*\[/i, '');
      body = body.replace(/^\s*\[/, '').replace(/\]\s*\}?\s*$/, '').replace(/\}\s*$/, '');
      // 行首行尾的引号与逗号(JSON 数组里的段)
      var lines = body.split(/\r?\n/);
      var cur = [];
      function flushCur() {
        var t = cur.join(' ').replace(/^[\s",{}[\]]+|[\s",{}[\]]+$/g, '').trim();
        if (t && t.length > 8) paras.push(t);
        cur = [];
      }
      function isChatter(s) {
        // 模型常见开场白/收尾话术,不能当正文段落。
        if (/^```/.test(s)) return true;
        if (/^(here('s| is)|sure[,.!]?|of course|below is|this is the|note:|以下是|好的|下面|这是)/i.test(s)) return true;
        if (/[:：]$/.test(s) && s.length < 80) return true;
        return false;
      }
      for (var li = 0; li < lines.length; li++) {
        var ln = lines[li].trim();
        if (!ln) { flushCur(); continue; }
        if (isChatter(ln)) { if (cur.length) flushCur(); continue; }
        if (!title && /^#+\s+/.test(ln)) { title = ln.replace(/^#+\s+/, '').trim(); continue; }
        if (!title && /^(title|标题)\s*[:：]\s*/i.test(ln)) { title = ln.replace(/^(title|标题)\s*[:：]\s*/i, '').trim(); continue; }
        // 去掉段首的 "paragraphs": [ 或 1. / Paragraph 1: 标号
        ln = ln.replace(/^\s*"paragraphs"\s*:\s*\[/, '').replace(/^["'\s]+|["',\s]+$/g, '');
        ln = ln.replace(/^(paragraph|para|段)\s*\d*\s*[:：.]\s*/i, '').replace(/^\d+[.)、]\s+/, '');
        if (!ln) continue;
        if (!title && cur.length === 0 && paras.length === 0 && ln.length <= 90 && !/[.!?]$/.test(ln) && lines.slice(li + 1).some(function (x) { return x.trim(); })) {
          title = ln.replace(/^["'\s]+|["',\s]+$/g, '');
          continue;
        }
        cur.push(ln);
        if (cur.join(' ').length > 700) flushCur();
      }
      flushCur();
    }
    // 段落清理:去掉中文说明段、空段;没有正文就返回 null。
    function cjkRatio(s) {
      var cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
      var lat = (s.match(/[A-Za-z]/g) || []).length;
      return cjk + lat ? cjk / (cjk + lat) : 0;
    }
    paras = paras.map(function (p) { return String(p || '').replace(/\s+/g, ' ').trim(); })
      .filter(function (p) {
        return p.length > 20 && /[A-Za-z]/.test(p) && cjkRatio(p) < 0.35;
      });
    if (!paras.length) return null;
    if (!title) title = paras[0].split(/\s+/).slice(0, 6).join(' ');
    return { title: String(title || '').trim().slice(0, 120), paragraphs: paras };
  }
  function aiRepairJson(raw) {
    var s = String(raw || '');
    var inStr = false, esc = false, stack = [], lastSafe = -1;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (inStr) {
        if (esc) { esc = false; continue; }
        if (c === '\\') { esc = true; continue; }
        if (c === '"') { inStr = false; lastSafe = i + 1; }
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{' || c === '[') { stack.push(c === '{' ? '}' : ']'); continue; }
      if (c === '}' || c === ']') {
        if (!stack.length) break;
        stack.pop();
        lastSafe = i + 1;
        if (!stack.length) break;
        continue;
      }
      if (/[0-9A-Za-z.+\-]/.test(c)) {
        var nxt = s.charAt(i + 1);
        if (!nxt || /[\s,}\]]/.test(nxt)) lastSafe = i + 1;
      }
    }
    if (lastSafe <= 0) return null;
    var head = s.slice(0, lastSafe);
    var st = [], str = false, es = false;
    for (var j = 0; j < head.length; j++) {
      var ch = head.charAt(j);
      if (str) {
        if (es) es = false;
        else if (ch === '\\') es = true;
        else if (ch === '"') str = false;
        continue;
      }
      if (ch === '"') { str = true; continue; }
      if (ch === '{') st.push('}');
      else if (ch === '[') st.push(']');
      else if (ch === '}' || ch === ']') st.pop();
    }
    head = head.replace(/[\s,]+$/, '');
    // 去掉尾部悬空的 "key":
    head = head.replace(/,?\s*"[^"\\]*(?:\\.[^"\\]*)*"\s*:\s*$/, '');
    head = head.replace(/[\s,:]+$/, '');
    for (var k = st.length - 1; k >= 0; k--) head += st[k];
    try {
      var obj = JSON.parse(head);
      return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : null;
    } catch (e) { return null; }
  }


  // 原生外壳把结果回调到这里。
  window.__aiResult = function (id, payload) {
    var waiter = aiWait[id];
    if (!waiter) return;
    delete aiWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve({ content: String(obj.content || ''), usage: obj.usage || null,
        finish: String(obj.finish || ''), reasoning: String(obj.reasoning || '') });
      else if (obj && obj.truncated) {
        var te = new Error(obj.error || '输出被长度限制截断');
        te.truncated = true;
        waiter.reject(te);
      }
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('请求结果看不懂'));
    }
  };

  // 有道公开词典(免 Key):一次点击一个请求,只拿词性 + 中文释义。
  window.__dictResult = function (id, payload) {
    var waiter = dictWait[id];
    if (!waiter) return;
    delete dictWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve(String(obj.content || ''));
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('请求结果看不懂'));
    }
  };

  function youdaoDict(word) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.dictWord !== 'function') {
        reject(new Error('当前环境不能调用联网词典'));
        return;
      }
      var id = 'dw' + (++dictSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!dictWait[id]) return;
        delete dictWait[id];
        reject(new Error('联网词典请求超时'));
      }, 20000);
      dictWait[id] = {
        resolve: function (text) { clearTimeout(timer); resolve(text); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.dictWord(id, String(word || '')); }
      catch (e) {
        clearTimeout(timer);
        delete dictWait[id];
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (raw) {
      var obj;
      try { obj = JSON.parse(raw); }
      catch (e) { throw new Error('词典返回的内容看不懂'); }
      var arr = obj && obj.trs, trs = [];
      for (var i = 0; arr && i < arr.length; i++) {
        var tran = cleanText((arr[i] || {}).tran);
        if (!tran) continue;
        trs.push({ pos: cleanText(arr[i].pos), tran: tran });
      }
      if (!trs.length) throw new Error('词典没给出释义');
      return { phon: cleanPhon(obj.phon), trs: trs };
    });
  }

  /* ---------------- 检查更新 ---------------- */
  // 版本号比较:1.5.10 > 1.5.9。缺位当 0 处理。
  function verCmp(a, b) {
    var x = String(a || '0').split('.'), y = String(b || '0').split('.');
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var m = parseInt(x[i], 10), n = parseInt(y[i], 10);
      m = isNaN(m) ? 0 : m; n = isNaN(n) ? 0 : n;
      if (m !== n) return m > n ? 1 : -1;
    }
    return 0;
  }

  window.__updateResult = function (id, payload) {
    var waiter = upWait[id];
    if (!waiter) return;
    delete upWait[id];
    try {
      var obj = typeof payload === 'string' ? JSON.parse(payload) : payload;
      if (obj && obj.ok) waiter.resolve(obj);
      else waiter.reject(new Error((obj && obj.error) || '请求失败'));
    } catch (e) {
      waiter.reject(new Error('检查结果异常，请稍后重试'));
    }
  };

  // 更新通道:stable / beta。只认这两个值,存档里写坏了也当正式版。
  function updateChannel() {
    return S && S.settings && S.settings.update_channel === 'beta' ? 'beta' : 'stable';
  }

  // 原生壳读 GitHub Release;接口不通时原生会退到重定向地址取 tag,再退到镜像。
  // 通道一起传下去:正式版走 releases/latest,测试版走 releases 列表挑最大的预发布与正式版中较高者。
  function checkUpdate(forceCh) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.checkUpdate !== 'function') {
        reject(new Error('请在安装版 App 中检查更新'));
        return;
      }
      var channel = forceCh || updateChannel();
      var id = 'up' + (++upSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!upWait[id]) return;
        delete upWait[id];
        reject(new Error('检查更新超时'));
      }, 15000);
      upWait[id] = {
        resolve: function (o) { clearTimeout(timer); if (o) o.ch = updateChannel(); resolve(o); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.checkUpdate(id, channel); }
      catch (e) {
        clearTimeout(timer);
        delete upWait[id];
        reject(new Error('无法连接网络组件'));
      }
    });
  }

  // 只更新内存里的最新版;下载按钮直接吃这份缓存。
  // ch 记下这份结果是哪条通道查出来的,换通道后旧缓存一律不用。
  function rememberRelease(rel) {
    latestRel = { version: rel.version, url: rel.url || '', notes: rel.notes || '',
                  sha: rel.sha || '', size: +rel.size || 0,
                  pre: rel.pre === true, ch: rel.ch || '' };
  }

  // 检查成功后的公共收尾:记时间、存缓存。返回去掉 v 的版本号。
  function applyRelease(rel) {
    var version = String(rel && rel.version || '').replace(/^v/i, '');
    if (!version) return '';
    S.settings.update_last = Date.now();
    saveNow();
    rememberRelease({ version: version, url: rel.url, notes: rel.notes,
                      sha: rel.sha, size: rel.size, pre: rel.pre, ch: rel.ch });
    return version;
  }

  // 手动检查:有新版弹层,没新版提示;失败给一行提示。
  function runUpdateCheck() {
    if (upBusy) return;
    upBusy = true;
    setUpdateBusy(true);
    checkUpdate().then(function (rel) {
      var version = applyRelease(rel);
      upBusy = false;
      if (!version) {
        notify('未获取到版本号，请稍后重试');
      } else if (verCmp(version, APP_VERSION) > 0) {
        updateSheet(version);
      } else if (verCmp(version, APP_VERSION) < 0) {
        notify('远程版本 v' + version + ' 低于当前版本，不提供降级');
      } else {
        notify('已是最新版本 ' + APP_VERSION);
      }
      if (current === 'set-update') renderUpdate();
    }).catch(function (e) {
      upBusy = false;
      notify(String(e && e.message || e).indexOf('安装版 App') >= 0
        ? '请在安装版 App 中检查更新' : '检查失败,请检查网络后重试');
      if (current === 'set-update') renderUpdate();
    });
  }

  // 启动后的静默检查:不弹 toast,失败不出声,更新时间只记成功。
  // 测试版通道只查正式版:正式版高于当前测试版时照样提示,不因新的预发布打扰。
  function autoUpdateCheck() {
    if (upAutoDone || !S) return;
    upAutoDone = true;
    var ch = updateChannel();
    var freq = String(S.settings.update_freq || 'launch');
    if (freq === 'never') return;
    if (freq !== 'launch') {
      var due = Date.now() - (+S.settings.update_last || 0) >= (+freq) * 86400000;
      if (!due) return;
    }
    if (upBusy) return;
    var bannerBefore = updateBannerHTML();
    checkUpdate(ch === 'beta' ? 'stable' : null).then(function (rel) {
      if (ch === 'beta') {
        var v0 = rel ? String(rel.version || '').replace(/^v/i, '') : '';
        // 只认高于当前测试版的正式版;预发布和更低的正式版都不打扰、也不缓存。
        if (!v0 || rel.pre === true || verCmp(v0, APP_VERSION) <= 0) return;
      }
      var version = applyRelease(rel);
      if (!version || !rel.url) return;
      // 首页已经画完了才补提示条;不在别的页面打扰,提示条由下次回首页时自然带出。
      if (!bannerBefore && updateBannerHTML() && current === 'read' && !readerStem) renderRead();
      // 当前页直接弹更新框:压在最顶层,但别盖掉已经打开的面板。
      if (verCmp(version, APP_VERSION) > 0
          && S.settings.update_skip !== version
          && !upPopupSeen
          && $('#sheet').classList.contains('hidden')) {
        upPopupSeen = true;
        updateSheet(version);
      }
    }).catch(function () { /* 静默 */ });
  }

  function updateSheet(version) {
    var notes = cleanText(latestRel && latestRel.notes || '').slice(0, 300);
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">发现新版本 v' + esc(version) + '</div>'
      + '<div class="confirm-text">当前 ' + esc(APP_VERSION) + '</div>'
      + (notes ? '<div class="about-row"><p>' + esc(notes) + '</p></div>' : '')
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-sheet-act="update-later">稍后</button>'
      + '<button class="btn primary" data-sheet-act="update-download">下载安装</button>'
      + '</div>');
    $('#sheet').classList.add('sheet-top');
    $('#backdrop').classList.add('sheet-top');
  }

  // 点下载(官方/镜像):有缓存直接下;没缓存先静默查一次。
  // 同版本也放行 —— 重装、换机都要能下;失败只提示,不开浏览器。
  function downloadLatestPage(mirrorIdx) {
    if (upBusy) return;
    var ch = updateChannel();
    var rel = latestRel;
    // 缓存必须来自同一条通道:换了通道就重新查,别把正式版的包当测试版装。
    if (rel && rel.url && rel.ch === ch) {
      if (verCmp(rel.version, APP_VERSION) < 0) {
        notify('远程版本 v' + rel.version + ' 低于当前版本，不提供降级');
        return;
      }
      startApkDownload(rel.url);
      return;
    }
    upBusy = true;
    setUpdateBusy(true);
    checkUpdate().then(function (r) {
      var version = String(r && r.version || '').replace(/^v/i, '');
      if (version) {
        S.settings.update_last = Date.now();
        saveNow();
        rememberRelease({ version: version, url: r.url, notes: r.notes,
                          sha: r.sha, size: r.size, pre: r.pre, ch: r.ch });
      }
      upBusy = false;
      if (version && verCmp(version, APP_VERSION) < 0) {
        notify('远程版本 v' + version + ' 低于当前版本，不提供降级');
        if (current === 'set-update') renderUpdate();
        return;
      }
      if (!r.url) {
        notify('检查失败,暂时拿不到下载地址,请稍后重试');
        if (current === 'set-update') renderUpdate();
        return;
      }
      if (current === 'set-update') renderUpdate();
      startApkDownload(r.url);
    }).catch(function () {
      upBusy = false;
      notify('检查失败,暂时拿不到下载地址,请稍后重试');
      if (current === 'set-update') renderUpdate();
    });
  }

  function openGH(url) {
    if (window.Android && typeof window.Android.openUrl === 'function') {
      window.Android.openUrl(url);
    } else if (window.open) {
      window.open(url, '_blank');
    }
  }

  // 只改「检查新版本」按钮的文案,不整页重绘(重绘会丢滚动位置)。
  function setUpdateBusy(busy) {
    var btn = document.querySelector('[data-act="update-check"]');
    if (!btn) return;
    btn.disabled = !!busy;
    btn.textContent = busy ? '检查中…' : '检查';
  }

  /* ---------------- 镜像源：列表、同步、取用 ---------------- */

  function mirrorName(prefix) {
    return String(prefix).replace(/^https:\/\//i, '').replace(/\/+$/, '');
  }

  // 当前生效的前缀数组，交给原生做测速选源。
  function mirrorPrefixes() {
    var out = [];
    for (var i = 0; i < GH_MIRRORS.length; i++) {
      if (GH_MIRRORS[i] && GH_MIRRORS[i].prefix) out.push(GH_MIRRORS[i].prefix);
    }
    return out;
  }

  function mirrorsJson() { return JSON.stringify(mirrorPrefixes()); }

  // 把一份清单洗成 [{name,prefix}]；洗不出东西就返回 false，保持原样。
  // 同步是「合并」不是「替换」：远端测过的排前面，内置的只要没重名就留着，
  // 免得远端某个时间点测漏了几条，用户反而候选变少。
  function applyMirrorList(list, updated) {
    var clean = [];
    var seen = {};
    for (var i = 0; i < list.length && clean.length < 16; i++) {
      var item = list[i];
      var prefix = '';
      if (typeof item === 'string') prefix = item;
      else if (item && item.prefix) prefix = String(item.prefix);
      prefix = prefix.replace(/^\s+|\s+$/g, '');
      if (!/^https:\/\//i.test(prefix)) continue;
      if (prefix.charAt(prefix.length - 1) !== '/') prefix += '/';
      if (seen[prefix]) continue;
      seen[prefix] = 1;
      clean.push({ name: mirrorName(prefix), prefix: prefix });
    }
    if (!clean.length) return false;
    for (var k = 0; k < DEFAULT_MIRRORS.length && clean.length < 16; k++) {
      var def = DEFAULT_MIRRORS[k];
      if (seen[def.prefix]) continue;
      seen[def.prefix] = 1;
      clean.push({ name: def.name, prefix: def.prefix });
    }
    S.mirrors = { list: clean, updated: updated || '' };
    GH_MIRRORS = clean;
    saveNow();
    return true;
  }

  function resetMirrors() {
    S.mirrors = null;
    GH_MIRRORS = DEFAULT_MIRRORS.slice();
    saveNow();
  }

  // 启动时把上次同步到的清单装上；坏了就静默回落到内置那份。
  function applySavedMirrors() {
    var saved = S && S.mirrors;
    if (!saved || !saved.list || !saved.list.length) {
      GH_MIRRORS = DEFAULT_MIRRORS.slice();
      return;
    }
    var clean = [];
    for (var i = 0; i < saved.list.length && clean.length < 16; i++) {
      var item = saved.list[i];
      var prefix = item && item.prefix ? String(item.prefix) : '';
      if (!/^https:\/\//i.test(prefix)) continue;
      if (prefix.charAt(prefix.length - 1) !== '/') prefix += '/';
      clean.push({ name: mirrorName(prefix), prefix: prefix });
    }
    GH_MIRRORS = clean.length ? clean : DEFAULT_MIRRORS.slice();
  }

  function syncMirrors() {
    if (!window.Android || typeof window.Android.syncMirrors !== 'function') {
      notify('请在安装版 App 中同步');
      return;
    }
    mirrorSync = { state: 'busy', text: '正在同步…' };
    paintMirrorSync();
    window.Android.syncMirrors(mirrorsJson());
  }

  // 原生回报同步结果：json 是远端清单原文，error 非空表示没拉到。
  window.__mirrorSync = function (json, error) {
    var msg = String(error || '');
    if (msg) {
      mirrorSync = { state: 'fail', text: '同步失败：' + msg };
      paintMirrorSync();
      return;
    }
    var data = null;
    try { data = JSON.parse(json); } catch (e) { data = null; }
    var list = data ? (data.mirrors || data.list) : null;
    if (!list || !list.length) {
      mirrorSync = { state: 'fail', text: '同步失败：清单是空的' };
      paintMirrorSync();
      return;
    }
    var ok = applyMirrorList(list, data.updated || '');
    mirrorSync = ok
      ? { state: 'ok', text: '已更新，现在有 ' + GH_MIRRORS.length + ' 个源' }
      : { state: 'fail', text: '同步失败：清单格式不对' };
    if (ok) mirrorCheck = { state: 'ok', at: Date.now() };
    if (ok && current === 'set-update') notify('下载源已更新：' + GH_MIRRORS.length + ' 个源');
    if (current === 'set-mirror') renderMirrorSettings();
    else if (current === 'set-update') renderUpdate();
    else paintMirrorSync();
  };

  /* 远端镜像清单是否比本地生效的这份新。只查不用：真正替换要用户点「同步」。 */
  function localMirrorsUpdated() {
    return (S.mirrors && S.mirrors.updated) || MIRRORS_BUILT_AT;
  }

  function checkMirrorsStale(force) {
    if (!window.Android || typeof window.Android.checkMirrors !== 'function') return;
    if (!force && mirrorCheck.at && Date.now() - mirrorCheck.at < 5 * 60 * 1000) return;
    mirrorCheck = { state: 'checking', at: Date.now() };
    window.Android.checkMirrors(mirrorsJson());
  }

  window.__mirrorCheck = function (json, error) {
    if (error) { mirrorCheck = { state: 'fail', at: Date.now() }; return; }
    var data = null;
    try { data = JSON.parse(json); } catch (e) { data = null; }
    var remote = data && data.updated ? String(data.updated) : '';
    var stale = !!remote && remote > localMirrorsUpdated();
    var was = mirrorCheck.state;
    mirrorCheck = { state: stale ? 'stale' : 'ok', at: Date.now() };
    if (stale !== (was === 'stale') && current === 'set-update') renderUpdateIfHere();
  };

  function paintMirrorSync() {
    var box = $('#mirrorSyncLine');
    if (!box) return;
    if (!mirrorSync || !mirrorSync.text) {
      box.setAttribute('hidden', '');
      box.textContent = '';
      return;
    }
    box.removeAttribute('hidden');
    box.className = 'apk-state' + (mirrorSync.state === 'fail' ? ' warn' : '');
    box.textContent = mirrorSync.text;
  }

  /* ---------------- 应用内下载 ---------------- */

  function startApkDownload(url) {
    var version = String((latestRel && latestRel.version) || '').replace(/^v/i, '');
    var name = 'IdleRead' + (version ? '-' + version : '') + '.apk';
    if (window.Android && typeof window.Android.downloadApk === 'function') {
      apkState = { state: 'downloading', text: '正在测速选源', pct: 0 };
      paintApkState();
      // 哈希一起交给原生:下完立刻比对,不用页面再算一遍。
      // 镜像列表也一起给：原生会逐条测速，挑最快的几条一起下。
      window.Android.downloadApk(url, name, updateHash(), mirrorsJson());
    } else {
      notify('请在安装版 App 中操作');
      var m = GH_MIRRORS[0];
      openGH(m ? m.prefix + url : url);
    }
  }

  function pauseApkDownload() {
    if (!window.Android || typeof window.Android.pauseApkDownload !== 'function') return;
    window.Android.pauseApkDownload();
  }

  function resumeApkDownload() {
    if (!window.Android || typeof window.Android.resumeApkDownload !== 'function') return;
    window.Android.resumeApkDownload();
  }

  // 原生桥回报下载进度:只动进度条和百分比,不重绘整页。
  window.__apkProgress = function (done, total) {
    var d = +done || 0, t = +total || 0;
    var pct = t > 0 ? Math.min(99, Math.round(d / t * 100)) : 0;
    apkState = { state: 'downloading', pct: pct,
                 text: t > 0 ? '正在下载 ' + pct + '%' : '正在下载…' };
    paintApkState();
  };

  // 原生桥回报校验/安装结果。
  window.__apkResult = function (state, text) {
    var prev = apkState || {};
    var name = String(state || '');
    apkState = { state: name, text: String(text || ''),
                 pct: name === 'ok' || name === 'installing' ? 100 : (prev.pct || 0) };
    if (name === 'badhash' || name === 'fail') notify(apkState.text || '下载没成功');
    paintApkState();
    if (name === 'ok') installReadySheet();
  };

  // 校验通过后的落点:底部弹「安装包已就绪」。不弹系统通知,也不 toast。
  // 当时有别的面板开着就先记下,等那面板关了再补弹(closeSheet 里接)。
  var pendingInstallSheet = false;
  function installReadySheet() {
    if (!$('#sheet').classList.contains('hidden')) {
      pendingInstallSheet = true;
      return;
    }
    pendingInstallSheet = false;
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">安装包已就绪</div>'
      + '<div class="confirm-text">SHA-256 校验通过，可以安装。</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn ghost" data-sheet-act="install-later">稍后</button>'
      + '<button class="btn primary" data-sheet-act="install-now">立即安装</button>'
      + '</div>');
    $('#sheet').classList.add('sheet-top');
    $('#backdrop').classList.add('sheet-top');
  }

  // 状态配色:通过/正在安装走绿,校验失败/缺权限走红,其余中性。
  var APK_TONE = { ok: 'ok', installing: 'ok', badhash: 'warn',
                   fail: 'warn', permission: 'warn' };

  // 进度条 + 状态行 + 暂停/安装按钮常驻渲染(空则 hidden),点下载后只原地改,不重绘整页。
  function apkStateHTML() {
    var has = !!(apkState && apkState.text);
    var tone = has ? (APK_TONE[apkState.state] || '') : '';
    var pct = apkPercent();
    var st = has ? apkState.state : '';
    var ready = st === 'ok';
    var downloading = st === 'downloading';
    var paused = st === 'paused';
    return '<div class="apk-panel" id="apkPanel"' + (has ? '' : ' hidden') + '>'
      + '<div class="apk-bar' + (tone ? ' ' + tone : '') + '" id="apkBar">'
      + '<i id="apkBarFill" style="width:' + pct + '%"></i></div>'
      + '<div class="apk-line">'
      + '<span class="apk-state' + (tone ? ' ' + tone : '') + '" id="apkState">'
      + (has ? esc(apkState.text) : '') + '</span>'
      + '<button class="btn small soft" id="apkPauseBtn" data-act="apk-pause"'
      + (downloading ? '' : ' hidden') + '>暂停</button>'
      + '<button class="btn small primary" id="apkResumeBtn" data-act="apk-resume"'
      + (paused ? '' : ' hidden') + '>继续</button>'
      + '<button class="btn small primary" id="apkInstallBtn" data-act="apk-install"'
      + (ready ? '' : ' hidden') + '>安装</button>'
      + '</div>'
      + '<div class="apk-tip" id="apkTip"' + (downloading || paused ? '' : ' hidden') + '>'
      + (paused ? '已暂停，已下载部分会保留，点「继续」可续传'
                : '下载期间请勿退出 App；切到后台或熄屏可能导致中断')
      + '</div></div>';
  }

  function apkPercent() {
    if (!apkState) return 0;
    if (apkState.state === 'ok' || apkState.state === 'installing') return 100;
    return Math.max(0, Math.min(100, +apkState.pct || 0));
  }

  function paintApkState() {
    var panel = $('#apkPanel');
    if (!panel || !apkState) return;
    var has = !!apkState.text;
    if (has) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');

    var st = apkState.state;
    var tone = APK_TONE[st] || '';
    var text = $('#apkState');
    if (text) {
      text.className = 'apk-state' + (tone ? ' ' + tone : '');
      text.textContent = apkState.text || '';
    }
    var bar = $('#apkBar');
    if (bar) bar.className = 'apk-bar' + (tone ? ' ' + tone : '');
    var fill = $('#apkBarFill');
    if (fill) fill.style.width = apkPercent() + '%';

    var install = $('#apkInstallBtn');
    if (install) {
      if (st === 'ok') install.removeAttribute('hidden');
      else install.setAttribute('hidden', '');
    }
    var pause = $('#apkPauseBtn');
    if (pause) {
      if (st === 'downloading') pause.removeAttribute('hidden');
      else pause.setAttribute('hidden', '');
    }
    var resume = $('#apkResumeBtn');
    if (resume) {
      if (st === 'paused') resume.removeAttribute('hidden');
      else resume.setAttribute('hidden', '');
    }
    var tip = $('#apkTip');
    if (tip) {
      var showTip = st === 'downloading' || st === 'paused';
      if (showTip) tip.removeAttribute('hidden');
      else tip.setAttribute('hidden', '');
      tip.textContent = st === 'paused'
        ? '已暂停，已下载部分会保留，点「继续」可续传'
        : '下载期间请勿退出 App；切到后台或熄屏可能导致中断';
    }
  }

  // 首页顶部的新版本提示条:检查到新版且没被 × 掉才显示。
  function updateBannerHTML() {
    var r = latestRel;
    if (!r || !r.version || verCmp(r.version, APP_VERSION) <= 0
        || S.settings.update_skip === r.version) return '';
    return '<div class="up-banner">发现新版本 ' + esc(r.version)
      + '<span class="grow"></span>'
      + '<button class="btn small soft" data-act="update-view">查看</button>'
      + '<button class="up-close" data-act="update-banner-close" aria-label="忽略">×</button>'
      + '</div>';
  }

  window.__bingResult = function (id, payload) {
    var waiter = bingWait[id];
    if (!waiter) return;
    delete bingWait[id];
    var obj;
    try { obj = typeof payload === 'string' ? JSON.parse(payload) : payload; }
    catch (e) { waiter.reject(new Error('请求结果看不懂')); return; }
    waiter.resolve(obj || { ok: false, error: '请求失败' });
  };

  function bingTranslate(text) {
    return new Promise(function (resolve, reject) {
      if (!window.Android || typeof window.Android.bingTranslate !== 'function') {
        reject(new Error('当前环境不能调用免费翻译'));
        return;
      }
      var id = 'bing' + (++bingSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!bingWait[id]) return;
        delete bingWait[id];
        reject(new Error('免费翻译请求超时'));
      }, 70000);
      bingWait[id] = {
        resolve: function (obj) { clearTimeout(timer); resolve(obj); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try { window.Android.bingTranslate(id, String(text || '')); }
      catch (e) {
        delete bingWait[id];
        clearTimeout(timer);
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (obj) {
      if (!obj || !obj.ok) {
        var msg = (obj && obj.error) || '请求失败';
        var err = new Error(msg);
        if (/429|403|太频繁|人机验证/.test(msg)) err.fatal = true;
        throw err;
      }
      var zh = cleanText(String(obj.content || ''));
      if (!zh) throw new Error('译文是空的');
      return zh;
    });
  }

  function translateChunkBing(paras, index, total) {
    var out = [], items = [];
    for (var i = 0; i < paras.length; i++) {
      out[i] = '';
      if (String(paras[i] || '').trim()) items.push({ i: i, text: String(paras[i]) });
    }
    if (!items.length) return Promise.resolve(out);
    function one(it, k, retry) {
      setBusyText('第 ' + (index + 1) + '/' + total + ' 块 · '
        + (items.length > 1 ? (k + 1) + '/' + items.length + ' · ' : '')
        + (retry ? '重试…' : '翻译中…'));
      return bingTranslate(it.text).catch(function (err) {
        if (err && err.fatal) throw err;
        if (!retry) return one(it, k, 1);
        throw err;
      });
    }
    var chain = Promise.resolve();
    items.forEach(function (it, k) {
      chain = chain.then(function () { return one(it, k, 0); })
        .then(function (zh) {
          out[it.i] = zh;
          if (k < items.length - 1) {
            return new Promise(function (resolve) { setTimeout(resolve, 300); });
          }
        });
    });
    return chain.then(function () { return out; });
  }

  function parseJsonArray(text, n) {
    var t = String(text || '').trim();
    t = t.replace(/^\s*```[a-zA-Z]*\s*/, '').replace(/\s*```\s*$/, '');
    var lo = t.indexOf('['), hi = t.lastIndexOf(']');
    if (lo < 0 || hi <= lo) return null;
    try {
      var arr = JSON.parse(t.slice(lo, hi + 1));
      if (!Array.isArray(arr) || arr.length !== n) return null;
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        var x = arr[i];
        if (x && typeof x === 'object') x = x.zh || x.chinese || x.translation || '';
        var zh = typeof x === 'string' ? cleanText(x) : '';
        if (!zh) return null;
        out.push(zh);
      }
      return out;
    } catch (e) { return null; }
  }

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
  /* ---------------- 墨墨背单词同步 ---------------- */
  function mmToken() {
    try { return String(localStorage.getItem(MM_KEY_STORE) || '').trim(); } catch (e) { return ''; }
  }
  function mmSetToken(k) {
    try {
      if (k) localStorage.setItem(MM_KEY_STORE, k);
      else localStorage.removeItem(MM_KEY_STORE);
    } catch (e) { /* 隐私模式下存不了,只影响本次 */ }
    mmAuthFail = false;
    mmFailN = 0;
    mmNextAt = 0;
  }
  function mmMasked() {
    var k = mmToken();
    if (!k) return '';
    if (k.length <= 10) return '已保存';
    return k.slice(0, 4) + '…' + k.slice(-4);
  }
  function mmBound() { return !!mmToken(); }
  function mmSyncMode() {
    return S && S.settings && S.settings.mm_sync === 'manual' ? 'manual' : 'auto';
  }
  function mmCardBtnOn() {
    return !(S && S.settings && S.settings.mm_card_btn === 0);
  }
  function mmState() {
    try {
      var raw = localStorage.getItem(MM_QUEUE_STORE);
      var st = raw ? JSON.parse(raw) : null;
      if (!st || typeof st !== 'object') st = {};
      if (!Array.isArray(st.queue)) st.queue = [];
      if (!st.done || typeof st.done !== 'object') st.done = {};
      if (!st.last || typeof st.last !== 'object') st.last = null;
      return st;
    } catch (e) {
      return { queue: [], done: {}, last: null };
    }
  }
  function mmSaveState(st) {
    try {
      localStorage.setItem(MM_QUEUE_STORE, JSON.stringify({
        queue: st.queue || [], done: st.done || {}, last: st.last || null
      }));
    } catch (e) { /* 存不了只影响补发 */ }
  }
  function mmSame(a, b) {
    return String(a || '').toLowerCase() === String(b || '').toLowerCase();
  }
  function mmQueued(word) {
    var q = mmState().queue;
    for (var i = 0; i < q.length; i++) if (mmSame(q[i].w, word)) return true;
    return false;
  }
  function mmDone(word) {
    var d = mmState().done;
    for (var k in d) {
      if (Object.prototype.hasOwnProperty.call(d, k) && mmSame(k, word)) return true;
    }
    return false;
  }
  function mmEnqueue(word) {
    var w = String(word || '').trim();
    if (!w) return 'empty';
    var st = mmState();
    for (var i = 0; i < st.queue.length; i++) {
      if (mmSame(st.queue[i].w, w)) return 'exists';
    }
    st.queue.push({ w: w, at: Date.now() });
    for (var k in st.done) {
      if (Object.prototype.hasOwnProperty.call(st.done, k) && mmSame(k, w)) delete st.done[k];
    }
    mmSaveState(st);
    return 'queued';
  }
  function mmErrMsg(parsed) {
    if (!parsed) return '';
    var errs = parsed.errors;
    if (Array.isArray(errs) && errs.length) {
      var out = [];
      for (var i = 0; i < errs.length; i++) {
        var e = errs[i];
        var s = typeof e === 'string' ? e : (e && (e.message || e.msg || e.code)) || '';
        if (s) out.push(String(s));
      }
      if (out.length) return out.join('；').slice(0, 180);
    }
    return String(parsed.message || parsed.error || parsed.msg || '').slice(0, 180);
  }
  function mmRequest(method, path, body, tokenOverride) {
    return new Promise(function (resolve, reject) {
      var token = String(tokenOverride || mmToken() || '').trim();
      if (!token) { reject(new Error('还没有绑定墨墨 Token')); return; }
      if (!window.Android || typeof window.Android.maimemoCall !== 'function') {
        reject(new Error('当前环境不能连接墨墨'));
        return;
      }
      var id = 'mm' + (++mmSeq) + '-' + Date.now();
      var timer = setTimeout(function () {
        if (!mmWait[id]) return;
        delete mmWait[id];
        reject(new Error('墨墨请求超时'));
      }, 40000);
      mmWait[id] = {
        resolve: function (obj) { clearTimeout(timer); resolve(obj); },
        reject: function (err) { clearTimeout(timer); reject(err); }
      };
      try {
        window.Android.maimemoCall(id, method, path, body ? JSON.stringify(body) : '', token);
      } catch (e) {
        delete mmWait[id];
        clearTimeout(timer);
        reject(new Error('无法连接网络组件'));
      }
    }).then(function (res) {
      res = res || {};
      if (res.error) throw new Error(String(res.error));
      var status = +res.status || 0;
      var raw = String(res.body || '');
      var parsed = null;
      if (raw) {
        try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
      }
      if (status === 401) {
        var ae = new Error('墨墨 Token 已失效，请重新绑定');
        ae.auth = true;
        throw ae;
      }
      if (status < 200 || status >= 300) {
        throw new Error(mmErrMsg(parsed) || ('墨墨接口返回 ' + status));
      }
      if (parsed && parsed.success === false) {
        throw new Error(mmErrMsg(parsed) || '墨墨接口返回失败');
      }
      return parsed && parsed.data !== undefined ? parsed.data : (parsed || {});
    });
  }
  window.__mmResult = function (id, payload) {
    var waiter = mmWait[id];
    if (!waiter) return;
    delete mmWait[id];
    var obj;
    try { obj = typeof payload === 'string' ? JSON.parse(payload) : payload; }
    catch (e) { waiter.reject(new Error('请求结果看不懂')); return; }
    waiter.resolve(obj || {});
  };
  function mmTestToken(token) {
    return mmRequest('POST', '/memo/study/get_study_progress', {}, token);
  }
  function mmFlush(manual) {
    if (mmBusy) return Promise.resolve(false);
    if (!mmBound()) return Promise.resolve(false);
    var st0 = mmState();
    if (!st0.queue.length) return Promise.resolve(false);
    if (manual) { mmFailN = 0; mmNextAt = 0; }
    mmBusy = true;
    if (S && current === 'set-data') renderDataSettings();
    var words = [], seen = {};
    var batch = st0.queue.slice(0, 1000);
    for (var i = 0; i < batch.length; i++) {
      var w = String(batch[i].w || '').trim();
      if (!w) continue;
      var k = w.toLowerCase();
      if (seen[k]) continue;
      seen[k] = 1;
      words.push(w);
    }
    var validWords = [], missing = [], added = 0, dup = 0;
    return mmRequest('POST', '/memo/vocabulary/query', { spellings: words })
      .then(function (data) {
        var voc = (data && data.voc) || [];
        var map = {};
        for (var j = 0; j < voc.length; j++) {
          var v = voc[j];
          if (v && v.id && v.spelling) map[String(v.spelling).toLowerCase()] = v.id;
        }
        var ids = [];
        for (var m = 0; m < words.length; m++) {
          var id = map[words[m].toLowerCase()];
          if (id) { ids.push(id); validWords.push(words[m]); }
          else missing.push(words[m]);
        }
        if (!ids.length) return { added: 0 };
        var payload = { words: ids.map(function (x) { return { id: x }; }), advance: false };
        return mmRequest('POST', '/memo/study/add_words', payload);
      })
      .then(function (res) {
        added = Math.max(0, +((res && res.added_count) || 0));
        dup = Math.max(0, validWords.length - added);
        var st = mmState(), proc = {}, now = Date.now();
        for (var a = 0; a < words.length; a++) proc[words[a].toLowerCase()] = 1;
        st.queue = st.queue.filter(function (job) {
          return !proc[String(job.w || '').toLowerCase()];
        });
        for (var b = 0; b < validWords.length; b++) st.done[validWords[b]] = now;
        var dkeys = Object.keys(st.done);
        if (dkeys.length > 1000) {
          dkeys.sort(function (x, y) { return (+st.done[x] || 0) - (+st.done[y] || 0); });
          for (var c = 0; c < dkeys.length - 900; c++) delete st.done[dkeys[c]];
        }
        st.last = {
          at: now, ok: true, added: added, dup: dup,
          missing: missing.length, missingWords: missing.slice(0, 5), error: ''
        };
        mmSaveState(st);
        mmAuthFail = false;
        mmFailN = 0;
        mmNextAt = 0;
        if (sheetWord && !$('#sheet').classList.contains('hidden')
            && $('#sheet').querySelector('.sheet-word')) {
          refreshWordSheet();
        }
        return true;
      })
      .catch(function (err) {
        var st = mmState();
        st.last = {
          at: Date.now(), ok: false, added: 0, dup: 0, missing: 0,
          missingWords: [], error: String((err && err.message) || '同步失败').slice(0, 120)
        };
        mmSaveState(st);
        if (err && err.auth) {
          mmAuthFail = true;
        } else if (!manual) {
          mmFailN++;
          mmNextAt = Date.now() + Math.min(120000, 10000 * Math.pow(2, Math.min(4, mmFailN - 1)));
        }
        return false;
      })
      .then(function (ok) {
        mmBusy = false;
        if (S && current === 'set-data') renderDataSettings();
        return ok;
      });
  }
  function mmTick() {
    if (!S || !mmBound()) return;
    if (mmSyncMode() !== 'auto') return;
    if (mmBusy || mmAuthFail) return;
    if (Date.now() < mmNextAt) return;
    if (!mmState().queue.length) return;
    mmFlush(false);
  }
  function mmBoot() {
    if (mmTimer) return;
    mmTimer = setInterval(mmTick, 10000);
    if (mmBound() && mmSyncMode() === 'auto' && mmState().queue.length) {
      setTimeout(mmTick, 1200);
    }
    if (document.addEventListener) {
      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) mmTick();
      });
    }
  }
  function mmTime(ts) {
    var d = new Date(+ts || 0);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : String(n); }
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function mmKeySheet() {
    var stored = mmBound();
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">墨墨开放 API</div>'
      + '<div class="confirm-text">在墨墨 App 的「我的 → 更多设置 → 实验功能 → 开放 API」复制 Token。'
      + 'Token 只保存在这台手机，不写进导出的存档。</div>'
      + '<input class="field" id="mmKeyInput" type="password" autocomplete="off" spellcheck="false"'
      + ' placeholder="' + (stored ? '已保存 ' + esc(mmMasked()) + '，输入新 Token 可覆盖' : '粘贴 Token') + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn soft" data-mm-act="test">测试连接</button>'
      + '<button class="btn primary" data-mm-act="save">保存</button>'
      + (stored ? '<button class="btn ghost wide" data-mm-act="clear">解绑</button>' : '')
      + '</div>'
      + '<div class="sheet-note">先在墨墨 App 开启「自动同步」。</div>');
  }
  function mmBind(token, testOnly) {
    token = String(token || '').trim();
    if (!token) { notify('先粘贴墨墨 Token'); return; }
    showBusy('正在连接墨墨', '验证 Token…');
    mmTestToken(token).then(function () {
      mmSetToken(token);
      if (S && current === 'set-data') renderDataSettings();
      if (testOnly) {
        showInfoSheet('连接成功', '墨墨 Token 已验证，可在单词卡同步单词。');
      } else {
        closeSheet();
      }
      if (mmSyncMode() === 'auto') setTimeout(mmTick, 300);
      return true;
    }).catch(function (err) {
      showErrorSheet('连接失败', (err && err.message) || String(err));
    });
  }
  function mmUnbind() {
    askConfirm('解绑墨墨', '解绑后单词卡不再显示同步按钮，待同步的词会保留，重新绑定后继续。', true, function () {
      mmSetToken('');
      if (S && current === 'set-data') renderDataSettings();
    });
  }
  function mmSettingsHTML() {
    if (!mmBound()) {
      return '<div class="card"><div class="card-title">墨墨背单词</div>'
        + '<div class="set-row"><div class="set-label">开放 API Token<div class="set-hint">未绑定</div></div>'
        + '<button class="btn small soft" data-act="mm-key">绑定</button></div></div>';
    }
    var st = mmState();
    var qN = st.queue.length;
    var mode = mmSyncMode();
    var last = st.last;
    var lastHTML = '';
    if (last) {
      if (last.ok === false) {
        lastHTML = '上次同步失败：' + esc(String(last.error || '请稍后重试').slice(0, 80))
          + ' · ' + mmTime(last.at);
      } else {
        var parts = ['新增 ' + (+last.added || 0)];
        if (+last.dup) parts.push('已有 ' + (+last.dup));
        if (+last.missing) parts.push('未收录 ' + (+last.missing));
        lastHTML = '上次同步：' + parts.join(' · ') + ' · ' + mmTime(last.at);
      }
    }
    return '<div class="card"><div class="card-title">墨墨背单词</div>'
      + '<div class="set-row"><div class="set-label">开放 API Token<div class="set-hint">'
      + '已绑定 ' + esc(mmMasked()) + ' · 只存在本机</div></div>'
      + '<button class="btn small" data-act="mm-key">更换</button></div>'
      + '<div class="set-row"><div class="set-label">单词卡同步按钮<div class="set-hint">'
      + '显示「同步到墨墨」按钮</div></div>'
      + '<label class="switch"><input type="checkbox" id="mmCardBtnSw"'
      + (mmCardBtnOn() ? ' checked' : '') + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">同步方式<div class="set-hint">'
      + (mode === 'auto' ? '每 10 秒发送一次，重开应用会补发' : '在下方点「立即同步」发送')
      + '</div></div><div class="seg">'
      + '<button class="' + (mode === 'auto' ? 'on' : '') + '" data-mm-sync="auto">自动</button>'
      + '<button class="' + (mode === 'manual' ? 'on' : '') + '" data-mm-sync="manual">手动</button>'
      + '</div></div>'
      + '<div class="set-row"><div class="set-label">待同步<div class="set-hint">'
      + (mmBusy ? '正在同步…' : (qN ? qN + ' 个词等待发送' : '没有待同步的词'))
      + '</div></div><button class="btn small'
      + (mmBusy || !qN ? ' faded' : ' primary')
      + '" data-act="mm-sync"' + (mmBusy || !qN ? ' disabled' : '') + '>'
      + (mmBusy ? '同步中…' : '立即同步') + '</button></div>'
      + (lastHTML ? '<div class="set-hint">' + lastHTML + '</div>' : '')
      + '<div class="set-row"><div class="set-label">解绑<div class="set-hint">待同步的词不会丢失</div></div>'
      + '<button class="btn small danger" data-act="mm-unbind">解绑</button></div>'
      + '</div>';
  }
  function mmWordBtnHTML(head, noWide) {
    if (!mmBound() || !mmCardBtnOn()) return '';
    var q = mmQueued(head), d = mmDone(head);
    var label = q ? '已加入同步' : (d ? '已同步墨墨' : '同步到墨墨');
    return '<button class="btn soft' + (noWide ? '' : ' wide') + (q ? ' faded' : '') + '" data-sheet-act="mm"'
      + (q ? ' disabled' : '') + '>' + label + '</button>';
  }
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

  /* ---------------- 生词本 ---------------- */
  function activeWords() {
    var out = [];
    for (var w in S.words) {
      var rec = S.words[w];
      if (rec && typeof rec === 'object') out.push([w, rec]);
    }
    return out;
  }
  function sortWords(rows) {
    var today = todayKey(), i;
    for (i = 0; i < rows.length; i++) {
      var r = rows[i][1], st = +r.st || 0;
      var dueRaw = r.due instanceof Date ? isoDate(r.due) : String(r.due || '').slice(0, 10);
      // 缺 due 的词在原逻辑里按“现在”排在今天到期之后;用 today+'~' 保持同一顺序。
      rows[i][2] = st === IGNORED || st === WELLKNOWN ? 1 : 0;
      rows[i][3] = /^\d{4}-\d{2}-\d{2}$/.test(dueRaw) ? dueRaw : today + '~';
      rows[i][4] = +r.n || 0;
    }
    rows.sort(function (a, b) {
      if (a[2] !== b[2]) return a[2] - b[2];
      if (a[3] !== b[3]) return a[3] < b[3] ? -1 : 1;
      return b[4] - a[4];
    });
    return rows;
  }
  function matchesFilter(rec, f) {
    if (f === 'all') return true;
    var st = +rec.st || 0;
    if (f === 'known') return st === WELLKNOWN || stageText(rec) === '掌握';
    if (f === 'ignored') return st === IGNORED;
    if (f === 'no') return !!+rec.no && st !== WELLKNOWN && st !== IGNORED;
    return stageText(rec) === f;
  }
  function filteredWords() {
    var q = wbQuery.trim().toLowerCase();
    var rows = activeWords().filter(function (x) {
      var rec = x[1];
      if (!matchesFilter(rec, wbFilter)) return false;
      if (!q) return true;
      if (x[0].indexOf(q) >= 0) return true;
      var mean = defText(x[0]);
      return mean && mean.toLowerCase().indexOf(q) >= 0;
    });
    return sortWords(rows);
  }

  function wordRowHTML(w, rec, todayMs) {
    var mean = defText(w) || '词典未收录';
    if (mean.length > 36) mean = mean.slice(0, 36) + '…';
    return '<div class="word-row" data-word="' + esc(w) + '">'
      + '<div class="word-main"><div class="word-en">' + esc(wordLabel(w)) + '</div>'
      + '<div class="word-cn ellipsis">' + esc(mean) + '</div></div>'
      + '<div class="word-side"><span class="stage ' + stageClass(rec) + '">'
      + esc(stageText(rec)) + '</span><div style="margin-top:4px">' + esc(dueLabel(rec, todayMs)) + '</div></div>'
      + '</div>';
  }

  function renderWordbookList() {
    var rows = filteredWords();
    var shown = rows.slice(0, wbLimit);
    var todayMs = parseDay(todayKey(), new Date(0)).getTime();
    var html = '';
    var q = wbQuery.trim();
    if (q && !S.words[headOf(q)] && defText(q)) {
      var h = headOf(q);
      html += '<div class="dict-hit" data-word="' + esc(h) + '">'
        + '<div class="tiny muted">词典里找到 · 点开可加入生词本</div>'
        + '<div class="row" style="margin-top:6px"><div class="grow">'
        + '<div class="word-en">' + esc(h) + '</div>'
        + '<div class="word-cn">' + esc((defText(h) || '').slice(0, 80)) + '</div>'
        + '</div><span class="btn small soft">查看</span></div></div>';
    }
    if (!rows.length) {
      html += '<div class="empty">' + (q ? '没找到「' + esc(q) + '」' : '生词本还是空的')
        + '<br><span class="tiny">阅读时点一下不认识的词,它就会出现在这里</span></div>';
    } else {
      html += '<div class="word-list">' + shown.map(function (x) { return wordRowHTML(x[0], x[1], todayMs); }).join('') + '</div>';
      if (rows.length > shown.length) {
        html += '<button class="btn ghost block" style="margin-top:10px" data-act="wb-more">显示更多('
          + (rows.length - shown.length) + ')</button>';
      }
    }
    $('#wbList').innerHTML = html;
    var count = $('#wbCount');
    if (count) count.textContent = rows.length + ' 个词' + (rows.length > shown.length
      ? ' · 显示 ' + shown.length : '');
  }

  function renderWords() {
    current = 'words';
    activeTab('me');
    setTop('生词本', { back: true });
    var filters = [
      ['all', '全部'], ['no', '不会'], ['初遇', '初遇'], ['再见', '再见'],
      ['熟识', '熟识'], ['掌握', '掌握'], ['ignored', '已忽略']
    ];
    $('#view').innerHTML = '<div class="sticky-tools">'
      + '<div class="tiny muted" id="wbCount" style="padding:2px 2px 6px"></div>'
      + '<div class="search-wrap">'
      + '<input class="field" id="wbInput" type="search" placeholder="搜索单词或释义" value="' + esc(wbQuery) + '">'
      + ICONS.search + '</div>'
      + '<div class="chips" style="padding-top:8px">'
      + filters.map(function (f) {
        return '<button class="chip' + (wbFilter === f[0] ? ' on' : '') + '" data-wb-filter="'
          + f[0] + '">' + f[1] + '</button>';
      }).join('') + '</div></div>'
      + '<div id="wbList"></div>';
    renderWordbookList();
    var inp = $('#wbInput');
    var timer = 0;
    inp.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        wbQuery = inp.value;
        wbLimit = 80;
        renderWordbookList();
      }, 140);
    });
  }

  /* ---------------- 语境复习 ---------------- */
  function splitSentences(text) {
    text = String(text || '').trim();
    if (!text) return [];
    var out = [], start = 0, m;
    SENT_SPLIT_RE.lastIndex = 0;
    while ((m = SENT_SPLIT_RE.exec(text))) {
      var before = text.slice(Math.max(0, m.index - 12), m.index);
      if (ABBR_RE.test(before) || /[A-Z]\.$/.test(before)) continue;
      var end = m.index + (m[1] ? 1 : 0);
      var seg = text.slice(start, end).trim();
      start = SENT_SPLIT_RE.lastIndex;
      if (!seg) continue;
      var first = seg[0];
      if (out.length && (first.toLowerCase() === first || ',;:)]}'.indexOf(first) >= 0)) {
        out[out.length - 1] = (out[out.length - 1] + ' ' + seg).trim();
      } else {
        out.push(seg);
      }
    }
    var tail = text.slice(start).trim();
    if (tail) {
      if (out.length && (tail[0].toLowerCase() === tail[0] || ',;:)]}'.indexOf(tail[0]) >= 0)) {
        out[out.length - 1] = (out[out.length - 1] + ' ' + tail).trim();
      } else out.push(tail);
    }
    return out;
  }

  function allSentences() {
    if (sentences) return sentences;
    sentences = [];
    for (var i = 0; i < A.length; i++) {
      var art = A[i];
      for (var p = 0; p < art.p.length; p++) {
        var ss = splitSentences(art.p[p]);
        for (var j = 0; j < ss.length; j++) sentences.push([art.s, ss[j]]);
      }
    }
    return sentences;
  }

  function ctxPool(word) {
    var head = headOf(word);
    if (ctxCache.has(head)) return ctxCache.get(head);
    var pool = [], seen = {};
    var all = allSentences();
    for (var i = 0; i < all.length; i++) {
      var sent = all[i][1];
      var toks = sent.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var hit = false;
      for (var t = 0; t < toks.length; t++) {
        if (headOf(toks[t]) === head) { hit = true; break; }
      }
      if (!hit) continue;
      var key = all[i][0] + '\u0001' + sent;
      if (seen[key]) continue;
      seen[key] = 1;
      pool.push([all[i][0], sent]);
    }
    if (ctxCache.size > 24) ctxCache.clear();
    ctxCache.set(head, pool);
    return pool;
  }

  function ctxSource(stem) {
    var art = A_MAP[stem] || {};
    if (art.bt) {
      return '《' + art.bt + '》' + (art.cn ? ' 第 ' + art.cn + ' 章' : '');
    }
    var t = String(art.t || stem).replace(/^\d+-\d+\s*/, '');
    return t.length > 26 ? t.slice(0, 26) + '…' : t;
  }

  function ctxPara(stem, sent) {
    var art = A_MAP[stem];
    if (!art || !art.p) return 0;
    for (var k = 0; k < art.p.length; k++) {
      if (String(art.p[k]).indexOf(sent) >= 0) return k;
    }
    return 0;
  }

  function rankContexts(word, head) {
    if (revRanked && revRanked.word === head && revRanked.rev === cachesRev) return revRanked.list.slice();
    var pool = ctxPool(head);
    if (pool.length > 800) pool = sample(pool, 800);
    var scored = [];
    for (var i = 0; i < pool.length; i++) {
      var sent = pool[i][1];
      var toks = sent.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var unknown = 0, hits = 0;
      for (var t = 0; t < toks.length; t++) {
        var h = headOf(toks[t]);
        if (h === head) hits++;
        else if (!isProper(h) && !isKnown(h)) unknown++;
      }
      if (!hits) continue;
      var score = unknown + Math.abs(toks.length - 16) / 50 + Math.max(0, hits - 2) * 0.25;
      scored.push([score, sent.length, pool[i][0], sent]);
    }
    scored.sort(function (a, b) { return (a[0] - b[0]) || (a[1] - b[1]); });
    var top = scored.slice(0, 90).map(function (x) { return [x[2], x[3]]; });
    if (revRanked && revRanked.word !== head) revRanked = null;
    revRanked = { word: head, rev: cachesRev, list: top };
    return top.slice();
  }

  function sample(arr, n) {
    var a = arr.slice(), out = [];
    n = Math.min(n, a.length);
    for (var i = 0; i < n; i++) {
      var j = i + Math.floor(Math.random() * (a.length - i));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
      out.push(a[i]);
    }
    return out;
  }

  function clozeText(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      if (headOf(m[0]) === head) {
        out += esc(sent.slice(pos, m.index)) + '______';
        pos = WORD_RE.lastIndex;
      }
    }
    out += esc(sent.slice(pos));
    return out;
  }
  function markedText(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      if (headOf(m[0]) === head) {
        out += esc(sent.slice(pos, m.index)) + '<mark>' + esc(m[0]) + '</mark>';
        pos = WORD_RE.lastIndex;
      }
    }
    out += esc(sent.slice(pos));
    return out;
  }

  function reviewWord(word) {
    if (!word) return;
    revWord = String(word).toLowerCase().trim();
    revList = []; revBatch = []; revReveal = false; revRanked = null;
    if (S) {
      S.settings.last_review = revWord;
      var rec = S.settings.recent || (S.settings.recent = []);
      rec = rec.filter(function (x) { return x !== revWord; });
      rec.unshift(revWord);
      S.settings.recent = rec.slice(0, 10);
      save();
    }
    if (current !== 'review') {
      reviewFrom = VIEWS[current] ? current : 'me';
      go('review');
    } else {
      // 先归零再重绘:写完 innerHTML 再写 scrollTop 会把整页同步排版塞进点击回调里。
      $('#view').scrollTop = 0;
      renderReview(revWord, { reroll: true });
    }
  }

  function renderReview(word, opts) {
    opts = opts || {};
    current = 'review';
    activeTab('me');
    setTop('语境复习', { back: true });
    if (word !== undefined) revWord = word || '';
    if (!revWord && S.settings.last_review) revWord = S.settings.last_review;
    var scroll = opts.keepScroll ? $('#view').scrollTop : 0;
    var rec = revWord ? S.words[headOf(revWord)] : null;
    var recent = (S.settings.recent || []).filter(function (w) {
      return w !== revWord && lookup(w)[1];
    }).slice(0, 8);
    var html = '<div class="review-search">'
      + '<input class="field" id="revInput" type="search" autocapitalize="off" '
      + 'placeholder="输入一个词,回看它在全书里的句子" value="' + esc(revWord) + '">'
      + '<button class="btn primary" data-act="rev-go">复习</button></div>';
    if (recent.length) {
      html += '<div class="recent">' + recent.map(function (w) {
        return '<button class="chip" data-rev-word="' + esc(w) + '">' + esc(w) + '</button>';
      }).join('') + '</div>';
    }
    if (!revWord) {
      html += '<div class="empty">输入一个词开始<br><span class="tiny">也可以从阅读页点词,或在生词本里点一行</span></div>';
      $('#view').innerHTML = html;
      attachRevInput();
      if (opts.keepScroll && scroll) requestAnimationFrame(function () {
        if (current === 'review') $('#view').scrollTop = scroll;
      });
      return;
    }

    var head = headOf(revWord);
    var lk = lookup(head);
    var rov = dictOverride(head);
    var meta = [];
    if (rec) {
      var readN = +(((S.read_words || {})[head] || {}).n || 0);
      meta.push('遇到 ' + (+rec.n || 0) + ' 次');
      meta.push('读过 ' + readN + ' 篇');
      meta.push(stageText(rec));
      meta.push(dueLabel(rec));
    } else {
      meta.push('还没标过');
    }
    if (lk[1]) meta.push(isProper(head) ? '专名' : '');
    meta = meta.filter(Boolean);

    var hide = revCloze && !revReveal;
    var total = ctxPool(head).length;
    var list;
    if (!opts.reroll && revList.length && revList._word === head) {
      list = revList.slice();
    } else {
      var ranked = rankContexts(revWord, head);
      // 换一批时优先避开上一批;同一批只留几条旧的补满。
      var avoid = revList._word === head ? revBatch.slice() : [];
      list = pickBatch(ranked, avoid);
      list._word = head;
      revList = list;
      revBatch = list.slice();
    }

    var revPhon = hide ? '' : phonText((rov && rov.phon) || userDictPhon(head) || lk[0]);
    html += '<div class="rev-head">'
      + '<div class="rev-word" data-word="' + esc(head) + '">'
      + (hide ? '＿＿＿＿＿＿' : esc(wordLabel(head)))
      + (revPhon ? ' <span class="rev-phon">' + esc(revPhon) + '</span>' : '')
      + '</div>'
      + '<div class="rev-mean">' + (hide ? '先想想它的意思,点句子看答案'
        : esc(defText(head) || (rec ? '词典未收录' : '这个词还没在词典里'))) + '</div>'
      + '<div class="rev-meta">' + meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>'
      + '</div>'
      + '<div class="rev-tools">'
      + '<button class="btn small soft" data-act="rev-reroll">随机切换</button>'
      + '<label class="switch"><input type="checkbox" id="revCloze"' + (revCloze ? ' checked' : '')
      + '><i></i>挖空自测</label>'
      + '</div>'
      + '<div class="rev-marks">'
      + '<button class="btn small danger" data-act="rev-no">我不会</button>'
      + '<button class="btn ok small" data-act="rev-known">已掌握</button>'
      + '</div>'
      + '<div class="filter-note">语境 ' + list.length + ' 条 · 共 ' + total + ' 句'
      + (total > list.length ? ' · 点「随机切换」换一批' : ' · 已全部显示') + '</div>';

    if (!list.length) {
      html += '<div class="empty">语料里暂时找不到这个词的句子<br><span class="tiny">词典里可能有它,但读过的书里还没出现过</span></div>';
    } else {
      for (var i = 0; i < list.length; i++) {
        var stem = list[i][0], sent = list[i][1];
        html += '<div class="ctx" data-ctx="1" data-stem="' + esc(stem)
          + '" data-para="' + ctxPara(stem, sent) + '">'
          + '<div class="ctx-src">' + esc(ctxSource(stem)) + '<span class="ctx-side">'
          + (revCloze ? '' : '<button class="ctx-tr" data-ctx-tr="' + i + '">译</button>')
          + '<span class="ctx-go">原文 ›</span></span></div>'
          + '<div class="ctx-text">' + (hide ? clozeText(sent, head) : markedText(sent, head)) + '</div>'
          + '<div class="ctx-zh" data-ctx-zh hidden></div>'
          + '</div>';
      }
    }
    if (hide) html += '<div class="reveal-hint">点任意句子显示答案</div>';

    $('#view').innerHTML = html;
    attachRevInput();
    var sw = $('#revCloze');
    if (sw) sw.addEventListener('change', function () {
      revCloze = sw.checked;
      revReveal = false;
      renderReview(revWord, { keep: true, keepScroll: true });
    });
    if (opts.keepScroll && scroll) requestAnimationFrame(function () {
      if (current === 'review') $('#view').scrollTop = scroll;
    });
  }

  function attachRevInput() {
    var inp = $('#revInput');
    if (!inp) return;
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        reviewWord(inp.value.trim());
      }
    });
  }

  function pickBatch(ranked, avoid) {
    var out;
    if (avoid && avoid.length) {
      var keys = {};
      avoid.forEach(function (x) { keys[x[0] + '\u0001' + x[1]] = 1; });
      var fresh = ranked.filter(function (x) { return !keys[x[0] + '\u0001' + x[1]]; });
      var old = ranked.filter(function (x) { return keys[x[0] + '\u0001' + x[1]]; });
      if (fresh.length >= REVIEW_CONTEXTS) {
        out = sample(fresh, REVIEW_CONTEXTS);
      } else {
        out = fresh.concat(sample(old, Math.min(REVIEW_CONTEXTS - fresh.length, old.length)));
        shuffle(out);
      }
    } else {
      out = sample(ranked, REVIEW_CONTEXTS);
    }
    return out;
  }
  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------------- 背单词卡片 ---------------- */
  function dueQueue(noFirst) {
    var today = parseDay(todayKey());
    var rows = activeWords().filter(function (x) {
      var st = +x[1].st || 0;
      if (st === IGNORED || st === WELLKNOWN) return false;
      return parseDay(x[1].due, new Date(0)).getTime() <= today.getTime();
    });
    rows.sort(function (a, b) {
      if (noFirst) {
        var na = +a[1].no ? 1 : 0, nb = +b[1].no ? 1 : 0;
        if (na !== nb) return nb - na;
      }
      var da = parseDay(a[1].due, new Date(0)).getTime();
      var db = parseDay(b[1].due, new Date(0)).getTime();
      if (da !== db) return da - db;
      return (+b[1].chk || 0) - (+a[1].chk || 0);
    });
    return rows.map(function (x) { return x[0]; });
  }

  // 今日已背(会)词数,按天累计;存进 S.days,导出/重启都不丢。
  function fcTodayDone() {
    return +((S.days[todayKey()] || {}).rev || 0);
  }

  var FC_ACTIVE = 5;
  var FC_LADDER = [3, 7, 30, 60];

  function fcReviewLimit() {
    return clamp(Math.round(+S.settings.review_limit || 30), 5, 500);
  }
  function fcReviewOrder() {
    var o = S.settings.review_order;
    return (o === 'new' || o === 'random') ? o : 'due';
  }
  function fcIsTodayNo(w) {
    var rec = S.words[w];
    return !!(rec && rec.fd === todayKey() && +rec.fn);
  }
  function fcTodayPulled() {
    var day = todayDay(), arr = Array.isArray(day.fcPulled) ? day.fcPulled : [];
    if (!Array.isArray(day.fcPulled)) {
      var seen = {}, out = [], today = todayKey(), w;
      function add(x) {
        if (typeof x === 'string' && x && !seen[x]) { seen[x] = 1; out.push(x); }
      }
      for (w in S.words) {
        if (S.words[w] && S.words[w].fg === today) add(w);
      }
      var oa = Array.isArray(day.fcAct) ? day.fcAct : [];
      var oq = Array.isArray(day.fcQue) ? day.fcQue : [];
      for (var i = 0; i < oa.length; i++) add(oa[i]);
      for (var j = 0; j < oq.length; j++) add(oq[j]);
      day.fcPulled = out;
      arr = out;
    }
    return arr;
  }
  function fcProgress(head) {
    var rec = S.words[head];
    if (!rec || rec.fd !== todayKey()) return { pct: 0, hadNo: false, hadFuzzy: false };
    var pct = +rec.fp || 0;
    if (!isFinite(pct)) pct = 0;
    return { pct: clamp(Math.round(pct), 0, 100), hadNo: !!+rec.fn, hadFuzzy: !!+rec.ff };
  }
  function fcSaveProgress(head, state) {
    var rec = S.words[head] || ensureWord(head);
    rec.fd = todayKey();
    rec.fp = clamp(Math.round(+state.pct || 0), 0, 100);
    rec.fn = state.hadNo ? 1 : 0;
    rec.ff = state.hadFuzzy ? 1 : 0;
    return rec;
  }

  // 待复习候选:到期词 + 生词本里未背会过的新词。当天点过「不会」的词排最前,
  // 其余按设置里的复习顺序(新词优先 / 历史优先 / 随机抽取)排列。
  function fcStudyPool(excludeMap) {
    var due = dueQueue(true);
    var seen = {}, today = todayKey(), i;
    var dueNo = [], dueRest = [], freshNo = [], freshRest = [];
    for (i = 0; i < due.length; i++) {
      var w = due[i], r = S.words[w];
      if (!r || r.fg === today) continue;
      if (excludeMap && excludeMap[w]) { seen[w] = 1; continue; }
      if (seen[w]) continue;
      seen[w] = 1;
      (fcIsTodayNo(w) ? dueNo : dueRest).push(w);
    }
    var fresh = activeWords().filter(function (x) {
      var rec = x[1], st = +rec.st || 0, key = x[0];
      if (st === IGNORED || st === WELLKNOWN) return false;
      if (+rec.pass || 0) return false;
      if (rec.fg === today) return false;
      if (seen[key]) return false;
      if (excludeMap && excludeMap[key]) return false;
      return true;
    });
    sortWords(fresh);
    for (i = 0; i < fresh.length; i++) {
      (fcIsTodayNo(fresh[i][0]) ? freshNo : freshRest).push(fresh[i][0]);
    }
    var order = fcReviewOrder();
    var out = dueNo.concat(freshNo);
    if (order === 'random') {
      var rest = dueRest.concat(freshRest);
      shuffle(rest);
      out = out.concat(rest);
    } else if (order === 'new') {
      out = out.concat(freshRest, dueRest);
    } else {
      out = out.concat(dueRest, freshRest);
    }
    var uniq = [], us = {};
    for (i = 0; i < out.length; i++) {
      if (!out[i] || us[out[i]]) continue;
      us[out[i]] = 1;
      uniq.push(out[i]);
    }
    return uniq;
  }
  // 今天还没拉进计划、但按复习量和顺序应该补进来的词。
  function fcPlanNewWords(excludeMap, prePool) {
    var cands = prePool
      ? prePool.filter(function (w) { return !(excludeMap && excludeMap[w]); })
      : fcStudyPool(excludeMap);
    var pulled = fcTodayPulled();
    var used = {}, i;
    for (i = 0; i < pulled.length; i++) used[pulled[i]] = 1;
    var slots = Math.max(0, fcReviewLimit() - pulled.length);
    var out = [];
    for (i = 0; i < cands.length; i++) {
      var w = cands[i], already = !!used[w];
      if (fcIsTodayNo(w)) {
        // 当天标过不会的词直接加进来;名额还够就占名额,不够也额外进池。
        out.push(w);
        if (!already && slots > 0) slots--;
        used[w] = 1;
        continue;
      }
      if (slots <= 0 || already) continue;
      used[w] = 1;
      out.push(w);
      slots--;
    }
    return out;
  }
  function fcTodayRemaining() {
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    return sess.act.length + sess.que.length + fcPlanNewWords(excluded).length;
  }
  // 只要数量:单趟扫一遍词表,不排序、不建中间数组。待复习池 = 非忽略/非掌握、
  // 今天没点过「会」、且(已到期 或 还没过关)的词。
  function fcStudyPoolCount() {
    var words = (S && S.words) || {}, today = todayKey();
    var todayMs = parseDay(today, new Date(0)).getTime();
    var n = 0, w, rec, st;
    for (w in words) {
      rec = words[w];
      if (!rec || typeof rec !== 'object') continue;
      st = +rec.st || 0;
      if (st === IGNORED || st === WELLKNOWN) continue;
      if (rec.fg === today) continue;
      if ((+rec.pass || 0) === 0 || parseDay(rec.due, new Date(0)).getTime() <= todayMs) n++;
    }
    return n;
  }
  function fcValidWord(w) {
    if (typeof w !== 'string' || !w) return false;
    var rec = S.words[w];
    if (!rec) return false;
    var st = +rec.st || 0;
    if (st === IGNORED || st === WELLKNOWN) return false;
    if (rec.fg === todayKey()) return false;
    return true;
  }
  function fcSaveSession() {
    var day = todayDay();
    day.fcAct = fc.active.slice();
    day.fcQue = fc.queue.slice();
  }
  function fcClearSession() {
    var day = todayDay();
    delete day.fcAct;
    delete day.fcQue;
  }
  function fcLoadSession() {
    var day = todayDay();
    var act = Array.isArray(day.fcAct) ? day.fcAct.slice() : [];
    var que = Array.isArray(day.fcQue) ? day.fcQue.slice() : [];
    var seen = {};
    function ok(w) {
      if (typeof w !== 'string' || seen[w] || !fcValidWord(w)) return false;
      seen[w] = 1;
      return true;
    }
    act = act.filter(ok);
    que = que.filter(ok);
    while (act.length < FC_ACTIVE && que.length) act.push(que.shift());
    return { act: act, que: que };
  }
  function fcHasPaused() {
    var s = fcLoadSession();
    return !!(s.act.length || s.que.length);
  }

  function fetchOneSentence(sent, cb) {
    if (scCache[sent]) { cb(scCache[sent]); return; }
    translateChunk([sent], 0, 1).then(function (arr) {
      var zh = String((arr && arr[0]) || '').trim();
      if (zh) keepSentTrans(sent, zh);
      cb(zh);
    }).catch(function () { cb(''); });
  }

  // 结束复习或切走时把还在响的词头停掉。文章正在朗读就不碰(那时词头本来也没读),
  // 也不走 stopTTS()——那会重置文章的 tts 状态机。
  function fcStopWord() {
    if (tts.on || fc.phase !== 'ask') return;
    if (TTS_ON && window.Android && typeof window.Android.ttsStop === 'function') {
      window.Android.ttsStop();
    }
  }

  /* 复习页的纵向进出。和 playViewAnim 一样只挂 @keyframes、播完即摘:
     #view 的 transform 平时留给 swap 手势,类留着会挡住 tab 横滑。 */
  var fcAnimTimer = 0;
  var fcEndTimer = 0;
  var fcUndo = null;
  function fcSnapshot(head) {
    var dk = todayKey();
    var hadWord = Object.prototype.hasOwnProperty.call(S.words, head);
    var hadDay = Object.prototype.hasOwnProperty.call(S.days, dk);
    return {
      head: head, hadWord: hadWord,
      word: hadWord ? JSON.parse(JSON.stringify(S.words[head])) : null,
      dayKey: dk, hadDay: hadDay,
      day: hadDay ? JSON.parse(JSON.stringify(S.days[dk])) : null,
      active: fc.active.slice(), queue: fc.queue.slice(),
      phase: fc.phase, revealed: fc.revealed, done: fc.done,
      missCount: fc.missCount, suppressEnter: fc.suppressEnter
    };
  }
  function fcUndoLast() {
    var s = fcUndo;
    if (!s || current !== 'flash') return;
    fcUndo = null;
    fcStopWord();
    if (s.hadWord) S.words[s.head] = s.word;
    else delete S.words[s.head];
    if (s.hadDay) S.days[s.dayKey] = s.day;
    else delete S.days[s.dayKey];
    fc.active = s.active;
    fc.queue = s.queue;
    fc.phase = s.phase;
    fc.revealed = s.revealed;
    fc.done = s.done;
    fc.missCount = s.missCount;
    fc.lock = 0;
    fc.suppressEnter = !!s.suppressEnter;
    dropCaches();
    fcSaveSession();
    saveNow();
    scheduleTabBadge();
    renderFlash();
    notify('已撤销上一步');
  }
  function fcPlayAnim(cls, ms) {
    var v = $('#view');
    if (!v) return;
    clearTimeout(fcAnimTimer);
    var had = v.classList.contains('fc-rise') || v.classList.contains('fc-fall');
    v.classList.remove('fc-rise', 'fc-fall');
    if (reduceMotion()) { fcAnimTimer = 0; return; }
    if (had) void v.offsetWidth;     // 同一段动画连播两次才需要强制回流重放
    v.classList.add(cls);
    fcAnimTimer = setTimeout(function () {
      fcAnimTimer = 0;
      var el = $('#view');
      if (el) el.classList.remove('fc-rise', 'fc-fall');
    }, ms);
  }

  function fcOpenCard() {
    renderFlash();
    var v = $('#view');
    if (v) v.scrollTop = 0;
    if (autoSpeakOn()) speakWordOnce(fc.active[0]);
  }

  function fcStart() {
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    var fresh = fcPlanNewWords(excluded);
    if (!sess.act.length && !sess.que.length && !fresh.length) { renderFlash(); return; }
    if (fresh.length) {
      var day = todayDay();
      var pulled = fcTodayPulled();
      var seenPulled = {};
      for (i = 0; i < pulled.length; i++) seenPulled[pulled[i]] = 1;
      var noNew = [], otherNew = [];
      for (i = 0; i < fresh.length; i++) {
        var w = fresh[i];
        if (fcIsTodayNo(w)) noNew.push(w); else otherNew.push(w);
        if (!seenPulled[w]) { pulled.push(w); seenPulled[w] = 1; }
      }
      day.fcPulled = pulled;
      sess.que = noNew.concat(sess.que, otherNew);
    }
    while (sess.act.length < FC_ACTIVE && sess.que.length) sess.act.push(sess.que.shift());
    if (!sess.act.length && sess.que.length) sess.act.push(sess.que.shift());
    if (!sess.act.length) { renderFlash(); return; }
    fc.active = sess.act;
    fc.queue = sess.que;
    fc.phase = 'ask';
    fc.revealed = false;
    fc.done = 0;
    fc.missCount = 0;
    fc.lock = 0;
    fcUndo = null;
    fcSaveSession();
    saveNow();
    fc.suppressEnter = true;
    fcOpenCard();
    fc.suppressEnter = false;
    // 卡片从下方升起:复习是「进入」下一件事,和停在主页区分开。
    fcPlayAnim('fc-rise', 280);
  }

  function fcReveal() {
    if (fc.phase !== 'ask' || fc.revealed) return;
    fc.revealed = true;
    renderFlash();
  }

  function fcRotate() {
    if (fc.active.length > 1) fc.active.push(fc.active.shift());
    fcSaveSession();
  }

  function fcAdvance() {
    fc.revealed = false;
    if (!fc.active.length) {
      fc.phase = 'done';
      fcClearSession();
      saveNow();
      scheduleTabBadge();
      renderFlash();
      return;
    }
    fc.phase = 'ask';
    fc.suppressEnter = false;
    fcOpenCard();
  }

  function fcScheduleOnGraduate(rec, direct, hadNo, hadFuzzy) {
    var today = todayKey();
    var lv = rec.revLv;
    if (lv === undefined || lv === null || !isFinite(+lv)) {
      var oldStab = stabOf(rec);
      lv = oldStab >= 21 ? 3 : oldStab >= 8 ? 2 : oldStab >= 2 ? 1 : 0;
    }
    lv = clamp(Math.round(+lv || 0), 0, 3);
    var knownBefore = (+rec.pass || 0) > 0;
    var days, nextLv = lv;
    if (direct) {
      days = FC_LADDER[lv];
      nextLv = Math.min(3, lv + 1);
    } else if (hadNo) {
      if (knownBefore) { days = 3; nextLv = 1; }
      else { days = 1; nextLv = 0; }
    } else if (hadFuzzy) {
      days = Math.max(1, Math.round(FC_LADDER[lv] * 0.6));
      nextLv = lv;
    } else {
      days = FC_LADDER[lv];
      nextLv = Math.min(3, lv + 1);
    }
    return { days: days, lv: nextLv };
  }

  function fcGraduate(head, opts) {
    opts = opts || {};
    var rec = S.words[head] || ensureWord(head);
    var st = fcProgress(head);
    var direct = !!opts.direct;
    var hadNo = !!st.hadNo || !!opts.hadNo;
    var hadFuzzy = !!st.hadFuzzy || !!opts.hadFuzzy;
    var plan = fcScheduleOnGraduate(rec, direct, hadNo, hadFuzzy);
    var today = todayKey();
    onPass(rec);
    rec.no = 0;
    rec.fg = today;
    rec.fd = today;
    rec.fp = 0;
    rec.fn = 0;
    rec.ff = 0;
    rec.fs = 0;
    rec.fm = 0;
    rec.revLv = plan.lv;
    rec.stab = plan.days;
    rec.last = today;
    rec.due = isoDate(addDays(new Date(), plan.days));
    var day = todayDay();
    day.rev = (+day.rev || 0) + 1;
    fc.done++;
    dropCaches();
    fc.active.shift();
    if (fc.queue.length) fc.active.push(fc.queue.shift());
    fcSaveSession();
    saveNow();
    scheduleTabBadge();
    fcAdvance();
  }

  function fcEnd() {
    // 先让当前内容沉下去,落完再换回今日 —— 和开始的升起对称。
    // 落下途中重复点「结束」不再叠加,免得 timer 越排越多。
    if (fcEndTimer) return;
    fcUndo = null;
    fcStopWord();
    fcPlayAnim('fc-fall', 200);
    fcEndTimer = setTimeout(function () {
      fcEndTimer = 0;
      // 不管切没切走都要摘类:fc-fall 是 both,留在 #view 上会让
      // 紧接着渲染的任何页面都停在 opacity:0。
      clearTimeout(fcAnimTimer);
      fcAnimTimer = 0;
      var v = $('#view');
      if (v) v.classList.remove('fc-rise', 'fc-fall');
      fc.phase = 'list'; fc.active = []; fc.queue = []; fc.revealed = false; fc.suppressEnter = false;
      // 落下途中切到别的 tab 了:状态照样清掉,但别把人拉回复习页。
      if (current === 'flash') renderFlash();
    }, 190);
  }

  function fcJudge(kind) {
    var head = fc.active[0];
    if (!head || fc.phase !== 'ask') return;
    if (Date.now() < (fc.lock || 0)) return;
    fc.lock = Date.now() + 160;
    fcUndo = fcSnapshot(head);
    var st = fcProgress(head);
    if (kind === 'pass') {
      if (st.pct === 0 && !st.hadNo && !st.hadFuzzy) {
        // 今天第一次见就点「会」:直接通过,按熟练阶梯往后排。
        fcGraduate(head, { direct: true });
      } else {
        st.pct = Math.min(100, st.pct + 35);
        if (st.pct >= 100) {
          fcGraduate(head, { hadNo: st.hadNo, hadFuzzy: st.hadFuzzy });
        } else {
          fcSaveProgress(head, st);
          fcRotate();
          saveNow();
          fcAdvance();
        }
      }
    } else if (kind === 'fuzzy') {
      st.hadFuzzy = true;
      if (st.pct > 50) st.pct = Math.max(0, st.pct - 10);
      else st.pct = Math.min(50, st.pct + 20);
      fcSaveProgress(head, st);
      fcRotate();
      saveNow();
      fcAdvance();
    } else if (kind === 'no') {
      markUnknown(head);
      st.hadNo = true;
      st.pct = 20;
      fcSaveProgress(head, st);
      fcRotate();
      saveNow();
      scheduleTabBadge();
      fcAdvance();
    }
  }

  function fcTrimWords(sent, max) {
    var s = String(sent || '').trim();
    var toks = s.split(/\s+/);
    if (toks.length <= max) return s;
    return toks.slice(0, max).join(' ') + '…';
  }
  function fcExampleHTML(sent, head) {
    var out = '', pos = 0, m;
    WORD_RE.lastIndex = 0;
    while ((m = WORD_RE.exec(sent))) {
      out += esc(sent.slice(pos, m.index));
      var hit = headOf(m[0]) === head;
      out += '<span class="fc-exw' + (hit ? ' hit' : '') + '" data-fc-exw="' + esc(m[0]) + '">'
        + esc(m[0]) + '</span>';
      pos = WORD_RE.lastIndex;
    }
    out += esc(sent.slice(pos));
    return out;
  }
  function fcExamples(head) {
    var pool = ctxPool(head), list = [], seen = {};
    for (var i = 0; i < pool.length && i < 400; i++) {
      var s = String(pool[i][1] || '').trim();
      if (!s) continue;
      var key = s.toLowerCase();
      if (seen[key]) continue;
      var toks = s.match(WORD_RE) || [];
      if (toks.length < 3) continue;
      var hit = false;
      for (var t = 0; t < toks.length; t++) {
        if (headOf(toks[t]) === head) { hit = true; break; }
      }
      if (!hit) continue;
      seen[key] = 1;
      list.push({ s: s, n: toks.length });
    }
    list.sort(function (a, b) {
      var sa = a.n <= 30 ? 0 : 1, sb = b.n <= 30 ? 0 : 1;
      if (sa !== sb) return sa - sb;
      return Math.abs(a.n - 14) - Math.abs(b.n - 14);
    });
    var out = [];
    for (var j = 0; j < list.length && out.length < 2; j++) out.push(fcTrimWords(list[j].s, 30));
    return out;
  }
  function fcMeaningHTML(head) {
    var gs = wordSenses(head), html = '';
    if (!gs.length) {
      var t = defText(head);
      return t ? '<div class="fc-sense"><span class="fc-sense-text">' + esc(t) + '</span></div>' : '';
    }
    for (var i = 0; i < gs.length; i++) {
      html += '<div class="fc-sense">'
        + (gs[i].pos ? '<span class="fc-pos-tag">' + esc(gs[i].pos) + '</span>' : '')
        + '<span class="fc-sense-text">' + esc(gs[i].text) + '</span></div>';
    }
    return html;
  }

  function fcCardHTML() {
    var head = fc.active[0] || '';
    var lk = lookup(head);
    var rov = dictOverride(head);
    var phon = phonText((rov && rov.phon) || userDictPhon(head) || lk[0]);
    var st = fcProgress(head);
    var remaining = fc.active.length + fc.queue.length;
    var html = '<div class="fc-bar"><span class="fc-pos">今日剩余单词 <b>' + remaining + '</b></span>'
      + '<span class="fc-bar-acts">'
      + (fcUndo ? '<button class="btn small ghost" data-act="fc-undo">撤销</button>' : '')
      + '<button class="btn small ghost" data-act="fc-home">结束</button></span></div>'
      + '<div class="fc-stage">'
      + '<div class="card fc-card' + (fc.revealed ? ' revealed' : (fc.suppressEnter ? '' : ' enter'))
      + '" data-act="fc-reveal">'
      + '<div class="fc-word">' + esc(wordLabel(head)) + '</div>'
      + (phon ? '<div class="fc-phon">' + esc(phon) + '</div>' : '');
    if (!fc.revealed) {
      html += '<div class="fc-hint">轻触查看翻译</div>';
    } else {
      var examples = fcExamples(head);
      html += '<div class="fc-reveal"><div class="fc-mean">' + fcMeaningHTML(head) + '</div>';
      if (examples.length) {
        html += '<div class="fc-examples">';
        for (var i = 0; i < examples.length; i++) {
          html += '<div class="fc-ex" style="--d:' + (90 + i * 60) + 'ms">'
            + fcExampleHTML(examples[i], head) + '</div>';
        }
        html += '</div>';
      }
      html += '</div>';
    }
    html += '</div>';
    if (fc.revealed) {
      var pct = st.pct;
      html += '<div class="fc-judge">'
        + '<button class="fc-jbtn ok" data-act="fc-pass">'
        + '<span class="fc-jlabel">会</span>'
        + '<span class="fc-pbar" data-pct="' + pct + '"><i style="width:' + pct + '%"></i></span></button>'
        + '<button class="fc-jbtn fuzzy" data-act="fc-fuzzy">模糊</button>'
        + '<button class="fc-jbtn no" data-act="fc-fail">不会</button>'
        + '</div>';
    }
    html += '</div>';
    return html;
  }

  /* ---------------- 复习主页搜词 ---------------- */
  // 固定短语/专名的展示写法:字典键一律小写,只在界面按原名大小写显示。
  var WORD_LABEL = {
    "arknights": "Arknights",
    "arknights: endfield": "Arknights: Endfield"
  };
  function wordLabel(w) {
    var k = String(w || "").toLowerCase();
    // WORD_LABEL 也是普通对象,直接索引会把 constructor 取成 Object 函数,
    // 渲染出来就是「function Object() { [native code] }」。
    return (Object.prototype.hasOwnProperty.call(WORD_LABEL, k) ? WORD_LABEL[k] : '') || w;
  }
  // 候选池 = 生词本 ∪ 内置词典 ∪ 重译过的词。每次重绘复习主页重建一次,
  // 这样刚查过的词马上能搜到;建池只是一次 3 万多次字符串比较,不值得做缓存失效逻辑。
  var fcPoolCache = null;
  var fcZhCache = null;                 // 中文搜释义用的 [词, 释义] 表,首次中文查询时建一次
  var fcSearch = { q: '', list: [] };   // q 保留用户原样输入(大小写不动),list 是当前结果
  function isZhQuery(q) { return /[\u4e00-\u9fff]/.test(String(q || '')); }
  function fcPool() {
    if (fcPoolCache) return fcPoolCache;
    // 去重表加 '#' 前缀:词典里确实有 constructor 这种词,裸键会被原型链当成「已存在」丢掉。
    var seen = {}, out = [], k;
    function add(w) {
      w = String(w || '').toLowerCase();
      if (!w || seen['#' + w]) return;
      seen['#' + w] = 1;
      out.push(w);
    }
    for (k in S.words) add(k);
    for (k in DICT) add(k);
    // scCache 里整句译文是拿句子做键的,只有 'dw:' / 'w:' 开头的才是重译过的词。
    for (k in scCache) {
      if (k.indexOf('dw:') === 0) add(k.slice(3));
      else if (k.indexOf('w:') === 0) add(k.slice(2));
    }
    fcPoolCache = out;
    return out;
  }
  // 中文结果的排序权重:考试档和词频取「更靠后」的那个。
  // 这样 abandon(gk,词频 14530) 排在 disclaimer(gre,1558) 前面,
  // 而 disease(zk,1351) 和 ill(xx,4320) 同档,再看释义长短决胜。
  function zhScore(rank, tags) {
    var t = 9, ts = String(tags || '').split(/\s+/);
    for (var i = 0; i < ts.length; i++) {
      var k = TIER_ORDER.indexOf(ts[i]);
      if (k >= 0 && k < t) t = k;
    }
    var band = rank ? Math.min(9, Math.floor(rank / 3000)) : 9;
    return t > band ? t : band;
  }
  // 中文搜词:反向查释义。词典是静态的,表只建一次;6 万多条 indexOf 真机也跟手。
  function fcZhPool() {
    if (fcZhCache) return fcZhCache;
    var out = [];
    for (var k in DICT) {
      var v = DICT[k];
      if (v && typeof v === 'object' && v[1]) {
        out.push([k, String(v[1]), +v[2] || 0, zhScore(+v[2] || 0, v[3])]);
      }
    }
    fcZhCache = out;
    return out;
  }
  // 命中位置在释义里是不是一个完整义项:是的话记下它是第几个义项(越靠前越相关)。
  // 边界要认空白:首条义项前面是词性前缀 "vt. ",不是分隔符。
  var ZH_SEP_RE = /[，,；;、\/]/;
  var ZH_EDGE_RE = /[\s，,；;、\/：:]/;
  function zhItemIndex(def, at, len) {
    if (at > 0 && !ZH_EDGE_RE.test(def.charAt(at - 1))) return 999;
    var tail = at + len < def.length ? def.charAt(at + len) : '';
    // 「美丽的/疾病地」这类派生后缀仍算义项开头,不要因为多一个字就判成嵌在词中。
    if (tail && !ZH_EDGE_RE.test(tail) && '的地得性化者们子儿'.indexOf(tail) < 0) return 999;
    var n = 0;
    for (var i = 0; i < at; i++) if (ZH_SEP_RE.test(def.charAt(i))) n++;
    return n > 99 ? 99 : n;
  }
  function fcZhRun(q) {
    var pool = fcZhPool(), hits = [];
    for (var i = 0; i < pool.length; i++) {
      var at = pool[i][1].indexOf(q);
      if (at >= 0) {
        hits.push([pool[i][0], at, pool[i][1].length, pool[i][2], pool[i][3],
                   zhItemIndex(pool[i][1], at, q.length)]);
      }
    }
    // 完整义项命中的靠前;同一档里先看「考试档/词频」权重,再看词频、释义长短。
    hits.sort(function (a, b) {
      if (a[5] !== b[5]) return a[5] - b[5];
      if (a[4] !== b[4]) return a[4] - b[4];
      var ra = a[3] || 1e9, rb = b[3] || 1e9;
      if (ra !== rb) return ra - rb;
      var ea = a[1] === 0 ? 0 : 1, eb = b[1] === 0 ? 0 : 1;
      if (ea !== eb) return ea - eb;
      if (a[2] !== b[2]) return a[2] - b[2];
      if (a[0].length !== b[0].length) return a[0].length - b[0].length;
      return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
    });
    var out = [];
    for (var j = 0; j < hits.length; j++) out.push(hits[j][0]);
    return out;
  }
  // 前缀匹配,不防抖:3 万条同步过滤在真机上也是跟手的。
  function fcSearchRun(raw) {
    var q = String(raw || '').toLowerCase();
    if (!q) return [];
    if (isZhQuery(q)) return fcZhRun(q);
    var pool = fcPool(), hits = [];
    function prefix(s) {
      var out = [];
      for (var i = 0; i < pool.length; i++) {
        var w = pool[i];
        if (w.indexOf(s) === 0) { out.push(w); continue; }
        // 短语条目(Arknights: Endfield)单独一个键,按其中任一词也能搜到。
        if (w.indexOf(" ") >= 0 || w.indexOf(":") >= 0) {
          var parts = w.split(/[\s:]+/);
          for (var j = 0; j < parts.length; j++) {
            if (parts[j] && parts[j].indexOf(s) === 0) { out.push(w); break; }
          }
        }
      }
      return out;
    }
    hits = prefix(q);
    // 带重音的输入(cliché/café)词典里是折成 ASCII 的,原样查不到再折一次。
    if (!hits.length) {
      var fq = foldAccents(q);
      if (fq !== q) { q = fq; hits = prefix(fq); }
    }
    hits.sort(function (a, b) {
      var ea = a === q ? 0 : 1, eb = b === q ? 0 : 1;
      if (ea !== eb) return ea - eb;                     // 完全匹配永远第一
      // 固定短语/专名(Arknights / Arknights: Endfield)只要整键以查询开头就排在普通前缀词前,
      // 否则会被 arkansas 这类词挤到后面。
      var pa = (own(WORD_LABEL, a) && a.indexOf(q) === 0) ? 0 : 1;
      var pb = (own(WORD_LABEL, b) && b.indexOf(q) === 0) ? 0 : 1;
      if (pa !== pb) return pa - pb;
      var wa = S.words[a] ? 0 : 1, wb = S.words[b] ? 0 : 1;
      if (wa !== wb) return wa - wb;                     // 生词本里的靠前
      var ra = rankOf(a) || 999999, rb = rankOf(b) || 999999;
      if (ra !== rb) return ra - rb;                     // 词频序号小的靠前
      if (a.length !== b.length) return a.length - b.length;
      return a < b ? -1 : (a > b ? 1 : 0);
    });
    return hits;
  }
  // 建议行那半行浅色中文:释义只取第一段,顺手去掉 [计] [医] 这类领域标记。
  // 中文查询时截命中位置附近的一段,免得命中的义项在第二行看不到。
  function fcSearchDef(w) {
    var t = String(defText(w) || lookup(w)[1] || '');
    var q = fcSearch.q;
    if (isZhQuery(q)) {
      var at = t.indexOf(q);
      if (at >= 0) {
        var start = Math.max(0, at - 6), end = Math.min(t.length, at + q.length + 10);
        var seg = t.slice(start, end).replace(/[\/;；\n]+/g, ' ').replace(/\s+/g, ' ').trim();
        return (start > 0 ? '…' : '') + seg + (end < t.length ? '…' : '');
      }
    }
    t = t.split(/[\/;；\n]/)[0];
    t = t.replace(/^\s*(\[[^\]]*\]\s*)+/, '').trim();
    var gs = wordSenses(w);
    if (gs.length) t = (gs[0].pos ? gs[0].pos + ' ' : '') + gs[0].text;
    if (t.length > 18) t = t.slice(0, 18) + '…';
    return t || '词典未收录';
  }
  function fcSugHTML() {
    if (!fcSearch.q) return '';
    var hits = fcSearch.list;
    var zh = isZhQuery(fcSearch.q);
    if (!hits.length) return '<div class="fc-sug-none">' + (zh ? '没有找到匹配的词' : '没有匹配的单词') + '</div>';
    var rows = hits.slice(0, 12), html = '';
    for (var i = 0; i < rows.length; i++) {
      var w = rows[i], rec = S.words[w];
      html += '<button class="fc-sug-row" data-fc-word="' + esc(w) + '">'
        + '<span class="fc-sug-w">' + esc(wordLabel(w)) + '</span>'
        + '<span class="fc-sug-d">' + esc(fcSearchDef(w)) + '</span>'
        + (rec ? '<span class="fc-sug-tag">'
            + (+rec.st === WELLKNOWN ? '已学' : '生词') + '</span>' : '')
        + '</button>';
    }
    if (hits.length > 12) html += '<div class="fc-sug-more">还有 ' + (hits.length - 12) + ' 个</div>';
    return html;
  }
  function fcSearchHTML() {
    fcPoolCache = null;                  // 每次重绘复习主页重建候选池
    fcSearch.list = fcSearchRun(fcSearch.q);
    var sug = fcSugHTML();
    return '<div class="card fc-search">'
      + '<input class="fc-search-q" id="fcSearchQ" type="search" value="' + esc(fcSearch.q) + '"'
      + ' placeholder="搜单词或中文释义" autocomplete="off" autocorrect="off"'
      + ' autocapitalize="off" spellcheck="false">'
      + '<div class="fc-sug" id="fcSug"' + (sug ? '' : ' hidden') + '>' + sug + '</div>'
      + '</div>';
  }
  // 只换建议容器,不重绘整页:renderFlash() 会把输入框一起换掉,焦点和光标就丢了。
  function paintFcSug() {
    var box = $('#fcSug');
    if (!box) return;
    var sug = fcSugHTML();
    box.innerHTML = sug;
    if (sug) box.removeAttribute('hidden');
    else box.setAttribute('hidden', '');
  }
  function fcListHTML() {
    var search = fcSearchHTML();         // 搜索卡常驻,没到期也能查词
    // 首页一次算完:池子只排一次序,会话只读一次,别重绘时反复扫生词本。
    var sess = fcLoadSession();
    var excluded = {}, i;
    for (i = 0; i < sess.act.length; i++) excluded[sess.act[i]] = 1;
    for (i = 0; i < sess.que.length; i++) excluded[sess.que[i]] = 1;
    var pool = fcStudyPool();
    var poolN = pool.length;
    var todayN = fcTodayDone();
    var remaining = sess.act.length + sess.que.length + fcPlanNewWords(excluded, pool).length;
    var limit = fcReviewLimit();
    var order = fcReviewOrder();
    if (!poolN && !remaining) {
      return search + '<div class="empty">今天没有要复习的词<br><span class="tiny">'
        + (todayN ? '今日已复习 ' + todayN + ' 词 · ' : '')
        + '读文章时点几个不认识的词,它们会出现在这里</span></div>';
    }
    var paused = !!(sess.act.length || sess.que.length);
    var full = remaining <= 0 && poolN > 0;
    var html = search
      + '<div class="card fc-hero">'
      + '<button class="btn primary fc-start' + (full ? ' faded' : '') + '" data-act="fc-start">'
      + (full ? '今日已达复习量' : (paused ? '继续复习' : '开始复习')) + '</button>'
      + '<div class="fc-home-stats">'
      + '<div class="fc-stat"><div class="fc-stat-k">设置复习量</div>'
      + '<div class="fc-stat-v"><span>' + limit + '</span>'
      + '<span class="fc-stepper">'
      + '<button type="button" data-act="fc-limit-dec" aria-label="减少复习量">−</button>'
      + '<button type="button" data-act="fc-limit-inc" aria-label="增加复习量">＋</button>'
      + '</span></div></div>'
      + '<div class="fc-stat"><div class="fc-stat-k">待复习数量</div>'
      + '<div class="fc-stat-v" id="fcPendingNum">' + remaining + '<small>词</small></div></div>'
      + '</div></div>'
      + '<div class="card fc-order"><div class="fc-order-title">复习顺序</div>'
      + '<div class="fc-order-opts">'
      + '<button type="button" class="fc-order-btn' + (order === 'new' ? ' on' : '')
      + '" data-act="fc-order" data-order="new">新词优先</button>'
      + '<button type="button" class="fc-order-btn' + (order === 'due' ? ' on' : '')
      + '" data-act="fc-order" data-order="due">历史优先</button>'
      + '<button type="button" class="fc-order-btn' + (order === 'random' ? ' on' : '')
      + '" data-act="fc-order" data-order="random">随机抽取</button>'
      + '</div></div>';
    if (full) html += '<div class="fc-limit-note">今日已复习 ' + todayN + ' 词，提高复习量可继续背词</div>';
    return html;
  }
  function fcDoneHTML() {
    return '<div class="card fc-hero"><div class="fc-count">这一轮复习完了</div>'
      + '<div class="fc-sum"><span>本轮复习 <b>' + fc.done + '</b></span>'
      + '<span>今日已复习 <b>' + fcTodayDone() + '</b></span></div>'
      + '<button class="btn primary block" data-act="fc-home">回到今日</button>'
      + (fcUndo ? '<button class="btn ghost block" data-act="fc-undo">撤销上一步</button>' : '')
      + '</div>';
  }
  var tabBadgeTimer = 0;
  function updateTabBadge() {
    var el = document.querySelector('#tabbar [data-tab="flash"] .tab-badge');
    if (!el) return;
    var n = 0;
    try { n = fcStudyPoolCount(); } catch (e) { n = 0; }
    if (n > 0) {
      el.textContent = n > 100 ? '99+' : String(n);
      el.classList.remove('hidden');
    } else {
      el.textContent = '';
      el.classList.add('hidden');
    }
  }
  function scheduleTabBadge() {
    if (tabBadgeTimer) return;
    tabBadgeTimer = setTimeout(function () { tabBadgeTimer = 0; updateTabBadge(); }, 60);
  }
  function renderFlash() {
    current = 'flash';
    activeTab('flash');
    setTop('复习', {});
    var meta = $('#topMeta');
    if (meta) {
      meta.textContent = '今日已复习 ' + fcTodayDone();
      meta.classList.remove('hidden');
    }
    // 换内容前把复习页的进出动画收干净:fc-fall 是 both,类留在 #view 上
    // 新内容会继承 opacity:0,整页直接看不见。
    clearTimeout(fcAnimTimer);
    fcAnimTimer = 0;
    clearTimeout(fcEndTimer);
    fcEndTimer = 0;
    var viewBox = $('#view');
    if (viewBox) viewBox.classList.remove('fc-rise', 'fc-fall');
    var html = fc.phase === 'ask' ? fcCardHTML()
      : fc.phase === 'done' ? fcDoneHTML() : fcListHTML();
    $('#view').innerHTML = html;
    var q = $('#fcSearchQ');
    if (q) {
      // 每次输入只重算建议,不碰整页,输入框的焦点和光标位置都留着。
      q.addEventListener('input', function () {
        fcSearch.q = String(q.value || '').trim();
        fcSearch.list = fcSearchRun(fcSearch.q);
        paintFcSug();
      });
      // 回车:排序已保证完全匹配排第一,有就开它,没有就开第一条。
      q.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.keyCode !== 13) return;
        e.preventDefault();
        var w = fcSearch.q ? fcSearch.list[0] : '';
        if (!w) return;
        q.blur();
        openWord(w, false, '');
      });
    }
    updateTabBadge();
  }

  function toggleCtxZh(ctx, i) {
    var box = ctx.querySelector('[data-ctx-zh]');
    if (!box) return;
    if (!box.hidden) { box.hidden = true; return; }
    var row = revList[i];
    if (!row) return;
    box.hidden = false;
    box.textContent = scCache[row[1]] || '';
    if (box.textContent) return;
    box.textContent = '翻译中…';
    fetchOneSentence(row[1], function (zh) {
      if (!box.parentNode) return;
      box.textContent = zh || '译文没取到,稍后再试';
    });
  }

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

  /* ---------------- AI 英语阅读文章 ---------------- */
  // 规则常量:权重、重复递减、生词密度、长度容差、特殊词权重,集中在这里,后续可调。
  var AR_WEIGHT = { unlearned: 1.0, learning: 0.7, reviewing: 0.5, mastered: 0.2 };
  var AR_DECAY = [1.0, 0.5, 0.2];
  var AR_DENSITY = {
    low: { label: '低', min: 2, max: 4 },
    standard: { label: '标准', min: 4, max: 7 },
    high: { label: '高', min: 7, max: 10 }
  };
  var AR_LEN = {
    short: { label: '短篇', min: 300, max: 400, tol: 0.10, maxTokens: 3000 },
    medium: { label: '中篇', min: 500, max: 700, tol: 0.10, maxTokens: 4800 },
    long: { label: '长篇', min: 800, max: 1200, tol: 0.10, maxTokens: 8000 }
  };
  var AR_SPECIAL_W = { proper: 0.5, abbr: 0.2, phrase: 0.5, term: 1.0 };
  var AR_STRATEGIES = {
    balanced: { label: '均衡阅读', coverage: 0.6, rule: '兼顾目标词覆盖、文章自然度和阅读体验；覆盖率目标中等（≥60% 适合词），生词率守档位，不强行使用不自然词。' },
    vocab: { label: '词汇强化', coverage: 0.75, rule: '优先使用当天目标词；覆盖率目标高（≥75%），允许重点词在不同语境合理重复 2–3 次（按递减权重），仍不许硬塞。' },
    challenge: { label: '阅读挑战', coverage: 0.55, rule: '在可理解基础上增加陌生词、复杂表达与句式；生词率可取档位上限，可引入额外陌生词，但不得超出档位上限和用户难度。' },
    easy: { label: '轻松阅读', coverage: 0.4, rule: '流畅、有趣、易理解；允许舍弃难融入的目标词；覆盖率目标较低（≥40%），句子更短，陌生词更少。' },
    deep: { label: '深度理解', coverage: 0.6, rule: '重点展示目标词的不同释义、词性与语境；优先展示 learnedSense，可在合适处展示其他常见义项；同一词可重复以对比语境；不得忽略目标释义。' }
  };
  var AR_TYPES = { auto: '自动推荐', story: '故事', science: '科普', history: '历史', biography: '人物传记', argument: '议论文' };
  var AR_DIFFICULTY = { easy: '简单', moderate: '适中', challenge: '挑战' };
  var AR_ABBR = {};
  ('ai un gdp dna rna cpu gpu ceo cfo cto usa uk eu unesco who wto nato ok tv pc app pdf url http https '
    + 'id iq eq mph km kg lb oz etc vs eg ie mr mrs ms dr prof st jr sr no fig jan feb mar apr jun jul aug sep sept oct nov dec')
    .split(/\s+/).forEach(function (w) { if (w) AR_ABBR[w] = 1; });
  var AR_POS_LABEL = { n: 'n.', v: 'v.', a: 'a.', adv: 'adv.', prep: 'prep.', pron: 'pron.',
    num: 'num.', conj: 'conj.', int: 'int.', art: 'art.', aux: 'aux.', abbr: 'abbr.', phr: 'phr.',
    pref: 'pref.', suff: 'suff.', pl: 'pl.' };
  var AR = {
    phase: 'idle', runId: 0, cancelled: false, abort: null,
    dayKey: '', dayData: null, words: [], counts: null,
    targets: null, groups: null, groupMeta: null, groupSource: '', sel: null, emptyHint: '', seriesPartial: null, refreshing: false, minimized: false,
    analysis: null, plan: null, userParams: null, budget: null,
    article: null, software: null, aiReport: null, patchInfo: null,
    draft: null, error: '', progress: '', calls: 0, logs: [],
    savedBook: null, autoSaved: false, keepAlive: false,
    cache: {}, cacheLoaded: false, cacheLoading: null,
    markMode: {}, historyOpen: false, sheetOpen: false
  };
  var AR_PROMPT_VERSION = 'ar-1.4';
  var AR_CACHE_MAX = 50;
  var AR_CACHE_DAYS = 30;
  // 选词与分组:每篇固定最多 24 词、最多 4 篇(96 词),避免一次生成六七篇拖慢速度。
  var AR_SELECT_DEFAULT = 24;
  var AR_GROUP_MAX = 24;
  var AR_MAX_GROUPS = 4;
  var AR_MAX_WORDS = AR_GROUP_MAX * AR_MAX_GROUPS;
  var AR_ANALYZE_BATCH = 48;
  // 并发度:同时最多发 AR_CONCURRENCY 个 AI 请求(分析与分组并行、多篇并发生成),原生侧线程池同宽。
  var AR_CONCURRENCY = 4;

  function arClone(o) {
    if (o == null) return o;
    try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
  }
  function arHash(str) {
    var s = String(str || ''), h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
  }
  function arFmtPct(v, digits) {
    var n = +v || 0;
    var d = digits === undefined ? 1 : digits;
    return (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)) + '%';
  }
  function arPad(n) { return n < 10 ? '0' + n : String(n); }
  // 通知原生壳保持前台运行:生成期间启动前台保活服务,结束/取消/出错时关闭。
  function arKeepAlive(on, text) {
    var want = !!on;
    AR.keepAlive = want;
    sysKeepAlive(want, text);
  }
  function arKeepAliveText(text) {
    if (!AR.keepAlive) return;
    sysKeepAlive(true, text);
  }
  function arPhaseActive() {
    return AR.phase === 'fetch' || AR.phase === 'analyze' || AR.phase === 'plan'
      || AR.phase === 'generate' || AR.phase === 'check' || AR.phase === 'review' || AR.phase === 'patch';
  }
  // 加载界面点「后台运行」:收起面板继续阅读,浮条可随时点回进度。
  function arMinimizeProgress() {
    if (!arPhaseActive()) return;
    AR.minimized = true;
    closeSheet();
    showBgPill('gen', 'AI 生成中 · 查看', function () { arShowProgressSheet(); });
  }
  function arShowProgressSheet() {
    if (!arPhaseActive() && AR.phase !== 'wait') return;
    AR.minimized = false;
    hideBgPill('gen');
    showSheet(arProgressHTML(AR.progress || '正在生成阅读文章…'));
  }
  // 有限并发的任务池:结果按输入顺序返回;任一任务失败立即 reject。
  function arMapPool(items, limit, worker, runId) {
    return new Promise(function (resolve, reject) {
      var n = (items || []).length;
      var results = new Array(n);
      var next = 0, active = 0, done = 0, stopped = false;
      if (!n) { resolve(results); return; }
      function fail(err) {
        if (stopped) return;
        stopped = true;
        reject(err);
      }
      function launch() {
        if (stopped) return;
        if (runId !== undefined && arIsAborted(runId)) { fail(arAbortError()); return; }
        while (active < limit && next < n) {
          (function (idx) {
            active++;
            Promise.resolve().then(function () {
              if (runId !== undefined && arIsAborted(runId)) throw arAbortError();
              return worker(items[idx], idx);
            }).then(function (v) {
              active--;
              if (stopped) return;
              results[idx] = v;
              done++;
              if (done === n) { stopped = true; resolve(results); return; }
              launch();
            }, function (err) {
              active--;
              fail(err);
            });
          })(next++);
        }
      }
      launch();
    });
  }

  /* ---------------- 北京时间 ---------------- */
  // 墨墨所有日期是 UTC ISO,按北京时间(UTC+8)零点存储;换算不依赖设备时区。
  function arBjDate(iso) {
    if (!iso) return '';
    var ms = Date.parse(String(iso));
    if (!isFinite(ms)) return '';
    var d = new Date(ms + 8 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + arPad(d.getUTCMonth() + 1) + '-' + arPad(d.getUTCDate());
  }
  function arBjDayStart(dayKey) { return String(dayKey || todayKey()) + 'T00:00:00+08:00'; }
  function arBjDayEnd(dayKey) { return String(dayKey || todayKey()) + 'T23:59:59+08:00'; }

  /* ---------------- 生成缓存(gencache) ---------------- */
  function arCacheLoad() {
    if (AR.cacheLoaded) return Promise.resolve(AR.cache);
    if (AR.cacheLoading) return AR.cacheLoading;
    AR.cacheLoading = idbAll('gencache').then(function (rows) {
      (rows || []).forEach(function (r) {
        if (r && r.k) AR.cache[r.k] = { data: r.data, fetchedAt: +r.fetchedAt || 0 };
      });
      AR.cacheLoaded = true;
      AR.cacheLoading = null;
      return AR.cache;
    }).catch(function () {
      AR.cacheLoaded = true;
      AR.cacheLoading = null;
      return AR.cache;
    });
    return AR.cacheLoading;
  }
  function arCacheGet(k) {
    return arCacheLoad().then(function () {
      var hit = AR.cache[k];
      return hit ? arClone(hit.data) : null;
    });
  }
  function arCachePut(k, data) {
    var rec = { k: k, data: arClone(data), fetchedAt: Date.now() };
    AR.cache[k] = { data: rec.data, fetchedAt: rec.fetchedAt };
    return idbPut('gencache', rec).catch(function () {}).then(function () {
      return arCacheClean();
    });
  }
  function arCacheDel(k) {
    delete AR.cache[k];
    return idbDel('gencache', k).catch(function () {});
  }
  function arCacheClean() {
    var keys = Object.keys(AR.cache);
    if (keys.length <= AR_CACHE_MAX) {
      var now = Date.now(), removed = false;
      for (var i = 0; i < keys.length; i++) {
        var t = +((AR.cache[keys[i]] || {}).fetchedAt) || 0;
        if (t && now - t > AR_CACHE_DAYS * 86400000) {
          delete AR.cache[keys[i]];
          idbDel('gencache', keys[i]).catch(function () {});
          removed = true;
        }
      }
      return Promise.resolve(removed);
    }
    keys.sort(function (a, b) {
      return (+((AR.cache[a] || {}).fetchedAt) || 0) - (+((AR.cache[b] || {}).fetchedAt) || 0);
    });
    var extra = keys.length - AR_CACHE_MAX, jobs = [];
    for (var j = 0; j < extra; j++) {
      delete AR.cache[keys[j]];
      jobs.push(idbDel('gencache', keys[j]).catch(function () {}));
    }
    return Promise.all(jobs);
  }
  function arCacheClear() {
    return arCacheLoad().then(function () {
      var keys = Object.keys(AR.cache);
      var jobs = keys.map(function (k) { return idbDel('gencache', k).catch(function () {}); });
      return Promise.all(jobs).then(function () {
        AR.cache = {};
        return idbAll('gencache').catch(function () { return []; });
      }).then(function (rows) {
        (rows || []).forEach(function (r) { if (r && r.k) AR.cache[r.k] = { data: r.data, fetchedAt: +r.fetchedAt || 0 }; });
      });
    });
  }

  /* ---------------- 墨墨只读适配层 ---------------- */
  function arNormTags(t) {
    var out = [];
    if (Array.isArray(t)) {
      for (var i = 0; i < t.length; i++) {
        var s = String(t[i] == null ? '' : t[i]).trim();
        if (s && out.indexOf(s) < 0) out.push(s);
      }
    } else if (typeof t === 'string') {
      var parts = t.split(/[,\s]+/);
      for (var j = 0; j < parts.length; j++) {
        var x = parts[j].trim();
        if (x && out.indexOf(x) < 0) out.push(x);
      }
    }
    return out;
  }
  function arMmKey(o) {
    if (o && o.voc_id) return 'id:' + String(o.voc_id);
    return 'sp:' + String((o && (o.voc_spelling || o.word)) || '').toLowerCase();
  }
  // 今日词归一化:get_today_items 为主,query_study_records 本地按北京日期回退。
  function arMmNormalizeToday(dayData, dayKey) {
    var today = dayKey || todayKey();
    var items = (dayData && dayData.todayItems) || [];
    var recs = (dayData && dayData.records) || [];
    var map = {}, order = [], recMap = {};
    for (var r = 0; r < recs.length; r++) {
      var rr = recs[r];
      if (!rr) continue;
      recMap[arMmKey(rr)] = rr;
      if (rr.voc_spelling) recMap['sp:' + String(rr.voc_spelling).toLowerCase()] = rr;
    }
    function ensure(k) {
      if (!map[k]) { map[k] = { key: k, tags: [] }; order.push(k); }
      return map[k];
    }
    var i, it, k, m;
    for (i = 0; i < items.length; i++) {
      it = items[i];
      if (!it) continue;
      k = arMmKey(it);
      m = ensure(k);
      m.vocId = it.voc_id || m.vocId || '';
      m.word = String(it.voc_spelling || m.word || '').trim();
      m.isNew = it.is_new === true;
      m.isFinished = it.is_finished === true;
      m.order = +it.order || 0;
      if (it.first_response) m.firstResponse = String(it.first_response);
      m.source = m.isFinished ? (m.isNew ? 'today_new' : 'today_review') : 'today_unfinished';
      m.fromTodayItems = true;
    }
    for (i = 0; i < recs.length; i++) {
      var rec = recs[i];
      if (!rec) continue;
      k = arMmKey(rec);
      var lastDate = arBjDate(rec.last_study_date);
      var nextDate = arBjDate(rec.next_study_date);
      var studiedToday = lastDate === today;
      // 只认「今天到期」,next_study_date 早于今天的属于历史逾期积压,不能算今日词。
      var dueToday = !!nextDate && nextDate === today;
      if (!studiedToday && !dueToday) continue;
      if (!map[k] && rec.voc_spelling) {
        var alt = map['sp:' + String(rec.voc_spelling).toLowerCase()];
        if (alt) { k = alt.key; m = alt; }
      }
      if (!map[k]) {
        m = ensure(k);
        m.source = studiedToday ? 'today_review' : 'today_unfinished';
        m.fallback = true;
      } else {
        m = map[k];
        if (studiedToday && m.source === 'today_unfinished') {
          m.source = m.isNew ? 'today_new' : 'today_review';
          m.isFinished = true;
        }
      }
      m.vocId = rec.voc_id || m.vocId || '';
      m.word = String(rec.voc_spelling || m.word || '').trim();
      if (m.lastResponse === undefined) m.lastResponse = String(rec.last_response || '');
      if (m.studyCount === undefined) m.studyCount = Math.max(0, +rec.study_count || 0);
      if (m.tags === undefined || !m.tags.length) m.tags = arNormTags(rec.tags);
      if (!m.addDate) m.addDate = arBjDate(rec.add_date);
      if (!m.firstStudyDate) m.firstStudyDate = arBjDate(rec.first_study_date);
      if (!m.lastStudyDate) m.lastStudyDate = lastDate;
      if (!m.nextStudyDate) m.nextStudyDate = nextDate;
      if (m.isFinished === undefined) m.isFinished = studiedToday;
      if (m.isNew === undefined) m.isNew = false;
      if (dueToday) m.due = true;
      if (m.order === undefined) m.order = 0;
    }
    var list = [];
    for (i = 0; i < order.length; i++) {
      var x = map[order[i]];
      if (!x || !x.word) continue;
      if (!x.tags) x.tags = [];
      if (x.lastResponse === undefined) x.lastResponse = '';
      if (x.studyCount === undefined) x.studyCount = 0;
      if (x.isNew === undefined) x.isNew = false;
      if (x.isFinished === undefined) x.isFinished = false;
      if (!x.source) x.source = x.isNew ? 'today_new' : 'today_review';
      list.push(x);
    }
    list.sort(function (a, b) {
      var oa = +a.order || 9999, ob = +b.order || 9999;
      if (oa !== ob) return oa - ob;
      return a.word.toLowerCase() < b.word.toLowerCase() ? -1 : (a.word.toLowerCase() > b.word.toLowerCase() ? 1 : 0);
    });
    return list;
  }
  function arMmCounts(words) {
    var c = { today_new: 0, today_review: 0, today_unfinished: 0, total: 0 };
    for (var i = 0; i < (words || []).length; i++) {
      var s = words[i].source;
      if (c[s] !== undefined) c[s]++;
      c.total++;
    }
    return c;
  }
  function arWrapReq(p) {
    return p.then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; });
  }
  // 只读获取当天墨墨数据:today_items + study_records + progress(仅展示),按天缓存。
  function arMmGetDay(dayKey, force) {
    dayKey = dayKey || todayKey();
    var ck = 'mm:day:' + dayKey;
    return arCacheLoad().then(function () {
      var hit = AR.cache[ck];
      if (!force && hit && hit.data && hit.data.dayKey === dayKey) {
        var cached = arClone(hit.data);
        cached.cached = true;
        return cached;
      }
      if (!mmBound()) {
        var e = new Error('还没有绑定墨墨 Token，请到「我的 → 设置 → 数据与 API Key」绑定');
        e.auth = true;
        throw e;
      }
      // 已完成(今日真正学过的)与未完成分开取,合并去重;默认可能只返回待复习,不能漏掉今日已学。
      var p1 = arWrapReq(mmRequest('POST', '/memo/study/get_today_items', { is_finished: true, limit: 1000 }));
      var p2 = arWrapReq(mmRequest('POST', '/memo/study/get_today_items', { is_finished: false, limit: 1000 }));
      var p3 = arWrapReq(mmRequest('POST', '/memo/study/query_study_records', { limit: 1000 }));
      var p4 = arWrapReq(mmRequest('POST', '/memo/study/get_study_progress', {}));
      return Promise.all([p1, p2, p3, p4]).then(function (res) {
        var a = res[0], b = res[1], c = res[2], d = res[3];
        if (!a.ok && !b.ok && !c.ok) throw (a.e && a.e.auth) ? a.e : (b.e && b.e.auth ? b.e : (c.e && c.e.auth ? c.e : (a.e || b.e || c.e)));
        var items = [], seen = {};
        function addItems(arr) {
          for (var i = 0; i < (arr || []).length; i++) {
            var it = arr[i];
            if (!it) continue;
            var k = arMmKey(it);
            if (seen[k]) continue;
            seen[k] = 1;
            items.push(it);
          }
        }
        if (a.ok && a.v && Array.isArray(a.v.today_items)) addItems(a.v.today_items);
        if (b.ok && b.v && Array.isArray(b.v.today_items)) addItems(b.v.today_items);
        var recs = c.ok && c.v && Array.isArray(c.v.records) ? c.v.records : [];
        var progress = d.ok && d.v && d.v.progress ? d.v.progress : null;
        var data = {
          dayKey: dayKey, todayItems: items, records: recs, progress: progress,
          fetchedAt: Date.now(), source: 'api',
          todayItemsError: (a.ok || b.ok) ? '' : String((a.e && a.e.message) || a.e || b.e || ''),
          recordsError: c.ok ? '' : String((c.e && c.e.message) || c.e || '')
        };
        return arCachePut(ck, data).then(function () { return arClone(data); });
      });
    });
  }
  // 只取当天归一化后的词表(命中按天缓存)。
  function arMmTodayWords(force) {
    var dayKey = todayKey();
    return arMmGetDay(dayKey, force).then(function (day) {
      var words = arMmNormalizeToday(day, dayKey);
      return { dayKey: dayKey, day: day, words: words, counts: arMmCounts(words) };
    });
  }

  /* ---------------- 词典 / 词汇适配 ---------------- */
  function arPosOfLine(line) {
    var s = String(line || '').trim();
    var m = /^[\(\[【]?([A-Za-z][A-Za-z.()\[\]\/]{0,14}\.)\s+/.exec(s);
    if (m) return posKeyOf(m[1]) || '';
    return posKeyOf(s);
  }
  function arStripPos(line) {
    return String(line || '').trim()
      .replace(/^[\(\[【]?[A-Za-z][A-Za-z.()\[\]\/]{0,14}\.\s+/, '')
      .trim();
  }
  // 把 dict.json 的释义拆成多义项、多词性;词性统一成 n. / v. / a. 这类标签。
  function arParseSenses(head) {
    var out = [];
    var lines = posLines(lookup(head)[1] || '');
    if (!lines.length) {
      var ov = ovLines(head);
      for (var k = 0; k < ov.length; k++) lines.push({ text: ov[k].text, pos: ov[k].pos });
    }
    for (var i = 0; i < lines.length; i++) {
      var line = String(lines[i].text || '').trim();
      if (!line) continue;
      var key = lines[i].pos || arPosOfLine(line);
      var txt = arStripPos(line);
      if (!txt) txt = line;
      out.push({ pos: AR_POS_LABEL[key] || (key ? key + '.' : ''), posKey: key || '', text: txt, index: out.length });
    }
    return out;
  }
  function arConfidenceLabel(c) {
    if (c === 'confirmed') return '已确认';
    if (c === 'inferred') return '推断';
    return '候选释义';
  }
  function arLearnedSense(head, senses, rec, ctxSentence) {
    var pick = senses && senses.length ? senses[0] : null;
    // 有上下文句子时,按句内词性挑一个常见义项作候选(仍标 unknown,不假装知道用户学的义项)。
    if (!rec && pick && ctxSentence && senses.length > 1) {
      var reSave0 = WORD_RE.lastIndex;
      try {
        var gp = guessPos(String(ctxSentence), head);
        if (gp) {
          for (var si = 0; si < senses.length; si++) {
            var pk = senses[si].posKey || '';
            if ((gp === 'v' && (pk === 'v' || pk === 'vt' || pk === 'vi')) ||
                (gp === 'a' && (pk === 'a' || pk === 'adj')) ||
                (gp === 'adv' && (pk === 'adv' || pk === 'ad')) ||
                (gp === 'n' && pk === 'n')) { pick = senses[si]; break; }
          }
        }
      } catch (e) { /* 保持第一条 */ }
      WORD_RE.lastIndex = reSave0;
    }
    if (rec && rec.learnedSense && typeof rec.learnedSense === 'object' && rec.learnedSense.text) {
      var ls = rec.learnedSense;
      return {
        pos: String(ls.pos || ''), text: String(ls.text || ''),
        senseIndex: ls.senseIndex === undefined ? 0 : (+ls.senseIndex || 0),
        confidence: ls.confidence === 'confirmed' ? 'confirmed' : 'inferred',
        evidence: String(ls.evidence || '本地词卡记录')
      };
    }
    if (!pick) {
      return { pos: '', text: '', senseIndex: 0, confidence: 'unknown', evidence: '词典未收录，无法给出候选释义' };
    }
    var conf = 'unknown', evidence = '墨墨 API 不提供义项；取词典常见义项作为候选';
    // 本地笔记/语境里出现某个义项的中文关键词时,保守标为 inferred。
    if (rec) {
      var evidenceText = String(rec.note || '') + ' ' + (Array.isArray(rec.contexts) ? rec.contexts.join(' ') : '');
      if (evidenceText.trim()) {
        for (var i = 0; i < senses.length; i++) {
          var key = String(senses[i].text || '').split(/[，,；;、]/)[0].trim();
          if (key && key.length >= 2 && evidenceText.indexOf(key) >= 0) {
            pick = senses[i];
            conf = 'inferred';
            evidence = '本地笔记/语境里出现过该义项，仅作推断';
            break;
          }
        }
      }
    }
    return {
      pos: pick.pos || '', text: pick.text || '', senseIndex: pick.index || 0,
      confidence: conf, evidence: evidence
    };
  }
  // 熟悉度权重表(保守优先):输入 API 字段 + 本地 S.words 记录。
  function arFamiliarity(raw, localRec, dayKey) {
    raw = raw || {};
    var today = dayKey || todayKey();
    var tags = arNormTags(raw.tags);
    var lr = (raw.lastResponse === undefined || raw.lastResponse === '') ? '' : String(raw.lastResponse);
    var sc = Math.max(0, +raw.studyCount || 0);
    var isNew = raw.isNew === true || raw.source === 'today_new';
    // 「今天学过」只认明确信号:新学标记或本地换算出来的今天学习日期。
    var studiedToday = isNew || (!!raw.lastStudyDate && raw.lastStudyDate === today);
    var sticking = tags.indexOf('STICKING') >= 0;
    var wellFamiliar = tags.indexOf('WELL_FAMILIAR') >= 0;
    var rec = localRec || null;
    var st = rec ? (+rec.st || 0) : 0;
    var hasLocal = !!rec;
    var level = 'unlearned', reason = '墨墨与本地都无学习记录';
    if (rec && st === WELLKNOWN) { level = 'mastered'; reason = '本地已标记掌握'; }
    else if (wellFamiliar) { level = 'mastered'; reason = 'tags 含 WELL_FAMILIAR'; }
    else if (lr === 'FAMILIAR' && sc >= 3 && !sticking) { level = 'mastered'; reason = 'last_response=FAMILIAR 且 study_count≥3 且非 STICKING'; }
    else if (sc >= 2 && (lr === 'FAMILIAR' || lr === 'VAGUE')) { level = 'reviewing'; reason = 'study_count=' + sc + ' 且 last_response=' + lr; }
    else if (hasLocal && !(+rec.no) && (+rec.pass || 0) > 0) { level = 'reviewing'; reason = '本地在复习循环中(pass>0)'; }
    else if (studiedToday && (isNew || !lr || lr === 'STUDY_RESPONSE_UNSPECIFIED')) {
      level = 'learning'; reason = isNew ? '今天新学' : '今天学过且反馈未知';
    }
    else if (hasLocal && (+rec.chk || 0) > 0) { level = 'learning'; reason = '本地查过词但未毕业'; }
    else if (hasLocal && (+rec.n || 0) > 0 && !(+rec.no)) { level = 'learning'; reason = '本地词库有记录'; }
    else if (sc >= 1 && lr === 'STUDY_RESPONSE_UNSPECIFIED') { level = 'learning'; reason = '学习次数≥1 但反馈未知，保守按学习中'; }
    else if (sc >= 1) { level = 'learning'; reason = '有学习记录但信号不足，保守按学习中'; }
    // 冲突时取更保守(更高)权重,且当天刚学过不得视为已掌握。
    function raise(lv, why) {
      var order = { unlearned: 3, learning: 2, reviewing: 1, mastered: 0 };
      if (order[lv] > order[level]) { level = lv; reason = why; }
    }
    if (sticking) raise('learning', 'tags 含 STICKING，顽固词按学习中');
    if (lr === 'FORGET') raise('learning', 'last_response=FORGET，按学习中');
    if (lr === 'VAGUE' && level === 'mastered') raise('reviewing', 'last_response=VAGUE，不得判为已掌握');
    if (studiedToday && level === 'mastered') raise('reviewing', '当天刚学过，不得直接视为已掌握');
    if (isNew) raise('learning', '当天新学，按学习中');
    if (rec && (+rec.no) && level === 'mastered') raise('learning', '本地标记「不会」，不得判为已掌握');
    if (rec && st === IGNORED && level === 'unlearned') raise('mastered', '本地已忽略');
    return { level: level, weight: AR_WEIGHT[level], reason: reason };
  }
  function arWeightTable() {
    return {
      weights: arClone(AR_WEIGHT), decay: AR_DECAY.slice(),
      density: arClone(AR_DENSITY), length: arClone(AR_LEN),
      special: arClone(AR_SPECIAL_W)
    };
  }
  // 特殊词汇分类:proper / abbr / phrase / term / null。AI 标注只作建议,软件规则兜底。
  function arClassifySpecial(word, head, opts) {
    opts = opts || {};
    var w = String(word || '').trim();
    var h = String(head || headOf(w) || '').toLowerCase();
    var hint = opts.hint || '';
    if (!w) return null;
    if (/\s/.test(w)) return 'phrase';
    if (/^[A-Z]{2,}$/.test(w) && AR_ABBR[w.toLowerCase()]) return 'abbr';
    if (/^[A-Z][a-z]+\.$/.test(w)) return 'abbr';
    if (AR_ABBR[w.toLowerCase()] && w.length <= 4 && /^[A-Z]/.test(w)) return 'abbr';
    if (/^(mr|mrs|ms|dr|prof|st|jr|sr|etc|vs)\.?$/i.test(w)) return 'abbr';
    if (isProper(h)) return 'proper';
    if (/^[A-Z][a-z]+$/.test(w) && opts.allowProper !== false) return 'proper';
    if (hint === 'proper' && /^[A-Z]/.test(w)) return 'proper';
    if (hint === 'abbr' && w.length <= 6 && /^[A-Za-z.]+$/.test(w)) return 'abbr';
    if (hint === 'phrase' && /\s/.test(w)) return 'phrase';
    if (hint === 'term' && dictEntry(h)) return 'term';
    if (/(?:ology|itis|osis|ectomy|pathy|metry|scopy|plasty)$/.test(h)) return 'term';
    return null;
  }
  function arBuildWord(raw, opts) {
    opts = opts || {};
    var word = String(raw.word || raw.voc_spelling || '').trim();
    if (!word) return null;
    var head = headOf(word) || word.toLowerCase();
    var entry = dictEntry(head);
    var rec = S.words ? S.words[head] : null;
    var senses = arParseSenses(head);
    var dictMissing = !entry && !senses.length;
    var phonetic = entry ? cleanPhon(entry[0] || '') : '';
    if (!phonetic) {
      var ov = dictOverride(head);
      if (ov && ov.phon) phonetic = cleanPhon(ov.phon);
    }
    var rank = entry ? (+entry[2] || 0) : 0;
    var examTags = entry && entry[3] ? String(entry[3]).split(/\s+/).filter(Boolean) : [];
    var special = arClassifySpecial(word, head, { hint: (opts.aiSpecial && opts.aiSpecial[head]) || raw.aiSpecial || '' });
    var fam = arFamiliarity(raw, rec, opts.dayKey);
    var learned = arLearnedSense(head, senses, rec);
    return {
      word: word,
      head: head,
      vocId: raw.vocId || '',
      source: raw.source || 'local',
      isNew: !!raw.isNew,
      isFinished: !!raw.isFinished,
      due: !!raw.due,
      order: raw.order === undefined ? 0 : (+raw.order || 0),
      firstResponse: raw.firstResponse || '',
      lastResponse: raw.lastResponse || '',
      studyCount: +raw.studyCount || 0,
      tags: arNormTags(raw.tags),
      addDate: raw.addDate || '',
      firstStudyDate: raw.firstStudyDate || '',
      lastStudyDate: raw.lastStudyDate || '',
      nextStudyDate: raw.nextStudyDate || '',
      phonetic: phonetic,
      rank: rank,
      examTags: examTags,
      senses: senses,
      learnedSense: learned,
      familiarity: fam,
      special: special,
      dictMissing: dictMissing
    };
  }
  function arBuildWords(rawList, dayKey) {
    var out = [], seen = {};
    for (var i = 0; i < (rawList || []).length; i++) {
      var w = arBuildWord(rawList[i], { dayKey: dayKey });
      if (!w || seen[w.head]) continue;
      seen[w.head] = 1;
      out.push(w);
    }
    return out;
  }
  // 本地生词本兜底(墨墨今日无记录时可选)。
  function arLocalWords(limit) {
    var rows = activeWords().filter(function (x) {
      var st = +x[1].st || 0;
      return st !== IGNORED && st !== WELLKNOWN;
    });
    rows.sort(function (a, b) {
      var da = parseDay(a[1].due, new Date(0)).getTime(), db = parseDay(b[1].due, new Date(0)).getTime();
      if (da !== db) return da - db;
      return (+b[1].n || 0) - (+a[1].n || 0);
    });
    var out = [], max = Math.max(1, +limit || 30);
    for (var i = 0; i < rows.length && out.length < max; i++) {
      out.push({ word: rows[i][0], source: 'local', isNew: false, isFinished: true,
        order: i + 1, lastResponse: '', studyCount: +rows[i][1].n || 1, tags: [] });
    }
    return out;
  }
  /* ---------------- 选词与自动分组 ---------------- */
  // 选词状态存在 AR.sel:{ picked:{head:1}, seq:[按选中顺序], count, touched, dayKey, useLocal }。
  function arSelEnsure() {
    var words = AR.words || [];
    var valid = {};
    for (var i = 0; i < words.length; i++) valid[words[i].head] = 1;
    if (!AR.sel) AR.sel = { picked: {}, seq: [], count: 0, touched: false, dayKey: AR.dayKey || '', useLocal: !!AR.useLocal };
    var sel = AR.sel;
    var seq = [];
    for (var j = 0; j < (sel.seq || []).length; j++) {
      var h = sel.seq[j];
      if (valid[h] && sel.picked && sel.picked[h] && seq.indexOf(h) < 0) seq.push(h);
    }
    sel.seq = seq;
    if (sel.seq.length > AR_MAX_WORDS) {
      while (sel.seq.length > AR_MAX_WORDS) delete sel.picked[sel.seq.pop()];
    }
    var picked = {};
    for (var k = 0; k < sel.seq.length; k++) picked[sel.seq[k]] = 1;
    sel.picked = picked;
    if (sel.dayKey !== (AR.dayKey || '') || sel.useLocal !== !!AR.useLocal) {
      sel.dayKey = AR.dayKey || '';
      sel.useLocal = !!AR.useLocal;
      sel.touched = false;
      sel.picked = {};
      sel.seq = [];
    }
    if (!sel.seq.length && !sel.touched && words.length) {
      // 默认选中今天的学习词,最多 AR_MAX_WORDS(4 篇 × 24 词);超出时只取排在前面的词。
      var cap = Math.min(words.length, AR_MAX_WORDS);
      for (var m = 0; m < cap; m++) { sel.picked[words[m].head] = 1; sel.seq.push(words[m].head); }
    }
    sel.count = sel.seq.length;
    return sel;
  }
  function arSelectedWords() {
    var sel = arSelEnsure();
    var out = [], words = AR.words || [];
    for (var i = 0; i < words.length; i++) {
      if (sel.picked[words[i].head]) out.push(words[i]);
    }
    return out;
  }
  function arSelApplyCount(n) {
    var words = AR.words || [];
    var sel = arSelEnsure();
    n = clamp(Math.round(+n || 0), 0, Math.min(words.length, AR_MAX_WORDS));
    while (sel.seq.length > n) {
      var h = sel.seq.pop();
      delete sel.picked[h];
    }
    if (sel.seq.length < n) {
      for (var i = 0; i < words.length && sel.seq.length < n; i++) {
        var hh = words[i].head;
        if (!sel.picked[hh]) { sel.picked[hh] = 1; sel.seq.push(hh); }
      }
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelAll() {
    var words = AR.words || [];
    var sel = arSelEnsure();
    var cap = Math.min(words.length, AR_MAX_WORDS);
    sel.picked = {}; sel.seq = [];
    for (var i = 0; i < cap; i++) {
      sel.picked[words[i].head] = 1;
      sel.seq.push(words[i].head);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelNone() {
    var sel = arSelEnsure();
    sel.picked = {}; sel.seq = []; sel.count = 0; sel.touched = true;
    return sel;
  }
  function arSelToggle(head) {
    var sel = arSelEnsure();
    if (!head) return sel;
    if (sel.picked[head]) {
      delete sel.picked[head];
      var idx = sel.seq.indexOf(head);
      if (idx >= 0) sel.seq.splice(idx, 1);
    } else if (sel.seq.length < AR_MAX_WORDS) {
      sel.picked[head] = 1;
      sel.seq.push(head);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    return sel;
  }
  function arSelRandom(n) {
    var words = (AR.words || []).slice();
    var sel = arSelEnsure();
    if (!words.length) return sel;
    if (n === undefined || n === null || !isFinite(+n)) {
      n = sel.seq.length || Math.min(words.length, AR_SELECT_DEFAULT);
    }
    n = clamp(Math.round(+n), 1, Math.min(words.length, AR_MAX_WORDS));
    for (var i = words.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = words[i]; words[i] = words[j]; words[j] = t;
    }
    var picked = {}, seq = [];
    for (var k = 0; k < n; k++) {
      picked[words[k].head] = 1;
      seq.push(words[k].head);
    }
    sel.picked = picked; sel.seq = seq; sel.count = seq.length; sel.touched = true;
    return sel;
  }
  // 固定分组:按选择顺序每 AR_GROUP_MAX 词一篇,最多 AR_MAX_GROUPS 篇(AR_MAX_WORDS 词)。
  function arGroupSplit(targets) {
    var list = (targets || []).slice(0, AR_MAX_WORDS);
    var groups = [];
    for (var i = 0; i < list.length; i += AR_GROUP_MAX) {
      groups.push(list.slice(i, i + AR_GROUP_MAX));
    }
    return groups;
  }
  function arGroupsFor(targets) {
    return arGroupSplit(targets);
  }
  // 分析失败时的本地兜底:保留可用信息,让后续分组与生成继续。
  function arFallbackAnalysis(words) {
    var ws = [];
    for (var i = 0; i < (words || []).length && i < 24; i++) ws.push(words[i].word);
    return {
      groups: ws.length ? [{ theme: '当日复习词', words: ws, note: '' }] : [],
      typeCandidates: [
        { type: 'story', score: 70, reason: '自动兜底推荐' },
        { type: 'science', score: 55, reason: '自动兜底推荐' }
      ],
      recommended: {
        type: 'story', topic: '日常与成长', titleDirection: '', narrative: '',
        length: arRecommendLen((words || []).length), difficulty: 'moderate',
        strategy: 'balanced', targetCount: clamp((words || []).length, 1, 40)
      },
      hardWords: [],
      reason: 'AI 分析输出异常，已使用本地默认分析'
    };
  }
  function arAnalysisForTargets(analysis, targets) {
    analysis = analysis || {};
    var heads = {}, words = {};
    for (var i = 0; i < (targets || []).length; i++) {
      heads[targets[i].head] = 1;
      words[String(targets[i].word || '').toLowerCase()] = 1;
    }
    function inGroup(w) {
      var lw = String(w || '').toLowerCase();
      return !!(words[lw] || heads[headOf(lw) || lw]);
    }
    var out = arClone(analysis);
    out.groups = (analysis.groups || []).map(function (g) {
      return { theme: g.theme, words: (g.words || []).filter(inGroup), note: g.note || '' };
    }).filter(function (g) { return g.words.length; });
    out.hardWords = (analysis.hardWords || []).filter(function (h) { return inGroup(h.word); });
    out.recommended = arClone(analysis.recommended || {});
    out.recommended.targetCount = clamp((targets || []).length, 1, 40);
    return out;
  }
  /* ---------------- 规则引擎:分词、权重、加权生词率 ---------------- */
  function arParaText(article) {
    if (!article) return '';
    if (typeof article === 'string') return article;
    if (Array.isArray(article.paragraphs)) return article.paragraphs.join('\n\n');
    if (Array.isArray(article.paras)) return article.paras.join('\n\n');
    if (Array.isArray(article.p)) return article.p.join('\n\n');
    return String(article.text || '');
  }
  function arParas(article) {
    if (!article) return [];
    if (Array.isArray(article.paragraphs)) return article.paragraphs.slice();
    if (Array.isArray(article.paras)) return article.paras.slice();
    if (Array.isArray(article.p)) return article.p.slice();
    if (typeof article === 'string') {
      return article.split(/\n\s*\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    return [];
  }
  function arArticleTitle(article) {
    return String((article && article.title) || '').trim();
  }
  // 粗切句:按 .?! 后跟空白切;缩写不拆。返回 {start,end,text}。
  function arSentences(text) {
    var t = String(text || ''), out = [], start = 0, m;
    var re = /([.!?]+["'”’)\]]?)\s+/g;
    while ((m = re.exec(t))) {
      var end = m.index + m[1].length;
      var before = t.slice(Math.max(0, m.index - 12), m.index + 1);
      if (ABBR_RE.test(before) || /[A-Z]\.$/.test(before)) continue;
      var piece = t.slice(start, end).trim();
      if (piece) out.push({ start: start, end: end, text: piece });
      start = re.lastIndex;
    }
    if (start < t.length) {
      var tail = t.slice(start).trim();
      if (tail) out.push({ start: start, end: t.length, text: tail });
    }
    return out;
  }
  function arSentenceOf(sents, offset) {
    for (var i = 0; i < sents.length; i++) if (offset < sents[i].end) return sents[i].text;
    return sents.length ? sents[sents.length - 1].text : '';
  }
  function arPlainToken(tok) {
    var lw = normWord(tok);
    return own(CONTRACT, lw) || lw;
  }
  function arHeadOfToken(tok) {
    var plain = arPlainToken(tok);
    return headOf(plain) || plain;
  }
  // 非目标词的本地熟悉度。返回 { weight, extra }:extra 是「额外陌生负担」用的权重。
  // 用户明确标了掌握 → 0.2(额外负担 0);词典里已会的常用词 → 0(不是生词);
  // 本地有学习记录 → 按表中档位;完全没见过 → 1.0。
  function arLocalWeight(head, surface) {
    var rec = S.words ? S.words[head] : null;
    if (rec) {
      var st = +rec.st || 0;
      if (st === WELLKNOWN || st === IGNORED) return { weight: AR_WEIGHT.mastered, extra: 0, known: true };
      if (+rec.no) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      if ((+rec.pass || 0) > 0) return { weight: AR_WEIGHT.reviewing, extra: AR_WEIGHT.reviewing, known: false };
      if ((+rec.chk || 0) > 0) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      if ((+rec.n || 0) > 0) return { weight: AR_WEIGHT.learning, extra: AR_WEIGHT.learning, known: false };
      return { weight: AR_WEIGHT.unlearned, extra: AR_WEIGHT.unlearned, known: false };
    }
    // 本地没有记录:词典里已经会的词不算生词(否则功能词会把生词率顶满)。
    var plain = arPlainToken(surface || head);
    if (isKnown(plain)) return { weight: 0, extra: 0, known: true };
    return { weight: AR_WEIGHT.unlearned, extra: AR_WEIGHT.unlearned, known: false };
  }
  function arDecay(n) {
    if (n <= 1) return AR_DECAY[0];
    if (n === 2) return AR_DECAY[1];
    return AR_DECAY[2];
  }
  function arSpecialOfHead(head, word, specialMap) {
    if (specialMap && specialMap[head]) return specialMap[head];
    if (isProper(head)) return 'proper';
    var raw = String(word || '');
    var low = raw.toLowerCase();
    if (AR_ABBR[low] && /^[A-Z]/.test(raw)) return 'abbr';
    if (/^(mr|mrs|ms|dr|prof|st|jr|sr)\.$/i.test(raw)) return 'abbr';
    return null;
  }
  // 加权生词率(3.4 公式)。targets 可传 NormalizedWord 数组或 {word/head} 数组。
  function arWeightedRate(article, targets, opts) {
    opts = opts || {};
    var text = arParaText(article);
    var toks = text.match(WORD_RE) || [];
    var totalWords = toks.length;
    var targetMap = {}, targetHeads = {}, targetList = (targets || []);
    for (var ti = 0; ti < targetList.length; ti++) {
      var tw = targetList[ti];
      if (!tw) continue;
      var th = tw.head || headOf(String(tw.word || tw).toLowerCase());
      if (!th) continue;
      targetMap[th] = tw;
      targetHeads[th] = 1;
    }
    var specialMap = opts.special || {};
    var names = {};
    try { names = findNames(text) || {}; } catch (e) { names = {}; }
    // 姓氏/专名补充判定:findNames 只认「只出现一次且句中大写」的词,
    // 反复出现的姓氏(Smith)也要按专名算,否则重复出现会顶满生词预算。
    // 判据:大写开头 + 词典没有收录(或词典释义带专名标记)。
    var properHeads = {};
    (text.match(WORD_RE) || []).forEach(function (tok) {
      var lw = normWord(tok);
      if (names[lw]) { properHeads[headOf(lw) || lw] = 1; return; }
      if (!/^[A-Z][a-z]{2,}$/.test(tok)) return;
      var h = headOf(lw);
      if (!h) return;
      if (isProper(h)) { properHeads[h] = 1; return; }
      // 词典收录的普通词(即使首字母大写)不当专名。
      if (dictEntry(h)) return;
      properHeads[h] = 1;
    });
    var seen = {}, burden = 0, extra = 0, unknownWords = [];
    var paras = arParas(article);
    var paraStarts = [];
    if (paras.length > 1) {
      // 粗定位每个词元所在段落,用于给不认识的词排序/提示(可选)。
      var p0 = 0;
      for (var pi = 0; pi < paras.length; pi++) {
        var wt = (paras[pi].match(WORD_RE) || []).length;
        paraStarts.push({ start: p0, end: p0 + wt });
        p0 += wt;
      }
    }
    for (var i = 0; i < toks.length; i++) {
      var raw = toks[i];
      var lw = normWord(raw);
      var plain = arPlainToken(raw);
      var head = headOf(plain) || plain;
      if (!head) continue;
      seen[head] = (seen[head] || 0) + 1;
      var nth = seen[head];
      var isTarget = !!targetHeads[head];
      var special = null, base = 0, extraBase = 0, mastered = false;
      if (isTarget) {
        var tw2 = targetMap[head];
        var fam = tw2.familiarity || null;
        base = fam && fam.weight !== undefined ? +fam.weight : AR_WEIGHT.unlearned;
        extraBase = base;
        special = tw2.special || arSpecialOfHead(head, raw, specialMap);
        mastered = base <= AR_WEIGHT.mastered;
      } else {
        var lw2 = arLocalWeight(head, raw);
        base = lw2.weight;
        extraBase = lw2.extra;
        special = arSpecialOfHead(head, raw, specialMap);
        mastered = !!lw2.known;
        if (!mastered && (names[lw] || properHeads[head])) special = 'proper';
      }
      var w = 0, ew = 0;
      if (special === 'proper') {
        // 专名只计第一次,权重 0.5,之后 ×0。
        w = nth === 1 ? AR_SPECIAL_W.proper : 0;
        ew = w;
      } else if (special === 'phrase') {
        // 固定表达整体按 0.5 计一次,不拆分重复计(此处按词元计一次)。
        w = nth === 1 ? AR_SPECIAL_W.phrase : 0;
        ew = w;
      } else if (special === 'abbr') {
        w = AR_SPECIAL_W.abbr * arDecay(nth);
        ew = w;
      } else {
        // term 按普通词权重;普通词按熟悉度 × 重复递减。
        w = base * arDecay(nth);
        ew = extraBase * arDecay(nth);
      }
      burden += w;
      if (!isTarget && !mastered) {
        // 额外陌生负担:非目标词且非已掌握,已掌握按 0。
        extra += ew;
        if (nth === 1 && unknownWords.length < 40) {
          unknownWords.push({ word: raw, head: head, weight: extraBase, special: special });
        }
      }
    }
    var wr = totalWords ? burden / totalWords * 100 : 0;
    var er = totalWords ? extra / totalWords * 100 : 0;
    return {
      totalWords: totalWords,
      paras: paras.length,
      weightedBurden: burden,
      weightedRate: wr,
      extraBurden: extra,
      extraUnknownRate: er,
      unknownWords: unknownWords,
      occurrences: seen
    };
  }
  function arDensityBand(rate, densityKey) {
    var d = AR_DENSITY[densityKey] || AR_DENSITY.standard;
    var over = rate > d.max + 0.0001;
    return { key: densityKey || 'standard', label: d.label, min: d.min, max: d.max, over: over };
  }
  // 目标词覆盖:用 headOf 识别词形变化;记录出现次数、段落、句子、词形。
  function arContextSense(head, sentence) {
    var senses = arParseSenses(head);
    if (!senses.length) return '';
    if (sentence) {
      var reSave1 = WORD_RE.lastIndex;
      try {
        var gp = guessPos(String(sentence), head);
        if (gp) {
          for (var i = 0; i < senses.length; i++) {
            var pk = senses[i].posKey || '';
            if ((gp === 'v' && (pk === 'v' || pk === 'vt' || pk === 'vi')) ||
                (gp === 'a' && (pk === 'a' || pk === 'adj')) ||
                (gp === 'adv' && (pk === 'adv' || pk === 'ad')) ||
                (gp === 'n' && pk === 'n')) { WORD_RE.lastIndex = reSave1; return senses[i].text; }
          }
        }
      } catch (e) { /* fallback */ }
      WORD_RE.lastIndex = reSave1;
    }
    return senses[0].text || '';
  }
  function arCoverage(article, targets, opts) {
    opts = opts || {};
    var paras = arParas(article);
    var targetList = targets || [];
    var byHead = {}, details = [];
    for (var ti = 0; ti < targetList.length; ti++) {
      var tw = targetList[ti];
      if (!tw) continue;
      var word = String(tw.word || tw).trim();
      var head = tw.head || headOf(word.toLowerCase()) || word.toLowerCase();
      var detail = {
        word: word, head: head,
        learnedSense: tw.learnedSense ? arClone(tw.learnedSense) : null,
        familiarity: tw.familiarity ? arClone(tw.familiarity) : null,
        used: false, forms: [], occurrences: [], unusedReason: ''
      };
      details.push(detail);
      if (!byHead[head]) byHead[head] = [];
      byHead[head].push(detail);
    }
    var usedHeads = {};
    for (var p = 0; p < paras.length; p++) {
      var text = paras[p];
      var sents = arSentences(text);
      WORD_RE.lastIndex = 0;
      var m;
      while ((m = WORD_RE.exec(text))) {
        var raw = m[0];
        var head2 = arHeadOfToken(raw);
        if (!byHead[head2]) continue;
        var sent = arSentenceOf(sents, m.index);
        var list = byHead[head2];
        for (var k = 0; k < list.length; k++) {
          var d = list[k];
          if (d.forms.indexOf(raw) < 0) d.forms.push(raw);
          if (d.occurrences.length < 40) {
            var occSense = arContextSense(head2, sent);
            d.occurrences.push({ para: p, sentence: sent, form: raw, offset: m.index, sense: occSense });
          }
          // 句内词性已知时,把候选学习释义也按该词性挑一条(仍保留 unknown 置信度)。
          if (!d.learnedSense || d.learnedSense.confidence === 'unknown') {
            var cand = arLearnedSense(head2, arParseSenses(head2), null, sent);
            if (cand && cand.text) d.learnedSense = cand;
          }
          d.used = true;
          usedHeads[head2] = (usedHeads[head2] || 0) + 1;
        }
      }
      WORD_RE.lastIndex = 0;
    }
    var usedCount = 0;
    for (var j = 0; j < details.length; j++) if (details[j].used) usedCount++;
    var total = details.length;
    return {
      details: details,
      usedCount: usedCount,
      total: total,
      coverage: total ? usedCount / total : 0,
      byHead: usedHeads
    };
  }
  function arRecommendLen(targetCount) {
    var n = +targetCount || 0;
    if (n <= 8) return 'short';
    if (n <= 12) return 'medium';
    return 'long';
  }
  function arLenRange(lenKey) {
    return AR_LEN[lenKey] || AR_LEN.short;
  }
  // 生词预算:档位目标率 × 计划词数,换算成额外陌生词槽位区间。
  function arBudget(params, targets, opts) {
    opts = opts || {};
    params = params || {};
    var densityKey = AR_DENSITY[params.density] ? params.density : 'standard';
    var d = AR_DENSITY[densityKey];
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((targets || []).length);
    var lr = AR_LEN[lenKey];
    var planWords = +params.expectedWords || Math.round((lr.min + lr.max) / 2);
    var targetList = targets || [];
    var targetBurden = 0;
    for (var i = 0; i < targetList.length; i++) {
      var fw = targetList[i] && targetList[i].familiarity && targetList[i].familiarity.weight;
      targetBurden += fw === undefined ? AR_WEIGHT.unlearned : +fw;
    }
    var minBurden = d.min / 100 * planWords;
    var maxBurden = d.max / 100 * planWords;
    var extraMin = Math.max(0, minBurden - targetBurden);
    var extraMax = Math.max(0, maxBurden - targetBurden);
    var minSlots = Math.floor(extraMin / AR_WEIGHT.unlearned);
    var maxSlots = Math.floor(extraMax / AR_WEIGHT.unlearned);
    if (maxSlots < minSlots) maxSlots = minSlots;
    return {
      density: densityKey, densityLabel: d.label,
      minRate: d.min, maxRate: d.max,
      length: lenKey, lengthLabel: lr.label,
      minWords: Math.round(lr.min * (1 - lr.tol)), maxWords: Math.round(lr.max * (1 + lr.tol)),
      planWords: planWords, targetBurden: targetBurden,
      minBurden: minBurden, maxBurden: maxBurden,
      extraMin: extraMin, extraMax: extraMax,
      newWordSlots: { min: minSlots, max: maxSlots },
      coverageTarget: (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced).coverage
    };
  }
  function arNormPara(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, ' ').trim();
  }
  function arJaccard(a, b) {
    var sa = {}, sb = {}, ca = 0, cb = 0, inter = 0;
    var wa = a.split(' ').filter(Boolean), wb = b.split(' ').filter(Boolean);
    for (var i = 0; i < wa.length; i++) { if (!sa[wa[i]]) { sa[wa[i]] = 1; ca++; } }
    for (var j = 0; j < wb.length; j++) { if (!sb[wb[j]]) { sb[wb[j]] = 1; cb++; } }
    for (var k in sa) if (sb[k]) inter++;
    var union = ca + cb - inter;
    return union ? inter / union : 0;
  }
  // 软件自动检查(第一轮,不调用 AI):空、长度、结构、目标词、重复段落、完整度、生词率、关联记录。
  function arCheckArticle(article, targets, params, opts) {
    opts = opts || {};
    params = params || {};
    var title = arArticleTitle(article);
    var paras = arParas(article);
    var text = paras.join(' ');
    var issues = [];
    function issue(type, msg, level) { issues.push({ type: type, msg: msg, level: level || 'warn' }); }
    if (!title) issue('empty_title', '标题为空', 'error');
    if (!paras.length || !text.trim()) issue('empty_body', '正文为空', 'error');
    var wordCount = wordsOf(text);
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((targets || []).length);
    var lr = AR_LEN[lenKey];
    var minW = Math.round(lr.min * (1 - lr.tol)), maxW = Math.round(lr.max * (1 + lr.tol));
    if (wordCount && (wordCount < minW || wordCount > maxW)) {
      issue('length', '词数 ' + wordCount + ' 不在' + lr.label + '范围（' + minW + '–' + maxW + '）', 'warn');
    }
    if (paras.length < 2 && wordCount > 120) issue('paras', '正文段落偏少（' + paras.length + ' 段）', 'warn');
    if (paras.length && !/[.!?]["'”’)\]]?$/.test(paras[paras.length - 1].trim())) {
      issue('truncated', '结尾似乎没有标点，可能被截断', 'warn');
    }
    var normed = paras.map(arNormPara);
    for (var i = 0; i < normed.length; i++) {
      if (!normed[i]) continue;
      for (var j = i + 1; j < normed.length; j++) {
        if (normed[i] === normed[j]) { issue('dup_para', '第 ' + (i + 1) + ' 段与第 ' + (j + 1) + ' 段重复', 'error'); break; }
        if (normed[i].length > 40 && arJaccard(normed[i], normed[j]) > 0.9) {
          issue('dup_para', '第 ' + (i + 1) + ' 段与第 ' + (j + 1) + ' 段高度相似', 'warn');
          break;
        }
      }
    }
    var cov = arCoverage(article, targets, opts);
    var wr = arWeightedRate(article, targets, opts);
    var density = arDensityBand(wr.weightedRate, params.density || (opts.density || 'standard'));
    if (density.over) {
      issue('density', '加权生词率 ' + arFmtPct(wr.weightedRate) + ' 超过' + density.label + '档上限 ' + density.max + '%', 'warn');
    }
    var coverageTarget = (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced).coverage;
    if (cov.total && cov.coverage < coverageTarget) {
      issue('coverage', '目标词覆盖率 ' + arFmtPct(cov.coverage * 100, 0) + ' 低于策略目标 ' + Math.round(coverageTarget * 100) + '%', 'warn');
    }
    // 关联记录:每个目标词要有 used 或 unusedReason。
    var detailOut = cov.details.map(function (d) {
      return {
        word: d.word, head: d.head, learnedSense: d.learnedSense, familiarity: d.familiarity,
        used: d.used, forms: d.forms, occurrences: d.occurrences,
        unusedReason: d.used ? '' : '未在文章中使用'
      };
    });
    var hardFail = issues.some(function (x) { return x.level === 'error'; });
    return {
      ok: !hardFail,
      hardFail: hardFail,
      issues: issues,
      title: title,
      paragraphs: paras,
      metrics: {
        wordCount: wordCount, paras: paras.length,
        weightedRate: wr.weightedRate, extraUnknownRate: wr.extraUnknownRate,
        weightedBurden: wr.weightedBurden, extraBurden: wr.extraBurden,
        density: density,
        coverage: cov.coverage, usedCount: cov.usedCount, totalTargets: cov.total,
        coverageTarget: coverageTarget,
        length: lenKey, lengthRange: [minW, maxW]
      },
      targetDetails: detailOut,
      unknownWords: wr.unknownWords
    };
  }
  /* ---------------- 生成记忆(genmem) ---------------- */
  function arMemoryList() {
    return idbAll('genmem').then(function (rows) {
      rows = (rows || []).filter(function (r) { return r && r.id && r.id !== 'longterm'; });
      rows.sort(function (a, b) { return (+b.createdAt || 0) - (+a.createdAt || 0); });
      return rows;
    }).catch(function () { return []; });
  }
  function arMemoryRead() {
    return idbAll('genmem').then(function (rows) {
      rows = rows || [];
      var recent = [], longterm = null;
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (!r || !r.id) continue;
        if (r.id === 'longterm') { longterm = r; continue; }
        recent.push(r);
      }
      recent.sort(function (a, b) { return (+b.createdAt || 0) - (+a.createdAt || 0); });
      var all = recent.length;
      var covered = longterm && +longterm.covered ? +longterm.covered : 0;
      var compressed = recent.slice(5, Math.max(5, covered));
      return {
        recent: recent.slice(0, 5),
        older: compressed,
        allCount: all,
        longterm: longterm ? { summary: String(longterm.summary || ''), updatedAt: +longterm.updatedAt || 0, covered: covered } : null
      };
    }).catch(function () { return { recent: [], older: [], allCount: 0, longterm: null }; });
  }
  function arMemoryBrief(mem) {
    if (!mem) return { recent: [], longterm: '', olderCount: 0 };
    var recent = (mem.recent || []).map(function (r) {
      return {
        title: r.title || '', type: r.type || '', topic: r.topic || '',
        style: r.style || '', narrative: r.narrative || '',
        summary: String(r.summary || '').slice(0, 200),
        usedTargets: (r.usedTargets || []).slice(0, 12),
        unusedTargets: (r.unusedTargets || []).slice(0, 8),
        strategy: r.strategy || '', difficulty: r.difficulty || ''
      };
    });
    return {
      recent: recent,
      longterm: mem.longterm ? String(mem.longterm.summary || '').slice(0, 800) : '',
      olderCount: Math.max(0, (+mem.allCount || 0) - 5)
    };
  }
  function arMemoryAdd(rec) {
    var item = arClone(rec);
    item.id = item.id || ('mem-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36));
    item.createdAt = item.createdAt || Date.now();
    return idbPut('genmem', item).catch(function () {}).then(function () {
      return arMemoryMaybeCompress();
    }).then(function () { return item; });
  }
  // 每新增 5 条或长期摘要过长时压缩一次;失败保留旧摘要,不阻塞主流程。
  function arMemoryMaybeCompress() {
    return arMemoryRead().then(function (mem) {
      var uncovered = mem.recent.slice(0, 5).filter(function (r) { return !mem.longterm || (+r.createdAt || 0) > (+mem.longterm.updatedAt || 0); });
      var old = mem.longterm;
      var oldLen = old ? String(old.summary || '').length : 0;
      if (mem.allCount < 5) return null;
      var covered = old ? +old.covered || 0 : 0;
      var should = (mem.allCount - covered >= 5) || oldLen > 1200;
      if (!should) return null;
      var batch = mem.older.slice(0, 10);
      if (!batch.length) return null;
      if (!aiKey() || !(window.Android || typeof window.Android.aiChat === 'function' || typeof window.Android.aiChatUrl === 'function' || typeof window.__aiMock === 'function')) {
        return arMemoryRuleCompress(old, batch, mem.allCount);
      }
      return arAiCompress(old ? old.summary : '', batch, {}).then(function (out) {
        if (!out || !out.summary) return arMemoryRuleCompress(old, batch, mem.allCount);
        return arMemorySaveLongterm(out.summary, mem.allCount);
      }).catch(function () {
        return arMemoryRuleCompress(old, batch, mem.allCount);
      });
    }).catch(function () { return null; });
  }
  function arMemoryRuleCompress(old, batch, covered) {
    var types = {}, topics = [];
    for (var i = 0; i < batch.length; i++) {
      var b = batch[i];
      if (b.type) types[b.type] = (types[b.type] || 0) + 1;
      if (b.topic && topics.length < 6) topics.push(b.topic);
    }
    var ts = Object.keys(types).map(function (k) { return k + '×' + types[k]; }).join('、');
    var s = (old ? String(old.summary || '') + '；' : '') + '近期生成类型：' + (ts || '未记录')
      + '；主题包括：' + (topics.join('、') || '未记录') + '。';
    if (s.length > 400) s = s.slice(s.length - 400);
    return arMemorySaveLongterm(s, covered);
  }
  function arMemorySaveLongterm(summary, covered) {
    var rec = { id: 'longterm', summary: String(summary || '').slice(0, 1200), updatedAt: Date.now(), covered: +covered || 0 };
    return idbPut('genmem', rec).catch(function () {}).then(function () { return rec; });
  }

  /* ---------------- AI 任务层 ---------------- */
  function arWordBrief(w) {
    return {
      word: w.word, head: w.head, source: w.source,
      phonetic: w.phonetic, rank: w.rank, examTags: w.examTags,
      senses: (w.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
      learnedSense: w.learnedSense ? {
        pos: w.learnedSense.pos, text: w.learnedSense.text,
        confidence: w.learnedSense.confidence, evidence: w.learnedSense.evidence
      } : null,
      familiarity: w.familiarity, special: w.special, dictMissing: !!w.dictMissing,
      lastResponse: w.lastResponse, studyCount: w.studyCount, tags: w.tags
    };
  }
  function arTargetBrief(t) {
    return {
      word: t.word, head: t.head,
      senses: (t.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
      learnedSense: t.learnedSense,
      familiarity: t.familiarity,
      special: t.special
    };
  }
  function arParamsBrief(p) {
    p = p || {};
    return {
      strategy: p.strategy || 'balanced',
      strategyLabel: (AR_STRATEGIES[p.strategy] || AR_STRATEGIES.balanced).label,
      strategyRule: (AR_STRATEGIES[p.strategy] || AR_STRATEGIES.balanced).rule,
      type: p.type || 'auto',
      typeLabel: AR_TYPES[p.type] || '自动推荐',
      topic: p.topic || '',
      length: p.length || 'auto',
      lengthLabel: p.length && p.length !== 'auto' && AR_LEN[p.length] ? AR_LEN[p.length].label : '自动',
      difficulty: p.difficulty || 'moderate',
      difficultyLabel: AR_DIFFICULTY[p.difficulty] || '适中',
      density: p.density || 'standard',
      densityLabel: (AR_DENSITY[p.density] || AR_DENSITY.standard).label,
      mark: +p.mark === 0 ? 0 : 1
    };
  }
  // 统一 AI 调用包装:记日志(不记 Key/Token)、取消检查、调用计数、可选缓存。
  function arAiCallJson(messages, opts) {
    opts = opts || {};
    var runId = opts.runId === undefined ? AR.runId : opts.runId;
    if (AR.cancelled && runId === AR.runId) {
      var ce = new Error('已取消');
      ce.abort = true;
      return Promise.reject(ce);
    }
    var t0 = Date.now();
    AR.calls++;
    return aiCallJson(messages, {
      temperature: opts.temperature, max_tokens: opts.max_tokens,
      timeout: opts.timeout || 180000, retries: opts.retries === undefined ? 1 : opts.retries,
      signal: opts.signal, json: true, model: opts.model || aiModel(),
      baseUrl: opts.baseUrl || aiBaseUrl(), reasoning_effort: opts.reasoning_effort,
      onAttempt: opts.onAttempt
    }).then(function (res) {
      AR.logs.push({
        task: opts.task || 'ai', model: opts.model || aiModel(), ok: true,
        durationMs: Date.now() - t0, usage: res.usage || null, at: Date.now()
      });
      if (AR.logs.length > 50) AR.logs.shift();
      return res;
    }).catch(function (err) {
      AR.logs.push({
        task: opts.task || 'ai', model: opts.model || aiModel(), ok: false,
        durationMs: Date.now() - t0, error: String((err && err.message) || err).slice(0, 160), at: Date.now()
      });
      if (AR.logs.length > 50) AR.logs.shift();
      // 非 JSON 输出时把原文带出来,调用方可以尝试按纯文本恢复成文章。
      if (err && !err.raw && err.text) err.raw = err.text;
      throw err;
    });
  }
  function arSchemaErr(msg) {
    var e = new Error('AI 返回内容缺少字段：' + msg);
    e.schema = true;
    return e;
  }
  function arRequire(cond, msg) { if (!cond) throw arSchemaErr(msg); }
  function arCheckAnalysis(d, wordHeads) {
    arRequire(d && typeof d === 'object', '根对象');
    arRequire(Array.isArray(d.typeCandidates), 'typeCandidates');
    arRequire(d.recommended && typeof d.recommended === 'object', 'recommended');
    var rec = d.recommended;
    arRequire(typeof rec.type === 'string' && rec.type.trim(), 'recommended.type');
    arRequire(typeof rec.topic === 'string' && rec.topic.trim(), 'recommended.topic');
    var out = arClone(d);
    out.groups = Array.isArray(d.groups) ? d.groups.filter(function (g) {
      return g && typeof g.theme === 'string' && Array.isArray(g.words);
    }).map(function (g) {
      // 只保留软件提供的候选词,AI 不能编造目标词。
      var ws = g.words.map(function (w) { return String(w || '').toLowerCase(); })
        .filter(function (w) { return !wordHeads || wordHeads[headOf(w) || w] || wordHeads[w]; });
      return { theme: g.theme, words: ws, note: String(g.note || '') };
    }) : [];
    out.typeCandidates = d.typeCandidates.filter(function (c) {
      return c && typeof c.type === 'string' && isFinite(+c.score);
    }).map(function (c) {
      return { type: c.type, score: clamp(Math.round(+c.score), 0, 100), reason: String(c.reason || '') };
    });
    out.hardWords = Array.isArray(d.hardWords) ? d.hardWords.filter(function (h) {
      return h && typeof h.word === 'string';
    }).map(function (h) { return { word: h.word, reason: String(h.reason || '') }; }) : [];
    out.reason = String(d.reason || '');
    out.recommended = {
      type: rec.type.trim(), topic: rec.topic.trim(),
      titleDirection: String(rec.titleDirection || ''),
      narrative: String(rec.narrative || ''),
      length: AR_LEN[rec.length] ? rec.length : 'short',
      difficulty: AR_DIFFICULTY[rec.difficulty] ? rec.difficulty : 'moderate',
      strategy: AR_STRATEGIES[rec.strategy] ? rec.strategy : 'balanced',
      targetCount: clamp(Math.round(+rec.targetCount || 0) || 6, 1, 40)
    };
    return out;
  }
  function arCheckPlan(d, targetHeads) {
    arRequire(d && typeof d === 'object', '根对象');
    arRequire(typeof d.chosenType === 'string' && d.chosenType.trim(), 'chosenType');
    arRequire(typeof d.topic === 'string' && d.topic.trim(), 'topic');
    arRequire(Array.isArray(d.targetWords), 'targetWords');
    var out = arClone(d);
    var tws = [];
    for (var i = 0; i < d.targetWords.length; i++) {
      var t = d.targetWords[i];
      if (!t) continue;
      var word = String(t.word || '').trim();
      if (!word) continue;
      var h = headOf(word.toLowerCase()) || word.toLowerCase();
      if (targetHeads && !targetHeads[h] && !targetHeads[word.toLowerCase()]) continue;
      tws.push({
        word: word, head: h, role: String(t.role || 'target'),
        repetitions: clamp(Math.round(+t.repetitions || 1), 1, 4),
        senseIndex: Math.max(0, Math.round(+t.senseIndex || 0))
      });
    }
    if (!tws.length) throw arSchemaErr('targetWords 为空');
    out.targetWords = tws;
    out.newWordSlots = Array.isArray(d.newWordSlots) ? d.newWordSlots.filter(function (x) {
      return x && typeof x.word === 'string' && x.word.trim();
    }).map(function (x) { return { word: x.word.trim(), reason: String(x.reason || '') }; }) : [];
    out.outline = Array.isArray(d.outline) ? d.outline.filter(function (x) {
      return x && typeof x.purpose === 'string';
    }).map(function (x, idx) {
      return { para: +x.para || idx + 1, purpose: x.purpose, targetWords: Array.isArray(x.targetWords) ? x.targetWords : [] };
    }) : [];
    out.titleDirection = String(d.titleDirection || '');
    out.narrative = String(d.narrative || '');
    out.length = AR_LEN[d.length] ? d.length : 'short';
    out.difficulty = AR_DIFFICULTY[d.difficulty] ? d.difficulty : 'moderate';
    out.strategy = AR_STRATEGIES[d.strategy] ? d.strategy : 'balanced';
    out.density = AR_DENSITY[d.density] ? d.density : 'standard';
    out.expectedWords = Math.max(50, Math.round(+d.expectedWords || 0) || 350);
    out.notes = String(d.notes || '');
    return out;
  }
  // 宽松解析生成结果:兼容字段别名与单字符串正文,缺标题时用正文开头补。
  function arCheckGenerate(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var title = String(d.title || d.Title || d.heading || '').trim();
    var rawP = d.paragraphs !== undefined ? d.paragraphs
      : (d.paras !== undefined ? d.paras
        : (d.Paragraphs !== undefined ? d.Paragraphs
          : (d.content !== undefined ? d.content
            : (d.text !== undefined ? d.text : d.body))));
    var paras = [];
    if (Array.isArray(rawP)) {
      paras = rawP.map(function (p) {
        if (p && typeof p === 'object') return String(p.text || p.content || p.paragraph || '').trim();
        return String(p == null ? '' : p).trim();
      }).filter(Boolean);
    } else if (typeof rawP === 'string') {
      paras = rawP.split(/\r?\n\s*\r?\n|\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    if (!paras.length) throw arSchemaErr('paragraphs 为空');
    if (!title) title = paras[0].split(/\s+/).slice(0, 6).join(' ');
    return { title: title.slice(0, 120), paragraphs: paras };
  }
  function arCheckReview(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var out = arClone(d);
    out.targets = (Array.isArray(d.targets) ? d.targets : []).filter(function (t) { return t && typeof t.word === 'string'; }).map(function (t) {
      return {
        word: t.word, used: !!t.used,
        forms: Array.isArray(t.forms) ? t.forms.map(String) : [],
        senses: Array.isArray(t.senses) ? t.senses.filter(function (s) { return s && typeof s === 'object'; }).map(function (s) {
          return { pos: String(s.pos || ''), text: String(s.text || ''), correct: s.correct !== false, evidence: String(s.evidence || '') };
        }) : [],
        contextOk: t.contextOk !== false,
        issues: Array.isArray(t.issues) ? t.issues.map(String) : []
      };
    });
    out.grammar = { ok: !(d.grammar && d.grammar.ok === false), issues: Array.isArray(d.grammar && d.grammar.issues) ? d.grammar.issues.map(String) : [] };
    out.coherence = { score: clamp(Math.round(+(d.coherence && d.coherence.score) || 0), 0, 100), issues: Array.isArray(d.coherence && d.coherence.issues) ? d.coherence.issues.map(String) : [] };
    out.difficulty = { actual: String((d.difficulty && d.difficulty.actual) || ''), ok: !(d.difficulty && d.difficulty.ok === false), comment: String((d.difficulty && d.difficulty.comment) || '') };
    out.learningValue = { score: clamp(Math.round(+(d.learningValue && d.learningValue.score) || 0), 0, 100), comment: String((d.learningValue && d.learningValue.comment) || '') };
    out.metrics = d.metrics && typeof d.metrics === 'object' ? arClone(d.metrics) : {};
    out.verdict = String(d.verdict || 'pass');
    out.fixes = Array.isArray(d.fixes) ? d.fixes.filter(function (f) {
      return f && typeof f.old === 'string' && typeof f.new === 'string' && f.old;
    }).map(function (f) {
      return { para: f.para === undefined ? -1 : (+f.para || -1), type: String(f.type || 'replace_sentence'), old: f.old, new: f.new, reason: String(f.reason || '') };
    }) : [];
    return out;
  }
  function arCheckPatch(d) {
    arRequire(d && typeof d === 'object', '根对象');
    var out = {};
    if (Array.isArray(d.fixes)) {
      out.fixes = d.fixes.filter(function (f) {
        return f && typeof f.old === 'string' && typeof f.new === 'string' && f.old;
      }).map(function (f) {
        return { para: f.para === undefined ? -1 : (+f.para || -1), type: String(f.type || 'replace_sentence'), old: f.old, new: f.new, reason: String(f.reason || '') };
      });
    } else if (Array.isArray(d.paragraphs)) {
      out.paragraphs = d.paragraphs.map(function (p) { return String(p || '').trim(); }).filter(Boolean);
    } else {
      throw arSchemaErr('fixes/paragraphs');
    }
    if (typeof d.title === 'string' && d.title.trim()) out.title = d.title.trim();
    return out;
  }
  function arCheckCompress(d) {
    arRequire(d && typeof d === 'object' && typeof d.summary === 'string' && d.summary.trim(), 'summary');
    return { summary: d.summary.trim() };
  }
  // 1) 词汇分析:词数多时分批请求再合并,避免单次输出被截断导致 JSON 不完整。
  function arAiAnalyze(words, dayKey, memoryBrief, opts) {
    opts = opts || {};
    words = words || [];
    if (words.length > AR_ANALYZE_BATCH) {
      var chunks = [];
      for (var ci = 0; ci < words.length; ci += AR_ANALYZE_BATCH) {
        chunks.push(words.slice(ci, ci + AR_ANALYZE_BATCH));
      }
      if (AR.progressSheet && chunks.length > 1) {
        arSetProgress('分析词汇特点与主题倾向（' + chunks.length + ' 批并行）…', opts.runId);
      }
      return arMapPool(chunks, Math.min(AR_CONCURRENCY, chunks.length), function (chunk) {
        return arAiAnalyzeChunk(chunk, dayKey, memoryBrief, opts);
      }, opts.runId).then(function (parts) {
        var merged = null;
        for (var mi = 0; mi < chunks.length; mi++) merged = arMergeAnalysis(merged, parts[mi], chunks[mi]);
        return merged;
      });
    }
    return arAiAnalyzeChunk(words, dayKey, memoryBrief, opts);
  }
  function arMergeAnalysis(a, b, chunk) {
    if (!a) {
      var first = arClone(b || {});
      first.groups = first.groups || [];
      first.typeCandidates = first.typeCandidates || [];
      first.hardWords = first.hardWords || [];
      return first;
    }
    if (!b) return a;
    var out = a;
    (b.groups || []).forEach(function (g) {
      if (!g || !g.words || !g.words.length) return;
      for (var i = 0; i < out.groups.length; i++) {
        if (out.groups[i].theme === g.theme) {
          g.words.forEach(function (w) { if (out.groups[i].words.indexOf(w) < 0) out.groups[i].words.push(w); });
          return;
        }
      }
      out.groups.push(g);
    });
    (b.typeCandidates || []).forEach(function (c) {
      for (var i = 0; i < out.typeCandidates.length; i++) {
        if (out.typeCandidates[i].type === c.type) {
          if ((+c.score || 0) > (+out.typeCandidates[i].score || 0)) out.typeCandidates[i] = c;
          return;
        }
      }
      out.typeCandidates.push(c);
    });
    out.typeCandidates.sort(function (x, y) { return (+y.score || 0) - (+x.score || 0); });
    (b.hardWords || []).forEach(function (h) {
      if (!h || !h.word) return;
      for (var i = 0; i < out.hardWords.length; i++) if (out.hardWords[i].word === h.word) return;
      out.hardWords.push(h);
    });
    if (b.reason && out.reason.indexOf(b.reason) < 0) {
      out.reason = out.reason ? (out.reason + '；' + b.reason).slice(0, 400) : b.reason;
    }
    return out;
  }
  function arAiAnalyzeChunk(words, dayKey, memoryBrief, opts) {
    opts = opts || {};
    var wordHeads = {};
    for (var i = 0; i < words.length; i++) wordHeads[words[i].head] = 1;
    var input = {
      dayKey: dayKey,
      words: words.map(arWordBrief),
      memoryBrief: memoryBrief || { recent: [], longterm: '' }
    };
    var sys = '你是一位英语阅读教学与词汇分析专家。根据用户当天的目标词汇，分析词汇特点、语义关联、主题倾向，并推荐适合的文章类型与方案。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏，不要额外解释。'
      + '每个词的主要释义以输入里的 senses/learnedSense 为准，不得替换成冷门义项；learnedSense.confidence 为 unknown 时它只是候选释义，不要当作已确认。'
      + 'groups 里的 words 只能从输入 words 的 word 字段里选，不得编造。'
      + '输出字段：groups[{theme,words,note}], typeCandidates[{type,score,reason}], '
      + 'recommended{type,topic,titleDirection,narrative,length(short|medium|long),difficulty(easy|moderate|challenge),strategy(balanced|vocab|challenge|easy|deep),targetCount}, '
      + 'hardWords[{word,reason}], reason。';
    var user = JSON.stringify(input);
    var cacheKey = null;
    if (!opts.noCache) {
      cacheKey = 'an:' + arHash(JSON.stringify({
        day: dayKey, words: words.map(function (w) { return w.head + ':' + (w.familiarity && w.familiarity.level) + ':' + (w.learnedSense && w.learnedSense.text); }),
        model: aiModel(), prompt: AR_PROMPT_VERSION, memory: (memoryBrief && memoryBrief.longterm || '').length
      }));
    }
    function run(schemaRetried, hint) {
      var msgs = [
        { role: 'system', content: sys },
        { role: 'user', content: user }
      ];
      if (hint) msgs.push({ role: 'user', content: hint });
      return arAiCallJson(msgs, { temperature: 0.2, max_tokens: 6000, timeout: opts.timeout || 180000, retries: 1, task: 'analyze', runId: opts.runId }).then(function (res) {
        var data;
        try {
          data = arCheckAnalysis(res.data, wordHeads);
        } catch (err) {
          if (err && err.schema && !schemaRetried) {
            return run(true, '上次输出缺少必要字段（' + err.message + '）。请只输出完整合法 JSON，必须包含 groups、typeCandidates、recommended(type/topic/...)、hardWords、reason。');
          }
          throw err;
        }
        if (cacheKey) arCachePut(cacheKey, data).catch(function () {});
        return data;
      });
    }
    if (cacheKey) {
      return arCacheGet(cacheKey).then(function (hit) {
        if (hit) return hit;
        return run();
      });
    }
    return run();
  }
  // 2) 方案 / 词汇规划
  function arAiPlan(analysis, params, budget, targets, memoryBrief, opts) {
    opts = opts || {};
    var targetHeads = {};
    for (var i = 0; i < (targets || []).length; i++) targetHeads[targets[i].head] = 1;
    var input = {
      analysis: analysis,
      userParams: arParamsBrief(params),
      budget: budget,
      targets: (targets || []).map(arTargetBrief),
      memory: memoryBrief || { recent: [], longterm: '' },
      strategyRules: AR_STRATEGIES[params && params.strategy] || AR_STRATEGIES.balanced
    };
    var sys = '你是一位英语分级阅读文章策划。根据词汇分析、用户参数、生词预算和历史记忆，制定一篇文章的创作方案与词汇规划。'
      + '优先级：软件硬性规则 > 用户明确设置 > 当天词汇特点 > 历史生成记忆；不得为了多样性生成不适合当天词汇的内容。'
      + '不得改变用户选择的策略、长度、难度、生词密度、类型、主题；用户设为自动时才可以推荐。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏，不要额外解释。'
      + '输出字段：chosenType, topic, titleDirection, narrative, length(short|medium|long), difficulty(easy|moderate|challenge), '
      + 'density(low|standard|high), strategy(balanced|vocab|challenge|easy|deep), '
      + 'targetWords[{word,role,repetitions(1-3),senseIndex}], newWordSlots[{word,reason}], '
      + 'outline[{para,purpose,targetWords}], expectedWords, notes。'
      + 'targetWords 只能从输入 targets 里选；newWordSlots 数量不得超过 budget.newWordSlots.max，且优先常见实用、能靠上下文理解的词；'
      + '避免重复 memory.recent 和 memory.longterm 里的主题、人物设定、叙事结构、开头结尾套路，适当关注之前未融入的词。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.5, max_tokens: 6000, timeout: opts.timeout || 180000, retries: 1, task: 'plan', runId: opts.runId }).then(function (res) {
      return arCheckPlan(res.data, targetHeads);
    });
  }
  // 3) 生成文章
  function arAiGenerate(plan, targets, params, memoryBrief, opts) {
    opts = opts || {};
    var lenKey = plan.length && AR_LEN[plan.length] ? plan.length : 'short';
    var lr = AR_LEN[lenKey];
    var minW = Math.round(lr.min * (1 - lr.tol)), maxW = Math.round(lr.max * (1 + lr.tol));
    var input = {
      plan: plan,
      targets: (targets || []).map(function (t) {
        var tw = null;
        for (var i = 0; i < plan.targetWords.length; i++) {
          if (plan.targetWords[i].head === t.head) { tw = plan.targetWords[i]; break; }
        }
        return {
          word: t.word, head: t.head,
          senses: (t.senses || []).slice(0, 4).map(function (s) { return { pos: s.pos, text: s.text }; }),
          learnedSense: t.learnedSense,
          role: tw ? tw.role : 'target',
          repetitions: tw ? tw.repetitions : 1,
          senseIndex: tw ? tw.senseIndex : 0
        };
      }),
      styleGuide: {
        strategy: (AR_STRATEGIES[params.strategy] || AR_STRATEGIES.balanced),
        difficulty: AR_DIFFICULTY[params.difficulty] || '适中',
        density: (AR_DENSITY[params.density] || AR_DENSITY.standard)
      },
      constraints: {
        minWords: minW, maxWords: maxW, targetWords: Math.round((lr.min + lr.max) / 2),
        paragraphCount: lenKey === 'short' ? '2-3' : (lenKey === 'medium' ? '3-4' : '4-6'),
        englishOnly: true
      },
      memoryAvoid: memoryBrief ? {
        recent: (memoryBrief.recent || []).map(function (r) { return { title: r.title, type: r.type, topic: r.topic, narrative: r.narrative, summary: r.summary }; }),
        longterm: memoryBrief.longterm || ''
      } : null
    };
    var sys = '你是一位英语分级阅读作者，为中文英语学习者写自然、当代、有信息量或故事性的英文短文。'
      + '必须遵守：完整主题、逻辑连贯、段落自然衔接、语法正确、表达自然、不机械堆砌目标词、不为生词牺牲可读性、避免空洞重复。'
      + '故事类人物动机合理、情节自然、结尾完整，避免老套；知识类尽量事实准确，不编造历史/科学/社会事实。'
      + '目标词优先使用 learnedSense 里的释义与词性，允许时态/单复数/合理派生变化，确保语义符合学习目标；不合适的词可以不用，但不要硬塞。'
      + '只输出一个合法 JSON 对象：{"title":"...","paragraphs":["...","..."]}，正文必须是纯英文，不要中文、注释、markdown、标题重复。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.85, max_tokens: arGenTokens(lenKey, (targets || []).length), timeout: opts.timeout || 240000, retries: 1, task: 'generate', runId: opts.runId }).then(function (res) {
      try {
        return arCheckGenerate(res.data);
      } catch (err) {
        // 结构不合规(如 AI 返回了别的字段名):退回纯文本抢救。
        var salv = arSalvageFromText(res.text);
        if (salv) return salv;
        throw err;
      }
    }).catch(function (err) {
      if ((err && err.abort) || (opts.runId !== undefined && arIsAborted(opts.runId))) throw err;
      // 完全不是 JSON 或截断到无法修复:从原文里尽量恢复成 {title, paragraphs}。
      var salv = arSalvageFromText((err && err.raw) || (err && err.text) || '');
      if (salv) return salv;
      throw err;
    });
  }
  function arSalvageFromText(text) {
    if (!text) return null;
    var out = null;
    try { out = aiSalvageArticle(text); } catch (e) { out = null; }
    if (!out || !out.paragraphs || !out.paragraphs.length) return null;
    return { title: out.title || 'AI 阅读文章', paragraphs: out.paragraphs };
  }
  // 4) AI 质量复查
  // 生成阶段的 token 预算:按文章长度给足(含思考过程),截断时 aiCallJson 还会自动加倍。
  function arGenTokens(lenKey, targetCount) {
    var lr = AR_LEN[lenKey] || AR_LEN.short;
    return Math.max(lr.maxTokens, (targetCount || 0) * 120);
  }
  function arAiReview(article, targets, params, softwareReport, opts) {
    opts = opts || {};
    var input = {
      title: article.title,
      paragraphs: article.paragraphs,
      targets: (targets || []).map(arTargetBrief),
      learnedSenses: (targets || []).map(function (t) { return { word: t.word, learnedSense: t.learnedSense }; }),
      params: arParamsBrief(params),
      softwareReport: {
        metrics: softwareReport.metrics,
        issues: softwareReport.issues,
        targetDetails: softwareReport.targetDetails.map(function (d) {
          return { word: d.word, used: d.used, forms: d.forms, occurrences: d.occurrences.length, unusedReason: d.unusedReason };
        })
      }
    };
    var sys = '你是一位严谨的英语写作与教学审校。对给定英文文章做质量复查，重点检查：'
      + 'A 目标词使用正确性（是否使用、释义是否正确、词性是否合理、词形是否正确）；B 语境合理性；'
      + 'C 语法质量（时态、主谓一致、介词搭配、句法、拼写）；D 阅读难度是否符合预期；'
      + 'E 文章质量（连贯、逻辑、重复、结构）；F 学习价值（是否帮助复习、上下文是否清晰、目标释义是否有效复习）。'
      + '程序负责客观数据（覆盖率、加权生词率、长度、词形），你负责语义与质量；metrics 里的数字仅供参考。'
      + '优先局部修改：若只需小改，verdict 用 minor_fix，并在 fixes 里给出可在原文精确匹配的 old 与替换后的 new（只改指定句子）。'
      + '只输出一个合法 JSON 对象，不要 markdown 围栏。输出字段：'
      + 'targets[{word,used,forms,senses[{pos,text,correct,evidence}],contextOk,issues}], '
      + 'grammar{ok,issues}, coherence{score,issues}, difficulty{actual,ok,comment}, '
      + 'learningValue{score,comment}, metrics{usedCount,coverage,senseAccuracy,weightedRate}, '
      + 'verdict(pass|minor_fix|major_fix), fixes[{para,type,old,new,reason}]。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.1, max_tokens: Math.max(8000, (targets || []).length * 300), timeout: opts.timeout || 240000, retries: 1, task: 'review', runId: opts.runId }).then(function (res) {
      return arCheckReview(res.data);
    });
  }
  // 5) 局部修正
  function arAiPatch(article, fixes, targets, opts) {
    opts = opts || {};
    var input = {
      title: article.title, paragraphs: article.paragraphs,
      fixes: fixes || [], targets: (targets || []).map(arTargetBrief)
    };
    var sys = '你是一位英语文章局部修订编辑。只修改输入 fixes 指出的问题位置，保持其余内容不变、不改变情节和主题。'
      + '只输出一个合法 JSON 对象：{"fixes":[{"para":段号,"type":"replace_sentence","old":"原文中可精确匹配的旧句","new":"修改后的句子","reason":"原因"}]}。'
      + 'old 必须是原文里逐字存在的片段；不要输出 markdown。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.3, max_tokens: 3600, timeout: opts.timeout || 120000, retries: 1, task: 'patch', runId: opts.runId }).then(function (res) {
      return arCheckPatch(res.data);
    });
  }
  // 6) 记忆压缩(独立调用;失败保留旧摘要,不阻塞主流程)
  function arAiCompress(oldSummary, batch, opts) {
    opts = opts || {};
    var input = {
      oldSummary: String(oldSummary || ''),
      newMemories: (batch || []).map(function (r) {
        return {
          title: r.title || '', type: r.type || '', topic: r.topic || '',
          style: r.style || '', narrative: r.narrative || '',
          summary: String(r.summary || '').slice(0, 200),
          unusedTargets: (r.unusedTargets || []).slice(0, 8)
        };
      })
    };
    var sys = '你把阅读生成历史压缩成一段中文长期摘要（150–300 字），概括：常用文章类型、主题、人物设定、'
      + '叙事结构、开头/结尾套路、未能融入的目标词。只输出一个合法 JSON 对象：{"summary":"..."}。'
      + '不要 markdown 围栏，不要额外解释。';
    var user = JSON.stringify(input);
    return arAiCallJson([
      { role: 'system', content: sys },
      { role: 'user', content: user }
    ], { temperature: 0.3, max_tokens: 800, timeout: 60000, retries: 0, task: 'compress', runId: opts.runId }).then(function (res) {
      return arCheckCompress(res.data);
    });
  }
  // 应用局部替换:old 必须能在原文精确匹配(段落内或整段),返回 { article, applied, missed }。
  function arApplyFixes(article, fixes) {
    var title = arArticleTitle(article);
    var paras = arParas(article);
    var applied = [], missed = [];
    for (var i = 0; i < (fixes || []).length; i++) {
      var f = fixes[i];
      if (!f || !f.old || f.new === undefined) continue;
      var done = false;
      var pIdx = +f.para;
      if (pIdx >= 0 && pIdx < paras.length && paras[pIdx].indexOf(f.old) >= 0) {
        paras[pIdx] = paras[pIdx].replace(f.old, f.new);
        applied.push({ para: pIdx, old: f.old, new: f.new });
        done = true;
      }
      if (!done) {
        for (var j = 0; j < paras.length; j++) {
          if (paras[j].indexOf(f.old) >= 0) {
            paras[j] = paras[j].replace(f.old, f.new);
            applied.push({ para: j, old: f.old, new: f.new });
            done = true;
            break;
          }
        }
      }
      if (!done) missed.push(f);
    }
    return { title: title, paragraphs: paras, applied: applied, missed: missed };
  }
  /* ---------------- 生成流程编排 ---------------- */
  function arAbortError() {
    var e = new Error('已取消');
    e.abort = true;
    return e;
  }
  function arIsAborted(runId) {
    return AR.cancelled || runId !== AR.runId;
  }
  function arGuard(runId) {
    if (arIsAborted(runId)) throw arAbortError();
  }
  function arSetProgress(text, runId) {
    if (runId !== undefined && arIsAborted(runId)) return;
    AR.progress = text;
    var el = $('#arProgressText');
    if (el) el.textContent = text;
    if (AR.minimized) showBgPill('gen', 'AI 生成中 · 查看', function () { arShowProgressSheet(); });
    arKeepAliveText(text);
  }
  function arFormDefaults() {
    var st = S.settings;
    return {
      strategy: AR_STRATEGIES[st.ai_read_strategy] ? st.ai_read_strategy : 'balanced',
      length: AR_LEN[st.ai_read_len] ? st.ai_read_len : 'auto',
      difficulty: AR_DIFFICULTY[st.ai_read_difficulty] ? st.ai_read_difficulty : 'moderate',
      density: AR_DENSITY[st.ai_read_density] ? st.ai_read_density : 'standard',
      type: AR_TYPES[st.ai_read_type] ? st.ai_read_type : 'auto',
      topic: '',
      mark: +st.ai_read_mark === 0 ? 0 : 1
    };
  }
  function arActiveForm() {
    if (!AR.form) AR.form = arFormDefaults();
    return AR.form;
  }
  function arCurrentTargets() {
    if (AR.targets && AR.targets.length) return AR.targets;
    if (AR.sel) return arSelectedWords();
    return AR.words || [];
  }
  // 用户改了参数就落盘成下次默认值(不改变「本次」的当前选择)。
  function arPersistForm(form) {
    form = form || arActiveForm();
    var st = S.settings;
    if (AR_STRATEGIES[form.strategy]) st.ai_read_strategy = form.strategy;
    if (AR_LEN[form.length]) st.ai_read_len = form.length;
    if (AR_DIFFICULTY[form.difficulty]) st.ai_read_difficulty = form.difficulty;
    if (AR_DENSITY[form.density]) st.ai_read_density = form.density;
    if (AR_TYPES[form.type]) st.ai_read_type = form.type;
    st.ai_read_mark = +form.mark === 0 ? 0 : 1;
    saveNow();
  }
  function arParamsFromForm(form) {
    form = form || arActiveForm();
    return {
      strategy: AR_STRATEGIES[form.strategy] ? form.strategy : 'balanced',
      length: AR_LEN[form.length] ? form.length : 'auto',
      difficulty: AR_DIFFICULTY[form.difficulty] ? form.difficulty : 'moderate',
      density: AR_DENSITY[form.density] ? form.density : 'standard',
      type: AR_TYPES[form.type] ? form.type : 'auto',
      topic: String(form.topic || '').trim(),
      mark: +form.mark === 0 ? 0 : 1
    };
  }
  function arSpecialMap(words) {
    var m = {};
    for (var i = 0; i < (words || []).length; i++) {
      if (words[i] && words[i].special) m[words[i].head] = words[i].special;
    }
    return m;
  }
  // 第一步:取词(墨墨只读 / 本地生词本),构建 NormalizedWord。
  function arLoadWords(forceRefresh, useLocal) {
    if (useLocal) {
      var localRaw = arLocalWords(30);
      var localWords = arBuildWords(localRaw, todayKey());
      return Promise.resolve({ dayKey: todayKey(), day: null, words: localWords, counts: arMmCounts(localWords), local: true });
    }
    return arMmTodayWords(!!forceRefresh).then(function (res) {
      var words = arBuildWords(res.words, res.dayKey);
      return { dayKey: res.dayKey, day: res.day, words: words, counts: arMmCounts(words), local: false };
    });
  }
  // 开始流程:获取今日词 → 分析词汇 → 生成方案 → 展示方案(可修改)。
  function arStartFlow(forceRefresh, useLocal) {
    if (AR.phase === 'fetch' || AR.phase === 'analyze' || AR.phase === 'plan') return;
    if (!aiKey()) {
      arNoKeySheet();
      return;
    }
    var runId = ++AR.runId;
    AR.cancelled = false;
    AR.phase = 'fetch';
    AR.error = '';
    AR.analysis = null; AR.plan = null; AR.draft = null;
    AR.targets = null; AR.groups = null; AR.groupMeta = null; AR.groupSource = '';
    AR.software = null; AR.aiReport = null; AR.patchInfo = null;
    AR.savedBook = null; AR.autoSaved = false;
    AR.calls = 0; AR.logs = [];
    AR.progress = '获取墨墨今日词汇…';
    AR.progressSheet = true;
    AR.minimized = false;
    hideBgPill('gen');
    showSheet(arProgressHTML('获取墨墨今日词汇…'));
    arLoadWords(forceRefresh, useLocal).then(function (res) {
      arGuard(runId);
      AR.dayKey = res.dayKey;
      AR.dayData = res.day;
      AR.words = res.words;
      AR.counts = res.counts;
      AR.useLocal = !!res.local;
      if (!res.words.length) {
        var e = new Error(useLocal
          ? '本地生词本里还没有可用的词，先读几篇并点几个不认识的词吧'
          : '今天还没有墨墨今日学习记录：可能还没学习、未打开墨墨 App 初始化或未开启自动同步。可以稍后重试，或改用本地生词本选词。');
        e.emptyWords = true;
        throw e;
      }
      arSelEnsure();
      var targets = arSelectedWords();
      if (!targets.length) {
        var es = new Error('还没有选择目标词，请先在面板里勾选至少 1 个词，或点「随机选词」。');
        es.emptySel = true;
        throw es;
      }
      AR.targets = targets;
      AR.groups = arGroupSplit(targets);
      AR.groupMeta = [];
      AR.groupSource = 'local';
      AR.phase = 'analyze';
      arKeepAlive(true, '正在分析词汇…');
      arSetProgress('分析词汇特点与主题倾向（' + targets.length + ' 词）…', runId);
      return arMemoryRead().then(function (mem) {
        arGuard(runId);
        AR.memory = mem;
        AR.memoryBrief = arMemoryBrief(mem);
        return arAiAnalyze(targets, AR.dayKey, AR.memoryBrief, { runId: runId }).catch(function (err) {
          if (arIsAborted(runId) || (err && err.abort)) throw err;
          // 只有输出了内容但格式/结构异常才用本地默认分析继续;空正文、网络或鉴权错误照常报错。
          if (err && (err.format || err.schema)) return arFallbackAnalysis(targets);
          throw err;
        });
      });
    }).then(function (analysis) {
      arGuard(runId);
      AR.analysis = analysis;
      AR.phase = 'plan';
      arSetProgress('生成推荐方案…', runId);
      AR.phase = 'wait';
      arKeepAlive(false, '');
      if (AR.minimized) {
        AR.minimized = false;
        showBgPill('gen', 'AI 方案已就绪 · 查看', function () { hideBgPill('gen'); arShowPlanSheet(); });
        notify('AI 方案已就绪，点浮条查看');
      } else {
        hideBgPill('gen');
        arShowPlanSheet();
      }
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) {
        arHandleCancelled();
        return;
      }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      if (wasMin && !(err && (err.emptyWords || err.emptySel))) {
        notify('生成方案失败：' + arFriendlyError(err));
        return;
      }
      if (err && err.emptyWords) {
        arEmptyWordsSheet(AR.error);
      } else if (err && err.emptySel) {
        showErrorSheet('还没选词', AR.error);
      } else {
        showErrorSheet('没能生成方案', arFriendlyError(err));
      }
    });
  }
  function arFriendlyError(err) {
    var msg = String((err && err.message) || err || '请稍后再试');
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      return '网络连接失败，请检查网络后重试；浏览器里直连被拦截时请用 App';
    }
    return msg;
  }
  function arNoKeySheet() {
    showInfoSheet('还没有设置 AI API Key', '请先到「我的 → 设置 → 数据与 API Key」填写 Base URL、模型和 API Key，再回来生成。', function () {
      go('set-data');
    });
  }
  function arEmptyWordsSheet(msg) {
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">今天还没有墨墨学习记录</div>'
      + '<div class="confirm-text">' + esc(msg) + '</div>'
      + '<div class="sheet-actions">'
      + '<button class="btn primary" data-ar-act="start-local">用本地生词本</button>'
      + '<button class="btn soft" data-ar-act="retry">重试</button>'
      + '</div>'
      + '<div class="sheet-note">在墨墨 App 开启「自动同步」并打开一次 App 后，今日词会更完整。</div>');
  }
  function arHandleCancelled() {
    var wasMin = AR.minimized;
    AR.phase = 'cancelled';
    AR.progressSheet = false;
    AR.minimized = false;
    arKeepAlive(false, '');
    hideBgPill('gen');
    if (wasMin) { notify('已取消生成'); return; }
    showInfoSheet('已取消生成', '后续请求已停止，已缓存的分析结果会保留。');
  }
  // 取消当前生成:停止后续调用(JS 忽略在途回调)。
  function arCancel() {
    if (AR.phase === 'idle' || AR.phase === 'done' || AR.phase === 'error' || AR.phase === 'cancelled') {
      AR.cancelled = true;
      return;
    }
    AR.cancelled = true;
    AR.runId++;
    if (AR.abort && AR.abort.abort) { try { AR.abort.abort(); } catch (e) {} }
    AR.phase = 'cancelled';
    arHandleCancelled();
  }
  // 多篇并发生成:最多 AR_CONCURRENCY 篇同时跑(每篇内部仍是 规划→生成→复查),结果保持原分组顺序。
  function arGenerateGroups(groups, base) {
    var total = groups.length;
    var completed = 0;
    var limit = Math.max(1, Math.min(AR_CONCURRENCY, total));
    return arMapPool(groups, limit, function (group, gi) {
      return arRunGroup({
        runId: base.runId, params: base.params, forceArt: base.forceArt,
        memoryBrief: base.memoryBrief, group: group, gi: gi, total: total,
        analysis: base.analysis, rewritten: base.rewritten
      }).then(function (part) {
        completed++;
        if (total > 1 && completed < total && !arIsAborted(base.runId)) {
          arSetProgress('并发生成 ' + total + ' 篇 · 已完成 ' + completed + '/' + total + ' 篇…', base.runId);
        }
        return { ok: true, part: part };
      }, function (err) {
        return { ok: false, err: err };
      });
    }, base.runId).then(function (arr) {
      var parts = [], failed = [];
      for (var i = 0; i < arr.length; i++) {
        var r = arr[i] || {};
        if (r.ok && r.part) parts.push(r.part);
        else if (!r.ok) failed.push({ gi: i, err: r.err, error: String((r.err && r.err.message) || r.err) });
      }
      for (var f = 0; f < failed.length; f++) {
        if (failed[f].err && failed[f].err.abort) throw failed[f].err;
      }
      if (base.runId !== undefined && arIsAborted(base.runId)) throw arAbortError();
      return { parts: parts, failed: failed };
    });
  }
  // 根据方案生成:规划(缓存) → 生成 → 软件检查 → AI 复查 → 局部修正 → 展示结果。
  // 选中的词超过 AR_GROUP_MAX 时自动拆成多篇系列文章,多篇并发后合并、自动保存。
  function arGenerateFlow(params, forceArt, runIdOverride) {
    if (!AR.words || !AR.words.length) { arStartFlow(false, AR.useLocal); return; }
    var allTargets = arCurrentTargets();
    if (!allTargets.length) {
      showErrorSheet('还没选词', '请先在面板里勾选至少 1 个词，或点「随机选词」。');
      return;
    }
    var runId = runIdOverride === undefined ? (++AR.runId) : runIdOverride;
    if (runIdOverride === undefined) AR.cancelled = false;
    AR.error = '';
    AR.userParams = params;
    AR.phase = 'generate';
    AR.progressSheet = true;
    AR.seriesPartial = null;
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.minimized = false;
    hideBgPill('gen');
    arKeepAlive(true, '正在生成 AI 文章…');
    showSheet(arProgressHTML('规划词汇分布…'));
    var groups = arGroupsFor(allTargets);
    if (groups !== AR.groups) { AR.groupMeta = []; AR.groupSource = 'local'; }
    AR.targets = allTargets;
    AR.groups = groups;
    var memoryBrief = AR.memoryBrief || { recent: [], longterm: '' };
    return arGenerateGroups(groups, {
      runId: runId, params: params, forceArt: forceArt, memoryBrief: memoryBrief, analysis: AR.analysis
    }).then(function (res) {
      arGuard(runId);
      if (res.failed.length && res.parts.length) {
        AR.seriesPartial = { error: res.failed[0].error, failedAt: res.failed[0].gi + 1,
          failedCount: res.failed.length, total: groups.length };
      }
      if (!res.parts.length) throw (res.failed[0] && res.failed[0].err) || new Error('生成失败');
      AR.phase = 'done';
      AR.progressSheet = false;
      var draft = arBuildDraft(res.parts, params, groups.length);
      AR.draft = draft;
      AR.plan = draft.plan;
      AR.software = draft.software;
      AR.aiReport = draft.aiReport;
      AR.patchInfo = draft.patchInfo;
      // 生成完即自动保存进 AI 阅读,用户不用再点保存。
      return arAutoSaveDraft(draft).catch(function () { return null; }).then(function () {
        arKeepAlive(false, '');
        if (AR.minimized) {
          AR.minimized = false;
          showBgPill('gen', 'AI 文章已生成 · 查看', function () { hideBgPill('gen'); arShowResultSheet(); });
          notify('AI 文章已生成，已自动保存到 AI 阅读');
        } else {
          hideBgPill('gen');
          arShowResultSheet();
        }
        if (AR.seriesPartial) {
          notify(AR.seriesPartial.failedCount > 1
            ? ('有 ' + AR.seriesPartial.failedCount + ' 篇生成失败，已保留其余文章')
            : ('第 ' + AR.seriesPartial.failedAt + '/' + AR.seriesPartial.total + ' 篇生成失败，已保留前面的文章'));
        }
      });
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) {
        arHandleCancelled();
        return;
      }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      // 已生成的文章不丢弃:进入结果页并标注问题。
      if (AR.draft && AR.draft.article) {
        AR.aiReport = AR.aiReport || { error: AR.error };
        if (wasMin) notify('复查没完成，文章已保留');
        else arShowResultSheet();
      } else if (wasMin) {
        notify('生成失败：' + arFriendlyError(err));
      } else {
        showErrorSheet('生成失败', arFriendlyError(err));
      }
    });
  }
  function arBuildDraft(parts, params, groupCount) {
    var dayKey = AR.dayKey || todayKey();
    var allTargets = [];
    for (var i = 0; i < parts.length; i++) {
      var ts = parts[i].targets || [];
      for (var j = 0; j < ts.length; j++) allTargets.push(ts[j]);
    }
    if (parts.length === 1) {
      var p0 = parts[0];
      return {
        id: 'ar-' + Date.now().toString(36),
        title: p0.article.title,
        article: p0.article,
        software: p0.software,
        aiReport: p0.aiReport,
        patchInfo: p0.patchInfo,
        plan: p0.plan,
        params: params,
        dayKey: dayKey,
        targets: p0.targets,
        createdAt: Date.now(),
        cachedHit: !!p0.cachedHit,
        rewritten: !!p0.rewritten
      };
    }
    var first = parts[0];
    var seriesTitle = '系列阅读（' + parts.length + ' 篇）';
    return {
      id: 'ar-' + Date.now().toString(36),
      series: true,
      seriesTitle: seriesTitle,
      title: seriesTitle,
      parts: parts,
      article: first.article,
      software: first.software,
      aiReport: first.aiReport,
      patchInfo: first.patchInfo,
      plan: first.plan,
      params: params,
      dayKey: dayKey,
      targets: allTargets,
      groupCount: groupCount || parts.length,
      createdAt: Date.now()
    };
  }
  // 规划失败时的本地兜底方案:用分析推荐 + 用户参数 + 本组词直接组一份可用的 plan。
  function arFallbackPlan(analysis, params, group) {
    params = params || {};
    var rec = (analysis && analysis.recommended) || {};
    var lenKey = params.length && params.length !== 'auto' && AR_LEN[params.length]
      ? params.length : arRecommendLen((group || []).length);
    var lr = AR_LEN[lenKey] || AR_LEN.short;
    var type = params.type && params.type !== 'auto' ? params.type : (AR_TYPES[rec.type] ? rec.type : 'story');
    return {
      chosenType: type,
      topic: String(params.topic || rec.topic || '日常阅读').trim(),
      titleDirection: String(rec.titleDirection || ''),
      narrative: String(rec.narrative || ''),
      length: lenKey,
      difficulty: AR_DIFFICULTY[params.difficulty] ? params.difficulty : (AR_DIFFICULTY[rec.difficulty] ? rec.difficulty : 'moderate'),
      density: AR_DENSITY[params.density] ? params.density : 'standard',
      strategy: AR_STRATEGIES[params.strategy] ? params.strategy : 'balanced',
      targetWords: (group || []).map(function (t) {
        return { word: t.word, head: t.head, role: 'core', repetitions: 1, senseIndex: 0 };
      }),
      newWordSlots: [],
      outline: [],
      expectedWords: Math.round((lr.min + lr.max) / 2),
      notes: 'AI 规划输出异常，已按当前设置自动生成方案'
    };
  }
  // 生成单篇(一组目标词):规划(缓存) → 生成 → 复查修正 → 缓存。返回 part。
  function arRunGroup(st) {
    var group = st.group, params = st.params, memoryBrief = st.memoryBrief;
    var runId = st.runId, total = st.total, gi = st.gi;
    var prefix = total > 1 ? ('第 ' + (gi + 1) + '/' + total + ' 篇 · ') : '';
    var analysis = total > 1 ? arAnalysisForTargets(st.analysis, group) : (st.analysis || {});
    var budget = arBudget(params, group);
    var planKey = 'plan:' + arHash(JSON.stringify({
      an: arHash(JSON.stringify(analysis || {})),
      p: arParamsBrief(params),
      budget: budget,
      heads: group.map(function (t) { return t.head; }),
      mem: (memoryBrief.longterm || '') + '|' + (memoryBrief.recent || []).map(function (r) { return (r.title || '') + '/' + (r.topic || ''); }).join(',')
    }));
    var artKey = 'art:' + arHash(JSON.stringify({
      planKey: planKey, model: aiModel(), prompt: AR_PROMPT_VERSION, force: st.forceArt ? Date.now() : 0
    }));
    // 并发时每组各存各的 plan 和调用次数,不能共用 AR.plan / AR.calls。
    var localPlan = null;
    var callBox = { n: 0 };
    var gst = {
      runId: runId, params: params, targets: group, budget: budget, analysis: analysis,
      planKey: planKey, artKey: artKey, memoryBrief: memoryBrief,
      callBox: callBox, prefix: prefix, forceArt: !!st.forceArt, rewritten: !!st.rewritten
    };
    function makePart(out) {
      return {
        title: out.article.title,
        article: out.article,
        software: out.software,
        aiReport: out.aiReport,
        patchInfo: out.patchInfo,
        plan: localPlan || AR.plan,
        targets: group.map(function (t) { return { word: t.word, head: t.head, learnedSense: t.learnedSense }; }),
        cachedHit: !!out.cachedHit,
        rewritten: !!gst.rewritten
      };
    }
    return Promise.resolve().then(function () {
      if (st.forceArt) return null;
      return arCacheGet(artKey);
    }).then(function (hit) {
      arGuard(runId);
      if (hit && hit.draft) {
        var cached = hit.draft;
        cached.cachedHit = true;
        return cached;
      }
      return arCacheGet(planKey).then(function (ph) {
        arGuard(runId);
        if (ph) { localPlan = ph; return ph; }
        arSetProgress(prefix + 'AI 规划目标词分布与结构…', runId);
        callBox.n++;
        return arAiPlan(analysis, params, budget, group, memoryBrief, { runId: runId }).then(function (plan) {
          localPlan = plan;
          arCachePut(planKey, plan).catch(function () {});
          return plan;
        }).catch(function (err) {
          if (arIsAborted(runId) || (err && err.abort)) throw err;
          // 只有输出了内容但格式/结构异常才用本地兜底方案继续生成;空正文、网络或鉴权错误照常报错。
          if (err && (err.format || err.schema)) return arFallbackPlan(analysis, params, group);
          throw err;
        });
      }).then(function (plan) {
        arGuard(runId);
        localPlan = plan;
        AR.plan = plan;
        AR.phase = 'generate';
        arSetProgress(prefix + (gst.rewritten ? '正在重新生成文章…' : '正在生成文章…'), runId);
        callBox.n++;
        return arAiGenerate(plan, group, params, memoryBrief, { runId: runId });
      }).then(function (article) {
        arGuard(runId);
        return arReviewAndPatch(article, gst);
      }).then(function (out) {
        if (!out) return null;
        var part = makePart(out);
        var cacheObj = { plan: localPlan || AR.plan, software: out.software, aiReport: out.aiReport, patchInfo: out.patchInfo, draft: part };
        arCachePut(artKey, cacheObj).catch(function () {});
        return part;
      });
    });
  }
  // 软件检查 → AI 复查 → 应用可精确匹配的局部修正 → 必要时局部修正调用 → 重新软件检查。
  function arReviewAndPatch(article, st) {
    var params = st.params, targets = st.targets;
    var opts = { special: arSpecialMap(targets) };
    var software = arCheckArticle(article, targets, params, opts);
    AR.phase = 'check';
    AR.software = software;
    arSetProgress('软件检查：长度、生词率、覆盖率…', st.runId);
    AR.phase = 'review';
    arSetProgress('AI 质量复查…', st.runId);
    var artHash = arHash(JSON.stringify({ t: article.title, p: article.paragraphs, heads: targets.map(function (t) { return t.head; }) }));
    var reviewKey = 'review:' + arHash(JSON.stringify({ art: artHash, model: aiModel(), prompt: AR_PROMPT_VERSION }));
    return arGuardThen(st.runId, arCacheGet(reviewKey)).then(function (hit) {
      arGuard(st.runId);
      if (hit) return hit;
      if (st.callBox) st.callBox.n++;
      return arAiReview(article, targets, params, software, { runId: st.runId }).then(function (rev) {
        arCachePut(reviewKey, rev).catch(function () {});
        return rev;
      }).catch(function (err) {
        if (arIsAborted(st.runId) || (err && err.abort)) throw err;
        // 复查失败不丢弃文章,记录错误继续保存。
        return { error: String((err && err.message) || err), verdict: 'review_failed', targets: [], grammar: { ok: true, issues: [] },
          coherence: { score: 0, issues: [] }, difficulty: { actual: '', ok: true, comment: '' },
          learningValue: { score: 0, comment: '' }, metrics: {}, fixes: [] };
      });
    }).then(function (rev) {
      arGuard(st.runId);
      var patchInfo = { applied: [], missed: [], source: '' };
      var curArticle = article, curSoftware = software;
      if (rev && !rev.error && rev.fixes && rev.fixes.length) {
        var res = arApplyFixes(curArticle, rev.fixes);
        if (res.applied.length) {
          curArticle = { title: res.title, paragraphs: res.paragraphs };
          patchInfo.applied = res.applied;
          patchInfo.missed = res.missed;
          patchInfo.source = 'review';
          curSoftware = arCheckArticle(curArticle, targets, params, opts);
        }
        // 复查给的问题都匹配不到原文时,允许发起一次局部修正调用(每篇不超过 5 次)。
        if (res.missed.length && !res.applied.length && ((st.callBox ? st.callBox.n : 0) < 5) && aiKey() && !arIsAborted(st.runId)) {
          AR.phase = 'patch';
          arSetProgress('局部修正中…', st.runId);
          if (st.callBox) st.callBox.n++;
          return arAiPatch(curArticle, res.missed, targets, { runId: st.runId }).then(function (pd) {
            arGuard(st.runId);
            var pres = arApplyFixes(curArticle, pd.fixes || []);
            if (pres.applied.length) {
              curArticle = { title: pd.title || pres.title, paragraphs: pres.paragraphs };
              patchInfo.applied = pres.applied;
              patchInfo.missed = pres.missed;
              patchInfo.source = 'patch';
              curSoftware = arCheckArticle(curArticle, targets, params, opts);
            }
            return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
          }).catch(function (err) {
            if (arIsAborted(st.runId) || (err && err.abort)) throw err;
            return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
          });
        }
      }
      return { article: curArticle, software: curSoftware, aiReport: rev, patchInfo: patchInfo };
    });
  }
  function arGuardThen(runId, p) {
    return p.then(function (v) { arGuard(runId); return v; }, function (e) { throw e; });
  }
  // 重写一次:复用分析/方案,跳过文章缓存,最多重新生成 1 次(用户手动点击可再次触发)。
  function arRewrite() {
    var allTargets = arCurrentTargets();
    if (!AR.words || !AR.words.length || !AR.userParams || !allTargets.length) {
      arStartFlow(false, AR.useLocal);
      return;
    }
    var params = AR.userParams;
    var runId = ++AR.runId;
    AR.cancelled = false;
    AR.phase = 'generate';
    // 重写时把上一轮自动保存的文章和记忆移除,避免留下重复文章。
    if (AR.autoSaved && AR.savedBook) arRemoveAutoSaved(AR.savedBook).catch(function () {});
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.draft = null;
    AR.seriesPartial = null;
    AR.progressSheet = true;
    AR.minimized = false;
    hideBgPill('gen');
    arKeepAlive(true, '正在重新生成文章…');
    showSheet(arProgressHTML('重新生成文章…'));
    var groups = arGroupsFor(allTargets);
    if (groups !== AR.groups) { AR.groupMeta = []; AR.groupSource = 'local'; }
    AR.groups = groups;
    var memoryBrief = AR.memoryBrief || { recent: [], longterm: '' };
    return arGenerateGroups(groups, {
      runId: runId, params: params, forceArt: true, memoryBrief: memoryBrief,
      analysis: AR.analysis, rewritten: true
    }).then(function (res) {
      arGuard(runId);
      if (res.failed.length && res.parts.length) {
        AR.seriesPartial = { error: res.failed[0].error, failedAt: res.failed[0].gi + 1,
          failedCount: res.failed.length, total: groups.length };
      }
      if (!res.parts.length) throw (res.failed[0] && res.failed[0].err) || new Error('生成失败');
      AR.phase = 'done';
      AR.progressSheet = false;
      var draft = arBuildDraft(res.parts, params, groups.length);
      draft.rewritten = true;
      AR.draft = draft;
      AR.plan = draft.plan;
      AR.software = draft.software;
      AR.aiReport = draft.aiReport;
      AR.patchInfo = draft.patchInfo;
      return arAutoSaveDraft(draft).catch(function () { return null; }).then(function () {
        arKeepAlive(false, '');
        if (AR.minimized) {
          AR.minimized = false;
          showBgPill('gen', 'AI 文章已生成 · 查看', function () { hideBgPill('gen'); arShowResultSheet(); });
          notify('AI 文章已重新生成，已自动保存到 AI 阅读');
        } else {
          hideBgPill('gen');
          arShowResultSheet();
        }
        if (AR.seriesPartial) {
          notify(AR.seriesPartial.failedCount > 1
            ? ('有 ' + AR.seriesPartial.failedCount + ' 篇生成失败，已保留其余文章')
            : ('第 ' + AR.seriesPartial.failedAt + '/' + AR.seriesPartial.total + ' 篇生成失败，已保留前面的文章'));
        }
      });
    }).catch(function (err) {
      if (arIsAborted(runId) || (err && err.abort)) { arHandleCancelled(); return; }
      var wasMin = AR.minimized;
      AR.minimized = false;
      arKeepAlive(false, '');
      hideBgPill('gen');
      AR.phase = 'error';
      AR.error = String((err && err.message) || err);
      AR.progressSheet = false;
      if (AR.draft && AR.draft.article) { if (!wasMin) arShowResultSheet(); }
      else if (wasMin) notify('重写失败：' + arFriendlyError(err));
      else showErrorSheet('重写失败', arFriendlyError(err));
    });
  }
  /* ---------------- UI:入口与参数面板 ---------------- */
  function arSegHTML(kind, cur, options) {
    var html = '<div class="seg ar-seg">';
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      html += '<button type="button" class="' + (o[0] === cur ? 'on' : '') + '" data-ar-seg="' + kind
        + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }
    return html + '</div>';
  }
  function arChipsHTML(kind, cur, options) {
    var html = '<div class="chips ar-chips">';
    for (var i = 0; i < options.length; i++) {
      var o = options[i];
      html += '<button type="button" class="chip' + (o[0] === cur ? ' on' : '') + '" data-ar-chip="' + kind
        + '" data-v="' + esc(o[0]) + '">' + esc(o[1]) + '</button>';
    }
    return html + '</div>';
  }
  function arTodayLineHTML() {
    var c = AR.counts;
    if (AR.useLocal) {
      return '词源：本地生词本 · 共 ' + ((AR.words && AR.words.length) || 0) + ' 词';
    }
    if (!c) return '词源：墨墨今日学习记录（尚未获取）';
    return '词源：墨墨今日学习 · 新学 ' + c.today_new + ' · 复习 ' + c.today_review
      + ' · 待复习 ' + c.today_unfinished + ' · 共 ' + c.total + ' 词';
  }
  function arOpenPanel() {
    if (!aiKey()) { arNoKeySheet(); return; }
    // 后台生成中再点 AI 按钮:直接回到进度界面,不要把进行中的任务重置成 idle。
    if (arPhaseActive()) { arShowProgressSheet(); return; }
    AR.minimized = false; hideBgPill('gen');
    if (!mmBound() && !AR.words.length) {
      // 仍可打开面板,提示绑定墨墨或使用本地生词本。
    }
    AR.phase = 'idle';
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.draft = null;
    AR.form = arFormDefaults();
    AR.words = AR.words || [];
    AR.advancedOpen = false;
    arSelEnsure();
    arShowPanelSheet();
    if (!AR.words.length) arRefreshWordsForPanel();
  }
  function arRefreshWordsForPanel(forceArg) {
    var force = forceArg === undefined ? !!AR.forceNext : !!forceArg;
    AR.forceNext = false;
    if (AR.refreshing) return;
    AR.refreshing = true;
    var box = $('#arTodayLine');
    if (box) box.textContent = '正在获取今日词汇…';
    var rbtn = document.querySelector('[data-ar-act="refresh"]');
    if (rbtn) { rbtn.disabled = true; rbtn.textContent = '刷新中…'; }
    var finishBtn = function () {
      AR.refreshing = false;
      var b2 = document.querySelector('[data-ar-act="refresh"]');
      if (b2) { b2.disabled = false; b2.textContent = '刷新今日词'; }
    };
    arLoadWords(force, false).then(function (res) {
      AR.dayKey = res.dayKey;
      AR.dayData = res.day;
      AR.words = res.words;
      AR.counts = res.counts;
      AR.useLocal = false;
      AR.targets = null;
      AR.groups = null;
      AR.groupMeta = null;
      AR.groupSource = '';
      AR.sel = null;
      arSelEnsure();
      var el = $('#arTodayLine');
      if (el) el.textContent = arTodayLineHTML();
      var hint = $('#arWordsHint');
      if (hint) {
        hint.textContent = res.words.length ? '' : '今天还没有墨墨学习记录，可以重试或用本地生词本选词。';
      }
      var localBtn = $('#arLocalBtn');
      if (localBtn) localBtn.classList.remove('hidden');
      arSelSyncUI();
      finishBtn();
      notify(res.words.length ? ('今日词已刷新，共 ' + res.words.length + ' 词') : '今天还没有墨墨学习记录');
    }).catch(function (err) {
      var msg = String((err && err.message) || err || '请稍后重试');
      // 刷新失败保留原来的词表,只提示错误;首次加载失败才清空。
      if (!(AR.words || []).length) {
        AR.counts = null;
        AR.sel = null;
      }
      var el = $('#arTodayLine');
      if (el) el.textContent = (AR.words && AR.words.length) ? arTodayLineHTML() : '获取今日词失败';
      var hint = $('#arWordsHint');
      if (hint) hint.textContent = msg;
      arSelSyncUI();
      finishBtn();
      notify('刷新失败：' + msg);
    });
  }
  function arSelHintText() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var n = sel.seq.length;
    if (!total) return '';
    if (!n) return '还没有选中目标词，至少选 1 个。';
    var est = Math.max(1, Math.ceil(n / AR_GROUP_MAX));
    var line = '已选 ' + n + ' 词，将生成 ' + est + ' 篇（每篇最多 ' + AR_GROUP_MAX + ' 词）。';
    if (total > AR_MAX_WORDS) {
      line = '词库共 ' + total + ' 词，最多选 ' + AR_MAX_WORDS + ' 词（' + AR_MAX_GROUPS + ' 篇 × ' + AR_GROUP_MAX + ' 词）；' + line;
    }
    return line;
  }
  // 不常用/已掌握:熟悉度为 mastered,或词频排名很靠后(生僻)。
  function arSelIsRare(w) {
    if (!w) return false;
    if (w.familiarity && w.familiarity.level === 'mastered') return true;
    var rec = S && S.words ? S.words[w.head] : null;
    if (rec && (+rec.st === WELLKNOWN || +rec.st === IGNORED)) return true;
    // 词频排名靠后(>20000)才算生僻,常见考试词(如 abandon 14530)不折叠。
    return !!(+w.rank && +w.rank > 20000);
  }
  function arSelDetailOn() { return !!+((S.settings || {}).ai_read_sel_detail); }
  function arSelRareOpen() { return !!+((S.settings || {}).ai_read_sel_rare_open); }
  function arSelChipHTML(w, on, detail) {
    var sense = '';
    if (detail) {
      sense = (w.learnedSense && w.learnedSense.text) || (w.senses && w.senses[0] && w.senses[0].text) || '';
      if (w.phonetic) sense = '/' + w.phonetic + '/ ' + sense;
    }
    return '<label class="ar-sel-chip' + (on ? ' on' : '') + (detail ? ' detail' : '') + '">'
      + '<input type="checkbox" data-ar-sel-head="' + esc(w.head) + '"' + (on ? ' checked' : '') + '>'
      + '<span>' + esc(w.word) + '</span>'
      + (detail ? '<em>' + esc(sense || '词典未收录') + '</em>' : '')
      + (w.source ? '<i>' + esc(arSourceShort(w.source)) + '</i>' : '')
      + '</label>';
  }
  function arSelListHTML() {
    var sel = arSelEnsure();
    var words = AR.words || [];
    if (!words.length) return '<span class="set-hint">暂无词汇</span>';
    var detail = arSelDetailOn();
    var rareOpen = arSelRareOpen();
    var main = [], rare = [];
    for (var i = 0; i < words.length; i++) {
      if (arSelIsRare(words[i])) rare.push(words[i]);
      else main.push(words[i]);
    }
    var html = '';
    for (var m = 0; m < main.length; m++) html += arSelChipHTML(main[m], !!sel.picked[main[m].head], detail);
    if (rare.length) {
      html += '<button type="button" class="ar-sel-more' + (rareOpen ? ' open' : '') + '" data-ar-act="sel-rare-toggle">'
        + '不常用 / 已掌握（' + rare.length + '）' + (rareOpen ? ' ▴' : ' ▾') + '</button>';
      if (rareOpen) {
        for (var r = 0; r < rare.length; r++) html += arSelChipHTML(rare[r], !!sel.picked[rare[r].head], detail);
      }
    }
    return html;
  }
  // 只刷新选词区,避免拖动滑块/勾选时整块面板重绘导致滚动跳动。
  // 词表签名变化(刷新后词不同但数量相同)或折叠状态变化时必须整块重建。
  function arSelWordsSig() {
    return (AR.words || []).map(function (w) { return w.head; }).join(',')
      + '|' + (arSelDetailOn() ? 1 : 0) + '|' + (arSelRareOpen() ? 1 : 0);
  }
  function arSelSyncUI() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var maxSel = Math.min(total, AR_MAX_WORDS);
    var count = $('#arSelCount');
    if (count) count.textContent = '已选 ' + sel.seq.length + ' / ' + total;
    var hint = $('#arSelHint');
    if (hint) hint.textContent = arSelHintText();
    var range = $('#arSelRange');
    if (range) {
      range.max = String(maxSel || 0);
      range.value = String(sel.seq.length);
      range.disabled = !total;
    }
    var list = $('#arSelList');
    if (list) {
      var sig = arSelWordsSig();
      if (list.getAttribute('data-sig') === sig) {
        var boxes = list.querySelectorAll('input[data-ar-sel-head]');
        for (var i = 0; i < boxes.length; i++) {
          var on = !!sel.picked[boxes[i].dataset.arSelHead];
          boxes[i].checked = on;
          var lab = boxes[i].parentNode;
          if (lab && lab.classList) lab.classList.toggle('on', on);
        }
      } else {
        list.innerHTML = arSelListHTML();
        list.setAttribute('data-sig', sig);
        list.classList.toggle('detail', arSelDetailOn());
      }
    }
    var dbtn = document.querySelector('[data-ar-act="sel-detail-toggle"]');
    if (dbtn) {
      dbtn.classList.toggle('on', arSelDetailOn());
      dbtn.textContent = arSelDetailOn() ? '收起详情' : '展开详情';
    }
    var allBtn = document.querySelector('[data-ar-act="sel-all"]');
    if (allBtn) allBtn.classList.toggle('on', maxSel > 0 && sel.seq.length === maxSel);
  }
  function arSelBlockHTML() {
    var sel = arSelEnsure();
    var total = (AR.words || []).length;
    var max = Math.min(total, AR_MAX_WORDS);
    var picked = sel.seq.length;
    return '<div class="ai-label"><b>目标词</b><span id="arSelCount">已选 ' + picked + ' / ' + total + '</span></div>'
      + '<div class="ar-sel-bar">'
      + '<input type="range" class="ar-sel-range" id="arSelRange" min="0" max="' + max + '" value="' + picked + '"'
      + (max ? '' : ' disabled') + ' data-ar-range="sel" aria-label="选择目标词数量">'
      + '<div class="ar-sel-acts">'
      + '<button type="button" class="chip' + (max > 0 && picked === max ? ' on' : '') + '" data-ar-act="sel-all">全选</button>'
      + '<button type="button" class="chip" data-ar-act="sel-none">清空</button>'
      + '<button type="button" class="chip" data-ar-act="sel-random">随机选词</button>'
      + '<button type="button" class="chip' + (arSelDetailOn() ? ' on' : '') + '" data-ar-act="sel-detail-toggle">'
      + (arSelDetailOn() ? '收起详情' : '展开详情') + '</button>'
      + '</div></div>'
      + '<div class="set-hint" id="arSelHint">' + esc(arSelHintText()) + '</div>'
      + '<div class="ar-sel-list' + (arSelDetailOn() ? ' detail' : '') + '" id="arSelList" data-sig="' + esc(arSelWordsSig()) + '">' + arSelListHTML() + '</div>';
  }
  function arShowPanelSheet() {
    var f = arActiveForm();
    var adv = !!AR.advancedOpen;
    arSelEnsure();
    var html = '<div class="sheet-grip"></div>'
      + '<div class="confirm-title">AI 阅读文章</div>'
      + '<div class="ar-today" id="arTodayLine">' + esc(AR.words && AR.words.length ? arTodayLineHTML() : '正在获取今日词汇…') + '</div>'
      + '<div class="set-hint" id="arWordsHint">' + esc(AR.words && AR.words.length ? '' : '') + '</div>'
      + arSelBlockHTML()
      + '<div class="ai-label"><b>生成策略</b><span>默认均衡阅读</span></div>'
      + arChipsHTML('strategy', f.strategy, [
        ['balanced', '均衡阅读'], ['vocab', '词汇强化'], ['challenge', '阅读挑战'],
        ['easy', '轻松阅读'], ['deep', '深度理解']
      ])
      + '<div class="ar-strategy-note">' + esc(AR_STRATEGIES[f.strategy].rule) + '</div>'
      + '<div class="ai-label"><b>文章类型</b><span>可自动推荐</span></div>'
      + arChipsHTML('type', f.type, [
        ['auto', '自动推荐'], ['story', '故事'], ['science', '科普'],
        ['history', '历史'], ['biography', '人物传记'], ['argument', '议论文']
      ])
      + '<div class="ai-label"><b>文章主题</b><span>留空由 AI 推荐</span></div>'
      + '<input class="field" id="arTopicInput" maxlength="60" placeholder="选填，例如：退休教师重新规划生活" value="' + esc(f.topic) + '">'
      + '<button type="button" class="ar-adv-toggle" data-ar-act="adv-toggle">'
      + (adv ? '收起高级设置 ▴' : '高级设置：长度 / 难度 / 生词密度 / 标记 ▾') + '</button>'
      + '<div class="ar-adv' + (adv ? '' : ' hidden') + '" id="arAdvBox">'
      + '<div class="ai-label"><b>文章长度</b><span>自动按目标词数推荐</span></div>'
      + arChipsHTML('length', f.length, [['auto', '自动'], ['short', '短篇 300–400'], ['medium', '中篇 500–700'], ['long', '长篇 800–1200']])
      + '<div class="ai-label"><b>阅读难度</b><span>与生词密度分开</span></div>'
      + arChipsHTML('difficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']])
      + '<div class="ai-label"><b>生词密度</b><span>低 2–4% / 标准 4–7% / 高 7–10%</span></div>'
      + arChipsHTML('density', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']])
      + '<div class="set-row"><div class="set-label">目标词标记<div class="set-hint">'
      + '开启为词汇复习模式，关闭为阅读模式（阅读时可切换）</div></div>'
      + '<label class="switch"><input type="checkbox" id="arMarkSw"' + (f.mark ? ' checked' : '') + '><i></i></label></div>'
      + '</div>'
      + '<div class="sheet-actions">'
      + '<button type="button" class="btn primary wide" data-ar-act="start">获取今日词并生成方案</button>'
      + '<button type="button" class="btn soft" data-ar-act="refresh">刷新今日词</button>'
      + '<button type="button" class="btn ghost" data-ar-act="start-local" id="arLocalBtn">用本地生词本</button>'
      + '</div>'
      + '<div class="sheet-note">只读取墨墨今日词，不修改墨墨学习计划；API Key 与 Token 只存本机。</div>';
    sheetDirty = false;
    showSheet(html);
  }
  /* ---------------- UI:推荐方案 ---------------- */
  function arShowPlanSheet() {
    AR.minimized = false;
    hideBgPill('gen');
    var a = AR.analysis || {};
    var rec = a.recommended || {};
    var f = arActiveForm();
    var words = AR.targets && AR.targets.length ? AR.targets : arSelectedWords();
    var groups = AR.groups && AR.groups.length ? AR.groups : arGroupSplit(words);
    var typeOpts = [['auto', '自动推荐'], ['story', '故事'], ['science', '科普'], ['history', '历史'], ['biography', '人物传记'], ['argument', '议论文']];
    var cands = a.typeCandidates || [];
    var candHTML = '';
    if (cands.length) {
      candHTML = '<div class="ar-cands">' + cands.slice(0, 4).map(function (c, ci) {
        return '<div class="ar-cand' + (ci === 0 ? ' top' : '') + '"><span>' + esc(c.type) + '</span><b>' + Math.round(+c.score || 0) + '%</b>'
          + '<small>' + esc(c.reason || '') + '</small></div>';
      }).join('') + '</div>';
    }
    var hard = a.hardWords || [];
    var hardHTML = hard.length ? '<div class="set-hint">难融入词：' + hard.slice(0, 6).map(function (h) {
      return esc(h.word) + (h.reason ? '（' + esc(h.reason) + '）' : '');
    }).join('、') + '</div>' : '';
    var wordChips = '';
    for (var i = 0; i < words.length && i < 40; i++) {
      var w = words[i];
      wordChips += '<span class="ar-wchip" title="' + esc((w.learnedSense && w.learnedSense.text) || '') + '">'
        + esc(w.word) + '<i>' + esc(arSourceShort(w.source)) + '</i></span>';
    }
    var seriesHTML = '';
    if (groups.length > 1) {
      seriesHTML = '<div class="ai-label"><b>固定分组</b><span>'
        + words.length + ' 词 → ' + groups.length + ' 篇系列</span></div>'
        + '<div class="ar-series">' + groups.map(function (g, idx) {
          return '<div class="ar-series-row"><b>第 ' + (idx + 1) + ' 篇</b><span>' + esc(g.slice(0, 8).map(function (x) { return x.word; }).join('、'))
            + (g.length > 8 ? ' 等 ' + g.length + ' 词' : '') + '（' + g.length + ' 词）</span></div>';
        }).join('') + '</div>'
        + '<div class="set-hint">每篇固定 ' + AR_GROUP_MAX + ' 词（最后一篇为剩余词数），最多 ' + AR_MAX_GROUPS + ' 篇；分别规划、生成和复查，最后保存为一本系列文章。</div>';
    }
    var html = '<div class="sheet-grip"></div>'
      + '<div class="confirm-title">推荐方案</div>'
      + '<div class="ar-today">' + esc(arTodayLineHTML()) + '</div>'
      + '<div class="ai-label"><b>推荐类型</b><span>可修改</span></div>'
      + arChipsHTML('ptype', f.type !== 'auto' ? f.type : 'auto', typeOpts)
      + '<div class="set-hint">AI 推荐：' + esc(rec.type || '—') + (rec.titleDirection ? ' · 标题方向：' + esc(rec.titleDirection) : '') + '</div>'
      + candHTML
      + '<div class="ai-label"><b>文章主题</b><span>AI 推荐，可修改</span></div>'
      + '<input class="field" id="arPlanTopic" maxlength="60" placeholder="例如：' + esc(rec.topic || '一位退休教师重新规划生活') + '" value="' + esc(f.topic || rec.topic || '') + '">'
      + '<div class="set-hint">推荐主题：' + esc(rec.topic || '—') + (rec.narrative ? ' · 叙事：' + esc(rec.narrative) : '') + '</div>'
      + '<div class="ai-label"><b>长度 / 难度 / 生词密度 / 策略</b><span>按你的设置</span></div>'
      + '<div class="ar-plan-grid">'
      + '<div class="ar-opt-row"><span class="ar-opt-k">长度</span>'
      + arSegHTML('plength', f.length, [['auto', '自动'], ['short', '短'], ['medium', '中'], ['long', '长']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">难度</span>'
      + arSegHTML('pdifficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">生词密度</span>'
      + arSegHTML('pdensity', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']]) + '</div>'
      + '<div class="ar-opt-row"><span class="ar-opt-k">策略</span>'
      + arSegHTML('pstrategy', f.strategy, [['balanced', '均衡'], ['vocab', '强化'], ['challenge', '挑战'], ['easy', '轻松'], ['deep', '深度']]) + '</div>'
      + '</div>'
      + '<div class="set-hint">当前策略：' + esc(AR_STRATEGIES[f.strategy].label) + ' · '
      + (a.reason ? esc(a.reason) : '') + '</div>'
      + hardHTML
      + seriesHTML
      + '<div class="ai-label"><b>目标词（' + words.length + '）</b><span>来自你的选择</span></div>'
      + '<div class="ar-wlist">' + (wordChips || '<span class="set-hint">暂无</span>') + (words.length > 40 ? '<span class="ar-wchip">…</span>' : '') + '</div>'
      + '<div class="sheet-actions">'
      + '<button type="button" class="btn primary" data-ar-act="gen-plan">按此方案生成</button>'
      + '<button type="button" class="btn soft" data-ar-act="back-panel">修改参数</button>'
      + '<button type="button" class="btn ghost wide" data-ar-act="cancel">取消</button>'
      + '</div>';
    sheetDirty = false;
    showSheet(html);
  }
  function arSourceShort(s) {
    if (s === 'today_new') return '新学';
    if (s === 'today_review') return '复习';
    if (s === 'today_unfinished') return '待复习';
    if (s === 'local') return '本地';
    return '';
  }
  /* ---------------- UI:进度与结果 ---------------- */
  function arProgressHTML(text) {
    return '<div class="sheet-grip"></div><div class="busy-box">'
      + '<div class="spinner"></div><div class="busy-title">正在生成阅读文章</div>'
      + '<div class="busy-text" id="arProgressText">' + esc(text || '') + '</div>'
      + '<div class="ar-prog-acts">'
      + '<button type="button" class="btn soft small" data-ar-act="minimize">后台运行</button>'
      + '<button type="button" class="btn ghost small ar-cancel" data-ar-act="cancel">取消生成</button>'
      + '</div>'
      + '<div class="set-hint ar-prog-hint">可隐藏此界面继续阅读，完成后自动保存到 AI 阅读。</div>'
      + '</div>';
  }
  function arMetricsHTML(sw) {
    var m = sw.metrics || {};
    var rate = Math.round((+m.weightedRate || 0) * 10) / 10;
    var cov = Math.round((+m.coverage || 0) * 1000) / 10;
    return '<div class="ai-stats ar-stats">'
      + '<div><b>' + (+m.wordCount || 0) + '</b><span>词</span></div>'
      + '<div><b>' + (+m.paras || 0) + '</b><span>段</span></div>'
      + '<div><b>' + rate + '%</b><span>加权生词率</span></div>'
      + '<div><b>' + cov + '%</b><span>覆盖率</span></div>'
      + '</div>';
  }
  function arReviewSummaryHTML(rev, sw) {
    if (!rev) return '';
    var swIssues = (sw && sw.issues) || [];
    var hard = swIssues.some(function (x) { return x && x.level === 'error'; });
    var reviewHTML = '';
    if (rev.error) {
      reviewHTML = '<div class="ar-review warn">AI 复查未完成：' + esc(String(rev.error).slice(0, 120)) + '（文章已保留）</div>';
    } else {
      var parts = [];
      parts.push('AI 复查：' + (rev.verdict === 'pass' ? '通过' : (rev.verdict === 'minor_fix' ? '建议局部修改' : (rev.verdict === 'major_fix' ? '建议较大修改' : esc(String(rev.verdict || ''))))));
      if (rev.grammar && rev.grammar.ok === false && rev.grammar.issues && rev.grammar.issues.length) {
        parts.push('语法问题 ' + rev.grammar.issues.length + ' 处');
      }
      if (rev.coherence && rev.coherence.score) parts.push('连贯 ' + rev.coherence.score + ' 分');
      if (rev.learningValue && rev.learningValue.score) parts.push('学习价值 ' + rev.learningValue.score + ' 分');
      reviewHTML = '<div class="ar-review' + (hard ? ' warn' : '') + '">' + esc(parts.join(' · ')) + '</div>';
    }
    var html = reviewHTML;
    if (swIssues.length) {
      html += '<div class="ar-issues ar-sw-issues">'
        + '<div class="ar-issues-title">软件预检 · ' + swIssues.length + ' 项提示</div>'
        + swIssues.slice(0, 5).map(function (x) {
          var lvl = x && x.level === 'error' ? 'err' : 'warn';
          return '<div class="ar-issue ' + lvl + '">· ' + esc(typeof x === 'string' ? x : (x.msg || '')) + '</div>';
        }).join('') + '</div>';
    }
    var gIssues = rev.grammar && rev.grammar.issues ? rev.grammar.issues : [];
    if (gIssues.length) {
      html += '<div class="ar-issues ar-ai-issues">'
        + '<div class="ar-issues-title">AI 复查建议</div>'
        + gIssues.slice(0, 5).map(function (x) {
          return '<div class="ar-issue">· ' + esc(typeof x === 'string' ? x : (x.msg || '')) + '</div>';
        }).join('') + '</div>';
    }
    if (rev.learningValue && rev.learningValue.comment) {
      html += '<div class="set-hint">' + esc(rev.learningValue.comment) + '</div>';
    }
    return html;
  }
  function arTargetSummaryHTML(sw) {
    var list = sw.targetDetails || [];
    var used = [], unused = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].used) used.push(list[i]);
      else unused.push(list[i]);
    }
    var html = '<div class="ar-targets">'
      + '<div class="set-hint">目标词：已用 ' + used.length + ' / ' + list.length + '</div>';
    if (used.length) {
      html += '<div class="ar-wlist">' + used.slice(0, 20).map(function (d) {
        return '<span class="ar-wchip ok">' + esc(d.word) + '<i>' + d.occurrences.length + '次</i></span>';
      }).join('') + '</div>';
    }
    if (unused.length) {
      html += '<div class="set-hint">未使用：' + unused.slice(0, 12).map(function (d) {
        return esc(d.word) + (d.unusedReason ? '（' + esc(d.unusedReason) + '）' : '');
      }).join('、') + '</div>';
    }
    return html + '</div>';
  }
  function arShowResultSheet() {
    var d = AR.draft;
    if (!d) return;
    AR.minimized = false;
    hideBgPill('gen');
    var html = '<div class="sheet-grip"></div>';
    if (d.series && d.parts && d.parts.length) {
      html += '<div class="confirm-title ar-result-title">' + esc(d.seriesTitle || ('系列阅读（' + d.parts.length + ' 篇）')) + '</div>';
      html += '<div class="set-hint">已按每篇最多 ' + AR_GROUP_MAX + ' 词分成 ' + d.parts.length + ' 篇系列文章'
        + (AR.autoSaved ? '，已自动保存到 AI 阅读' : '') + '，在阅读器里可逐篇阅读。</div>';
      for (var pi = 0; pi < d.parts.length; pi++) {
        var p = d.parts[pi];
        var psw = p.software || { metrics: {}, issues: [], targetDetails: [] };
        var prev = p.aiReport;
        html += '<div class="ar-series-part">'
          + '<div class="ar-series-head"><b>第 ' + (pi + 1) + ' 篇</b><span>' + esc((p.article && p.article.title) || p.title || '') + '</span></div>'
          + arMetricsHTML(psw)
          + arReviewSummaryHTML(prev, psw)
          + arTargetSummaryHTML(psw)
          + '</div>';
      }
    } else {
      var sw = d.software || AR.software || { metrics: {}, issues: [], targetDetails: [] };
      var rev = d.aiReport || AR.aiReport;
      var patch = d.patchInfo || AR.patchInfo;
      var title = d.title || arArticleTitle(d.article);
      var patchHTML = patch && patch.applied && patch.applied.length
        ? '<div class="set-hint">已应用局部修正 ' + patch.applied.length + ' 处</div>' : '';
      html += '<div class="confirm-title ar-result-title">' + esc(title || '（无标题）') + '</div>'
        + (AR.autoSaved ? '<div class="set-hint">已自动保存到 AI 阅读。</div>' : '')
        + arMetricsHTML(sw)
        + arReviewSummaryHTML(rev, sw)
        + patchHTML
        + arTargetSummaryHTML(sw);
    }
    html += '<div class="sheet-actions">'
      + '<button type="button" class="btn primary" data-ar-act="save">开始阅读</button>'
      + '<button type="button" class="btn soft" data-ar-act="rewrite">重写一次</button>'
      + '<button type="button" class="btn ghost wide" data-ar-act="discard">放弃</button>'
      + '</div>';
    sheetDirty = false;
    showSheet(html);
  }
  // 写入书库(books, kind:'epi' + aiReading 字段)与生成记忆;不负责关闭/跳转,供自动保存与手动保存共用。
  function arPersistDraft(d) {
    if (!d) return Promise.reject(new Error('没有可保存的草稿'));
    var isSeries = !!(d.series && d.parts && d.parts.length);
    var firstSw = (isSeries ? (d.parts[0] && d.parts[0].software) : d.software) || {};
    var firstRev = (isSeries ? (d.parts[0] && d.parts[0].aiReport) : d.aiReport) || {};
    var firstPlan = (isSeries ? (d.parts[0] && d.parts[0].plan) : (d.plan || AR.plan)) || {};
    var m = firstSw.metrics || {};
    var totalWords = 0, totalParas = 0, rateSum = 0, covSum = 0;
    var partMetrics = [];
    if (isSeries) {
      for (var mi = 0; mi < d.parts.length; mi++) {
        var pmm = (d.parts[mi].software && d.parts[mi].software.metrics) || {};
        partMetrics.push(pmm);
        totalWords += +pmm.wordCount || 0;
        totalParas += +pmm.paras || 0;
        rateSum += +pmm.weightedRate || 0;
        covSum += +pmm.coverage || 0;
      }
    }
    if (isSeries && d.parts.length) {
      m = {
        wordCount: totalWords,
        paras: totalParas,
        weightedRate: Math.round(rateSum / d.parts.length * 10) / 10,
        extraUnknownRate: 0,
        coverage: Math.round(covSum / d.parts.length * 1000) / 1000,
        length: m.length,
        lengthRange: m.lengthRange
      };
    }
    var params = d.params || {};
    var details = [];
    if (isSeries) {
      for (var pi = 0; pi < d.parts.length; pi++) {
        var pd = (d.parts[pi].software && d.parts[pi].software.targetDetails) || [];
        for (var pj = 0; pj < pd.length; pj++) {
          var copy = arClone(pd[pj]);
          copy.part = pi + 1;
          details.push(copy);
        }
      }
    } else {
      details = firstSw.targetDetails || [];
    }
    var meta = {
      mark: +params.mark === 0 ? 0 : 1,
      strategy: params.strategy || 'balanced',
      type: firstPlan.chosenType || (AR.analysis && AR.analysis.recommended && AR.analysis.recommended.type) || '',
      topic: firstPlan.topic || params.topic || '',
      style: firstPlan.narrative || '',
      narrative: firstPlan.narrative || '',
      length: firstPlan.length || m.length || 'short',
      difficulty: firstPlan.difficulty || params.difficulty || 'moderate',
      density: params.density || 'standard',
      wordCount: +m.wordCount || 0,
      paras: +m.paras || 0,
      weightedRate: +m.weightedRate || 0,
      extraUnknownRate: +m.extraUnknownRate || 0,
      coverage: +m.coverage || 0,
      model: aiModel(),
      dayKey: d.dayKey || todayKey(),
      createdAt: Date.now()
    };
    if (isSeries) {
      meta.series = true;
      meta.parts = d.parts.length;
    }
    var usedTargets = [], unusedTargets = [];
    for (var i = 0; i < details.length; i++) {
      if (details[i].used) usedTargets.push(details[i].word);
      else unusedTargets.push({ word: details[i].word, reason: details[i].unusedReason || '' });
    }
    var memId = 'mem-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36);
    var bookTitle = isSeries ? (d.seriesTitle || '系列阅读') : (d.title || meta.topic || 'AI 阅读文章');
    var summary = (isSeries ? '系列阅读 ' + d.parts.length + ' 篇' : (meta.type || '文章')) + '：' + (meta.topic || bookTitle)
      + '；使用目标词 ' + usedTargets.length + '/' + details.length + ' 个';
    if (unusedTargets.length) summary += '；未融入：' + unusedTargets.slice(0, 5).map(function (x) { return x.word; }).join('、');
    var chapters = [];
    if (isSeries) {
      for (var ci = 0; ci < d.parts.length; ci++) {
        var pp = d.parts[ci];
        var pt = (pp.article && pp.article.title) || ('第 ' + (ci + 1) + ' 篇');
        chapters.push({ t: '第 ' + (ci + 1) + ' 篇 · ' + pt, paras: arParas(pp.article) });
      }
    } else {
      chapters.push({ t: bookTitle, paras: arParas(d.article) });
    }
    var report = {
      software: { metrics: m, issues: firstSw.issues || [], length: m.length, lengthRange: m.lengthRange },
      ai: firstRev
    };
    if (isSeries) {
      report.parts = d.parts.map(function (pp, idx) {
        var psw = pp.software || {};
        var pm = psw.metrics || {};
        return {
          index: idx + 1,
          title: (pp.article && pp.article.title) || '',
          metrics: pm,
          issues: psw.issues || [],
          ai: pp.aiReport || null,
          patchInfo: pp.patchInfo || null
        };
      });
    }
    var book = {
      id: 'ep-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 1e4).toString(36),
      kind: 'epi', level: 0,
      title: bookTitle,
      added: Date.now(),
      targets: (d.targets || []).map(function (t) { return t.word; }),
      aiReading: true,
      meta: meta,
      targetDetails: details,
      report: report,
      chapters: chapters,
      memoryId: memId,
      dayKey: d.dayKey || todayKey()
    };
    var mem = {
      id: memId, dayKey: d.dayKey || todayKey(), createdAt: Date.now(),
      title: book.title, type: meta.type, topic: meta.topic, style: meta.style,
      narrative: meta.narrative, summary: summary,
      usedTargets: usedTargets, unusedTargets: unusedTargets,
      strategy: meta.strategy, difficulty: meta.difficulty, model: meta.model
    };
    return idbPut('books', book).then(function () {
      BOOKS.push(book);
      rebuildA();
      saveNow();
      AR.savedBook = book;
      arMemoryAdd(mem).catch(function () {});
      return book;
    });
  }
  // 生成完自动保存进 AI 阅读,用户无需再点保存。
  function arAutoSaveDraft(d) {
    if (!d) return Promise.resolve(null);
    if (AR.savedBook && AR.autoSaved) return Promise.resolve(AR.savedBook);
    return arPersistDraft(d).then(function (book) {
      AR.autoSaved = true;
      return book;
    });
  }
  // 放弃/重写时删除刚自动保存的文章与对应记忆。
  function arRemoveAutoSaved(book) {
    if (!book || !book.id) return Promise.resolve();
    var removed = false;
    for (var i = 0; i < BOOKS.length; i++) {
      if (BOOKS[i] && BOOKS[i].id === book.id) { BOOKS.splice(i, 1); i--; removed = true; }
    }
    if (removed) { rebuildA(); saveNow(); }
    var jobs = [idbDel('books', book.id).catch(function () {})];
    if (book.memoryId) jobs.push(idbDel('genmem', book.memoryId).catch(function () {}));
    return Promise.all(jobs);
  }
  // 保存草稿:已自动保存的直接打开阅读器;否则写库后打开。
  function arSaveDraft() {
    var d = AR.draft;
    var book = AR.savedBook;
    var stem;
    if (book && AR.autoSaved && A_MAP && A_MAP['ib:' + book.id + ':0']) {
      var params0 = (d && d.params) || AR.userParams || {};
      AR.draft = null;
      closeSheet();
      stem = 'ib:' + book.id + ':0';
      AR.markMode[stem] = params0.mark === 0 ? 0 : 1;
      openReader(stem);
      return;
    }
    if (!d) return;
    arPersistDraft(d).then(function (saved) {
      var params = d.params || {};
      AR.draft = null;
      AR.savedBook = saved;
      closeSheet();
      var s2 = 'ib:' + saved.id + ':0';
      AR.markMode[s2] = params.mark === 0 ? 0 : 1;
      openReader(s2);
      var isSeries = !!(d.series && d.parts && d.parts.length);
      notify(isSeries ? ('已保存 ' + d.parts.length + ' 篇系列文章') : '已保存到 AI 阅读');
    }).catch(function (err) {
      showErrorSheet('没存进去', (err && err.message) || '本地书库写入失败');
    });
  }
  function arDiscard() {
    var book = (AR.autoSaved && AR.savedBook) ? AR.savedBook : null;
    if (book) arRemoveAutoSaved(book).catch(function () {});
    AR.draft = null;
    AR.savedBook = null;
    AR.autoSaved = false;
    AR.phase = 'idle';
    closeSheet();
    notify(book ? '已放弃这篇草稿（已从 AI 阅读移除）' : '已放弃这篇草稿');
  }
  /* ---------------- 阅读器:目标词标记与语境 ---------------- */
  function arAiBook() {
    if (!readerStem) return null;
    var b = bookOf(readerStem);
    if (b && b.aiReading) return b;
    return null;
  }
  // 当前章的序号(0 开始);不是书内文章返回 -1。
  function arReaderChapterIdx() {
    var m = /^ib:(.+):(\d+)$/.exec(String(readerStem || ''));
    return m ? (+m[2]) : -1;
  }
  // 系列书的 targetDetails 带 part(1 开始),阅读器按当前章取词,避免跨篇混用。
  function arSeriesHasParts(book) {
    var list = (book && book.targetDetails) || [];
    for (var i = 0; i < list.length; i++) if (list[i] && list[i].part) return true;
    return false;
  }
  function arBookTargetDetails(book, chapterIdx) {
    var list = (book && book.targetDetails) || [];
    if (!arSeriesHasParts(book)) return list;
    var out = [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && (+list[i].part || 0) === chapterIdx + 1) out.push(list[i]);
    }
    return out;
  }
  function arTargetHeads(book, chapterIdx) {
    var map = {};
    var idx = chapterIdx === undefined ? arReaderChapterIdx() : chapterIdx;
    if (arSeriesHasParts(book)) {
      var partList = arBookTargetDetails(book, idx);
      for (var i = 0; i < partList.length; i++) {
        if (partList[i] && partList[i].head) map[partList[i].head] = 1;
      }
      return map;
    }
    var list = (book && book.targetDetails) || [];
    for (var j = 0; j < list.length; j++) {
      if (list[j] && list[j].head) map[list[j].head] = 1;
    }
    var ws = (book && book.targets) || [];
    for (var k = 0; k < ws.length; k++) {
      var h = headOf(String(ws[k] || '').toLowerCase());
      if (h) map[h] = 1;
    }
    return map;
  }
  // 当前正在读的 AI 文章的目标词头集合(阅读器标记用)。
  function arCurrentTargetHeads() {
    var b = arAiBook();
    if (!b) return null;
    return arTargetHeads(b, arReaderChapterIdx());
  }
  function arMarkOn() {
    if (!readerStem) return false;
    var st = AR.markMode[readerStem];
    if (st === undefined) {
      var b = arAiBook();
      st = b && b.meta && +b.meta.mark === 0 ? 0 : 1;
      if (b && b.meta && b.meta.mark !== undefined) st = +b.meta.mark === 0 ? 0 : 1;
      AR.markMode[readerStem] = st;
    }
    return st === 1;
  }
  function arSetMark(on) {
    if (!readerStem) return;
    var next = on ? 1 : 0;
    if (arMarkOn() === !!next) return;
    AR.markMode[readerStem] = next;
    renderReader(readerStem, true);
    notify(next ? '已切换到词汇复习模式' : '已切换到阅读模式');
  }
  function arToggleMark() {
    if (!readerStem) return;
    arSetMark(!arMarkOn());
  }
  // 阅读器里的模式切换(仅 AI 阅读文章):放在标题下方,一眼能看到。
  function arReaderTopExtra(art) {
    var b = arAiBook();
    if (!b) return '';
    var on = arMarkOn();
    return '<div class="ar-mode-bar">'
      + '<div class="ar-mode-seg" role="group" aria-label="阅读模式切换">'
      + '<button type="button" class="' + (on ? '' : 'on') + '" data-act="ar-mode" data-v="0">阅读模式</button>'
      + '<button type="button" class="' + (on ? 'on' : '') + '" data-act="ar-mode" data-v="1">词汇复习模式</button>'
      + '</div></div>';
  }
  // 目标词在正文里的上下文(所在句、文中含义、目标释义)。
  function arTargetContext(head) {
    var b = arAiBook();
    if (!b) return null;
    var list = arBookTargetDetails(b, arReaderChapterIdx());
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].head === head) return list[i];
    }
    return null;
  }
  function arContextHTML(head, sentence) {
    var ctx = arTargetContext(head);
    if (!ctx) return '';
    var ls = ctx.learnedSense || null;
    var conf = ls ? (ls.confidence || 'unknown') : 'unknown';
    var learnHTML = ls && ls.text
      ? '<div class="ar-ctx-row"><span class="ar-ctx-k">学习释义</span><span class="ar-ctx-v">'
        + esc((ls.pos ? ls.pos + ' ' : '') + ls.text) + '</span>'
        + '<span class="ar-ctx-tag">' + esc(arConfidenceLabel(conf)) + '</span></div>'
      : '<div class="ar-ctx-row"><span class="ar-ctx-k">学习释义</span><span class="ar-ctx-v muted">未记录</span></div>';
    var forms = (ctx.forms || []).join('、');
    var senseInText = '';
    if (sentence) {
      var occ = ctx.occurrences || [];
      for (var oi = 0; oi < occ.length; oi++) {
        if (occ[oi] && occ[oi].sentence && sentence.indexOf(occ[oi].sentence.slice(0, 24)) >= 0) {
          senseInText = String(occ[oi].sense || '');
          break;
        }
      }
      if (!senseInText && occ.length && occ[0]) senseInText = String(occ[0].sense || '');
      if (!senseInText) {
        var reSave2 = WORD_RE.lastIndex;
        try {
          var g2 = guessPos(sentence, head);
          if (g2 && ls && ls.text) senseInText = POS_NAME[g2] ? '文中作' + POS_NAME[g2] : '';
        } catch (e2) { /* ignore */ }
        WORD_RE.lastIndex = reSave2;
      }
    }
    return '<div class="ar-ctx"><div class="ar-ctx-title">本文语境</div>'
      + learnHTML
      + (senseInText ? '<div class="ar-ctx-row"><span class="ar-ctx-k">文中含义</span><span class="ar-ctx-v">' + esc(senseInText) + '</span></div>' : '')
      + (forms ? '<div class="ar-ctx-row"><span class="ar-ctx-k">文中词形</span><span class="ar-ctx-v">' + esc(forms) + '</span></div>' : '')
      + (sentence ? '<div class="ar-ctx-row"><span class="ar-ctx-k">所在句</span><span class="ar-ctx-v">' + esc(sentence) + '</span></div>' : '')
      + (ctx.used ? '' : '<div class="ar-ctx-row"><span class="ar-ctx-k">提示</span><span class="ar-ctx-v muted">这个词未在本文出现</span></div>')
      + '</div>';
  }
  // 历史列表:AI 阅读文章(按日期、标题、类型、词数、覆盖率)。
  function arBooks() {
    return BOOKS.filter(function (b) { return b && (b.aiReading || b.kind === 'epi'); })
      .sort(function (a, b) { return (+b.added || 0) - (+a.added || 0); });
  }
  function arRenderHistory() {
    current = 'ar-history';
    activeTab('me');
    setTop('AI 阅读文章', { back: true });
    var list = arBooks();
    if (!list.length) {
      $('#view').innerHTML = '<div class="empty">还没有 AI 阅读文章<br>'
        + '<span class="tiny">点阅读页右上角「AI」或从「我的」页生成一篇</span>'
        + '<div style="margin-top:14px"><button class="btn small" data-act="ar-open">去生成</button></div></div>';
      return;
    }
    var html = '';
    for (var i = 0; i < list.length; i++) {
      var b = list[i], meta = b.meta || {};
      var d = new Date(+b.added || Date.now());
      var chs = b.chapters || [];
      var allDone = chs.length > 0;
      for (var di = 0; di < chs.length; di++) {
        if (!(S.articles['ib:' + b.id + ':' + di] || {}).done) { allDone = false; break; }
      }
      var wc = +meta.wordCount || 0;
      if (!wc) {
        for (var wci = 0; wci < chs.length; wci++) {
          wc += wordsOf(((chs[wci] || {}).paras || []).join(' '));
        }
      }
      var info = wc + ' 词';
      if (meta.type) info += ' · ' + meta.type;
      else if (b.topic) info += ' · ' + b.topic;
      if (meta.series && +meta.parts > 1) info += ' · ' + meta.parts + ' 篇';
      info += ' · ' + (d.getMonth() + 1) + '-' + d.getDate();
      if (meta.coverage) info += ' · 覆盖 ' + Math.round((+meta.coverage) * 100) + '%';
      if (allDone) info += ' · 已读完';
      html += '<button class="fan-row" data-act="ar-open-book" data-id="' + esc(b.id) + '">'
        + '<span class="fan-dot' + (allDone ? ' done' : '') + '"></span>'
        + '<span class="grow"><b>' + esc(b.title || 'AI 阅读文章') + '</b><small>' + esc(info) + '</small></span>'
        + '<span class="chev">›</span></button>';
    }
    $('#view').innerHTML = '<div class="fan-list">' + html + '</div>';
  }
  function arOpenBook(id) {
    var stem = 'ib:' + id + ':0';
    if (!A_MAP[stem]) { notify('这篇文章不在本机'); return; }
    openReader(stem);
  }
  /* ---------------- 事件处理 ---------------- */
  function arHandleAct(act) {
    var a = act.dataset.arAct;
    var f = arActiveForm();
    if (a === 'adv-toggle') {
      AR.advancedOpen = !AR.advancedOpen;
      arShowPanelSheet();
      return true;
    }
    if (a === 'minimize') { arMinimizeProgress(); return true; }
    if (a === 'sel-detail-toggle') {
      S.settings.ai_read_sel_detail = +S.settings.ai_read_sel_detail ? 0 : 1;
      saveNow();
      arSelSyncUI();
      return true;
    }
    if (a === 'sel-rare-toggle') {
      S.settings.ai_read_sel_rare_open = +S.settings.ai_read_sel_rare_open ? 0 : 1;
      saveNow();
      arSelSyncUI();
      return true;
    }
    if (a === 'sel-all') { arSelAll(); arSelSyncUI(); return true; }
    if (a === 'sel-none') { arSelNone(); arSelSyncUI(); return true; }
    if (a === 'sel-random') {
      var selNow = arSelEnsure();
      var totalNow = (AR.words || []).length;
      var maxNow = Math.min(totalNow, AR_MAX_WORDS);
      // 随机选词:默认抽 24 词(不足 24 取全部);用户自己调过数量则按当前数量随机。
      var wantN = (selNow.touched && selNow.seq.length && selNow.seq.length < maxNow)
        ? selNow.seq.length : Math.min(maxNow, AR_SELECT_DEFAULT);
      arSelRandom(wantN);
      arSelSyncUI();
      return true;
    }
    if (a === 'refresh') {
      arRefreshWordsForPanel(true);
      return true;
    }
    if (a === 'start-local') {
      AR.useLocal = true;
      AR.targets = null;
      AR.sel = null;
      arStartFlow(false, true);
      return true;
    }
    if (a === 'start') {
      var topic = $('#arTopicInput');
      if (topic) f.topic = topic.value.trim();
      arPersistForm(f);
      AR.targets = null;
      if ((AR.words || []).length && !arSelectedWords().length) {
        showErrorSheet('还没选词', '请先在面板里勾选至少 1 个词，或点「随机选词」。');
        return true;
      }
      arStartFlow(false, AR.useLocal);
      return true;
    }
    if (a === 'back-panel') {
      arShowPanelSheet();
      return true;
    }
    if (a === 'gen-plan') {
      var pt = $('#arPlanTopic');
      if (pt) f.topic = pt.value.trim();
      if (!f.topic && AR.analysis && AR.analysis.recommended) f.topic = AR.analysis.recommended.topic || '';
      arPersistForm(f);
      arGenerateFlow(arParamsFromForm(f), false);
      return true;
    }
    if (a === 'cancel') {
      if (AR.phase === 'idle' || AR.phase === 'done') { closeSheet(); return true; }
      arCancel();
      return true;
    }
    if (a === 'save') { arSaveDraft(); return true; }
    if (a === 'rewrite') { arRewrite(); return true; }
    if (a === 'discard') { arDiscard(); return true; }
    if (a === 'ai-endpoint-save') { arSaveEndpoint(); return true; }
    if (a === 'ai-endpoint-cancel') { closeSheet(); return true; }
    return false;
  }
  function arHandleSeg(btn) {
    var kind = btn.dataset.arSeg, v = btn.dataset.v;
    var f = arActiveForm();
    if (kind === 'plength') f.length = v;
    else if (kind === 'pdifficulty') f.difficulty = v;
    else if (kind === 'pdensity') f.density = v;
    else if (kind === 'pstrategy') f.strategy = v;
    else if (kind.charAt(0) === 's') {
      // 设置页默认值:就地改存档并更新选中态。
      if (!arSaveSetting(kind, v)) return false;
      var group = btn.parentNode;
      if (group) {
        var all = group.querySelectorAll('[data-ar-seg="' + kind + '"]');
        for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === btn);
      }
      return true;
    }
    else return false;
    arShowPlanSheet();
    return true;
  }
  function arHandleChip(btn) {
    var kind = btn.dataset.arChip, v = btn.dataset.v;
    var f = arActiveForm();
    if (kind === 'strategy') f.strategy = v;
    else if (kind === 'type') f.type = v;
    else if (kind === 'length') f.length = v;
    else if (kind === 'difficulty') f.difficulty = v;
    else if (kind === 'density') f.density = v;
    else if (kind === 'ptype') f.type = v;
    else return false;
    if (kind === 'ptype') { arShowPlanSheet(); return true; }
    if (kind === 'type') { arShowPanelSheet(); return true; }
    // 面板里的 chip:就地更新选中态,不改写整块面板。
    var group = btn.parentNode;
    if (group) {
      var all = group.querySelectorAll('[data-ar-chip="' + kind + '"]');
      for (var i = 0; i < all.length; i++) all[i].classList.toggle('on', all[i] === btn);
    }
    if (kind === 'strategy') {
      var note = document.querySelector('.ar-strategy-note');
      if (note && AR_STRATEGIES[v]) note.textContent = AR_STRATEGIES[v].rule;
    }
    return true;
  }
  function arHandleSelChange(head, checked) {
    var sel = arSelEnsure();
    if (checked) {
      if (!sel.picked[head]) {
        if (sel.seq.length >= AR_MAX_WORDS) {
          notify('最多选 ' + AR_MAX_WORDS + ' 词（' + AR_MAX_GROUPS + ' 篇 × ' + AR_GROUP_MAX + ' 词），请先取消其他词');
          arSelSyncUI();
          return false;
        }
        sel.picked[head] = 1; sel.seq.push(head);
      }
    } else if (sel.picked[head]) {
      delete sel.picked[head];
      var idx = sel.seq.indexOf(head);
      if (idx >= 0) sel.seq.splice(idx, 1);
    }
    sel.count = sel.seq.length;
    sel.touched = true;
    arSelSyncUI();
    return true;
  }
  function arHandleSelRange(val) {
    arSelApplyCount(val);
    arSelSyncUI();
    return true;
  }
  // 面板里的勾选与滑块不冒泡到点击委托,单独挂 change/input。
  var arSheetEl = $('#sheet');
  if (arSheetEl) {
    arSheetEl.addEventListener('change', function (e) {
      var t = e.target;
      if (!t) return;
      if (t.dataset && t.dataset.arSelHead) {
        arHandleSelChange(t.dataset.arSelHead, !!t.checked);
        return;
      }
      if (t.id === 'arMarkSw') {
        var f = arActiveForm();
        f.mark = t.checked ? 1 : 0;
        arPersistForm(f);
        return;
      }
      if (t.id === 'arMarkSw2') {
        var f2 = arActiveForm();
        f2.mark = t.checked ? 1 : 0;
        arPersistForm(f2);
        return;
      }
    });
    arSheetEl.addEventListener('input', function (e) {
      var t = e.target;
      if (t && t.dataset && t.dataset.arRange === 'sel') {
        arHandleSelRange(t.value);
      }
    });
  }
  /* ---------------- 设置页:AI 阅读默认值 ---------------- */
  function arSettingsHTML() {
    var st = S.settings;
    var f = arFormDefaults();
    return '<div class="card"><div class="card-title">AI 阅读文章</div>'
      + '<div class="set-row"><div class="set-label">默认生成策略<div class="set-hint">'
      + esc(AR_STRATEGIES[f.strategy].label) + '</div></div>'
      + arSegHTML('sstrategy', f.strategy, [
        ['balanced', '均衡'], ['vocab', '强化'], ['challenge', '挑战'],
        ['easy', '轻松'], ['deep', '深度']
      ]) + '</div>'
      + '<div class="set-row"><div class="set-label">默认长度<div class="set-hint">'
      + (f.length === 'auto' ? '自动' : esc(AR_LEN[f.length].label)) + '</div></div>'
      + arSegHTML('slength', f.length, [['auto', '自动'], ['short', '短'], ['medium', '中'], ['long', '长']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认难度<div class="set-hint">'
      + esc(AR_DIFFICULTY[f.difficulty]) + '</div></div>'
      + arSegHTML('sdifficulty', f.difficulty, [['easy', '简单'], ['moderate', '适中'], ['challenge', '挑战']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认生词密度<div class="set-hint">'
      + esc(AR_DENSITY[f.density].label) + ' ' + AR_DENSITY[f.density].min + '%–' + AR_DENSITY[f.density].max + '%</div></div>'
      + arSegHTML('sdensity', f.density, [['low', '低'], ['standard', '标准'], ['high', '高']])
      + '</div>'
      + '<div class="set-row"><div class="set-label">默认目标词标记<div class="set-hint">'
      + (f.mark ? '词汇复习模式' : '阅读模式') + '</div></div>'
      + '<label class="switch"><input type="checkbox" id="arMarkSw2"' + (f.mark ? ' checked' : '') + '><i></i></label></div>'
      + '<div class="set-row"><div class="set-label">历史文章<div class="set-hint">'
      + arBooks().length + ' 篇 · 只存本机</div></div>'
      + '<button class="btn small soft" data-act="ar-history">查看</button></div>'
      + '<div class="set-row"><div class="set-label">生成缓存<div class="set-hint">分析、方案与文章结果会缓存，重复参数不重复请求</div></div>'
      + '<button class="btn small soft" data-act="ar-clear-cache">清空</button></div>'
      + '<div class="set-hint">墨墨只读取今日词汇，不写入墨墨学习计划；API Key 与墨墨 Token 都不进导出存档。</div>'
      + '</div>';
  }
  function arSaveSetting(kind, v) {
    var st = S.settings;
    if (kind === 'sstrategy') st.ai_read_strategy = v;
    else if (kind === 'slength') st.ai_read_len = v;
    else if (kind === 'sdifficulty') st.ai_read_difficulty = v;
    else if (kind === 'sdensity') st.ai_read_density = v;
    else return false;
    normalizeAiReadSettings();
    saveNow();
    return true;
  }
  function arEndpointSheet() {
    sheetDirty = false;
    showSheet('<div class="sheet-grip"></div>'
      + '<div class="confirm-title">AI 接口地址</div>'
      + '<div class="confirm-text">填 OpenAI 兼容的 Base URL（会自动拼 /chat/completions），'
      + '也可以直接填完整端点。只支持 https。</div>'
      + '<input class="field" id="arBaseInput" maxlength="120" spellcheck="false"'
      + ' placeholder="https://api.deepseek.com/v1" value="' + esc(aiBaseUrl()) + '">'
      + '<input class="field" id="arModelInput" maxlength="60" spellcheck="false"'
      + ' placeholder="deepseek-chat" value="' + esc(aiModel()) + '">'
      + '<div class="sheet-actions">'
      + '<button class="btn soft" data-ar-act="ai-endpoint-save">保存</button>'
      + '<button class="btn ghost" data-ar-act="ai-endpoint-cancel">取消</button>'
      + '</div>'
      + '<div class="sheet-note">只改接口和模型，API Key 仍用「AI API Key」里那一个。</div>');
  }
  function arSaveEndpoint() {
    var baseEl = $('#arBaseInput'), modelEl = $('#arModelInput');
    var base = baseEl ? baseEl.value.trim() : '';
    var model = modelEl ? modelEl.value.trim() : '';
    if (base && !/^https:\/\//i.test(base)) { notify('接口地址只支持 https'); return; }
    if (model && !/^[A-Za-z0-9._:-]+$/.test(model)) { notify('模型名里有奇怪的字符'); return; }
    if (base) S.settings.ai_base_url = base;
    if (model) S.settings.ai_model = model;
    normalizeAiReadSettings();
    saveNow();
    closeSheet();
    if (current === 'set-data') renderDataSettings();
    notify('接口地址已保存');
  }

  /* ---------------- 测试钩子(只读,供探针调用) ---------------- */
  window.__ar = {
    state: function () {
      return {
        phase: AR.phase, calls: AR.calls, dayKey: AR.dayKey,
        wordCount: (AR.words || []).length, counts: AR.counts,
        targetCount: (AR.targets || []).length, groupCount: (AR.groups || []).length,
        groupSource: AR.groupSource || '',
        selectedCount: AR.sel ? (AR.sel.seq || []).length : 0,
        hasAnalysis: !!AR.analysis, hasPlan: !!AR.plan, hasDraft: !!AR.draft,
        useLocal: !!AR.useLocal, error: AR.error
      };
    },
    words: function () { return arClone(AR.words || []); },
    targets: function () { return arClone(arCurrentTargets()); },
    sel: function () { return arClone(arSelEnsure()); },
    select: function (heads) {
      var sel = arSelEnsure();
      var want = {};
      for (var i = 0; i < (heads || []).length; i++) want[String(heads[i] || '').toLowerCase()] = 1;
      sel.picked = {}; sel.seq = [];
      for (var j = 0; j < (AR.words || []).length; j++) {
        var h = AR.words[j].head;
        if (want[h]) { sel.picked[h] = 1; sel.seq.push(h); }
      }
      sel.count = sel.seq.length;
      sel.touched = true;
      return arClone(sel);
    },
    groups: function () {
      var gs = arGroupsFor(arCurrentTargets());
      return gs.map(function (g) { return g.map(function (w) { return w.word; }); });
    },
    groupSource: function () { return AR.groupSource || 'local'; },
    groupThemes: function () { return (AR.groupMeta || []).map(function (m) { return (m && m.theme) || ''; }); },
    analysis: function () { return arClone(AR.analysis || null); },
    plan: function () { return arClone(AR.plan || null); },
    draft: function () { return arClone(AR.draft || null); },
    software: function () { return arClone(AR.software || null); },
    report: function () { return arClone(AR.aiReport || null); },
    form: function () { return arClone(arActiveForm()); },
    setForm: function (patch) {
      var f = arActiveForm();
      for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) f[k] = patch[k];
      return arClone(f);
    },
    today: function () { return arMmTodayWords(false); },
    normalize: function (day) { return arMmNormalizeToday(day || {}, day && day.dayKey); },
    weight: function (raw, local) { return arFamiliarity(raw || {}, local || null, todayKey()); },
    buildWord: function (raw) { return arBuildWord(raw || {}, { dayKey: todayKey() }); },
    senses: function (head) { return arParseSenses(headOf(String(head || ''))); },
    rate: function (article, targets, opts) { return arWeightedRate(article, targets || [], opts || {}); },
    coverage: function (article, targets, opts) { return arCoverage(article, targets || [], opts || {}); },
    check: function (article, targets, params, opts) {
      return arCheckArticle(article, targets || [], params || {}, opts || {});
    },
    budget: function (params, targets) { return arBudget(params || {}, targets || []); },
    applyFixes: function (article, fixes) { return arApplyFixes(article, fixes || []); },
    memory: function () { return arMemoryRead(); },
    clearCache: function () { return arCacheClear(); },
    open: function () { arOpenPanel(); return true; },
    start: function (opts) {
      AR.useLocal = !!(opts && opts.local);
      arStartFlow(!!(opts && opts.force), AR.useLocal);
      return true;
    },
    generate: function (params) {
      arGenerateFlow(params || arParamsFromForm(arActiveForm()), false);
      return true;
    },
    cancel: function () { arCancel(); return true; },
    minimized: function () { return !!AR.minimized; },
    selFold: function () {
      return { detail: arSelDetailOn(), rareOpen: arSelRareOpen(), rareCount: (AR.words || []).filter(arSelIsRare).length };
    },
    markMode: function () { return arMarkOn(); },
    toggleMark: function () { arToggleMark(); return true; },
    context: function (head) { return arClone(arTargetContext(headOf(String(head || ''))) || null); },
    openWord: function (word, ctx) { openWord(String(word || ''), false, String(ctx || '')); return true; },
    markKnown: function (head) {
      var h = headOf(String(head || ''));
      if (!h) return false;
      markKnown(h);
      return true;
    },
    clearWord: function (head) {
      var h = headOf(String(head || ''));
      if (h && S.words) delete S.words[h];
      dropCaches();
      saveNow();
      return true;
    }
  };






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
