#!/usr/bin/env bash
# Fails if any tracked text file contains an em dash (U+2014) or en dash (U+2013).
set -euo pipefail
if git grep -n -I -e $'\xe2\x80\x94' -e $'\xe2\x80\x93' -- .; then
  echo "Found em or en dashes. Replace them before committing."
  exit 1
fi
echo "No em or en dashes found."
