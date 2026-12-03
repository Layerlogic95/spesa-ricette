FROM node:22-alpine
ENV NODE_ENV=production DATA_DIR=/data PORT=8095 TZ=Europe/Zurich
RUN apk add --no-cache tzdata
WORKDIR /app
COPY app/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY app/ ./
EXPOSE 8095
CMD ["node", "server.js"]
