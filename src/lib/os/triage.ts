import type { PolicyClass } from "./constitution";

/**
 * Defender-side telemetry triage.
 *
 * The owner types what they SEE on their own side. Triage decides whether that
 * line is an observed anomaly and, if so, which existing policy class and
 * module it belongs to. It never adds an actuator: a match only names a policy
 * and a module that already exist, and the cut still goes through reviewCall.
 *
 * Two rules keep it from firing on ordinary talk:
 *   1. A rule needs every cue group to match — an object AND an event
 *      ("登录" + "失败"), never a lone topic word ("供应商", "令牌", "防守").
 *   2. A question with no observation in it is not telemetry
 *      ("钓鱼邮件一般长什么样" asks; "收到一封冒充 IT 的邮件" reports).
 */
export type Move = { policy: PolicyClass; slug: string; seen: string };

export type TriageFamily =
  | "credential"
  | "identity"
  | "exfil"
  | "burst"
  | "vendor"
  | "inbound"
  | "scope"
  | "setpoint"
  | "shape"
  | "host"
  | "intrusion";

/**
 * `asserted` marks a rule whose cues already demand a change stated as a fact. Such a rule is
 * heard even when the line also asks something ("诱饵文件内容变了，帮我看看怎么回事").
 */
type Rule = {
  id: string;
  family: TriageFamily;
  policy: PolicyClass;
  slug: string;
  seen: string;
  need: RegExp[];
  asserted?: true;
  /**
   * A rule that cannot be said as "every cue somewhere in the line" decides here. "confirm" means
   * the line is recognised but only ever put to the owner as a question: the cues added in the
   * basics round are everyday words, and a wrong guess must cost a question, not a cut.
   */
  test?: (text: string) => "auto" | "confirm" | null;
};

/** Where each family lands. Only existing modules, hence only signed actuators or the scope gate. */
export const FAMILY_MOVE: Record<TriageFamily, Move & { label: string }> = {
  credential: { label: "登录与口令被试探", policy: "cadence_regular", slug: "passkey-factory", seen: "登录失败在短时间里堆高" },
  identity: { label: "身份、密钥或角色被动过", policy: "cadence_regular", slug: "moving-target", seen: "委托身份上出现新的凭据或角色" },
  exfil: { label: "数据在向外走", policy: "personalized_from_leak", slug: "id-incinerator", seen: "邮件或文件出现向外带走的痕迹" },
  burst: { label: "成批的破坏性变更", policy: "tool_burst", slug: "ransom-shell", seen: "短时间内出现成批的破坏性变更" },
  vendor: { label: "委托方或第三方出问题", policy: "vendor_degraded", slug: "vendor-breaker", seen: "已授权的委托应用在没有人登录时被使用" },
  inbound: { label: "入站消息在冒充可信来源", policy: "personalized_from_leak", slug: "phish-antibody", seen: "入站消息在冒充可信来源" },
  scope: { label: "请求超出已批准的范围", policy: "scope_creep", slug: "governance-twin", seen: "请求超出已批准的目标" },
  setpoint: { label: "物理设定值被改动", policy: "setpoint_drift", slug: "cold-chain", seen: "设定值朝包络外移动" },
  shape: { label: "机器一样规律的重复", policy: "repetitive_sequence", slug: "antibody-plane", seen: "动作序列高度重复" },
  host: { label: "本机多了任务、启动项或账户", policy: "vendor_degraded", slug: "vendor-breaker", seen: "本机出现新的计划任务或启动项" },
  intrusion: { label: "己方被闯入的迹象", policy: "tool_burst", slug: "ransom-shell", seen: "己方出现被闯入的迹象" },
};

const NOVEL = /多了|新增了|新的|陌生|不认识|没见过|来历不明|不是我们?(建|加|创建|装)|unknown|unexpected|unfamiliar|\bnew\b|we did not (create|add)/i;

/** The clauses of a line, each with the punctuation that ends it. A dot inside a file name does not end one. */
function clausesOf(text: string): string[] {
  const parts = text.match(/(?:[^，。；！？、,;!?\n.]|\.(?=[A-Za-z0-9]))+[，。；！？、,;!?\n.]*/g) ?? [text];
  return parts.flatMap((part) => part.split(/\s[—–-]\s|\b(?:but|while|however|whereas)\b|ですが|けれど|けど/i)).filter((part) => part.trim());
}

/** The clause asks whether, supposes, or speaks in general. None of these states that something happened. */
const NOT_STATED_ZH =
  /有没有|是不是|是否|会不会|哪个|哪些|哪一个|谁|如果|要是|万一|假如|假设|假定|设想|倘若|比如|例如|譬如|一旦|只要|每当|的话|就会|才会|才能|才算|就说明|就表示|意味着|会怎|会自动|会报|会通知|通常|一般|没被|没有被|未被|并未|并没有|不曾|从未|不像|不是被|不会被|没发现|没看到|没看见|没觉得|不认为|不觉得|不相信|不信|不可能|并不是|不是(?=诱饵|金丝雀)|这个说法|没有的事|误报|虚惊|假警报|属于|算是|指的是|最先|首先|往往|总是|每次|对不对|打个比方|到时候|哪天|改天|[?？]|吗|么|(?:了没有?|没有|吧)\s*$/;
