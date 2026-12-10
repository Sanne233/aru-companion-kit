#!/bin/bash
set -u
cd "$(dirname "$0")" || exit 1
ARU_FUSION_NODE="$HOME/Library/Application Support/Aru Self-Hosted/runtime/current-node/bin/node"
if [ ! -x "$ARU_FUSION_NODE" ]; then ARU_FUSION_NODE="$(command -v node || true)"; fi
if [ -z "$ARU_FUSION_NODE" ]; then
  echo "未找到 Node.js，请先启动 Aru Host。"
  read -r -p "按回车关闭" _
  exit 1
fi
echo "将 Aru Workspace 中的正式项目升级为五维版，并备份原代码和情绪状态。"
"$ARU_FUSION_NODE" companion/update-project.mjs
ARU_FUSION_UPDATE_RESULT=$?
if [ "$ARU_FUSION_UPDATE_RESULT" -ne 0 ]; then echo "升级未完成，以上是具体原因。"; fi
read -r -p "按回车关闭" _
exit "$ARU_FUSION_UPDATE_RESULT"
