@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Mural Quest 本機編輯器
echo.
echo   正在啟動 Mural Quest 本機伺服器，瀏覽器會自動打開編輯器。
echo   編輯器按「開啟資料夾」選：%~dp0projects\boai
echo   用完把這個視窗關掉即可。
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\local-server.ps1" -Open editor.html
pause
