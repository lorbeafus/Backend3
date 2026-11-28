import dotenv from "dotenv";
import { logger, configureLogger } from "./logger.js";
import { fileURLToPath } from "node:url";

// Cargar variables de entorno desde el archivo .env
dotenv.config({ quiet: true });

export class EnvValidationError extends Error {
    constructor(errors) {
        super(`Error de configuración de variables de entorno al iniciar:\n - ${errors.join("\n - ")}`);
        this.name = "EnvValidationError";
        this.validationErrors = errors;
    }
}

const logDirectory = process.env.LOG_DIR?.trim() || fileURLToPath(new URL("../../logs", import.meta.url));
const uploadDirectory = process.env.UPLOAD_DIR?.trim() || fileURLToPath(new URL("../../uploads", import.meta.url));
const logMaxSize = Number(process.env.LOG_MAX_SIZE || 5242880);
const logMaxFiles = Number(process.env.LOG_MAX_FILES || 5);

/**
 * Validador estricto de variables de entorno críticas.
 * Si alguna variable falta o contiene un valor inválido, lanza un error descriptivo
 * impidiendo que la aplicación arranque en un estado inconsistente.
 * No expone contraseñas, tokens, URIs ni valores recibidos en los mensajes de error.
 */
export const validateEnvironment = () => {
    const errors = [];

    // 1. Validación de PORT
    const portRaw = process.env.PORT;
    if (!portRaw || portRaw.trim() === "") {
        errors.push("PORT es obligatoria y debe ser un número entero entre 1 y 65535.");
    } else {
        const portNum = Number(portRaw);
        if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
            errors.push("PORT tiene un valor inválido. Debe ser un número entero entre 1 y 65535.");
        }
    }

    // 2. Validación de MONGODB_URI
    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri || mongoUri.trim() === "") {
        errors.push("MONGODB_URI es obligatoria y no puede estar vacía.");
    } else {
        const trimmedUri = mongoUri.trim();
        if (!trimmedUri.startsWith("mongodb://") && !trimmedUri.startsWith("mongodb+srv://")) {
            errors.push("MONGODB_URI debe ser un URI válido de MongoDB (comenzar con mongodb:// o mongodb+srv://).");
        }
    }

    // 3. Validación de NODE_ENV
    const validEnvironments = ["development", "production", "test"];
    const nodeEnv = process.env.NODE_ENV;
    if (!nodeEnv || !validEnvironments.includes(nodeEnv.trim())) {
        errors.push(`NODE_ENV es obligatorio y debe ser uno de: ${validEnvironments.join(", ")}.`);
    }

    // 4. Validación de JWT_SECRET
    const jwtSecret = process.env.JWT_SECRET;
    if (!jwtSecret || jwtSecret.trim() === "") {
        errors.push("JWT_SECRET es obligatoria para la seguridad de autenticación.");
    } else if (nodeEnv?.trim() === "production") {
        const INSECURE_SECRETS = [
            "secret", "changeit", "default", "secret123", "password",
            "your_super_secret_jwt_key", "my_super_secret_jwt_key_123",
            "development-secret", "123456", "admin"
        ];
        const secretTrimmed = jwtSecret.trim();
        if (INSECURE_SECRETS.includes(secretTrimmed.toLowerCase())) {
            errors.push("JWT_SECRET no puede usar valores por defecto o inseguros en entorno de producción.");
        }
        if (secretTrimmed.length < 16) {
            errors.push("JWT_SECRET en producción debe tener al menos 16 caracteres para garantizar solidez criptográfica.");
        }
    }

    // 5. Validación de JWT_EXPIRES_IN
    const jwtExpiresIn = process.env.JWT_EXPIRES_IN;
    if (jwtExpiresIn !== undefined && (!jwtExpiresIn.trim() || !/^\d+[smhdwy]?$/i.test(jwtExpiresIn.trim()))) {
        errors.push("JWT_EXPIRES_IN debe ser una cadena válida (ej. 1h, 7d, 3600).");
    }

    // 6. Validación de LOG_LEVEL
    const logLevel = process.env.LOG_LEVEL;
    if (logLevel !== undefined && !["fatal", "error", "warning", "info", "http", "debug"].includes(logLevel.trim().toLowerCase())) {
        errors.push("LOG_LEVEL debe ser uno de: fatal, error, warning, info, http, debug.");
    }

    // 7. Validación de rutas de directorios
    if (process.env.UPLOAD_DIR !== undefined && (!process.env.UPLOAD_DIR.trim() || process.env.UPLOAD_DIR.includes("\0"))) {
        errors.push("UPLOAD_DIR debe ser una ruta de directorio válida.");
    }
    if (process.env.LOG_DIR !== undefined && (!process.env.LOG_DIR.trim() || process.env.LOG_DIR.includes("\0"))) {
        errors.push("LOG_DIR debe ser una ruta de directorio válida.");
    }

    if (!Number.isSafeInteger(logMaxSize) || logMaxSize < 1024 || logMaxSize > 104857600) {
        errors.push("LOG_MAX_SIZE debe ser un entero entre 1024 y 104857600 bytes.");
    }
    if (!Number.isSafeInteger(logMaxFiles) || logMaxFiles < 2 || logMaxFiles > 30) {
        errors.push("LOG_MAX_FILES debe ser un entero entre 2 y 30.");
    }

    if (errors.length > 0) {
        const isLogDirValid = !errors.some((e) => e.includes("LOG_DIR"));
        if (isLogDirValid) {
            try {
                configureLogger({
                    nodeEnv: process.env.NODE_ENV,
                    logLevel: process.env.LOG_LEVEL?.trim().toLowerCase(),
                    logDir: logDirectory,
                    maxSize: Number.isSafeInteger(logMaxSize) && logMaxSize >= 1024 ? logMaxSize : 5242880,
                    maxFiles: Number.isSafeInteger(logMaxFiles) && logMaxFiles >= 2 ? logMaxFiles : 5,
                });
            } catch {
                // Si la configuración del logger falla, el logger por defecto de consola sigue operativo
            }
        }
        logger.fatal("Configuración inicial inválida", {
            event: "configuration_failed",
            validationCount: errors.length,
            validationErrors: errors,
        });
        throw new EnvValidationError(errors);
    }

    // Si la validación fue exitosa, configurar el logger con todas las opciones validadas
    configureLogger({
        nodeEnv: process.env.NODE_ENV,
        logLevel: process.env.LOG_LEVEL?.trim().toLowerCase(),
        logDir: logDirectory,
        maxSize: Number.isSafeInteger(logMaxSize) && logMaxSize >= 1024 ? logMaxSize : 5242880,
        maxFiles: Number.isSafeInteger(logMaxFiles) && logMaxFiles >= 2 ? logMaxFiles : 5,
    });
};

// Ejecutar validación inmediata al cargar el módulo
validateEnvironment();

export const config = Object.freeze({
    // Opcionales para la API; el comando seed:admin los valida al ejecutarse.
    ADMIN_EMAIL: process.env.ADMIN_EMAIL?.trim().toLowerCase(),
    ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
    LOG_DIR: logDirectory,
    UPLOAD_DIR: uploadDirectory,
    LOG_LEVEL: process.env.LOG_LEVEL?.trim().toLowerCase(),
    LOG_MAX_SIZE: logMaxSize,
    LOG_MAX_FILES: logMaxFiles,
    PORT: Number(process.env.PORT),
    get NODE_ENV() {
        return process.env.NODE_ENV?.trim() || "development";
    },
    MONGODB_URI: process.env.MONGODB_URI.trim(),
    JWT_SECRET: process.env.JWT_SECRET.trim(),
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN?.trim() || "1h",
});
