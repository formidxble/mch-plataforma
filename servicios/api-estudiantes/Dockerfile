# Construir desde la raíz del repositorio:  docker build -f servicios/api-estudiantes/Dockerfile .
FROM node:22-slim AS compilacion
WORKDIR /app
COPY backends/shared backends/shared
COPY schemas schemas
COPY tsconfig.json ./
COPY servicios/api-estudiantes servicios/api-estudiantes
WORKDIR /app/servicios/api-estudiantes
RUN npm ci --no-audit --no-fund && npm run compilar && rm -f dist/semilla.mjs

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY servicios/api-estudiantes/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=compilacion /app/servicios/api-estudiantes/dist dist
COPY servicios/api-estudiantes/publico publico
USER node
CMD ["node", "dist/principal.mjs"]
