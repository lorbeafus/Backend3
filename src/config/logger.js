import winston from "winston";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

export const LOG_LEVELS = Object.freeze({ fatal: 0, error: 1, warning: 2, info: 3, http: 4, debug: 5 });
// No se serializan requests ni errores crudos. Defensa adicional para metadatos accidentales.
const cleanString = value => value.replace(/[\r\n\t]/g, " ")
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, "[REDACTED_URI]")
    .replace(/\$2[abxy]\$[^\s]+/g, "[REDACTED_HASH]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED_TOKEN]");
function redact(value, depth = 0) {
    if (depth > 5) return "[TRUNCATED]";
    if (typeof value === "string") return cleanString(value).slice(0, 2000);
    if (Array.isArray(value)) return value.slice(0, 100).map(v => redact(v, depth + 1));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, val]) =>
        [key, /password|secret|token|cookie|authorization|mongo.*uri|email|address|body/i.test(key) ? "[REDACTED]" : redact(val, depth + 1)]));
    return value;
}
const safeFormat = winston.format(info => {
    for (const key of Object.keys(info)) info[key] = redact(info[key]);
    return info;
});
export const logger = winston.createLogger({
    levels: LOG_LEVELS, level: "debug", exitOnError: false,
    transports: [new winston.transports.Console({ format: winston.format.combine(safeFormat(), winston.format.timestamp(), winston.format.json()) })],
});
let activeDirectory;
let isLoggerFinished = false;
let finishPromise = null;

export function configureLogger({ nodeEnv, logLevel, logDir, maxSize, maxFiles }) {
    const directory = resolve(logDir);
    mkdirSync(directory, { recursive: true });
    logger.clear();
    logger.silent = false;
    isLoggerFinished = false;
    finishPromise = null;

    // 1. Conexión de configuración validada con Winston
    // Prioridad: LOG_LEVEL si está definido y es válido; si no, 'info' en producción y 'debug' en desarrollo/test.
    const effectiveLevel = (logLevel && LOG_LEVELS[logLevel] !== undefined)
        ? logLevel
        : (nodeEnv === "production" ? "info" : "debug");

    logger.level = effectiveLevel;
    const format = () => winston.format.combine(safeFormat(), winston.format.timestamp(), winston.format.json());

    // Consola solo en desarrollo: en test y producción la salida queda únicamente en archivos
    // (combined.log y error.log). Los fallos de arranque se informan además por stderr.
    if (nodeEnv === "development") {
        logger.add(new winston.transports.Console({ level: effectiveLevel, format: format() }));
    }

    // combined.log: actividad general hasta el nivel efectivo configurado
    logger.add(new winston.transports.File({
        filename: resolve(directory, "combined.log"),
        level: effectiveLevel,
        maxsize: maxSize,
        maxFiles,
        tailable: true,
        format: format(),
    }));

    // error.log: registra estrictamente niveles de error (fatal y error, niveles 0 y 1),
    // preservando su función de auditoría y diagnóstico de fallos críticos con independencia del nivel general.
    logger.add(new winston.transports.File({
        filename: resolve(directory, "error.log"),
        level: "error",
        maxsize: maxSize,
        maxFiles,
        tailable: true,
        format: format(),
    }));

    activeDirectory = directory;
}
logger.on("error", () => { process.stderr.write("No se pudo escribir un registro del logger.\n"); });
export const getLogDirectory = () => activeDirectory;

export const finishLogger = () => {
    if (isLoggerFinished) return Promise.resolve();
    if (finishPromise) return finishPromise;

    finishPromise = new Promise((resolve) => {
        let resolved = false;
        const done = () => {
            if (!resolved) {
                resolved = true;
                isLoggerFinished = true;
                resolve();
            }
        };

        // Desde este punto el logger descarta mensajes nuevos: si se escribiera sin
        // transportes, el mensaje quedaría atascado en el stream interno de Winston y
        // rompería una reconfiguración posterior (por ejemplo, entre suites de tests).
        logger.silent = true;
        const activeTransports = [...logger.transports];
        if (activeTransports.length === 0) {
            return done();
        }

        let pending = activeTransports.length;
        for (const transport of activeTransports) {
            transport.once("finish", () => {
                pending--;
                if (pending <= 0) done();
            });
            try {
                // Desconectar el transporte antes de cerrarlo para que ningún mensaje
                // llegue a un stream ya finalizado ("write after end").
                logger.remove(transport);
                transport.end();
            } catch {
                pending--;
                if (pending <= 0) done();
            }
        }
        setTimeout(done, 3000).unref();
    });

    return finishPromise;
};
