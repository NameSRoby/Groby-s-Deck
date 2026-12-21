@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
set "tool=runtime\source-setup\bootstrap-%RANDOM%-%RANDOM%.exe"
if not exist "runtime\source-setup" mkdir "runtime\source-setup"
"%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" "/out:%tool%" @scripts\windows-tools.rsp
if errorlevel 1 goto failed
"%tool%" setup %*
set "status=%errorlevel%"
del /q "%tool%" >nul 2>nul
if not "%status%"=="0" goto failed
popd
exit /b 0
:failed
echo Setup failed. Read the message above, then try again.
if "%~1"=="" pause
popd
exit /b 1
