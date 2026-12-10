#!/bin/bash
set -u
cd "$(dirname "$0")" || exit 1
ARU_FUSION_PROFILE="${ARU_COMPANION_HOME:-$HOME/.aru-companion-fusion}"
ARU_FUSION_NODE="$HOME/Library/Application Support/Aru Self-Hosted/runtime/current-node/bin/node"
if [ ! -x "$ARU_FUSION_NODE" ]; then ARU_FUSION_NODE="$(command -v node || true)"; fi
if [ -z "$ARU_FUSION_NODE" ]; then
  echo "未找到 Node.js，请先启动 Aru Host。"
  read -r -p "按回车关闭" _
  exit 1
fi
echo "正在用两组示例检查结算模型；不会发送真实聊天，也不修改情绪数值。"
"$ARU_FUSION_NODE" companion/model-diagnostics.mjs "$ARU_FUSION_PROFILE" test
ARU_FUSION_TEST_RESULT=$?
ARU_FUSION_DOMAIN="gui/$(id -u)"
ARU_FUSION_PLIST="$HOME/Library/LaunchAgents/local.aru-companion-fusion.plist"
ARU_FUSION_WAS_LOADED=0
aru_fusion_restore_service() {
  if [ "$ARU_FUSION_WAS_LOADED" -eq 1 ]; then
    if launchctl bootstrap "$ARU_FUSION_DOMAIN" "$ARU_FUSION_PLIST"; then ARU_FUSION_WAS_LOADED=0;
    else echo "后台启动失败，请运行 Connect_Aru.command 恢复服务。"; return 1; fi
  fi
}
trap aru_fusion_restore_service EXIT
if launchctl print "$ARU_FUSION_DOMAIN/local.aru-companion-fusion" >/dev/null 2>&1; then
  launchctl bootout "$ARU_FUSION_DOMAIN" "$ARU_FUSION_PLIST" || exit 1
  ARU_FUSION_WAS_LOADED=1
fi
"$ARU_FUSION_NODE" companion/model-diagnostics.mjs "$ARU_FUSION_PROFILE" configure
ARU_FUSION_CONFIG_RESULT=$?
aru_fusion_restore_service || exit 1
if [ "$ARU_FUSION_CONFIG_RESULT" -ne 0 ]; then
  echo "配置修改失败，后台已恢复。"
elif [ "$ARU_FUSION_TEST_RESULT" -eq 0 ]; then
  echo "模型两组测试通过，修复已加载。请刷新面板，再与 LUC 聊一轮。"
else
  echo "模型尚未测试通过，具体原因见上方。诊断界面已加载，可在设置里继续检查。"
fi
read -r -p "按回车关闭" _
exit "$ARU_FUSION_TEST_RESULT"
