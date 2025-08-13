# syntax=docker/dockerfile:1

# Build stage: install deps and build the SvelteKit app
FROM node:20-bookworm-slim AS deps
WORKDIR /app

# Install dependencies (uses frozen lockfile)
COPY package.json package-lock.json ./
RUN npm ci --include=dev

FROM deps AS build
WORKDIR /app
COPY . .
ENV NODE_ENV=production
RUN npm run build

# Prune dev dependencies for a slim runtime image
FROM deps AS prune
WORKDIR /app
RUN npm prune --omit=dev

# Runtime stage: run the built Node server (adapter-node)
FROM node:20-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

# Copy production node_modules and built output
COPY --from=prune /app/node_modules ./node_modules
COPY --from=build /app/build ./build
COPY package.json ./

EXPOSE 3000

# SvelteKit (adapter-node) serves from build/index.js
CMD ["node", "build/index.js"]


