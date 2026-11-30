@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto node_error
node -e "if (process.versions.node.split('.')[0] !== '24') process.exit(1)"
if errorlevel 1 goto node_error
where npm >nul 2>nul
if errorlevel 1 goto node_error
if not exist "package-lock.json" (
  echo package-lock.json tidak ditemukan. Ekstrak semua isi ZIP dahulu.
  exit /b 1
)
set "ASTRO_TELEMETRY_DISABLED=1"
call npm ci --no-audit --no-fund
if errorlevel 1 (
  echo Instalasi gagal. Periksa koneksi internet dan pesan npm di atas.
  exit /b 1
)
echo Instalasi selesai. Jalankan START_CMS.bat.
exit /b 0

:node_error
echo Pasang Node.js 24 LTS beserta npm, lalu buka kembali terminal atau jalankan file ini kembali.
exit /b 1
