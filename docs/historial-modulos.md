# ShipNow API — Historial técnico por módulo

> **Historial técnico por módulo.** Este documento conserva el detalle de cada pre-entrega (módulos 1 a 8) tal como se fue construyendo. La guía vigente del proyecto, con las instrucciones de la entrega final, está en el [README principal](../README.md). Desde la entrega final, Winston escribe `combined.log` (antes `application.log`) y la consola solo se usa en desarrollo; donde este historial mencione `application.log` o logs por consola en producción, vale lo indicado en el README.


API de logística construida progresivamente: arquitectura por capas (módulo 1),
mocks (2), errores centralizados (3), logging con Winston (4), documentación interactiva
con Swagger UI y OpenAPI 3.0 (5). Incluye usuarios, autenticación por cookies JWT, productos,
pedidos y entregas integrados mediante rutas reales.

## Requisitos y ejecución

- Node.js **24 LTS recomendado**; comprobar compatibilidad con las dependencias del lockfile.
- MongoDB local o Atlas. La API funciona en MongoDB standalone: no presupone transacciones.

```sh
git clone https://github.com/lorbeafus/Backend3.git
cd Backend3
npm ci
```

Copiar `.env.example` a `.env` (`Copy-Item .env.example .env` en PowerShell o `cp .env.example .env` en Bash)
y completar la conexión y un secreto JWT propio. Ejecutar:

```sh
npm run seed:admin
npm start
# Alternativa para desarrollo:
npm run dev
```

Para `seed:admin`, completar además `ADMIN_EMAIL` y `ADMIN_PASSWORD` con credenciales
propias. Crea el primer ADMIN en **tu base**, sin imprimir la contraseña. Repetir no
modifica su contraseña; si el email pertenece a un usuario común, falla sin promoverlo.
Solo funciona en `development`/`test`. Las variables ADMIN no son necesarias para la API.
Nunca publicar `.env` ni compartir credenciales en README/Postman.

| Variable | Uso |
| --- | --- |
| `PORT` | Obligatoria, entero 1–65535 |
| `NODE_ENV` | Obligatoria: development, test o production |
| `MONGODB_URI` | Obligatoria, base de datos a utilizar |
| `JWT_SECRET` | Obligatoria, secreto de firma propio |
| `JWT_EXPIRES_IN` | Opcional, por defecto 1h |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Solo para el comando manual seed:admin |
| `LOG_DIR` | Opcional; por defecto carpeta logs en la raíz del proyecto |
| `LOG_MAX_SIZE` | Tamaño de rotación en bytes, 5242880 por defecto; 1024–104857600 |
| `LOG_MAX_FILES` | Archivos por destino incluyendo activo, 5 por defecto; 2–30 |
| `UPLOAD_DIR` | Opcional; por defecto carpeta uploads en la raíz del proyecto |

Contraseñas: al menos 6 caracteres al registrar; máximo 72 **bytes UTF-8** en registro
y login usando bcrypt. No se aceptan solo espacios ni se recortan contraseñas válidas.
El registro público siempre asigna USER, aunque se envíe ADMIN o DRIVER.

### Primer arranque paso a paso (PowerShell o Bash)

1. Instalá Node.js y MongoDB Community Server, o prepará una conexión a Atlas. MongoDB debe estar funcionando antes de arrancar la API.
2. Cloná el repositorio e instalá las dependencias con los comandos anteriores (`npm ci`).
3. En la raíz del proyecto, ejecutá `Copy-Item .env.example .env` (PowerShell) o `cp .env.example .env` (Bash). Editá `.env`: `PORT=3000`, `NODE_ENV=development`, `MONGODB_URI=mongodb://127.0.0.1:27017/shipnow_dev`, `JWT_EXPIRES_IN=1h` y un `JWT_SECRET` propio, largo y aleatorio. El secreto de ejemplo debe reemplazarse. Si usás Atlas, poné su URI y habilitá la conexión desde tu equipo.
4. Para evaluar rutas de administrador, completá también `ADMIN_EMAIL` y `ADMIN_PASSWORD` con valores propios y ejecutá `npm run seed:admin`. Este paso es opcional para arrancar la API y necesario para disponer de un ADMIN nuevo.
5. Ejecutá `npm start` y dejá esa terminal abierta. Esperá la confirmación de conexión y de inicio del servidor. `npm run dev` es una alternativa; no ejecutes ambos a la vez en el mismo puerto.
6. Abrí `http://localhost:3000/api/health`: debe responder 200. Después abrí `http://localhost:3000/api/docs/`. Si cambiaste PORT, usá ese puerto en ambas direcciones.
7. Seguí el flujo de login y las pruebas de Swagger indicadas abajo. Detené el servidor con Ctrl+C al terminar.

Si MongoDB local está instalado como servicio de Windows, podés comprobar su estado con `Get-Service MongoDB` e iniciarlo con `Start-Service MongoDB` desde PowerShell con permisos de administrador. En Linux, el equivalente es `sudo systemctl status mongod` y `sudo systemctl start mongod`; en macOS con Homebrew, `brew services start mongodb-community`. Si no existe ese servicio, iniciá tu instalación de MongoDB por su mecanismo habitual. MongoDB Compass es un cliente: abrirlo no inicia por sí solo el servidor.

Para probar la documentación, mantené MongoDB local disponible en `127.0.0.1:27017` y ejecutá `npm run test:docs` desde otra terminal en la raíz del proyecto. Esta prueba inicia su propio servidor temporal: no necesita `npm start` ni las credenciales del ADMIN personal. Una conexión Atlas en `.env` no reemplaza el MongoDB local requerido por esta suite.

### Comprobación manual desde Swagger

Con la UI abierta y el login ADMIN realizado mediante Try it out → Execute, ejecutá un endpoint de cada tag y verificá el código y cuerpo mostrados en Server response:

| Tag | Operación | Resultado esperado |
| --- | --- | --- |
| Health | GET /api/health | 200 |
| Sessions | GET /api/sessions/current | 200, usuario autenticado sin contraseña |
| Users | GET /api/users | 200, usuarios sanitizados |
| Products | GET /api/products | 200, listado (puede estar vacío) |
| Orders | GET /api/orders | 200, listado paginado |
| Deliveries | GET /api/deliveries | 200, listado paginado |
| Mocks | GET /api/mocks/users con qty=1 | 200, un usuario ficticio en memoria |
| Logger | GET /api/loggerTest | 200 en development/test; emite logs simulados |

Comprobá además GET /api/mocks/users con qty=-1: debe devolver 400 con INVALID_MOCK_QUANTITY. El test automatizado comprueba respuestas HTTP y contratos seleccionados, pero no reemplaza la inspección visual ni los clics en el navegador. La prueba de Logger escribe archivos locales; los GET de mocks no persisten datos.

## Arquitectura

```text
src/
  app.js, server.js
  config/         # entorno validado, conexión, Passport, logger Winston
  constants/      # roles, estados, prioridades y diccionario de errores
  docs/           # especificación OpenAPI 3.0 modular y componentes reutilizables
  routes/         # users, sessions, products, mocks, orders, deliveries, logger, docs
  controllers/    # coordinación HTTP; errores mediante next(error)
  services/       # reglas, propiedad, validación y transiciones
  repositories/   # consultas, persistencia y cambios condicionales atómicos
  models/         # User, Product, Order, Delivery
  middlewares/    # autenticación, permisos, request logger, 404, errores
  dto/            # respuestas seguras de usuario y documentos
  utils/          # validaciones, hashes, JWT, generadores y storage centralizado
uploads/          # almacenamiento privado organizado (documents, licenses, proofs, temp)
scripts/seed-admin.js
tests/
  module4.test.js
  logistics.test.js
  docs.test.js
  module6/
    setup.js
    fixtures.js
    auth_users.test.js
    orders.test.js
    deliveries.test.js
    mocks.test.js
    system_errors.test.js
  logistics.test.js
  docs.test.js
  module7/
    setup.js
    fixtures.js
    uploads.test.js
postman_collection.json
```

Flujo: Router → Controller → Service → Repository → Model. Los services no reciben
req/res ni importan Mongoose. Repository encapsula proyecciones, paginación y operaciones
atómicas; Service decide permisos y reglas. Configuración y conexión quedan en módulos propios.
Products se conserva por compatibilidad con la primera consigna, y sirve de catálogo
para construir pedidos. Módulo 7 incorpora gestión de archivos privados mediante Multer
y almacenamiento centralizado para documentos de usuario, licencias de repartidores y
comprobantes de entrega.

## Documentación interactiva Swagger UI y OpenAPI (módulo 5)

La API cuenta con documentación OpenAPI 3.0.3 interactiva e integrable:

- **Interfaz gráfica Swagger UI:** `GET /api/docs`
- **Documento OpenAPI en JSON crudo:** `GET /api/docs/openapi.json`

El servidor utiliza una URL relativa (`/`) para evitar puertos hardcodeados y permitir
pruebas fluidas independientemente de la configuración de red o entorno local.

### Módulos documentados y tags

