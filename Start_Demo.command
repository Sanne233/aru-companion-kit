#!/bin/bash
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "未找到 Node.js。也可以先双击 preview/Aru_Fusion_Preview.html 看离线演示。"
  read -r -p "按回车关闭" _
  exit 1
fi
exec "$NODE" companion/aru-companion.mjs demo --open
