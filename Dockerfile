# Plainplay as a small standalone Node server.
#   docker build -t plainplay --build-arg SITE_URL=https://example.com .
#   docker run -p 3000:3000 -e YOUTUBE_API_KEY=... plainplay

FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:26-alpine AS build
WORKDIR /app
# The public address goes into the pages when they are built, not when they run.
ARG SITE_URL=http://localhost:3000
ENV NEXT_TELEMETRY_DISABLED=1 BUILD_STANDALONE=1 SITE_URL=$SITE_URL
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:26-alpine AS run
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
