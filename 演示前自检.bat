@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem ============================================================
rem  Pre-demo check for the public Render backend.
rem  Double-click before a demo. It answers two questions:
rem    1. is the instance awake?  -> uptime must be >= 60s
rem    2. is it the right build?  -> commit == last backend change
rem  Details: DEMO.md section 0 / README.md warm-up section
rem
rem  v2 (fixed after a real run on Windows):
rem    - a cold Render instance answers HTTP 502/503/504 with an HTML page,
rem      not JSON, so the health call is retried for up to ~70s instead of
rem      being reported as "uptime 0".
rem    - git output goes through a temp file: a bare --pretty=... inside
rem      for /f loses its = and git fails with "bad revision", which used
rem      to silently disable the version check and could print a false PASS.
rem ============================================================

set "BASE=https://nl2chart-api.onrender.com"
set "MIN_UPTIME=60"
set "TRIES=7"
set "TMPD=%TEMP%"
set "FH=%TMPD%\pre_demo_health.json"
set "FS=%TMPD%\pre_demo_status.json"
set "FH2=%TMPD%\pre_demo_health.txt"
set "FS2=%TMPD%\pre_demo_status.txt"
set "FC=%TMPD%\pre_demo_code.txt"
set "FG=%TMPD%\pre_demo_git.txt"
set "COMMIT="
set "UPTIME=0"
set "HSTATUS=unknown"
set "HTTPH=000"
set "HTTPC=000"
set "AVAILABLE=unknown"
set "MODEL=unknown"
set "EXPECT="
set "HV="
set "CV="

del "%FH%" "%FS%" "%FH2%" "%FS2%" "%FC%" "%FG%" 2>nul

echo ============================================================
echo   Pre-demo check - is the Render backend awake and current?
echo   Target : %BASE%
echo   Rules  : uptime ^>= %MIN_UPTIME%s  and  commit = last backend change
echo ============================================================
echo.
echo If you have not warmed it up yet:
echo   GitHub - Actions - "Keep Render backend awake" - Run workflow
echo   wait about 60s, then run this check again.
echo.

set /a TRY=0
:try_health
set /a TRY+=1
del "%FC%" 2>nul
curl -s --max-time 30 -o "%FH%" -w "%%{http_code}" "%BASE%/api/health" > "%FC%" 2>nul
set "HTTPH=000"
if exist "%FC%" set /p HTTPH=<"%FC%"
if "%HTTPH%"=="200" goto :parse_health
if !TRY! GEQ %TRIES% goto :health_giveup
echo [1/3] GET %BASE%/api/health
echo        HTTP !HTTPH! - instance is still booting, retry !TRY!/%TRIES% in 10s
timeout /t 10 /nobreak >nul
goto :try_health

:health_giveup
echo [1/3] GET %BASE%/api/health
echo        gave up after %TRIES% tries, last HTTP !HTTPH!
goto :step2

:parse_health
echo [1/3] GET %BASE%/api/health
echo        HTTP 200
powershell -NoProfile -Command "try { $j = Get-Content '%FH%' -Raw | ConvertFrom-Json; Set-Content '%FH2%' -Encoding ascii -Value ('{0} {1} {2}' -f $j.data.commit, $j.data.uptime, $j.data.status) } catch { Set-Content '%FH2%' -Encoding ascii -Value 'parse_error 0 unknown' }"
if exist "%FH2%" set /p HV=<"%FH2%"
if defined HV for /f "tokens=1,2,3" %%a in ("%HV%") do (
    set "COMMIT=%%a"
    set "UPTIME=%%b"
    set "HSTATUS=%%c"
)
echo        status : %HSTATUS%
echo        commit : %COMMIT%
echo        uptime : %UPTIME% s

