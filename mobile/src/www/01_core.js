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

