FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-fund --no-audit
COPY --chown=node:node server.mjs accounts.mjs profile.mjs permanent-rooms.mjs room-rules.mjs ./
COPY --chown=node:node dist ./dist
RUN install -d -m 0700 -o node -g node /app/data
USER node
EXPOSE 8093
CMD ["node", "server.mjs"]
