#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PORT="${AI_API_MANAGER_PORT:-18787}"

mkdir -p "$HOME/.local/bin" \
  "$HOME/.config/systemd/user" \
  "$HOME/.local/share/applications"

for name in ai-api-manager vibe vibe-terminal vibe-web deskdive-launch; do
  if [ -f "$SCRIPT_DIR/$name" ]; then
    cp -f "$SCRIPT_DIR/$name" "$HOME/.local/bin/$name.tmp"
    chmod +x "$HOME/.local/bin/$name.tmp"
    mv -f "$HOME/.local/bin/$name.tmp" "$HOME/.local/bin/$name"
  fi
done

cat > "$HOME/.config/systemd/user/ai-api-manager.service" <<EOF
[Unit]
Description=AI API Manager (Rust) - Local Web UI for OpenCode & DeskDive
After=network.target

[Service]
Type=simple
ExecStart=%h/.local/bin/ai-api-manager-server
Restart=always
RestartSec=1
Environment=AI_API_MANAGER_PORT=${PORT}

[Install]
WantedBy=default.target
EOF

cat > "$HOME/.local/share/applications/ai-api-manager.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=AI API Manager
Comment=Local Web UI to manage API keys for OpenCode and DeskDive
Exec=${HOME}/.local/bin/ai-api-manager
Icon=preferences-system-network
Terminal=false
Categories=Utility;
StartupNotify=false
EOF

cat > "$HOME/.local/share/applications/vibe-coding.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=Vibe Coding Workspace
Comment=Terminal workspace interaktif untuk vibe coding (OpenCode, Skill, DeskDive MCP, AGY Auto)
Exec=${HOME}/.local/bin/vibe-terminal
Icon=utilities-terminal
Terminal=false
Categories=Development;
StartupNotify=true
Actions=VibeWeb;ContinueSession;AgyAuto;AiHub;DeskDive;

[Desktop Action VibeWeb]
Name=Buka Vibe Coding di Browser (OpenCode Web)
Exec=${HOME}/.local/bin/vibe-web

[Desktop Action ContinueSession]
Name=Lanjutkan Sesi OpenCode (-c)
Exec=${HOME}/.local/bin/vibe-terminal --continue

[Desktop Action AgyAuto]
Name=Buka dengan AGY Auto-Failover
Exec=${HOME}/.local/bin/vibe-terminal --agy

[Desktop Action AiHub]
Name=Buka AI Hub Admin Dashboard
Exec=${HOME}/.local/bin/ai-api-manager

[Desktop Action DeskDive]
Name=Buka Konsol DeskDive
Exec=${HOME}/.local/bin/deskdive-launch
EOF

cat > "$HOME/.local/share/applications/deskdive.desktop" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=DeskDive
Comment=Desktop automation agent console (text or voice)
Exec=${HOME}/.local/bin/deskdive-launch
Icon=utilities-terminal
Terminal=true
Categories=Utility;
StartupNotify=true
EOF

if [ -d "$HOME/Desktop" ]; then
  for d in ai-api-manager.desktop vibe-coding.desktop deskdive.desktop; do
    cp -f "$HOME/.local/share/applications/$d" "$HOME/Desktop/$d"
    chmod +x "$HOME/Desktop/$d"
  done
fi

if command -v nemo >/dev/null 2>&1 || [ -d "$HOME/.local/share/nemo/actions" ]; then
  mkdir -p "$HOME/.local/share/nemo/actions"
  cat > "$HOME/.local/share/nemo/actions/vibe-coding.nemo_action" <<EOF
[Nemo Action]
Name=Buka Vibe Coding di Folder Ini
Comment=Buka OpenCode / Vibe Coding Workspace di direktori terpilih
Exec=${HOME}/.local/bin/vibe-terminal --dir %F
Icon-Name=utilities-terminal
Selection=s
Extensions=dir;
Quote=double
EOF

  cat > "$HOME/.local/share/nemo/actions/vibe-coding-here.nemo_action" <<EOF
[Nemo Action]
Name=Buka Vibe Coding di Sini
Comment=Buka OpenCode / Vibe Coding Workspace di folder aktif
Exec=${HOME}/.local/bin/vibe-terminal --dir %P
Icon-Name=utilities-terminal
Selection=none
Extensions=any;
Quote=double
EOF
fi

if command -v systemctl >/dev/null 2>&1; then
  systemctl --user daemon-reload || true
  if [ -x "$HOME/.local/bin/ai-api-manager-server" ]; then
    systemctl --user enable --now ai-api-manager.service || true
  fi
fi

echo "Shortcut, launcher CLI, dan service systemd berhasil dipasang untuk user: $USER"
