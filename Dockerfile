# Dockerfile multi-stage para ShipNow API
#
# Etapa 1 (deps): instala solo las dependencias de producción y compila bcrypt.
# Etapa 2 (runtime): imagen final mínima con node_modules ya resueltos, el código
# y tini. No contiene npm cache, herramientas de compilación, tests, .env ni .git.

# ---------------------------------------------------------------------------
# Etapa 1: dependencias de producción
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS deps

WORKDIR /app

# tini se instala aquí y se copia a la etapa final (misma imagen base)
RUN apt-get update \
    && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*

# Solo los manifiestos: si no cambian, esta capa queda en caché
COPY package.json package-lock.json ./

# Instalación reproducible sin devDependencies (Mocha, Chai, Supertest no van a la imagen)
RUN npm ci --omit=dev --ignore-scripts \
    && npm rebuild bcrypt \
    && npm cache clean --force

# ---------------------------------------------------------------------------
# Etapa 2: imagen final de ejecución
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production

WORKDIR /app

# tini como PID 1 para propagar SIGTERM/SIGINT y lograr un apagado ordenado
COPY --from=deps /usr/bin/tini /usr/bin/tini

# Dependencias ya instaladas y código de la aplicación, con dueño sin privilegios
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json package-lock.json ./
COPY --chown=node:node src/ ./src/
COPY --chown=node:node scripts/ ./scripts/

# Directorios de logs y uploads (en Docker Compose se montan como volúmenes)
RUN mkdir -p uploads/documents uploads/licenses uploads/proofs uploads/temp logs \
    && chown -R node:node uploads logs

USER node

EXPOSE 3000

# Healthcheck nativo consultando /api/health con Node.js (sin instalar curl)
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/api/health').then(r => r.ok ? process.exit(0) : process.exit(1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/server.js"]
