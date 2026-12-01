/**
 * The ATT&CK techniques Athena's playbooks can name.
 *
 * Ids, names and tactics are taken from MITRE's own published data (Enterprise ATT&CK 20.1,
 * 2026-11-05, https://github.com/mitre-attack/attack-stix-data), not typed by hand. The list is
 * short on purpose: the techniques a threat report about an automated intrusion names, and the
 * ones a single computer can say anything about.
 *
 * ATT&CK's terms of use ask for this notice with any copy:
 *   (c) 2026 The MITRE Corporation. This work is reproduced and distributed with the permission
 *   of The MITRE Corporation.
 * The `surface` and `cue` of each row are Athena's own and are not part of ATT&CK.
 *
 * `surface` is what a technique needs on the defender's side. It is how the playbook gets from
 * "the report says T1110.003" to "what on this computer could a password spray reach".
 * `cue` finds a technique in a report that describes it without citing its id.
 */
export type Surface =
  | "listener" // anything listening beyond this machine
  | "web-listener" // a web server or web app reachable beyond this machine
  | "remote-login" // SSH, Remote Desktop and the like
  | "password-login" // a login that a password alone opens
  | "web-root" // folders a web server serves, and the server process itself
  | "secrets-in-files" // settings files that hold keys
  | "private-keys"
  | "shadow" // the system's password file
  | "accounts"
  | "ssh-keys"
  | "scheduled"
  | "autostart"
  | "backup"
  | "database"
  | "patch"
  | "outbound" // what leaves this machine: not visible from its configuration
  | "cloud" // a cloud tenant: Athena reads none
  | "directory" // a Windows domain: Athena reads none
  | "none"; // on the attacker's side, nothing to look at here

export type Technique = { id: string; name: string; tactics: string[]; surface: Surface; cue: RegExp };

export const ATTACK_VERSION = "Enterprise ATT&CK 20.1 (2026-11-05)";