1. **`Health`:** Comprobación rápida de estado y disponibilidad (`GET /api/health`).
2. **`Sessions`:** Autenticación por cookie `currentUser`, registro (`POST /api/sessions/register`), sesión activa (`GET /api/sessions/current`) y logout (`POST /api/sessions/logout`).
3. **`Users`:** Administración y consulta de usuarios sanitizados (exclusivo ADMIN) y carga multipart de documentos y licencias (`POST /api/users/{uid}/documents`).
4. **`Products`:** Catálogo de productos con filtros de búsqueda y derivación de estado `available` / `out_of_stock` según stock.
5. **`Orders`:** Creación estricta de pedidos logísticos, cálculo de totales en centavos por el servidor, consulta paginada con aislamiento por rol y cancelación segura.
6. **`Deliveries`:** Asignación única por pedido a un DRIVER, fechas estimadas UTC obligatorias, transiciones de estado sincronizadas con el pedido y carga multipart de comprobantes de entrega (`POST /api/deliveries/{id}/proof`).
7. **`Mocks`:** Generación de datos en memoria (GET públicos) y seed persistente en MongoDB (POST protegido para ADMIN, bloqueado en producción).
8. **`Logger`:** Endpoint de diagnóstico de niveles de logging Winston (`GET /api/loggerTest`).

### Esquemas reutilizables y separación de contratos

En `components.schemas` se modelan de forma independiente los cuerpos de entrada y las representaciones de salida:
- **Entrada estricta:** `OrderCreateInput` solo acepta `items` (con `product` y `quantity`), `shipping_address`, `priority` y opcionalmente `user` (solo para ADMIN). El cliente **no** debe enviar `price`, `product_name` ni `total_amount` (su presencia genera rechazo 400 por campos no permitidos).
- **Salida sanitizada:** `User` y `CurrentUser` nunca exponen contraseñas ni hashes de bcrypt.
- **Formato uniforme de error:** Toda respuesta de error respeta el contrato `{ status: "error", statusCode, message, error: { code, message, details } }`, incorporando `phase` e `insertedCounts` en caso de fallos parciales de seed.

### Flujo de prueba de rutas protegidas desde Swagger UI

La API utiliza un token JWT almacenado en una **cookie `currentUser` marcada como `HttpOnly`**. Debido a las restricciones de seguridad estándar de los navegadores web, el botón modal «Authorize» de Swagger UI no puede ni debe manipular cookies `HttpOnly` mediante JavaScript.

Para probar rutas protegidas directamente en Swagger UI:
1. Asegurate de haber creado un usuario administrador ejecutando `npm run seed:admin` en tu terminal local.
2. Abrí tu navegador en `http://localhost:3000/api/docs` (o el puerto configurado en tu `.env`).
3. En el grupo **Sessions**, desplegá `POST /api/sessions/login` y hacé clic en **Try it out**.
4. Ingresá el `email` y `password` del administrador creado y presioná **Execute**.
5. Al recibir la respuesta `200 OK`, el navegador web almacena automáticamente la cookie `currentUser` para el mismo origen.
6. A partir de ese momento, cualquier ejecución posterior con **Try it out** en endpoints protegidos (por ejemplo `GET /api/sessions/current`, `GET /api/orders`, `POST /api/deliveries` o `GET /api/loggerTest`) enviará la cookie automáticamente en la cabecera HTTP sin requerir ninguna acción adicional.
7. Para limpiar la sesión y probar los comportamientos no autenticados (401), ejecutá `POST /api/sessions/logout`.

## Autenticación y endpoints

Login: `POST /api/sessions/login`, JSON con `email` y `password`. Postman y Swagger conservan
la cookie `currentUser` (httpOnly, sameSite=lax, secure en producción).
`GET /api/sessions/current` verifica sesión. Logout público limpia la cookie;
no revoca un JWT copiado antes de su expiración.

- `POST /api/sessions/register`: first_name, last_name, email, password; registro USER.
- `GET /api/health`: comprobación básica.
- `GET /api/users` y `GET /api/users/:id`: ADMIN, sin hashes.
- `GET /api/products`, `GET /api/products/:id`: público.
- `POST /api/products`, `PUT /api/products/:id`, `DELETE /api/products/:id`: ADMIN.
  Campos: name, description, price, stock. Estado derivado de stock. Listado con
  status, minPrice, maxPrice, search. No se aceptan expresiones regulares sin escapar.

### Pedidos reales (`/api/orders`)

| Método | Ruta | Acceso y comportamiento |
| --- | --- | --- |
| GET | /api/orders?page=1&limit=20 | ADMIN todos; USER propios; DRIVER asignados |
| GET | /api/orders/:id | Mismos permisos por recurso |
| POST | /api/orders | USER propio; ADMIN para un cliente mediante user |
| PATCH | /api/orders/:id/status | Cancelar con status=cancelled; cliente dueño solo pendiente; ADMIN pendiente/en tránsito |

Listados paginados (máximo 100 por página) devuelven payload con items, page, limit.
Solo se admiten page y limit. IDs inválidos → 400, inexistentes → 404, acceso ajeno → 403.
Ejemplo de creación, con el ID real de un producto disponible:

```json
{
  "items": [{ "product": "<productId>", "quantity": 2 }],
  "priority": "medium",
  "shipping_address": { "street": "Calle 123", "city": "Ciudad", "zip_code": "1000" }
}
```

El servidor toma el usuario autenticado, el nombre y el precio del catálogo, calcula
el total en centavos y genera el número de pedido. Rechaza ítems repetidos, cantidades
no enteras, campos extra, precios/totales proporcionados por el cliente y falta de disponibilidad.
Son **pedidos logísticos**, no una compra/pago: se captura el precio y disponibilidad
al crear; no se reserva ni descuenta stock. El cliente no puede fijar el estado inicial.

### Entregas reales (`/api/deliveries`)

| Método | Ruta | Acceso y comportamiento |
| --- | --- | --- |
| GET | /api/deliveries?page=1&limit=20 | ADMIN todas; USER de sus pedidos; DRIVER asignadas |
| GET | /api/deliveries/:id | Permisos por recurso |
| POST | /api/deliveries | ADMIN asigna pedido pendiente a un DRIVER |
| PATCH | /api/deliveries/:id/status | ADMIN o DRIVER asignado avanza el estado |

```json
{
  "order": "<orderId>",
  "driver": "<driverId>",
  "estimated_delivery_date": "2030-12-01T12:00:00.000Z",
  "delivery_notes": "Entregar en recepción"
}
```

La fecha debe ser futura, ISO UTC con sufijo Z (con o sin milisegundos).
Notas opcionales, máximo 1000 caracteres. Asignación de repartidor inmutable en esta etapa.
No se crea una segunda entrega para el mismo pedido; una clave única sparse protege
asignaciones concurrentes nuevas, sin exigir migrar los documentos mock históricos.

**Fuente de estado única:** el estado del pedido es la autoridad. La API deriva el estado
de entrega al leer, evitando dos escrituras que puedan quedar desincronizadas:

| Pedido | Estado de entrega expuesto |
| --- | --- |
| pending | assigned |
| in_transit | in_progress |
| delivered | completed |
| cancelled | failed |

Se admite assigned → in_progress → completed, o in_progress → failed (pedido cancelado).
No hay saltos ni retrocesos; repetir el estado actual es idempotente. Se usa actualización
condicional por estado esperado: un conflicto concurrente devuelve 409. Cancelar el pedido
se refleja automáticamente en la entrega. El campo status almacenado en Delivery conserva
la instantánea de creación para compatibilidad con mocks; no se debe usar como estado actual.
No borrar pedidos: se conserva historial. No se modifican datos históricos automáticamente.

### Carga de archivos y gestión de documentos (Módulo 7)

El sistema incorpora endpoints con `multipart/form-data` gestionados mediante **Multer** y almacenamiento centralizado privado (`src/utils/storage.js`) para asociar archivos y metadatos a entidades persistidas en MongoDB:

| Método | Ruta | Parámetros / Campos multipart | Acceso y reglas de negocio |
| --- | --- | --- | --- |
| POST | `/api/users/:uid/documents` | Campo de archivo obligatorio: `document`<br>Único campo de texto permitido: `type` (`user_document` o `driver_license`) | Usuario dueño (`req.user.id === uid`) o `ADMIN`. Si `type` es `driver_license`, el usuario objetivo debe tener `role: "driver"` (usuarios con rol `user` son rechazados con 400 `INVALID_DOCUMENT_TYPE`). No se admiten campos de texto adicionales ni arrays por campos duplicados (400 `INVALID_INPUT_DATA` / `INVALID_DOCUMENT_TYPE`). El flujo es independiente del orden multipart. |
| POST | `/api/deliveries/:id/proof` | Campo de archivo obligatorio: `proof`<br>Tipo asignado por servidor: `delivery_proof` | `DRIVER` asignado a la entrega o `ADMIN`. No se permiten campos de texto adicionales (400 `INVALID_INPUT_DATA`). La carga del comprobante NO altera el estado de la entrega ni del pedido asociado. |

