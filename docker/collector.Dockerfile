FROM node:20-alpine

# Required for better-sqlite3 native bindings and git-based cloning
RUN apk add --no-cache python3 make g++ git ca-certificates

WORKDIR /workspace

# Copy workspace root
COPY package.json package-lock.json* ./
COPY tsconfig.base.json ./

# Copy collector package
COPY packages/collector ./packages/collector

# Install all workspace deps (from root)
RUN npm install

WORKDIR /workspace/packages/collector

# Build collector package
RUN npm run build

# Use CMD instead of ENTRYPOINT for flexibility
CMD ["node", "dist/run.js"]
