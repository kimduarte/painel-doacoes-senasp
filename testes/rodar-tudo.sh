#!/usr/bin/env bash
# Roda todos os testes com dados INVENTADOS: regras, favorito e ponta a ponta (SharePoint de mentira + Playwright).
# Precisa de: node, python3 com openpyxl, openssl, playwright. A porta 443 local precisa estar livre.
set -euo pipefail
cd "$(dirname "$0")/.."
SAIDA="${1:-saida}"
mkdir -p "$SAIDA"
node --test testes/*.test.js
python3 testes/criar_planilha_inventada.py "$SAIDA/inventada.xlsx" "$SAIDA/esperado.json" 2026-12-01
env -u HTTPS_PROXY -u https_proxy -u HTTP_PROXY -u http_proxy node testes/ponta-a-ponta.js "$SAIDA/inventada.xlsx" "$SAIDA/esperado.json" "$SAIDA/capturas"
