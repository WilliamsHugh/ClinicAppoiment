FROM node:22-alpine AS manifests
WORKDIR /app
ARG APP_PATH
COPY package.json package-lock.json ./
COPY packages/request-logging/package.json packages/request-logging/package.json
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY ${APP_PATH}/package.json ${APP_PATH}/package.json

FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund --include-workspace-root --workspace "./${APP_PATH}" \
    --workspace @clinic/request-logging --workspace @clinic/shared-types
COPY packages/request-logging ./packages/request-logging
COPY packages/shared-config ./packages/shared-config
COPY packages/shared-types ./packages/shared-types
COPY ${APP_PATH} ${APP_PATH}
COPY infrastructure/supabase ./infrastructure/supabase
RUN npm run build -w @clinic/shared-types && npm run build -w "./${APP_PATH}"
RUN set -eu; \
    mkdir -p "/release/${APP_PATH}"; \
    cp -R "${APP_PATH}/dist" "/release/${APP_PATH}/dist"; \
    if [ -d "${APP_PATH}/migrations" ]; then \
      cp -R "${APP_PATH}/migrations" "/release/${APP_PATH}/migrations"; \
    fi; \
    schema_dir="infrastructure/supabase/${APP_PATH##*/}"; \
    if [ -d "$schema_dir" ]; then \
      mkdir -p /release/infrastructure/supabase; \
      cp -R "$schema_dir" "/release/$schema_dir"; \
    fi

FROM manifests AS production-deps
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund --omit=dev --workspace "./${APP_PATH}" \
    --workspace @clinic/request-logging --workspace @clinic/shared-types

FROM node:22-alpine AS runner
ARG APP_PATH
ENV NODE_ENV=production
COPY --from=production-deps --chown=node:node /app /app
COPY --from=build --chown=node:node /app/packages/request-logging /app/packages/request-logging
COPY --from=build --chown=node:node /app/packages/shared-types/dist /app/packages/shared-types/dist
COPY --from=build --chown=node:node /release /app
WORKDIR /app/${APP_PATH}
USER node
CMD ["node", "dist/index.js"]
