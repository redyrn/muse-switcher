import { translateEnToId } from "./i18n-id";

/**
 * Comprehensive English UI localization pass for Muse Switcher.
 * Ensures switching Language -> English translates the entire desktop shell
 * (Settings, Sidebar, Subbar, Group Chat, Skills/Plugins, Sync, Modals, Tooltips)
 * while leaving user-authored names, emails, and chat contents untouched.
 */

const EXACT_PHRASES: Record<string, string> = {
  // Topbar & navigation tooltips
  "加密备份与 WebDAV 同步": "Encrypted Backup & WebDAV Sync",
  "偏好设置与检查更新": "Settings & Updates",
  "切换深浅色主题": "Toggle Light / Dark Theme",
  "折叠或展开侧边栏": "Toggle Sidebar",
  "后退": "Back",
  "前进": "Forward",
  "新建对话 / 回到 Muse 首页": "New Chat / Muse Home",
  "复制当前页面链接": "Copy Current URL",
  "刷新当前页面": "Reload Current Page",
  "打开 Muse Spaces": "Open Muse Spaces",
  "导出当前 Muse 对话为 Markdown": "Export Conversation as Markdown",
  "同步当前账号额度": "Sync Account Quota",
  "自动切换到剩余额度最充裕的账号": "Switch to Account with Most Quota",
  "提取当前对话上下文，切到额度最充裕账号继续聊": "Continue Conversation on Best-Quota Account",
  "最充裕号": "Best Quota",
  "额度将满 · 切充裕号": "Quota Low · Switch",
  "续聊": "Handoff",
  "导出": "Export",
  "额度": "Quota",
  "常用指令": "Quick Prompts",
  "管理": "Manage",
  "管理自定义常用指令": "Manage Quick Prompts",
  "快捷注入 Skill…": "Inject Skill…",

  // Sidebar & account cards
  "筛选账号 / 邮箱 / 标签…": "Filter accounts / email / tags…",
  "全部": "All",
  "配置": "Config",
  "配置账号": "Configure Account",
  "置顶账号": "Pin Account",
  "取消置顶": "Unpin Account",
  "复制 Cookie (Netscape)": "Copy Cookies (Netscape)",
  "打开 Meta 账户中心识别邮箱": "Open Meta Account Center",
  "清理容器并重新登录": "Clear Session & Re-login",
  "删除账号": "Delete Account",
  "独立代理": "Custom Proxy",
  "工作中": "Working",
  "待授权": "Needs Approval",
  "在线": "Warm",
  "同步中": "Syncing",
  "等待确认 / 批准 · 点击前往处理": "Awaiting approval · Click to open",
  "前往 →": "Open →",
  "提 Issue": "Report Issue",
  "喜欢请在 GitHub 点个 Star": "Star on GitHub",
  "需要更多功能？请提 Issue": "Feature request or bug? Open an Issue",
  "关闭提示": "Dismiss",
  "刷新全部账号额度": "Refresh All Account Quotas",
  "刷新列表": "Refresh",
  "免费版": "Free",
  "专业版": "Pro",
  "额外的使用额度": "Extra Usage",
  "基础已满": "Base Full",
  "未登录": "Signed Out",
  "待登录": "Not Signed In",
  "会话 Cookie": "Session",
  "有效期未知": "Unknown",
  "Cookie 已过期": "Expired",

  // Settings page
  "软件更新与自动升级": "Software Updates",
  "已是最新": "Up to Date",
  "从 GitHub Releases 检查新版本，并支持一键下载、自动替换与重启。":
    "Check GitHub Releases for new versions with one-click download and update.",
  "检查中…": "Checking…",
  "检查更新": "Check for Updates",
  "立即自动更新": "Update Now",
  "正在更新…": "Updating…",
  "启动时自动检查更新": "Check for Updates on Startup",
  "后台静默检测 GitHub Releases 新版本，有更新时在顶部栏轻提示。":
    "Silently check GitHub Releases on launch and show a subtle badge when an update is ready.",
  "常规与保活": "General & Memory",
  "工具权限自动审批（Muse 前台与后台保活账号）": "Auto-Approve Tool Permissions (Active & Warm Accounts)",
  "自动点击单次授权按钮（「允许一次」「允许」等），严格拦截删除、退出、支付、改密等高危操作。":
    "Automatically click one-time allow buttons while blocking destructive, sign-out, payment, and password actions.",
  "同网络最大预热账号数": "Max Warm Accounts on Same Network",
  "未单独配置代理的账号共用同一网络出口；默认最多预热 2 个最近使用的账号，兼顾秒切与账号安全。配置了独立代理的账号不受此上限限制。":
    "Accounts without dedicated proxies share one network exit. Default keeps at most 2 recent accounts warm; accounts with custom proxies are unaffected.",
  "仅当前 1 个（最稳妥）": "Active only (1 · Lowest RAM)",
  "最多 2 个（推荐）": "Up to 2 (Recommended)",
  "设为 0 表示仅手动刷新。": "Set to 0 for manual refresh only.",
  "Muse 站点选择器适配器覆盖（高级）": "Muse Site Selector Adapter Overrides (Advanced)",
  "当 muse.ai 前端 DOM 更新导致群聊无法定位输入框或回复区域时，可在此覆盖选择器配置（JSON 数组）。":
    "Override DOM selectors (JSON arrays) if muse.ai frontend updates break composer or reply detection in group chat.",
  "保存适配覆盖": "Save Overrides",
  "喜欢欢迎点个 Star 支持，有新需求或问题欢迎提交 Issue。":
    "Star on GitHub if you like Muse Switcher, or open an Issue for feedback & feature requests.",
  "开源仓库与反馈": "Open Source & Feedback",
  "数据目录：": "Data Dir:",
  "Skills 目录：": "Skills Dir:",
  "本地加密备份文件（.musebackup）": "Local Encrypted Backup (.musebackup)",
  "导入并增量合并": "Import & Merge",
  "WebDAV 端到端加密云同步": "WebDAV E2EE Cloud Sync",
  "加密上传": "Encrypt & Upload",
  "拉取合并": "Pull & Merge",
  "从旧版 Chrome 扩展迁移": "Migrate from Legacy Chrome Extension",
  "导入旧版扩展 JSON": "Import Legacy JSON",
  "登录或导入 Muse 账号": "Sign In or Import Muse Account",
  "迁移旧版扩展备份": "Migrate Legacy Backup",
  "反馈": "Feedback",
  "已保存": "Saved",
  "沉淀上下文": "Pin Context",
  "沉淀本轮": "Pin Round",
  "@Muse 自动选号": "@Muse Auto-Route",
  "发给 Muse": "Send to Muse",
  "挂到群聊": "Attach to Group",
  "技能": "Skills",
  "安装自定义插件": "Install Custom Plugin",
  "● 公网加密中继已连接": "● Public E2EE Relay Connected",
  "手机互联 · Muse Relay": "Mobile Relay · Muse Relay",
  "重新检查": "Recheck",
  "添加成员": "Add Member",
  "更新中": "Updating",
  "已删除常用指令": "Quick prompt deleted",
  "已打开 Meta 账户中心（将自动同步真实登录邮箱）": "Opened Meta Account Center (email will sync automatically)",
  "已重置配对密钥，旧设备需重新扫码配对": "Pairing secret reset — re-scan QR on previously paired devices",
  "已沉淀到共享上下文": "Pinned to shared context",
  "Webhook 结果已复制": "Webhook result copied",
  "Webhook 结果已填入 Muse 输入框": "Webhook result inserted into composer",
  "已更新站点适配规则": "Site adapter overrides updated",
  "已恢复默认 Muse 站点适配规则": "Restored default Muse site adapter rules",
  "已同步当前账号额度、头像与状态": "Synced current account quota, avatar & status",
  "正在逐个同步所有账号的额度、邮箱与状态…": "Syncing quota, email & status across all accounts…",
  "已复制当前 Muse 页面链接": "Copied current Muse page URL",
  "已删除账号及其隔离数据目录": "Deleted account and its isolated data directory",
  "准备中…": "Preparing…",
  "正在同步额度…": "Syncing quota…",
  "已登录 · 正在同步邮箱与额度…": "Signed in · Syncing email & quota…",
  "已登录（点邮箱图标识别）": "Signed in (click mail icon to detect email)",
  "状态异常": "Error",
  "同步额度中…": "Syncing quota…",
  "点击切换": "Click to switch",
  "Muse Bot 工作中": "Muse Bot working",
  "等待授权确认": "Awaiting approval",
  "在资源管理器中显示": "Reveal in Explorer",
  "在访达中显示": "Reveal in Finder",
  "排队中…": "Queued…",
  "发送中…": "Sending…",
  "生成中…": "Generating…",
  "失败": "Failed",
  "正在等待回复…": "Waiting for reply…",
  "无说明": "No description",
  "仅手动 (0)": "Manual only (0)",
  "正在连接公网中继…": "Connecting to public relay…",
  "未填写中继地址": "Relay URL not configured",
  "已开启 · 点击关闭": "Running · Click to stop",
  "立即开启": "Enable Now",
  "检测中…": "Testing…",
  "测试中继": "Test Relay",
  "未知错误": "Unknown error",
  "已取消": "Cancelled",
  "正在自动更新…": "Auto-updating…",
  "网络连接中断，下载未完成": "Network interrupted; download incomplete",
  "重试自动更新": "Retry Auto-Update",
  "立即自动更新并重启": "Update & Restart Now",
  "账号设置与 Cookie 导入": "Account Settings & Cookie Import",
  "新增 Muse 账号": "Add Muse Account",
  "保存修改": "Save Changes",
  "创建并打开": "Create & Open",
  "编辑指令名称": "Edit Prompt Name",
  "新增指令名称": "New Prompt Name",
  "添加指令": "Add Prompt",
  "编辑群聊": "Edit Group Chat",
  "新建群聊": "New Group Chat",
  "-p 或 exec {prompt}": "-p or exec {prompt}",
  "编辑 Skill": "Edit Skill",
  "新建自定义 Skill": "New Custom Skill",
  "注入失败": "Injection failed",
  "请先选中并打开一个 Muse 账号": "Select and open a Muse account first",
  "端口范围需在 1024 ~ 65535 之间": "Port must be between 1024 and 65535",
  "请先输入中继地址": "Enter a relay URL first",
  "填好 Cloudflare Worker 地址后再点测试，或点下方排障助手粘贴部署日志。":
    "Enter your Cloudflare Worker URL first, or paste deploy logs below to diagnose.",
  "检测执行失败": "Connectivity check failed",
  "已复制修复命令到剪贴板": "Copied fix command to clipboard",
  "已复制局域网配对链接": "Copied LAN pairing URL",
  "已复制公网加密配对链接": "Copied public E2EE pairing URL",
  "正在测速…": "Testing latency…",
  "已添加外部 Agent": "External agent added",
  "已保存群聊知识与技能": "Group knowledge & skills saved",
  "已保存 Skill": "Skill saved",
  "标准一键部署命令如下：": "Standard one-line deploy command:",
  "检测到终端报错": "Terminal error detected",
  "未识别到具体错误或中继域名": "No specific error or relay URL detected",
  "部署目录或命令不对（误触发了静态网站检测）": "Wrong directory or command (triggered static Pages detection)",
  "Cloudflare 免费版需使用 SQLite Durable Object 迁移": "Cloudflare Free plan requires SQLite Durable Object migration",
  "Cloudflare 账号尚未开通 workers.dev 子域名": "Cloudflare workers.dev subdomain not enabled yet",
  "尚未登录 Cloudflare 账号或登录已过期": "Not logged in to Cloudflare or session expired",
  "当前目录缺少中继配置文件（wrangler.toml）": "Missing relay config (wrangler.toml) in current directory",
  "终端网络无法连接 Cloudflare 接口": "Terminal cannot reach Cloudflare API",
  "日志显示已部署成功！正在自动为你实测连通性…": "Deploy succeeded! Running live connectivity test…",
  "已识别到中继地址，正在自动实测是否可用…": "Relay URL detected — running live connectivity test…",

  // Empty states, onboarding & shortcuts
  "二维码生成失败": "Failed to generate QR code",
  "正在同步额度与状态…": "Syncing quota & status…",
  "待确认": "Pending",
  "秒切": "Instant",
  "暂无 Muse 账号。": "No Muse accounts yet.",
  "点击右上角「添加账号」开始使用。": 'Click "Add Account" in the top-right to get started.',
  "未找到匹配的账号。": "No matching accounts found.",
  "暂无群聊。": "No group chats yet.",
  "将多个 Muse 账号或外部 Agent 拉入同一群聊协作。":
    "Bring multiple Muse accounts and external agents into one collaborative group chat.",
  "群聊列表": "Group Chats",
  "可直接呼出 Skill 快捷补全。": "to trigger quick Skill autocomplete.",
  "在一个桌面里，": "In one desktop app,",
  "并行驾驭多个 Muse": "Command Multiple Muse Accounts",
  "告别浏览器反复扫码与 Cookie 串号。为每个 Meta Muse 账号分配独立 WebKit 容器、独立代理与额度探测，同时支持多号群聊与 SKILL.md 扩展。":
    "No more repeated logins or cookie mix-ups. Every Meta Muse account runs in its own isolated container with dedicated proxy, live quota tracking, multi-account group chat, and SKILL.md support.",
  "原生容器隔离": "Native Container Isolation",
  "每个账号独占独立 WKWebsiteDataStore、Cookie、代理与时区，无刷新秒切不串号。":
    "Dedicated storage, cookies, proxy, and timezone per account for instant switching.",
  "多号协同群聊": "Multi-Account Group Chat",
  "将多个 Muse 与外部 API/CLI 拉入同一群聊，支持并行讨论、评审流与按额度智能选号。":
    "Collaborate across Muse accounts and external API/CLI agents with parallel, review pipeline, and quota-aware routing.",
  "技能与插件工作流": "Skills & Plugins Workflow",
  "兼容标准 SKILL.md、页内 /slash 技能补全、工具权限自动审批与对话一键导出。":
    "SKILL.md library, in-page /slash completion, auto-approve permissions, and Markdown export.",
  "快捷键：": "Shortcuts:",
  "⌘1–9 切号": "⌘1–9 Switch",
  "⌘[ / ] 上下号": "⌘[ / ] Prev/Next",
  "⌘\\ 侧栏": "⌘\\ Sidebar",
  "⌘\\\\ 侧栏": "⌘\\ Sidebar",
  "Ctrl+1–9 切号": "Ctrl+1–9 Switch",
  "Ctrl+[ / ] 上下号": "Ctrl+[ / ] Prev/Next",
  "Ctrl+\\ 侧栏": "Ctrl+\\ Sidebar",
  "Ctrl+\\\\ 侧栏": "Ctrl+\\ Sidebar",

  // Group chat & skills & plugins
  "将多个独立隔离的 Muse 账号与 OpenAI 兼容 API / 本地 CLI Agent 拉入群聊，支持并行讨论、评审流水线、A2A 接力与按额度自动选号。":
    "Combine isolated Muse accounts with OpenAI-compatible API or local CLI agents for parallel discussions, review pipelines, A2A relay, and quota-aware routing.",
  "在下方输入问题，可点名特定成员、使用「@Muse 自动选号」按剩余额度智能路由，或直接发给全体成员。":
    "Ask below — mention specific members, use @Muse for quota-aware auto-routing, or send to everyone.",
  "协作模式": "Workflow",
  "并行": "Parallel",
  "评审流": "Review",
  "A2A接力": "A2A Relay",
  "接力上限": "Max Hops",
  "@全体成员": "@Everyone",
  "插件附带": "From Plugin",
  "内置预设：": "Built-in Presets:",
  "目录：": "Directory:",
  "没有匹配的技能。": "No matching skills.",
  "内置": "Built-in",
  "自定义": "Custom",

  // Sync & Backup
  "加密备份与云同步": "Encrypted Backup & Cloud Sync",
  "所有账号 Cookie、代理配置、群聊记录与 Skill/插件均采用本地 AES-256-GCM 端到端加密。":
    "All account cookies, proxies, group chats, skills, and plugins are encrypted locally with AES-256-GCM.",
  "口令仅在本地用于 PBKDF2-SHA256 密钥派生与加解密，绝不上传。导入采用增量合并，不会覆盖本地已有数据。":
    "Passphrase is used locally for PBKDF2-SHA256 key derivation and never uploaded. Imports merge incrementally.",
  "加密 / 解密口令（至少 4 位）": "Encryption / Decryption Passphrase (min 4 chars)",
  "兼容坚果云、Nextcloud、AList / OpenList、NAS 等标准 WebDAV 服务（公网强制 HTTPS，局域网支持 HTTP）。":
    "Compatible with Nextcloud, Jianguoyun, AList/OpenList, and NAS WebDAV (HTTPS required for public endpoints).",
  "WebDAV 目录地址": "WebDAV Directory URL",
  "用户名": "Username",
  "应用密码": "App Password",
  "同步文件名": "Sync Filename",
  "测试连接": "Test Connection",
  "选择旧版扩展导出的": "Select legacy extension export",
  "，一键迁移全部账号与登录态到独立桌面容器。": "to migrate all accounts and sessions in one click.",

  // Mobile Relay modal
  "未开启": "Off",
  "正在启动局域网服务…": "Starting LAN relay server…",
  "启用手机端远程连接": "Enable Mobile Remote Connection",
  "电脑保持开机时，手机浏览器扫码即可像 App 一样控制所有 Muse 账号与群聊":
    "Scan the QR code on your phone to control all desktop Muse accounts and group chats over E2EE.",
  "局域网 / Tailscale 直连": "LAN / Tailscale Direct",
  "公网加密中继 (4G/5G)": "Public E2EE Relay (4G/5G)",
  "手机相机扫码即用（可添加到主屏幕）": "Scan with phone camera (Add to Home Screen for PWA)",
  "复制配对链接": "Copy Pairing URL",
  "本机浏览器预览": "Preview in Browser",
  "点击上方「立即开启」后，将自动生成局域网 / Tailscale 扫码配对二维码。":
    'Enable the toggle above to generate a LAN / Tailscale pairing QR code.',
  "监听端口": "Listen Port",
  "应用端口": "Apply Port",
  "手机需与电脑在同一 Wi-Fi 或 Tailscale 虚拟局域网":
    "Phone and computer must be on the same Wi-Fi or Tailscale network",
  "Cloudflare Worker 中继地址（AES-256-GCM 端到端加密，服务器看不到明文）":
    "Cloudflare Worker Relay URL (AES-256-GCM E2EE; server never sees plaintext)",
  "保存并连接": "Save & Connect",
  "查看 1 分钟部署说明": "View 1-min Deploy Guide",
  "🔧 部署报错 / 不确定好没好？粘贴终端输出一键排障":
    "🔧 Deploy issue? Paste terminal output for instant diagnosis",
  "自动识别常见部署报错，或自动提取网址并实测连通性":
    "Automatically detects common deploy errors or extracts URL and tests connectivity",
  "立即诊断": "Diagnose",
  "原因：": "Cause:",
  "解决：": "Fix:",
  "复制命令": "Copy Command",
  "4G / 5G 外网端到端加密配对码": "4G / 5G Public E2EE Pairing QR",
  "加密密钥仅保存在二维码与本地设备中，中继服务器仅转发密文。":
    "Encryption keys stay only in the QR code and your devices; relay only forwards ciphertext.",
  "复制外网配对链接": "Copy Public Pairing URL",
  "填入你的 Cloudflare Worker 中继地址并开启服务后，这里会生成外网端到端加密配对二维码。":
    "Enter your Cloudflare Worker URL and enable relay to generate the public E2EE QR code.",
  "重置配对密钥": "Reset Pairing Secret",
  "完成": "Done",

  // Downloads & Update modals
  "当前没有下载记录": "No downloads yet",
  "下载管理 · 保存至「下载」文件夹": "Downloads · Saved to Downloads folder",
  "清空已完成": "Clear Finished",
  "打开下载文件夹": "Open Downloads Folder",
  "软件更新 · Muse Switcher": "Software Update · Muse Switcher",
  "⚠️ 自动更新失败（未重启）": "⚠️ Auto-update failed (not restarted)",
  "点击下方「重试自动更新」将自动启用兼容通道重试；若网络仍受限，可点「前往 GitHub」手动下载安装包覆盖安装。":
    'Click "Retry Update" below, or open GitHub Releases to download and install manually.',
  "前往 GitHub": "Open GitHub",
  "稍后再说": "Later",
  "知道了": "Got It",

  // Account, Quick Prompts, Group, Agent, Skill, Plugin modals
  "账号名称 / 备注名（留空则自动识别邮箱）": "Account Alias (leave blank to auto-detect email)",
  "登录关联邮箱（修改后自动锁定，不会被 Muse 内绑定的收发信邮箱覆盖）":
    "Login Email (locked once edited; won't be overwritten by in-app mail)",
  "备注说明（选填）": "Notes (optional)",
  "分组标签（选填，多个标签用逗号分隔）": "Tags (optional, comma-separated)",
  "独立代理（选填，支持 HTTP / SOCKS5，如 http://127.0.0.1:7890）":
    "Dedicated Proxy (optional, HTTP / SOCKS5, e.g. http://127.0.0.1:7890)",
  "自定义时区（选填，如 America/Los_Angeles、Asia/Shanghai）":
    "Custom Timezone (optional, e.g. America/Los_Angeles)",
  "导入 Cookie（可选，支持 JSON 数组 / Netscape cookies.txt / HTTP Cookie 请求头）":
    "Import Cookies (optional: JSON array / Netscape cookies.txt / HTTP Cookie header)",
  "提示：同时包含 .muse.ai 与 .meta.com Cookie 时，可自动识别真实邮箱。":
    "Tip: Include both .muse.ai and .meta.com cookies to auto-detect account email.",
  "管理常用 Prompt 快捷指令": "Manage Quick Prompts",
  "暂无常用指令，可在下方新增。": "No quick prompts yet. Add one below.",
  "指令内容（点击胶囊填入 Muse 输入框，Shift+点击直接发送）":
    "Prompt Content (click pill to insert, Shift+Click to send immediately)",
  "群聊名称": "Group Chat Name",
  "选择群成员（可多选 Muse 账号与外部 API/CLI Agent）":
    "Select Members (Muse accounts and external API/CLI agents)",
  "暂无可选账号或外部 Agent，请先添加。": "No accounts or external agents available yet.",
  "保存群聊": "Save Group Chat",
  "尚未添加外部 API 或 CLI Agent。": "No external API or CLI agents added yet.",
  "外部 API / 本地 CLI Agent 管理": "External API / Local CLI Agents",
  "快速填充：": "Quick Fill:",
  "Ollama 本地": "Ollama Local",
  "类型": "Type",
  "OpenAI 兼容 API": "OpenAI-Compatible API",
  "本地 CLI 工具": "Local CLI Tool",
  "成员名称": "Member Name",
  "CLI 命令": "CLI Command",
  "工作目录（选填）": "Working Directory (optional)",
  "共享背景上下文（自动同步给所有群成员）": "Shared Background Context (synced to all members)",
  "从全局 Skill 库一键引入：": "Attach from Global Skill Library:",
  "当前群聊暂未挂载技能，点击上方按钮从 Skill 库引入。":
    "No skills attached to this group yet. Pick one above.",
  "群聊知识库、技能与角色": "Group Knowledge, Skills & Roles",
  "共享上下文": "Shared Context",
  "成员角色": "Member Roles",
  "技能名称": "Skill Name",
  "Slash 触发词 (/slug)": "Slash Trigger (/slug)",
  "分类": "Category",
  "生效范围": "Scope",
  "全局（Muse 对话 + 群聊）": "Global (Muse + Group Chat)",
  "仅 Muse 对话": "Muse Chat Only",
  "仅群聊": "Group Chat Only",
  "简短描述": "Short Description",
  "保存 Skill": "Save Skill",
  "安装自定义 Muse 插件（JSON 清单）": "Install Custom Muse Plugin (JSON Manifest)",
  "支持声明": "Supports declaring",
  "与": "and",
  "填入示例插件": "Fill Example Plugin",
  "验证并安装": "Validate & Install",
  "点击冷却时间（毫秒）": "Click Cooldown (ms)",
  "额外拦截高危关键词（逗号分隔，命中则绝不自动点击）":
    "Extra Dangerous Keywords (comma-separated, never auto-clicked)",
  "后台巡检间隔（分钟，0 为仅手动）": "Background Check Interval (minutes, 0 = manual)",
  "注入到 Muse 页面的自定义 CSS": "Custom CSS Injected into Muse Pages",

  // Placeholders & Tooltips
  "输入群聊问题（⌘/Ctrl + Enter 发送，支持 @成员名 或 @Muse）…":
    "Ask the group (⌘/Ctrl + Enter to send, @member or @Muse)…",
  "搜索技能名 / slug / 分类…": "Search skills by name / slug / category…",
  "输入自定义口令…": "Enter custom passphrase…",
  "例如 https://dav.jianguoyun.com/dav/muse-switcher/":
    "e.g. https://dav.example.com/dav/muse-switcher/",
  "留空表示使用内置 Muse 适配规则…": "Leave blank to use built-in Muse selectors…",
  "例如：wss://muse-switcher-relay.your-name.workers.dev":
    "e.g. wss://muse-switcher-relay.your-name.workers.dev",
  "把终端的报错信息（如 ✘ [ERROR] ...）或部署后打印的网址整段粘贴到这里…":
    "Paste terminal error output or deployed Worker URL here…",
  "例如 Muse 主号 / work@gmail.com": "e.g. Primary Muse / work@gmail.com",
  "留空则重新从 Meta 账户中心自动识别": "Leave blank to auto-detect from Meta Account Center",
  "如：Plus 订阅 / 备用号": "e.g. Pro account / backup",
  "例如：主力, 调研, 免费备用": "e.g. primary, research, backup",
  "留空则跟随系统代理": "Leave blank to follow system proxy",
  "留空跟随系统时区": "Leave blank to follow system timezone",
  "粘贴 muse.ai（及可选 meta.com）Cookie，系统自动过滤其他域名…":
    "Paste muse.ai (and optional meta.com) cookies; other domains are filtered out…",
  "例如：翻译成英文 / 生成周报": "e.g. Translate to English / Weekly Summary",
  "输入完整提示词…": "Enter full prompt text…",
  "例如：架构评审组 / Muse 讨论群": "e.g. Architecture Review / Muse Squad",
  "如 DeepSeek / Claude-Code": "e.g. DeepSeek / Claude Code",
  "输入项目背景、目标约束或已沉淀的讨论结论…":
    "Enter project context, constraints, or pinned conclusions…",
  "例如：资深架构师 / 安全审计官 / 产品经理":
    "e.g. Principal Architect / Security Auditor / PM",
  "如：代码安全审查": "e.g. Code Security Review",
  "如：sec-review": "e.g. sec-review",
  "工程 / 调研 / 写作": "Engineering / Research / Writing",
  "一句话说明这个技能做什么": "One-line summary of what this skill does",
  "输入详细的提示词或工作流指令…": "Enter detailed prompt or workflow instructions…",
  "粘贴插件清单 JSON…": "Paste plugin manifest JSON…",
  "例如：drop table, 生产环境, 格式化": "e.g. drop table, production, format",
  "查看下载进度与文件": "View downloads & files",
  "查看最近下载的文件": "View recent downloads",
  "已后台预热，点击即可秒切": "Warm in background — click for instant switch",
  "已置顶": "Pinned",
  "账号设置 / 标签 / 代理 / Cookie": "Account settings / tags / proxy / cookies",
  "点击立即切换到该账号处理确认": "Click to open this account and review approval",
  "刷新所有账号额度": "Refresh all account quotas",
  "删除群聊": "Delete group chat",
  "填入当前 Muse 对话框": "Insert into active Muse composer",
  "导出 SKILL.md": "Export SKILL.md",
  "导出插件 JSON": "Export Plugin JSON",
  "卸载插件": "Uninstall Plugin",
  "立即作废旧二维码与已配对手机": "Immediately revoke old QR codes and paired phones",
  "移除": "Remove",
  "最多 3 个（更流畅）": "Up to 3 (Faster Switch)",
  "最多 8 个（全预热）": "Up to 8 (Keep All Warm)",
  "后台账号静默休眠（降低同 IP 风控）": "Hibernate & Auto-Reclaim Idle Background Accounts",
  "切走后自动暂停隐藏账号的后台长连接与心跳请求，减少同网络下的并发活动并节省内存与电量；切回时自动无感恢复。":
    "Suspends background connections after switching away and automatically unloads idle WebViews after 4 min to save RAM and battery (sessions stay saved on disk).",
  "后台任务完成与授权提醒（macOS 系统通知）": "Background Completion & Approval Notifications",
  "后台任务完成与授权提醒（系统通知）": "Background Completion & Approval Notifications",
  "当后台或最小化的 Muse 账号完成回复，或等待授权确认时，发送系统通知，点击直达对应账号。":
    "Send a desktop notification when a background account finishes replying or requests tool approval.",
  "关闭窗口时最小化到系统托盘": "Minimize to System Tray on Close",
  "保留菜单栏快捷入口与后台保活状态。": "Keep menu bar / tray shortcut active when closing the window.",
  "后台静默保活 / 额度巡检间隔": "Background Quota & Keep-Alive Interval",
  "按设定间隔静默巡检账号额度与会话状态。": "Silently refresh account quota and session status on this interval.",
  "立即释放后台内存": "Free Background Memory",
  "立即卸载所有非当前展示的后台 WebView 进程以释放内存（账号登录态与 Cookie 会完整保留在本地磁盘）。":
    "Immediately unload all hidden background WebView processes to reclaim RAM (login sessions & cookies remain persisted on disk).",
  "释放内存": "Free RAM",
  "全局呼出快捷键": "Global Show/Hide Shortcut",
  "快捷键": "Shortcut",
  "外观与个性化": "Appearance & Personalization",
  "头像动态主题色": "Dynamic Avatar Accent",
  "开启后根据当前选中账号头像提取强调色（默认关闭，保持原生蓝白/深色质感）。":
    "Subtly adapt the accent color from the active account avatar (off by default).",
  "数据目录与高级适配": "Data Directory & Site Adapters",
  "本地数据目录": "Local Data Directory",
  "技能目录": "Skills Directory",
  "站点选择器覆写（高级）": "Site Adapter Overrides (Advanced)",
  "保存覆写": "Save Overrides",
  "恢复默认": "Reset Defaults",
  "外观与语言": "Appearance & Language",
  "隐私与安全": "Privacy & Security",
  "每 15 分钟": "Every 15 min",
  "每 30 分钟": "Every 30 min",
  "每 60 分钟": "Every 60 min",
  "每 2 小时": "Every 2 hours",
  "关闭定时巡检": "Disabled",

  // Group chat, skills, plugins, sync
  "创建一个 Muse 多号协作群聊": "Create a Multi-Account Muse Group Chat",
  "创建群聊": "Create Group Chat",
  "Skill 技能库（兼容 SKILL.md）": "Skill Library (SKILL.md Compatible)",
  "Muse 插件管理": "Muse Plugins",
  "加密备份与跨设备同步": "Encrypted Backup & Cross-Device Sync",
  "导出加密备份": "Export Encrypted Backup",
  "导入加密备份": "Import Encrypted Backup",
  "保存配置": "Save Config",
  "取消": "Cancel",
  "确定": "Confirm",
  "保存": "Save",
  "关闭": "Close",
  "删除": "Delete",
  "编辑": "Edit",
  "刷新": "Refresh",
  "新建": "New",
  "导入": "Import",
  "清空": "Clear",
  "启用": "Enabled",
  "已禁用": "Disabled",
  "已启用": "Enabled",
  "发送": "Send",
  "重试": "Retry",
  "复制": "Copy",
  "手机互联（Muse Relay）": "Mobile Relay (Muse Relay)",
  "已停止": "Stopped",
  "运行中": "Running",
  "全部成员": "All Members",
  "并行讨论": "Parallel",
  "评审流水线": "Review Pipeline",
  "A2A 接力": "A2A Relay",
  "新话题": "New Topic",
  "知识库": "Shared Context",
  "外部 Agent": "External Agents",
  "添加外部 Agent": "Add External Agent",
  "导入本地 .md": "Import .md",
  "扫描文件夹": "Scan Folder",
  "跨号同步": "Cross-Account Sync",
  "技能库": "Skills",
  "插件": "Plugins",
  "释放后台容器内存": "Free Background WebView Memory",
  // Backend notices / errors / updater messages (surfaced via toast & modals)
  "下载更新包失败": "Failed to download the update package",
  "正在启动安装程序…": "Starting the installer…",
  "解析版本信息失败": "Failed to parse version information",
  "正在下载 Windows 安装包…": "Downloading the Windows installer…",
  "正在检查 GitHub 最新版本…": "Checking GitHub for the latest version…",
  "当前 Release 暂未包含 Windows 安装包，请点「前往 GitHub」手动下载":
    "This release has no Windows installer yet. Open GitHub to download manually.",
  "发送内容不能为空": "Message cannot be empty",
  "消息内容不能为空": "Message cannot be empty",
  "发送失败": "Send failed",
  "发送失败，请确认账号已登录且页面加载完成": "Send failed. Make sure the account is signed in and the page has loaded.",
  "回复异常": "Reply error",
  "外部成员已被删除": "External member was deleted",
  "当前群聊没有可用的在线成员": "No available online members in this group",
  "未找到群聊": "Group chat not found",
  "群聊不存在": "Group chat not found",
  "未找到可重试消息": "No message available to retry",
  "缺少原始提问": "Original question is missing",
  "等待回复超时": "Timed out waiting for a reply",
  "等待账号就绪超时": "Timed out waiting for the account to become ready",
  "已保存常用指令": "Quick prompt saved",
  "已保存账号配置": "Account settings saved",
  "已关闭手机互联": "Mobile Relay turned off",
  "已开启手机互联（Muse Relay）": "Mobile Relay turned on (Muse Relay)",
  "已创建独立隔离 Muse 账号容器": "Created an isolated Muse account container",
  "已清理该账号会话，请重新登录": "Cleared this account's session. Please sign in again.",
  "已自动切换到额度最充裕的账号": "Switched to the account with the most quota",
  "已切换至最充裕账号并填入交接上下文": "Switched to the best-quota account and inserted handoff context",
  "当前未选中 Muse 账号": "No Muse account selected",
  "当前页面未检测到可导出的对话消息": "No exportable conversation found on this page",
  "暂无其他可用账号": "No other available accounts",
  "暂无其他可用账号可接力续聊": "No other available account to continue the conversation",
  "暂无可用账号": "No available accounts",
  "名称不能为空": "Name cannot be empty",
  "标题和内容不能为空": "Title and content cannot be empty",
  "Skill 名称不能为空": "Skill name cannot be empty",
  "技能不存在": "Skill not found",
  "插件不存在": "Plugin not found",
  "插件未启用": "Plugin is not enabled",
  "内置插件不支持删除": "Built-in plugins cannot be deleted",
  "Webhook 不存在": "Webhook not found",
  "WebDAV 配置无效": "Invalid WebDAV configuration",
  "站点适配 JSON 格式无效": "Invalid site adapter JSON",
  "下载未完成": "Download incomplete",
  "主窗口不存在": "Main window not found",
  "方案初稿": "Draft",
  "交叉评审": "Cross-Review",
  "综合定稿": "Synthesis",
  "初稿失败，评审已跳过": "Draft failed; review skipped",
  "当前没有可沉淀的完整回复": "No complete reply to pin yet",
  "已将本轮结论沉淀至群聊共享上下文": "Pinned this round's conclusion to the group shared context",
  // Relay diagnostics, backup/cookie/proxy errors, seeded labels
  "中继地址格式": "Relay URL Format",
  "中继地址格式无效": "Invalid relay URL format",
  "地址格式不正确，请填写如 wss://muse-switcher-relay.xxx.workers.dev":
    "Invalid address format. Use e.g. wss://muse-switcher-relay.xxx.workers.dev",
  "请填写 Cloudflare Worker 部署完成后显示的 workers.dev 域名（支持直接粘贴 https:// 或 wss://）。":
    "Enter the workers.dev domain shown after deploying the Cloudflare Worker (https:// or wss:// both work).",
  "中继服务可达性 (/health)": "Relay Reachability (/health)",
  "初始化网络检测失败": "Network check failed to start",
  "请检查系统网络配置": "Check your system network settings",
  "返回 HTTP 404（未找到中继路由）": "Returned HTTP 404 (relay route not found)",
  "该域名上未部署 Muse 中继服务（HTTP 404）": "No Muse relay service deployed on this domain (HTTP 404)",
  "请确认已进入仓库的 relay-worker 目录执行 npx wrangler deploy，而不是在根目录或 Cloudflare Pages 部署。":
    "Make sure you ran npx wrangler deploy inside the relay-worker directory, not the repo root or Cloudflare Pages.",
  "请检查是否填错了域名，或 Worker 是否已正常上线。": "Check the domain spelling and that the Worker is deployed.",
  "无法连接到中继服务器": "Cannot connect to the relay server",
  "请确认电脑网络/代理畅通，且域名拼写正确。": "Check your network/proxy and the domain spelling.",
  "连接被服务器立即关闭": "Connection closed immediately by the server",
  "实时加密通道握手 (WebSocket)": "Encrypted Channel Handshake (WebSocket)",
  "HTTP 可达但 WebSocket 通道握手失败": "HTTP reachable but WebSocket handshake failed",
  "常见原因：1) 本地代理未开启 WebSocket 转发；2) Worker 未包含 Durable Objects（请在 relay-worker 目录重新执行 npx wrangler deploy）。":
    "Common causes: 1) local proxy blocks WebSocket; 2) Worker lacks Durable Objects (re-run npx wrangler deploy in relay-worker).",
  "等待中继握手响应超时（6秒）": "Relay handshake timed out (6s)",
  "WebSocket 握手超时": "WebSocket handshake timed out",
  "请检查代理/防火墙是否阻止了 WebSocket 连接。": "Check whether your proxy/firewall blocks WebSocket connections.",
  "端到端加密密钥无效，请点击重置配对密钥": "Invalid E2EE key. Reset the pairing secret.",
  "公网中继连接超时，正在重连…": "Public relay connection timed out; reconnecting…",
  "代理地址格式无效，请使用 http://、https:// 或 socks5://": "Invalid proxy address. Use http://, https://, or socks5://",
  "不支持的代理协议，仅支持 http / https / socks5": "Unsupported proxy protocol. Only http / https / socks5 are supported.",
  "代理地址缺少主机名": "Proxy address is missing a hostname",
  "Cookie 内容为空": "Cookie content is empty",
  "未解析到有效的 Muse / Meta Cookie": "No valid Muse / Meta cookies found",
  "旧版导出 JSON 格式无效": "Invalid legacy export JSON",
  "未在文件中找到账号数组": "No account array found in the file",
  "加密口令至少需要 4 位字符": "Encryption passphrase needs at least 4 characters",
  "加密口令长度至少需要 4 位": "Encryption passphrase needs at least 4 characters",
  "请输入至少 4 位解密口令": "Enter a decryption passphrase of at least 4 characters",
  "初始化加密器失败": "Failed to initialize encryption",
  "加密备份失败": "Failed to encrypt the backup",
  "密文异常": "Ciphertext is corrupted",
  "备份文件格式无效": "Invalid backup file format",
  "备份文件内容格式无效": "Invalid backup file content",
  "备份文件不是合法的 JSON 格式": "Backup file is not valid JSON",
  "不支持的备份文件格式": "Unsupported backup file format",
  "不支持的备份文件格式（需要 .musebackup 加密备份）": "Unsupported backup format (needs an encrypted .musebackup file)",
  "备份加密头无效": "Invalid backup encryption header",
  "备份数据结构损坏": "Backup data structure is corrupted",
  "解密初始化失败": "Failed to initialize decryption",
  "口令错误或备份文件已损坏": "Wrong passphrase or corrupted backup file",
  "解密失败：口令不正确或备份文件已损坏": "Decryption failed: wrong passphrase or corrupted backup file",
  "解密后内容解析失败": "Failed to parse decrypted content",
  "旧版扩展导出文件不是合法 JSON": "Legacy extension export is not valid JSON",
  "未检测到旧版 Muse Switcher 扩展的 profiles 字段": "No profiles field found in the legacy Muse Switcher extension export",
  "profiles 格式无效": "Invalid profiles format",
  "旧版扩展备份中没有任何可导入的账号": "No importable accounts in the legacy extension backup",
  "请填写 WebDAV 地址": "Enter the WebDAV URL",
  "WebDAV 地址格式无效": "Invalid WebDAV URL",
  "请输入有效的 WebDAV 地址（https://...）": "Enter a valid WebDAV URL (https://...)",
  "请输入有效的 WebDAV 地址": "Enter a valid WebDAV URL",
  "公网 WebDAV 仅支持 HTTPS（局域网地址可使用 HTTP）": "Public WebDAV requires HTTPS (HTTP allowed on LAN only)",
  "连接成功，云端已存在同步文件": "Connected. A sync file already exists in the cloud.",
  "连接成功，云端尚无备份文件（上传后自动创建）": "Connected. No cloud backup yet (created on first upload).",
  "云端尚未找到备份文件，请先在另一端点击加密上传": "No cloud backup found yet. Upload from the other device first.",
  "创建网络客户端失败": "Failed to create the network client",
  "Cookie JSON 语法无效，请检查粘贴内容是否完整": "Invalid Cookie JSON. Check the pasted content is complete.",
  "JSON 必须是 Cookie 数组或包含 cookies 数组的对象": "JSON must be a cookie array or an object containing a cookies array",
  "未能从粘贴内容中解析出有效 Cookie，支持 JSON、Netscape cookies.txt 或 Cookie 请求头":
    "No valid cookies parsed from the pasted content. JSON, Netscape cookies.txt, and Cookie headers are supported.",
  "总结要点": "Summarize Key Points",
  "核查来源": "Verify Sources",
  "转成表格": "Convert to Table",
  "继续深入": "Go Deeper",
  "深度调研简报": "Deep Research Brief",
  "严格代码评审": "Strict Code Review",
  "精炼中文表达": "Concise Expression",
  "Muse 自动授权确认守护": "Muse Auto-Approval Guard",
  "页内 Skill 快捷指令 (/slash)": "In-Page Skill Shortcuts (/slash)",
  "Muse 对话导出 Markdown": "Muse Conversation Markdown Export",
  "Muse 页面布局与样式增强": "Muse Page Layout & Style Enhancements",
  "后台保活与额度自动巡检": "Background Keep-Alive & Quota Checks",
  "中英互译（信达雅）": "Translate (ZH/EN)",
  "通用适配兜底": "Generic Adapter Fallback",
  "确定清理该账号隔离容器内的所有登录态并重新登录？": "Clear all sign-in sessions in this account's isolated container and sign in again?",
  "确定删除该账号及其隔离容器数据？": "Delete this account and its isolated container data?",
  "确定删除该群聊？": "Delete this group chat?",
  "开启新话题：点击「确定」保留共享上下文，点击「取消」同时清空共享上下文。":
    "Start a new topic: OK keeps the shared context, Cancel also clears it.",
  "确定删除该 Skill？": "Delete this Skill?",
  "确定卸载该自定义插件及其附带技能？": "Uninstall this custom plugin and its bundled skills?",
  "确定要重置配对密钥吗？旧二维码与已配对的手机将立即断开，需要重新扫码。":
    "Reset the pairing secret? Old QR codes and paired phones will disconnect immediately and must re-scan.",
  // Skill & Plugin page: presets, seeded skills/plugins, quick prompts (display only)
  "极致简洁中文": "Ultra-Concise Replies",
  "架构与风险评审": "Architecture & Risk Review",
  "交叉事实核查": "Cross Fact-Check",
  "深度调研报告": "Deep Research Report",
  "代码重构专家": "Code Refactor Expert",
  "通用": "General",
  "工程": "Engineering",
  "评审": "Review",
  "调研": "Research",
  "约束回复直接给结论和关键点，禁止寒暄和铺垫。": "Forces replies to lead with the conclusion and key points — no small talk or preamble.",
  "从稳定性、边界情况、安全性和性能四个维度输出意见。": "Reviews from four angles: stability, edge cases, security, and performance.",
  "要求先指出前序发言或前提中的漏洞，再补充新结论。": "Points out flaws in earlier statements or assumptions before adding new conclusions.",
  "结构化输出背景、多维对比表、核心结论与来源标注。": "Structured output: background, multi-dimension comparison table, key conclusions, and cited sources.",
  "聚焦可读性、模块化、类型安全与最小变更原则。": "Focuses on readability, modularity, type safety, and minimal-change refactoring.",
  "统一使用简体中文回复；直接给结论、关键依据和可执行方案，禁止客套和冗余铺垫。": "Reply concisely: lead with the conclusion, key evidence, and an actionable plan. No pleasantries or redundant preamble.",
  "分析技术方案时优先检查边界情况、并发竞争、权限安全与资源占用，明确指出取舍、潜在风险和可落地的修复建议。": "When analyzing a technical design, check edge cases, concurrency races, permission security, and resource usage first; spell out trade-offs, potential risks, and practical fixes.",
  "若共享上下文或前序成员发言存在事实错误、逻辑矛盾、假设漏洞或遗漏，请先逐条指出并修正，再给出补充判断。": "If the shared context or earlier members' statements contain factual errors, contradictions, flawed assumptions, or gaps, point them out and correct them one by one before adding your own judgment.",
  "请以结构化调研报告格式回答：1) 核心结论摘要（3条以内）；2) 关键维度对比表；3) 风险与盲区；4) 推荐下一步行动。": "Answer as a structured research report: 1) key conclusions (max 3); 2) comparison table of key dimensions; 3) risks and blind spots; 4) recommended next steps.",
  "审查或重构代码时遵循最小变更原则：优先消除隐蔽 bug、边界漏洞和重复逻辑，保持接口向后兼容，并附上关键改动说明与测试建议。": "When reviewing or refactoring code, follow the minimal-change principle: first remove hidden bugs, edge-case holes, and duplicated logic; keep interfaces backward compatible; include key change notes and test suggestions.",
  "先给结论，再按事实、数据来源、竞品对比、风险与建议分节输出。": "Conclusion first, then sections on facts, data sources, competitor comparison, risks, and recommendations.",
  "调研分析": "Research & Analysis",
  "# 深度调研简报规范\n- 开篇先给出 3 句以内的核心结论。\n- 区分【已核实事实】与【合理推断】，关键结论标注来源或依据。\n- 至少列出 2 条反面观点或潜在风险。\n- 结尾附带可执行的下一步行动清单。": "# Deep Research Brief Rules\n- Open with the core conclusion in 3 sentences or fewer.\n- Separate [Verified Facts] from [Reasonable Inference]; cite sources or evidence for key conclusions.\n- Include at least 2 counterarguments or potential risks.\n- End with an actionable next-steps checklist.",
  "按 P0/P1/P2 优先级定位安全漏洞、并发竞态与边界缺陷并给出最小修复补丁。": "Finds security holes, concurrency races, and edge-case defects by P0/P1/P2 priority, with minimal fix patches.",
  "研发工程": "Engineering",
  "# 严格代码评审清单\n- 按 P0（阻断/安全）、P1（逻辑缺陷/性能）、P2（可维护性）分级。\n- 重点核查空值边界、并发锁、鉴权越权、错误吞没与资源泄漏。\n- 每条问题给出具体代码位置与最小可行修复方案。": "# Strict Code Review Checklist\n- Grade issues P0 (blocking/security), P1 (logic/performance), P2 (maintainability).\n- Focus on null/empty boundaries, concurrency locks, auth bypass, swallowed errors, and resource leaks.\n- For each issue, give the exact code location and the smallest viable fix.",
  "去除空话与客套，直击要点，优先使用短句与结构化列表。": "Cuts fluff and pleasantries, gets straight to the point, prefers short sentences and structured lists.",
  "写作排版": "Writing & Formatting",
  "# 精炼表达约束\n- 禁止开场寒暄和复述问题。\n- 优先用编号列表与 Markdown 表格表达复杂信息。\n- 若问题存在关键前提缺失，先给最优默认答案，再补充 1~2 个澄清问题。": "# Concise Expression Rules\n- No opening pleasantries or restating the question.\n- Prefer numbered lists and Markdown tables for complex information.\n- If a key premise is missing, give the best default answer first, then add 1-2 clarifying questions.",
  "工具权限自动审批": "Tool Permission Auto-Approval",
  "自动识别 Muse 页面中的工具/命令单次授权弹窗并点击「允许」，严格拦截删除、退出登录、支付、改密等高危操作。": "Detects one-time tool/command approval prompts on Muse pages and clicks Allow, while strictly blocking destructive, sign-out, payment, and password actions.",
  "监听 Muse 工具/网页操作授权弹窗，自动点击「单次允许」；遇到删除、支付、登出等高危操作自动跳过。": "Watches for Muse tool/web approval prompts and clicks Allow Once; automatically skips dangerous actions like delete, payment, and sign-out.",
  "在 Muse 对话框中输入 / 触发全局 Skill 与插件快捷指令补全，一键展开技能模板，并支持右上角快速注入。": "Type / in the Muse composer to trigger global Skill and plugin shortcut completion, expand skill templates in one click, with quick inject from the top bar.",
  "在 Muse 对话框中输入 / 触发全局 Skill 与插件快捷指令补全，一键展开技能模板，并支持顶栏快捷注入。": "Type / in the Muse composer to trigger global Skill and plugin shortcut completion, expand skill templates in one click, with quick inject from the top bar.",
  "将当前内容提炼为 3-5 条核心结论": "Distill the current content into 3-5 key conclusions",
  "请将以下内容提炼为 3~5 条核心结论，并列出待办事项：\n\n{{input}}": "Distill the following into 3-5 key conclusions and list the action items:\n\n{{input}}",
  "自动识别语言并给出自然流畅的译文": "Detects the language and produces a natural, fluent translation",
  "请将以下内容自然流畅地翻译（中文翻英文，其他语言翻简体中文），保留术语准确性：\n\n{{input}}": "Translate the following naturally and fluently (Chinese to English, other languages to Chinese), keeping terminology accurate:\n\n{{input}}",
  "一键提取当前 Muse 会话的完整消息记录，导出为结构化 Markdown 文件或复制到剪贴板。": "Extracts the full message history of the current Muse session in one click and exports it as structured Markdown or copies it to the clipboard.",
  "一键提取当前 Muse 会话的完整消息记录，导出为结构化 Markdown 文件。": "Extracts the full message history of the current Muse session in one click and exports it as structured Markdown.",
  "向 Muse 页面安全注入自定义 CSS（如宽屏对话、紧凑排版、隐藏冗余横幅等）。": "Safely injects custom CSS into Muse pages (wide chat, compact layout, hide redundant banners, etc.).",
  "定时检测已登录 Muse 账号的会话有效性与订阅/额外额度，支持同代理防限流隔离。": "Periodically checks signed-in Muse accounts' session validity and subscription/extra quota, with same-proxy rate-limit isolation.",
  "定时检测已登录 Muse 账号的会话有效性与订阅/额外额度，支持后台预热秒切与可选同代理隔离。": "Periodically checks signed-in Muse accounts' session validity and subscription/extra quota, with background warm-up instant switching and optional same-proxy isolation.",
  "Muse 开发者效率套件": "Muse Developer Toolkit",
  "包含代码审查快捷指令、紧凑阅读 CSS 以及 PR 评审技能包。": "Includes code-review shortcuts, compact-reading CSS, and a PR review skill pack.",
  "PR 变更审查": "PR Change Review",
  "按严重度输出 Code Review 意见": "Code review feedback ordered by severity",
  "严格类型检查思维": "Strict Type-Checking Mindset",
  "回答编程问题时显式校验空值、错误路径与边界类型。": "Explicitly validates nulls, error paths, and boundary types when answering programming questions.",
  "编写或分析代码时，显式检查 null/undefined、异步异常和并发竞态，不省略错误处理。": "When writing or analyzing code, explicitly check null/undefined, async exceptions, and concurrency races; never skip error handling.",
  "请将上述内容提炼为 3~5 条核心结论，并列出下一步行动项：": "Distill the above into 3-5 key conclusions and list the next action items:",
  "请逐条核查上述结论中的关键事实与数据来源，标出不确定项：": "Verify the key facts and data sources in the above conclusions one by one, and flag uncertainties:",
  "请把上述信息整理为结构化 Markdown 对比表格，突出差异与结论：": "Organize the above into a structured Markdown comparison table highlighting differences and conclusions:",
  "请顺着当前思路继续展开细节，补充可执行方案与潜在风险：": "Continue expanding on the current line of thought with details, an actionable plan, and potential risks:",
  "已添加预设技能": "Preset skill added",
  "未命名技能": "Untitled Skill",
};

