# Tilawa Hafalan

PWA cek hafalan Al-Quran (seluruh 114 surah) dengan [Tilawa](https://tilawa.dev) v5:
baca ke mikrofon, kata menyala live mengikuti bacaanmu, kesalahan hafalan dan
pengucapan/tajwid ditandai — semuanya **on-device**, audio tidak keluar dari HP.
Default membuka Maryam 30–35. Ada mode bebas (baca dari mana saja, posisi terdeteksi)
dan cek dari file audio.

## Jalankan lokal

```bash
npm install
npm run dev        # http://localhost:5173 (mikrofon jalan di localhost)
npm run build      # hasil di dist/
npm run preview
```

## Deploy (Vercel)

Framework preset: Vite. Build command `npm run build`, output `dist`.
Tidak ada env var / secret. Mikrofon butuh HTTPS — domain Vercel sudah HTTPS.
Model Tilawa (lite ±25 MB di HP / full 68 MB di desktop, + verifier v5 ±2,2 MB)
diunduh sekali dari tilawa.dev lalu tersimpan di Cache API perangkat; setelah itu
aplikasi bisa dipakai offline (teks per surah ikut ter-cache setelah dibuka).

## Data teks

`public/ref/<surah>.json` berisi kata-per-kata tiap ayat, diekstrak dari aset
`ref-v3.json` milik `@tilawa/core` supaya indeks kata cocok dengan event posisi.
Total ±1,8 MB untuk 114 surah, dimuat per surah saja (terbesar Al-Baqarah ±120 KB).
Regenerasi setelah upgrade `@tilawa/core`: `node scripts/generate-data.mjs`
(nama surah dari `scripts/chapters.json`, quran.com API bahasa Indonesia;
jumlah ayat diverifikasi silang terhadap ref-v3).

## Lisensi & atribusi

Kode aplikasi ini bebas dipakai. Mesin Tilawa (SDK, bobot model v3 dan verifier v5)
berlisensi MIT — lihat `THIRD-PARTY-TILAWA-LICENSE.txt` dan
`THIRD-PARTY-NOTICES.md` (sumber data latih, teks Tanzil, dll.). Telemetri Tilawa
dimatikan di kode (`telemetry: false`). Riwayat Hafs saja; hasil cek adalah alat
latihan, bukan pengganti guru.

Font Quran: Amiri Quran + Amiri Bold (SIL Open Font License 1.1), self-hosted
di `public/fonts/` beserta teks lisensinya (`OFL-AmiriQuran.txt`,
`OFL-Amiri.txt`). Layout halaman mushaf mengikuti konvensi mode Reading
quran.com (kolom tengah, penanda akhir ayat ۝ bernomor Arab, tema sepia,
kontrol ukuran A−/A+), bukan paginasi mushaf Madani 604 halaman.
