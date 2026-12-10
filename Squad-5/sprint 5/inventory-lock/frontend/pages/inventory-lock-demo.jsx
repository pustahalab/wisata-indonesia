<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Demo Inventory Locking 15 Menit (Redlock) - NusantaraGo</title>
  <script src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #f5f5f5; color: #1a1a1a; }
    .container { max-width: 960px; margin: 0 auto; padding: 24px; }
    .card { background: #fff; border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); margin-bottom: 16px; }
    .btn { background: #1a1a1a; color: #fff; border: none; padding: 8px 14px; border-radius: 4px; cursor: pointer; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel">
    const { useState } = React;
    const API_BASE = "http://localhost:3003/api/v1/inventory";

    function InventoryLockDemo() {
      const [statusMsg, setStatusMsg] = useState("Siap melakukan simulasi Redlock 15 menit");

      // TODO (George):
      // 1. Ambil daftar stok & lock aktif dari GET http://localhost:3003/api/v1/inventory
      // 2. Buat tombol simulasi "Pesan sebagai Wisatawan A" & "Pesan sebagai Wisatawan B" (berebut stok terakhir)
      // 3. Tampilkan countdown timer 15 menit (900 detik) saat item sedang terkunci
      // 4. Sediakan tombol "Konfirmasi Bayar" (POST /confirm) dan "Batalkan" (POST /release)

      return (
        <div className="container">
          <div className="card">
            <h1>Simulasi Inventory Locking 15 Menit (Issue #30)</h1>
            <p>{statusMsg}</p>
            <p>Endpoint backend: <code>{API_BASE}</code></p>
          </div>
        </div>
      );
    }

    ReactDOM.createRoot(document.getElementById("root")).render(<InventoryLockDemo />);
  </script>
</body>
</html>
