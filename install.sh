#!/usr/bin/env bash
set -euo pipefail

REPO_URL="${AI_HUB_REPO_URL:-https://github.com/Dimascndra/AI-HUB.git}"
TARGET_DIR="${AI_HUB_DIR:-$HOME/WebProject/AI-HUB}"

echo "==> Menyiapkan AI Hub dari: $REPO_URL"

if ! command -v git >/dev/null 2>&1; then
  echo "Error: 'git' belum terpasang. Instal terlebih dahulu (contoh Ubuntu/Mint: sudo apt update && sudo apt install -y git curl)." >&2
  exit 1
fi

mkdir -p "$(dirname "$TARGET_DIR")"

if [ -d "$TARGET_DIR/.git" ]; then
  echo "==> Direktori sudah ada di $TARGET_DIR, menarik pembaruan terbaru..."
  git -C "$TARGET_DIR" pull --ff-only origin main || true
elif [ -e "$TARGET_DIR" ]; then
  BACKUP_DIR="${TARGET_DIR}.bak.$(date +%s)"
  echo "==> Memindahkan direktori lama non-git ke $BACKUP_DIR..."
  mv "$TARGET_DIR" "$BACKUP_DIR"
  git clone "$REPO_URL" "$TARGET_DIR"
else
  echo "==> Mengkloning repositori ke $TARGET_DIR..."
  git clone "$REPO_URL" "$TARGET_DIR"
fi

exec bash "$TARGET_DIR/scripts/bootstrap.sh" "$@"
