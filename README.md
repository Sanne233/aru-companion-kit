# Aru 融合伴侣 · 0.2.0 Preview · 五种敲门动机

给 Aru Host 的电脑协作者增加持续心智、原生主动消息、心脏面板和 iOS 快捷指令查岗。沿用原协作者的人设、记忆和对话。

本分支为独立试用版。原版 main、原配置和已安装服务保留；新版数据默认存于 ~/.aru-companion-fusion，服务名为 aru-companion-fusion。

## 先体验

最方便：双击 **preview/Aru_Fusion_Preview.html**。离线即可使用，无须密钥；可以模拟对话、快进时间、校准情绪、体验查岗豁免。此页使用真实的纯计算模块和演示传输，不会联系真实 Aru。数据只保存在该浏览器的本地存储中。

要体验完整后端，在本机普通终端运行（Node.js 18+，无需 npm install）：

    node companion/aru-companion.mjs demo --open

macOS 也可双击 **Start_Demo.command**；Windows 可双击 **Start_Demo.bat**。演示使用独立的 .demo 目录和虚拟 Host。

## 已实现

- 五种敲门动机：想念、分享欲、牵挂、难过、烦躁。好奇与无聊作为分享的来由，吃味与想被在乎保留在备注里；不单独计算情欲、行动力或反思。
- 当前心情、变化原因、心情备注；按时间差推演，夜间继续积累但不发送。
- 每轮真实对话异步结算，强制结构化 JSON，本地校验、变化限幅和确定性降级。
- 全局普通/满值冷却、连续与每日上限；用户回复停链；触发结果不明时核对 Host，避免盲目重发。
- 心脏与模拟心电、回合节点、点选心情备注、五项门槛、校准、暂停和恢复默认；增长与衰减细项折叠显示。
- 独立设备令牌、手机事件上报、使用时长估算、工作/学习白名单、正事报备豁免、放行与稍后提醒。
- 原子状态文件和 POSIX 0600 权限；状态损坏不静默覆盖；原版配置只读导入。
- 新版移除了微信桥，不安装、读取、重启或转发该模块。

## 接入自己的 Aru：先观察

已有 11 维版会在首次启动五维版时自动备份并迁移。五项已有数值、自定义门槛、结算接口、静音和限额保留；历史节点完整保留，配对、模型密钥和管理口令不变。正式目录已在 Aru Workspace 时，可从新版项目运行 **Update_Five_Dimensions.command** 原位升级，失败自动恢复原代码和数据。

可双击 **Connect_Aru.command** 连接当前绑定角色。它使用 Aru 自带的 Node，自动完成独立配对、两个页面和登录启动服务，并核对实际同步结果。请保留代码文件夹；详见 [本机连接与角色切换说明](docs/TRY_IT.md)。首次选择角色可运行 `node companion/aru-companion.mjs connect --name 完整角色名`；已有绑定需要先停止后台，再用 `switch --name 完整角色名` 独立归档并切换。以下是手动观察步骤。

已有原版配对时：

    node companion/aru-companion.mjs import-legacy --dry-run
    node companion/aru-companion.mjs import-legacy
    node companion/aru-companion.mjs run --observe-only --open

导入只写新版目录，会保留源文件备份，不修改原目录。可用 --from 指定原目录，--home 指定新版目录。--offline 表示不读取旧 Aru 设置页；正常情况下会按旧页面优先级合并。

观察模式读取真实对话并结算，提供本地面板，不创建 Host 页面或主动约定，不主动发送消息。若没有原版，可用 pair --name 协作者名（申请新配对链接可能短暂重启 Host），也可传 --link。

确认观察效果后再运行 run 正式启用。若原版的系统服务仍在运行，新版会拒绝同时主动运行；请先自行停止原版，或继续使用 --observe-only。程序不会代你停用旧服务。

## 小模型与普通聊天的状态摘要

在本机面板的设置中填写兼容 OpenAI 的 Base URL（通常含 /v1）和模型名，保存后可填写 API Key。密钥写入新版目录内的私有文件，不进入 Aru 页面。也可设置 ARU_EMOTION_API_KEY 环境变量。

默认使用严格 json_schema；供应商只支持 json_object 时可在设置里切换。两者均接受同一套本地结构校验。未配置、超时或非法结果均降级为规则结算，不停止循环。

主动消息总会附带简短心情依据，由原协作者生成。普通聊天需要在实际使用的 Aru 客户端中接入只读状态摘要：

1. 本机管理接口 POST /api/context-token 生成独立只读令牌。
2. 只读接口为 GET /api/context，使用 Authorization: Bearer 只读令牌。
3. 依照当前 Aru 客户端的外部变量能力接入，不应把管理令牌或 Host 凭证写入提示词。

客户端对外部变量的具体支持需要实机确认。本版不会自动改写人设，也不会向原对话塞入可见的假用户消息。请移除旧人设中强制输出焦虑标签的片段。

## iPhone 查岗

打开面板的“快捷指令”页生成专用设备配置。手机在外使用需要能访问的 HTTPS 地址；localhost 只指手机自身，不能指向 Mac。

详见 [iOS 主快捷指令与 App 自动化](docs/IOS_SHORTCUTS.md)。初次需要在 iPhone 上绑定 App；此版提供完整手动接法，尚未提供已签名的一键导入文件。

记录来自选定 App 的打开/关闭事件，不是系统屏幕使用时间的完整历史。漏报标记为估算，缺少关闭记录不会无限计时。后端可定时发 Aru 消息，朗读、跳回 Aru、锁屏选项由正在执行的快捷指令完成。

## 开机自启

正式启用并验证后，再按需执行：

    node companion/aru-companion.mjs install-service
    node companion/aru-companion.mjs restart
    node companion/aru-companion.mjs uninstall-service

macOS 使用 launchd，Linux 使用 systemd 用户/系统服务，Windows 使用登录任务。只管理融合版服务。程序与自定义数据目录路径固定在新版服务入口中。配置与系统服务均未由本次开发自动安装。

## 测试与当前限制

    npm test

测试覆盖情绪、时间、去重、并发、Host 异常、手机事件、鉴权、迁移、权限、跨平台服务适配和离线演示。

当前环境限制了本地监听与浏览器访问 file URL，因此 HTTP 路由用无端口的请求测试验证，未完成真实监听和视觉浏览器验收；iPhone 自动化、语音、跳转、锁屏和真实 Host 联调也尚未实机验证。请先体验离线面板，再在普通本机终端运行演示。

详细接入与验证见 [试用检查表](docs/TRY_IT.md)。参考来源与许可边界见 [SOURCES](docs/SOURCES.md)。

MIT。融合引擎为独立实现，不包含心潮或教程私有面板的源码。
