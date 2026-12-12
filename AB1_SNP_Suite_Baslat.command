#!/bin/bash
set -e

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$APP_DIR"

echo "============================================================"
echo "  AB1 SNP Suite — Yerel Web Uygulaması Başlatılıyor..."
echo "  Projeler: $APP_DIR/projects"
echo "  Tarayıcı otomatik olarak açılacaktır (Durdurmak için Ctrl+C)"
echo "============================================================"

PYTHONPATH="$APP_DIR/src" python3 -m ab1_snp_suite serve \
  --projects-dir "$APP_DIR/projects" \
  --port 8765 \
  --open
