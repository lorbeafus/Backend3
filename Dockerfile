# Dockerfile para ShipNow API - Módulo 8 (Performance, escalabilidad y Docker)
FROM node:22-bookworm-slim

# Instalar tini para manejo de señales de proceso (PID 1) y propagación limpia de SIGTERM/SIGINT
RUN apt-get update && apt-get install -y --no-install-recommends tini && rm -rf /var/lib/apt/lists/*

# Establecer directorio de trabajo
WORKDIR /app

# Configurar entorno de producción
ENV NODE_ENV=production

# Copiar archivos de definición de dependencias para aprovechar caché de capas
COPY package.json package-lock.json ./

# Instalación reproducible y determinista de dependencias de producción
RUN npm ci --omit=dev --ignore-scripts && npm rebuild bcrypt

# Copiar el código fuente de la aplicación
COPY src/ ./src/
COPY scripts/ ./scripts/

# Crear directorios para persistencia de logs y subidas privadas de archivos, asignando permisos al usuario no root 'node'
RUN mkdir -p uploads/users uploads/licenses uploads/proofs uploads/temp logs \
    && chown -R node:node /app

# Cambiar a usuario sin privilegios por seguridad
USER node

# Exponer el puerto por defecto de la API
EXPOSE 3000

# Healthcheck nativo consultando /api/health mediante Node.js
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

# Iniciar proceso a través de tini para garantizar apagado ordenado (graceful shutdown)
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/server.js"]
