# Issue: Pembuatan Telegram Group Broadcast Bot (Bun + ElysiaJS + Drizzle ORM + MySQL + grammY)

## 1. Ringkasan Tugas

Bangun fitur **Telegram Group Broadcast Bot** di atas project backend **Bun + ElysiaJS + Drizzle ORM + MySQL** yang sudah ada. Bot ini bertugas mengelola daftar grup Telegram target (khususnya grup kategori jual beli akun premium) dan mengirim pesan broadcast secara terkontrol, terjadwal/berjeda, serta tercatat log pengirimannya di MySQL.

Dokumen ini disusun sebagai panduan eksekusi langkah demi langkah yang siap dijalankan oleh junior programmer atau AI coding agent tanpa perlu menebak arsitektur.

### Batasan Teknis Telegram Bot API
- Mengacu pada [Telegram Bot API](https://core.telegram.org/bots/api), bot **hanya dapat mengirim pesan ke grup di mana bot telah ditambahkan secara resmi** dan memiliki izin untuk mengirim pesan.
- Mengacu pada [Bots FAQ - Telegram APIs](https://core.telegram.org/bots/faq), bot harus mematuhi batas pengiriman: maksimal sekitar **1 pesan/detik per chat**, **20 pesan/menit per grup**, dan **30 pesan/detik secara global**. Jika terkena error `429 Too Many Requests`, bot wajib menunggu sesuai nilai `retry_after` dari respons Telegram.

## 2. Tech Stack & Dependency

| Kategori | Paket / Teknologi | Peran |
| :--- | :--- | :--- |
| Runtime & Package Manager | **Bun** | Menjalankan server & bot TypeScript secara native |
| Web Framework | `elysia` | REST API untuk manajemen grup, trigger broadcast, dan cek log |
| ORM & Database | `drizzle-orm` + `mysql2` | Penyimpanan daftar grup, campaign broadcast, dan log pengiriman |
| Telegram Bot Framework | `grammy` | Integrasi [Telegram Bot API](https://grammy.dev/guide/) (long polling, event grup, dan command admin) |

## 3. Aturan & Batasan Penting untuk Eksekutor

1. **Gunakan [grammY](https://grammy.dev/ref/core/bot) dan Telegram Bot API resmi.** Jangan menggunakan userbot/MTProto atau teknik scraping grup tanpa izin.
2. **Wajib validasi otorisasi admin.** Hanya Telegram User ID yang terdaftar di `ADMIN_TELEGRAM_IDS` yang boleh menjalankan perintah broadcast di bot, dan endpoint REST API wajib dilindungi header `x-api-key`.
3. **Wajib mendukung `bigint` untuk `chat_id`.** ID supergroup Telegram bernilai negatif besar (contoh: `-1001234567890`), sehingga kolom MySQL harus bertipe `BIGINT` (`bigint({ mode: "number" })` atau `varchar` jika ingin bebas batas presisi JS — gunakan `varchar(32)` agar aman dari kehilangan presisi dan mudah di-serialize ke JSON).
4. **Wajib menerapkan jeda pengiriman (rate limiting) & retry `429`.** Jangan menggunakan `Promise.all` langsung ke semua grup sekaligus. Kirim secara berurutan dengan jeda `BROADCAST_DELAY_MS` (default `1500` ms).
5. **Auto-nonaktifkan grup yang bermasalah.** Jika Telegram mengembalikan `403 Forbidden` (bot di-kick/diblokir) atau `400 Bad Request` terkait chat tidak ditemukan/migrasi, tandai `isActive = false` dan simpan pesan error di kolom `last_error`.
6. **Pastikan TypeScript strict mode lulus.** Jalankan `bun run typecheck` tanpa error sebelum menyelesaikan tugas.

## 4. Target Struktur Folder

Perluas struktur project yang sudah ada menjadi seperti berikut:

```text
.
├── .env
├── .env.example
├── drizzle.config.ts
├── package.json
├── tsconfig.json
├── drizzle/
└── src/
    ├── index.ts                  # Entry point: jalankan ElysiaJS & start bot Telegram
    ├── db/
    │   ├── index.ts              # Koneksi pool MySQL + Drizzle
    │   └── schema.ts             # Tabel target_groups, broadcast_campaigns, broadcast_logs
    ├── bot/
    │   ├── index.ts              # Inisialisasi instance grammY & middleware admin
    │   └── commands.ts           # Handler event grup (my_chat_member) & command admin
    ├── services/
    │   └── broadcast.ts          # Engine broadcast berjeda, retry 429, & pencatatan log
    └── routes/
        ├── health.ts             # Endpoint GET /health
        ├── groups.ts             # Endpoint manajemen daftar grup target
        └── broadcast.ts          # Endpoint trigger & riwayat broadcast
```

## 5. Rencana Eksekusi Bertahap

### Fase 1: Instalasi Dependency & Konfigurasi Environment

- [ ] **1.1 Install `grammy`**
  ```bash
  bun add grammy
  ```

- [ ] **1.2 Perbarui `.env.example` dan `.env`**
  Tambahkan variabel berikut ke `.env.example` dan isi nilai aslinya di `.env`:
  ```env
  PORT=3000
  DATABASE_URL="mysql://root:password@127.0.0.1:3306/app_db"

  # Token bot dari @BotFather
  TELEGRAM_BOT_TOKEN="123456789:ABCDEF_token_bot_anda"

  # Daftar Telegram User ID admin, pisahkan dengan koma
  ADMIN_TELEGRAM_IDS="111111111,222222222"

  # Jeda antar pengiriman grup dalam milidetik (minimal 1000 disarankan)
  BROADCAST_DELAY_MS=1500

  # Secret key untuk akses REST API ElysiaJS (header: x-api-key)
  API_SECRET_KEY="ganti-dengan-secret-key-panjang"
  ```

### Fase 2: Perancangan Schema Database & Migrasi

- [ ] **2.1 Perbarui `src/db/schema.ts`**
  Definisikan tiga tabel inti berikut:

  ```ts
  import {
    boolean,
    int,
    mysqlEnum,
    mysqlTable,
    text,
    timestamp,
    varchar,
  } from "drizzle-orm/mysql-core";

  export const targetGroups = mysqlTable("target_groups", {
    id: int("id").autoincrement().primaryKey(),
    chatId: varchar("chat_id", { length: 32 }).notNull().unique(),
    title: varchar("title", { length: 255 }).notNull(),
    category: varchar("category", { length: 100 })
      .notNull()
      .default("jual-beli-akun-premium"),
    isActive: boolean("is_active").notNull().default(true),
    lastError: text("last_error"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
  });

  export const broadcastCampaigns = mysqlTable("broadcast_campaigns", {
    id: int("id").autoincrement().primaryKey(),
    title: varchar("title", { length: 150 }).notNull(),
    messageText: text("message_text").notNull(),
    parseMode: mysqlEnum("parse_mode", ["HTML", "MarkdownV2"])
      .notNull()
      .default("HTML"),
    targetCategory: varchar("target_category", { length: 100 }),
    status: mysqlEnum("status", ["pending", "running", "completed", "failed"])
      .notNull()
      .default("pending"),
    totalTargets: int("total_targets").notNull().default(0),
    sentCount: int("sent_count").notNull().default(0),
    failedCount: int("failed_count").notNull().default(0),
    createdBy: varchar("created_by", { length: 64 }).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    completedAt: timestamp("completed_at"),
  });

  export const broadcastLogs = mysqlTable("broadcast_logs", {
    id: int("id").autoincrement().primaryKey(),
    campaignId: int("campaign_id")
      .notNull()
      .references(() => broadcastCampaigns.id, { onDelete: "cascade" }),
    groupId: int("group_id")
      .notNull()
      .references(() => targetGroups.id, { onDelete: "cascade" }),
    status: mysqlEnum("status", ["sent", "failed", "skipped"]).notNull(),
    telegramMessageId: int("telegram_message_id"),
    errorCode: int("error_code"),
    errorMessage: text("error_message"),
    sentAt: timestamp("sent_at").defaultNow().notNull(),
  });
  ```

- [ ] **2.2 Generate dan jalankan migrasi**
  ```bash
  bun run db:generate
  bun run db:migrate
  ```
  Pastikan ketiga tabel (`target_groups`, `broadcast_campaigns`, `broadcast_logs`) terbentuk di MySQL.

### Fase 3: Service Engine Broadcast & Rate Limiting

- [ ] **3.1 Buat `src/services/broadcast.ts`**
  Implementasikan fungsi `executeBroadcastCampaign` dengan spesifikasi berikut:
  1. **Query grup target**: Ambil semua row dari `target_groups` dengan `isActive = true`. Jika `targetCategory` diisi (bukan `null` dan bukan `"all"`), filter berdasarkan `category = targetCategory`.
  2. **Buat record campaign**: Simpan ke `broadcast_campaigns` dengan `status: "running"` dan `totalTargets: groups.length`.
  3. **Loop pengiriman sekuensial**:
     - Untuk setiap grup, panggil `bot.api.sendMessage(group.chatId, messageText, { parse_mode: parseMode })`.
     - Jika sukses: insert ke `broadcast_logs` (`status: "sent"`, `telegramMessageId`), naikkan `sentCount`, dan kosongkan `lastError` pada grup.
     - Jika error **`429 Too Many Requests`**: baca `error.parameters?.retry_after` (default `5` detik), tunggu `(retryAfter + 1) * 1000` ms, lalu ulangi pengiriman **maksimal 1 kali** untuk grup tersebut.
     - Jika error **`403 Forbidden`** atau chat tidak lagi valid (`400` dengan pesan `chat not found` / `group chat was upgraded` / `have no rights to send a message`): update `target_groups` menjadi `isActive = false` dan isi `lastError`, lalu catat di `broadcast_logs` (`status: "failed"`).
     - Setelah setiap iterasi (kecuali grup terakhir), tunggu `delayMs` dari `Number(process.env.BROADCAST_DELAY_MS ?? 1500)`.
  4. **Finalisasi campaign**: Update `broadcast_campaigns` dengan `status: "completed"`, `sentCount`, `failedCount`, dan `completedAt: new Date()`.
  5. **Return ringkasan**: Kembalikan `{ campaignId, totalTargets, sentCount, failedCount }`.

### Fase 4: Setup Bot Telegram (`grammY`)

- [ ] **4.1 Buat `src/bot/index.ts`**
  - Baca `process.env.TELEGRAM_BOT_TOKEN` (throw error jika kosong).
  - Parsing `process.env.ADMIN_TELEGRAM_IDS` menjadi `Set<number>`.
  - Export instance `bot = new Bot(token)` dan helper `isAdmin(userId?: number): boolean`.
  - Pasang global error handler `bot.catch((err) => console.error("Bot error:", err))` agar bot tidak crash saat terjadi error runtime.

- [ ] **4.2 Buat `src/bot/commands.ts`**
  Daftarkan event listener dan perintah berikut:

  | Event / Perintah | Akses | Perilaku yang Diharapkan |
  | :--- | :--- | :--- |
  | Event `my_chat_member` | Otomatis (Grup) | Saat bot ditambahkan ke grup (`member` atau `administrator`), lakukan upsert ke `target_groups` dengan `isActive = true` dan kategori default `jual-beli-akun-premium`. Saat bot dikeluarkan (`left` atau `kicked`), update `isActive = false`. |
  | `/start` | Private chat | Menampilkan status bot dan daftar perintah admin (jika pengirim adalah admin). |
  | `/register_group [kategori]` | Admin di dalam grup | Mendaftarkan atau mengaktifkan ulang grup saat ini secara manual dengan kategori opsional (default `jual-beli-akun-premium`). |
  | `/list_groups [kategori]` | Admin (Private) | Menampilkan daftar grup aktif beserta `id`, `title`, `chatId`, dan `category`. |
  | `/set_category <group_id> <kategori>` | Admin (Private) | Mengubah kategori grup tertentu di database. |
  | `/toggle_group <group_id>` | Admin (Private) | Mengaktifkan atau menonaktifkan (`isActive`) grup tertentu agar masuk/keluar dari daftar broadcast. |
  | `/broadcast <kategori\|all> \| <pesan>` | Admin (Private) | Memicu `executeBroadcastCampaign`. Balas pesan awal `"Broadcast #ID dimulai ke N grup..."`, lalu kirim ringkasan akhir (`terkirim` vs `gagal`) setelah selesai. |
  | `/status <campaign_id>` | Admin (Private) | Menampilkan status dan statistik (`totalTargets`, `sentCount`, `failedCount`) dari `broadcast_campaigns`. |

  > Catatan format perintah `/broadcast`: Pisahkan kategori dan isi pesan dengan karakter `|`. Contoh:
  > `/broadcast jual-beli-akun-premium | Promo stok baru hari ini, silakan hubungi admin @username.`

### Fase 5: Integrasi REST API ElysiaJS & Entry Point

- [ ] **5.1 Buat middleware autentikasi API key sederhana**
  Pada route `/api/groups` dan `/api/broadcast`, periksa header `x-api-key` terhadap `process.env.API_SECRET_KEY`. Jika tidak cocok, kembalikan HTTP `401 Unauthorized`.

- [ ] **5.2 Buat `src/routes/groups.ts`**
  - `GET /api/groups`: Daftar semua grup (dukung query opsional `?category=...&active=true`).
  - `PATCH /api/groups/:id`: Update `category` atau `isActive` dengan validasi body menggunakan `t.Object` bawaan ElysiaJS.
  - `DELETE /api/groups/:id`: Hapus grup dari database.

- [ ] **5.3 Buat `src/routes/broadcast.ts`**
  - `POST /api/broadcast`: Menerima JSON `{ title, messageText, parseMode?, targetCategory? }`, menjalankan `executeBroadcastCampaign` secara asynchronous di background agar HTTP request langsung merespons `202 Accepted` dengan `campaignId` (atau jalankan langsung jika jumlah grup sedikit — untuk fase awal, buat record campaign terlebih dahulu lalu jalankan loop pengiriman secara non-blocking).
  - `GET /api/broadcast`: Daftar riwayat campaign terbaru (`ORDER BY created_at DESC LIMIT 20`).
  - `GET /api/broadcast/:id`: Detail campaign beserta daftar `broadcast_logs`.

- [ ] **5.4 Perbarui `src/index.ts`**
  - Daftarkan `healthRoutes`, `groupRoutes`, dan `broadcastRoutes` pada server ElysiaJS.
  - Daftarkan handler bot dari `src/bot/commands.ts` dan jalankan `bot.start()` (long polling) saat server menyala.
  - Tambahkan graceful shutdown (`SIGINT`, `SIGTERM`) untuk memanggil `bot.stop()` dan menutup `pool.end()`.

### Fase 6: Pengujian & Verifikasi Akhir

- [ ] **6.1 Jalankan typecheck**
  ```bash
  bun run typecheck
  ```
- [ ] **6.2 Jalankan aplikasi**
  ```bash
  bun run dev
  ```
- [ ] **6.3 Uji registrasi grup otomatis**
  - Buat 1–2 grup uji coba di Telegram, lalu masukkan bot ke grup tersebut.
  - Cek di private chat bot dengan `/list_groups` atau `GET /api/groups` — pastikan grup muncul dengan `isActive: true` dan `category: "jual-beli-akun-premium"`.
- [ ] **6.4 Uji broadcast via Telegram**
  - Kirim `/broadcast jual-beli-akun-premium | Tes pesan broadcast` dari akun admin di private chat bot.
  - Pastikan pesan masuk ke semua grup uji coba aktif dengan jeda sesuai `BROADCAST_DELAY_MS`, dan bot membalas ringkasan hasil.
- [ ] **6.5 Uji broadcast via REST API**
  ```bash
  curl -X POST http://localhost:3000/api/broadcast \
    -H "Content-Type: application/json" \
    -H "x-api-key: <API_SECRET_KEY>" \
    -d '{"title":"Tes API","messageText":"<b>Halo</b>, ini tes broadcast dari API.","targetCategory":"jual-beli-akun-premium"}'
  ```
  - Pastikan mengembalikan HTTP `202` dan data tercatat di tabel `broadcast_campaigns` serta `broadcast_logs`.
- [ ] **6.6 Uji error handling saat bot di-kick**
  - Keluarkan bot dari salah satu grup uji coba, lalu cek `/list_groups`. Pastikan grup tersebut otomatis berubah menjadi `isActive: false`.

## 6. Definition of Done (Kriteria Selesai)

- [ ] Dependency `grammy` terpasang dan seluruh variabel baru terdokumentasi di `.env.example`.
- [ ] Tabel `target_groups`, `broadcast_campaigns`, dan `broadcast_logs` berhasil dimigrasi ke MySQL.
- [ ] Bot otomatis mencatat grup saat ditambahkan (`my_chat_member`) dan otomatis menonaktifkan grup saat dikeluarkan.
- [ ] Non-admin tidak bisa menjalankan perintah `/broadcast` atau mengakses endpoint `/api/*` tanpa `x-api-key` yang valid.
- [ ] Broadcast berjalan sekuensial dengan jeda `BROADCAST_DELAY_MS`, menangani `429 retry_after`, dan mencatat status tiap grup di `broadcast_logs`.
- [ ] `bun run typecheck` lulus tanpa error dan seluruh skenario pengujian Fase 6 berhasil.

## 7. Panduan Troubleshooting Singkat

| Gejala / Error | Kemungkinan Penyebab | Solusi |
| :--- | :--- | :--- |
| Bot tidak mendeteksi grup saat ditambahkan | Update `my_chat_member` belum diaktifkan atau Privacy Mode mengganggu command | Jalankan `bot.start({ allowed_updates: ["message", "my_chat_member"] })` agar event keanggotaan grup pasti diterima |
| `400 Bad Request: can't parse entities` | Format HTML/Markdown pada pesan broadcast tidak valid (mis. tag tidak ditutup) | Validasi tag HTML (`<b>`, `<i>`, `<a>`) atau sediakan fallback kirim ulang tanpa `parse_mode` jika terjadi parse error |
| `429 Too Many Requests` terus muncul | `BROADCAST_DELAY_MS` terlalu kecil atau banyak grup menerima pesan berulang | Naikkan `BROADCAST_DELAY_MS` ke `2000`–`3000` ms dan pastikan handler membaca `parameters.retry_after` |
| `403 Forbidden: bot was kicked` | Bot sudah dikeluarkan dari grup target | Pastikan error handler mengubah `isActive = false` dan melanjutkan ke grup berikutnya tanpa menghentikan seluruh campaign |
| `Conflict: terminated by other getUpdates request` | Ada dua proses bot berjalan bersamaan dengan token yang sama | Hentikan instance lama sebelum menjalankan `bun run dev` |
