#!/usr/bin/env bash
set -euo pipefail

SERVICE_NAME="${VOIZE_SERVICE_NAME:-voize}"
REGION="${VOIZE_REGION:-asia-southeast1}"
PROJECT_ID="${GOOGLE_CLOUD_PROJECT:-gdp-event-6c2kax}"

echo "Deleting Cloud Run service '${SERVICE_NAME}' in region '${REGION}' (project: '${PROJECT_ID}')..."
gcloud run services delete "${SERVICE_NAME}" \
  --region="${REGION}" \
  --project="${PROJECT_ID}" \
  --quiet

echo "Teardown complete."
