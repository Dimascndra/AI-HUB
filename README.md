# AI Hub (OpenCode + DeskDive Rust Editorial Admin)

Dashboard administrasi lokal berbasis **Rust (Axum 0.8 + Tokio)** dan **React 19 + TypeScript + Tailwind v4** untuk mengelola provider OpenAI-compatible, katalog model, sinkronisasi skill agen, jembatan browser `browse`, kontrol X11 DeskDive, serta peluncur workspace `vibe`.

Seluruh server hanya mengikat antarmuka lokal `127.0.0.1:18787` dengan proteksi CSRF dan penyimpanan kredensial `0600`. Kunci API mentah tidak pernah disimpan ke dalam repositori Git maupun berkas blueprint ekspor.

## Clone & Setup dari Awal di Device Linux Baru

Jalankan perintah satu baris berikut di perangkat Linux baru:

```bash
git clone https://github.com/Dimascndra/AI-HUB.git ~/.local/share/ai-api-manager-rs && bash ~/.local/share/ai-api-manager-rs/scripts/bootstrap.sh
```

Skrip `scripts/bootstrap.sh` akan menjalankan tahapan berikut secara idempoten:
1. Memeriksa toolchain (`cargo`/`rustc` via `rustup` bila belum ada, serta `node`/`npm`).
2. Menginstal dependensi frontend (`npm ci`) dan memaketkan SPA (`npm run build`).
3. Mengompilasi binary `ai-api-manager` (`cargo build --release`) ke `~/.local/bin/ai-api-manager-server`.
4. Menginstal **OpenCode CLI**, **DeskDive v0.4.1** (terverifikasi `SHA256SUMS`), dan **OpenCode Browse** bila belum tersedia.
5. Menginisialisasi konfigurasi dasar dengan izin privat (`0600`/`0700`) tanpa menimpa kredensial yang sudah ada.
6. Memasang unit `systemd --user` (`ai-api-manager.service`), CLI `vibe` / `vibe-web` / `ai-api-manager`, serta shortcut Desktop.

## Memindahkan Konfigurasi Provider & Skill Tanpa Membocorkan API Key

1. Pada perangkat asal, buka `http://127.0.0.1:18787/setup` lalu klik **Unduh Blueprint Konfigurasi (Tanpa Kunci API)** untuk mendapatkan berkas `ai-hub-blueprint.json`.
2. Pada perangkat baru yang sudah menjalankan `bootstrap.sh`, buka `http://127.0.0.1:18787/setup` lalu unggah `ai-hub-blueprint.json` (atau jalankan `bash scripts/bootstrap.sh --blueprint ai-hub-blueprint.json`).
3. Buka menu **Provider Terdaftar** (`/providers`) dan masukkan kunci API untuk masing-masing alias provider yang tercantum.
