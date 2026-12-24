#!/usr/bin/env bash
# Checks the local stack of compose.yaml end to end, with an image that is already built:
#
#   scripts/compose-check.sh [IMAGE]     (default: timeledger-api:local; it is tagged as that)
#
# - the steps run in order and finish with exit code 0 (bootstrap, migrate, seed, then the API);
# - a demo user signs in at Keycloak like a browser (code flow with PKCE) and calls /api/me;
# - a second "up" skips the bootstrap and the demo data and still finishes;
# - with Keycloak stopped, the API answers 401 to a token and /readyz stays 200.
# The stack and its data are removed at the end, also after a failure.
set -euo pipefail

image=${1:-timeledger-api:local}
cd "$(dirname "$0")/.."
if [[ $image != timeledger-api:local ]]; then
  docker tag "$image" timeledger-api:local
fi

passed=0
failed=0
check() {
  local name=$1 expected=$2 actual=$3
  if [[ $actual == "$expected" ]]; then
    echo "PASS  $name"
    passed=$((passed + 1))
  else
    echo "FAIL  $name: expected '$expected', got '$actual'"
    failed=$((failed + 1))
  fi
}

jar=$(mktemp)
cleanup() {
  rm -f "$jar"
  if ((failed > 0)); then
    docker compose logs --no-color --tail 40 || true
  fi
  docker compose down -v >/dev/null 2>&1 || true
}
trap cleanup EXIT

kc=http://localhost:8180/realms/timeledger
api=http://127.0.0.1:8080
redirect=http://localhost:4200/

# An access token for $1 (password "demo"), the way the browser gets one.
sign_in() {
  local verifier challenge page action location code
  : >"$jar"
  verifier=$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')
  challenge=$(printf '%s' "$verifier" | openssl dgst -sha256 -binary | base64 | tr '+/' '-_' | tr -d '=\n')
  page=$(curl -sf -c "$jar" -G "$kc/protocol/openid-connect/auth" \
    --data-urlencode client_id=timeledger-web --data-urlencode response_type=code \
    --data-urlencode scope=openid --data-urlencode redirect_uri="$redirect" \
    --data-urlencode state=check --data-urlencode code_challenge="$challenge" \
    --data-urlencode code_challenge_method=S256)
  action=$(grep -oE 'action="[^"]+"' <<<"$page" | head -1 | sed -e 's/^action="//' -e 's/"$//' -e 's/&amp;/\&/g')
  location=$(curl -s -b "$jar" -o /dev/null -w '%{redirect_url}' "$action" \
    --data-urlencode "username=$1" --data-urlencode password=demo --data-urlencode credentialId=)
  code=$(grep -oE '[?&]code=[^&]+' <<<"$location" | cut -d= -f2)
  curl -sf "$kc/protocol/openid-connect/token" --data-urlencode grant_type=authorization_code \
    --data-urlencode client_id=timeledger-web --data-urlencode code="$code" \
    --data-urlencode redirect_uri="$redirect" --data-urlencode code_verifier="$verifier" |
    python3 -I -c 'import json, sys; print(json.load(sys.stdin)["access_token"])'
}

wait_healthy() {
  for _ in $(seq 1 90); do
    if [[ $(docker inspect -f '{{.State.Health.Status}}' "timeledger-$1-1" 2>/dev/null) == healthy ]]; then
      return 0
    fi
    sleep 2
  done
  return 1
}

wait_ready() {
  for _ in $(seq 1 60); do
    if [[ $(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8081/readyz) == 200 ]]; then
      return 0
    fi
    sleep 1
  done
  return 1
}

docker compose down -v >/dev/null 2>&1 || true
# Keycloak's image is built from apps/api/dev/keycloak/Dockerfile (a pinned FROM line only); the
# API's image is the one given above. The web edge is left out: this checks the API's stack, and
# the browser tests (scripts/e2e.sh) check the edge.
docker compose build --quiet keycloak
up=0
docker compose up --no-build -d --quiet-pull api keycloak || up=$?
check "first up" 0 "$up"
for step in db-bootstrap migrate seed; do
  check "$step finished" "exited 0" \
    "$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' "timeledger-$step-1")"
done
wait_ready || true
wait_healthy keycloak || true

user=$(python3 -I -c 'import json, sys; print(json.load(open(sys.argv[1]))["users"][0]["username"])' \
  apps/api/dev/keycloak/timeledger-realm.json)
token=$(sign_in "$user" || true)
check "a demo user signs in" yes "$([[ -n $token ]] && echo yes || echo no)"
me=$(curl -s -H "Authorization: Bearer $token" "$api/api/me")
check "/api/me knows the user" "$user" \
  "$(python3 -I -c 'import json, sys; print(json.loads(sys.argv[1]).get("email"))' "$me" 2>/dev/null || true)"
check "/api/me without a token" 401 "$(curl -s -o /dev/null -w '%{http_code}' "$api/api/me")"

up=0
docker compose up --no-build -d --quiet-pull api keycloak || up=$?
check "second up" 0 "$up"
check "the second bootstrap is skipped" 1 \
  "$(docker compose logs db-bootstrap 2>/dev/null | grep -c 'already done' || true)"
check "the second seed writes nothing" "exited 0" \
  "$(docker inspect -f '{{.State.Status}} {{.State.ExitCode}}' timeledger-seed-1)"

docker compose stop keycloak >/dev/null 2>&1
# A token signed by a key the API has never seen: it must read the keys, and cannot.
other=$(python3 -I -c 'import base64, json; e = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode(); print(e({"alg": "RS256", "kid": "unknown"}) + "." + e({"sub": "x"}) + ".c2ln")')
check "a token while Keycloak is down" 401 \
  "$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $other" "$api/api/me")"
check "/readyz while Keycloak is down" 200 \
  "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8081/readyz)"

echo "compose check: $passed passed, $failed failed"
((failed == 0))
