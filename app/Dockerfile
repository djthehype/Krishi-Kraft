# Single-image build used for Railway: the Express API also serves the built React app.
# (docker-compose.yml keeps separate api and nginx client images; this file is not used there.)
FROM node:22-alpine AS client
WORKDIR /client
COPY client/package*.json ./
RUN npm ci
COPY client/ .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production STATIC_DIR=/app/public
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ .
COPY --from=client /client/dist ./public
USER node
EXPOSE 4000
CMD ["node", "src/index.js"]
