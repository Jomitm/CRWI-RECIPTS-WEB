@echo off
setlocal

cd /d "%~dp0"

echo ========================================
echo   Setup + Push to CRWI-RECIPTS-WEB
echo ========================================

where git >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Git is not installed or not in PATH.
  pause
  exit /b 1
)

git rev-parse --is-inside-work-tree >nul 2>&1
if errorlevel 1 (
  echo [INFO] Initializing git repository...
  git init
  if errorlevel 1 (
    echo [ERROR] git init failed.
    pause
    exit /b 1
  )
)

echo [1/5] Configure remote origin...
git remote add origin https://github.com/Jomitm/CRWI-RECIPTS-WEB.git >nul 2>&1
if errorlevel 1 (
  git remote set-url origin https://github.com/Jomitm/CRWI-RECIPTS-WEB.git
  if errorlevel 1 (
    echo [ERROR] Could not set remote origin.
    pause
    exit /b 1
  )
)

echo [2/5] Set branch main...
git branch -M main
if errorlevel 1 (
  echo [ERROR] Could not set branch to main.
  pause
  exit /b 1
)

echo [3/5] Stage files...
git add -A
if errorlevel 1 (
  echo [ERROR] git add failed.
  pause
  exit /b 1
)

echo [4/5] Commit (if needed)...
set "MSG=%~1"
if "%MSG%"=="" set "MSG=Project update"
git commit -m "%MSG%" >nul 2>&1

echo [5/5] Push to GitHub...
git config --global credential.helper manager-core >nul 2>&1
git push -u origin main
if errorlevel 1 (
  echo [ERROR] Push failed. Please complete GitHub sign-in and run again.
  pause
  exit /b 1
)

echo.
echo [SUCCESS] Pushed to GitHub: https://github.com/Jomitm/CRWI-RECIPTS-WEB
pause
exit /b 0
