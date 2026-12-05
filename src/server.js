// Importación dinámica: permite capturar fallos de validación de configuración.
import { logger, finishLogger } from "./config/logger.js";
import { createShutdownHandler } from "./utils/shutdown.js";
import { describeStartupError } from "./utils/startupError.js";

// Etapa en curso: permite indicar en qué paso falló el arranque.
let startupStage = "validación de configuración";

try {
    const { config } = await import("./config/index.js");
    startupStage = "preparación del almacenamiento de archivos";
    const { initStorage } = await import("./utils/storage.js");
    await initStorage();
    startupStage = "carga de la aplicación";
    const { default: app } = await import("./app.js");
    startupStage = "conexión a MongoDB";
    const { connectDB } = await import("./config/database.js");
    await connectDB();
    startupStage = "inicio del servidor HTTP";
    const mongoose = (await import("mongoose")).default;

    const server = app.listen(config.PORT, () => {
        logger.info("Servidor ShipNow iniciado", {
            event: "server_started",
            port: config.PORT,
            environment: config.NODE_ENV,
        });
    });

    const shutdown = createShutdownHandler({
        server,
        mongoose,
        logger,
        finishLogger,
        timeoutMs: 10000,
        exitProcess: (code) => process.exit(code),
    });

    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));

    server.on("error", async (err) => {
        logger.fatal("No se pudo abrir el servidor HTTP", { event: "http_start_failed", error: err?.message });
        process.stderr.write(`\n[FATAL] No se pudo abrir el servidor HTTP: ${err?.code || err?.message || "error desconocido"}\n\n`);
        await finishLogger();
        if (mongoose.connection && mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
        process.exitCode = 1;
    });
} catch (error) {
    if (error?.name === "EnvValidationError" || Array.isArray(error?.validationErrors)) {
        const details = error.validationErrors || [error.message];
        logger.fatal("Fallo de validación de variables de entorno al iniciar", {
            event: "configuration_failed",
            reasons: details,
        });
        process.stderr.write(
            `\n[FATAL] Error de configuración de variables de entorno al iniciar:\n - ${details.join("\n - ")}\nVerificá tu archivo .env contra .env.example.\n\n`
        );
    } else {
        // Motivo real del fallo (tipo, código y mensaje) sin la URI ni credenciales.
        const { name, code, reason } = describeStartupError(error, {
            secrets: [process.env.MONGODB_URI, process.env.JWT_SECRET],
        });
        const detail = `${name}${code ? ` [${code}]` : ""}: ${reason}`;
        logger.fatal(`No se pudo iniciar ShipNow durante la etapa: ${startupStage}`, {
            event: "startup_failed",
            stage: startupStage,
            errorName: name,
            errorCode: code,
            reason,
        });
        process.stderr.write(
            `\n[FATAL] No se pudo iniciar ShipNow durante la etapa: ${startupStage}.\nMotivo: ${detail}\n\n`
        );
    }
    await finishLogger();
    try {
        const mongoose = (await import("mongoose")).default;
        if (mongoose.connection && mongoose.connection.readyState !== 0) {
            await mongoose.disconnect();
        }
    } catch {
        // Ignorar fallos de desconexión si Mongoose no llegó a conectarse
    }
    process.exitCode = 1;
}
