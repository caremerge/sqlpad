FROM node:6.11-alpine

ENV DEBIAN_FRONTEND noninteractive

ADD sqlpad_version /
RUN npm install sqlpad@$(cat /sqlpad_version) -g

RUN mkdir -p /var/lib/sqlpad && chown node:node /var/lib/sqlpad
WORKDIR /var/lib/sqlpad
COPY docker-entrypoint /
RUN chmod +x /docker-entrypoint
USER node
ENTRYPOINT ["/docker-entrypoint"]
