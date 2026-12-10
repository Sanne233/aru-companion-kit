#!/bin/bash
set -u
cd "$(dirname "$0")" || exit 1
ARU_FUSION_NODE="${ARU_FUSION_NODE:-}"
if [ -z "$ARU_FUSION_NODE" ]; then
  ARU_FUSION_BUNDLED_NODE="$HOME/Library/Application Support/Aru Self-Hosted/runtime/current-node/bin/node"
  if [ -x "$ARU_FUSION_BUNDLED_NODE" ]; then
    ARU_FUSION_NODE="$ARU_FUSION_BUNDLED_NODE"
  else
    ARU_FUSION_NODE="$(command -v node || true)"
  fi
fi
if [ -z "$ARU_FUSION_NODE" ] || [ ! -x "$ARU_FUSION_NODE" ]; then
  echo "未找到 Node.js。请先启动一次 Aru Host，或安装 Node.js 18+。"
  read -r -p "按回车关闭" _
  exit 1
fi
echo "将连接本机 Aru，创建融合版独立配对、两个页面和开机服务。"
echo "不会修改鼠鼠的人设或历史；请保留当前文件夹，服务需要其中的代码。"
echo "如果融合版服务已存在，将重启以加载本文件夹中的更新。"
"$ARU_FUSION_NODE" companion/aru-companion.mjs connect --name '小助理—鼠鼠' --restart "$@"
ARU_FUSION_RESULT=$?
if [ "$ARU_FUSION_RESULT" -ne 0 ]; then
  echo "连接未完成，以上是具体原因。原版配置未被覆盖。"
fi
read -r -p "按回车关闭" _
exit "$ARU_FUSION_RESULT"
