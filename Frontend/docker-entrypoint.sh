#!/bin/sh
set -eu

PORT="${PORT:-8080}"
BACKEND_URL="${BACKEND_URL:-}"
VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-}"
VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-}"
VITE_API_BASE_URL="${VITE_API_BASE_URL:-}"

# Strip trailing slashes from BACKEND_URL so Nginx proxy_pass preserves the /api/ prefix
while [ "${BACKEND_URL%/}" != "$BACKEND_URL" ]; do
    BACKEND_URL="${BACKEND_URL%/}"
done

escape_js() {
    printf '%s' "$1" | tr -d '\r\n' | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/</\\u003c/g'
}

if [ -n "$VITE_SUPABASE_URL" ]; then
    JS_SUPABASE_URL="\"$(escape_js "$VITE_SUPABASE_URL")\""
else
    JS_SUPABASE_URL="undefined"
fi

if [ -n "$VITE_SUPABASE_ANON_KEY" ]; then
    JS_SUPABASE_ANON_KEY="\"$(escape_js "$VITE_SUPABASE_ANON_KEY")\""
else
    JS_SUPABASE_ANON_KEY="undefined"
fi

if [ -n "$VITE_API_BASE_URL" ]; then
    JS_API_BASE_URL="\"$(escape_js "$VITE_API_BASE_URL")\""
elif [ -n "$BACKEND_URL" ]; then
    JS_API_BASE_URL="\"\""
else
    JS_API_BASE_URL="undefined"
fi

cat <<EOF > /usr/share/nginx/html/env-config.js
window.__ATHENA_CONFIG__ = {
  VITE_SUPABASE_URL: ${JS_SUPABASE_URL},
  VITE_SUPABASE_ANON_KEY: ${JS_SUPABASE_ANON_KEY},
  VITE_API_BASE_URL: ${JS_API_BASE_URL}
};
EOF

API_PROXY_BLOCK=""
if [ -n "$BACKEND_URL" ]; then
    API_PROXY_BLOCK=$(cat <<EOF
    location /api/ {
        proxy_pass ${BACKEND_URL};
        proxy_http_version 1.1;
        proxy_ssl_server_name on;
        proxy_ssl_protocols TLSv1.2 TLSv1.3;
        proxy_set_header Host \$proxy_host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$proxy_x_forwarded_proto;
        proxy_set_header Connection "";
        proxy_redirect off;
        proxy_buffering off;
        proxy_cache off;
        proxy_connect_timeout 30s;
        proxy_send_timeout 180s;
        proxy_read_timeout 180s;
    }
EOF
)
fi

cat <<EOF > /etc/nginx/conf.d/default.conf
map \$http_x_forwarded_proto \$proxy_x_forwarded_proto {
    default \$http_x_forwarded_proto;
    "" \$scheme;
}

server {
    listen ${PORT};
    server_name _;

    root /usr/share/nginx/html;
    index index.html;

    client_max_body_size 55M;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml text/javascript image/svg+xml;
    gzip_min_length 1024;

${API_PROXY_BLOCK}

    location = /healthz {
        add_header Content-Type text/plain;
        return 200 "ok\n";
    }

    location = /env-config.js {
        add_header Cache-Control "no-store, no-cache, must-revalidate";
    }

    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }
}
EOF
