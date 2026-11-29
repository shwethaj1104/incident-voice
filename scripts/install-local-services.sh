#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || { echo "This installer targets macOS. Install MongoDB and Prometheus for your OS manually."; exit 1; }
arch="$(uname -m)"
[ "$arch" = arm64 ] && mongo_arch=arm64 || mongo_arch=x86_64
[ "$arch" = arm64 ] && prom_arch=arm64 || prom_arch=amd64
mkdir -p runtime/bin runtime/downloads
if [ ! -x runtime/bin/mongod ]; then
 curl --fail --location --retry 2 "https://fastdl.mongodb.org/osx/mongodb-macos-$mongo_arch-8.0.9.tgz" -o runtime/downloads/mongo.tgz
 tar -xzf runtime/downloads/mongo.tgz -C runtime/downloads
 cp runtime/downloads/mongodb-macos-*/bin/mongod runtime/bin/mongod
fi
if [ ! -x runtime/bin/prometheus ]; then
 curl --fail --location --retry 2 "https://github.com/prometheus/prometheus/releases/download/v3.4.1/prometheus-3.4.1.darwin-$prom_arch.tar.gz" -o runtime/downloads/prometheus.tgz
 tar -xzf runtime/downloads/prometheus.tgz -C runtime/downloads
 cp runtime/downloads/prometheus-*/prometheus runtime/bin/prometheus
fi
echo "Local binaries installed in runtime/bin. No system services were changed."
