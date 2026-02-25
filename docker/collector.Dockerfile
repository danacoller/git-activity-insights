FROM node:20-alpine

# Required for better-sqlite3 native bindings and git-based cloning
RUN apk add --no-cache python3 make g++ git ca-certificates

WORKDIR /app

# Copy workspace root
COPY package.json package-lock.json* ./
COPY tsconfig.base.json ./

# Copy collector service
COPY services/collector ./services/collector

# Install all workspace deps (from root)
RUN npm install

# Build collector service
RUN npm run build -w collector

WORKDIR /app/services/collector

# Use CMD instead of ENTRYPOINT for flexibility
CMD ["node", "dist/run.js"]
