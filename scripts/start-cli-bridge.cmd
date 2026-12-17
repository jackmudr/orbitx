@echo off
chcp 65001 >nul
title OrbitX Antigravity CLI Bridge
echo Starting OrbitX Antigravity CLI Local Bridge...
node "%~dp0..\bridge-server\orbitx-cli-bridge.mjs" %*
if errorlevel 1 (
  echo.
  echo Bridge exited with an error. Make sure Node.js and agy CLI are installed and on PATH.
  pause
)
