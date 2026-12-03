# Use the absolute dist/client path of the deployed Astro build.
root /var/www/scriptorium/dist/client;

brotli off;
brotli_static on;
gzip off;
gzip_static on;
gzip_proxied any;
gzip_vary off;
add_header Vary Accept-Encoding;

location ~ \.(?:br|gz)$ {
    return 404;
}

location /_astro/ {
    try_files $uri @literae_astro;
    add_header Vary Accept-Encoding;
    add_header Cache-Control "public, max-age=31536000, immutable";
}

location ~ \.(?:db|webmanifest)$ {
    types {
        application/vnd.sqlite3 db;
        application/manifest+json webmanifest;
    }
    try_files $uri @literae_astro;
}

location / {
    try_files $uri $literae_page_file @literae_astro;
}

location @literae_astro {
    proxy_pass http://127.0.0.1:4321;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
}
