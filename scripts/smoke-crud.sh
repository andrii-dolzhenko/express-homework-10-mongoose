#!/usr/bin/env bash
set -euo pipefail
BASE=http://127.0.0.1:3000
ROUTE="$BASE/articles/database"
COOKIE_JAR=$(mktemp)
RESPONSE=$(mktemp)
chmod 600 "$COOKIE_JAR" "$RESPONSE"
RUN_ID=$(node -e 'console.log(require("node:crypto").randomUUID())')
AUTHOR="HW09 smoke $RUN_ID"
printf 'Temporary author: %s\n' "$AUTHOR"
AUTHENTICATED=0
CLEANED=0
cleanup() {
  local code=$?
  if [ "$AUTHENTICATED" = 1 ] && [ "$CLEANED" = 0 ]; then
    if ! curl -fsS --max-time 30 -b "$COOKIE_JAR" -X DELETE \
      -H 'Content-Type: application/json' -H 'X-Database-Request: true' \
      --data "{\"filter\":{\"author\":\"$AUTHOR\"}}" "$ROUTE/many" >/dev/null; then
      printf 'Cleanup failed; inspect temporary author: %s\n' "$AUTHOR" >&2
      code=1
    fi
  fi
  rm -f "$COOKIE_JAR" "$RESPONSE"
  return "$code"
}
trap cleanup EXIT

request() {
  local expected="$1" method="$2" url="$3" status
  shift 3
  status=$(curl -sS --max-time 30 -o "$RESPONSE" -w '%{http_code}' \
    -b "$COOKIE_JAR" -c "$COOKIE_JAR" -X "$method" \
    -H 'Content-Type: application/json' \
    -H 'X-Database-Request: true' "$@" "$url")
  cat "$RESPONSE" >&2
  printf '\nHTTP %s\n' "$status" >&2
  test "$status" = "$expected"
}


assert_result() {
  node -e '
    const assert = require("node:assert/strict")
    const result = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))
    const expected = JSON.parse(process.argv[2])
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(result[key], value)
  ' "$RESPONSE" "$1"
}

request 201 POST "$BASE/auth/register" --data \
  "{\"email\":\"hw09-$RUN_ID@example.com\",\"password\":\"ExampleOnly123!\"}"

AUTHENTICATED=1

# Reject invalid request metadata and payloads without mutation.
test "$(curl -sS --max-time 30 -b "$COOKIE_JAR" -o "$RESPONSE" -w '%{http_code}' \
  -H 'Content-Type: application/json' --data '{}' "$ROUTE")" = 403
request 403 POST "$ROUTE" -H 'Sec-Fetch-Site: cross-site' --data '{}'
request 400 POST "$ROUTE" --data '{}'
request 400 DELETE "$ROUTE/many" --data '{"filter":{}}'

# insertOne
request 201 POST "$ROUTE" --data \
  "{\"title\":\"Smoke one\",\"description\":\"Temporary article\",\"category\":\"Temporary\",\"author\":\"$AUTHOR\"}"
ID=$(node -e 'const r=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); if (!/^[a-f0-9]{24}$/i.test(r.insertedId)) process.exit(1); console.log(r.insertedId)' "$RESPONSE")

assert_result '{"acknowledged":true}'

# insertMany
request 201 POST "$ROUTE/many" --data \
  "[{\"title\":\"Smoke two\",\"description\":\"Temporary article\",\"category\":\"Temporary\",\"author\":\"$AUTHOR\"},{\"title\":\"Smoke three\",\"description\":\"Temporary article\",\"category\":\"Temporary\",\"author\":\"$AUTHOR\"}]"

assert_result '{"acknowledged":true,"insertedCount":2}'
node -e 'const r=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); const a=require("node:assert/strict"); a.equal(r.insertedIds.length,2); a.equal(new Set([process.argv[2],...r.insertedIds]).size,3); a.ok(r.insertedIds.every(id=>/^[a-f0-9]{24}$/i.test(id)))' "$RESPONSE" "$ID"

# updateOne
request 200 PATCH "$ROUTE/$ID" --data '{"title":"Smoke updated"}'

assert_result '{"acknowledged":true,"matchedCount":1,"modifiedCount":1}'

# updateMany
request 200 PATCH "$ROUTE/many" --data \
  "{\"filter\":{\"author\":\"$AUTHOR\",\"category\":\"Temporary\"},\"update\":{\"category\":\"Updated\"}}"

assert_result '{"acknowledged":true,"matchedCount":3,"modifiedCount":3}'

# replaceOne
request 200 PUT "$ROUTE/$ID" --data \
  "{\"title\":\"Smoke replacement\",\"description\":\"Replacement article\",\"category\":\"Updated\",\"author\":\"$AUTHOR\"}"

assert_result '{"acknowledged":true,"matchedCount":1,"modifiedCount":1}'

# find and projection
curl -fsS --max-time 30 -G "$ROUTE/search" \
  --data-urlencode "author=$AUTHOR" \
  --data-urlencode 'fields=title,category,-_id' -o "$RESPONSE"
node -e '
  const assert = require("node:assert/strict")
  const r = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))
  assert.equal(r.count, 3)
  assert.deepEqual(r.documents.sort((a,b)=>a.title.localeCompare(b.title)), ["Smoke replacement","Smoke three","Smoke two"].map(title=>({title,category:"Updated"})))
  console.log("Projection and updated documents: PASS")
' "$RESPONSE"

# deleteOne
request 200 DELETE "$ROUTE/$ID"

assert_result '{"acknowledged":true,"deletedCount":1}'

# deleteMany (only this run's documents)
request 200 DELETE "$ROUTE/many" --data \
  "{\"filter\":{\"author\":\"$AUTHOR\"}}"

assert_result '{"acknowledged":true,"deletedCount":2}'

# Verify cleanup
curl -fsS --max-time 30 -G "$ROUTE/search" \
  --data-urlencode "author=$AUTHOR" -o "$RESPONSE"
node -e 'const r=JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8")); require("node:assert/strict").deepEqual(r,{count:0,documents:[]}); console.log("Cleanup: PASS")' "$RESPONSE"
CLEANED=1
request 204 POST "$BASE/auth/logout"
request 401 POST "$ROUTE" --data '{}'
