FROM golang:1.26 AS build
WORKDIR /src
ENV CGO_ENABLED=0 GOTOOLCHAIN=local
COPY backend/go.mod backend/go.sum ./
RUN go mod download && go mod verify
COPY backend/*.go ./
RUN go test -mod=readonly ./... && go build -mod=readonly -trimpath -ldflags="-s -w" -o /muislink-server .

FROM alpine:3.23
COPY --from=build /muislink-server /usr/local/bin/muislink-server
RUN mkdir -p /data && chown 65532:65532 /data && chmod 0700 /data
USER 65532:65532
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8787/healthz"]
ENTRYPOINT ["/usr/local/bin/muislink-server"]
CMD ["-listen", "0.0.0.0:8787"]
