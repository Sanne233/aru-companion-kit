#!/bin/bash
# 微信登录过期时用：重新扫码，然后重启微信桥
cd "$(dirname "$0")" || exit 1
pause() { [ -n "${ARU_PAUSE:-}" ] && read -r -p "按回车关闭" _ ; return 0; }
NODE="$(command -v node || true)"
if [ -z "$NODE" ]; then
  for f in "$HOME/Library/Application Support/Aru Self-Hosted/instances/"*/config/node.env \
           "${XDG_DATA_HOME:-$HOME/.local/share}/aru-host/instances/"*/config/node.env /etc/aru-selfhost/node.env; do
    [ -r "$f" ] || continue
    NODE="$(bash -c 'source "$1"; printf %s "${ARU_NODE_BINARY:-}"' _ "$f")"
    [ -x "$NODE" ] && break
  done
fi
if [ -z "$NODE" ] || ! "$NODE" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)'; then
  echo "❌ 没找到 Node.js 18 以上版本。请先装好 Aru Host，或安装 Node.js。"; pause; exit 1
fi
"$NODE" aru-wechat.mjs login || { pause; exit 1; }
"$NODE" aru-wechat.mjs restart
pause
