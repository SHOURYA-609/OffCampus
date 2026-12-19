FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY server.js schema.sql ./
COPY public ./public
RUN addgroup -S offcampus && adduser -S offcampus -G offcampus && chown -R offcampus:offcampus /app
USER offcampus
EXPOSE 3000
CMD ["npm", "start"]
