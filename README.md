# AI Hub (OpenCode + DeskDive Admin & Vibe Coding Workspace)

Konsol administrasi lokal berbasis **Rust (Axum 0.8 + Tokio + reqwest rustls)** dan **React 19 + TypeScript + Tailwind v4** untuk mengelola provider AI OpenAI-compatible, katalog model, sinkronisasi skill agen, jembatan browser Chrome/Brave (`browse`), otomasi layar `DeskDive`, serta peluncur terminal **Vibe Coding (`vibe`)**.

Server berjalan ringan sebagai layanan `systemd --user` yang hanya mengikat loopback `127.0.0.1:18787`, dilengkapi validasi CSRF konstan-waktu dan penyimpanan kredensial lokal berizin privat (`0600`). Kunci API mentah tidak pernah disimpan ke dalam repositori Git maupun berkas ekspor blueprint.

---

## Daftar Isi

1. [Prasyarat Sistem](#1-prasyarat-sistem)
2. [Langsung Pasang (1 Perintah di Device Baru)](#2-langsung-pasang-1-perintah-di-device-baru)
3. [Opsi & Flag Skrip Bootstrap](#3-opsi--flag-skrip-bootstrap)
4. [Panduan Pindah / Clone Konfigurasi Antar-Device](#4-panduan-pindah--clone-konfigurasi-antar-device)
5. [Panduan Pengisian API Key & Preset Provider Gratis](#5-panduan-pengisian-api-key--preset-provider-gratis)
6. [Panduan Lengkap 9 Halaman Dashboard AI Hub](#6-panduan-lengkap-9-halaman-dashboard-ai-hub)
7. [Panduan Vibe Coding Workspace (Terminal, Desktop & Web)](#7-panduan-vibe-coding-workspace-terminal-desktop--web)
8. [Panduan Jembatan Browser (`browse`) & Kontrol Layar (`deskdive`)](#8-panduan-jembatan-browser-browse--kontrol-layar-deskdive)
9. [Arsitektur Direktori, Keamanan Berkas & Pemeliharaan Service](#9-arsitektur-direktori-keamanan-berkas--pemeliharaan-service)
10. [Pembaruan Aplikasi (Update) & Troubleshooting](#10-pembaruan-aplikasi-update--troubleshooting)

---

## 1. Prasyarat Sistem

Mendukung distribusi Linux desktop (`x86_64` maupun `aarch64`), seperti **Linux Mint, Ubuntu, Debian, Pop!_OS, Fedora, dan Arch Linux**.

Pastikan paket dasar `git`, `curl`, `tar`, `build-essential` (`gcc`/`cc` untuk kompilasi crate native Rust), serta **Node.js >= 20** sudah tersedia:

```bash
# Contoh pada Ubuntu / Linux Mint / Debian:
sudo apt update && sudo apt install -y git curl tar ca-certificates build-essential nodejs npm
```

> **Catatan Toolchain Rust:** Anda tidak wajib menginstal Rust secara manual terlebih dahulu. Jika `cargo` belum ditemukan di sistem, `bootstrap.sh` akan menginstal `rustup` (`minimal` profile) secara otomatis ke `~/.cargo/bin`.

---

## 2. Langsung Pasang (1 Perintah di Device Baru)

### Cara A: Instalasi 1-Baris via `curl` (Direkomendasikan)

Salin dan jalankan perintah berikut di terminal perangkat Linux baru:

```bash
curl -fsSL https://raw.githubusercontent.com/Dimascndra/AI-HUB/main/install.sh | bash
```

Jika ingin melewati komponen tertentu, teruskan flag setelah `bash -s --`:

```bash
curl -fsSL https://raw.githubusercontent.com/Dimascndra/AI-HUB/main/install.sh | bash -s -- --port 18787
```

### Cara B: Clone Manual via `git`

```bash
git clone https://github.com/Dimascndra/AI-HUB.git ~/WebProject/AI-HUB
bash ~/WebProject/AI-HUB/scripts/bootstrap.sh
```

### Apa yang Dikerjakan Otomatis oleh Installer?

1. **Verifikasi Toolchain:** Memastikan `curl`, `tar`, `sha256sum`, `npm`, dan menginstal `cargo`/`rustc` via `rustup` bila belum ada.
2. **Build Frontend SPA:** Menjalankan `npm ci` dan `npm run build` di `frontend/`.
3. **Build Backend Rust:** Mengompilasi binary optimal `cargo build --release` dan memasangnya secara atomik ke `~/.local/bin/ai-api-manager-server`.
4. **Instalasi Engine Pendamping:**
   - **OpenCode CLI** (`~/.opencode/bin/opencode`)
   - **DeskDive v0.4.1** (`~/.local/bin/deskdive`, diverifikasi ketat dengan `SHA256SUMS` rilis resmi)
   - **OpenCode Browse** (`~/.local/bin/browse`, otomatis mendaftarkan MCP ke agen coding lokal)
5. **Inisialisasi Berkas Privat (`0600`/`0700`):** Menyiapkan `~/.config/opencode/opencode.json`, `~/.config/deskdive/env`, `~/.config/opencode/env-loader.sh` (beserta hook di `~/.bashrc`), tanpa menimpa konfigurasi lama bila sudah ada.
6. **Aktivasi Layanan & Shortcut:** Memasang unit `systemd --user` (`ai-api-manager.service`), CLI `ai-api-manager`, `vibe`, `vibe-terminal`, `vibe-web`, `deskdive-launch`, shortcut menu aplikasi/Desktop, serta menu klik kanan Nemo File Manager.

Setelah selesai, buka dashboard langsung di browser:
- **URL Dashboard:** `http://127.0.0.1:18787`
- **Atau jalankan dari terminal:** `ai-api-manager`

---

## 3. Opsi & Flag Skrip Bootstrap

Skrip `scripts/bootstrap.sh` bersifat idempoten (aman dijalankan berulang kali untuk memperbaiki instalasi atau memutakhirkan binary):

| Flag | Fungsi |
| :--- | :--- |
| `--skip-opencode` | Melewati pengunduhan/instalasi OpenCode CLI |
| `--skip-deskdive` | Melewati pengunduhan binary DeskDive v0.4.1 |
| `--skip-browse` | Melewati instalasi jembatan browser OpenCode Browse |
| `--skip-shortcuts` | Melewati pemasangan unit `systemd --user` dan shortcut `.desktop` |
| `--port <angka>` | Mengubah port layanan dashboard lokal (default: `18787`) |
| `--blueprint <path.json>` | Langsung menerapkan berkas `ai-hub-blueprint.json` begitu layanan aktif |
| `-h`, `--help` | Menampilkan ringkasan bantuan perintah |

Contoh instalasi sekaligus menerapkan blueprint dari perangkat lama:

```bash
bash ~/WebProject/AI-HUB/scripts/bootstrap.sh --blueprint ~/Downloads/ai-hub-blueprint.json
```

---

## 4. Panduan Pindah / Clone Konfigurasi Antar-Device

Agar daftar provider, model pilihan, routing DeskDive, dan custom skill ikut berpindah ke laptop/PC lain **tanpa pernah menaruh API key di Git**:

1. **Di Device Asal:**
   - Buka `http://127.0.0.1:18787/setup` (menu **Setup Awal & Clone**).
   - Klik tombol **Unduh Blueprint JSON** untuk menyimpan `ai-hub-blueprint.json`.
   - Di dalam berkas ini, seluruh kunci API telah diubah menjadi placeholder `{env:ALIAS_API_KEY}` dan seluruh path `/home/<user_lama>` telah dinormalisasi menjadi `$HOME` agar aman dipakai pada akun Linux dengan nama user berbeda.
2. **Di Device Baru:**
   - Jalankan perintah **Langsung Pasang** pada Bagian 2.
   - Buka `http://127.0.0.1:18787/setup`, klik **Pilih Berkas Blueprint**, pilih `ai-hub-blueprint.json`, lalu klik **Terapkan Blueprint ke Device Ini**.
   - Halaman `/setup` akan menampilkan daftar **Status Kunci API Lokal** berisi alias provider yang kuncinya belum diisi di perangkat baru.
3. **Isi Kunci API Lokal:**
   - Klik **Kelola Kunci API di Halaman Provider** (`/providers`), edit masing-masing provider, tempel API key Anda, lalu simpan.

---

## 5. Panduan Pengisian API Key & Preset Provider Gratis

AI Hub menyediakan preset siap pakai untuk berbagai endpoint OpenAI-compatible (termasuk kuota gratis/trial untuk coding & vision):

| Alias Preset | Base URL | Contoh Model | Keterangan |
| :--- | :--- | :--- | :--- |
| `zai` | `https://api.z.ai/api/paas/v4` | `glm-4.5-flash`, `glm-4.6v-flash` | Model teks & vision gratis dari Z.ai |
| `openrouter` | `https://openrouter.ai/api/v1` | `openrouter/free`, `nvidia/nemotron-3.5-super-vl:free` | Katalog model `:free` teks & vision |
| `groq` | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` | Inferensi latensi rendah (console.groq.com) |
| `nvidia` | `https://integrate.api.nvidia.com/v1` | `nvidia/llama-3.1-nemotron-ultra-253b-v1` | Kuota prototyping di build.nvidia.com |
| `github` | `https://models.inference.ai.azure.com` | `gpt-4o-mini` | Memakai GitHub Personal Access Token |
| `mistral` | `https://api.mistral.ai/v1` | `mistral-small-latest` | Mistral Experiment Plan |
| `deepseek` | `https://api.deepseek.com` | `deepseek-chat`, `deepseek-reasoner` | Pay-as-you-go hemat biaya |
| `cohere` | `https://api.cohere.ai/compatibility/v1` | `command-a-vision-07-2025` | Trial key evaluasi non-komersial |
| `custom` | Bebas (`https://.../v1`) | Bebas / tarik otomatis dari `/models` | Endpoint kompatibel OpenAI mana pun |

### Menambah Provider lewat Web UI (`/providers`)

1. Buka `http://127.0.0.1:18787/providers` lalu klik **Tambah Provider Baru**.
2. Pilih salah satu **Preset** atau pilih **Custom OpenAI-compatible**.
3. Masukkan **API Key** Anda.
4. Klik **Tarik Daftar Model dari Endpoint** untuk mengambil model aktif secara otomatis (centang opsi verifikasi chat bila ingin menyaring hanya model yang merespons prompt dengan sehat).
5. Klik **Simpan Konfigurasi**. Kunci akan disimpan ke `~/.config/deskdive/env` (`0600`), diekspor ke `~/.config/opencode/env-loader.sh` (`0700`), dan didaftarkan ke `opencode.json` serta `deskdive.toml`.

### Menambah Kredensial DeskDive via Terminal (Alternatif CLI)

DeskDive menerima input kredensial melalui `stdin` agar kunci tidak tercatat di riwayat shell (`~/.bash_history`):

```bash
read -rsp "Tempel API key: " K && echo && printf '%s\n' "$K" | deskdive credential set zai && unset K
```

---

## 6. Panduan Lengkap 9 Halaman Dashboard AI Hub

Tekan `Ctrl+K` kapan saja di dalam dashboard untuk berpindah halaman lewat **Command Palette**.

1. **Pemakaian AI (`/`)**: Menampilkan metrik pemakaian token (input, output, reasoning, cache), jumlah sesi & subagent OpenCode, rincian token per model, serta status rute model aktif saat ini.
2. **Provider Terdaftar (`/providers`)**: CRUD provider API, pengujian koneksi langsung sebelum simpan, penarikan daftar model dari endpoint `/v1/models`, dan pengelolaan kredensial terenkapsulasi `0600`.
3. **Katalog Model AI (`/models`)**: Daftar gabungan seluruh model dari OpenCode dan DeskDive. Mendukung pencarian, filter modalitas (`vision` / `text`), tombol **Jadikan Default OpenCode**, tombol **Gunakan di DeskDive**, penghapusan model tunggal, serta tombol **Bersihkan Model Error / Non-Chat** untuk membuang model STT/TTS/embedding/classifier atau model yang gagal di-prompt.
4. **Auto-Failover & Kuota (`/failover`)**: Mengatur urutan prioritas perpindahan model (`failover.preferences`) saat HTTP `429`/kuota habis, menjalankan **Smart-Rank Model Paling Fresh** (manual atau auto-probe tiap 15/30/60 menit secara sekuensial per provider), mengelola **banyak API key cadangan per provider** lewat `opencode auth` (tanpa masuk Git/Blueprint), mengatur daftar `avoid`, pola regex pemicu limit, kebijakan retry overload, reset cooldown provider, serta log rotasi `rotation.log.jsonl`.
5. **Manajemen Skill (`/skills`)**:
   - Menyinkronkan ratusan skill lokal (termasuk skill dari `~/.gemini` / `~/.agents`) ke `~/.config/opencode/skills`.
   - Mengatur izin pemanggilan skill (`allow`, `ask`, `deny`).
   - Membaca, mengedit, dan membuat dokumen `SKILL.md` baru langsung dari drawer editor.
   - **cURL Skill GitHub:** Tempel URL repositori GitHub, folder `tree/...`, atau berkas `SKILL.md` mentah untuk mengimpor satu skill maupun seluruh kumpulan skill dalam satu repo secara otomatis.
   - Tab **Memori & Instruksi DeskDive**: Mengelola `Persistent Memory` profil DeskDive.
6. **Uji & Playground (`/playground`)**: Mengirim prompt uji coba ke provider/model mana pun untuk memeriksa kode status HTTP, isi jawaban, pemakaian token, dan latensi nyata dalam milidetik (`ms`).
7. **Kontrol DeskDive (`/deskdive`)**: Mengubah mode eksekusi keamanan (`dry_run`, `confirm_all`, `standard`), menautkan ulang jembatan MCP DeskDive ke OpenCode, dan melihat hasil lengkap 20 pemeriksaan `deskdive doctor`.
8. **Setup Awal & Clone (`/setup`)**: Mengatur `git remote origin`, merakit perintah clone 1-baris, mengunduh/mengimpor `ai-hub-blueprint.json`, memantau kunci API yang belum terisi pasca-clone, serta menjalankan inisialisasi konfigurasi & shortcut.
9. **Layanan & Tema (`/settings`)**: Reload/restart background daemon OpenCode, membuat **Tautan Pairing Sekali Pakai OpenCode Web** (berlaku 5 menit), memilih tema Gelap/Terang beserta warna aksen, serta mengaudit hak akses berkas sensitif (`0600`/`0700`).

---

## 7. Panduan Vibe Coding Workspace (Terminal, Desktop & Web)

Installer memasang tiga perintah peluncur di `~/.local/bin` agar Anda dapat langsung memulai sesi coding dari mana saja:

### A. Peluncur Terminal Interaktif (`vibe`)

```bash
# Membuka pemilih folder workspace & mode engine (TUI interaktif)
vibe

# Langsung masuk ke OpenCode di direktori aktif saat ini
vibe --go

# Melanjutkan sesi percakapan OpenCode terakhir (-c)
vibe --continue

# Membuka workspace di folder tertentu
vibe --dir ~/Projects/aplikasi-saya

# Menjalankan mode AGY Auto-Failover (bila CLI agy tersedia)
vibe --agy

# Membuka jendela terminal baru berisi Vibe Coding Workspace
vibe-terminal
```

### B. Membuka Vibe Coding di Web Browser (`vibe-web`)

Jika ingin menjalankan antarmuka OpenCode penuh di tab browser (Brave/Chrome/Firefox):

```bash
vibe-web
# atau:
vibe --web
```

Perintah tersebut otomatis memastikan daemon `opencode service` berjalan, membuat tautan pairing otentikasi lokal sekali pakai, dan membukanya di browser default Anda. Anda juga dapat membuat tautan pairing ini dari dashboard `http://127.0.0.1:18787/settings` (**Buat Tautan Pairing Baru**).

### C. Shortcut Desktop, Start Menu & File Manager

- **Start Menu / Desktop:** Tersedia ikon **AI API Manager**, **Vibe Coding Workspace** (mendukung klik kanan untuk *Buka di Browser*, *Lanjutkan Sesi*, *Buka AI Hub*, atau *Buka Konsol DeskDive*), dan **DeskDive**.
- **Nemo File Manager (Linux Mint / Cinnamon):** Klik kanan pada folder mana pun lalu pilih **Buka Vibe Coding di Folder Ini** atau klik kanan di area kosong folder lalu pilih **Buka Vibe Coding di Sini**.

---

## 8. Panduan Jembatan Browser (`browse`) & Kontrol Layar (`deskdive`)

### A. OpenCode Browse (Kontrol Tab Chrome / Brave Asli)

`bootstrap.sh` menginstal `browse` ke `~/.local/bin/browse` dan mendaftarkan server MCP `browse` ke agen coding yang terdeteksi di mesin Anda (`OpenCode`, `Antigravity`, `Claude Code`, `Gemini CLI`, `Mistral Vibe`).

```bash
# Memeriksa status relay lokal (127.0.0.1:19988) dan koneksi ekstensi browser
browse status

# Melihat daftar tab yang sedang terhubung
browse tabs

# Memasang ulang registrasi MCP & memasangkan ulang ke browser jika diperlukan
browse install -y --no-wait
```

> **Tips:** Jika terminal agen coding sudah terlanjur terbuka sebelum `browse` diinstal, tutup dan buka ulang sesi agen tersebut satu kali agar daftar tool MCP `browse` dimuat.

### B. DeskDive (Otomasi Layar & MCP Desktop)

```bash
# Membuka konsol TUI & setup wizard DeskDive
deskdive ui

# Menjalankan 20 pemeriksaan kesiapan X11/Wayland, audio, dan provider
deskdive doctor

# Melihat daftar provider & rute role aktif
deskdive --config ~/.config/deskdive/deskdive.toml provider list
```

> **Catatan Penting `runtime.lock` DeskDive:** Demi keamanan agar dua proses tidak menggerakkan kursor secara bersamaan, DeskDive menerapkan kunci eksklusif di `~/.config/deskdive/run/runtime.lock`. Saat jendela HUD standalone DeskDive sedang terbuka (`Ready`), panggilan MCP `deskdive` dari OpenCode akan ditahan. Tutup HUD standalone DeskDive ketika Anda ingin menyerahkan kendali MCP penuh kepada OpenCode.

---

## 9. Arsitektur Direktori, Keamanan Berkas & Pemeliharaan Service

### Peta Lokasi Berkas Penting

| Path | Izin | Fungsi |
| :--- | :--- | :--- |
| `~/WebProject/AI-HUB/` | `0755` | Kode sumber Rust + React, skrip `bootstrap.sh`, dan aset `frontend/dist` |
| `~/WebProject/AI-HUB/csrf.token` | `0600` | Token CSRF lokal (diabaikan oleh `.gitignore`) |
| `~/.local/bin/ai-api-manager-server` | `0755` | Binary server Rust hasil kompilasi `--release` |
| `~/.config/systemd/user/ai-api-manager.service` | `0644` | Unit `systemd --user` agar dashboard selalu aktif sejak login |
| `~/.config/deskdive/env` | `0600` | Penyimpanan utama kunci API lokal per perangkat |
| `~/.config/deskdive/deskdive.toml` | `0600` | Konfigurasi provider, role, mode kontrol, dan memori DeskDive |
| `~/.config/opencode/opencode.json` | `0600` | Konfigurasi provider, model default, permission skill, dan MCP OpenCode |
| `~/.config/opencode/env-loader.sh` | `0700` | Pemuat variabel environment otomatis untuk OpenCode CLI/daemon |
| `~/.config/opencode/skills/` | `0755` | Katalog skill aktif yang dapat dipanggil agen di OpenCode |

### Mengelola Layanan `systemd --user`

```bash
# Cek status server dashboard AI Hub
systemctl --user status ai-api-manager.service

# Restart layanan setelah konfigurasi port atau perubahan manual
systemctl --user restart ai-api-manager.service

# Melihat log server secara langsung
journalctl --user -u ai-api-manager.service -f
```

---

## 10. Pembaruan Aplikasi (Update) & Troubleshooting

### Cara Update AI Hub ke Versi Terbaru dari GitHub

Jalankan perintah berikut untuk menarik perubahan terbaru sekaligus mengompilasi ulang frontend dan backend tanpa mengganggu sesi yang sedang berjalan:

```bash
git -C ~/WebProject/AI-HUB pull origin main
bash ~/WebProject/AI-HUB/scripts/bootstrap.sh
```

### Troubleshooting Umum

1. **Port `18787` Sudah Terpakai oleh Aplikasi Lain:**
   Jalankan bootstrap dengan port kustom, misalnya `18888`:
   ```bash
   bash ~/WebProject/AI-HUB/scripts/bootstrap.sh --port 18888
   ```
2. **Pemeriksaan `DISPLAY` Gagal Saat Menjalankan `deskdive doctor` dari SSH / Subshell TTY:**
   Pada sesi desktop X11 lokal, pastikan variabel `DISPLAY=:0` aktif (`export DISPLAY=:0`). Seluruh peluncur AI Hub dan backend Rust otomatis mendeteksi `/tmp/.X11-unix/X0` bila tersedia.
3. **Provider Gratis Mengembalikan `HTTP 429` (Rate Limit):**
   Beberapa endpoint gratis (seperti `Z.ai` kode `1305` pada jam sibuk atau kuota konkuren tunggal pada free tier) membatasi permintaan paralel. Gunakan halaman **Playground** (`/playground`) atau ganti model aktif secara instan lewat halaman **Katalog Model AI** (`/models`).
4. **Status MCP di OpenCode Sempat Tertulis `not configured` Sesaat Setelah Restart:**
   Server MCP stdio membutuhkan sekitar `0.5 - 1 detik` untuk inisialisasi setelah `opencode service` dimulai ulang. Klik tombol **Reload Konfigurasi** di halaman `/settings` atau segarkan halaman.
