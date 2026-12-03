# Bot JASEB (`bot-jaseb`)

Telegram Group Broadcast Bot & REST API berbasis **Bun**, **ElysiaJS**, **Drizzle ORM**, **MySQL**, dan **grammY**.

---

## 1. Prasyarat

- **Bun** (`v1.4+`)
- **MySQL** aktif (mis. MySQL 8 lokal / Laragon / Docker)
- Akun **Telegram**

---

## 2. Panduan Menghubungkan (Connect) dengan Bot Telegram

### Langkah 1: Buat Bot & Ambil Token di `@BotFather`
1. Buka Telegram dan cari **`@BotFather`** (pastikan akun terverifikasi resmi).
2. Kirim perintah `/newbot`.
3. Masukkan **nama tampilan** bot (contoh: `Bot JASEB Broadcast`).
4. Masukkan **username** bot yang harus diakhiri kata `bot` (contoh: `jaseb_broadcast_bot`).
5. Salin **HTTP API Token** yang diberikan `@BotFather` (format: `123456789:ABCDEF...`).

### Langkah 2: Ambil Telegram User ID Admin
Hanya User ID yang terdaftar di `ADMIN_TELEGRAM_IDS` yang diizinkan menjalankan perintah admin & broadcast.
1. Buka **`@userinfobot`** (atau `@RawDataBot`) di Telegram lalu kirim `/start`.
2. Catat angka **Id** milik Anda (contoh: `123456789`).
3. Jika admin lebih dari satu, pisahkan dengan koma (contoh: `123456789,987654321`).

### Langkah 3: Instal Dependency & Siapkan `.env`
1. Install package:
   ```bash
   bun install
   ```
2. Salin `.env.example` menjadi `.env` (jika belum ada), lalu isi kredensial asli Anda:
   ```env
   PORT=3000
   DATABASE_URL="mysql://root:password@127.0.0.1:3306/app_db"

   # Token bot dari @BotFather
   TELEGRAM_BOT_TOKEN="123456789:ABCDEF_token_bot_anda"

   # Daftar Telegram User ID admin, pisahkan dengan koma
   ADMIN_TELEGRAM_IDS="123456789"

   # Jeda antar pengiriman grup dalam milidetik (disarankan >= 1000)
   BROADCAST_DELAY_MS=1500

   # Secret key untuk akses REST API ElysiaJS (header: x-api-key)
   API_SECRET_KEY="ganti-dengan-secret-key-panjang"
   ```

### Langkah 4: Siapkan Database MySQL & Migrasi
1. Pastikan service MySQL menyala, lalu buat database target (contoh `app_db`):
   ```sql
   CREATE DATABASE IF NOT EXISTS app_db;
   ```
2. Jalankan migrasi Drizzle:
   ```bash
   bun run db:migrate
   ```

### Langkah 5: Jalankan Server & Bot
```bash
bun run dev
```
Jika konfigurasi benar, terminal akan menampilkan:
- `Server aktif di http://localhost:3000`
- `Bot Telegram aktif sebagai @username_bot_anda`

Verifikasi koneksi server & database lewat:
```bash
curl http://localhost:3000/health
```
Respons normal mengembalikan HTTP `200` dengan `"status": "ok"` dan `"database": "connected"`.

### Langkah 6: Hubungkan Bot ke Private Chat & Grup Target
1. **Private Chat**: Buka bot Anda di Telegram lalu kirim `/start`. Jika User ID Anda terdaftar di `ADMIN_TELEGRAM_IDS`, bot akan membalas daftar perintah admin.
2. **Registrasi Grup Otomatis**: Masukkan bot ke grup/supergroup target. Melalui update `my_chat_member`, bot otomatis menyimpan grup ke tabel `target_groups` dengan `isActive = true` dan kategori default `jual-beli-akun-premium`.
3. **Registrasi Grup Manual**: Jika bot sudah berada di dalam grup sebelum server menyala, kirim perintah berikut di dalam grup (dari akun admin):
   ```text
   /register_group jual-beli-akun-premium
   ```
4. **Izin Grup**: Pastikan bot memiliki izin **Send Messages** di grup target agar broadcast tidak gagal. Jika bot di-kick atau keluar dari grup, status grup otomatis berubah menjadi `isActive = false`.

---

## 3. Daftar Perintah Bot Telegram

