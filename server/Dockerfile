# Chạy máy chủ đồng bộ uSafe trong Docker (xem README.md, mục "Cách 2").
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
RUN mkdir /data && chown node:node /data
USER node
ENV HOST=0.0.0.0 PORT=8787 USAFE_DB=/data/usafe.sqlite
VOLUME /data
EXPOSE 8787
CMD ["node", "--disable-warning=ExperimentalWarning", "src/node.js"]
