/**
 * Módulo de Gestión de Apagado Ordenado (Graceful Shutdown) para ShipNow API.
 * Garantiza un cierre ordenado de conexiones HTTP, base de datos y logging,
 * con protección contra señales duplicadas y un límite temporal real que previene
 * procesos colgados.
 */
export function createShutdownHandler({
    server,
    mongoose,
    logger,
    finishLogger,
    timeoutMs = 10000,
    exitProcess = (code) => process.exit(code),
}) {
    let isShuttingDown = false;
    let forceTimer = null;

    return async function shutdown(signal = "SIGTERM") {
        // Protección contra señales repetidas mientras el apagado está en progreso
        if (isShuttingDown) {
            if (logger?.warning) {
                logger.warning(`Señal ${signal} recibida mientras el apagado está en curso. Señal repetida ignorada.`, {
                    event: "shutdown_repeated_signal",
                    signal,
                });
            }
            return;
        }
        isShuttingDown = true;

        if (logger?.info) {
            logger.info(`Señal ${signal} recibida: iniciando apagado ordenado (graceful shutdown)`, {
                event: "shutdown_started",
                signal,
            });
        }

        // Límite de apagado real e incondicional:
        // No depende de que finishLogger() ni otras promesas se resuelvan.
        // Si el tiempo límite se excede, se fuerza la salida inmediata.
        forceTimer = setTimeout(() => {
            if (process.stderr?.write) {
                process.stderr.write(
                    `[FATAL] Tiempo límite de apagado (${timeoutMs}ms) excedido. Terminación forzada del proceso.\n`
                );
            }
            exitProcess(1);
        }, timeoutMs);
        if (forceTimer.unref) forceTimer.unref();

        let hasError = false;

        try {
            // 1. Dejar de aceptar nuevas conexiones HTTP y esperar a que las peticiones activas finalicen
            if (server && typeof server.close === "function") {
                await new Promise((resolve) => {
                    server.close((err) => {
                        if (err) {
                            hasError = true;
                            if (logger?.error) {
                                logger.error("Fallo al cerrar el servidor HTTP", {
                                    event: "http_close_error",
                                    error: err.message,
                                });
                            }
                        }
                        resolve();
                    });
                });
                if (logger?.info) {
                    logger.info("Servidor HTTP cerrado", { event: "http_closed" });
                }
            }

            // 2. Cerrar la conexión con MongoDB si está abierta
            if (mongoose?.connection && mongoose.connection.readyState !== 0) {
                try {
                    await mongoose.disconnect();
                    if (logger?.info) {
                        logger.info("Conexión a MongoDB cerrada", { event: "database_disconnected" });
                    }
                } catch (err) {
                    hasError = true;
                    if (logger?.error) {
                        logger.error("Fallo al desconectar Mongoose", {
                            event: "database_disconnect_error",
                            error: err.message,
                        });
                    }
                }
            }

            // 3. Registrar el resultado ANTES de cerrar el logger: una vez finalizados
            //    los transportes de Winston, ningún mensaje posterior llega a destino.
            if (!hasError && logger?.info) {
                logger.info("Apagado ordenado completado: servidor HTTP y MongoDB cerrados; finalizando registros", {
                    event: "shutdown_completed",
                });
            }

            // 4. Finalizar transportes del logger de forma segura (último paso)
            if (typeof finishLogger === "function") {
                try {
                    await finishLogger();
                } catch {
                    hasError = true;
                    if (process.stderr?.write) {
                        process.stderr.write("[ERROR] No se pudieron finalizar los registros durante el apagado.\n");
                    }
                }
            }

            if (forceTimer) clearTimeout(forceTimer);

            exitProcess(hasError ? 1 : 0);
        } catch {
            hasError = true;
            if (forceTimer) clearTimeout(forceTimer);
            exitProcess(1);
        }
    };
}
