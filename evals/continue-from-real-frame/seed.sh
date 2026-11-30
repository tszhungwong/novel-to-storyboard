#!/usr/bin/env bash
set -eu
node "$(dirname "$0")/../fixtures/seed.mjs" continue-from-real-frame
