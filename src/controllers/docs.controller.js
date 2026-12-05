import { openapiSpecification } from "../docs/openapi.js";

// Devuelve el documento OpenAPI en JSON para validación e importación externa
export const getOpenApiSpec = (req, res) => {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.status(200).json(openapiSpecification);
};
