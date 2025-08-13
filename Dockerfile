# syntax=docker/dockerfile:1.7

# Base image with Node LTS
FROM node:20-alpine AS base
WORKDIR /app
ENV CI=true

# Only copy package manifests first to leverage Docker layer caching
COPY package*.json ./

# Install dependencies
FROM base AS deps
RUN npm ci

# Development stage - hot reload
FROM deps AS dev
# Copy source
COPY . .
# Ensure Vite binds to all interfaces and uses polling for Windows volume mounts
ENV VITE_HOST=0.0.0.0 \
    CHOKIDAR_USEPOLLING=true \
    WATCHPACK_POLLING=true \
    TZ=UTC
EXPOSE 5173
CMD ["npm", "run", "dev", "--", "--host=0.0.0.0", "--strictPort"]

# Build stage
FROM deps AS build
COPY . .
RUN npm run build

# Production runtime (serve built site using vite preview)
FROM node:20-alpine AS prod
WORKDIR /app
ENV NODE_ENV=production \
    TZ=UTC
# Copy node_modules including dev deps so `vite preview` is available
COPY --from=deps /app/node_modules /app/node_modules
# Copy built output
COPY --from=build /app/build /app/build
COPY package*.json ./
EXPOSE 4173
CMD ["npm", "run", "preview", "--", "--host=0.0.0.0", "--strictPort"]

# Build targets:
# docker build --target dev -t mokuro-reader:dev .
# docker build --target prod -t mokuro-reader:prod .