:step2
echo.
echo [2/3] GET %BASE%/api/chat/status
del "%FC%" 2>nul
curl -s --max-time 30 -o "%FS%" -w "%%{http_code}" "%BASE%/api/chat/status" > "%FC%" 2>nul
set "HTTPC=000"
if exist "%FC%" set /p HTTPC=<"%FC%"
if not "%HTTPC%"=="200" goto :chat_skip
powershell -NoProfile -Command "try { $j = Get-Content '%FS%' -Raw | ConvertFrom-Json; Set-Content '%FS2%' -Encoding ascii -Value ('{0} {1}' -f $j.data.available, $j.data.model) } catch { Set-Content '%FS2%' -Encoding ascii -Value 'unknown none' }"
if exist "%FS2%" set /p CV=<"%FS2%"
if defined CV for /f "tokens=1,2" %%a in ("%CV%") do (
    set "AVAILABLE=%%a"
    set "MODEL=%%b"
)
echo        available : %AVAILABLE%
echo        model     : %MODEL%
goto :step3

:chat_skip
echo        HTTP !HTTPC! - still booting, availability not confirmed
set "AVAILABLE=unknown"

:step3
echo.
where git >nul 2>nul
if errorlevel 1 goto :no_git
del "%FG%" 2>nul
git log -1 --pretty=format:%%h -- server package.json package-lock.json .github/workflows/deploy-backend.yml > "%FG%" 2>nul
if exist "%FG%" set /p EXPECT=<"%FG%"
if defined EXPECT echo [3/3] expected commit from local git : %EXPECT%
if not defined EXPECT echo [3/3] cannot read local git history - version check skipped
goto :summary

:no_git
echo [3/3] git not found in PATH - version check skipped

:summary
echo.
echo ============================================================
echo   RESULT
echo ============================================================
if not "%HTTPH%"=="200" goto :res_offline
if not defined COMMIT goto :res_wait
if /i "%COMMIT%"=="parse_error" goto :res_wait
for /f "delims=0123456789" %%x in ("%UPTIME%") do set "UPTIME=0"
set /a UPTIME_NUM=0
set /a UPTIME_NUM=%UPTIME% 2>nul
if %UPTIME_NUM% LSS %MIN_UPTIME% goto :res_wait
set "COMMIT7=%COMMIT:~0,7%"
if defined EXPECT if /i not "%COMMIT7%"=="%EXPECT%" goto :res_version
if /i "%AVAILABLE%"=="unknown" goto :res_chat_unknown
if /i not "%AVAILABLE%"=="true" goto :res_chat
goto :res_pass

:res_pass
echo   [PASS] awake and current
echo          commit  = %COMMIT7%  ^(matches last backend change^)
echo          uptime  = %UPTIME% s
echo          chat    = %AVAILABLE% / %MODEL%
echo          You are good to start the demo.
goto :done

:res_offline
echo   [WAIT] the backend did not answer JSON yet
echo          last HTTP = !HTTPH!  ^(a cold Render instance answers 502/503
echo          with an HTML page for the first 30-60s^)
echo          1. GitHub - Actions - Keep Render backend awake - Run workflow
echo          2. wait 30s, then run this script again
goto :done

:res_wait
echo   [WAIT] the instance is not warm yet
echo          uptime = %UPTIME% s  ^(cold start of a Render free instance: 30-60s^)
echo          1. GitHub - Actions - Keep Render backend awake - Run workflow
echo          2. wait 60s, then run this script again
echo          3. start the demo only when uptime ^>= %MIN_UPTIME% s
goto :done

:res_version
echo   [CHECK] online commit %COMMIT7% is not the last backend change %EXPECT%
echo           Docs-only commits do not rebuild the backend, so a mismatch
echo           means the last backend change is not deployed yet.
echo           Look at GitHub Actions "Deploy Backend to Render" and the
echo           Render Events page.
goto :done

:res_chat
echo   [WARN] backend is warm but chat is not available ^(available=%AVAILABLE%^)
echo          Check DEEPSEEK_API_KEY on Render and GET /api/chat/status.
goto :done

:res_chat_unknown
echo   [WARN] backend is warm and the version matches, but /api/chat/status
echo          did not answer ^(HTTP !HTTPC!^). Check the Render service once.
goto :done

:done
echo.
echo Done. Press any key to close.
pause >nul