const REGEX_RULES: Array<[RegExp, string]> = [
  [/^当前\s*v([\d.]+)$/, "Current v$1"],
  [/^当前版本\s*v([\d.]+)$/, "Current v$1"],
  [/^最新\s*v([\d.]+)$/, "Latest v$1"],
  [/^安装包约\s*(.+)$/, "Installer ~$1"],
  [/^知识与技能\s*\((\d+)\)$/, "Knowledge & Skills ($1)"],
  [/^群聊技能\s*\((\d+)\)$/, "Group Skills ($1)"],
  [/^配置插件[：:]\s*(.+)$/, "Configure Plugin: $1"],
  [/^●\s*局域网服务运行中\s*\(端口\s*(\d+)\)$/, "● LAN Relay Running (Port $1)"],
  [/^(\d+)\s*个账号等待确认[：:]\s*(.+)$/, "$1 account(s) awaiting approval: $2"],
  [/^(\d+)\s*人$/, "$1 members"],
  [/^(\d+)\s*跳$/, "$1 hops"],
  [/^(\d+)\s*条消息\s*·\s*(.+)$/, "$1 messages · $2"],
  [/^(\d+)\s*个技能已启用$/, "$1 skills enabled"],
  [/^(\d+)\s*成员$/, "$1 members"],
  [/^(\d+)\s*群聊\s*·\s*(\d+)\s*外部成员$/, "$1 groups · $2 external"],
  [/^自动选号:\s*(.+)$/, "Auto-route: $1"],
  [/^当前已是最新版本\s*[（(]?\s*v?([\d.]+)\s*[）)]?$/, "You're up to date (v$1)"],
  [/^发现新版本\s*v?([\d.]+).*$/, "New version v$1 available"],
  [/^正在更新至\s*v?([\d.]+).*$/, "Updating to v$1, app will restart automatically…"],
  [/^已完成全部\s*(\d+)\s*个账号的额度与状态同步$/, "Synced quota & status for all $1 account(s)"],
  [/^已清空旧会话并为「(.+)」导入\s*(\d+)\s*条 Cookie$/, 'Cleared session and imported $2 cookies for "$1"'],
  [/^已删除账号「(.+)」$/, 'Deleted account "$1"'],
  [/^已清理「(.+)」会话数据，请重新登录$/, 'Cleared session for "$1" — please sign in again'],
  [/^已复制\s*(\d+)\s*条 Cookie[（(]([^）)]+)[）)]$/, "Copied $1 cookies ($2)"],
  [/^已切换至额度最充裕的「(.+)」$/, 'Switched to best-quota account "$1"'],
  [/^已切至「(.+)」并将最近对话上下文填入输入框.*$/, 'Switched to "$1" and inserted recent context into composer'],
  [/^已保存常用指令「(.+)」$/, 'Saved quick prompt "$1"'],
  [/^已导出\s*(\d+)\s*段对话至\s*(.+)$/, "Exported $1 messages to $2"],
  [/^已导入\s*(\d+)\s*个 SKILL\.md$/, "Imported $1 SKILL.md file(s)"],
  [/^已导出\s*(.+)$/, "Exported $1"],
  [/^已将「(.+)」挂载到群聊「(.+)」$/, 'Attached "$1" to group "$2"'],
  [/^已保存插件「(.+)」配置$/, 'Saved plugin "$1" configuration'],
  [/^已安装插件「(.+)」$/, 'Installed plugin "$1"'],
  [/^已导出插件「(.+)」$/, 'Exported plugin "$1"'],
  [/^已卸载插件「(.+)」$/, 'Uninstalled plugin "$1"'],
  [/^Webhook「(.+)」执行成功$/, 'Webhook "$1" succeeded'],
  [/^已加密导出\s*(\d+)\s*个账号$/, "Encrypted & exported $1 account(s)"],
  [/^增量导入完成[：:]新增\s*(\d+)\s*个账号、(\d+)\s*个技能$/, "Import complete: +$1 account(s), +$2 skill(s)"],
  [/^已从旧版 Chrome 扩展迁移\s*(\d+)\s*个 Muse 账号$/, "Migrated $1 Muse account(s) from legacy Chrome extension"],
  [/^已加密上传\s*(\d+)\s*个账号至 WebDAV$/, "Encrypted & uploaded $1 account(s) to WebDAV"],
  [/^WebDAV 拉取合并完成[：:]新增\s*(\d+)\s*账号$/, "WebDAV pull complete: +$1 account(s)"],
  [/^正在检查更新.*$/, "Checking for updates…"],
  [/^检查更新失败[：:]\s*(.+)$/, "Update check failed: $1"],
  [/^新版本\s*v([\d.]+)$/, "New v$1"],
  [/^更新中\s*(\d+)%$/, "Updating $1%"],
  [/^剩余\s*(\d+)\s*天$/, "$1d left"],
  [/^剩余\s*(\d+)\s*小时$/, "$1h left"],
  [/^(\d+)\s*天$/, "$1d"],
  [/^(\d+)\s*小时$/, "$1h"],
  [/^免费版\s*[·•]?\s*(\d+)%$/, "Free $1%"],
  [/^专业版\s*[·•]?\s*(\d+)%$/, "Pro $1%"],
  [/^基础版\s*[·•]?\s*(\d+)%$/, "Basic $1%"],
  [/^团队版\s*[·•]?\s*(\d+)%$/, "Team $1%"],
  [/^额外\s*(\d+)%$/, "Extra $1%"],
  [/^已使用\s*(\d+)%$/, "$1% used"],
  [/^已使用\s*(\d+)%\s*（剩余\s*([^）]+)）$/, "$1% used ($2 left)"],
  [/^周限额重置时间[：:]\s*(.+)$/, "Weekly reset: $1"],
  [/^基础已满\s*·\s*额外\s*(\d+)%$/, "Base full · Extra $1%"],
  [/^(\d+)\s*账号\s*·\s*(\d+)\s*已预热$/, "$1 accounts · $2 warm"],
  [/^(\d+)\s*账号$/, "$1 accounts"],
  [/^⌘1-9\s*切号$/, "⌘1-9 Switch"],
  [/^Ctrl\+1-9\s*切号$/, "Ctrl+1-9 Switch"],
  [/^正在呈现「(.+)」的独立 Muse 会话容器…$/, 'Loading isolated Muse workspace for "$1"…'],
  [/^「(.+)」等待确认\s*\/\s*批准$/, '"$1" awaiting approval'],
  [/^已释放\s*(\d+)\s*个后台容器内存$/, "Freed $1 background WebView(s)"],
  [/^暂无可释放的后台容器$/, "No idle background WebViews to free"],
  [/^已发送「(.+)」$/, 'Sent "$1"'],
  [/^已填入「(.+)」到 Muse 输入框$/, 'Inserted "$1" into composer'],
  [/^已向左右双号发送「(.+)」$/, 'Sent "$1" to both split panes'],
  [/^已将「(.+)」同步填入左右双号$/, 'Inserted "$1" into both split panes'],
  [/^已将技能「(.+)」填入 Muse 输入框$/, 'Inserted skill "$1" into composer'],
  [/^已将技能「(.+)」同步填入左右双号$/, 'Inserted skill "$1" into both split panes'],
  [/^(\d+)\s*个账号等待确认\/批准$/, "$1 account(s) awaiting approval"],
  [/^等待账号就绪超时（Warming up，(\d+) 秒），消息未发送，可点击重试$/, "Timed out waiting for the account to become ready (Warming up, $1s). Message not sent; click Retry."],
  [/^该账号登录态已失效或等待授权确认，请前往该账号页面处理后重试$/, "This account is signed out or awaiting approval. Open its page to fix it, then retry."],
  [/^检查更新失败[：:]\s*(.+)$/, "Update check failed: $1"],
  [/^无法连接 GitHub Releases[：:]\s*(.+)$/, "Cannot reach GitHub Releases: $1"],
  [/^检查更新返回 HTTP\s*(\d+)$/, "Update check returned HTTP $1"],
  [/^发现新版本\s*v([\d.]+)$/, "New version v$1 available"],
  [/^当前已是最新版本\s*v([\d.]+)$/, "You're up to date (v$1)"],
  [/^网络波动，正在第\s*(\d+)\s*次重试下载…$/, "Network hiccup; retrying download (attempt $1)…"],
  [/^下载更新包失败[：:]\s*(.+)$/, "Failed to download the update package: $1"],
  [/^下载返回 HTTP\s*(\d+)$/, "Download returned HTTP $1"],
  [/^创建临时安装文件失败[：:]\s*(.+)$/, "Failed to create the temporary installer file: $1"],
  [/^正在下载 Windows 安装包（([\d.]+) MB）…$/, "Downloading the Windows installer ($1 MB)…"],
  [/^下载中断[：:]\s*(.+)$/, "Download interrupted: $1"],
  [/^下载文件不完整（仅\s*(\d+)\s*字节）$/, "Downloaded file is incomplete ($1 bytes only)"],
  [/^无法启动安装程序[：:]\s*(.+)$/, "Failed to start the installer: $1"],
  [/^缺少\s*(.+)$/, "Missing $1"],
  [/^(\d+)\s*技能$/, "$1 Skills"],
  [/^输入参数传递给\s*(.+)…$/, "Enter parameters for $1…"],
  [/^已添加预设技能「(.+)」$/, 'Added preset skill "$1"'],
];

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function localizeEmbeddedUnits(text: string): string {
  if (!/[\u4e00-\u9fff]/.test(text)) return text;
  let out = text;
  // Dates like "12月16日" -> "Dec 16"
  out = out.replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, (_m, mo, day) => {
    const idx = Number(mo) - 1;
    const mon = idx >= 0 && idx < 12 ? EN_MONTHS[idx] : `${mo}/`;
    return mon.endsWith("/") ? `${mon}${day}` : `${mon} ${day}`;
  });
  // Token counts like "265 亿个词元" -> "26.5B tokens", "120 万个词元" -> "1.2M tokens", "500 个词元" -> "500 tokens"
  out = out.replace(/([\d.]+)\s*亿\s*个?\s*词元/g, (_m, num) => {
    const b = Number(num) / 10;
    const fmt = Number.isFinite(b) ? (Number.isInteger(b) ? String(b) : b.toFixed(1).replace(/\.0$/, "")) : num;
    return `${fmt}B tokens`;
  });
  out = out.replace(/([\d.]+)\s*万\s*个?\s*词元/g, (_m, num) => {
    const n = Number(num);
    if (!Number.isFinite(n)) return `${num}0K tokens`;
    if (n >= 100) return `${(n / 100).toFixed(1).replace(/\.0$/, "")}M tokens`;
    return `${(n * 10).toFixed(0)}K tokens`;
  });
  out = out.replace(/([\d.,]+)\s*个?\s*词元/g, "$1 tokens");
  out = out.replace(/明天/g, "Tomorrow").replace(/今天/g, "Today");
  return out;
}

