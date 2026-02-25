FROM node:20-alpine

# Required for better-sqlite3 native bindings
RUN apk add --no-cache python3 make g++

WORKDIR /app

# Copy workspace root
COPY package.json package-lock.json* ./
COPY tsconfig.base.json ./

# Copy api service
COPY services/api ./services/api

# Install all workspace deps (from root)
RUN npm install

# Build api service
RUN npm run build -w api

WORKDIR /app/services/api

CMD ["node", "dist/server.js"]
