# Running Man – The Investment Game

Aplikasi web untuk permainan simulasi saham 10 ronde. Hanya butuh **Node.js 18 atau lebih baru**, tanpa `npm install` dan tanpa database.

## Menjalankan

```bash
node server.js
```

Terminal menampilkan alamat admin, alamat peserta, dan password admin. Buka `/admin` di laptop. HP peserta harus berada di Wi-Fi yang sama dengan laptop (izinkan Node.js bila firewall bertanya).

| Halaman | Alamat |
|---|---|
| Admin | `/admin` |
| Peserta | `/` (lewat QR atau tautan) |
| Layar proyektor | `/display?room=KODE` |

## Alur

1. Admin membuat room, mengisi modal, peserta, 5/7/10 perusahaan, serta harga dan berita 10 ronde. "Isi contoh otomatis" membuat skenario acak; "Tempel dari Excel" menerima kolom kode, ronde, harga, berita.
2. **Buka room**. Bagikan QR dan PIN masing-masing peserta (bisa dicetak sebagai kartu).
3. **Mulai permainan** membuka ronde 1. **Next Round** memperbarui harga dan membuka pasar. **Tutup pasar** menghentikan jual beli sementara; transfer tetap bisa.
4. Pada ronde 10, **Akhiri permainan** menghentikan semua transaksi dan menampilkan pemenang.

Untuk gladi bersih, pakai **Duplikat** di daftar room: skenario sama, transaksi kosong, PIN baru.

## Pengaturan server (environment variable, opsional)

| Nama | Fungsi |
|---|---|
| `ADMIN_PASSWORD` | Password admin. Bila kosong, dibuat acak dan tersimpan di `data/_auth.json` |
| `PORT` | Port, bawaan 3000 |
| `PUBLIC_URL` | Alamat untuk QR bila memakai domain, misalnya `https://game.contoh.com` |
| `DATA_DIR` | Folder penyimpanan, bawaan `data/` |
| `TRUST_PROXY` | Isi `1` bila berada di belakang reverse proxy/hosting |

Bila di-hosting, jalankan **satu instance saja** dengan disk permanen untuk `DATA_DIR`, karena data disimpan sebagai file.

Daftar perusahaan ada di `catalog.js`. Uji otomatis: `npm test`.