export function translateZhToEn(raw: string): string {
  if (!raw || !/[\u4e00-\u9fff]/.test(raw)) return raw;
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const exact = EXACT_PHRASES[trimmed];
  if (exact) {
    return raw.replace(trimmed, exact);
  }
  for (const [pattern, replacement] of REGEX_RULES) {
    if (pattern.test(trimmed)) {
      const replaced = localizeEmbeddedUnits(trimmed.replace(pattern, replacement));
      return raw.replace(trimmed, replaced);
    }
  }
  const unitPass = localizeEmbeddedUnits(trimmed);
  if (unitPass !== trimmed) {
    return raw.replace(trimmed, unitPass);
  }
  return raw;
}

/** Chinese (or already-English) UI text -> Indonesian, via the English pass. */
export function translateZhToId(raw: string): string {
  if (!raw) return raw;
  return translateEnToId(translateZhToEn(raw));
}

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "TEXTAREA", "CODE", "PRE"]);

export function pickLocalizedReleaseNotes(raw: string, lang: "zh-CN" | "en-US" | "id-ID"): string {
  const text = (raw || "").trim();
  if (!text) return "";
  const enMatch = text.match(/(?:^|\n)#{1,3}\s*English\s*\n([\s\S]*?)(?=\n#{1,3}\s|$)/i);
  const zhMatch = text.match(/(?:^|\n)#{1,3}\s*中文\s*\n([\s\S]*?)(?=\n#{1,3}\s|$)/);
  if ((lang === "en-US" || lang === "id-ID") && enMatch?.[1]?.trim()) return enMatch[1].trim();
  if (lang === "zh-CN" && zhMatch?.[1]?.trim()) return zhMatch[1].trim();
  return text;
}

export function applyEnglishDomPass(root: HTMLElement): void {
  applyLocalizedDomPass(root, "en-US");
}

export function applyLocalizedDomPass(root: HTMLElement, lang: "en-US" | "id-ID"): void {
  const translate = lang === "id-ID" ? translateZhToId : translateZhToEn;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node: Node | null = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    if (parent && !SKIP_TAGS.has(parent.tagName) && !parent.closest('[data-no-i18n="1"]')) {
      const val = node.nodeValue;
      if (val && (/[\u4e00-\u9fff]/.test(val) || lang === "id-ID")) {
        const next = translate(val);
        if (next !== val) node.nodeValue = next;
      }
    }
    node = walker.nextNode();
  }

  root.querySelectorAll<HTMLElement>("[placeholder], [title]").forEach((el) => {
    if (el.closest('[data-no-i18n="1"]')) return;
    const ph = el.getAttribute("placeholder");
    if (ph && (/[\u4e00-\u9fff]/.test(ph) || lang === "id-ID")) {
      const next = translate(ph);
      if (next !== ph) el.setAttribute("placeholder", next);
    }
    const title = el.getAttribute("title");
    if (title && (/[\u4e00-\u9fff]/.test(title) || lang === "id-ID")) {
      const next = translate(title);
      if (next !== title) el.setAttribute("title", next);
    }
  });
}