#### Organización del almacenamiento y privacidad:
- **Ubicación centralizada configurable:** `process.env.UPLOAD_DIR` (por defecto `uploads/` en la raíz).
- **Subdirectorios organizados:** `uploads/temp` (área de staging para análisis previo a la confirmación), `uploads/documents` (documentación general de usuarios), `uploads/licenses` (licencias de choferes) y `uploads/proofs` (comprobantes de entrega).
- **Almacenamiento estrictamente privado:** Ningún directorio de uploads se expone mediante `express.static`. Se evita la exposición de rutas absolutas del servidor o accesos directos no autenticados desde el navegador.
- **Nombres seguros de archivo:** Los archivos se renombran en disco con identificadores únicos UUIDv4 y su extensión se deriva estrictamente del tipo MIME verificado, previniendo colisiones y ataques de sobrescritura o path traversal.
- **Protección de rutas en eliminación (`safeUnlink`):** Comprobación real de pertenencia mediante `path.relative()`, rechazando la raíz del almacenamiento, rutas absolutas ajenas y recorridos que salgan mediante segmentos `..` (sin rechazar nombres legítimos que comiencen con dos puntos). Se verifica la ubicación canónica real (`realpath`) ante enlaces simbólicos o junctions para evitar escapar del directorio autorizado, y se rechazan carpetas hermanas con prefijos idénticos (ej. `uploads-sibling`). El error `ENOENT` se trata como limpieza idempotente sin interrumpir el flujo.

#### Políticas de validación y control de errores:
- **Formatos admitidos:** PDF (`application/pdf`), JPEG (`image/jpeg`) y PNG (`image/png`).
- **Validación dual (MIME y Magic Bytes):** Multer filtra por extensión y `mimetype` declarado. Durante la fase de staging en `temp/`, se verifican las firmas binarias iniciales (`%PDF-`, `\xFF\xD8\xFF`, `\x89PNG\r\n\x1a\n`). Discrepancias entre cabecera HTTP y contenido real son rechazadas con 400 `INVALID_FILE_TYPE` y registradas mediante Winston en nivel `warning`. *Alcance y limitaciones:* la validación de magic bytes inspecciona los primeros bytes del archivo para evitar spoofing o extensiones fraudulentas; no realiza parseo sintáctico exhaustivo de la estructura interna del documento o imagen ni escaneo de malware.
- **Normalización de extensiones según MIME verificado:** El nombre definitivo del archivo almacenado deriva su extensión exclusivamente del mapeo centralizado (`application/pdf` → `.pdf`, `image/jpeg` → `.jpg`, `image/png` → `.png`). El nombre original solo se conserva como metadato (`original_name`). Si un PDF se envía con nombre `archivo.png`, se almacena físicamente como `<uuid>.pdf`. Si el MIME declarado contradice la firma del contenido, la petición se rechaza con 400 `INVALID_FILE_TYPE`.
- **Límite de tamaño:** Máximo 5 MiB (5.242.880 bytes). Archivos mayores son rechazados con 400 `FILE_TOO_LARGE`.
- **Carga única y validación estricta:** Se admite exactamente un archivo por petición (`.single()`). El envío de campos adicionales o múltiples archivos responde 400 `UNEXPECTED_FILE_FIELD` o `INVALID_INPUT_DATA`.
- **Persistencia de metadatos:** Se almacenan en el array `documents` (`User`) o `proofs` (`Delivery`): `original_name`, `filename`, `path` (relativo seguro), `mimetype`, `size`, `type` y `uploaded_at`. Las respuestas HTTP usan DTOs sanitizados, sin contraseñas, hashes ni rutas absolutas.
- **Múltiples cargas y no sobrescritura:** Peticiones sucesivas agregan nuevos documentos/comprobantes al array de la entidad y generan archivos independientes en disco, preservando el historial sin sobrescribir cargas previas.
- **Flujo de almacenamiento, persistencia y resultados inciertos:**
  - *Archivo temporal:* Si la validación de negocio, formato o permisos falla antes de promover el archivo, se elimina el archivo temporal de `temp/`.
  - *Archivo definitivo sin confirmación:* Si la persistencia en MongoDB falla antes de asociar (por ejemplo si la entidad desaparece concurrentemente y el repositorio devuelve `null`), se elimina el archivo definitivo huérfano y se devuelve el error de dominio apropiado (404 `USER_NOT_FOUND` / `DELIVERY_NOT_FOUND`).
  - *Asociación confirmada:* Una vez que MongoDB confirma la escritura atómica, fallos posteriores en serialización DTO, logging o envío de respuesta HTTP **no** eliminan el archivo asociado.
  - *Resultado incierto por pérdida de conexión:* Si la escritura en MongoDB falla por timeout o desconexión de red (`MongoNetworkError`), el servicio verifica si el documento llegó a persistirse; si la comprobación tampoco puede completarse por falla de red, el sistema **no borra a ciegas** el archivo definitivo para evitar dejar metadatos huérfanos sin archivo en disco, registrando el evento `upload_persistence_uncertain` para su posterior reconciliación. *Límite del sistema:* el sistema de archivos local y MongoDB no constituyen una transacción distribuida atómica (2PC).

### Flujo completo para evaluar

1. Crear ADMIN con seed:admin y hacer login desde Swagger (`/api/docs`) o Postman.
2. Crear un producto disponible (o consultar el catálogo existente).
3. Crear cliente por register y hacer login como cliente.
4. Crear pedido y guardar su ID; verificar que otro cliente no puede verlo.
5. Volver a login ADMIN. Ejecutar seed?qty=1 para tener un DRIVER de prueba.
   Consultar GET /api/users y tomar el ID del usuario con role=driver.
6. Asignar entrega con el pedido y ese DRIVER. Guardar su ID.
7. Como ADMIN, avanzar a in_progress y luego completed; verificar GET del pedido.
   También puede ingresar el DRIVER generado (email de GET /api/users,
   contraseña local de mocks `mockPassword123`) y avanzar su propia entrega.

## Mocks (`/api/mocks`)

- GET /users?qty=N: clientes en memoria.
- GET /drivers?qty=N: usuarios DRIVER en memoria.
- GET /orders?qty=N: pedidos con related_users.
- GET /deliveries?qty=N: entregas con related_orders, related_drivers, related_users.
- POST /seed?qty=N: ADMIN, solo development/test; inserta N clientes, N repartidores,
  N pedidos y N entregas (4*N). No borra datos previos.

Los cuatro GET son públicos y no consultan ni escriben MongoDB. Cantidad por defecto 10;
GET acepta 1–100 y seed 1–50; negativos, fracciones, tipos inválidos y parámetros repetidos → 400.
Ejemplo de invocación inválida en Swagger o cliente HTTP:

```http
GET /api/mocks/users?qty=-1
```

Respuesta esperada (400 Bad Request):

```json
{
  "status": "error",
  "statusCode": 400,
  "message": "El parámetro 'qty' debe ser un número entero positivo mayor a 0",
  "error": {
    "code": "INVALID_MOCK_QUANTITY",
    "message": "El parámetro 'qty' debe ser un número entero positivo mayor a 0",
    "details": { "field": "qty", "min": 1 }
  }
}
```

Seed guarda hashes bcrypt; no devuelve contraseñas ni hashes. Contraseña de mocks:
`mockPassword123` (solo usuarios ficticios de desarrollo, nunca credencial ADMIN).
Roles, estados y prioridades se toman de constantes congeladas.
En `POST /api/mocks/seed`, el parámetro `qty` puede enviarse por query string o en el cuerpo JSON;
si ambos están presentes, **query string tiene prioridad sobre el cuerpo**.

La persistencia es secuencial por documento: clientes → drivers → pedidos → entregas.
Si falla, responde error con phase e insertedCounts, incluyendo escrituras confirmadas
de la fase interrumpida. No reintenta ni hace rollback. Una pérdida de conexión puede dejar
incierta la última escritura: revisar la base antes de repetir. Las referencias se crean
solo después de confirmar sus dependencias.

## Errores centralizados (módulo 3)

AppError y MockSeedError usan ERROR_DICTIONARY. El middleware global construye la respuesta:

```json
{
  "status": "error",
  "statusCode": 400,
  "message": "El parámetro 'qty' debe ser un número entero positivo mayor a 0",
  "error": {
    "code": "INVALID_MOCK_QUANTITY",
    "message": "El parámetro 'qty' debe ser un número entero positivo mayor a 0",
    "details": { "field": "qty", "min": 1 }
  }
}
```

400 entrada inválida; 401 sesión inválida/ausente; 403 permisos; 404 recurso/ruta inexistente;
409 duplicado/conflicto; 413 cuerpo demasiado grande; 500 inesperado. En 500 no se expone
la causa: solo metadatos seguros de seed si existen. No se copian mensajes crudos de Mongoose.
Ejemplos: GET /api/mocks/users?qty=-1 → 400; GET /api/orders/id-invalido → 400;
GET /ruta-inexistente → 404; GET /api/users sin cookie → 401; con USER → 403.

## Logging y monitoreo básico (módulo 4)

Winston **3.19.0**, configuración única en src/config/logger.js. Registros JSON con
`timestamp` UTC, `level`, `message` y metadatos del evento. No se registran bodies,
credenciales, cookies, JWT, URIs de MongoDB ni causas crudas que puedan contener secretos.
Cada respuesta incluye X-Request-Id para correlación. La capa de logs complementa los errores;
no cambia el formato público.

| Nivel | Uso |
| --- | --- |
| debug | generación de mocks y diagnóstico de desarrollo |
| http | método, ruta parametrizada, estado y duración |
| info | arranque, conexión, seed, pedido creado y entrega asignada/actualizada |
| warning | errores esperados: cantidad inválida, permisos, pedido/ruta inexistentes |
| error | fallos inesperados de la API |
| fatal | configuración/conexión inicial o puerto HTTP que impiden arrancar |

