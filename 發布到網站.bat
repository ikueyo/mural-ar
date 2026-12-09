@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 發布到網站
where git >nul 2>nul
if errorlevel 1 (
  echo 找不到 git。請安裝 Git for Windows（https://git-scm.com），或用 GitHub Desktop 開啟這個資料夾來發布。
  pause
  exit /b 1
)
echo.
echo   這次要發布的變更：
git status --short
echo.
set /p ok=確定發布到網站嗎？(Y/N) 
if /i not "%ok%"=="Y" exit /b 0
git add -A
git commit -m "更新教材內容 %date% %time%"
git pull --rebase
git push
echo.
echo   完成！約 1～2 分鐘後網站會更新：https://ikueyo.github.io/mural-ar/
pause
