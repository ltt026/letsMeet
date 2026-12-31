FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY core core
COPY web web
RUN mkdir /data && chown node /data
USER node
ENV PORT=3000 DATA=/data/letsmeet.db TRUST_PROXY=1 NODE_NO_WARNINGS=1
CMD ["node", "web/server.js"]
