#!/usr/bin/env bash
set -euo pipefail

BASE=http://127.0.0.1:3000
# This check expects a fresh or unchanged set of 20 demonstration documents.
for run in 1 2; do
  docker compose exec -T app node scripts/seed-database.mjs | node -e '
    const assert = require("node:assert/strict")
    const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    console.log(result)
    assert.equal(result.database, "express_studio_hw09")
    assert.equal(result.seedDocuments, 20)
    assert.equal(result.totalArticles, 20)
    assert.equal(result.inserted + result.existing, 20)
    if (process.argv[1] === "2") {
      assert.equal(result.inserted, 0)
      assert.equal(result.existing, 20)
    }
  ' "$run"
done

test "$(curl -fsS --max-time 15 "$BASE/")" = 'Welcome to Express Studio - Docker and MongoDB'
for route in /demo /demo/icon /users /articles /articles/database /articles/database/search /favicon.ico /assets/favicon.svg; do
  test "$(curl -fsS --max-time 15 "$BASE$route" -o /dev/null -w '%{http_code}')" = 200
  printf 'HTTP check: %s PASS\n' "$route"
done

curl -fsS --max-time 15 "$BASE/articles/database/stats" | node -e '
const assert = require("node:assert/strict")
const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
assert.equal(result.totalArticles, 20)
assert.equal(result.uniqueAuthors, 6)
assert.equal(result.uniqueCategories, 5)
assert.equal(result.averageArticlesPerCategory, 4)
assert.deepEqual(result.categories.map(({category, count}) => [category, count]), [["Docker",6],["MongoDB",5],["Express",4],["Backend",3],["Security",2]])
console.log("Aggregation: PASS")'

curl -fsS --max-time 15 "$BASE/articles/database/paginated?sort=_id&order=asc&limit=5&skip=0" | node -e '
const assert = require("node:assert/strict")
const result = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
assert.equal(result.count, 5)
assert.equal(result.documents.length, 5)
assert.equal(result.documents[0]._id, "090000000000000000000001")
console.log("Pagination: PASS")'

curl -fsS --max-time 15 "$BASE/articles/database/cursor?sort=_id&order=asc&limit=20" | node -e '
const assert = require("node:assert/strict")
const records = require("node:fs").readFileSync(0, "utf8").trim().split("\n").map(line => JSON.parse(line))
assert.equal(records.length, 20)
assert.equal(new Set(records.map(record => record._id)).size, 20)
console.log("NDJSON streaming: PASS")'
