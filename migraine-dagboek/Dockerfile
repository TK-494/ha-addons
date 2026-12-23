ARG BUILD_FROM=ghcr.io/home-assistant/amd64-base-python:3.12-alpine3.20
FROM ${BUILD_FROM}

# Stdlib only and no frontend build step: nothing to install, nothing to audit.
WORKDIR /app
COPY app/ ./
COPY run.sh /run.sh
RUN chmod +x /run.sh

CMD ["/run.sh"]
