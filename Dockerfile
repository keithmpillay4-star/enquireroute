# EnquireRoute container. Not built by CI: see docs/self-hosting.md.
# No secrets are baked in. Pass them at run time (docker-compose.yml reads .env.local).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
# A non-root user, and a data folder it owns for the SQLite database.
RUN useradd --system --create-home --shell /usr/sbin/nologin app \
 && mkdir /data && chown app:app /data
COPY --from=build --chown=app:app /app /app
USER app
ENV DB_PATH=/data/enquireroute.db
EXPOSE 3000
# Create or update the tables, then start. The app listens on all interfaces INSIDE the container;
# docker-compose.yml publishes it on 127.0.0.1 only.
CMD ["sh", "-c", "npm run db:migrate && exec npx next start -H 0.0.0.0 -p 3000"]
