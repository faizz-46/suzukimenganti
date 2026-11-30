@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto setup
node -e "if (process.versions.node.split('.')[0] !== '24') process.exit(1)"
if errorlevel 1 goto setup
if not exist "node_modules\astro\bin\astro.mjs" goto setup
if not exist "node_modules\@keystatic\astro\package.json" goto setup
start "" "http://127.0.0.1:4321/keystatic/"
echo Jika halaman belum terbuka, muat ulang setelah server siap.
call npm run cms
if errorlevel 1 (
  echo CMS gagal berjalan. Periksa apakah port 4321 sedang digunakan.
  pause
  exit /b 1
)
exit /b 0

:setup
echo Pasang Node.js 24 LTS lalu jalankan SETUP_CMS.bat terlebih dahulu.
pause
exit /b 1