Development/test: consola y application.log desde debug (los seis niveles).
Production: desde info (info, warning, error, fatal; excluye debug/http).
**error.log solo contiene error y fatal**, independientemente del entorno.
Winston File transport aplica rotación por tamaño: por defecto 5 MiB, hasta 5 archivos
por destino (activo más 4 rotados). Archivos: logs/error.log, error1.log, etc. y
logs/application.log, application1.log, etc. La rotación conserva un conjunto acotado,
no un número de días. El último registro puede superar ligeramente el umbral del archivo.

### Prueba del logger

Tras login ADMIN en development/test:

```http
GET /api/loggerTest
```

Emite un registro de cada nivel con event=logger_test y simulated=true. Responde 200
con la lista de niveles:

```json
{
  "status": "success",
  "payload": {
    "levels": ["fatal", "error", "warning", "info", "http", "debug"],
    "simulated": true,
    "message": "Registros de prueba emitidos; fatal simulado no detiene el proceso"
  }
}
```

El fatal de prueba **no detiene ni apaga** la API. Sin sesión → 401, USER → 403,
production → 403 aun con ADMIN. Revisar consola, application.log y error.log.
Por ejemplo, un error.log de prueba contiene dos líneas (error/fatal), no info/debug.
Para forzar rotación en una base de pruebas, usar LOG_MAX_SIZE=1024 y repetir el endpoint.
No exponer archivos de logs mediante rutas HTTP. `.gitignore` excluye logs/, *.log,
.env y node_modules/. No se versionan registros generados ni datos de evaluación.

## Pruebas reproducibles

### Suite funcional con Mocha, Chai y Supertest (Módulo 6)

El proyecto incorpora una suite de pruebas funcionales end-to-end organizada bajo `tests/module6/` que prueba endpoints reales de Express contra MongoDB sin requerir `server.js` ni `npm start`.

- **Mocha (12.x):** Framework de testing BDD que organiza suites y casos (`describe`, `it`, `beforeEach`), gestiona el ciclo de vida asíncrono y los hooks globales (`beforeAll`, `afterAll` en `setup.js`). Se ejecuta sin `--exit` para validar que todos los recursos, sockets y conexiones se cierran limpiamente.
- **Chai (6.x):** Librería de aserciones (`expect`) en formato ESM para comprobar códigos HTTP, contratos de payload, tipos, valores derivados, validaciones de dominio y ausencia estricta de contraseñas/hashes.
- **Supertest (7.x):** Cliente HTTP que interactúa directamente con la aplicación Express sobre servidores efímeros. Utiliza `request.agent(app)` para gestionar la cookie HttpOnly `currentUser` recibida en `POST /api/sessions/login` y reenviarla automáticamente en endpoints protegidos, emulando fielmente el flujo de un navegador.

```sh
# Ejecutar solo la suite del Módulo 6 (117 pruebas: 116 funcionales HTTP y 1 de integración del servicio):
npm run test:module6

# Comando estándar de testing: ejecuta en secuencia las suites Mocha de los módulos 6, 7 y 8:
npm test
```

#### Aislamiento, base temporal y limpieza:
1. **Sin variables del .env personal:** `tests/module6/setup.js` se precarga mediante `--require` en `.mocharc.json`, configurando `NODE_ENV=test`, `PORT=3099`, `MONGODB_URI=mongodb://127.0.0.1:27017/shipnow_test6_<uuid>`, `JWT_SECRET`, `JWT_EXPIRES_IN=1h` y un directorio de logs temporal aislado (`mkdtemp`) antes de que cualquier módulo del sistema lea la configuración.
2. **Requisitos de MongoDB:** Requiere MongoDB local escuchando en `127.0.0.1:27017`. Si el servicio no está activo, la suite se detiene informando explícitamente el requerimiento sin enmascarar el error.
3. **Seguridad y robustez de limpieza destructiva:** Antes de ejecutar `dropDatabase()`, el hook `afterAll` verifica que la conexión activa apunte exactamente a la base creada para esa ejecución (`mongoose.connection.name === dbName`) y que comience con el prefijo seguro `shipnow_test6_`. Ante cualquier discrepancia, no realiza el borrado y reporta el problema de seguridad. El teardown ejecuta cada etapa de limpieza de forma independiente (borrado de base, desconexión de Mongoose, cierre de transports de Winston y eliminación del directorio temporal de logs), acumulando y reportando cualquier falla mediante `AggregateError` sin silenciar excepciones y sin recurrir a `--exit` ni `process.exit()`.
4. **Independencia entre casos:** `seedBaseFixtures()` en `fixtures.js` inicializa en cada grupo usuarios controlados con hash bcrypt (ADMIN, CLIENT1, CLIENT2, DRIVER1, DRIVER2) y productos disponibles/agotados, reseteando las colecciones para que ninguna prueba dependa del estado de pruebas previas.

#### Módulos y escenarios cubiertos:
- **`auth_users.test.js` (21 pruebas):** Registro con sanitización DTO, forzado de rol USER en registro público, rechazo de emails duplicados (409), validaciones de contraseña mínima y límite de 72 bytes UTF-8 de bcrypt; Login exitoso con emisión de cookie HttpOnly `currentUser`, login fallido con contraseña incorrecta o email inexistente (401), consulta de sesión `/api/sessions/current` y cierre de sesión con `/api/sessions/logout` (el cual elimina la cookie `currentUser` en el cliente; un JWT previamente copiado permanece válido hasta su expiración natural ya que no existe un mecanismo o lista de revocación centralizada); listado `/api/users` como ADMIN (200 sanitizado), rechazo a clientes (403) y anónimos (401), consulta individual por ID distinguiendo 400 (`INVALID_ID`) de 404 (`USER_NOT_FOUND`).
- **`orders.test.js` (22 pruebas):** Creación válida de pedidos calculando precios y totales desde el catálogo (`total_amount`), estado inicial `pending`; rechazo de campos no permitidos (`strictBody`); validación de pedidos incompletos (rechazo con 400 y formato uniforme ante omisión de `items`, `items` vacío y omisión de `shipping_address`, garantizando que ningún pedido se persista en la base); validación de cantidades (enteros entre 1 y 1000, rechazo de 0, negativos y decimales); rechazo de productos inexistentes (404) y sin stock (409); permisos de creación (DRIVER rechazado con 403, cliente forzando usuario ajeno con 403); listado paginado privado para clientes y completo con usuario poblado para ADMIN; consulta por ID distinguiendo 400 (`INVALID_ID`), 403 (pedido ajeno) y 404 (`ORDER_NOT_FOUND`); cancelación permitida solo al dueño en estado `pending`, rechazo a estados inválidos y usuarios no autorizados.
- **`deliveries.test.js` (17 pruebas):** Asignación de pedido `pending` a DRIVER por ADMIN con fecha estimada futura y tracking code; rechazo de asignación por roles no permitidos (403), conflicto por asignación duplicada (409) y usuario no driver (400); consulta y listado filtrado por rol (ADMIN ve todo, DRIVER solo sus asignadas, CLIENTE solo las de sus pedidos); transiciones de estado ordenadas `assigned` → `in_progress` → `completed` con verificación del pedido derivado (`in_transit`, `delivered`), y rechazo de saltos inválidos (409).
- **`mocks.test.js` (15 pruebas):** Generadores en memoria `/api/mocks/users`, `/drivers`, `/orders` y `/deliveries` verificando que no persisten documentos en MongoDB; validación de rangos y parámetros de `qty` en endpoints GET (rechazo de <=0, decimales, texto, >100 y repetidos); `POST /api/mocks/seed` exclusivo para ADMIN con persistencia en base temporal de colecciones relacionadas, soporte de query y body dando prioridad a query, y rechazo a usuarios sin permisos (403) o sin sesión (401); validación exhaustiva de cantidades inválidas en seed persistente (0, negativa, decimal, no numérica y 51 por límite de 50, cubriendo query y body, y verificando HTTP 400, formato uniforme y que no se modifiquen documentos en MongoDB).
- **`system_errors.test.js` (13 pruebas):** Diagnóstico `/api/loggerTest` en entorno test como ADMIN emitiendo todos los niveles; servicio de documentación Swagger UI `/api/docs/` (HTML) y especificación OpenAPI `/api/docs/openapi.json` (JSON 3.0.3); captura de rutas inexistentes (404) y métodos no coincidentes; contrato estándar de respuestas de error `{ status: "error", statusCode, message, error: { code, message, details } }` validando códigos concretos del diccionario y whitelist de claves públicas; seguridad estricta y aislamiento de errores 500 (conservación de códigos conocidos de servidor como `UPLOAD_ERROR` y `MOCK_PERSISTENCE_FAILED` usando exclusivamente el mensaje público del diccionario, conversión de códigos desconocidos y excepciones a `INTERNAL_SERVER_ERROR`, y blindaje de `details` sin exponer stack, cause, rutas, consultas ni secretos).

---

### Suite funcional de carga de archivos con Multer (Módulo 7)

El proyecto cuenta con una suite completa de pruebas funcionales para los endpoints de carga de archivos multipart y el componente de almacenamiento centralizado bajo `tests/module7/`:

```sh
# Ejecutar suite funcional del Módulo 7 (59 pruebas funcionales HTTP y validación de storage):
npm run test:module7
```

