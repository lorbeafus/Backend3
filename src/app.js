import ordersRouter from "./routes/orders.routes.js";
import deliveriesRouter from "./routes/deliveries.routes.js";
import loggerRouter from "./routes/logger.routes.js";
import { requestLogger } from "./middlewares/requestLogger.middleware.js";
import express from "express";
import cookieParser from "cookie-parser";
import passport from "passport";
import { initializePassport } from "./config/passport.config.js";
import { notFoundHandler } from "./middlewares/notFound.middleware.js";
import { errorHandler } from "./middlewares/error.middleware.js";
import productsRouter from "./routes/products.routes.js";
import usersRouter from "./routes/users.routes.js";
import sessionsRouter from "./routes/sessions.routes.js";
import mocksRouter from "./routes/mocks.routes.js";
import docsRouter from "./routes/docs.routes.js";
import { config } from "./config/index.js";

const app = express();

// Middlewares globales con límites de payload para mitigar DoS
app.use(requestLogger);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(cookieParser());

// Inicialización de Passport y autenticación
initializePassport();
app.use(passport.initialize());

// Health check endpoint informativo y seguro (sin exponer credenciales ni rutas internas)
app.get("/api/health", (req, res) => {
    res.status(200).json({
        status: "ok",
        message: "ShipNow API está funcionando correctamente",
        environment: config.NODE_ENV,
        uptime: Math.floor(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});

// Documentación interactiva Swagger UI y especificación OpenAPI
app.use("/api/docs", docsRouter);

// Routers principales de ShipNow
app.use("/api/products", productsRouter);
app.use("/api/users", usersRouter);
app.use("/api/sessions", sessionsRouter);
app.use("/api/mocks", mocksRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/deliveries", deliveriesRouter);
app.use("/api", loggerRouter);

// Middleware para rutas inexistentes (404)
app.use(notFoundHandler);

// Middleware centralizado de gestión de errores
app.use(errorHandler);

export default app;
