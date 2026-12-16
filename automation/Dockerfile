FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY automation ./automation
COPY server ./server
COPY src/catalog.js ./src/catalog.js
USER node
CMD ["node","automation/worker.js"]
