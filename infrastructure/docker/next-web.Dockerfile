FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared-types/package.json packages/shared-types/package.json
COPY apps/clinic-management-web/package.json apps/clinic-management-web/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --workspace @clinic/clinic-management-web --no-fund --no-audit

FROM deps AS build
ENV NEXT_TELEMETRY_DISABLED=1
COPY packages/shared-config ./packages/shared-config
COPY packages/shared-types ./packages/shared-types
ARG NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
COPY apps/clinic-management-web apps/clinic-management-web
RUN npm run build -w @clinic/clinic-management-web

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME=0.0.0.0
ENV PORT=5174
COPY --from=build --chown=node:node /app/apps/clinic-management-web/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/clinic-management-web/.next/static ./apps/clinic-management-web/.next/static
COPY --from=build --chown=node:node /app/apps/clinic-management-web/public ./apps/clinic-management-web/public
USER node
EXPOSE 5174
CMD ["node", "apps/clinic-management-web/server.js"]
