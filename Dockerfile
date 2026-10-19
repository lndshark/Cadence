# ==========================================
# Multi-Stage Dockerfile for LedgerSystem
# ==========================================

# ------------------------------------------
# Stage 1: Build Frontend and Backend Bundle
# ------------------------------------------
FROM node:22-bookworm-slim AS builder

WORKDIR /app

# Copy dependency manifests
COPY package.json package-lock.json* ./

# Install all dependencies (including devDependencies like vite, esbuild, typescript)
RUN npm install

# Copy application source code
COPY . .

# Build both frontend distribution (dist/) and bundled backend (server.js)
RUN npm run build

# ------------------------------------------
# Stage 2: Production Server Runtime
# ------------------------------------------
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Install curl and ca-certificates for health checks
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Copy dependency manifests
COPY package.json package-lock.json* ./

# Install only production dependencies
RUN npm install --omit=dev --no-audit

# Copy built frontend assets and backend server bundle from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server.js ./server.js
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/types ./src/types
COPY --from=builder /app/public ./public

# Create persistent storage directories with appropriate permissions
RUN mkdir -p /app/data /app/uploads/receipts /app/uploads/logos /app/backups

# Expose default application port
EXPOSE 3000

# Health check using curl with Node fetch fallback
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/data || node -e "fetch('http://localhost:3000/api/data').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Start the full-stack server
CMD ["npm", "start"]
