# ShipNow API

API REST de logística para gestionar **usuarios, catálogo, pedidos y envíos**, con seguimiento público por código, carga de documentos y comprobantes, documentación interactiva, tests funcionales y ejecución en Docker.

Proyecto integrador de **Backend III (Coderhouse)**. Este README es la guía de uso de la entrega final; el detalle técnico de cada pre-entrega está en [`docs/historial-modulos.md`](docs/historial-modulos.md).

## Índice

1. [Funcionalidades](#funcionalidades)
2. [Tecnologías](#tecnologías)
3. [Arquitectura](#arquitectura)
4. [Variables de entorno](#variables-de-entorno)
5. [Instalación y ejecución local](#instalación-y-ejecución-local)
6. [Ejecución con Docker](#ejecución-con-docker)
7. [Tests](#tests)
8. [Documentación Swagger](#documentación-swagger)
9. [Endpoints principales](#endpoints-principales)
10. [Manejo de errores](#manejo-de-errores)
11. [Logs](#logs)
12. [Carga de archivos (uploads)](#carga-de-archivos-uploads)
13. [Mocks](#mocks)
14. [Producción y endpoints internos](#producción-y-endpoints-internos)
15. [Qué no se sube al repositorio](#qué-no-se-sube-al-repositorio)

## Funcionalidades

- **Usuarios y sesiones:** registro, login y logout con JWT en cookie `HttpOnly`; roles `admin`, `user` y `driver`.
- **Pedidos:** el cliente crea pedidos desde el catálogo; el total se calcula en el servidor. Se pueden cancelar según rol y estado.
- **Envíos (entregas):** el ADMIN asigna un pedido pendiente a un repartidor; el envío recibe un código `TRK-...` y avanza `assigned → in_progress → completed` (o `failed`). El estado del pedido se actualiza en cada paso.
- **Tracking público:** `GET /api/deliveries/tracking/:trackingCode` informa el progreso del envío sin iniciar sesión y sin datos personales.
- **Archivos con Multer:** documentos y licencias asociados a usuarios y comprobantes asociados a envíos, con validación de tipo y tamaño y metadatos en MongoDB.
- **Mocks:** generación de datos simulados en memoria y carga controlada en la base (seed).
- **Observabilidad:** health check, logging con Winston y documentación Swagger en `/api/docs`.

## Tecnologías

| Área | Herramientas |
| --- | --- |
| Runtime y framework | Node.js 22/24, Express 5 (ES Modules) |
| Base de datos | MongoDB con Mongoose 9 |
| Autenticación | Passport (estrategias local y JWT), JSON Web Tokens en cookie `HttpOnly`, bcrypt |
| Archivos | Multer (almacenamiento privado, validación por MIME y firma binaria) |
| Logging | Winston con rotación por tamaño |
| Documentación | OpenAPI 3.0 + Swagger UI (`swagger-ui-express`) |
| Mocks | `@faker-js/faker` |
| Testing | Mocha, Chai y Supertest (suites funcionales) + `node:test` (suites de regresión) |
| Contenedores | Docker (Dockerfile multi-stage) y Docker Compose con MongoDB |

## Arquitectura

Arquitectura **por capas**: cada petición recorre `Router → Controller → Service → Repository → Model`.

| Capa | Responsabilidad |
| --- | --- |
| `routes/` | Define rutas, autenticación y permisos por rol. No accede a la base ni tiene lógica de negocio. |
| `controllers/` | Traduce HTTP: toma parámetros, llama al service, responde JSON y delega errores con `next(error)`. |
| `services/` | Reglas de negocio: validaciones, permisos sobre el recurso, transiciones de estado, cálculos. No conoce `req`/`res` ni Mongoose. |
| `repositories/` | Único punto de acceso a MongoDB: consultas, proyecciones, paginación y actualizaciones atómicas. |
| `models/` | Esquemas de Mongoose: `User`, `Product`, `Order`, `Delivery`. |

```text
src/
  app.js            # Express: middlewares globales, routers, 404 y manejador de errores
  server.js         # arranque: validación de entorno, storage, MongoDB, HTTP y apagado ordenado
  config/           # variables de entorno validadas, conexión, Passport y logger Winston
  constants/        # roles, estados, prioridades y diccionario de errores (ERROR_DICTIONARY)
  routes/  controllers/  services/  repositories/  models/
  middlewares/      # autenticación, roles, request logger, 404 y errores
  dto/              # respuestas seguras (sin contraseñas ni rutas absolutas)
  docs/             # especificación OpenAPI modular (paths y schemas)
  utils/            # validaciones, JWT, hashing, storage de archivos, generadores de mocks
scripts/seed-admin.js   # crea el primer ADMIN en desarrollo
tests/
  module6/  module7/  module8/  final/   # suites Mocha + Chai + Supertest
  docs.test.js  logistics.test.js  module4.test.js   # suites node:test
docs/               # historial por módulo y evidencia de verificación en Docker
```

**Modelo de dominio.** Un *pedido* (`Order`) pertenece a un cliente y contiene ítems del catálogo. Un *envío* (`Delivery`) asigna un pedido a un repartidor y tiene su código de seguimiento. El estado del envío se deriva siempre del pedido (`pending → assigned`, `in_transit → in_progress`, `delivered → completed`, `cancelled → failed`), así nunca quedan desincronizados.

## Variables de entorno

Toda la configuración se lee del entorno y se valida al iniciar en `src/config/env.config.js`. Si falta una variable obligatoria o tiene un valor inválido, **la API no arranca** e informa qué variable falla y por qué, sin mostrar su valor. La plantilla completa está en [`.env.example`](.env.example).

| Variable | Obligatoria | Descripción | Valor de ejemplo |
| --- | --- | --- | --- |
| `PORT` | Sí | Puerto HTTP (1–65535) | `3000` |
| `NODE_ENV` | Sí | `development`, `test` o `production` | `development` |
| `MONGODB_URI` | Sí | URI de MongoDB (`mongodb://` o `mongodb+srv://`) | `mongodb://127.0.0.1:27017/shipnow_dev` |
| `JWT_SECRET` | Sí | Secreto de firma de JWT. En producción: mínimo 16 caracteres y no trivial | valor aleatorio propio |
| `JWT_EXPIRES_IN` | Sí | Duración de la sesión | `1h` |
| `LOG_LEVEL` | No | `fatal`, `error`, `warning`, `info`, `http` o `debug`. Por defecto `debug` en desarrollo/test e `info` en producción | `info` |
| `LOG_DIR` | No | Carpeta de logs. Por defecto `logs/` | `./logs` |
| `LOG_MAX_SIZE` | No | Tamaño de rotación en bytes (1024–104857600) | `5242880` |
| `LOG_MAX_FILES` | No | Archivos conservados por log (2–30) | `5` |
| `UPLOAD_DIR` | No | Carpeta de archivos subidos. Por defecto `uploads/` | `./uploads` |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | No | Solo para `npm run seed:admin` | credenciales propias |

La API no consume servicios externos: su única dependencia es MongoDB.

Para generar un `JWT_SECRET` seguro:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Instalación y ejecución local

Requisitos: **Node.js 22 o 24** y **MongoDB** en ejecución (local o Atlas).

```sh
git clone https://github.com/lorbeafus/Backend3.git
cd Backend3
npm ci
```

Crear el archivo `.env` a partir de la plantilla y completar al menos `MONGODB_URI` y un `JWT_SECRET` propio:

```powershell
# PowerShell (Windows)
Copy-Item .env.example .env
```

```sh
# Bash (Linux / macOS / Git Bash / WSL)
cp .env.example .env
```

Iniciar la API:

```sh
npm run dev        # desarrollo, con recarga automática y logs en consola
npm start          # ejecución normal
```

Comprobar que responde: `http://localhost:3000/api/health` y `http://localhost:3000/api/docs/`.

**Usuario administrador (opcional).** Para probar rutas de ADMIN, completar `ADMIN_EMAIL` y `ADMIN_PASSWORD` en `.env` y ejecutar `npm run seed:admin` (solo en `development`/`test`; no imprime la contraseña ni modifica un admin existente).

**MongoDB local.** En Windows: `Get-Service MongoDB` / `Start-Service MongoDB` (PowerShell como administrador). En Linux: `sudo systemctl start mongod`. En macOS con Homebrew: `brew services start mongodb-community`.

## Ejecución con Docker

El proyecto incluye:

- **`Dockerfile` multi-stage:** una etapa instala solo las dependencias de producción y la imagen final copia `node_modules` ya resuelto, el código y `tini`. Corre con el usuario sin privilegios `node`, expone el puerto `3000` y trae `HEALTHCHECK` sobre `/api/health`.
- **`.dockerignore`:** excluye `.env`, `node_modules`, `.git`, logs, uploads, coverage, tests, documentación y archivos temporales.
- **`docker-compose.yml`:** levanta la API y **MongoDB 7**. MongoDB tiene healthcheck y la API **no inicia hasta que la base está lista** (`depends_on: condition: service_healthy`). Datos, uploads y logs se guardan en volúmenes nombrados.

### 1. Definir el secreto JWT

Compose exige `JWT_SECRET` desde el entorno o desde un archivo `.env` en la raíz; si falta, no arranca. El resto de las variables ya están definidas en `docker-compose.yml`.

```powershell
# PowerShell
$env:JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```sh
# Bash
export JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
```

### 2. Levantar los servicios

```sh
docker-compose up --build -d     # o, con Docker Compose v2: docker compose up --build -d
docker compose ps                # esperar a que api y mongodb figuren como (healthy)
```

Para construir solo la imagen o ejecutarla sin Compose (requiere un MongoDB accesible desde el contenedor):

```sh
docker build -t shipnow-api .
docker run --rm -p 3000:3000 --env-file .env -e NODE_ENV=production shipnow-api
```

### 3. Probar la API en el contenedor

| Prueba | PowerShell | Bash |
| --- | --- | --- |
| Health check | `Invoke-RestMethod http://localhost:3000/api/health` | `curl http://localhost:3000/api/health` |
| Endpoint principal | `Invoke-RestMethod "http://localhost:3000/api/products?page=1&limit=5"` | `curl "http://localhost:3000/api/products?page=1&limit=5"` |
| Swagger | `Start-Process http://localhost:3000/api/docs/` | `xdg-open http://localhost:3000/api/docs/` (macOS: `open`) |
| Logs de la API | `docker compose exec api tail -n 20 logs/combined.log` | igual |

### 4. Detener y reiniciar

```sh
docker compose restart api   # reinicia solo la API
docker compose down          # detiene y elimina los contenedores; CONSERVA los volúmenes (datos, uploads y logs)
docker compose up -d         # vuelve a levantar con los mismos datos
```

> ⚠️ `docker compose down -v` **borra los volúmenes** con la base de datos, los archivos subidos y los logs. No forma parte del uso habitual.

Dentro de Compose la API se conecta a `mongodb://mongodb:27017/shipnow_prod` por la red interna; el puerto de MongoDB no se publica en el equipo. Al detener el contenedor, `tini` entrega `SIGTERM` a Node.js y la API hace un apagado ordenado: deja de aceptar peticiones, termina las activas, cierra MongoDB y finaliza los logs.

La evidencia de una ejecución real (capturas, resultados y script reproducible) está en [`docs/verification-module8.md`](docs/verification-module8.md).

## Tests

Las suites funcionales usan **Mocha, Chai y Supertest** contra la aplicación Express real y una **base de datos de prueba independiente**: cada suite crea una base temporal con nombre único (`shipnow_test…_<uuid>`) en el MongoDB local y la elimina al terminar. No usan el `.env` personal ni la base de desarrollo. Requieren MongoDB local en `127.0.0.1:27017`.

```sh
npm ci --include=dev   # instala también Mocha, Chai y Supertest
npm test               # suites Mocha: módulos 6, 7, 8 y flujo final (217 pruebas)
npm run test:all       # npm test + suites node:test de Swagger, logística y logging (238 pruebas)
```

| Comando | Qué cubre | Pruebas |
| --- | --- | --- |
| `npm run test:module6` | Usuarios, sesiones, permisos, pedidos, envíos, transiciones de estado, mocks, Swagger, health y errores | 117 |
| `npm run test:module7` | Carga de archivos con Multer: tipos, tamaño, firma binaria, permisos, metadatos y limpieza | 59 |
| `npm run test:module8` | Paginación, límites de payload, `LOG_LEVEL`, consola solo en desarrollo, contrato Swagger, apagado ordenado, errores de arranque y políticas de producción | 35 |
| `npm run test:final` | **Flujo principal de un envío**: creación, tracking público, actualización de estado, comprobante, finalización y casos de error | 6 |
| `npm run test:docs` | Especificación OpenAPI y Swagger UI | 14 |
| `npm run test:logistics` | Reglas de pedidos y envíos | 3 |
| `npm run test:module4` | Logger, niveles, rotación y regresión de errores | 4 |

Los mismos comandos funcionan en PowerShell y en Bash. Si aparece «mocha no se reconoce», falta instalar las devDependencies con `npm ci --include=dev`.

## Documentación Swagger

- **Swagger UI:** `http://localhost:3000/api/docs/`
- **Especificación OpenAPI 3.0 (JSON):** `http://localhost:3000/api/docs/openapi.json`

Documenta todos los endpoints reales, agrupados por tags (Health, Sessions, Users, Products, Orders, Deliveries, Mocks, Logger), con parámetros, cuerpos de entrada, respuestas exitosas y de error. Schemas principales: **`Delivery`** (envío), **`DeliveryTracking`**, **`User`**, **`Order`**, **`Product`**, **`ErrorResponse`** y **`SuccessResponse`**, además de los schemas de documentos y comprobantes.

Para probar rutas protegidas desde Swagger: ejecutar `POST /api/sessions/login` con *Try it out*; el navegador guarda la cookie `currentUser` y la envía en las siguientes peticiones.

## Endpoints principales

Todas las respuestas son JSON. Éxito: `{ "status": "success", "payload": ... }`. Error: ver [Manejo de errores](#manejo-de-errores).

| Método | Ruta | Acceso | Descripción |
| --- | --- | --- | --- |
| GET | `/api/health` | Público | Estado de la API, entorno, uptime y timestamp |
| POST | `/api/sessions/register` | Público | Registro de cliente |
| POST | `/api/sessions/login` | Público | Inicio de sesión (cookie `currentUser`) |
| GET | `/api/sessions/current` | Sesión | Usuario autenticado |
| POST | `/api/sessions/logout` | Público | Cierre de sesión |
| GET | `/api/users` · `/api/users/:id` | ADMIN | Listado paginado y detalle de usuarios |
| POST | `/api/users/:uid/documents` | Dueño o ADMIN | Subir documento o licencia (`multipart/form-data`, campo `document`) |
| GET | `/api/products` · `/api/products/:id` | Público | Catálogo con filtros y paginación |
| POST · PUT · DELETE | `/api/products` · `/api/products/:id` | ADMIN | Alta, modificación y baja de productos |
| GET · POST | `/api/orders` | Sesión | Listar pedidos visibles / crear pedido |
| GET | `/api/orders/:id` | Sesión | Detalle de un pedido |
| PATCH | `/api/orders/:id/status` | Dueño o ADMIN | Cancelar un pedido |
| GET | `/api/deliveries` | Sesión | Listar envíos visibles según rol |
| POST | `/api/deliveries` | ADMIN | Crear un envío (asignar pedido a repartidor) |
| GET | `/api/deliveries/:id` | Sesión | Detalle de un envío |
| PATCH | `/api/deliveries/:id/status` | Repartidor asignado o ADMIN | Actualizar el estado del envío |
| POST | `/api/deliveries/:id/proof` | Repartidor asignado o ADMIN | Subir comprobante de entrega (campo `proof`) |
| GET | `/api/deliveries/tracking/:trackingCode` | Público | Tracking del envío por código, sin datos personales |
| GET | `/api/mocks/users` · `drivers` · `orders` · `deliveries` | Público (no en producción) | Datos simulados en memoria (`?qty=1..100`) |
| POST | `/api/mocks/seed` | ADMIN (no en producción) | Carga controlada de datos simulados (`?qty=1..50`) |
| GET | `/api/loggerTest` | ADMIN (no en producción) | Emite un log de cada nivel |

**Ciclo de vida de un envío:** el pedido nace `pending`; al crearse el envío queda `assigned`; el repartidor lo pasa a `in_progress` (pedido `in_transit`) y luego a `completed` (pedido `delivered`) o `failed` (pedido `cancelled`). Los saltos no permitidos responden `409` y los estados inexistentes `400`. La baja de un envío es lógica, mediante el estado `failed` o la cancelación del pedido: no se borran registros logísticos. El detalle de cada endpoint está en Swagger.

## Manejo de errores

Un middleware global (`src/middlewares/error.middleware.js`) captura cualquier error y responde siempre con la misma estructura y el status code correspondiente:

```json
{
  "status": "error",
  "statusCode": 404,
  "message": "No existe un envío con ese código de seguimiento",
  "error": { "code": "DELIVERY_NOT_FOUND", "message": "No existe un envío con ese código de seguimiento", "details": {} }
}
```

Los errores del dominio se lanzan con `AppError` y el diccionario `ERROR_DICTIONARY` (`src/constants/errors.constants.js`):

| Caso | Código | Status |
| --- | --- | --- |
| Recurso no encontrado | `USER_NOT_FOUND`, `PRODUCT_NOT_FOUND`, `ORDER_NOT_FOUND`, `DELIVERY_NOT_FOUND`, `ROUTE_NOT_FOUND` | 404 |
| Datos inválidos | `INVALID_INPUT_DATA`, `INVALID_ID`, `INVALID_JSON_BODY` | 400 |
| Estado inválido | `INVALID_DOMAIN_STATE` (400) y `DOMAIN_CONFLICT` para transiciones no permitidas (409) | 400 / 409 |
| Archivo requerido | `FILE_REQUIRED` | 400 |
| Tipo de archivo inválido | `INVALID_FILE_TYPE`, `INVALID_DOCUMENT_TYPE` | 400 |
| Archivo demasiado grande | `FILE_TOO_LARGE` | 400 |
| Cantidad inválida de mocks | `INVALID_MOCK_QUANTITY` | 400 |
| Sin sesión / sin permisos | `AUTHENTICATION_REQUIRED`, `TOKEN_INVALID_OR_EXPIRED` / `INSUFFICIENT_PERMISSIONS` | 401 / 403 |
| Cuerpo mayor a 1 MB | `INVALID_INPUT_DATA` | 413 |
| Error inesperado | `INTERNAL_SERVER_ERROR` (sin exponer la causa interna) | 500 |

## Logs

Logger centralizado con **Winston** (`src/config/logger.js`), con seis niveles: `fatal`, `error`, `warning`, `info`, `http` y `debug`.

| Destino | Contenido | Cuándo |
| --- | --- | --- |
| `logs/combined.log` | Actividad general hasta el nivel configurado | Siempre |
| `logs/error.log` | Solo `error` y `fatal` | Siempre |
| Consola | Mismo nivel que `combined.log` | **Solo con `NODE_ENV=development`** |

- **Nivel:** `LOG_LEVEL`, o por defecto `debug` en desarrollo/test e `info` en producción (en producción no se registran los `http` y `debug` de cada petición).
- **Eventos registrados:** peticiones HTTP, creación de pedidos y envíos, cambios de estado, cargas y rechazos de archivos, seed de mocks, errores, arranque y apagado.
- **Seguridad:** contraseñas, tokens, hashes, emails, cookies y URIs de MongoDB se redactan antes de escribirse.
- **Rotación:** por tamaño (`LOG_MAX_SIZE`) y cantidad de archivos (`LOG_MAX_FILES`).
- **Errores de arranque:** además del log, se informan por la salida de error con la etapa y el motivo, sin la URI ni credenciales. Ejemplo: `No se pudo iniciar ShipNow durante la etapa: conexión a MongoDB. Motivo: MongooseServerSelectionError: connect ECONNREFUSED 127.0.0.1:27017`.
- **En Docker:** los logs viven en el volumen `shipnow_logs_volume` (`/app/logs`). Para verlos: `docker compose exec api tail -n 20 logs/combined.log`.
- La carpeta `logs/` está en `.gitignore`: **los logs no se suben al repositorio**.

## Carga de archivos (uploads)

Implementada con **Multer** y un servicio de almacenamiento centralizado (`src/utils/storage.js`).

| Endpoint | Campo | Asociado a | Quién puede |
| --- | --- | --- | --- |
| `POST /api/users/:uid/documents` | `document` (+ texto `type`: `user_document` o `driver_license`) | Usuario (`documents`) | El propio usuario o ADMIN. Las licencias solo para repartidores |
| `POST /api/deliveries/:id/proof` | `proof` | Envío (`proofs`) | Repartidor asignado o ADMIN |

- **Tipos permitidos:** PDF, JPEG y PNG. Se valida la extensión, el MIME declarado **y la firma binaria del contenido**, así que un archivo con extensión falsa se rechaza (`INVALID_FILE_TYPE`).
- **Tamaño máximo:** 5 MiB por archivo (`FILE_TOO_LARGE`); un solo archivo por petición.
- **Metadatos en MongoDB:** nombre original, nombre en disco, ruta relativa, MIME, tamaño, tipo y fecha.
- **Almacenamiento privado:** los archivos no se sirven públicamente. Se guardan con un nombre único (UUID) en `uploads/documents`, `uploads/licenses` y `uploads/proofs`, pasando antes por `uploads/temp`. Si algo falla, el archivo temporal se elimina.
- **Fuera del repositorio:** `uploads/` está en `.gitignore` y se crea sola al iniciar la API. Los tests escriben en carpetas temporales que borran al terminar, así que no dejan archivos de prueba en `uploads/`. En Docker los archivos persisten en el volumen `shipnow_uploads_volume`.

## Mocks

Generan datos simulados con Faker, coherentes con los modelos y usando las constantes del proyecto (roles, estados de pedido y envío, prioridades).

- `GET /api/mocks/users|drivers|orders|deliveries?qty=N`: datos en memoria, sin tocar la base (N entre 1 y 100, por defecto 10).
- `POST /api/mocks/seed?qty=N`: ADMIN; inserta N clientes, N repartidores, N pedidos y N envíos relacionados (N entre 1 y 50). No borra datos existentes.
- Cantidades negativas, decimales, texto o repetidas responden `400 INVALID_MOCK_QUANTITY`.

## Producción y endpoints internos

| Endpoint | En producción | Motivo |
| --- | --- | --- |
| `/api/mocks/*` (incluido `seed`) | **Bloqueado** (403) | Genera o inserta datos ficticios |
| `/api/loggerTest` | **Bloqueado** (403, también para ADMIN) | Solo sirve para diagnóstico |
| `/api/docs` (Swagger) | **Habilitado** | Solo describe contratos públicos, sin secretos ni datos; permite probar la API desplegada. Las rutas protegidas siguen pidiendo sesión |
| `/api/health` | **Habilitado** | Monitoreo; no expone URIs, credenciales ni rutas del sistema |

Otras medidas de producción: listados con paginación obligatoria (máximo 100 por página), cuerpos JSON limitados a 1 MB, cookie de sesión con `Secure` en producción, validación de configuración al iniciar, nivel de log `info` sin consola y apagado ordenado con límite de tiempo.

## Qué no se sube al repositorio

`.gitignore` excluye `node_modules/`, `.env` (y variantes; solo se versiona `.env.example`), `logs/`, el contenido de `uploads/` (solo se versiona `uploads/.gitkeep` para conservar la carpeta), `coverage/` y archivos temporales. `.dockerignore` además evita copiar esos archivos, los tests y la documentación dentro de la imagen.

Se versionan: el código fuente, los tests, `.env.example` con placeholders, `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `package-lock.json`, la colección de Postman y la documentación de `docs/`.
