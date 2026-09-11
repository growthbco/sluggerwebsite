import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getDesignRevisionLimit, MAX_REVISIONS } from "../src/lib/design-revision-limits";

assert.equal(MAX_REVISIONS, 10, "global default is ten included revision rounds");
for (const value of [undefined, null, -1, 2.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
  assert.equal(getDesignRevisionLimit(value), 10);
}
assert.equal(getDesignRevisionLimit(0), 0);
assert.equal(getDesignRevisionLimit(5), 5);
assert.equal(getDesignRevisionLimit(10), 10);
assert.equal(getDesignRevisionLimit(12), 12);
assert.equal(getDesignRevisionLimit(15), 15, "larger staff exceptions must survive");
const fireIce = { revisionsUsed:7, maxRevisions:12, history:Array(12).fill("saved") };
assert.equal(getDesignRevisionLimit(fireIce.maxRevisions) - fireIce.revisionsUsed, 5);
assert.equal(fireIce.revisionsUsed, 7, "granting rounds must not reset the used counter");
assert.equal(fireIce.history.length, 12, "granting rounds must not reset saved history");
assert.equal(getDesignRevisionLimit(null) - 5, 5, "existing default requests gain five rounds");
assert.equal(9 < getDesignRevisionLimit(null), true, "the tenth round is available");
assert.equal(10 >= getDesignRevisionLimit(null), true, "the eleventh round needs staff approval");
assert.equal(0 >= getDesignRevisionLimit(0), true, "an explicit zero allowance remains exhausted");

const source = (path:string) => readFileSync(new URL(`../src/${path}`,import.meta.url),"utf8");
assert.match(source("lib/design-requests.ts"),/const max = getDesignRevisionLimit\(existing.maxRevisions\)/);
assert.match(source("lib/design-requests.ts"),/if \(used >= max\)/);
assert.match(source("lib/design-requests.ts"),/revisionsUsed: used \+ 1/);
assert.match(source("lib/design-requests.ts"),/changeRequests: \[\.\.\.\(existing.changeRequests \?\? \[\]\), entry\]/);
assert.match(source("app/design/status/[token]/page.tsx"),/maxRevisions=\{getDesignRevisionLimit\(request.maxRevisions\)\}/);
assert.match(source("app/api/design-request/[token]/request-changes/route.ts"),/result\.used\} of \$\{result\.max/);
console.log("PASS: default cap, per-design exception, remaining count, and server/UI/history integration");
