# Verificacion Docker - ShipNow (pre-entrega Modulo 8, actualizado para la entrega final)
# Uso, desde la raiz del proyecto:
#   powershell -ExecutionPolicy Bypass -File .\docs\evidencias\modulo8\verificar-docker.ps1
# Requiere Docker Desktop en ejecucion. No muestra ni guarda secretos.
# Deja los contenedores levantados al terminar (para apagarlos: docker compose down).

$ErrorActionPreference = "Continue"
# Leer la salida de docker como UTF-8 (evita caracteres rotos en PowerShell 5.1)
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$root = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
Set-Location $root
$out = Join-Path $PSScriptRoot "resultado-verificacion.txt"
"" | Out-File -FilePath $out -Encoding utf8

function Log([string]$text) {
    Write-Host $text
    Add-Content -Path $out -Value $text -Encoding utf8
}
function Section([string]$title) {
    Log ""
    Log ("=" * 70)
    Log $title
    Log ("=" * 70)
}
function Run([string]$label, [scriptblock]$block) {
    Log ""
    Log ("> " + $label)
    # docker escribe su progreso en stderr; se convierte a texto plano para no mostrarlo como error de PowerShell
    $result = & $block 2>&1 | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.ToString() } else { $_ } } | Out-String
    Log $result.TrimEnd()
}
function StatusOf([string]$url) {
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 15
        return [int]$r.StatusCode
    } catch {
        if ($_.Exception.Response) { return [int]$_.Exception.Response.StatusCode }
        return "sin respuesta"
    }
}
function WaitHealthy {
    for ($i = 0; $i -lt 30; $i++) {
        $id = docker compose ps -q api
        if ($id) {
            $state = docker inspect -f "{{.State.Health.Status}}" $id 2>$null
            if ($state -eq "healthy") { return "healthy" }
        }
        Start-Sleep -Seconds 3
    }
    return "no llego a healthy en 90s"
}

Section "VERIFICACION DOCKER - SHIPNOW - PRE-ENTREGA MODULO 8"
Log ("Fecha: " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Log ("Equipo: Windows / PowerShell " + $PSVersionTable.PSVersion.ToString())

if (-not $env:JWT_SECRET) {
    $env:JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
    Log "JWT_SECRET: no estaba definido; se genero uno aleatorio solo para esta ejecucion (no se muestra)."
} else {
    Log "JWT_SECRET: definido en el entorno de la sesion (no se muestra)."
}
Log ("Longitud de JWT_SECRET: " + $env:JWT_SECRET.Length + " caracteres")

Section "1. Versiones"
Run "docker version --format" { docker version --format "Cliente {{.Client.Version}} / Motor {{.Server.Version}} ({{.Server.Os}}/{{.Server.Arch}})" }
Run "docker compose version" { docker compose version }

Section "2. Construccion de la imagen"
Run "docker compose build api" { docker compose build api 2>&1 | Select-Object -Last 5 }
Run "docker image ls shipnow-api" { docker image ls shipnow-api }

Section "3. Levantar contenedores y esperar health"
Run "docker compose up -d" { docker compose up -d }
Log ""
Log ("Estado de salud de api: " + (WaitHealthy))
Run "docker compose ps" { docker compose ps }

Section "4. Endpoints desde el equipo (http://localhost:3000)"
Run "GET /api/health" { Invoke-RestMethod http://localhost:3000/api/health | ConvertTo-Json }
Run "GET /api/products?page=1&limit=5" { Invoke-RestMethod "http://localhost:3000/api/products?page=1&limit=5" | ConvertTo-Json -Depth 5 }
Log ""
Log ("GET /api/products?limit=101 (debe ser 400): " + (StatusOf "http://localhost:3000/api/products?limit=101"))
Log ("GET /api/docs/ (Swagger UI, debe ser 200): " + (StatusOf "http://localhost:3000/api/docs/"))
Run "GET /api/docs/openapi.json (resumen)" {
    $spec = Invoke-RestMethod http://localhost:3000/api/docs/openapi.json
    "openapi: " + $spec.openapi
    "titulo: " + $spec.info.title + " - version " + $spec.info.version
    "cantidad de rutas documentadas: " + @($spec.paths.PSObject.Properties).Count
}

Section "5. Criterio de endpoints internos en produccion"
Log ("GET /api/mocks/users (bloqueado en produccion): " + (StatusOf "http://localhost:3000/api/mocks/users"))
Log ("GET /api/loggerTest (bloqueado en produccion o requiere ADMIN): " + (StatusOf "http://localhost:3000/api/loggerTest"))
Log ("GET /api/docs/ (Swagger se mantiene habilitado): " + (StatusOf "http://localhost:3000/api/docs/"))

Section "6. Contenido de la imagen (sin archivos sensibles)"
Run "ls -a /app" { docker compose exec -T api sh -c "ls -a /app" }
Run "chequeo de archivos que no deben estar" {
    docker compose exec -T api sh -c 'for f in .env .git tests coverage README.md docker-compose.yml Dockerfile postman_collection.json; do if [ -e /app/$f ]; then echo PRESENTE-revisar: $f; else echo ausente-ok: $f; fi; done'
}
Run "usuario del proceso" { docker compose exec -T api sh -c "id -un" }

Section "7. Apagado ordenado (SIGTERM)"
Run "docker compose stop api" { docker compose stop api }
$apiId = docker compose ps -a -q api
Log ("Codigo de salida del contenedor api: " + (docker inspect -f "{{.State.ExitCode}}" $apiId))
Run "docker compose up -d (para leer los logs del volumen)" { docker compose up -d }
Log ("Estado de salud de api: " + (WaitHealthy))
Run "eventos de apagado en /app/logs/combined.log (en produccion no hay consola)" { docker compose exec -T api sh -c "grep -E 'shutdown_|http_closed|database_disconnected' /app/logs/combined.log | tail -n 4" }

Section "8. Persistencia de uploads al recrear el contenedor"
Run "docker compose up -d" { docker compose up -d }
Log ("Estado de salud de api: " + (WaitHealthy))
Run "crear archivo de prueba en el volumen de uploads" { docker compose exec -T api sh -c "echo prueba-persistencia > /app/uploads/prueba-persistencia.txt && echo creado" }
Run "docker compose down (sin -v: conserva volumenes)" { docker compose down }
Run "docker volume ls (volumenes conservados)" { docker volume ls --filter name=shipnow }
Run "docker compose up -d" { docker compose up -d }
Log ("Estado de salud de api: " + (WaitHealthy))
Run "leer el archivo despues de recrear el contenedor" { docker compose exec -T api sh -c "cat /app/uploads/prueba-persistencia.txt" }
Run "borrar el archivo de prueba" { docker compose exec -T api sh -c "rm /app/uploads/prueba-persistencia.txt && echo borrado" }

Section "9. Estado final"
Run "docker compose ps" { docker compose ps }
Log ""
Log "Fin de la verificacion. Los contenedores quedan levantados; para apagarlos: docker compose down"
Log ("Resultado guardado en: " + $out)