#### Aislamiento, almacenamiento temporal y limpieza:
1. **Configuración aislada:** `tests/module7/setup.js` se precarga mediante `.mocharc.module7.json`, configurando `NODE_ENV=test`, `PORT=3098`, `MONGODB_URI=mongodb://127.0.0.1:27017/shipnow_test7_<uuid>`, `JWT_SECRET`, directorio temporal de logs y un directorio temporal de uploads dedicado (`os.tmpdir()/shipnow-test7-uploads-<sufijo>`) con subcarpetas `documents/`, `licenses/`, `proofs/` y `temp/`.
2. **Seguridad y robustez de limpieza destructiva:** El teardown verifica que el nombre de la base de datos comience estrictamente con `shipnow_test7_` antes de invocar `dropDatabase()`, desconecta Mongoose, cierra los transports del logger, elimina el directorio temporal de uploads y el directorio temporal de logs de forma independiente acumulando posibles errores en `AggregateError`. No se utiliza `--exit` ni `process.exit()`.
3. **Fixtures binarios reales:** `tests/module7/fixtures.js` genera en memoria buffers reales para PDF (con cabecera `%PDF-`), JPEG (`\xFF\xD8\xFF`), PNG (`\x89PNG\r\n\x1a\n`), archivos de texto simulados para pruebas de mismatch de magic bytes y buffers de tamaño superior a 5 MiB para límites.

#### Escenarios cubiertos (59 pruebas):
- **Documentos de usuario (`POST /api/users/:uid/documents`):**
  - Carga válida de `user_document` (PDF, JPEG, PNG) por el usuario dueño y por ADMIN.
  - Carga válida de `driver_license` (PDF) para usuario con rol `driver` por el propio chofer y por ADMIN.
  - Normalización de extensión: un PDF con nombre original `.png` se guarda con extensión definitiva `.pdf` acorde al MIME verificado, manteniendo el nombre original como metadato.
  - Independencia del orden multipart: carga exitosa cuando el archivo binario se adjunta antes que el campo `type`.
  - Validación estricta de campos: rechazo con 400 `INVALID_INPUT_DATA` ante campos de texto adicionales y 400 `INVALID_DOCUMENT_TYPE` ante campo `type` duplicado que genere arrays.
  - Persistencia de metadatos en MongoDB (`original_name`, `filename`, `path` relativo, `mimetype`, `size`, `type`, `uploaded_at`).
  - Verificación de existencia del archivo en la subcarpeta correspondiente (`uploads/documents` o `uploads/licenses`) con nombre UUIDv4.
  - Acumulación de múltiples archivos en cargas sucesivas sin sobrescribir ni borrar los anteriores.
  - Ausencia de contraseñas, hashes o rutas absolutas en la respuesta DTO.
  - Rechazos de autorización: usuario no autenticado (401), usuario intentando subir a otro usuario sin ser ADMIN (403).
  - Rechazos de validación de negocio: usuario con rol `user` intentando subir `driver_license` (400 `INVALID_DOCUMENT_TYPE`), campo `type` ausente o no admitido (400 `INVALID_DOCUMENT_TYPE`), ID de usuario inválido (400 `INVALID_ID`) o inexistente (404 `USER_NOT_FOUND`).
  - Rechazos de formato y archivo: omisión del archivo (400 `FILE_REQUIRED`), extensión/mimetype no admitido (400 `INVALID_FILE_TYPE`), contenido que no coincide con los magic bytes declarados (400 `INVALID_FILE_TYPE`), archivo mayor a 5 MiB (400 `FILE_TOO_LARGE`), campo inesperado o múltiples archivos (400 `UNEXPECTED_FILE_FIELD`).
  - Limpieza y persistencia segura: si la entidad desaparece durante la persistencia, se devuelve 404 y se elimina el archivo huérfano. Si la persistencia se confirma pero ocurre un fallo posterior en serialización DTO o respuesta HTTP, el archivo y los metadatos permanecen intactos. Ante resultado incierto por fallo de red, el archivo físico se preserva para reconciliación.
  - Recuperación de escritura real post-fallo: si MongoDB ejecutó la persistencia pero la conexión se interrumpió antes de confirmar, la verificación recupera el registro exacto persistido (con su `_id` real y metadatos) devolviendo 200 sin duplicar datos ni recurrir al último elemento del array.
- **Comprobantes de entrega (`POST /api/deliveries/:id/proof`):**
  - Carga válida de `proof` (PDF, JPEG, PNG) por el `DRIVER` asignado a la entrega y por `ADMIN`.
  - Tipo asignado automáticamente por el servidor (`delivery_proof`).
  - Normalización de extensiones: archivo con MIME `application/pdf` y nombre `.jpg` se guarda con extensión `.pdf`.
  - Validación estricta: rechazo con 400 `INVALID_INPUT_DATA` ante cualquier campo de texto adicional.
  - Persistencia en el array `proofs` de la entrega y almacenamiento físico en `uploads/proofs/`.
  - Verificación estricta de que la subida del comprobante **no modifica el estado de la entrega ni el del pedido asociado**.
  - Rechazos de autorización: anónimo (401), chofer no asignado a la entrega (403), usuario cliente (403).
  - Rechazos de validación: ID de entrega inválido (400 `INVALID_ID`) o inexistente (404 `DELIVERY_NOT_FOUND`).
  - Rechazos de archivo: archivo ausente (400 `FILE_REQUIRED`), tamaño excedido (400 `FILE_TOO_LARGE`), discrepancia de magic bytes (400 `INVALID_FILE_TYPE`), nombre de campo erróneo (400 `UNEXPECTED_FILE_FIELD`).
  - Manejo de persistencia: limpieza de archivo si la entrega no existe (404), preservación de archivo y metadatos tras confirmación ante fallos posteriores, y preservación ante resultados inciertos de red.
  - Manejo de desincronización y fallos de repositorio (`UPLOAD_ERROR`): si el repositorio devuelve una entidad sin el comprobante y la base no lo contiene, rechazo con 500 `UPLOAD_ERROR` con formato centralizado y eliminación del archivo físico; si MongoDB sí lo asentó, recuperación determinista por verificación de `filename` sin eliminar el archivo; y ante fallo de conexión durante la verificación, preservación segura para reconciliación.
  - Recuperación de comprobante persistido: devolución del `_id` y metadatos reales ante reconexión tras fallo post-escritura.
- **Protección de rutas al eliminar archivos (`safeUnlink` e `isPathInside`):**
  - Eliminación exitosa de archivos legítimos dentro del directorio de uploads.
  - Detención de la limpieza y preservación del archivo sin invocar `fs.unlink()` si falla `fs.realpath()` del directorio raíz o del destino con un error distinto de `ENOENT`.
  - Rechazo de eliminación y emisión de alerta de seguridad si el archivo reside en una carpeta hermana con prefijo idéntico (`uploads-sibling`).
  - Rechazo de eliminación ante intentos de path traversal con segmentos `..`.
  - Tratamiento idempotente ante archivos inexistentes (`ENOENT`) sin lanzar excepciones.
  - Aceptación de nombres de archivo legítimos que comiencen con dos puntos (`..nombre.pdf`) dentro del directorio autorizado.
  - Validación de pertenencia canónica estricta rechazando la raíz misma y rutas absolutas ajenas.

---

### Suites anteriores (node:test)

```sh
# Verificación de documentación OpenAPI, Swagger UI y contratos reales:
npm run test:docs

# Logística completa, permisos y transiciones atómicas:
npm run test:logistics

# Suite integral de regresión (módulo 4):
npm run test:module4
```

Requiere MongoDB local en 127.0.0.1:27017. La suite crea bases con prefijos aislados
(`shipnow_test4_` y `shipnow_test_docs_`) y logs en el directorio temporal del sistema;
configura variables en el proceso, sin leer credenciales reales ni modificar .env.
Verifica rutas, propiedad, asignación concurrente, transiciones, mocks, 500 seguro,
niveles de log, rotación y esquemas de Swagger, y limpia las bases temporales y logs.
Usa `node:test` nativo. Mocha está configurado mediante `.mocharc.json` con patrón `tests/module6/**/*.test.js`, evitando colisiones con los archivos de `node:test`.


La suite incluye además una prueba de integración directa de UsersService: rechaza el rol inexistente `superheroe` con AppError 400 e INVALID_INPUT_DATA, informa los roles permitidos y verifica que no persista al usuario. No es una prueba HTTP: el registro público ignora el rol recibido y asigna USER, y no existe una ruta de actualización de roles.
### Instalación limpia y repetibilidad del módulo 6

Desde una copia recién clonada, con Node.js compatible y MongoDB local activo:

```sh
npm ci --include=dev
npm ls mocha chai supertest
npm test
npm run test:module6
npm test
npm run test:module6
```

No hay que instalar Mocha globalmente ni ejecutar npm start. Los scripts encuentran el binario local. Mocha, Chai y Supertest están declarados como devDependencies y también incluidos en package-lock.json. `npm ci --include=dev` instala explícitamente las herramientas aunque el entorno esté configurado para omitir dependencias de desarrollo. Una instalación con `--omit=dev` está destinada a producción y no permite ejecutar esta suite. Si aparece “mocha no se reconoce” o “mocha: not found”, revisá la instalación y usá el comando indicado; no reemplaces la suite ni omitas pruebas.

