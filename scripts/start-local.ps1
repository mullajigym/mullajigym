$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
$mysqlExecutable = Join-Path $projectRoot '.local\mysql\mysql-8.4.13.1-winx64\bin\mysqld.exe'
if (-not (Test-Path -LiteralPath '.env')) { throw 'Local configuration is missing. See README.md for setup.' }
$listening = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 3308 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
    if (-not (Test-Path -LiteralPath $mysqlExecutable)) { throw 'The portable local MySQL runtime is missing.' }
    $mysqlBase = Split-Path -Parent (Split-Path -Parent $mysqlExecutable)
    $mysqlData = Join-Path $projectRoot '.local\mysql-data'
    $mysqlArguments = @('--no-defaults', "--basedir=`"$mysqlBase`"", "--datadir=`"$mysqlData`"", '--bind-address=127.0.0.1', '--port=3308', '--mysqlx=OFF', '--console')
    $mysqlProcess = Start-Process -FilePath $mysqlExecutable -ArgumentList $mysqlArguments -WindowStyle Hidden -RedirectStandardOutput '.local\mysql-stdout.log' -RedirectStandardError '.local\mysql-stderr.log' -PassThru
    $mysqlProcess.Id | Set-Content -LiteralPath '.local\mysql.pid'
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if (Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort 3308 -State Listen -ErrorAction SilentlyContinue) { break }
        Start-Sleep -Milliseconds 500
    }
}
node scripts/start.mjs production
