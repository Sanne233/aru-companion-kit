# iOS 查岗接法

本版后端和离线演示已实现。iPhone 自动化需要在本人手机上绑定；尚未真机验证，暂无已签名的一键导入文件。

## 连接配置

1. 在普通终端运行融合版（观察模式也可接收手机事件），打开面板的“快捷指令”页。
2. 生成设备配置，取得 baseUrl 和 token。baseUrl 应为 iPhone 能访问的 HTTPS 地址，末尾不要加斜杠。不要使用 localhost 指向另一台设备。
3. 设备 token 仅可上报，不能读取管理状态。不要把 Aru Host 凭证放到手机自动化中。

## 主快捷指令：Aru 手机查岗

新建一个快捷指令，命名为“Aru 手机查岗”。输入为词典，至少包含 kind 与 app。

| 顺序 | 动作 | 设置 |
|---|---|---|
| 1 | 文本 | 粘贴面板生成的 JSON 配置；至少有 baseUrl、token |
| 2 | 从输入获取词典 | 输入选择上一步文本，命名为“连接配置” |
| 3 | 获取词典值 | 从“连接配置”读取 baseUrl；再读 token，分别保留变量 |
| 4 | 获取词典值 | 从“快捷指令输入”读取 kind 和 app |
| 5 | 生成 UUID | 每次运行都生成新的 eventId |
| 6 | 当前日期 → 格式化日期 | ISO 8601，包含时间 |
| 7 | URL | baseUrl 后追加 /api/phone/events |
| 8 | 获取 URL 内容 | 方法 POST；请求头 Authorization = Bearer 加 token；Content-Type = application/json |
| 9 | 请求体 JSON | eventId = UUID；kind = 输入 kind；app = 输入 app；at = 格式化日期 |
| 10 | 从结果获取词典 | 将返回结果保留为“查岗结果” |
| 11 | 获取词典值 | 读取 action；PASS 时直接结束 |
| 12 | 朗读文本（可选） | 读取 spokenText；非空时朗读 |
| 13 | 从菜单中选取 | “回 Aru”“这次办正事”“稍后提醒” |

手机快捷指令能否取得某个 App 的名称随触发方式而异，本接法在每个自动化里明确填写 App 名，不依赖隐式变量。

## App 的打开与关闭自动化

对每个希望上报的 App，分别创建：

| 触发器 | 传给主快捷指令的词典 |
|---|---|
| App 已打开 | kind = app.opened；app = 小红书（示例） |
| App 已关闭 | kind = app.closed；app = 小红书 |

选择立即运行，添加“词典”动作，再添加“运行快捷指令：Aru 手机查岗”，把词典作为输入。只配置自己希望上报的 App。

## 菜单动作

“回 Aru”：执行“打开 App：Aru”。不依赖未核验的 URL Scheme。

“这次办正事”：再 POST 同一接口，使用新的 UUID、当前日期，并设置 kind = action、action = pass、app = 当前 App，获得 20 分钟临时豁免。

“稍后提醒”：同上，action = later，获得 10 分钟缓冲。

严格模式收到 LOCK_OFFER 时，可以在本人明确启用后增加“现在锁屏”菜单分支，执行系统“锁定屏幕”动作。是否可立即执行须在手机上验证；不会由后端在任意时刻远程强制启动。

返回值 PASS 表示不需要当前手机动作；REMIND 表示温和提醒；RETURN_OFFER 表示可提供返回菜单；LOCK_OFFER 表示本人启用的严格模式可提供锁屏选项。这些都是候选动作，手机端自行执行。

## 额外事件

低电量/充电：POST kind = battery，level = 数字 0–100，charging = 布尔值，附 eventId、at。

学习/工作/睡眠模式：POST kind = focus，mode 为 study / work / rest / normal / paused，附 eventId、at。rest 或 paused 停止该设备的查岗提醒。

临时暂停：POST kind = action、action = pause；恢复用 resume。所有请求都使用独立手机令牌。

## 先验证这三件事

1. 打开再关闭选定 App，面板出现一条记录；重复事件不会重复计时。
2. 在 Aru 中说“我去小红书查资料”，当前回合结算后面板出现临时放行。正常告别与报备不自动认定冷落。
3. 手机断网或漏报关闭后，记录显示估算且有计时上限。不要把估算时长视作系统屏幕使用时间报告。

后端主动消息通过原生主动约定发送，受全局静音与额度限制；本机后端睡眠、关机或手机无法访问服务时，上报与发送不会工作。
