FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY db ./db
COPY web ./web
RUN npm run build

# The packages the server runs with, installed on their own: `npm prune` took up to 30 minutes on a busy machine.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ARG GIT_SHA=local
ENV NODE_ENV=production
ENV COVERED_GIT_SHA=${GIT_SHA}
ENV PORT=8080 DB_PATH=/data/covered.db
COPY --from=build /app/package.json ./package.json
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
EXPOSE 8080
CMD ["node", "dist/src/main.js"]
