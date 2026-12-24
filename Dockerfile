# One image for every client: the folder of each one is mounted when it starts. See docs/client-guide.md
FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY .env.example ./
COPY src ./src
COPY modulos ./modulos
COPY scripts ./scripts
COPY clients/example ./clients/example
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/health').then((r)=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["node", "scripts/client.ts", "start"]
CMD ["example", "--demo"]
