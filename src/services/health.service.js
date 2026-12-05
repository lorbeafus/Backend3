import { config } from "../config/index.js";

// Estado básico de la API para el health check: sin URIs, credenciales ni rutas internas.
export const healthService = {
    getStatus() {
        return {
            status: "ok",
            message: "ShipNow API está funcionando correctamente",
            environment: config.NODE_ENV,
            uptime: Math.floor(process.uptime()),
            timestamp: new Date().toISOString(),
        };
    },
};
