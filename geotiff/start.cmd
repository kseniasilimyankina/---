@echo off
setlocal
if not exist "%~dp0index.html" (
  echo Extract the entire ZIP first. Run start.cmd from the folder containing index.html.
  pause
  exit /b 1
)
cd /d "%~dp0" || exit /b 1
echo Open http://localhost:8765/ in your browser.
where py >nul 2>nul
if errorlevel 1 (
  python -m http.server 8765 --bind 127.0.0.1
) else (
  py -3 -m http.server 8765 --bind 127.0.0.1
)
pause
