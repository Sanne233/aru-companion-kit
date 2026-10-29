# Aru 情绪伴侣套件

给 [Aru Host](https://github.com/Aevella/aru-host) 的电脑协作者加上「情绪」和「微信」。两个工具互相独立，可以只装一个。

| 文件夹 | 作用 |
|---|---|
| `companion/` | **情绪伴侣**：焦虑追发 + 主动找你 + 睡眠免打扰 |
| `wechat/` | **微信桥**：在微信里和协作者聊天、确认它的操作、接收主动消息 |

灵感来自 [AI 虚拟手机](https://github.com/xiaolongbao0709/ai-virtual-phone) 的追发功能，代码为独立实现。

## 支持的平台

| 平台 | 安装方式 | 开机自启 |
|---|---|---|
| macOS | 双击或运行 `setup.command` | launchd |
| Linux 电脑 | `bash setup.sh` | systemd 用户服务（无屏幕的电脑会自动尝试 `loginctl enable-linger`） |
| Linux 云服务器（VPS） | `sudo bash setup.sh` | systemd 系统服务 |
| Windows | 双击 `setup.bat` | 任务计划（登录后运行） |

**云部署建议**：把这两个工具和 Aru Host 装在同一台服务器上，24 小时在线。服务器没有浏览器时，微信二维码会直接画在终端里，用 SSH 连上就能扫。海外服务器连微信官方通道是否稳定，请自行测试。

Aru 装在另一台机器上也可以：配对时用 `--link "aru://pair?..."` 传入它的配对链接。

需要：已安装并运行 Aru Host，已在「电脑协作者」里建好一个协作者（连好模型 API）；Node.js 18+（装了 Aru Host 一般就有）。

## 安装微信桥（可选，建议先装）

    bash wechat/setup.sh        # macOS 也可以双击 wechat/setup.command；Windows 双击 wechat\setup.bat

会依次：和 Aru Host 配对（Host 重启几秒）→ 显示二维码，用你要聊天的微信扫码 → 设为开机自启。

微信里：直接发消息给协作者；它要用工具时回「允许」「都允许」「拒绝」；「停」打断；「新对话」重新开始；「/状态」看是否在线。只有扫码的那个微信能使用，目前仅支持文字。登录过期时运行 `wechat/relogin.sh`（Windows：`relogin.bat`）。

Aru 里标题带「微信」的主动约定，触发后也会发到微信。默认只在你最后一句是在微信里说的时候才转发，免得你在 App 里聊天时微信也跟着响；想总是转发，设置环境变量 `ARU_WECHAT_FORWARD=always`。

## 安装情绪伴侣

    bash companion/setup.sh     # macOS 也可以双击 setup.command；Windows 双击 companion\setup.bat

装了微信桥会直接沿用它的配对。最后会打印一段「状态值」说明，把它粘到协作者「指令与记忆」的人设末尾。

**焦虑追发**：协作者每次回复带 `[焦虑值:X]`。焦虑值 ≥ 阈值时，你不回就追发；焦虑值 = 阈值时等最久，= 100 时等最短，中间线性。你一回复就停。
**主动找你**：你很久没说话时，协作者按人设主动开口。
两者在睡眠时段都保持安静。触发时说话的是协作者本人（用 Aru 的主动约定），记录留在 Aru 里。

**在 Aru App 里调整（推荐）**：情绪伴侣会自动给协作者发布一个「情绪伴侣设置」页面。在手机 Aru App 里打开协作者的「页面」，拖滑块、开关，点保存，几秒内生效。在设置页保存过的项目，以设置页为准。

也可以直接改配置文件：设置在 `~/.aru-companion/config.json`（终端里 `open -e ~/.aru-companion/config.json` 用文本编辑打开），保存后几秒生效：

| 设置 | 含义 | 默认 |
|---|---|---|
| `titlePrefix` | 规则标题前缀，写「微信·」让微信桥转发 | 装了微信桥时为「微信·」 |
| `anxiety.threshold` | 低于这个值不追发 | 50 |
| `anxiety.minDelaySec` / `maxDelaySec` | 焦虑 100 / 阈值时等几秒 | 15 / 180 |
| `anxiety.maxChain` | 最多连续追发几次 | 10 |
| `anxiety.risePerMinute` | 你不说话时焦虑值每分钟自动上涨几点；协作者再淡定，等久了也会追发（0 = 关） | 1 |
| `anxiety.stepPerFollowUp` | 每追发一次焦虑值至少再涨几点，越追越急（0 = 完全听协作者自己的） | 10 |
| `idle.minMinutes` / `maxMinutes` | 多久没说话后主动找（随机，最少 1 分钟） | 180 / 300 |
| `idle.maxConsecutive` | 最多连续主动找几次 | 3 |
| `quietHours.start` / `end` | 睡眠免打扰 | 23:00 / 07:00 |
| `delivery.phoneNotify` | 触发时同时推送到手机 Aru App（只想收微信就关） | 装了微信桥时为关 |
| `delivery.followChannel` | 跟着你最后说话的地方提醒：最后在 App 里聊 → 推到 App、不发微信；最后在微信里聊 → 只发微信 | 开 |

### 自定义追发提示词

`anxiety.prompt`（追发）和 `idle.prompt`（主动找你）是触发时交给协作者的话，每行一句，可以随意改写。可用变量：

| 变量 | 含义 |
|---|---|
| `{{count}}` | 这是第几次 |
| `{{max}}` | 最多几次 |
| `{{silence}}` | 对方多久没说话（如「3 分钟」） |
| `{{now}}` | 现在的日期和时间 |
| `{{field}}` / `{{value}}` | 状态值名字 / 上一条的数值 |
| `{{name}}` | 协作者名字 |

追发如果错过太久（例如整晚都在睡眠时段），就不再补发，改由「主动找你」接手。

## 常用命令

更新程序后用 `restart` 重启。

    node companion/aru-companion.mjs status
    node wechat/aru-wechat.mjs status
    node companion/aru-companion.mjs uninstall-service
    node wechat/aru-wechat.mjs uninstall-service
    node companion/aru-companion.mjs restart    # 同时重启两个

日志：`~/.aru-companion/companion.log`、`~/.aru-wechat/bridge.log`。

## 注意

- 电脑休眠或关机时不工作。
- 协作者每次回复都会消耗你自己模型 API 的额度，追发越频繁消耗越多。
- 微信走腾讯官方 iLink Bot 通道，发送频率、主动消息能否送达受微信限制。

## 致谢

- [AI 虚拟手机](https://github.com/xiaolongbao0709/ai-virtual-phone)（小笼包老师）：焦虑追发与主动找你的灵感来源。本项目代码为独立实现。
- [wechat-channel](https://github.com/li1bai0/wechat-channel)：微信 iLink Bot 协议参考。
- [Aru Host](https://github.com/Aevella/aru-host)：本项目基于它公开的设备接口，未修改 Aru 的代码。

## 许可

MIT © Sanne233