export const TECHNIQUES: Technique[] = [
  { id: "T1588.007", name: "Obtain Capabilities: Artificial Intelligence", tactics: ["resource-development"], surface: "none", cue: /用 ?ai (?:工具|模型)|大模型|\bllms?\b|\bai[- ]?(?:powered|driven)\b|\bagentic\b|智能体|前沿模型|生成 ?ai|AI ?エージェント/i },
  { id: "T1588.002", name: "Obtain Capabilities: Tool", tactics: ["resource-development"], surface: "none", cue: /开源(?:的)?(?:渗透|攻击)?(?:工具|框架)|渗透测试(?:工具|框架)|pentest(?:ing)? (?:tool|framework)|offensive (?:tool|framework)|公開(?:ツール|フレームワーク)/i },
  { id: "T1595", name: "Active Scanning", tactics: ["reconnaissance"], surface: "listener", cue: /主动扫描|active scanning|スキャン/i },
  { id: "T1595.001", name: "Active Scanning: Scanning IP Blocks", tactics: ["reconnaissance"], surface: "listener", cue: /扫描(?:ip|网段|地址段)|端口(?:与服务)?扫描|port scan|scanning ip|scan(?:s|ned|ning)? (?:of )?(?:the )?ip (?:blocks?|ranges?)|ポートスキャン/i },
  { id: "T1595.002", name: "Active Scanning: Vulnerability Scanning", tactics: ["reconnaissance"], surface: "listener", cue: /漏洞扫描|vulnerability scan|扫描(?:面向互联网|对外|公开)的|scan(?:ning|s)? (?:for )?(?:internet-facing|public-facing|vulnerab)|脆弱性スキャン/i },
  { id: "T1595.003", name: "Active Scanning: Wordlist Scanning", tactics: ["reconnaissance"], surface: "listener", cue: /目录(?:爆破|枚举)|路径(?:爆破|枚举)|字典(?:扫描|枚举)|wordlist|content discovery|dir(?:ectory)? brute|api 枚举|api enumeration|枚举 ?(?:rest|api|端点)/i },
  { id: "T1594", name: "Search Victim-Owned Websites", tactics: ["reconnaissance"], surface: "web-listener", cue: /source ?map|javascript bundle|js bundle|api 文档|openapi|swagger|运行时配置|抓取[^，。]{0,12}(?:网站|页面|bundle)|scrap(?:e|ing)|crawl|爬取|クロール/i },
  { id: "T1046", name: "Network Service Discovery", tactics: ["discovery"], surface: "listener", cue: /服务(?:发现|探测)|network service discovery|service scan|http 探测|dns 枚举/i },
  { id: "T1190", name: "Exploit Public-Facing Application", tactics: ["initial-access"], surface: "web-listener", cue: /利用[^，。]{0,10}(?:漏洞|缺陷)|sql ?注入|\bsqli\b|sql injection|\bssti\b|模板注入|\bxxe\b|\bssrf\b|文件上传(?:缺陷|漏洞)|认证绕过|auth(?:entication)? bypass|\bidor\b|exploit(?:s|ed|ing|ation)? (?:of )?(?:public|internet|web)|web (?:应用|アプリ)(?:漏洞|利用)|脆弱性を悪用/i },
  { id: "T1133", name: "External Remote Services", tactics: ["persistence", "initial-access"], surface: "remote-login", cue: /\bvpns?\b|远程(?:接入|访问)服务|external remote services|外部リモート/i },
  { id: "T1078", name: "Valid Accounts", tactics: ["stealth", "persistence", "privilege-escalation", "initial-access"], surface: "remote-login", cue: /有效账[号户]|窃取(?:的)?凭据(?:登录|认证)|stolen credentials|valid accounts?|compromised accounts?|合法账[号户]|盗んだ認証情報/i },
  { id: "T1078.004", name: "Valid Accounts: Cloud Accounts", tactics: ["stealth", "persistence", "privilege-escalation", "initial-access"], surface: "cloud", cue: /云账[号户]|cloud accounts?|microsoft 365|\bentra\b|azure ad|服务主体|service principal|クラウドアカウント/i },
  { id: "T1199", name: "Trusted Relationship", tactics: ["initial-access"], surface: "none", cue: /供应链|supply chain|trusted relationship|合作方|第三方集成|サプライチェーン/i },
  { id: "T1059", name: "Command and Scripting Interpreter", tactics: ["execution"], surface: "web-root", cue: /(?:启动|拉起|spawn(?:s|ed|ing)?)[^，。.]{0,24}(?:shell|bash|cmd\.exe|powershell|sh\b)|交互式 ?shell|命令(?:执行|解释器)|command (?:execution|and scripting)|reverse shell|反向 ?shell|リバースシェル/i },
  { id: "T1059.004", name: "Command and Scripting Interpreter: Unix Shell", tactics: ["execution"], surface: "web-root", cue: /\bbash\b|\/bin\/sh|unix shell/i },
  { id: "T1059.001", name: "Command and Scripting Interpreter: PowerShell", tactics: ["execution"], surface: "none", cue: /powershell/i },
  { id: "T1651", name: "Cloud Administration Command", tactics: ["execution"], surface: "cloud", cue: /cloud administration command|\b(?:azure|aws|vm|cloud)[^.，。]{0,30}run command|\brun-?command\b(?= (?:feature|api|extension|action))|ssm send-?command|云管理命令/i },
  { id: "T1505.003", name: "Server Software Component: Web Shell", tactics: ["persistence"], surface: "web-root", cue: /web ?shell|网页后门|webシェル/i },
  { id: "T1098", name: "Account Manipulation", tactics: ["persistence", "privilege-escalation"], surface: "accounts", cue: /account manipulation|篡改账[号户]/i },
  { id: "T1098.001", name: "Account Manipulation: Additional Cloud Credentials", tactics: ["persistence", "privilege-escalation"], surface: "cloud", cue: /添加(?:应用)?凭据|add(?:s|ed|ing)? (?:app(?:lication)? )?credentials|additional cloud credentials|credential additions?|新增(?:客户端)?密钥/i },
  { id: "T1098.003", name: "Account Manipulation: Additional Cloud Roles", tactics: ["persistence", "privilege-escalation"], surface: "cloud", cue: /赋予[^，。]{0,6}(?:特权|管理员)?角色|特权角色|role assignment|additional cloud roles|global administrator|全局管理员/i },
  { id: "T1098.004", name: "Account Manipulation: SSH Authorized Keys", tactics: ["persistence", "privilege-escalation"], surface: "ssh-keys", cue: /authorized_keys|ssh 授权公钥|ssh authorized keys/i },
  { id: "T1136.001", name: "Create Account: Local Account", tactics: ["persistence"], surface: "accounts", cue: /新建(?:本地)?账[号户]|创建(?:本地)?账[号户]|create(?:s|d)? (?:a )?(?:new )?local account/i },
  { id: "T1053.003", name: "Scheduled Task/Job: Cron", tactics: ["execution", "persistence", "privilege-escalation"], surface: "scheduled", cue: /\bcron\b|crontab/i },
  { id: "T1053.005", name: "Scheduled Task/Job: Scheduled Task", tactics: ["execution", "persistence", "privilege-escalation"], surface: "scheduled", cue: /计划任务|scheduled task|タスクスケジューラ/i },
  { id: "T1547.001", name: "Boot or Logon Autostart Execution: Registry Run Keys / Startup Folder", tactics: ["persistence", "privilege-escalation"], surface: "autostart", cue: /启动项|自启动|run keys?|startup folder|スタートアップ/i },
  { id: "T1110", name: "Brute Force", tactics: ["credential-access"], surface: "password-login", cue: /暴力破解|brute[- ]?forc|ブルートフォース/i },
  { id: "T1110.001", name: "Brute Force: Password Guessing", tactics: ["credential-access"], surface: "password-login", cue: /弱口令|口令猜测|password guessing|弱いパスワード/i },
  { id: "T1110.003", name: "Brute Force: Password Spraying", tactics: ["credential-access"], surface: "password-login", cue: /密码喷洒|口令喷洒|password spray|パスワードスプレー/i },
  { id: "T1110.004", name: "Brute Force: Credential Stuffing", tactics: ["credential-access"], surface: "password-login", cue: /撞库|credential stuffing/i },
  { id: "T1552", name: "Unsecured Credentials", tactics: ["credential-access"], surface: "secrets-in-files", cue: /unsecured credentials/i },
  { id: "T1552.001", name: "Unsecured Credentials: Credentials In Files", tactics: ["credential-access"], surface: "secrets-in-files", cue: /\.env\b|配置文件[^，。]{0,8}(?:密钥|凭据|口令)|credentials? in files|读取[^，。]{0,12}(?:密钥|凭据)文件|云凭据文件|cloud credential files?|secret files?/i },
  { id: "T1552.004", name: "Unsecured Credentials: Private Keys", tactics: ["credential-access"], surface: "private-keys", cue: /私钥|private keys?|秘密鍵/i },
  { id: "T1552.005", name: "Unsecured Credentials: Cloud Instance Metadata API", tactics: ["credential-access"], surface: "cloud", cue: /实例元数据|instance metadata|\bimds\b|169\.254\.169\.254/i },
  { id: "T1003", name: "OS Credential Dumping", tactics: ["credential-access"], surface: "shadow", cue: /credential dumping|凭据转储/i },
  { id: "T1003.008", name: "OS Credential Dumping: /etc/passwd and /etc/shadow", tactics: ["credential-access"], surface: "shadow", cue: /\/etc\/shadow|\/etc\/passwd/i },
  { id: "T1003.006", name: "OS Credential Dumping: DCSync", tactics: ["credential-access"], surface: "directory", cue: /dcsync/i },
  { id: "T1558.003", name: "Steal or Forge Kerberos Tickets: Kerberoasting", tactics: ["credential-access"], surface: "directory", cue: /kerberoast/i },
  { id: "T1528", name: "Steal Application Access Token", tactics: ["credential-access"], surface: "cloud", cue: /访问令牌|access tokens?|oauth[^，。.]{0,20}(?:篡改|tamper|callback|回调)|steal(?:s|ing)? (?:application )?(?:access )?tokens?/i },
  { id: "T1606.001", name: "Forge Web Credentials: Web Cookies", tactics: ["credential-access"], surface: "web-listener", cue: /jwt[^，。.]{0,12}(?:伪造|forg)|alg[:=\s]*none|forge(?:d|s)? (?:web )?(?:credentials|cookies|tokens)/i },
  { id: "T1550.001", name: "Use Alternate Authentication Material: Application Access Token", tactics: ["lateral-movement"], surface: "cloud", cue: /使用窃取[^，。]{0,6}令牌|use(?:s|d)? (?:the )?stolen tokens?|application access token/i },
  { id: "T1087", name: "Account Discovery", tactics: ["discovery"], surface: "accounts", cue: /账[号户]枚举|account (?:enumeration|discovery)/i },
  { id: "T1087.004", name: "Account Discovery: Cloud Account", tactics: ["discovery"], surface: "cloud", cue: /枚举云账[号户]|cloud account (?:discovery|enumeration)|microsoft graph|查询 ?graph/i },
  { id: "T1087.002", name: "Account Discovery: Domain Account", tactics: ["discovery"], surface: "directory", cue: /域账[号户]|domain accounts?|ldap 查询|ldap quer/i },
  { id: "T1580", name: "Cloud Infrastructure Discovery", tactics: ["discovery"], surface: "cloud", cue: /映射云权限|云(?:基础设施|资源)发现|cloud infrastructure discovery|enumerat\w{1,8} (?:cloud|azure|aws) (?:resources|permissions)|跨租户|cross-tenant/i },
  { id: "T1083", name: "File and Directory Discovery", tactics: ["discovery"], surface: "secrets-in-files", cue: /文件(?:和目录)?(?:发现|枚举)|file and directory discovery/i },
  { id: "T1005", name: "Data from Local System", tactics: ["collection"], surface: "secrets-in-files", cue: /本机数据|data from local system|读取本地文件/i },
  { id: "T1021", name: "Remote Services", tactics: ["lateral-movement"], surface: "remote-login", cue: /横向移动|lateral movement|remote services|ラテラルムーブメント/i },
  { id: "T1021.001", name: "Remote Services: Remote Desktop Protocol", tactics: ["lateral-movement"], surface: "remote-login", cue: /远程桌面|\brdp\b|remote desktop/i },
  { id: "T1021.004", name: "Remote Services: SSH", tactics: ["lateral-movement"], surface: "remote-login", cue: /\bssh\b(?! keys?| 授权)/i },
  { id: "T1068", name: "Exploitation for Privilege Escalation", tactics: ["privilege-escalation"], surface: "patch", cue: /提权漏洞|privilege escalation (?:vulnerab|exploit)|本地提权/i },
  { id: "T1213", name: "Data from Information Repositories", tactics: ["collection"], surface: "database", cue: /information repositories/i },
  { id: "T1213.006", name: "Data from Information Repositories: Databases", tactics: ["collection"], surface: "database", cue: /导出数据库|数据库导出|database (?:dump|export|extraction)|dump(?:s|ed|ing)? (?:the )?database|拖库|データベース(?:の)?ダンプ/i },
  { id: "T1530", name: "Data from Cloud Storage", tactics: ["collection"], surface: "cloud", cue: /云存储|storage accounts?|blob storage|storage blobs?|blob containers?|公共容器|public containers?|s3 bucket|key vault|クラウドストレージ/i },
  { id: "T1105", name: "Ingress Tool Transfer", tactics: ["command-and-control"], surface: "outbound", cue: /下载[^，。]{0,12}(?:web ?shell|木马|rat|工具|载荷)|ingress tool transfer|download(?:s|ed|ing)? (?:web ?shells?|rats?|tools?|payloads?)|用 ?(?:curl|wget|netcat|certutil)[^，。]{0,8}下载|pull(?:s|ed)? down/i },
  { id: "T1071.001", name: "Application Layer Protocol: Web Protocols", tactics: ["command-and-control"], surface: "outbound", cue: /web protocols|http(?:s)? c2|通过 ?https? ?(?:通信|回连)/i },
  { id: "T1090", name: "Proxy", tactics: ["command-and-control"], surface: "outbound", cue: /\bproxy\b|代理(?:服务器|跳板)|更换源 ?ip|rotat\w{1,8} (?:source )?ips?|プロキシ/i },
  { id: "T1102", name: "Web Service", tactics: ["command-and-control"], surface: "outbound", cue: /(?:legitimate|third[- ]party|popular|public) web services?|web services? (?:for|as) (?:c2|command)|dead drop resolver/i },
  { id: "T1102.002", name: "Web Service: Bidirectional Communication", tactics: ["command-and-control"], surface: "outbound", cue: /webhook|文件共享服务|file[- ]sharing services?|bidirectional communication/i },
  { id: "T1041", name: "Exfiltration Over C2 Channel", tactics: ["exfiltration"], surface: "outbound", cue: /数据外泄|外泄数据|exfiltrat|外传|データ(?:の)?持ち出し/i },
  { id: "T1567", name: "Exfiltration Over Web Service", tactics: ["exfiltration"], surface: "outbound", cue: /exfiltration over web service|外传到[^，。]{0,8}(?:网盘|云盘|web)/i },
  { id: "T1048", name: "Exfiltration Over Alternative Protocol", tactics: ["exfiltration"], surface: "outbound", cue: /alternative protocol/i },
  { id: "T1486", name: "Data Encrypted for Impact", tactics: ["impact"], surface: "backup", cue: /勒索(?:软件)?|加密(?:了)?(?:文件|数据|备份)|ransomware|data encrypted for impact|ランサムウェア/i },
  { id: "T1490", name: "Inhibit System Recovery", tactics: ["impact"], surface: "backup", cue: /删除(?:卷影|备份|快照)|inhibit system recovery|shadow cop(?:y|ies)|备份[^，。]{0,6}被(?:删|加密)/i },
  { id: "T1566", name: "Phishing", tactics: ["initial-access"], surface: "none", cue: /钓鱼|phishing|フィッシング/i },
  { id: "T1589", name: "Gather Victim Identity Information", tactics: ["reconnaissance"], surface: "none", cue: /gather victim identity|收集(?:员工|受害者)(?:信息|邮箱)/i },
];

