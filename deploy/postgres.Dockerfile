FROM postgres:17-alpine

RUN sed -i 's|https://dl-cdn.alpinelinux.org/alpine|https://mirrors.edge.kernel.org/alpine|g' /etc/apk/repositories \
    && apk add --no-cache pgbackrest restic rclone

COPY deploy/scripts/lw-archive-push.sh /usr/local/bin/lw-pgbackrest-archive-push
COPY deploy/scripts/lw-postgres-entrypoint.sh /usr/local/bin/lw-postgres-entrypoint

RUN chmod 755 /usr/local/bin/lw-pgbackrest-archive-push /usr/local/bin/lw-postgres-entrypoint \
    && mkdir -p /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/lib/restic-offsite /tmp/pgbackrest \
    && chown -R postgres:postgres /etc/pgbackrest /var/lib/pgbackrest /var/log/pgbackrest /var/lib/restic-offsite /tmp/pgbackrest

ENTRYPOINT ["/usr/local/bin/lw-postgres-entrypoint"]
CMD ["postgres"]
