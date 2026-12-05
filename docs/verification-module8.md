# Verificación — Pre-entrega Módulo 8: Performance, escalabilidad y Docker

Evidencia de la ejecución real de ShipNow en Docker, realizada el **28/11/2026** en Windows 11 con Docker Desktop (motor 29.9.3, Compose v5.7.1).

- Salida completa de la verificación: [`evidencias/modulo8/resultado-verificacion.txt`](evidencias/modulo8/resultado-verificacion.txt)
- Script que la genera (reproducible): [`evidencias/modulo8/verificar-docker.ps1`](evidencias/modulo8/verificar-docker.ps1)

```powershell
# Desde la raíz del proyecto, con Docker Desktop en ejecución:
powershell -ExecutionPolicy Bypass -File .\docs\evidencias\modulo8\verificar-docker.ps1
```

El script no muestra ni guarda el `JWT_SECRET` y no borra volúmenes (no usa `docker compose down -v`).

> **Actualización de la entrega final:** desde la entrega final Winston escribe `combined.log` (antes `application.log`) y en producción no usa la consola, así que los eventos de apagado se leen del archivo de logs del volumen y no con `docker compose logs`. La imagen pasó a un Dockerfile multi-stage. El script de verificación ya contempla ambos cambios; la salida original del módulo 8 se conserva más abajo como registro histórico.

### Comprobación equivalente en Bash (Linux / macOS / Git Bash / WSL)

El script de verificación está escrito para PowerShell. En Bash se pueden repetir las mismas comprobaciones a mano:

```sh
export JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
docker compose build api && docker compose up -d
docker compose ps                                                   # api y mongodb en (healthy)
curl -s http://localhost:3000/api/health                            # 200, environment: production
curl -s "http://localhost:3000/api/products?page=1&limit=5"         # 200
curl -s -o /dev/null -w "%{http_code}\n" "http://localhost:3000/api/products?limit=101"   # 400
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/docs/                  # 200
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/mocks/users            # 403
docker compose exec -T api sh -c 'ls -a /app; [ -e /app/.env ] && echo "HAY .env" || echo "sin .env"'
docker compose stop api                                                                   # SIGTERM: apagado ordenado
docker inspect -f '{{.State.ExitCode}}' "$(docker compose ps -a -q api)"                  # 0
docker compose up -d
docker compose exec -T api sh -c 'grep -E "shutdown_|http_closed|database_disconnected" /app/logs/combined.log | tail -n 4'
docker compose exec -T api sh -c 'echo prueba > /app/uploads/prueba-persistencia.txt'
docker compose down && docker compose up -d                          # sin -v: conserva volúmenes
docker compose exec -T api sh -c 'cat /app/uploads/prueba-persistencia.txt && rm /app/uploads/prueba-persistencia.txt'
```

## Resumen de resultados

| Comprobación | Resultado |
|---|---|
| Construcción de la imagen (`docker compose build`) | ✅ `shipnow-api` construida (451 MB) |
| Contenedores `api` y `mongodb` | ✅ ambos `healthy` |
| `GET /api/health` | ✅ 200 — `status: ok`, `environment: production`, `uptime`, `timestamp`; sin datos sensibles |
| `GET /api/products?page=1&limit=5` | ✅ 200 — `status: success` (base nueva, sin productos) |
| `GET /api/products?limit=101` | ✅ 400 — límite máximo de paginación respetado |
| `GET /api/docs/` (Swagger UI) | ✅ 200 |
| `GET /api/docs/openapi.json` | ✅ OpenAPI 3.0.3, 23 rutas documentadas |
| `GET /api/mocks/users` en producción | ✅ 403 — bloqueado |
| `GET /api/loggerTest` en producción | ✅ 401 sin sesión (además, el servicio rechaza la ruta en producción aun con sesión ADMIN, según `src/services/logger.service.js`) |
| Contenido de la imagen | ✅ solo `logs`, `node_modules`, `package*.json`, `scripts`, `src`, `uploads`; sin `.env`, `.git`, `tests`, `coverage`, README, Dockerfile ni colección Postman |
| Usuario del proceso | ✅ `node` (no root) |
| Apagado con SIGTERM (`docker compose stop api`) | ✅ código de salida 0; logs: `shutdown_started` → `http_closed` → `database_disconnected` → `shutdown_completed` |
| Persistencia al recrear contenedores (`down` sin `-v` + `up -d`) | ✅ volúmenes conservados y archivo de prueba en `uploads` recuperado; luego eliminado |

## Corrección detectada durante la prueba real

En la primera ejecución, el mensaje final del apagado se registraba **después** de cerrar los transportes de Winston, por lo que se perdía y aparecía el aviso `[winston] Attempt to write logs with no transports`. Se corrigió en `src/utils/shutdown.js` (el resultado se registra antes de finalizar el logger y no se informa éxito si hubo un fallo de cierre) y se agregó una prueba en `tests/module8/performance_docker.test.js` que verifica que no se escriban registros después de cerrar el logger. La segunda ejecución del script confirma la corrección.

## Capturas

### Docker instalado

![docker version y docker compose version](evidencias/modulo8/01-docker-version.png)

### Construcción de la imagen y contenedores healthy

![docker compose build, up -d y ps con ambos contenedores healthy](evidencias/modulo8/02-build-up-ps-healthy.png)

### Health check, endpoint principal y contenido de la imagen

![GET /api/health, GET /api/products y listado de /app sin .env](evidencias/modulo8/03-health-products-imagen.png)

### Persistencia del volumen de uploads

![archivo creado, docker compose down, up -d y archivo recuperado](evidencias/modulo8/04-persistencia-volumen.png)
