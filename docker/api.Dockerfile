FROM node:20-alpine

# Required for better-sqlite3 native bindings
RUN apk add --no-cache python3 make g++

WORKDIR /workspace

# Copy workspace root
COPY package.json package-lock.json* ./
COPY tsconfig.base.json ./

# Copy api package
COPY packages/api ./packages/api

# Install all workspace deps (from root)
RUN npm install

WORKDIR /workspace/packages/api

# Build api package
RUN npm run build

CMD ["node", "dist/server.js"]
