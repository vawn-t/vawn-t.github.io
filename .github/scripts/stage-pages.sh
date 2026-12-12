#!/usr/bin/env bash
set -euo pipefail

destination=${1:?Pass a new directory for the Pages artifact}
mkdir -- "$destination"

git archive --format=tar HEAD -- \
  index.html .htaccess assets css js ask-vawn ask-vawn-preview \
  field-frequency launchpad misprint-studio our-wedding type-break docs/vawn.pdf |
  tar -xf - -C "$destination"