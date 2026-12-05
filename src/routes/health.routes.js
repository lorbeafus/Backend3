import { Router } from "express";
import { getHealth } from "../controllers/health.controller.js";

const router = Router();

// Health check público: estado, entorno, uptime y timestamp.
router.get("/", getHealth);

export default router;
