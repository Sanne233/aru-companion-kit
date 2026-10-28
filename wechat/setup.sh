#!/bin/bash
# Aru 微信桥安装（macOS / Linux 电脑 / Linux 云服务器）：配对 → 扫码 → 开机自启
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
echo "== 第 1 步：和 Aru Host 配对 =="
"$NODE" aru-wechat.mjs pair "$@" || { pause; exit 1; }
echo; echo "== 第 2 步：扫码绑定微信 =="
"$NODE" aru-wechat.mjs login || { pause; exit 1; }
echo; echo "== 第 3 步：设为开机自动运行 =="
"$NODE" aru-wechat.mjs install-service || { pause; exit 1; }
echo; echo "🎉 完成。现在去微信给机器人发一句话试试。"
pause