| Perintah | Lokasi | Akses | Fungsi |
| :--- | :--- | :--- | :--- |
| `/start` | Private chat | Semua / Admin | Cek status bot & tampilkan daftar perintah admin |
| `/register_group [kategori]` | Grup | Admin | Daftarkan/aktifkan ulang grup saat ini (default: `jual-beli-akun-premium`) |
| `/list_groups [kategori]` | Private chat | Admin | Tampilkan daftar grup aktif (`id`, `title`, `chatId`, `category`) |
| `/set_category <group_id> <kategori>` | Private chat | Admin | Ubah kategori grup |
| `/toggle_group <group_id>` | Private chat | Admin | Aktifkan / nonaktifkan grup dari target broadcast |
| `/broadcast <kategori\|all> \| <pesan>` | Private chat | Admin | Mulai broadcast berjeda (format HTML) ke grup sesuai kategori |
| `/status <campaign_id>` | Private chat | Admin | Cek status dan statistik campaign broadcast |

Contoh perintah broadcast:
```text
/broadcast jual-beli-akun-premium | <b>Promo Hari Ini</b> - Stok akun ready, hubungi @admin.
```

---

## 4. REST API Endpoints

Semua endpoint di bawah `/api/*` wajib menyertakan header `x-api-key: <API_SECRET_KEY>`.

- `GET /` — Status dasar API (publik)
- `GET /health` — Health check server & koneksi MySQL (publik)
- `GET /api/groups?category=...&active=true|false` — Daftar grup target
- `PATCH /api/groups/:id` — Ubah `category` atau `isActive` grup
- `DELETE /api/groups/:id` — Hapus grup
- `POST /api/broadcast` — Trigger campaign broadcast asynchronous (`202 Accepted`)
- `GET /api/broadcast` — Daftar 20 campaign terbaru
- `GET /api/broadcast/:id` — Detail campaign beserta `broadcast_logs`

Contoh trigger broadcast via `curl`:
```bash
curl -X POST http://localhost:3000/api/broadcast \
  -H "Content-Type: application/json" \
  -H "x-api-key: ganti-dengan-secret-key-panjang" \
  -d '{"title":"Promo Harian","messageText":"<b>Halo</b>, stok terbaru sudah tersedia.","targetCategory":"jual-beli-akun-premium"}'
```

---

## 5. Script Tersedia

| Script | Fungsi |
| :--- | :--- |
| `bun run dev` | Menjalankan server & bot dengan watch mode |
| `bun run start` | Menjalankan server & bot tanpa watch mode |
| `bun run typecheck` | Mengecek tipe TypeScript (`tsc --noEmit`) |
| `bun run db:generate` | Generate file migrasi SQL Drizzle dari `src/db/schema.ts` |
| `bun run db:migrate` | Menjalankan migrasi SQL ke MySQL |
| `bun run db:push` | Sinkronisasi schema langsung ke MySQL |
| `bun run db:studio` | Membuka Drizzle Studio |

---

## 6. Troubleshooting Koneksi Bot

- **`401 Unauthorized` saat `bot.start()`**: Token di `TELEGRAM_BOT_TOKEN` salah atau belum diganti dari nilai contoh. Periksa ulang di `@BotFather`.
- **`Conflict: terminated by other getUpdates request`**: Ada dua instance bot yang berjalan bersamaan menggunakan token yang sama. Hentikan proses lama terlebih dahulu.
- **Perintah admin ditolak (`Akses ditolak`)**: Pastikan User ID Telegram Anda sudah dimasukkan ke `ADMIN_TELEGRAM_IDS` di `.env`, lalu restart server.
- **`ECONNREFUSED 127.0.0.1:3306`**: Service MySQL belum berjalan atau `DATABASE_URL` di `.env` tidak sesuai dengan konfigurasi MySQL lokal Anda.
- **`PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED`**: Untuk host lokal (`localhost` / `127.0.0.1`), `allowPublicKeyRetrieval=true` sudah ditambahkan otomatis oleh aplikasi dan `drizzle.config.ts`. Jika menggunakan host MySQL remote tanpa TLS, tambahkan `?allowPublicKeyRetrieval=true` atau `?ssl={}` pada `DATABASE_URL`.
- **`Access denied for user 'root'@'localhost'` (`ER_ACCESS_DENIED_ERROR`)**: Username atau password di `DATABASE_URL` pada `.env` salah (untuk Laragon default tanpa password, gunakan `mysql://root:@127.0.0.1:3306/app_db`).
