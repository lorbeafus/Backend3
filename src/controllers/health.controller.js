import { healthService } from "../services/health.service.js";

export function getHealth(req, res, next) {
    try {
        res.status(200).json(healthService.getStatus());
    } catch (error) {
        next(error);
    }
}
