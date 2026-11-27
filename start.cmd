@echo off
rem Starts CampusConnect: Docker (Postgres + Redis), backend (:4000) and frontend (:3000).
rem Just double-click it. Each server runs in its own window; closing a window stops that server.
setlocal
cd /d "%~dp0"

echo [1/4] Starting PostgreSQL and Redis ...
docker compose up -d
if errorlevel 1 (
  echo.
  echo Docker is not running. Please start Docker Desktop and run this script again.
  pause
  exit /b 1
)

echo Waiting for PostgreSQL ...
:waitdb
docker compose exec -T postgres pg_isready -U campus -q >nul 2>&1
if errorlevel 1 (
  ping -n 2 127.0.0.1 >nul
  goto waitdb
)

echo [2/4] Checking configuration and installing dependencies ...
set FIRST_RUN=0
if not exist backend\.env (
  set FIRST_RUN=1
  node -e "const fs=require('fs');fs.writeFileSync('backend/.env',fs.readFileSync('backend/.env.example','utf8').replace('change-me-to-a-long-random-string',require('crypto').randomBytes(32).toString('hex')))"
)
if not exist frontend\.env.local copy frontend\.env.example frontend\.env.local >nul
if not exist backend\node_modules (
  pushd backend
  call npm install
  popd
)
if not exist frontend\node_modules (
  pushd frontend
  call npm install
  popd
)

echo [3/4] Updating the database schema ...
pushd backend
call npx prisma db push
if errorlevel 1 (
  popd
  echo The database schema could not be updated.
  pause
  exit /b 1
)
if "%FIRST_RUN%"=="1" call npx prisma db seed
popd

echo [4/4] Starting the servers ...
netstat -ano | findstr /r /c:":4000 .*LISTENING" >nul
if errorlevel 1 (
  start "CampusConnect Backend" cmd /k "cd /d "%~dp0backend" && npm run dev"
) else (
  echo Backend is already running on port 4000.
)
netstat -ano | findstr /r /c:":3000 .*LISTENING" >nul
if errorlevel 1 (
  start "CampusConnect Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"
) else (
  echo Frontend is already running on port 3000.
)

echo.
echo Done: frontend http://localhost:3000  ^|  API http://localhost:4000
echo Reset the demo data: cd backend ^&^& npx prisma db seed
start "" http://localhost:3000
