FROM node:26-slim AS site
WORKDIR /build
COPY app/package.json app/package-lock.json ./
RUN npm ci
COPY app/ ./
RUN npm run build:web

FROM node:26-slim
WORKDIR /eureka
COPY server/package.json server/
COPY server/src server/src
COPY sdk sdk
COPY --from=site /build/dist app/dist
# Mount a permanent disk at /data, or all data is lost on every update.
ENV HOST=0.0.0.0 PORT=8787 DB_PATH=/data/eureka.db
RUN mkdir /data
EXPOSE 8787
CMD ["node", "server/src/server.mjs"]
