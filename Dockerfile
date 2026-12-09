FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* .npmrc ./
RUN npm ci --legacy-peer-deps

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV DATABASE_URL=file:/var/data/prod.db
ENV DATA_DIR=/var/data
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV DATA_DIR=/var/data
ENV DATABASE_URL=file:/var/data/prod.db
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Render Starter ~512MB — raise V8 heap (default ~256MB OOMs after multi-day growth).
ENV NODE_OPTIONS=--max-old-space-size=384
# Scan-PDF OCR: tesseract.js WASM + pdf.js raster (no apt tesseract/poppler).
# Lang packs (deu/eng/…) downloaded by tesseract.js at runtime — set TESS_CACHE_PATH
# on a writable volume if cold-start lang fetches are slow. No system tessdata.
# Default ON for beta Bescheid scans; override with OCR_ENABLED=false if RAM-tight.
ENV OCR_ENABLED=true
ENV PDF_SCAN_OCR_ENABLED=true
ENV PDF_SCAN_OCR_MAX_PAGES=12
ENV OCR_PAGES_PER_CHUNK=1
ENV OCR_MAX_LANGS=2

RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
RUN mkdir -p /var/data/uploads && chown -R nextjs:nodejs /var/data

COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/lib ./lib
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN chmod +x scripts/start-production.sh

USER nextjs
EXPOSE 3000

CMD ["sh", "scripts/start-production.sh"]
