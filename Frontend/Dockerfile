# Stage 1: Build Vite React application
# Note: Build with repo root as context: docker build -f Frontend/Dockerfile .
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Accept build-time public Vite env vars
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
ARG VITE_API_BASE_URL=""
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY \
    VITE_API_BASE_URL=$VITE_API_BASE_URL

RUN npm run build

# Stage 2: Serve static bundle with Nginx (supports dynamic Cloud Run $PORT and optional BACKEND_URL proxy)
FROM nginx:1.27-alpine

ENV PORT=8080 \
    BACKEND_URL="" \
    VITE_SUPABASE_URL="" \
    VITE_SUPABASE_ANON_KEY="" \
    VITE_API_BASE_URL=""

COPY Frontend/docker-entrypoint.sh /docker-entrypoint.d/40-athena-nginx.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-athena-nginx.sh \
    && chmod +x /docker-entrypoint.d/40-athena-nginx.sh

COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]
