# ==========================================
# Multi-Stage Dockerfile for LedgerSystem
# ==========================================

# ------------------------------------------
# Stage 1: Build the Vite React Frontend
# ------------------------------------------
FROM node:22-alpine AS builder

WORKDIR /app

# Copy dependency manifests
COPY package.json package-lock.json* ./

# Install all dependencies required to build the frontend
RUN npm install

# Copy application source code
COPY . .

# Build the production frontend distribution bundle
RUN npm run build

# ------------------------------------------
# Stage 2: Production Server Runtime
# ------------------------------------------
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Install curl for container health check
RUN apk add --no-cache curl

# Copy dependency manifests
COPY package.json package-lock.json* ./

# Install only production dependencies
RUN npm install --omit=dev

# Copy built frontend assets from builder
COPY --from=builder /app/dist ./dist

# Copy backend server code and shared types
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/types ./src/types
COPY --from=builder /app/public ./public

# Create persistent storage directories
RUN mkdir -p /app/data /app/uploads/receipts /app/uploads/logos /app/backups

# Expose default application port
EXPOSE 3000

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:3000/api/data || exit 1

# Start the full-stack server
CMD ["npm", "start"]
