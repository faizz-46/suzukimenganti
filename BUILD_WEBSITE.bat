@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto setup
node -e "if (process.versions.node.split('.')[0] !== '24') process.exit(1)"
if errorlevel 1 goto setup
if not exist "node_modules\astro\bin\astro.mjs" goto setup
set "CMS_MODE="
set "SITE_ORIGIN="
set "SITE_BASE="
set "SITE_STAGE="
set "SITE_OUTPUT="
if "%~1"=="" goto build
if /i "%~1"=="launch" goto launch
echo Gunakan BUILD_WEBSITE.bat untuk pratinjau atau BUILD_WEBSITE.bat launch untuk build publik yang telah disetujui.
exit /b 1

:launch
set "SITE_STAGE=launch"
set "SITE_OUTPUT=./dist-launch"
goto build

:build
call npm run build
if errorlevel 1 (
  echo Build gagal. Periksa bidang yang disebutkan dalam pesan di atas.
  exit /b 1
)
if defined SITE_STAGE (echo Build siap diperiksa di folder dist-launch.) else (echo Build pratinjau siap di folder dist.)
echo Tidak ada berkas yang diunggah.
exit /b 0

:setup
echo Pasang Node.js 24 LTS lalu jalankan SETUP_CMS.bat terlebih dahulu.
exit /b 1