Cada ejecución crea y elimina su propia base temporal; no realizar limpieza manual entre comandos. `npm test` ejecuta en secuencia las suites Mocha de los módulos 6, 7 y 8 (117 + 59 + 34 pruebas) y se detiene en la primera que falle; `npm run test:module6`, `npm run test:module7` y `npm run test:module8` siguen disponibles para correr cada suite por separado. `npm run test:all` agrega además las suites `node:test` de documentación, logística y módulo 4. Los mismos comandos funcionan igual en PowerShell y en Bash.

`state_edges.test.js` agrega 29 casos HTTP: las nueve transiciones prohibidas entre estados válidos de entrega, repetición de los cuatro estados sin escrituras, avance a failed, estados ausentes, nulos, numéricos o desconocidos, cancelaciones prohibidas según rol y estado, y cancelación ADMIN en tránsito con repetición idempotente. Los rechazos verifican el contrato de error y que el pedido no cambie. En las transiciones prohibidas de entrega también se comprueba que su snapshot persistido permanezca intacto.
### Dependencias corregidas y mantenimiento

La revisión del 13 de noviembre de 2026 actualizó el lockfile a Mongoose 9.12.1 y body-parser 2.4.0 (dependencia de Express). Se mantiene Mocha 12.0.3, con overrides acotados a sus dependencias glob 14.0.6 y minimatch 11.0.8, que corrigen los avisos de seguridad detectados. Estos overrides cambian la versión mayor de las dependencias internas de Mocha y se validaron con Node.js 24.16.0 y la suite completa; deben revisarse cuando Mocha incorpore las correcciones directamente. No se usó npm audit fix --force.

Para reproducir la instalación y consultar el estado de seguridad actual:

```sh
npm ci --include=dev
npm audit
npm audit --omit=dev
```

La auditoría informa vulnerabilidades conocidas en el momento de ejecución; un resultado limpio no garantiza ausencia de otros defectos ni evita futuras actualizaciones. El lockfile conserva las dependencias de desarrollo necesarias para ejecutar las pruebas.

### Verificación manual del Módulo 7

Validación realizada en Swagger UI el 15/11/2026 con MongoDB local: login de administrador y consulta de sesión correctos; carga de un PDF de prueba en `POST /api/users/{uid}/documents` (200); seed con `qty=1` (201); consulta de entregas y carga del comprobante en `POST /api/deliveries/{id}/proof` (200). Se comprobó también la respuesta controlada 404 `DELIVERY_NOT_FOUND` al usar un identificador que no correspondía a una entrega. Las credenciales y los archivos subidos permanecen fuera del repositorio.

---

## Módulo 8 — Performance, Escalabilidad y Docker

La preentrega del **Módulo 8** optimiza la API para entornos de alta concurrencia, resiliencia operativa y contenedorización estandarizada mediante Docker y Docker Compose, implementando buenas prácticas de seguridad, índices adaptados a consultas reales, paginación acotada, mitigación de denegación de servicio (DoS) y ciclo de vida del proceso con apagado ordenado (*graceful shutdown*).

> **Evidencia de ejecución real en Docker:** resultados, capturas y script reproducible en [`docs/verification-module8.md`](verification-module8.md).

### 1. Optimizaciones de Performance y Paginación

- **Listados acotados y paginación en base de datos:**
  - `GET /api/users`: Paginación determinista en MongoDB con `skip` y `limit` (por defecto 50, máximo 100), ordenamiento `{ createdAt: -1, _id: -1 }`, proyección estricta omitiendo contraseñas (`-password`), y sanitización con `UserDTO`. Rechazo estricto de filtros no permitidos o valores fuera de rango con 400 `INVALID_INPUT_DATA`.
  - `GET /api/products`: Admite `page` y `limit` (por defecto 50, máximo 100), ordenamiento determinista `{ createdAt: -1, _id: -1 }`, y filtros combinados (`status`, `search`, `minPrice`, `maxPrice`) resueltos directamente en la consulta de MongoDB sin filtrados en memoria. Rechazo de parámetros no reconocidos con 400 `INVALID_INPUT_DATA`.
  - `GET /api/orders` y `GET /api/deliveries`: Mantienen paginación acotada (`page` 1..10000, `limit` 1..100, default 20), ordenamiento `{ createdAt: -1, _id: -1 }`, y rechazo de filtros no reconocidos con 400 `INVALID_INPUT_DATA`.
  - `GET /api/mocks/*`: Mantiene límites estrictos de cantidad (1..100) en memoria.
- **Indexación eficiente en MongoDB:**
  - `User`: Índice único en `email`, e índices para consultas frecuentes: `{ createdAt: -1, _id: -1 }` y `{ role: 1 }`.
  - `Order`: Índice único en `order_number`, e índices compuestos: `{ user: 1, createdAt: -1 }`, `{ status: 1 }` y `{ createdAt: -1, _id: -1 }`.
  - `Delivery`: Índices únicos en `tracking_code` y `assignment_key` (sparse), e índices para navegación y choferes: `{ order: 1 }`, `{ driver: 1, createdAt: -1 }`, `{ status: 1 }` y `{ createdAt: -1, _id: -1 }`.
  - `Product`: Índices para listado y catálogo: `{ status: 1, price: 1 }` y `{ createdAt: -1, _id: -1 }`.
- **Protección DoS por límites de carga útil:**
  - Los middlewares globales `express.json({ limit: "1mb" })` y `express.urlencoded({ extended: true, limit: "1mb" })` rechazan peticiones con cuerpos masivos (> 1MB) para mitigar saturación de memoria.

### 2. Ciclo de Vida del Proceso y Health Check

- **Health Check (`GET /api/health`):**
  - Devuelve estado 200 con `{ status: "ok", message, environment, uptime, timestamp }`.
  - Reporta el tiempo de actividad del proceso (`uptime` en segundos) y marca temporal UTC en formato ISO 8601.
  - No expone URIs de conexión a bases de datos, credenciales, tokens ni rutas del sistema de archivos local.
- **Apagado Ordenado (*Graceful Shutdown*):**
  - En `src/server.js`, la API escucha las señales de terminación `SIGTERM` y `SIGINT`.
  - Detiene la recepción de nuevas conexiones mediante `server.close()`, permitiendo que las peticiones HTTP en vuelo se completen limpiamente.
  - Cierra de forma ordenada la conexión a MongoDB mediante `mongoose.disconnect()`.
  - Drena y cierra los transportes del logger Winston mediante `finishLogger()`.
  - Cuenta con un temporizador de seguridad de 10 segundos para forzar el cierre si alguna conexión queda bloqueada.

### 3. Políticas de Seguridad de Producción

- **Bloqueo de endpoints de pruebas e internos:**
  - `POST /api/mocks/seed`: Estrictamente deshabilitado cuando `NODE_ENV === "production"`, respondiendo 403 `SEED_FORBIDDEN_IN_PRODUCTION`.
  - `GET /api/mocks/*` (`users`, `drivers`, `orders`, `deliveries`): Deshabilitados en producción respondiendo 403 `INSUFFICIENT_PERMISSIONS`.
  - `GET /api/loggerTest`: Deshabilitado en producción respondiendo 403 `INSUFFICIENT_PERMISSIONS`.
  - `GET /api/docs` y `GET /api/docs/openapi.json` (Swagger): **se mantienen habilitados en producción** a propósito. Solo describen los contratos públicos de la API (rutas, parámetros, schemas y errores), no exponen secretos, datos ni configuración interna, y permiten que quien evalúe o consuma la API la pruebe desde el contenedor. Las rutas protegidas siguen exigiendo autenticación aunque se invoquen desde Swagger.
  - **Criterio aplicado:** se bloquea en producción todo endpoint que genere o cargue datos ficticios o que sirva solo para diagnóstico (mocks y `loggerTest`); se conserva lo que documenta sin exponer información sensible (Swagger) y lo que permite monitorear (`/api/health`).
- **Seguridad de Cookies:**
  - En entorno de producción (`NODE_ENV === "production"`), la cookie `currentUser` se emite con la directiva `Secure; HttpOnly; SameSite=Lax`. En desarrollo y test se emite sin requerir HTTPS para permitir pruebas locales y en herramientas de inspección.
- **Validación estricta de variables de entorno (`src/config/env.config.js`):**
  - Falla de inmediato en el arranque si faltan variables críticas (`PORT`, `NODE_ENV`, `MONGODB_URI`, `JWT_SECRET`).
  - En producción, rechaza contraseñas o secretos JWT por defecto (`secret`, `changeit`, etc.) o de longitud inferior a 16 caracteres.
  - Nunca expone los valores reales de las variables en los mensajes de error ni en los logs.

### 4. Estrategia de Contenedores y Persistencia

- **Dockerfile de Producción:**
  - Basado en la imagen oficial `node:22-bookworm-slim` (soporte LTS y dependencias nativas para `bcrypt`).
  - Utiliza `tini` como gestor de subprocesos (PID 1) para capturar y propagar apropiadamente las señales `SIGTERM`/`SIGINT`.
  - Instalación limpia y reproducible con `npm ci --omit=dev --ignore-scripts && npm rebuild bcrypt`.
  - Ejecución bajo el usuario sin privilegios `node` (no root).
  - Healthcheck nativo mediante `fetch` de Node.js a `/api/health`.
