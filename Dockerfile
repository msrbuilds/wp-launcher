# The build context contains only the deployment adapter. BuildKit revalidates
# this HTTP source when a deployment starts, including after a release webhook.
ARG CHANNEL=stable
FROM node:22-alpine AS tools
RUN apk add --no-cache git
WORKDIR /build
COPY release.cjs prepare.cjs ./

FROM tools AS stable
ADD https://api.github.com/repos/msrbuilds/wp-launcher/releases/latest /build/latest.json

FROM tools AS pinned
ARG RELEASE_TAG
RUN node -e 'require("fs").writeFileSync("latest.json", JSON.stringify({tag_name:process.env.RELEASE_TAG, draft:false, prerelease:false}))'

FROM ${CHANNEL} AS source
RUN node prepare.cjs

FROM node:22-alpine AS provisioner
WORKDIR /app
COPY --from=source /src/packages/provisioner/package*.json ./
RUN npm ci --no-audit --no-fund
COPY --from=source /src/packages/provisioner/ ./
RUN npm run build
ENV NODE_ENV=production
CMD ["node", "dist/index.js"]

FROM node:22-alpine AS workspace
WORKDIR /app
COPY --from=source /src/package*.json ./
COPY --from=source /src/packages/api/package.json ./packages/api/
COPY --from=source /src/packages/dashboard/package.json ./packages/dashboard/

FROM workspace AS api
RUN npm ci --workspace=packages/api --no-audit --no-fund
WORKDIR /app/packages/api
COPY --from=source /src/packages/api/ ./
COPY --from=source /src/blueprints /app/blueprints
COPY --from=source /src/templates /app/templates
COPY --from=source /src/products /app/products
COPY --from=source /src/wordpress /app/wordpress
COPY --from=source /src/version.json /app/
COPY --from=source /src/version.json ./
RUN npm run build
COPY updates.cjs release.cjs startup.cjs ./
ENV NODE_ENV=production
CMD ["node", "startup.cjs"]

FROM workspace AS frontend
RUN npm ci --workspace=packages/dashboard --no-audit --no-fund
WORKDIR /app/packages/dashboard
COPY --from=source /src/packages/dashboard/ ./
RUN npm run build

FROM nginx:alpine AS dashboard
COPY --from=frontend /app/packages/dashboard/dist /usr/share/nginx/html
COPY --from=frontend /app/packages/dashboard/nginx.conf /etc/nginx/conf.d/default.conf
