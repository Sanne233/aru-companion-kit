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
"$ARU_FUSION_NODE" companion/relocate-project.mjs
ARU_FUSION_MOVE_RESULT=$?
if [ "$ARU_FUSION_MOVE_RESULT" -eq 0 ]; then
  echo "迁移完成；LUC 的配对、情绪、模型密钥和口令均保留。"
else
  echo "迁移未完成，请保留原项目文件夹。以上是具体原因。"
fi
read -r -p "按回车关闭" _
exit "$ARU_FUSION_MOVE_RESULT"
