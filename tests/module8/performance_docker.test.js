import { expect } from "chai";
import request from "supertest";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import app from "../../src/app.js";
import { userModel } from "../../src/models/user.model.js";
import { productModel } from "../../src/models/product.model.js";
import { orderModel } from "../../src/models/order.model.js";
import { deliveryModel } from "../../src/models/delivery.model.js";
import { USER_ROLES, PRODUCT_STATUS, ERROR_DICTIONARY } from "../../src/constants/index.js";
import { config } from "../../src/config/index.js";
import winston from "winston";
import { logger, configureLogger, finishLogger } from "../../src/config/logger.js";
import { createShutdownHandler } from "../../src/utils/shutdown.js";
import { describeStartupError } from "../../src/utils/startupError.js";
import { usersPaths } from "../../src/docs/paths/users.paths.js";
import { productsPaths } from "../../src/docs/paths/products.paths.js";

const execute = promisify(execFile);

describe("Módulo 8 - Performance, Escalabilidad y Docker", () => {
    const FIXTURE_PASSWORD = "Password123";
    let adminToken;
    let clientToken;
    let driverToken;
    let adminUser;
    let clientUser;
    let driverUser;

    beforeEach(async () => {
        await userModel.deleteMany({});
        await productModel.deleteMany({});
        await orderModel.deleteMany({});
        await deliveryModel.deleteMany({});

        const hashedPassword = await bcrypt.hash(FIXTURE_PASSWORD, 10);

        [adminUser, clientUser, driverUser] = await Promise.all([
            userModel.create({
                first_name: "Admin",
                last_name: "Mod8",
                email: "admin.mod8@shipnow.test",
                password: hashedPassword,
                role: USER_ROLES.ADMIN,
            }),
            userModel.create({
                first_name: "Client",
                last_name: "Mod8",
                email: "client.mod8@shipnow.test",
                password: hashedPassword,
                role: USER_ROLES.USER,
            }),
            userModel.create({
                first_name: "Driver",
                last_name: "Mod8",
                email: "driver.mod8@shipnow.test",
                password: hashedPassword,
                role: USER_ROLES.DRIVER,
            }),
        ]);

        const adminLoginRes = await request(app)
            .post("/api/sessions/login")
            .send({ email: adminUser.email, password: FIXTURE_PASSWORD });
        adminToken = adminLoginRes.headers["set-cookie"][0];

        const clientLoginRes = await request(app)
            .post("/api/sessions/login")
            .send({ email: clientUser.email, password: FIXTURE_PASSWORD });
        clientToken = clientLoginRes.headers["set-cookie"][0];

        const driverLoginRes = await request(app)
            .post("/api/sessions/login")
            .send({ email: driverUser.email, password: FIXTURE_PASSWORD });
        driverToken = driverLoginRes.headers["set-cookie"][0];
    });

    describe("1. Health Check Endpoint (GET /api/health)", () => {
        it("debe responder HTTP 200 con status, environment, uptime y timestamp ISO", async () => {
            const res = await request(app).get("/api/health");
            expect(res.status).to.equal(200);
            expect(res.body).to.have.property("status", "ok");
            expect(res.body).to.have.property("environment", "test");
            expect(res.body).to.have.property("uptime").that.is.a("number");
            expect(res.body.uptime).to.be.at.least(0);
            expect(res.body).to.have.property("timestamp").that.is.a("string");
            expect(new Date(res.body.timestamp).toISOString()).to.equal(res.body.timestamp);
        });

        it("no debe exponer URIs de MongoDB, credenciales ni rutas del sistema", async () => {
            const res = await request(app).get("/api/health");
            const responseText = JSON.stringify(res.body);
            expect(responseText).to.not.include("mongodb");
            expect(responseText).to.not.include("secret");
            expect(responseText).to.not.include("password");
            expect(responseText).to.not.include(":\\");
            expect(responseText).to.not.include("/Users/");
            expect(responseText).to.not.include("/home/");
        });
    });

    describe("2. Paginación determinista y límites en Usuarios (GET /api/users)", () => {
        it("debe ordenar de forma estrictamente determinista por { createdAt: -1, _id: -1 } verificando IDs y desempate", async () => {
            const hashedPassword = await bcrypt.hash(FIXTURE_PASSWORD, 10);

            // Fixtures con timestamps explícitos y desempates conocidos.
            // Se usan fechas futuras fijas para que sean más recientes que los usuarios
            // creados en beforeEach (admin, cliente y repartidor, con fecha actual).
            const t1 = new Date("2099-02-01T10:00:00.000Z");
            const t2 = new Date("2099-02-02T10:00:00.000Z");
            const t3 = new Date("2099-02-03T10:00:00.000Z"); // Más reciente

            const idA = new mongoose.Types.ObjectId("6afa00000000000000000001");
            const idB = new mongoose.Types.ObjectId("6afa00000000000000000002");
            const idC = new mongoose.Types.ObjectId("6afa00000000000000000003");
            const idD = new mongoose.Types.ObjectId("6afa00000000000000000004"); // id mayor para desempate en t2

            await userModel.collection.insertMany([
                { _id: idA, first_name: "A", last_name: "Test", email: "a@test.com", password: hashedPassword, role: "user", createdAt: t1, updatedAt: t1 },
                { _id: idB, first_name: "B", last_name: "Test", email: "b@test.com", password: hashedPassword, role: "user", createdAt: t2, updatedAt: t2 },
                { _id: idD, first_name: "D", last_name: "Test", email: "d@test.com", password: hashedPassword, role: "user", createdAt: t2, updatedAt: t2 },
                { _id: idC, first_name: "C", last_name: "Test", email: "c@test.com", password: hashedPassword, role: "user", createdAt: t3, updatedAt: t3 },
            ]);

            const res = await request(app)
                .get("/api/users?limit=4")
                .set("Cookie", adminToken);

            expect(res.status).to.equal(200);
            const returnedIds = res.body.payload.map((u) => u.id);

            // El orden esperado según { createdAt: -1, _id: -1 }:
            // 1. idC (t3 más reciente)
            // 2. idD (t2, pero idD > idB)
            // 3. idB (t2, idB < idD)
            // 4. idA (t1 más antiguo)
            expect(returnedIds.slice(0, 4)).to.deep.equal([
                idC.toString(),
                idD.toString(),
                idB.toString(),
                idA.toString(),
            ]);

            // Comprobar que contraseñas y hashes nunca se exponen
            for (const user of res.body.payload) {
                expect(user).to.not.have.property("password");
                expect(user).to.not.have.property("passwordHash");
            }
        });

        it("debe aplicar el límite predeterminado de 50 registros al sembrar más de 50 usuarios", async () => {
            const hashedPassword = await bcrypt.hash(FIXTURE_PASSWORD, 10);
            const bulkUsers = [];
            const baseTime = new Date("2026-01-01T00:00:00.000Z").getTime();

            for (let i = 1; i <= 55; i++) {
                bulkUsers.push({
                    first_name: `BulkUser${i}`,
                    last_name: "Test",
                    email: `bulkuser${i}.mod8@shipnow.test`,
                    password: hashedPassword,
                    role: USER_ROLES.USER,
                    createdAt: new Date(baseTime + i * 1000),
                    updatedAt: new Date(baseTime + i * 1000),
                });
            }
            await userModel.collection.insertMany(bulkUsers);

            // Llamada sin query: debe aplicar el límite por defecto de 50
            const resPage1 = await request(app)
                .get("/api/users")
                .set("Cookie", adminToken);

            expect(resPage1.status).to.equal(200);
            expect(resPage1.body.payload).to.have.lengthOf(50);

            // Página 2 con límite 50: debe devolver los 8 restantes (55 + 3 iniciales = 58 total)
            const resPage2 = await request(app)
                .get("/api/users?page=2&limit=50")
                .set("Cookie", adminToken);

            expect(resPage2.status).to.equal(200);
            expect(resPage2.body.payload).to.have.lengthOf(8);

            // Cero superposición de IDs entre páginas
            const ids1 = new Set(resPage1.body.payload.map((u) => u.id));
            const ids2 = resPage2.body.payload.map((u) => u.id);
            for (const id of ids2) {
                expect(ids1.has(id)).to.be.false;
            }
        });

        it("debe admitir el límite máximo permitido de 100 y rechazar 101 con 400", async () => {
            const resOk = await request(app)
                .get("/api/users?limit=100")
                .set("Cookie", adminToken);
            expect(resOk.status).to.equal(200);

            const resOver = await request(app)
                .get("/api/users?limit=101")
                .set("Cookie", adminToken);
            expect(resOver.status).to.equal(400);
            expect(resOver.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
        });

        it("debe rechazar decimales, valores negativos, texto y parámetros repetidos con 400", async () => {
            const testQueries = [
                "/api/users?page=1.5",
                "/api/users?limit=10.5",
                "/api/users?page=-1",
                "/api/users?limit=-10",
                "/api/users?page=0",
                "/api/users?limit=0",
                "/api/users?page=primera",
                "/api/users?limit=muchos",
                "/api/users?page=1&page=2",
                "/api/users?limit=10&limit=20",
                "/api/users?filtroDesconocido=test",
            ];

            for (const query of testQueries) {
                const res = await request(app).get(query).set("Cookie", adminToken);
                expect(res.status).to.equal(400);
                expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
            }
        });

        it("debe filtrar correctamente por rol cuando se solicita", async () => {
            const res = await request(app)
                .get("/api/users?role=driver")
                .set("Cookie", adminToken);

            expect(res.status).to.equal(200);
            expect(res.body.payload).that.is.an("array");
            for (const user of res.body.payload) {
                expect(user.role).to.equal(USER_ROLES.DRIVER);
            }
        });
    });

    describe("3. Paginación determinista y filtros en Productos (GET /api/products)", () => {
        beforeEach(async () => {
            const baseTime = new Date("2026-03-01T00:00:00.000Z").getTime();
            const bulkProducts = [];
            for (let i = 1; i <= 55; i++) {
                bulkProducts.push({
                    name: `Producto ${i.toString().padStart(2, "0")}`,
                    description: `Descripción del producto ${i}`,
                    price: 100 * i,
                    stock: i,
                    status: i % 2 === 0 ? PRODUCT_STATUS.AVAILABLE : PRODUCT_STATUS.OUT_OF_STOCK,
                    createdAt: new Date(baseTime + i * 1000),
                    updatedAt: new Date(baseTime + i * 1000),
                });
            }
            await productModel.collection.insertMany(bulkProducts);
        });

        it("debe aplicar el límite por defecto de 50 productos y orden determinista { createdAt: -1, _id: -1 }", async () => {
            const res = await request(app).get("/api/products");
            expect(res.status).to.equal(200);
            expect(res.body.payload).to.have.lengthOf(50);

            // El primer elemento debe ser el producto 55 (más reciente)
            expect(res.body.payload[0].name).to.equal("Producto 55");

            // Página 2: debe traer los 5 restantes sin superposición
            const resPage2 = await request(app).get("/api/products?page=2&limit=50");
            expect(resPage2.status).to.equal(200);
            expect(resPage2.body.payload).to.have.lengthOf(5);

            const names1 = new Set(res.body.payload.map((p) => p.name));
            for (const p of resPage2.body.payload) {
                expect(names1.has(p.name)).to.be.false;
            }
        });

        it("debe rechazar parámetros de paginación inválidos en productos con 400", async () => {
            const invalidQueries = [
                "/api/products?limit=101",
                "/api/products?limit=0",
                "/api/products?limit=-5",
                "/api/products?page=0",
                "/api/products?page=-1",
                "/api/products?page=2.5",
                "/api/products?page=abc",
                "/api/products?page=1&page=2",
                "/api/products?campoNoPermitido=invalido",
            ];

            for (const q of invalidQueries) {
                const res = await request(app).get(q);
                expect(res.status).to.equal(400);
                expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
            }
        });

        it("debe combinar filtros de precio, estado y búsqueda con paginación acotada", async () => {
            const res = await request(app).get(
                "/api/products?status=available&minPrice=2000&maxPrice=4000&search=Producto&page=1&limit=5"
            );
            expect(res.status).to.equal(200);
            expect(res.body.payload.length).to.be.at.most(5);
            for (const p of res.body.payload) {
                expect(p.status).to.equal(PRODUCT_STATUS.AVAILABLE);
                expect(p.price).to.be.at.least(2000);
                expect(p.price).to.be.at.most(4000);
                expect(p.name).to.include("Producto");
            }
        });
    });

    describe("4. Paginación y límites en Pedidos y Entregas", () => {
        it("debe rechazar limit superior a 100 en pedidos con 400 INVALID_INPUT_DATA", async () => {
            const res = await request(app)
                .get("/api/orders?limit=150")
                .set("Cookie", adminToken);
            expect(res.status).to.equal(400);
            expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
        });

        it("debe rechazar filtros no permitidos en pedidos con 400 INVALID_INPUT_DATA", async () => {
            const res = await request(app)
                .get("/api/orders?campoDesconocido=test")
                .set("Cookie", adminToken);
            expect(res.status).to.equal(400);
            expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
        });

        it("debe rechazar limit superior a 100 en entregas con 400 INVALID_INPUT_DATA", async () => {
            const res = await request(app)
                .get("/api/deliveries?limit=200")
                .set("Cookie", adminToken);
            expect(res.status).to.equal(400);
            expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
        });
    });

    describe("5. Protección contra DoS y Límites de Payload", () => {
        it("debe rechazar peticiones con cuerpo JSON superior a 1MB con HTTP 413 y formato uniforme", async () => {
            const largeData = "x".repeat(1.2 * 1024 * 1024);
            const res = await request(app)
                .post("/api/sessions/login")
                .set("Content-Type", "application/json")
                .send(`{"email":"admin@test.com","large":"${largeData}"}`);

            expect(res.status).to.equal(413);
            expect(res.body.status).to.equal("error");
            expect(res.body.statusCode).to.equal(413);
            expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INVALID_INPUT_DATA.code);
            expect(res.body.message).to.equal("El tamaño de la petición supera el límite permitido");
        });
    });

    describe("6. Verificación efectiva de LOG_LEVEL en Winston", () => {
        let testLogDir;

        beforeEach(async () => {
            testLogDir = await mkdtemp(join(tmpdir(), "shipnow-log-test-"));
        });

        afterEach(async () => {
            await finishLogger();
            if (testLogDir) {
                await rm(testLogDir, { recursive: true, force: true });
            }
        });

        it("debe escribir únicamente niveles hasta warning cuando LOG_LEVEL=warning y preservar error.log", async () => {
            configureLogger({
                nodeEnv: "development",
                logLevel: "warning",
                logDir: testLogDir,
                maxSize: 1048576,
                maxFiles: 3,
            });

            const { logger } = await import("../../src/config/logger.js");

            // Emitir logs de todos los niveles
            logger.fatal("Mensaje fatal de prueba");
            logger.error("Mensaje error de prueba");
            logger.warning("Mensaje warning de prueba");
            logger.info("Mensaje info que NO debe registrarse");
            logger.http("Mensaje http que NO debe registrarse");
            logger.debug("Mensaje debug que NO debe registrarse");

            await finishLogger();

            const appLog = await readFile(join(testLogDir, "combined.log"), "utf8");
            const errLog = await readFile(join(testLogDir, "error.log"), "utf8");

            // combined.log debe contener fatal, error, warning
            expect(appLog).to.include("Mensaje fatal de prueba");
            expect(appLog).to.include("Mensaje error de prueba");
            expect(appLog).to.include("Mensaje warning de prueba");

            // combined.log debe haber filtrado info, http, debug
            expect(appLog).to.not.include("Mensaje info que NO debe registrarse");
            expect(appLog).to.not.include("Mensaje http que NO debe registrarse");
            expect(appLog).to.not.include("Mensaje debug que NO debe registrarse");

            // error.log registra exclusivamente fatal y error
            expect(errLog).to.include("Mensaje fatal de prueba");
            expect(errLog).to.include("Mensaje error de prueba");
            expect(errLog).to.not.include("Mensaje warning de prueba");
            expect(errLog).to.not.include("Mensaje info");
        });

        it("debe registrar nivel http cuando LOG_LEVEL=http y filtrar debug", async () => {
            configureLogger({
                nodeEnv: "development",
                logLevel: "http",
                logDir: testLogDir,
                maxSize: 1048576,
                maxFiles: 3,
            });

            const { logger } = await import("../../src/config/logger.js");

            logger.http("Mensaje HTTP registrado");
            logger.debug("Mensaje debug omitido");

            await finishLogger();

            const appLog = await readFile(join(testLogDir, "combined.log"), "utf8");
            expect(appLog).to.include("Mensaje HTTP registrado");
            expect(appLog).to.not.include("Mensaje debug omitido");
        });

        it("debe escribir en consola solo en desarrollo y siempre en combined.log y error.log", () => {
            const consoleCount = () => logger.transports.filter((t) => t instanceof winston.transports.Console).length;
            const fileNames = () => logger.transports
                .filter((t) => t instanceof winston.transports.File)
                .map((t) => t.filename)
                .sort();

            for (const nodeEnv of ["production", "test"]) {
                configureLogger({ nodeEnv, logDir: testLogDir, maxSize: 1048576, maxFiles: 3 });
                expect(consoleCount(), `consola en ${nodeEnv}`).to.equal(0);
                expect(fileNames()).to.deep.equal(["combined.log", "error.log"]);
            }

            configureLogger({ nodeEnv: "development", logDir: testLogDir, maxSize: 1048576, maxFiles: 3 });
            expect(consoleCount(), "consola en development").to.equal(1);
            expect(fileNames()).to.deep.equal(["combined.log", "error.log"]);
        });
    });

    describe("7. Verificación de Contratos OpenAPI (Swagger)", () => {
        it("debe documentar 'page', 'limit' y 'role' con sus restricciones en GET /api/users", () => {
            const params = usersPaths["/api/users"].get.parameters;
            expect(params).to.be.an("array");

            const pageParam = params.find((p) => p.name === "page");
            expect(pageParam).to.exist;
            expect(pageParam.schema.type).to.equal("integer");
            expect(pageParam.schema.minimum).to.equal(1);
            expect(pageParam.schema.maximum).to.equal(10000);
            expect(pageParam.schema.default).to.equal(1);

            const limitParam = params.find((p) => p.name === "limit");
            expect(limitParam).to.exist;
            expect(limitParam.schema.type).to.equal("integer");
            expect(limitParam.schema.minimum).to.equal(1);
            expect(limitParam.schema.maximum).to.equal(100);
            expect(limitParam.schema.default).to.equal(50);

            const roleParam = params.find((p) => p.name === "role");
            expect(roleParam).to.exist;
            expect(roleParam.schema.enum).to.deep.equal(["user", "admin", "driver"]);

            expect(usersPaths["/api/users"].get.responses).to.have.property("400");
        });

        it("debe documentar 'page' y 'limit' con sus restricciones en GET /api/products", () => {
            const params = productsPaths["/api/products"].get.parameters;
            expect(params).to.be.an("array");

            const pageParam = params.find((p) => p.name === "page");
            expect(pageParam).to.exist;
            expect(pageParam.schema.type).to.equal("integer");
            expect(pageParam.schema.minimum).to.equal(1);
            expect(pageParam.schema.default).to.equal(1);

            const limitParam = params.find((p) => p.name === "limit");
            expect(limitParam).to.exist;
            expect(limitParam.schema.type).to.equal("integer");
            expect(limitParam.schema.minimum).to.equal(1);
            expect(limitParam.schema.maximum).to.equal(100);
            expect(limitParam.schema.default).to.equal(50);
        });
    });

    describe("8. Gestión de Apagado Ordenado (Graceful Shutdown)", () => {
        it("debe completar el apagado normal en orden: server -> mongoose -> logger -> exit(0)", async () => {
            const calls = [];
            const mockServer = {
                close: (cb) => {
                    calls.push("server.close");
                    cb();
                },
            };
            const mockMongoose = {
                connection: { readyState: 1 },
                disconnect: async () => {
                    calls.push("mongoose.disconnect");
                },
            };
            const mockFinishLogger = async () => {
                calls.push("finishLogger");
            };

            let exitedCode = null;
            const shutdown = createShutdownHandler({
                server: mockServer,
                mongoose: mockMongoose,
                logger: { info: () => { }, error: () => { }, warning: () => { } },
                finishLogger: mockFinishLogger,
                timeoutMs: 5000,
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            await shutdown("SIGTERM");

            expect(calls).to.deep.equal(["server.close", "mongoose.disconnect", "finishLogger"]);
            expect(exitedCode).to.equal(0);
        });

        it("debe registrar el cierre exitoso antes de finalizar el logger y no escribir logs después", async () => {
            const events = [];
            let loggerClosed = false;
            const record = (level) => (message, meta) => {
                events.push({ level, event: meta?.event, afterClose: loggerClosed });
            };
            let exitedCode = null;
            const shutdown = createShutdownHandler({
                server: { close: (cb) => cb() },
                mongoose: { connection: { readyState: 1 }, disconnect: async () => { } },
                logger: { info: record("info"), error: record("error"), warning: record("warning") },
                finishLogger: async () => {
                    loggerClosed = true;
                },
                timeoutMs: 5000,
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            await shutdown("SIGTERM");

            expect(events.map((e) => e.event)).to.include("shutdown_completed");
            expect(events.filter((e) => e.afterClose)).to.deep.equal([]);
            expect(exitedCode).to.equal(0);
        });

        it("debe esperar a que finalicen las peticiones en curso antes de cerrar los recursos", async () => {
            let requestFinished = false;
            const calls = [];

            const mockServer = {
                close: (cb) => {
                    // Simular petición en vuelo que tarda 30ms
                    setTimeout(() => {
                        requestFinished = true;
                        calls.push("server.closed_after_inflight_request");
                        cb();
                    }, 30);
                },
            };
            const mockMongoose = {
                connection: { readyState: 1 },
                disconnect: async () => {
                    expect(requestFinished).to.be.true;
                    calls.push("mongoose.disconnect");
                },
            };

            let exitedCode = null;
            const shutdown = createShutdownHandler({
                server: mockServer,
                mongoose: mockMongoose,
                logger: { info: () => { }, error: () => { }, warning: () => { } },
                finishLogger: async () => { },
                timeoutMs: 5000,
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            await shutdown("SIGINT");
            expect(requestFinished).to.be.true;
            expect(exitedCode).to.equal(0);
        });

        it("debe ignorar señales repetidas mientras el apagado está en progreso", async () => {
            let serverCloseCalls = 0;
            const mockServer = {
                close: (cb) => {
                    serverCloseCalls++;
                    setTimeout(cb, 50);
                },
            };

            let warningsCount = 0;
            const mockLogger = {
                info: () => { },
                error: () => { },
                warning: () => {
                    warningsCount++;
                },
            };

            let exitedCode = null;
            const shutdown = createShutdownHandler({
                server: mockServer,
                mongoose: { connection: { readyState: 0 } },
                logger: mockLogger,
                finishLogger: async () => { },
                timeoutMs: 5000,
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            // Disparar dos señales concurrentemente
            const p1 = shutdown("SIGTERM");
            const p2 = shutdown("SIGTERM");
            await Promise.all([p1, p2]);

            expect(serverCloseCalls).to.equal(1);
            expect(warningsCount).to.equal(1);
            expect(exitedCode).to.equal(0);
        });

        it("debe reportar salida con código 1 cuando falla el cierre de un recurso", async () => {
            const mockServer = {
                close: (cb) => cb(new Error("Error simulado de socket al cerrar")),
            };

            let loggedErrors = 0;
            const mockLogger = {
                info: () => { },
                error: () => {
                    loggedErrors++;
                },
                warning: () => { },
            };

            let exitedCode = null;
            const shutdown = createShutdownHandler({
                server: mockServer,
                mongoose: { connection: { readyState: 0 } },
                logger: mockLogger,
                finishLogger: async () => { },
                timeoutMs: 5000,
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            await shutdown("SIGTERM");
            expect(loggedErrors).to.be.at.least(1);
            expect(exitedCode).to.equal(1);
        });

        it("debe forzar terminación del proceso con exit(1) ante un recurso bloqueado que supera el timeout", async () => {
            let exitedCode = null;

            // Servidor que nunca llama a su callback
            const hangingServer = {
                close: () => { },
            };

            const shutdown = createShutdownHandler({
                server: hangingServer,
                mongoose: { connection: { readyState: 0 } },
                logger: { info: () => { }, error: () => { }, warning: () => { } },
                finishLogger: async () => { },
                timeoutMs: 50, // Timeout corto para test
                exitProcess: (code) => {
                    exitedCode = code;
                },
            });

            shutdown("SIGTERM");

            // Esperar a que el timeout de emergencia se dispare
            await new Promise((r) => setTimeout(r, 100));
            expect(exitedCode).to.equal(1);
        });
    });

    describe("9. Validación de Errores de Arranque en Procesos Aislados", () => {
        let tempIsolatedDir;

        // URL absoluta del módulo: el proceso hijo corre en un directorio temporal
        // (sin .env), así que una ruta relativa se resolvería contra ese directorio.
        const envConfigUrl = new URL("../../src/config/env.config.js", import.meta.url).href;
        const isolatedImportScript = () => `
            import(${JSON.stringify(envConfigUrl)}).catch(e => {
                process.stderr.write(e.message);
                process.exit(1);
            });
        `;
        // Entorno mínimo del hijo: logs y uploads en el directorio temporal (nunca en el
        // proyecto) y SystemRoot en Windows, que Node necesita para arrancar.
        const isolatedEnv = (vars) => ({
            ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
            LOG_DIR: join(tempIsolatedDir, "logs"),
            UPLOAD_DIR: join(tempIsolatedDir, "uploads"),
            ...vars,
        });

        beforeEach(async () => {
            tempIsolatedDir = await mkdtemp(join(tmpdir(), "shipnow-isolated-test-"));
        });

        afterEach(async () => {
            if (tempIsolatedDir) {
                await rm(tempIsolatedDir, { recursive: true, force: true });
            }
        });

        it("debe fallar y señalar que PORT es obligatoria sin filtrar secretos cuando PORT está ausente", async () => {
            const script = isolatedImportScript();
            let failed = null;
            try {
                await execute(process.execPath, ["--input-type=module", "-e", script], {
                    cwd: tempIsolatedDir,
                    env: isolatedEnv({
                        NODE_ENV: "test",
                        MONGODB_URI: "mongodb://127.0.0.1:27017/dummy_test",
                        JWT_SECRET: "test-secret-min-16-chars",
                        // PORT deliberadamente omitido
                    }),
                });
            } catch (err) {
                failed = err;
            }

            expect(failed).to.exist;
            expect(failed.code).to.equal(1);
            expect(failed.stderr).to.include("PORT es obligatoria");
            expect(failed.stderr).to.not.include("test-secret-min-16-chars");
        });

        it("debe fallar y señalar que JWT_SECRET es obligatoria sin filtrar secretos cuando falta", async () => {
            const script = isolatedImportScript();
            let failed = null;
            try {
                await execute(process.execPath, ["--input-type=module", "-e", script], {
                    cwd: tempIsolatedDir,
                    env: isolatedEnv({
                        PORT: "3099",
                        NODE_ENV: "test",
                        MONGODB_URI: "mongodb://127.0.0.1:27017/dummy_test",
                        // JWT_SECRET deliberadamente omitido
                    }),
                });
            } catch (err) {
                failed = err;
            }

            expect(failed).to.exist;
            expect(failed.code).to.equal(1);
            expect(failed.stderr).to.include("JWT_SECRET es obligatoria");
        });

        it("debe rechazar secretos inseguros o por defecto en producción sin exponer el valor", async () => {
            const sensitiveFictitiousMarker = "MARKER_SECRET_FICTICIO_12345";
            const shortMarkerSecret = "MKR_FICT_0001"; // 13 caracteres: inválido en producción
            const script = isolatedImportScript();
            let failed = null;
            try {
                await execute(process.execPath, ["--input-type=module", "-e", script], {
                    cwd: tempIsolatedDir,
                    env: isolatedEnv({
                        PORT: "3099",
                        NODE_ENV: "production",
                        MONGODB_URI: "mongodb://127.0.0.1:27017/dummy_prod",
                        JWT_SECRET: "secret", // Clave insegura rechazada en prod
                    }),
                });
            } catch (err) {
                failed = err;
            }

            expect(failed).to.exist;
            expect(failed.code).to.equal(1);
            expect(failed.stderr).to.include("JWT_SECRET no puede usar valores por defecto o inseguros");

            // Un secreto corto con un marcador ficticio: debe rechazarse por longitud
            // sin que el valor aparezca en el mensaje.
            let failedShort = null;
            try {
                await execute(process.execPath, ["--input-type=module", "-e", script], {
                    cwd: tempIsolatedDir,
                    env: isolatedEnv({
                        PORT: "3099",
                        NODE_ENV: "production",
                        MONGODB_URI: "mongodb://127.0.0.1:27017/dummy_prod",
                        JWT_SECRET: shortMarkerSecret,
                    }),
                });
            } catch (err) {
                failedShort = err;
            }
            expect(failedShort).to.exist;
            expect(failedShort.code).to.equal(1);
            expect(failedShort.stderr).to.include("JWT_SECRET en producción debe tener al menos 16 caracteres");
            expect(failedShort.stderr).to.not.include(shortMarkerSecret);
            expect(failedShort.stderr).to.not.include(sensitiveFictitiousMarker);
        });

        it("debe rechazar valores inválidos de PORT y NODE_ENV sin eco de valores recibidos", async () => {
            const rawBogusPort = "PUERTO_INVENTADO_999999";
            const rawBogusEnv = "ENTORNO_INVENTADO_SUPERHEROE";
            const script = isolatedImportScript();
            let failed = null;
            try {
                await execute(process.execPath, ["--input-type=module", "-e", script], {
                    cwd: tempIsolatedDir,
                    env: isolatedEnv({
                        PORT: rawBogusPort,
                        NODE_ENV: rawBogusEnv,
                        MONGODB_URI: "mongodb://127.0.0.1:27017/dummy_test",
                        JWT_SECRET: "valid-secret-key-16-chars",
                    }),
                });
            } catch (err) {
                failed = err;
            }

            expect(failed).to.exist;
            expect(failed.code).to.equal(1);
            expect(failed.stderr).to.include("PORT tiene un valor inválido");
            expect(failed.stderr).to.include("NODE_ENV es obligatorio");

            // Comprobar que NO se imprimió el valor recibido
            expect(failed.stderr).to.not.include(rawBogusPort);
            expect(failed.stderr).to.not.include(rawBogusEnv);
        });

        it("describeStartupError debe conservar tipo, código y motivo ocultando URIs y credenciales", () => {
            const uri = "mongodb://usuario_ficticio:CLAVE_FICTICIA_SECRETA@cluster-ficticio.example.net/shipnow";
            const error = new Error(`Fallo de autenticación al conectar con ${uri} (bad auth)`);
            error.name = "MongoServerError";
            error.code = 18;

            const described = describeStartupError(error, { secrets: [uri] });

            expect(described.name).to.equal("MongoServerError");
            expect(described.code).to.equal("18");
            expect(described.reason).to.include("Fallo de autenticación");
            expect(described.reason).to.include("bad auth");
            expect(described.reason).to.not.include("CLAVE_FICTICIA_SECRETA");
            expect(described.reason).to.not.include("usuario_ficticio");
            expect(described.reason).to.not.include("mongodb://");

            const embedded = describeStartupError(new Error("conexión rechazada: mongodb+srv://otro:clave_x@host.example/db"));
            expect(embedded.reason).to.include("[URI oculta]");
            expect(embedded.reason).to.not.include("clave_x");
            expect(describeStartupError(undefined).reason).to.equal("sin detalle");
        });

        it("debe informar etapa y motivo cuando MongoDB no está disponible, sin exponer la URI y terminando con código 1", async function () {
            // La selección de servidor de Mongoose espera hasta 10 s antes de fallar.
            this.timeout(40000);
            const serverPath = fileURLToPath(new URL("../../src/server.js", import.meta.url));
            const unreachableUri = "mongodb://usuario_ficticio:CLAVE_FICTICIA_SECRETA@127.0.0.1:1/shipnow_inaccesible";

            let failed = null;
            try {
                await execute(process.execPath, [serverPath], {
                    cwd: tempIsolatedDir,
                    timeout: 30000, // si el proceso quedara colgado, se lo termina y el test falla
                    env: isolatedEnv({
                        PORT: "3097",
                        NODE_ENV: "test",
                        MONGODB_URI: unreachableUri,
                        JWT_SECRET: "test-secret-min-16-chars",
                        LOG_LEVEL: "info",
                    }),
                });
            } catch (err) {
                failed = err;
            }

            expect(failed, "el arranque debía fallar").to.exist;
            expect(failed.killed, "el proceso no debe quedar colgado").to.not.equal(true);
            expect(failed.code).to.equal(1);
            expect(failed.stderr).to.include("etapa: conexión a MongoDB");
            expect(failed.stderr).to.include("MongooseServerSelectionError");
            expect(failed.stderr).to.match(/Motivo: .+/);
            // En test la consola de Winston está desactivada: el evento queda en combined.log y error.log.
            const combinedLog = await readFile(join(tempIsolatedDir, "logs", "combined.log"), "utf8");
            const errorLog = await readFile(join(tempIsolatedDir, "logs", "error.log"), "utf8");
            expect(combinedLog).to.include('"event":"startup_failed"');
            expect(errorLog).to.include('"event":"startup_failed"');
            expect(combinedLog).to.include("conexión a MongoDB");
            const output = `${failed.stdout}\n${failed.stderr}\n${combinedLog}\n${errorLog}`;
            expect(output).to.not.include("CLAVE_FICTICIA_SECRETA");
            expect(output).to.not.include("usuario_ficticio");
            expect(output).to.not.include(unreachableUri);
        });
    });

    describe("10. Políticas de Seguridad de Entorno de Producción", () => {
        it("debe bloquear la siembra de base de datos (POST /api/mocks/seed) en producción", async () => {
            const originalEnv = process.env.NODE_ENV;
            try {
                process.env.NODE_ENV = "production";

                const res = await request(app)
                    .post("/api/mocks/seed")
                    .set("Cookie", adminToken)
                    .send({ qty: 5 });

                expect(res.status).to.equal(403);
                expect(res.body.error.code).to.equal(ERROR_DICTIONARY.SEED_FORBIDDEN_IN_PRODUCTION.code);
            } finally {
                process.env.NODE_ENV = originalEnv;
            }
        });

        it("debe deshabilitar los endpoints de mocks en memoria en entorno de producción", async () => {
            const originalEnv = process.env.NODE_ENV;
            try {
                process.env.NODE_ENV = "production";

                const endpoints = [
                    "/api/mocks/users",
                    "/api/mocks/drivers",
                    "/api/mocks/orders",
                    "/api/mocks/deliveries",
                ];

                for (const ep of endpoints) {
                    const res = await request(app).get(ep);
                    expect(res.status).to.equal(403);
                    expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INSUFFICIENT_PERMISSIONS.code);
                }
            } finally {
                process.env.NODE_ENV = originalEnv;
            }
        });

        it("debe deshabilitar GET /api/loggerTest en entorno de producción", async () => {
            const originalEnv = process.env.NODE_ENV;
            try {
                process.env.NODE_ENV = "production";

                const res = await request(app)
                    .get("/api/loggerTest")
                    .set("Cookie", adminToken);

                expect(res.status).to.equal(403);
                expect(res.body.error.code).to.equal(ERROR_DICTIONARY.INSUFFICIENT_PERMISSIONS.code);
            } finally {
                process.env.NODE_ENV = originalEnv;
            }
        });

        it("debe configurar secure: true en la cookie de sesión cuando NODE_ENV es production", async () => {
            const originalEnv = process.env.NODE_ENV;
            try {
                process.env.NODE_ENV = "production";

                const res = await request(app)
                    .post("/api/sessions/login")
                    .send({ email: adminUser.email, password: FIXTURE_PASSWORD });

                expect(res.status).to.equal(200);
                const cookie = res.headers["set-cookie"][0];
                expect(cookie.toLowerCase()).to.include("secure");
                expect(cookie.toLowerCase()).to.include("httponly");
            } finally {
                process.env.NODE_ENV = originalEnv;
            }
        });
    });
});
