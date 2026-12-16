#!/bin/bash
set -eu
unset BLOB_READ_WRITE_TOKEN BOT_TOKEN CHAT_ID NO_RATE_LIMIT VERCEL VERCEL_ENV
export PORT=3000
umask 077
if [ ! -s "$HOME/.tempt-preview-password" ]; then
  node -p "require('node:crypto').randomBytes(20).toString('hex')" > "$HOME/.tempt-preview-password"
fi
export ADMIN_PASSWORD="$(cat "$HOME/.tempt-preview-password")"
nohup node server.js > /tmp/tempt-preview.log 2>&1 < /dev/null &
