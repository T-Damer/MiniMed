import { strict as assert } from 'node:assert';
import { satchel, staff } from '@landing/scripts/emblems';

const closed = satchel(0);
const opened = satchel(1);
assert.deepEqual(closed.indices, opened.indices);
assert.equal(closed.vertices.length, opened.vertices.length);
assert.notDeepEqual(closed.vertices, opened.vertices);
for (const mesh of [closed, opened, staff()]) {
  const count = mesh.vertices.length / 7;
  assert.ok(Number.isInteger(count) && count > 0 && count <= 65536);
  assert.ok(mesh.vertices.every(Number.isFinite));
  assert.ok(mesh.indices.every((index) => Number.isInteger(index) && index >= 0 && index < count));
  assert.equal(mesh.indices.length % 3, 0);
}
