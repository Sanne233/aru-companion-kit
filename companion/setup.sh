#!/bin/bash
# Default to a reversible demo. Install service only through its explicit CLI command.
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  echo "需要 Node.js 18+。也可以先打开 ../preview/Aru_Fusion_Preview.html。"
  exit 1
fi
if [ "$#" -eq 0 ]; then
  exec "$NODE" aru-companion.mjs demo --open
fi
exec "$NODE" aru-companion.mjs "$@"
