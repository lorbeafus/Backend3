// Describe un error de arranque de forma útil para diagnosticar, sin exponer secretos:
// se conservan el tipo, el código y el motivo, pero se ocultan URIs de MongoDB y
// credenciales embebidas (usuario:clave@) que algunos drivers incluyen en el mensaje.
const MONGO_URI_PATTERN = /mongodb(?:\+srv)?:\/\/[^\s"'<>]+/gi;
const CREDENTIALS_PATTERN = /\/\/[^\s/@:]+:[^\s/@]+@/g;
const MAX_REASON_LENGTH = 300;

export function describeStartupError(error, { secrets = [] } = {}) {
    const name = typeof error?.name === "string" && error.name ? error.name : "Error";
    const rawCode = error?.code ?? error?.cause?.code;
    const code = typeof rawCode === "string" || typeof rawCode === "number" ? String(rawCode) : undefined;

    let reason = typeof error?.message === "string" ? error.message : String(error ?? "");
    for (const secret of secrets) {
        if (typeof secret === "string" && secret.length > 0) {
            reason = reason.split(secret).join("[OCULTO]");
        }
    }
    reason = reason
        .replace(MONGO_URI_PATTERN, "[URI oculta]")
        .replace(CREDENTIALS_PATTERN, "//[credenciales ocultas]@")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, MAX_REASON_LENGTH);

    return { name, code, reason: reason || "sin detalle" };
}