- **Estrategia de Persistencia de Uploads y Logs:**
  - Las subidas de archivos privadas (`uploads/users`, `uploads/licenses`, `uploads/proofs`) y los registros de auditoría (`logs/`) residen en volúmenes nombrados dedicados (`shipnow_uploads_volume` y `shipnow_logs_volume`), desacoplados del ciclo de vida efímero del contenedor.
  - *Escalabilidad Horizontal:* En un despliegue en clúster con múltiples réplicas de la API detrás de un balanceador de carga, el almacenamiento local basado en volúmenes de contenedor no es compartido entre nodos. Para escalar horizontalmente de forma productiva, la estrategia consiste en reemplazar el almacenamiento local por un servicio de almacenamiento de objetos distribuido (ej. AWS S3 o Google Cloud Storage) con URLs firmadas y acceso autenticado, manteniendo la capa de control de acceso en la API.
- **Docker Compose (`docker-compose.yml`):**
  - Orquesta el servicio de base de datos `mongodb` (MongoDB 7.0) y la API `api`.
  - Aislamiento de red: El puerto 27017 de MongoDB solo se expone en la red interna `shipnow_net`, sin exponerlo hacia el sistema host.
  - La API espera a que MongoDB esté completamente saludable (`condition: service_healthy`) antes de iniciar.

### 5. Comandos para Construcción y Ejecución en Docker (Windows / PowerShell y Linux)

#### 5.1 Configuración externa y generación de secretos

En `docker-compose.yml`, la variable `JWT_SECRET` requiere obligatoriamente un valor externo (`${JWT_SECRET:?...}`) y no utiliza valores por defecto. Para definir variables en Windows (PowerShell) o Linux/macOS sin guardarlas en el repositorio ni exponerlas en el código:

**Generación de una clave secreta criptográficamente segura:**
```powershell
# En PowerShell (Windows):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
```sh
# En Bash (Linux / macOS / Git Bash / WSL):
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

**Configuración de variables de entorno para Docker Compose:**
```powershell
# En PowerShell (Windows - sesión actual):
$env:JWT_SECRET = "valor_hexadecimal_generado_de_32_o_mas_caracteres"
$env:PORT = "3000"

# Alternativa: generar y asignar en un solo paso, sin mostrar el valor
$env:JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# O crear un archivo .env local en la raíz (ignorado por .gitignore, basado en .env.example):
# JWT_SECRET=valor_hexadecimal_generado_de_32_o_mas_caracteres
```
```sh
# En Bash (sesión actual): generar y exportar sin mostrar el valor
export JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
export PORT=3000
echo "${#JWT_SECRET}"   # muestra solo la longitud (64)

# O crear un archivo .env local en la raíz (ignorado por .gitignore):
# cp .env.example .env   y completar JWT_SECRET
```

Las variables definidas así duran solo mientras la terminal esté abierta; en una terminal nueva hay que volver a definirlas.

> **Seguridad de secretos:** Nunca incluya secretos reales en `docker-compose.yml`, `.env.example` ni en imágenes de Docker. El archivo `.dockerignore` excluye expresamente `.env`, `node_modules` y `.git`.

#### 5.2 Ciclo de vida y comandos de Docker Compose

Secuencia habitual de uso (ninguno de estos pasos borra datos). Los comandos `docker` son idénticos en PowerShell y en Bash; cambian solo los de prueba HTTP y apertura del navegador.

**PowerShell (Windows):**

```powershell
# 1. Construir la imagen de la API
docker compose build

# 2. Iniciar la aplicación y MongoDB en segundo plano
docker compose up -d

# 3. Verificar el estado de los contenedores y los healthchecks
#    (esperar a que 'api' figure como "healthy")
docker compose ps

# 4. Comprobar la salud de la API desde el equipo (debe responder status 200)
Invoke-RestMethod http://localhost:3000/api/health

# 5. Probar un endpoint principal (listado público de productos, paginado)
Invoke-RestMethod "http://localhost:3000/api/products?page=1&limit=5"

# 6. Abrir la documentación Swagger en el navegador
Start-Process http://localhost:3000/api/docs/

# 7. Consultar los logs en tiempo real (Ctrl+C para dejar de seguirlos)
docker compose logs -f api

# 8. Reiniciar solo la API (los volúmenes y los datos se conservan)
docker compose restart api

# 9. Apagado ordenado: detiene y elimina los contenedores,
#    pero CONSERVA los volúmenes de base de datos, uploads y logs
docker compose down

# 10. Volver a levantar más tarde con los mismos datos
docker compose up -d
```

**Bash (Linux / macOS / Git Bash / WSL):**

```sh
# 1. Construir la imagen de la API
docker compose build

# 2. Iniciar la aplicación y MongoDB en segundo plano
docker compose up -d

# 3. Verificar el estado de los contenedores y los healthchecks
#    (esperar a que 'api' figure como "healthy")
docker compose ps

# 4. Comprobar la salud de la API desde el equipo (debe responder status 200)
curl -i http://localhost:3000/api/health

# 5. Probar un endpoint principal (listado público de productos, paginado)
curl "http://localhost:3000/api/products?page=1&limit=5"

# 6. Abrir la documentación Swagger en el navegador
#    (Linux: xdg-open · macOS: open · Git Bash en Windows: start)
xdg-open http://localhost:3000/api/docs/

# 7. Consultar los logs en tiempo real (Ctrl+C para dejar de seguirlos)
docker compose logs -f api

# 8. Reiniciar solo la API (los volúmenes y los datos se conservan)
docker compose restart api

# 9. Apagado ordenado: detiene y elimina los contenedores,
#    pero CONSERVA los volúmenes de base de datos, uploads y logs
docker compose down

# 10. Volver a levantar más tarde con los mismos datos
docker compose up -d
```

##### Limpieza destructiva (no forma parte del uso habitual)

> ⚠️ **No ejecutar como parte de la secuencia anterior.** El siguiente comando elimina los volúmenes `shipnow_mongo_data`, `shipnow_uploads_volume` y `shipnow_logs_volume`, y con ellos **todos los datos persistidos** (base de datos, documentos subidos y logs). No se puede deshacer. Usarlo solo si se quiere empezar desde cero de forma deliberada.

```sh
# Igual en PowerShell y en Bash
docker compose down -v
```

#### 5.3 Red y conectividad: Localhost vs Red Interna de Compose

- **Acceso desde el Host (Navegador, Postman, Swagger UI):**
  La API expone el puerto `3000:3000`, por lo que desde la máquina anfitriona se accede mediante `http://localhost:3000/api/health` o `http://localhost:3000/api/docs/`.
- **Comunicación Interna entre Contenedores:**
  Dentro de la red bridge de Compose (`shipnow_net`), los contenedores se comunican utilizando los nombres de servicio como nombres de host DNS. La API se conecta a MongoDB mediante:
  `mongodb://mongodb:27017/shipnow` (usando el nombre de servicio `mongodb`, **no** `localhost`).
  El puerto `27017` de MongoDB no se expone al host para garantizar aislamiento y principio de menor privilegio.

#### 5.4 Cookies de Sesión: HTTP Local vs HTTPS en Producción

- En **desarrollo y pruebas locales** (`NODE_ENV=development` o `test`), la cookie `currentUser` se emite con `HttpOnly; SameSite=Lax` sin la bandera `Secure`, permitiendo que funcione sobre `http://localhost:3000`.
- En **producción** (`NODE_ENV=production`), la API fuerza la directiva `Secure; HttpOnly; SameSite=Lax`. Si la API corre en un contenedor detrás de un proxy inverso o balanceador de carga (Nginx, Traefik, AWS ALB), el proxy debe gestionar la terminación TLS/HTTPS y reenviar las cabeceras `X-Forwarded-Proto: https` y `X-Forwarded-For`.

#### 5.5 Persistencia y Permisos de Volúmenes (Windows y Linux)

- Los datos de MongoDB residen en el volumen nombrado `mongo_data` (`/data/db`).
- Los archivos subidos residen en el volumen nombrado `shipnow_uploads` (`/app/uploads`).
- Los logs residen en el volumen nombrado `shipnow_logs` (`/app/logs`).
- **Consideraciones de Permisos:**
  - El contenedor de la API corre bajo el usuario sin privilegios `node` (UID/GID 1000).
  - En Linux, si se usan montajes vinculados (*bind mounts*) en lugar de volúmenes nombrados, el directorio anfitrión debe pertenecer al UID 1000 (`chown -R 1000:1000 ./uploads ./logs`).
  - En Windows con Docker Desktop (WSL 2 backend), los volúmenes nombrados gestionan automáticamente los permisos POSIX de forma transparente, evitando errores de permisos de escritura.

#### 5.6 Particularidades del Apagado Ordenado (*Graceful Shutdown*)

- **Linux / Docker:**
  Cuando Docker detiene un contenedor (`docker compose stop` o `docker compose down`), envía la señal `SIGTERM` al proceso con PID 1 (`tini`), que la propaga a Node.js. Node.js ejecuta el manejador de apagado: deja de aceptar nuevas conexiones HTTP (`server.close()`), espera que las peticiones en curso terminen, desconecta Mongoose (`mongoose.disconnect()`) y drena el logger Winston (`finishLogger()`). Si el proceso no finaliza en el tiempo de gracia (10s por defecto), Docker envía `SIGKILL`.