const BY_ID = new Map(TECHNIQUES.map((item) => [item.id, item]));

export function techniqueById(id: string): Technique | null {
  return BY_ID.get(id.toUpperCase()) ?? null;
}

/** An id as a report writes it: T1110.003, t1110.003. */
export const TECHNIQUE_ID = /\bT\d{4}(?:\.\d{3})?\b/gi;

export const TACTIC_LABEL: Record<string, string> = {
  "resource-development": "资源准备",
  reconnaissance: "侦察",
  "initial-access": "初始访问",
  execution: "执行",
  persistence: "持久化",
  "privilege-escalation": "提权",
  stealth: "隐蔽",
  "credential-access": "凭据访问",
  discovery: "发现",
  "lateral-movement": "横向移动",
  collection: "收集",
  "command-and-control": "命令与控制",
  exfiltration: "外泄",
  impact: "破坏",
};

export const SURFACE_LABEL: Record<Surface, string> = {
  listener: "对外的监听端口",
  "web-listener": "对外的网页或接口服务",
  "remote-login": "远程登录入口",
  "password-login": "只凭口令就能进的登录",
  "web-root": "网页服务器和它的网站目录",
  "secrets-in-files": "放着密钥的设置文件",
  "private-keys": "私钥文件",
  shadow: "系统口令文件",
  accounts: "本机账户",
  "ssh-keys": "SSH 授权公钥",
  scheduled: "计划任务",
  autostart: "开机启动项",
  backup: "备份和诱饵文件",
  database: "数据库服务",
  patch: "没装的更新",
  outbound: "从这台电脑出去的连接",
  cloud: "云租户",
  directory: "Windows 域",
  none: "对方那一侧",
};
