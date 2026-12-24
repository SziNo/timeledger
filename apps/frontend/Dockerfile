# syntax=docker/dockerfile:1
#
# The local edge: the production build behind nginx, the way CloudFront will serve it (A8).
# nginx serves the static files and sends /api/ to the API; the security headers come from
# security-headers.json through scripts/security-headers.mjs. In AWS this image is not used:
# the same files go to S3, and the same headers into a CloudFront response headers policy.

FROM node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc .nvmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
RUN npx ng build && mkdir -p dist/edge \
  && node scripts/security-headers.mjs dist/timeledger/browser dist/edge

FROM nginxinc/nginx-unprivileged:1.29.8-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
COPY edge/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/edge/*.conf /etc/nginx/edge/
COPY --from=build /app/dist/edge/headers.json /etc/nginx/edge/
COPY --from=build /app/dist/timeledger/browser /usr/share/nginx/html
# The same user as the API image; nginx writes only to /tmp (pid, temporary files).
USER 10001:10001
EXPOSE 8000
