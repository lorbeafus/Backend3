import { Router } from "express";
import { list, get, create, transition, uploadProof, track } from "../controllers/deliveries.controller.js";
import { authMiddleware, authorizeRoles } from "../middlewares/auth.middleware.js";
import { uploadProofMiddleware } from "../utils/storage.js";
import { USER_ROLES } from "../constants/index.js";
const router = Router();
// Seguimiento público por código (sin sesión): se declara antes del middleware de autenticación.
router.get("/tracking/:trackingCode", track);
router.use(authMiddleware);
router.get("/", list);
router.get("/:id", get);
router.post("/", authorizeRoles(USER_ROLES.ADMIN), create);
router.patch("/:id/status", transition);
router.post("/:id/proof", uploadProofMiddleware, uploadProof);
export default router;