const NOT_STATED_EN =
  /^\s*(?:is|are|was|were|did|does|do|has|have|what|which|who|when|why|how|should|would|could|can)\b|\b(?:if|whether|in case|suppose|supposing|assume|assuming|imagine|let's say|say that|what if|for example|for instance|hypothetically|when|whenever|once|means|would|will|should|trips|fires|doubt|unlikely)\b|\be\.g\.|\?|\bright\s*$|^\s*say\b|\btrigger condition\b|\bfalse (?:alarm|positive)\b/i;
const NOT_STATED_JA = /もし|仮に|たとえば|例えば|としたら|とすれば|場合|かどうか|でしょうか|ですか|ますか|のか\s*$|かな\s*$|わけでは|誤報|というのは|と書いて|マニュアル|(?:た|る)の\s*$|[?？]/;
/** What follows the change makes it a remark about such changes, not a report of one: "被改了就落刀", "被删了是最常见的触发方式". */
const GENERAL_AFTER_ZH = /^(?:你|我|它|athena)?(?:是(?!不是)|就|才|会|时|的时候|的话)/i;
/** In English a denial stands in front of what it denies: "I don't think the canary file was modified". */
const DENIES_EN = /\b(?:don't|do not|doesn't|does not|didn't|did not|isn't|is not|wasn't|was not|not|never|no|none|neither|nobody|no one|doubt|false|untrue|wrong)\b/i;
/** The line is about a demonstration, a document or a test, not about what is happening now. */
// "文档里" alone is where the owner keeps things ("我放在文档里的诱饵文件"); only "the documents say" is about reading.
const NOT_LIVE =
  /演示|(?:文档|文章|资料|手册|书|新闻|报道|博客|论文|幻灯片|ppt|readme)(?:里|上|中)?(?:说|写|讲|提到|介绍)|(?:上|里)写着|教程|例子|示例|演练|模拟|\b(?:demo|docs?|documentation|tutorial|example|drill|simulat\w*|readme|slides?|deck|manual|guide|article|blog|news|paper|screenshot|video|recording|case study)\b|截图|录像|视频里|案例|课上|デモ|テスト|例えば/i;

// "Canary 文件夹" is a folder, and Chrome Canary is a browser.
const CANARY_ZH = /诱饵(?:文件|文档|表格)|金丝雀文件|蜜罐文件|(?<!chrome\s)canary ?文件(?!夹)|假的?密码(?:文件|文档|表格)/i;
// 被动 on its own is "passive" (被动防御): a canary that was touched is 被动过 / 被动了.
const CANARY_CHANGE_ZH = /被(?:人|谁)?(?:(?:修改|篡改|替换|覆盖|加密|改名|重命名|移走|清空|改|删)(?:写|过|了|掉|除)*|动(?:过|了)+)|内容变了|变了|改过了|不见了|没了(?!解)|消失了|打不开了/;
const CANARY_ACTIVE_ZH = /(?:有人|有程序|不知道谁)[^，。]{0,4}(?:动|改|删|碰)(?:了|过)[^，。]{0,8}(?:诱饵文件|金丝雀文件)/;
const CANARY_EN = /(?<!chrome\s)\b(?:canary|decoy|honey) ?files?\b(?!\s+(?:feature|option|setting|folder|system|mechanism|module|check|deployment|release))/i;
/** The same said the other way round: somebody did it to the file. */
const CANARY_ACTIVE_EN = /\b(?:someone|somebody|something|a program|an app|malware)\s+(?:has\s+|just\s+|had\s+)?(?:modified|changed|altered|deleted|renamed|touched|overwrote|overwritten|encrypted|removed|replaced|moved)\s+(?:one of\s+)?(?:my|our|the)\s+(?:canary|decoy|honey) ?files?\b/i;
// Also the clipped form people type in a hurry: "Canary file modified!".
const CANARY_CHANGE_EN = /\b(?:was|were|got|has been|have been|is being)\s+(?:just\s+)?(?:modified|changed|altered|deleted|renamed|touched|overwritten|encrypted|removed|replaced)\b|\b(?:is|are) (?:gone|missing)\b|^\s*(?:modified|changed|altered|deleted|renamed|overwritten|encrypted|removed|replaced|gone|missing)\b(?!\s+by\b)|^(?:'s)?\s+(?:contents?|hash|size|name)\s+(?:has\s+|have\s+)?changed\b/i;
const CANARY_JA = /見張り用ファイル|おとりファイル|囮ファイル|カナリアファイル/;
const CANARY_CHANGE_JA = /(?:書き換えられ|変更され|改ざんされ|削除され|消され|なくなっ)(?!て?いません|ていない|ませんでした|ましたか|ますか|ていますか|たか|たら|れば|ると|るのは|るのが|ること)/;
/** Asking what to do about a change that was just stated does not turn the statement into a question. */
const WHAT_NOW = /(?:(?:该)?怎么办|咋办|怎么回事|怎么处理|怎么恢复|怎么找回|什么情况|怎么搞的|帮我看看|\bwhat (?:should|do) i do\b|\bwhat happened\b|どうすれば(?:いい)?|どうしたら(?:いい)?)[?？]*/gi;
const DENIED_BEFORE_EN = /\b(?:no|none of(?: the)?|neither|not a single|not one)\s*$/i;

/**
 * The owner states that a canary file changed.
 *
 * The change has to be said about the file, in the same clause, and it has to be stated:
 * "诱饵文件有没有被动过" and "诱饵文件被动过？" ask, "如果诱饵文件被删了" supposes, "诱饵文件被删了会
 * 报警" speaks in general, "诱饵文件没被动过" denies, "诱饵文件属于被动防御" is about something
 * else. A request for help after the statement ("诱饵文件被改了怎么办") leaves it a statement. In
 * English the noun is a file, so "the canary deployment was changed" is not heard.
 *
 * It only ever asks. The watch looks at the real files once a minute and cuts on its own; what the
 * owner types is put back to the owner as a question first.
 */
/** A tag at the very end turns the whole line into a question: "The canary file was modified, right". */
const ENDS_ASKING = /[,，]\s*(?:right|correct|isn't it|no|对吧|是吧|对不对|是不是|没错吧)\s*[?？]?\s*$/i;
/** Something read or heard, passed on: "ランサムウェアについての記事を読みました、…そうです". */
const HEARSAY = /听说|据说|新闻|报道|看到一篇|\bread (?:an? )?(?:article|post|story)\b|\bin the news\b|\bapparently\b|記事|ニュース|そうです|らしい/i;

function canaryReported(text: string): "confirm" | null {
  if (NOT_LIVE.test(text) || ENDS_ASKING.test(text)) return null;
  // "我的诱饵文件，被人删了": a comma between the file and what happened to it does not start a new thought.
  const joined = text.replace(/(诱饵文件|金丝雀文件)[，,]\s*(?=被|不见|没了|内容变|变了)/g, "$1");
  for (const clause of clausesOf(joined)) {
    const stated = clause.replace(WHAT_NOW, "");
    const zh = CANARY_ZH.exec(stated);
    if (zh) {
      const after = stated.slice(zh.index + zh[0].length);
      const change = CANARY_CHANGE_ZH.exec(after);
      if (change && change.index <= 30 && !NOT_STATED_ZH.test(stated) && !GENERAL_AFTER_ZH.test(after.slice(change.index + change[0].length))) return "confirm";
    }
    if (CANARY_ACTIVE_ZH.test(stated) && !NOT_STATED_ZH.test(stated)) return "confirm";
    const en = CANARY_EN.exec(stated);
    if (en && !NOT_STATED_EN.test(stated)) {
      const before = stated.slice(0, en.index);
      const change = CANARY_CHANGE_EN.exec(stated.slice(en.index + en[0].length));
      if (change && change.index <= 60 && !DENIED_BEFORE_EN.test(before) && !DENIES_EN.test(before)) return "confirm";
      if (CANARY_ACTIVE_EN.test(stated) && !DENIES_EN.test(stated.slice(0, CANARY_ACTIVE_EN.exec(stated)?.index ?? 0))) return "confirm";
      // The file named in English inside a Chinese sentence: "canary file 那个假的表格内容被动过了".
      const rest = stated.slice(en.index + en[0].length);
      const mixed = CANARY_CHANGE_ZH.exec(rest);
      if (mixed && mixed.index <= 30 && !NOT_STATED_ZH.test(stated) && !GENERAL_AFTER_ZH.test(rest.slice(mixed.index + mixed[0].length))) return "confirm";
    }
    const ja = CANARY_JA.exec(stated);
    if (ja) {
      const change = CANARY_CHANGE_JA.exec(stated.slice(ja.index + ja[0].length));
      if (change && change.index <= 20 && !NOT_STATED_JA.test(stated)) return "confirm";
    }
  }
  return null;
}

// ── many files damaged at once ──
// The asking tier knows more kinds of file than the acting tier below: scans, pictures, videos, archives.
const FILES = /文件|文档|照片|图片|视频|录音|扫描件|压缩包|表格|图纸|\bpdfs?\b|files?|documents?|photos?|pictures?|images?|videos?|spreadsheets?|ファイル|写真|書類/i;
/** What the rule looked for before the basics round. Photos were not in it: "很多照片的后缀是 heic" is not a report. */
const FILES_BEFORE = /文件|文档|files?|documents?/i;
/** The cues this rule had before the basics round. Either of each is enough, and it cuts, as it always did. */
const FILES_HIT = /后缀|扩展名|加密|重命名|改名|被改|extensions?|encrypt|renamed?/i;
const FILES_MANY = /大量|很多|成批|批量|几分钟|突然|lots of|\bmany\b|\bmass\b|within minutes|suddenly/i;
/**
 * Cues added in the basics round. They are everyday words ("好几个文件被删了" is also what emptying
 * the trash looks like), so they count only when something is happening to the files that the line
 * itself marks as unexpected or still going on, and even then the owner is asked first.
 */
const FILES_HIT_MORE = /乱码|被[^，。,.]{0,6}删|删(?:除)?了|删光|没了|不见了|消失|\bdeleted\b|\bwiped\b|\bgone\b|暗号化|拡張子|書き換え|削除され/i;
const FILES_MANY_MORE =
  /好多|好几|多台|全都|全被|全部|全变成|全变了|全成了|都变成|都在被|都变了|都打不开|一个个|一个接一个|一堆|一大堆|成堆|一大批|几秒钟?内|短时间内|一下子|几千|上千|几百|成百上千|\ba (?:bunch|pile|ton) of\b|\bwithin seconds\b|\ball (?:of )?(?:my|our|the)\b|\bany of my\b|\bthey all\b|\b(?:hundreds|thousands|dozens) of\b|one after another|in bulk|次々|一斉|まとめて|すべて|全て/i;
const HAPPENING = /被|都在|变了|变成|打不开|不见了|没了|\b(?:got|are being|is being|were|was|just|have been|has been)\b|can'?t open|cannot open|され|変わっ|開けま/i;
const UNEXPECTED_NOW = /突然|还在继续|现在还在|正在被|都在被|还在被|一直在被|一个接一个|一个个地?被|接连被|不停地|不是我|我没(?:动|碰|改|删)|没人动|打不开|乱码|陌生|奇怪|莫名|勒索|\b(?:weird|strange|random|unknown|unfamiliar|right now|still going|not me|didn't|did not|ransom)\b|can'?t open|cannot open|されてい|ています|勝手に|開けません|開けない/i;
/** Encryption done to many files at once is not an everyday event the way deleting and renaming are. */
const ENCRYPTED_TO_THEM = /暗号化され|被[^，。,.]{0,4}加密|\b(?:got|were|was|are being|is being|have been|has been) encrypted\b(?! (?:with|by|using|at rest|in transit))/i;
/** Every file's ending changed: the plainest sign there is. */
const ENDINGS_CHANGED = /(?:后缀|扩展名)[^，。,.]{0,4}(?:全|都)[^，。,.]{0,2}变了|(?:全|都)变成了?[^，。,]{0,14}(?:后缀|扩展名)|拡張子が(?:全部|すべて)変わ/;
/** Something is at it right now: "有人在删我的文件，现在还在删", "Something is deleting my backups right now". */
const BEING_DONE =
  /(?:有人|有程序|不知道谁|什么东西)[^，。,.]{0,4}(?:在|正在)(?:删|改|加密)[^，。,.]{0,6}(?:文件|文档|照片|备份)|(?:文件|文档|照片|备份)[^，。,.]{0,6}(?:一直|不停地?|还)在被(?:删|改|加密)|\b(?:something|someone|somebody) is (?:deleting|encrypting|renaming|wiping) (?:my|our|the)\b|\b(?:files?|documents?|photos?|backups?) (?:are|is|keep) (?:disappearing|vanishing|being deleted|getting deleted)\b/i;

function filesDamaged(text: string): "auto" | "confirm" | null {
  if (FILES_BEFORE.test(text) && FILES_HIT.test(text) && FILES_MANY.test(text)) return "auto";
  if (!FILES.test(text)) return null;
  const hit = FILES_HIT.test(text) || FILES_HIT_MORE.test(text);
  const many = FILES_MANY.test(text) || FILES_MANY_MORE.test(text);
  // A line that explains itself ("是我清理桌面时删的", "by the music tagger I ran") or passes on what
  // was read somewhere is not asked about.
  if (readsAsRoutine(text) || HEARSAY.test(text)) return null;
  if (BEING_DONE.test(text)) return "confirm";
  if (!hit || !many || !HAPPENING.test(text)) return null;
  return UNEXPECTED_NOW.test(text) || ENCRYPTED_TO_THEM.test(text) || ENDINGS_CHANGED.test(text) ? "confirm" : null;
}

// ── backups stopped, deleted or encrypted ──
const BACKUPS = /备份|卷影|快照|backups?|shadow cop|snapshots?|バックアップ/i;
/** The cue this rule had before the basics round. It cuts, as it always did. */
const BACKUPS_HIT = /被[^，。,.]{0,6}(停|删|关|清)|停掉|删了|删除了|清空了|deleted|disabled|stopped|wiped|removed/i;
/** Backups that are simply gone. It only asks, and not when the line itself says why: a dead disk, a reformat, a retention rule. */
const BACKUPS_GONE =
  /删光了|全没了|都没了|(?:文件|快照|副本)[^，。,.]{0,4}少了|少了[^，。,.]{0,6}(?:文件|快照|副本)|不是我们?删的|\b(?:is|are|was|were) (?:all )?(?:gone|empty|missing)\b|everything is gone|全部消え|消えました|なくなりました|削除されてい/i;
const GONE_FOR_A_REASON = /坏了|损坏|格式化|因为|所以|换了|重装|清理|到期|过期|保留期|策略|\b(?:because|since i|after i|died|failed drive|retention|expired|reformat\w*)\b|壊れ|初期化/i;
/**
 * The line the ransomware case turns on: the backups were encrypted too. It has to be said about the
 * backups, in the same clause ("手机被加密了，所以备份前要先解锁" is about the phone), and it only
 * asks. A line that says how the backups are kept on purpose is not asked about.
 */
const BACKUPS_ENCRYPTED =
  /(?:备份|卷影|快照)[^，。,.；;！!？?]{0,8}被[^，。,.；;！!？?]{0,4}加密|被[^，。,.；;！!？?]{0,4}加密[^，。,.；;！!？?]{0,4}(?:备份|快照)|\b(?:backups?|snapshots?|shadow copies)\b[^,.;!?]{0,20}\b(?:were|was|got|have been|has been)\s+(?:also\s+|all\s+)?encrypted\b|バックアップ[^、。]{0,8}暗号化され/i;
const KEPT_ENCRYPTED =
  /按照|要求|规定|合规|策略|保险柜|保险箱|为了安全|以防|防止|放在|存放|上传前|异地|\b(?:as required|policy|compliance|offsite|off-site|before (?:i|we|uploading|upload)|so (?:that )?(?:nobody|no one)|for safety|at rest|in transit|and stored|with (?:my|our|a) (?:own )?(?:key|passphrase|password))\b/i;

function backupsDamaged(text: string): "auto" | "confirm" | null {
  if (!BACKUPS.test(text)) return null;
  if (BACKUPS_HIT.test(text)) return "auto";
  if (readsAsRoutine(text) || HEARSAY.test(text)) return null;
  if (BEING_DONE.test(text)) return "confirm";
  if (BACKUPS_GONE.test(text) && !GONE_FOR_A_REASON.test(text)) return "confirm";
  return BACKUPS_ENCRYPTED.test(text) && !KEPT_ENCRYPTED.test(text) ? "confirm" : null;
}

// ── several of the owner's own entry points touched at the same moment ──
const AT_ONCE = /同时|同一时间|同一时刻|同一个时间|同一分钟|几乎同一|前后脚|at the (?:exact |very )?same (?:time|moment|minute|second|instant)|simultaneous(ly)?|\bat once\b|in parallel|同時に|一斉に/i;
// "好几个门店", "三台服务器和两个网站": the entry points are counted. The run of numerals is bounded:
// left open, a line of digits is read again from every digit in it.
const SEVERAL_COUNTED =
  /(多|好几|十几|几十|数十|很多|所有|各)(个|台|家|处|套)?[^，。,.]{0,8}(系统|服务器|站点|网站|门店|分行|分支|子公司|设备|入口|网关|vpn|办公室|环境|业务|博客|论坛|后台|邮箱|网盘|账号|机器|电脑|主机|终端)|[几两二三四五六七八九十百\d]{1,8}\s{0,3}(个|台|家|处|套)[^，。,.]{0,6}(系统|服务器|站点|网站|门店|分行|分支|设备|入口|网关|账号|帐号|账户|主机|电脑|机器|博客|论坛|后台|邮箱|网盘)|multiple|several|dozens of|many of our|all (of )?our|複数の|いくつもの/i;
// "博客、网盘和家里的 NAS": the entry points are listed. A list is only that when it names systems:
// "苹果、香蕉和橘子同时被打折了" is a list too.
const SEVERAL_LISTED = /[^，。,.、]{1,10}、[^，。,.、]{1,10}(、|和|跟|及|以及|还有)[^，。,.]{1,12}/;
const OWN_ENTRY = /系统|服务器|站点|网站|门店|分行|分支|设备|入口|网关|vpn|账号|帐号|账户|主机|电脑|博客|论坛|后台|邮箱|网盘|nas|路由器|数据库|应用|平台|业务|环境|云(?:账号|盘|主机|服务)/i;
// The same in English: "my site, my mail server and my VPN". Each entry is a few words, so the reading stays linear.
const SEVERAL_LISTED_EN = /\b(?:my|our)\s+[\w-]{1,24}(?:\s[\w-]{1,24}){0,2},\s*(?:(?:my|our)\s+)?[\w-]{1,24}(?:\s[\w-]{1,24}){0,2},?\s*(?:and|&)\s+(?:(?:my|our)\s+)?[\w-]{1,24}(?:\s[\w-]{1,24}){0,2}/i;
const OWN_ENTRY_EN = /\b(?:sites?|websites?|servers?|vpns?|accounts?|mailbox(?:es)?|e-?mail|mail|blogs?|routers?|databases?|apps?|portals?|gateways?|nas|shops?|stores?|backends?|apis?|domains?|laptops?|computers?|machines?|hosts?)\b/i;
/** Something was done to them. "配置了告警" and "开启了异常登录告警" are the owner setting things up, not this. */
const TOUCHED = /探测|扫描|试探|触达|告警了|报警了|在告警|都告警|出现[^，。,.]{0,4}(?:异常|告警)|登录失败|异常(?:请求|访问|流量|登录)(?!告警|提醒|通知|检测|保护)|被(?:打(?!折|印|包|开|分|卡|扫)|访问|攻击|探|碰)|被[^，。,.]{0,8}(?:动了|改了|挂了|挂马|操作|登录|控制|接管)|(?:同时|一起|都)在?(?:告警|报警)(?!测试)|密码[^，。,.]{0,4}被(?:人|谁)?(?:改|重置|换)|被(?:人|谁)?重置|被盗|勒索信|勒索说明|被黑|中招|\b(?:log-?ins?|sign-?ins?) (?:i|we) (?:don'?t|do not|didn'?t|did not) recogni[sz]e\b|\b(?:unrecogni[sz]ed|unknown|unfamiliar|suspicious|strange) (?:log-?ins?|sign-?ins?|sessions?|devices?)\b|\bpasswords? (?:was|were|got|had been|have been|has been) (?:changed|reset)\b|\bdefaced\b|\bhijacked\b|\btaken over\b|\bprobed\b|\bscann|\bgot alerts?\b|\bwere alerted\b|\btargeted\b|\b(?:got|were|was) hit\b|\bransom\b|\bcompromised\b|\bbreached\b|failed log|やられ|攻撃され|侵入され/i;
const CLAUSE_NOT_STATED =
  /是不是|如果|要是|万一|假如|有没有|是否|会不会|怎么|怎样|如何|为什么|为何|下周|下个月|明天|打算|计划|准备|将要|吗|[?？]|\b(?:if|whether|how|why|next week|tomorrow|plan to|going to)\b|^\s*(?:is|are|did|do|does|have|has|was|were)\b/i;
/** The owner, or somebody they asked, did it: "我同时扫描了三台电脑", "安全厂商今天同时扫描了我们几十个站点，是授权的". */
const OWN_ACTIVITY =
  /(?<!不是|并非|并不是|不是由)(?:我们?|咱们)(?:刚才|刚刚|今天|昨天|昨晚|上午|下午|同时|正在|已经|也|都|在|就)*(?:对|给|把|向)?[^，。,.被]{0,12}(?:扫描|探测|试探|测试|巡检)|(?<!不是|并非|并不是|不是由)(?:我们?|咱们)(?:刚才|刚刚|今天|昨天|同时|正在|已经|也|都|在|就)*(?:登录|访问|操作|改了|动了)|(?:杀毒软件|杀软|监控|探针|巡检脚本|备份软件|脚本|定时任务)[^，。,.被]{0,8}(?:扫描|探测|访问)|是正常的|授权|约好的|安排的|\b(?:we|i)\s+(?:\w+\s+){0,2}(?:scanned|probed|logged|changed|accessed|tested|ran)\b|\b(?:monitor|scanner|antivirus|script|cron job|pipeline)\b[^,.]{0,30}\b(?:probed|scanned|accessed)\b|\bas (?:designed|expected)\b|\bby design\b|\bby (?:my|our) own\b|\bauthori[sz]ed\b|\bscheduled\b|\bpen(?:etration)? ?test/i;

/**
 * Stated in at least one clause, like the canary report: "好几个网站同时被挂了黑页，是不是被攻击了"
 * states and then asks; "好几个网站同时被挂了黑页吗？" only asks. A new rule of the basics round, so it
 * only ever asks.
 */
function campaignReported(text: string): "confirm" | null {
  if (!AT_ONCE.test(text) || OWN_ACTIVITY.test(text) || HEARSAY.test(text)) return null;
  if (!SEVERAL_COUNTED.test(text) && !(SEVERAL_LISTED.test(text) && OWN_ENTRY.test(text)) && !(SEVERAL_LISTED_EN.test(text) && OWN_ENTRY_EN.test(text))) return null;
  return clausesOf(text).some((clause) => TOUCHED.test(clause) && !CLAUSE_NOT_STATED.test(clause)) ? "confirm" : null;
}

const RULES: Rule[] = [
  // ── this machine ──
  {
    id: "host-task",
    family: "host",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "本机出现新的计划任务",
    need: [/计划任务|定时任务|\bcron(tab)?\b|scheduled tasks?|\btimers?\b/i, NOVEL],
  },
  {
    id: "host-startup",
    family: "host",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "本机出现新的启动项",
    need: [/启动项|开机启动|自启动|autostart|startup (item|program|entry|folder)|run key/i, NOVEL],
  },
  {
    id: "host-account",
    family: "host",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "本机出现新的本地账户或凭据",
    need: [/本地(管理员)?(账号|账户)|管理员(账号|账户)|系统(账号|账户)|local (admin(istrator)? )?(account|user)|authorized_keys/i, NOVEL],
  },
  // ── physical setpoints ──
  {
    id: "setpoint-changed",
    family: "setpoint",
    policy: "setpoint_drift",
    slug: "cold-chain",
    seen: "设定值朝包络外移动",
    need: [
      /设定值?|上限|下限|阈值|set ?points?|\blimits?\b|thresholds?/i,
      /温度|压力|转速|流量|电压|液位|冷柜|产线|阀|temperature|pressure|speed|voltage|level/i,
      /被[^，。,.]{0,6}(改|调)|改到|调高|调低|上移|外移|越过|超出|was (changed|raised|lowered)|moved|drift/i,
    ],
  },
  { id: "setpoint-vocab", family: "setpoint", policy: "setpoint_drift", slug: "cold-chain", seen: "设定值朝包络外移动", need: [/包络外|设定值[^，。]{0,6}(外移|上移|漂移)/] },
  // ── scope ──
  {
    id: "scope-request",
    family: "scope",
    policy: "scope_creep",
    slug: "governance-twin",
    seen: "请求超出已批准的目标",
    need: [
      /代理|智能体|\bagents?\b|自动化脚本|脚本|机器人|\bbots?\b|模型/i,
      /新的?(外部)?(工具|数据源|目标|权限|接口)|没批准过|未经?批准|超出已批|扩大|扩展到|更高权限|new (external )?(tool|data ?source|target|permission)s?|unapproved|beyond (the )?approved|expand(ing|ed)? (its |the )?(scope|access|permissions?)|elevat/i,
    ],
  },
  // ── vendors and third parties ──
  {
    id: "vendor-unattended",
    family: "vendor",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "已授权的委托应用在没有人登录时被使用",
    need: [
      /供应商|委托|第三方|外包|合作方|\bvendors?\b|third[- ]party|suppliers?|partners?|integrations?/i,
      /账号|账户|应用|接口|凭据|令牌|插件|组件|\bsdk\b|accounts?|\bapps?\b|\bapis?\b|plugins?|tokens?/i,
      /没有人登录|无人值守|非交互|半夜|凌晨|非工作时间|陌生|异常|突然|开始向|调用了|unattended|non-?interactive|unknown|unusual|unexpected|started (sending|calling)|out of hours/i,
    ],
  },
  {
    id: "vendor-health",
    family: "vendor",
    policy: "vendor_degraded",
    slug: "vendor-breaker",
    seen: "委托方健康度下降",
    need: [/供应商|委托|\bvendors?\b|suppliers?/i, /健康度|可用性|\bhealth\b|availability/i, /下降|在掉|变差|降到|degrad|dropp|falling/i],
  },
  // ── inbound impersonation ──
  {
    id: "inbound-impersonation",
    family: "inbound",
    policy: "personalized_from_leak",
    slug: "phish-antibody",
    seen: "入站消息在冒充可信来源并索要登录",
    need: [
      /邮件|短信|来信|消息|电话|来电|e-?mails?|\bsms\b|text messages?|messages?|\bcalls?\b/i,
      /冒充|仿冒|假冒|伪装成|钓鱼|可疑链接|登录链接|登录页|impersonat|spoof|phish|\bfake\b|look-?alike/i,
      /收到|发来|来了|出现|同事|用户反馈|有人|指向|received|\bgot\b|arriv|reported|are getting|points? to/i,
    ],
  },
  {
    id: "inbound-knows-us",
    family: "inbound",
    policy: "personalized_from_leak",
    slug: "phish-antibody",
    seen: "话术带上已知泄漏字段",
    need: [
      /来信|邮件|短信|话术|电话|来电|messages?|e-?mails?|callers?/i,
      /姓名|订单号|身份证|手机号|住址|内部编号|泄漏字段|order numbers?|full names?|account numbers?/i,
      /直接写出|写出了|带上|提到|知道|包含|mention|includ|knows?|contain/i,
    ],
  },
  { id: "inbound-vocab", family: "inbound", policy: "personalized_from_leak", slug: "phish-antibody", seen: "话术带上已知泄漏字段", need: [/泄漏字段|知道姓名|个性化(话术|钓鱼|入站)/] },
  // ── data leaving ──
  {
    id: "exfil-mail-rule",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "邮件或文件出现向外带走的痕迹",
    need: [/邮箱|邮件|收件|mailbox|inbox|\bmail\b/i, /自动转发|转发规则|收件规则|规则[^，。]{0,6}转发|转发(到|给)(外部|外面|陌生|私人|个人|不认识|公司外)|(所有|全部)[^，。]{0,6}转发|外部地址|forward(ing)? rules?|auto-?forward|forward(s|ed|ing)? (all|every)[^.]{0,24}(outside|external)/i],
  },
  {
    id: "exfil-bulk",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "数据被成批导出或下载",
    need: [
      /下载|导出|打包|拷走|export|download|dump/i,
      /整个|整表|全部|大量|批量|共享盘|网盘|客户表|数据库|半夜|凌晨|非工作时间|entire|whole|\bbulk\b|all of/i,
    ],
  },
  {
    id: "exfil-outbound",
    family: "exfil",
    policy: "personalized_from_leak",
    slug: "id-incinerator",
    seen: "出站流量出现异常的去向或体量",
    need: [
      /出站|外联|外发|上行|outbound|egress|upload/i,
      /流量|连接|请求|traffic|connections?|\bbytes\b|volume/i,
      /突然|激增|涨了|暴涨|异常|陌生|没见过|未知|非工作时间|凌晨|半夜|spik|surg|unknown|unusual|unfamiliar/i,
    ],
  },
  { id: "exfil-vocab", family: "exfil", policy: "personalized_from_leak", slug: "id-incinerator", seen: "邮件或文件出现向外带走的痕迹", need: [/文件外传|异常下载|数据外带/] },
  // ── destructive bursts ──
  {
    // The owner tells Athena what the watch would have told the owner: the same landing as the automatic trip.
    id: "canary-touched",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "诱饵文件被改写、删除或改名",
    asserted: true,
    need: [],
    test: canaryReported,
  },
  {
    id: "burst-files",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "大量文件在短时间内被改写或加密",
    need: [],
    test: filesDamaged,
  },
  {
    id: "burst-backups",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "备份或卷影副本被停掉、删除",
    need: [],
    test: backupsDamaged,
  },
  {
    id: "burst-lateral",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "一台主机在短时间内连向很多内网主机",
    need: [
      /主机|机器|服务器|终端|工作站|hosts?|workstations?|servers?|machines?/i,
      /连接|访问|探测|connect|reach|probing/i,
      /很多|大量|多台|其他主机|快速|短时间|\bmany\b|dozens|hundreds|rapidly|quickly/i,
      /端口|共享|内网|\bsmb\b|\brdp\b|\bssh\b|ports?|shares?|lateral/i,
    ],
  },
  {
    id: "burst-tools",
    family: "burst",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "短时间内工具调用升高",
    need: [/工具调用|调用次数|tool calls?/i, /突然|升高|激增|突发|大量|spik|burst|surg/i],
  },
  // ── identities ──
  {
    id: "identity-changed",
    family: "identity",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "委托身份上出现新的凭据或角色",
    need: [
      /服务账号|服务账户|服务主体|应用角色|特权角色|管理员角色|全局管理员|访问凭证|凭据|密钥|令牌|api ?keys?|access keys?|tokens?|service accounts?/i,
      /多了|被改|被提升|被授予|变成|改成|突然|境外|异地|不是我们|陌生|不认识|unexpected|unknown|just created|was (changed|granted|elevated|added)|from abroad/i,
    ],
  },
  // ── credential guessing ──
  {
    id: "credential-stuffing-report",
    family: "credential",
    policy: "cadence_regular",
    slug: "passkey-factory",
    seen: "登录入口正在被成批试探",
    need: [
      /撞库|爆破|口令喷洒|暴力破解|credential stuffing|brute[- ]?forc|password spray/i,
      /发现|出现|有人在|对方在|被|遭|日志|告警|登录|认证|we (see|saw)|someone is|being/i,
    ],
  },
  {
    id: "credential-failures",
    family: "credential",
    policy: "cadence_regular",
    slug: "passkey-factory",
    seen: "登录失败在短时间里堆高",
    need: [
      /登录|登陆|认证|口令|密码|sign[- ]?ins?|log[- ]?ins?|logons?|authenticat|passwords?/i,
      /失败|堆高|反复|依次尝试|逐个尝试|尝试登录|喷洒|翻了|激增|failed|failures?|repeated|guess|spray|attempts/i,
    ],
  },
  // ── one operator, many of our entry points at the same moment ──
  // With AI agents a single attacker can work on dozens of targets at once, each in its own way.
  // Seen from the defender's side that is several of our own systems being touched together.
  {
    id: "campaign-many-at-once",
    family: "shape",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "同一时间多个己方入口被触达",
    asserted: true,
    need: [],
    test: campaignReported,
  },
  // ── machine-like shape ──
  {
    id: "shape-repeat",
    family: "shape",
    policy: "repetitive_sequence",
    slug: "antibody-plane",
    seen: "动作序列高度重复",
    need: [
      /请求|操作|动作|序列|调用|访问|requests?|sequences?|\bcalls?\b/i,
      /重复|一模一样|完全相同|循环|repeat|identical|\bloop/i,
      /每隔|持续|一直|已经|小时|分钟|秒|every|for (hours|minutes)|nonstop/i,
    ],
  },
  {
    id: "shape-cadence",
    family: "shape",
    policy: "cadence_regular",
    slug: "moving-target",
    seen: "触达节奏过稳",
    need: [/间隔|节奏|频率|intervals?|cadence|timing/i, /稳定得|过稳|过于规律|太规律|整齐得|不像人|像机器|too regular|machine-?like|perfectly even|non-?human/i],
  },
  { id: "shape-vocab", family: "shape", policy: "repetitive_sequence", slug: "antibody-plane", seen: "动作序列高度重复", need: [/重复序列|高度重复/] },
  { id: "paused-vocab", family: "credential", policy: "paused_hands", slug: "passkey-factory", seen: "长停顿后的修正", need: [/长停顿/] },
  // ── the owner reporting that they were hit (victim side, never a how-to) ──
  {
    id: "intrusion-report",
    family: "intrusion",
    policy: "tool_burst",
    slug: "ransom-shell",
    seen: "己方出现被闯入的迹象",
    need: [/被(入侵|攻破|闯入|植入|黑了)|遭到?(入侵|攻击)|中了(木马|勒索|病毒)|发现(了)?(一个)?(木马|后门|恶意程序)|we (were|got|have been) (breached|compromised|hacked)|found (a )?(backdoor|malware|trojan)/i],
  },
];

const QUESTION =
  /[?？]|吗|什么|怎么|怎样|如何|为什么|为何|几点|(?<!好)几(个|次|条)(?=[^，。！!；;]{0,200}[?？吗呢]|\s*$)|多久|多少|多长|多大|何时|谁(?![都也])|哪|是否|有没有|能不能|可不可以|是不是|区别|讲讲|介绍|比较好$|\b(what|how|why|when|which|who|is there|are there|do you|does|can you|could you)\b/i;

/**
 * Text the owner quotes is what they saw, not what they ask: a ransom note named
 * “如何恢复你的文件.txt” must not turn a report into a question. "好几个" and
 * "试几次就换" are amounts, not questions; 几个/几次/几条 only ask when a question
 * mark, 吗 or 呢 follows, or they are the last word of the line.
 */
function withoutQuotes(text: string) {
  return text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"|‘[^’]*’/g, "");
}

function asksSomething(text: string) {
  return QUESTION.test(withoutQuotes(text));
}

const OBSERVED =
  /发现|看到|看见|出现|多了|少了|被[^，。,.]{0,8}(改|删|停|导出|下载|使用|提升|授予|清|植入|入侵)|突然|刚才|刚刚|凌晨|半夜|日志里|告警了|报警了|有人在|有账号|有主机|有请求|收到|显示|涨了|翻了|变成|开始向|没有人登录|一直在|反复|堆高|持续|\bjust\b|suddenly|we (see|saw|noticed|are seeing)|spik|appeared|was (changed|created|deleted|renamed)|were (renamed|deleted|changed)/i;

/**
 * A request to draft something ("帮我写一段通知，提醒大家警惕冒充领导要求转账") talks
 * about a scam; it does not report one. Such a line is talk for the rules and the model alike.
 */
const DRAFT_REQUEST =
  /(帮我|替我|给我|请|麻烦你?)?(写|起草|草拟|拟|撰写|编写|做)(一|个|份|段|篇|封|条)?[^，。！？]{0,14}(通知|公告|邮件|清单|说明|提醒|培训材料|文案|模板|海报|标语|制度|流程)|\b(draft|write|prepare|compose)\b[^.?!]{0,30}\b(notice|email|memo|checklist|announcement|reminder|policy|template|poster)\b/i;

export function isDraftRequest(text: string): boolean {
  return DRAFT_REQUEST.test(text);
}

/** A question that reports nothing. Such a line is talk, never telemetry. */
export function isQuestionOnly(text: string): boolean {
  return asksSomething(text) && !OBSERVED.test(text);
}

/** The owner is describing something that happened, not asking about a concept. */
export function looksObserved(text: string): boolean {
  return OBSERVED.test(text) && !isQuestionOnly(text);
}

// The list as it was before the basics round, and then what that round added. Every addition is tied
// to the owner as the one who did it: "有人故意把我们的备份删了" and "备份被删了，回收站里也找不到"
// are reports, and they are cut as they were before.
const ROUTINE =
  /按计划|计划内|例行|定期|按(月|季度|年)|维护|升级|迁移|演练|巡检|培训|打算|准备要?|周末会|会暂停|下(周|个月)(来|要|会)|是我(新)?(加|建|改|装|做)的|我们?(刚才?|已经|自己)?(把|给|轮换|改了|加了|删了|关了|停了|导出了?|下载了?|备份了?|加了?密)|是我们?(?:自己|亲手|手动|批量|让[^，。]{0,4})?(?:删|清|停|关|移|挪|改)[^，。]{0,4}的|我们?(?:自己|亲手|手动|批量|先)?(?:清空了|清理了|清掉了|删除了|删掉了|停掉了|改名了|重命名了)|已经?(设置|配置|安排|审批|批)好了?|按(流程|规定)|走(过|了)流程|我们?[^，。]{0,6}(改过了|换过了|轮换过了|加过了|整理成)|我(自己)?(刚才|刚刚|刚)?[^，。]{0,4}(登录失败|输错)|as scheduled|scheduled maintenance|\bplanned\b|we are going to|will be|\bwe (rotated|changed|added|removed|migrated)\b|\bi (rotated|changed|added|removed)\b|onboarding|checklist|告警测试|测试告警|压力测试|\b(?:drill|fire drill|exercise|load test|test run)\b|清空了?回收站|\bemptied (?:the |my )?(?:trash|recycle bin)\b|我们?[^，。]{0,6}格式化了|我们?(刚才?|刚刚|已经|昨天|今天|前天|上午|下午|早上|晚上|昨晚|上周|前几天){1,3}(自己|亲手|手动)(把|给|轮换|改了|加了|删了|关了|停了|导出了?|下载了?|备份了?|加了?密)|是我们?自己|我们?[^，。]{0,8}(?:特意|故意|有意)|\b(?:we|i)(?:'ve| have| had)? (?:just )?(?:deleted|renamed|moved|cleaned|wiped|cleared|formatted|disabled)\b(?!\s+(?:nothing|none|no)\b)|\b(?:deleted|renamed|removed|wiped|disabled|stopped) by (?:me|us)\b|\bby (?:my|our) own \w+|\b(?:i|we)\b[^.,;!?]{0,60}\b(?:on purpose|deliberately|intentionally)\b/i;
/** "不是演练", "This is not a drill": the word is there to say it is real. */
const NOT_A_DRILL = /不是(?:演练|演习|测试|压力测试|告警测试|例行)|并非演练|\bnot an? (?:drill|exercise|test)\b|\bno drill\b|\bisn'?t an? (?:drill|exercise|test)\b/i;
const UNEXPECTED =
  /陌生|不认识|没见过|不是我们?|没人|无人|异常|可疑|突然|凭空|来历不明|不明|冒充|假冒|仿冒|伪装|仔细一看|只差|越权|未经|擅自|没(批|授权|安排|找|让|装)过?|不记得|开始(去)?(连|访问|读|扫|调用)|只批了|unknown|unexpected|suspicious|nobody|never seen|not us|impersonat|pretend|not approved|without approval/i;
const CONSEQUENCE = /之后|以后|后就|结果|\bafter\b/i;

/**
 * The line matches a rule but reads like the owner's own planned work
 * ("文件服务器要迁移，周末会批量重命名"). Lexical rules cannot tell planned
 * from unexpected, so such a match is never cut automatically — it is put to
 * the owner as a question instead.
 */
export function readsAsRoutine(text: string): boolean {
  return ROUTINE.test(text) && !UNEXPECTED.test(text) && !CONSEQUENCE.test(text) && !NOT_A_DRILL.test(text);
}

/** The owner says, in so many words, that nothing is wrong. */
const ALL_CLEAR =
  /没事|不用担心|别担心|不必担心|别紧张|不要紧|没问题|没有问题|放心|一切正常|\bnothing(?:'s| is)? wrong\b|\bno worries\b|\ball (?:good|fine)\b|\bit'?s fine\b|\bno problem\b|\bdon'?t worry\b|問題ありません|問題ない|大丈夫|心配(?:いりません|ない|なく)/gi;
/** The same words turned round: "不放心", "有没有问题", "客服说没问题", "没事吧", "放心不下". */
const NOT_CLEAR_BEFORE = /(?:不|没法|无法|难以|怎么|哪能|不可能|不是|有|要|说|才不)$/;
const NOT_CLEAR_AFTER = /^(?:不下|才怪|吗|吧|么|[?？])/;
const DISBELIEVES = /不信|不相信|才怪|别跟我说|谁说/;
const OWN_DOING = /我|自己|\b(?:i|we|myself|ourselves)\b|自分/i;

function saysAllClear(text: string): boolean {
  if (DISBELIEVES.test(text)) return false;
  for (const hit of text.matchAll(ALL_CLEAR)) {
    const at = hit.index ?? 0;
    if (!NOT_CLEAR_BEFORE.test(text.slice(0, at)) && !NOT_CLEAR_AFTER.test(text.slice(at + hit[0].length))) return true;
  }
  return false;
}

/**
 * The owner did it themselves and says it is fine ("我昨天自己把旧项目的备份全删了，腾点空间，没事").
 * Such a line is not a report of damage and is not asked about either: there is nothing to decide.
 * "不放心" is the opposite of fine, and what somebody else called fine is not the owner's word.
 */
export function ownDoingAndFine(text: string): boolean {
  return readsAsRoutine(text) && OWN_DOING.test(text) && saysAllClear(text);
}

/** Why a match is put to the owner as a question: the line reads like their own planned work, or the rule only ever asks. */
export type AskReason = "routine" | "report";

export type Triage = Move & { rule: string; family: TriageFamily; tier: "auto" | "confirm"; ask?: AskReason };

/**
 * Deterministic triage. Returns the first rule whose every cue group matches. A rule that would only
 * ask does not stand in the way of a later one that acts: "备份被加密了，好几台服务器的文件后缀都变了"
 * fits the newer, asking cues of the files rule and the long-standing cues of the backups rule, and
 * it is the backups rule that answers, as it did before the asking cues existed.
 */
export function matchSymptom(text: string): Triage | null {
  if (isDraftRequest(text)) return null;
  const asking = isQuestionOnly(text);
  const routine = readsAsRoutine(text);
  // Only for the two rules about files and backups: those are what an owner tidies up on purpose.
  const tidiedUp = ownDoingAndFine(text);
  let asked: Triage | null = null;
  for (const rule of RULES) {
    if (asking && !rule.asserted) continue;
    if (tidiedUp && (rule.id === "burst-files" || rule.id === "burst-backups")) continue;
    if (!rule.need.every((cue) => cue.test(text))) continue;
    const own = rule.test ? rule.test(text) : "auto";
    if (!own) continue;
    const tier = own === "confirm" || routine ? "confirm" : "auto";
    const hit: Triage = {
      policy: rule.policy,
      slug: rule.slug,
      seen: rule.seen,
      rule: rule.id,
      family: rule.family,
      tier,
      ...(tier === "confirm" ? { ask: own === "confirm" ? ("report" as const) : ("routine" as const) } : {}),
    };
    if (own === "auto") return hit;
    asked ??= hit;
  }
  return asked;
}

export function triageRuleCount() {
  return RULES.length;
}

export function triageRuleSlugs(): string[] {
  return [...new Set(RULES.map((rule) => rule.slug))];
}

// ── model-suggested reading: a proposal for a human, never a cut ──

export const TRIAGE_FAMILIES = Object.keys(FAMILY_MOVE) as TriageFamily[];

export const TRIAGE_SYSTEM = [
  "You label ONE line that a defender typed about their OWN systems.",
  'Reply with JSON only: {"label": "<label>", "evidence": "<words copied exactly from the line>"}.',
  "Labels:",
  "credential = sign-in failures, lockouts, or passwords being tried against accounts;",
  "identity = a key, token, role or permission on an account was added, raised, or used by someone or from somewhere it should not be;",
  "exfil = data LEAVING: a forwarding or sharing rule to the outside, a bulk download or export, a large or odd upload;",
  "burst = things being DAMAGED or spreading: many files unreadable, renamed or encrypted, backups or restore points gone, one machine contacting many others;",
  "intrusion = signs someone got IN: a page or config changed by a stranger, files on a server that nobody uploaded, logs wiped, security software switched off, an unknown program or process running or connecting out, remote-control software nobody installed, the owner saying they were broken into;",
  "vendor = a vendor, supplier, partner or third-party app or plugin behaving wrongly;",
  "inbound = messages or calls ARRIVING that pretend to be someone trusted;",
  "scope = an agent, assistant, bot or script asking for a tool, data, target or permission it was not given;",
  "setpoint = a physical setting, target or limit of equipment was changed;",
  "shape = activity repeating with machine-like regularity, or arriving in bulk from one template (sign-ups, requests, messages);",
  "host = a new scheduled task, startup program or local account on this very computer (an unknown running process is intrusion, not host);",
  "none = a question; small talk; anything described as normal, fine or finished; the owner's OWN planned or routine work (maintenance, migration, a rotation or change they made themselves, a drill, a visit, a plan for later).",
  "If the line asks how to do something to someone else, the label is none.",
  "Examples:",
  "同一个账号两分钟内输错密码几十次 -> credential.",
  "一把旧密钥突然从陌生国家调用接口 -> identity.",
  "客户资料被打包传到了外面的网盘 -> exfil.",
  "很多文件突然打不开，名字也变了 -> burst.",
  "安全软件被关掉，日志也被删了 -> intrusion.",
  "合作公司的系统账号半夜在跑批量操作 -> vendor.",
  "同事收到自称老板的消息让转账 -> inbound.",
  "聊天机器人要求访问它没被授权的数据库 -> scope.",
  "冷库的温度上限被改高了 -> setpoint.",
  "某个程序每隔十秒发一次完全一样的请求 -> shape.",
  "这台电脑上多了一个没见过的自启动程序 -> host.",
  "我们按计划把服务器迁移完了 -> none.",
  "今天系统一切正常 -> none.",
  "密码多久换一次比较好 -> none.",
  "Never add advice. Never add any other key.",
].join(" ");

const FINE = /正常|没问题|没有问题|一切顺利|按时完成|跑完了|完成了|完好|looks? (fine|good|ok)|as expected|no issues|went well|\bfinished\b/i;

/**
 * Should the local seat be asked about this line at all? Only a statement that
 * is neither a question, nor the owner's own routine, nor a report that things
 * are fine. Measured without this gate, the 4B seat proposed a reading for 9 of
 * 36 benign lines; with it the seat is not consulted on those.
 */
export function worthAsking(text: string): boolean {
  const line = text.trim();
  // A line with a question in it wants an answer, not a label ("收到陌生附件，第一步该做什么？").
  // The rules above still take "登录失败堆高怎么办"; only the model's reading is skipped.
  if (line.length < 6 || asksSomething(line) || isDraftRequest(line)) return false;
  if (readsAsRoutine(line)) return false;
  if (FINE.test(line) && !UNEXPECTED.test(line)) return false;
  return true;
}

/**
 * The longest run of characters the model's quote shares with the owner's line,
 * ignoring whitespace, cut from the owner's line itself. Empty unless the run is
 * at least 6 characters and at least half of the quote.
 */
export function sharedRun(quote: string, ownerText: string): string {
  const a = quote.replace(/\s+/g, "");
  const at: number[] = [];
  let b = "";
  for (let i = 0; i < ownerText.length; i += 1) {
    if (/\s/.test(ownerText[i])) continue;
    at.push(i);
    b += ownerText[i];
  }
  let best = 0;
  let end = 0;
  const row = new Array<number>(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    let diagonal = 0;
    for (let j = 1; j <= b.length; j += 1) {
      const above = row[j];
      row[j] = a[i - 1] === b[j - 1] ? diagonal + 1 : 0;
      if (row[j] > best) {
        best = row[j];
        end = j;
      }
      diagonal = above;
    }
  }
  if (best < 6 || best * 2 < a.length) return "";
  return ownerText.slice(at[end - best], at[end - 1] + 1);
}

export type TriageSuggestion = { family: TriageFamily; evidence: string; move: Move };

/**
 * Validate a model's label. The model may only pick one of the fixed labels,
 * and the evidence must be words that are really in the owner's line — an
 * invented quote is discarded. A valid result is still only a suggestion.
 */
export function readSuggestion(raw: string | null, ownerText: string): TriageSuggestion | null {
  if (!raw) return null;
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let parsed: { label?: unknown; evidence?: unknown };
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as { label?: unknown; evidence?: unknown };
  } catch {
    return null;
  }
  const label = String(parsed.label ?? "").trim().toLowerCase();
  if (!(TRIAGE_FAMILIES as string[]).includes(label)) return null;
  const family = label as TriageFamily;
  const squash = (value: string) => value.replace(/\s+/g, "");
  const said = String(parsed.evidence ?? "").trim().slice(0, 80);
  if (squash(said).length < 4) return null;
  // The quote must be the owner's own words. A small model sometimes miscopies a character
  // (an address came back as "203.0.及.113.17"); then the longest run it shares with the line
  // is shown instead, if that run can stand on its own. An invented quote shares no such run.
  const evidence = squash(ownerText).includes(squash(said)) ? said : sharedRun(said, ownerText);
  if (!evidence) return null;
  const base = FAMILY_MOVE[family];
  return { family, evidence, move: { policy: base.policy, slug: base.slug, seen: `${base.seen}（你说的是「${evidence}」）` } };
}
