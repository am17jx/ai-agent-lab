@echo off
rem Double-click to run Agent Lab. The first run installs and builds, so it takes longer.
title Agent Lab
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
node start.js %*
if errorlevel 1 pause
