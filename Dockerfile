FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit
COPY --chown=node:node server.mjs ./
COPY --chown=node:node dist ./dist
USER node
EXPOSE 8093
CMD ["node", "server.mjs"]
