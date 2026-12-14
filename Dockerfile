FROM node:lts

WORKDIR /app

COPY package.json yarn.lock ./

RUN npm install --global --ignore-scripts yarn@1.22.22 \
    && yarn install --frozen-lockfile --non-interactive \
    && yarn cache clean \
    && rm -rf "$(npm config get cache)"

RUN mkdir -p /app/node_modules/.vitest-cache \
    && chown node:node /app/node_modules/.vitest-cache

COPY --chown=node:node src ./src
COPY --chown=node:node vitest.config.js vitest.setup.js ./
COPY --chown=node:node scripts ./scripts

# The static preview generator writes .pages-dist in the working directory.
RUN chown node:node /app

USER node

EXPOSE 3000

CMD ["node", "src/server.mjs"]