- **Windows (Consola local / PowerShell):**
  Al presionar `CTRL+C`, Windows emite un evento de consola que Node.js captura como señal `SIGINT`. El manejador de apagado de ShipNow captura tanto `SIGTERM` como `SIGINT`, garantizando la misma secuencia limpia de desconexión y vaciado de logs.
- **Verificación de logs de apagado:**
  En los logs de la API (`docker compose logs api` o en `logs/application.log`), se observan los eventos estructurados correspondientes:
  `{"event":"shutdown_started","level":"info","message":"Señal SIGTERM recibida: iniciando apagado ordenado (graceful shutdown)"}`, luego `http_closed` y `database_disconnected`, y por último
  `{"event":"shutdown_completed","level":"info","message":"Apagado ordenado completado: servidor HTTP y MongoDB cerrados; finalizando registros"}`.

> **Nota sobre disponibilidad local de Docker:** Si Docker no está instalado o en ejecución en la máquina anfitriona (por ejemplo, entornos de desarrollo sin Docker Desktop instalado o con el servicio detenido), la API y todas sus suites de prueba se ejecutan directamente sobre Node.js nativo con MongoDB local en `127.0.0.1:27017`.

### 6. Ejecución de la Suite de Pruebas del Módulo 8

```sh
# Ejecutar solo la suite funcional del Módulo 8 (34 pruebas automatizadas):
npm run test:module8

# Ejecutar las suites de los módulos 6, 7 y 8 en secuencia (igual en PowerShell y Bash):
npm test
```

La suite cubre exhaustivamente los 10 ejes clave:
1. **Health Check (`GET /api/health`):** Comprobación del contrato, uptime, formato ISO 8601 y verificación estricta de no exposición de URIs de MongoDB, credenciales ni rutas del sistema.
2. **Paginación determinista en `/api/users`:** Ordenamiento estricto `{ createdAt: -1, _id: -1 }` con verificación de IDs y desempate, límite por defecto de 50 registros ante más de 55 usuarios sembrados, límite máximo de 100, rechazo de 101 con 400 `INVALID_INPUT_DATA`, rechazo de decimales, negativos, texto, parámetros repetidos y filtros desconocidos, y filtro por rol.
3. **Paginación determinista y filtros en `/api/products`:** Límite máximo de 100, ordenamiento determinista, rechazo de query params inválidos con 400 `INVALID_INPUT_DATA`, y combinación de filtros (`status`, `search`, `minPrice`, `maxPrice`).
4. **Paginación y límites en `/api/orders` y `/api/deliveries`:** Rechazo de `limit` superior a 100 y de filtros no permitidos.
5. **Mitigación de DoS por tamaño de carga útil:** Rechazo de cuerpos JSON masivos (> 1MB) respondiendo HTTP 413 con formato uniforme `{ status: "error", statusCode: 413, message, error }`.
6. **Efectividad de `LOG_LEVEL` en Winston:** Validación de que `LOG_LEVEL=warning` escribe fatal, error y warning pero filtra info, http y debug en `application.log`, mientras `error.log` preserva estrictamente niveles de error (fatal y error); verificación de nivel `http`.
7. **Contratos OpenAPI (Swagger):** Verificación de parámetros `page` y `limit` (tipos, mínimos, máximos, valores predeterminados) y respuesta 400 en `GET /api/users` y `GET /api/products`.
8. **Gestión de Apagado Ordenado (*Graceful Shutdown*):** Verificación de orden (`server.close` -> `mongoose.disconnect` -> `finishLogger` -> `exit(0)`), espera de peticiones en vuelo, descarte de señales repetidas, manejo de errores de cierre con código de salida 1, y temporizador de emergencia (timeout).
9. **Validación de Errores de Arranque en Procesos Aislados:** Procesos hijos independientes sin archivo `.env` que validan fallos limpios al faltar `PORT` o `JWT_SECRET`, rechazo de claves inseguras en producción y rechazo de valores inválidos de `PORT` y `NODE_ENV` sin eco de valores sensibles ni filtración de secretos. Además, un arranque real de `server.js` contra un MongoDB inaccesible comprueba que el log informe la etapa (`conexión a MongoDB`) y el motivo del error (por ejemplo `MongooseServerSelectionError: connect ECONNREFUSED 127.0.0.1:1`) sin exponer la URI ni las credenciales, y que el proceso termine con código 1 sin quedar colgado.
10. **Políticas de Seguridad de Producción:** Bloqueo de `POST /api/mocks/seed`, deshabilitación de `/api/mocks/*`, deshabilitación de `GET /api/loggerTest`, y configuración de `secure: true` en la cookie `currentUser`.

### 7. Variables de entorno, archivos excluidos y servicios externos

#### 7.1 Variables por entorno

La misma aplicación se ejecuta en desarrollo, testing y producción; lo que cambia son los valores de las variables. Ningún valor sensible está escrito en el código: todo se lee desde el entorno y se valida en `src/config/env.config.js` al iniciar.

| Variable | Desarrollo (`npm run dev`) | Testing (`npm test` y suites) | Producción (Docker Compose) | Obligatoria |
|---|---|---|---|---|
| `PORT` | `3000` | La define cada suite | `3000` dentro del contenedor | Sí |
| `NODE_ENV` | `development` | `test` | `production` | Sí |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/shipnow_dev` | Base temporal creada y eliminada por cada suite | `mongodb://mongodb:27017/shipnow_prod` (red interna de Compose) | Sí |
| `JWT_SECRET` | Valor propio en `.env` | Valor ficticio definido por la suite | Valor externo obligatorio (ver 5.1); en producción se rechazan secretos triviales o de menos de 16 caracteres | Sí |
| `JWT_EXPIRES_IN` | `1h` | La define la suite | `1h` | Sí |
| `LOG_LEVEL` | `debug` por defecto | `debug` por defecto | `info` por defecto | No |
| `LOG_DIR` / `UPLOAD_DIR` | `./logs` / `./uploads` | Directorios temporales por suite | `/app/logs` / `/app/uploads` (volúmenes) | No |
| `LOG_MAX_SIZE` / `LOG_MAX_FILES` | Valores de `.env.example` | Valores de la suite | `5242880` / `5` | No |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Solo para `npm run seed:admin` | No se usan | Solo para `npm run seed:admin` | No |

Si falta una variable obligatoria o tiene un valor inválido, la API **no arranca**: muestra qué variable falla y por qué (sin mostrar su valor) y termina con código de salida 1.

**Servicios externos:** la API no consume servicios externos (correo, pagos, almacenamiento en la nube, etc.); su única dependencia es MongoDB, configurada con `MONGODB_URI`. Por eso no hay variables de URLs externas. Si en el futuro se incorpora uno, su URL y credenciales deberán agregarse como variables de entorno, validarse en `env.config.js` y documentarse en `.env.example`.

#### 7.2 Archivos que no deben subirse al repositorio

`.gitignore` excluye estos archivos y `.dockerignore` evita además copiarlos dentro de la imagen:

| Archivo o carpeta | Motivo |
|---|---|
| `.env` y cualquier `.env.*` (excepto `.env.example`) | Contiene secretos y URIs reales |
| `node_modules/` | Se reinstala con `npm ci`; dentro de la imagen se instala con las dependencias de producción |
| `logs/` y `*.log` | Registros generados en ejecución; en Docker viven en el volumen `shipnow_logs_volume` |
| `uploads/` | Documentos y comprobantes subidos por usuarios; en Docker viven en el volumen `shipnow_uploads_volume` |
| `coverage/` y archivos temporales (`tmp/`, `*.tmp`, `*.swp`, `Thumbs.db`, `.DS_Store`) | Resultados y residuos locales |

Sí se suben: `.env.example` (solo con placeholders), `Dockerfile`, `.dockerignore`, `docker-compose.yml`, `package-lock.json`, el código fuente, los tests y este README.

#### 7.3 Logs y uploads

- **Logs:** Winston escribe en consola, en `application.log` (según `LOG_LEVEL`) y en `error.log` (solo `error` y `fatal`), con rotación por tamaño (`LOG_MAX_SIZE`) y cantidad de archivos (`LOG_MAX_FILES`). Los secretos, tokens, hashes y URIs se redactan antes de escribirse. En producción el nivel por defecto es `info`, así que no se registran los mensajes `http` y `debug` de cada petición.
- **Errores de arranque:** si la API no puede iniciar, el log `startup_failed` y la salida de error indican la etapa que falló y el motivo, sin la URI de MongoDB ni credenciales. Ejemplo con MongoDB apagado:
  `[FATAL] No se pudo iniciar ShipNow durante la etapa: conexión a MongoDB.` / `Motivo: MongooseServerSelectionError: connect ECONNREFUSED 127.0.0.1:27017`. Los errores de variables de entorno se informan aparte, con el nombre de cada variable y el motivo, sin sus valores.
- **Uploads:** los archivos se guardan fuera del código, en `UPLOAD_DIR`. Tienen un tamaño máximo de 5 MiB y solo se aceptan los tipos permitidos, validados por extensión, MIME y contenido. Primero pasan por una carpeta temporal y después se mueven a su destino. En Docker se conservan en un volumen aunque el contenedor se recree. Este almacenamiento local sirve para un solo servidor; para escalar a varias réplicas habría que reemplazarlo por un almacenamiento de objetos (ver sección 4).
