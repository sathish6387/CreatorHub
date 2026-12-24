FROM node:24-bookworm-slim AS ui
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund
COPY client/index.html client/vite.config.js ./
COPY client/public ./public
COPY client/src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app/server
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000 PDF_BROWSER=chromium PLAYWRIGHT_BROWSERS_PATH=/opt/browsers
COPY server/package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
 && node node_modules/playwright-core/cli.js install --with-deps --only-shell chromium \
 && npm cache clean --force \
 && rm -rf /var/lib/apt/lists/*
COPY --from=ui /app/client/dist /app/client/dist
COPY server/fonts ./fonts
COPY server/index.mjs server/runtime.mjs server/team.mjs server/pdf.mjs server/storyboard.mjs ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:'+process.env.PORT+'/readyz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","index.mjs"]
