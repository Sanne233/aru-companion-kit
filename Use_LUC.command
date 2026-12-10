#!/bin/bash
set -eu
cd "$(dirname "$0")" || exit 1
ARU_FUSION_PROFILE="${ARU_COMPANION_HOME:-$HOME/.aru-companion-fusion}"
ARU_FUSION_NODE="$HOME/Library/Application Support/Aru Self-Hosted/runtime/current-node/bin/node"
if [ ! -x "$ARU_FUSION_NODE" ]; then ARU_FUSION_NODE="$(command -v node || true)"; fi
if [ -z "$ARU_FUSION_NODE" ]; then
  echo "未找到 Node.js，请先启动 Aru Host。"
  read -r -p "按回车关闭" _
  exit 1
fi
ARU_FUSION_DOMAIN="gui/$(id -u)"
ARU_FUSION_JOB="$ARU_FUSION_DOMAIN/local.aru-companion-fusion"
ARU_FUSION_PLIST="$HOME/Library/LaunchAgents/local.aru-companion-fusion.plist"
ARU_FUSION_WAS_LOADED=0
aru_fusion_restore_service() {
  if [ "$ARU_FUSION_WAS_LOADED" -eq 1 ]; then
    if launchctl bootstrap "$ARU_FUSION_DOMAIN" "$ARU_FUSION_PLIST"; then
      ARU_FUSION_WAS_LOADED=0
    else
      echo "后台启动失败。请保留此文件夹，运行 Connect_Aru.command 恢复服务。"
      return 1
    fi
  fi
}
trap aru_fusion_restore_service EXIT
echo "将切换到 Luc Cheviot；鼠鼠的情绪存档、原对话和人设均保留。"
if launchctl print "$ARU_FUSION_JOB" >/dev/null 2>&1; then
  launchctl bootout "$ARU_FUSION_DOMAIN" "$ARU_FUSION_PLIST"
  ARU_FUSION_WAS_LOADED=1
fi
if "$ARU_FUSION_NODE" companion/aru-companion.mjs switch --home "$ARU_FUSION_PROFILE" --name 'Luc Cheviot'; then
  aru_fusion_restore_service
  "$ARU_FUSION_NODE" companion/aru-companion.mjs connect --home "$ARU_FUSION_PROFILE" --name 'Luc Cheviot'
else
  ARU_FUSION_SWITCH_RESULT=$?
  aru_fusion_restore_service
  echo "切换未完成，以上是具体原因。"
  read -r -p "按回车关闭" _
  exit "$ARU_FUSION_SWITCH_RESULT"
fi
read -r -p "按回车关闭" _
