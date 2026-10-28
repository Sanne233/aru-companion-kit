#!/bin/bash
# Aru 情绪伴侣安装（macOS / Linux 电脑 / Linux 云服务器）：配对 → 开机自启 → 打印人设片段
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
if [ -f "$HOME/.aru-wechat/aru.json" ] && [ -z "$*" ]; then
  "$NODE" aru-companion.mjs pair --reuse-wechat || { pause; exit 1; }
else
  "$NODE" aru-companion.mjs pair "$@" || { pause; exit 1; }
fi
echo; echo "== 第 2 步：设为开机自动运行 =="
"$NODE" aru-companion.mjs install-service || { pause; exit 1; }
"$NODE" aru-companion.mjs restart >/dev/null 2>&1   # 装了微信桥的话顺便重启它
echo; echo "== 第 3 步：设置人设 =="
"$NODE" aru-companion.mjs persona
echo; "$NODE" aru-companion.mjs status
echo; echo "🎉 完成。在 Aru App 里打开协作者的「页面」→「情绪伴侣设置」就能调整。"
pause
