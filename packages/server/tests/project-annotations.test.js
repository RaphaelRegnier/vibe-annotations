import assert from 'node:assert/strict';
import test from 'node:test';
import { LocalAnnotationsServer } from '../lib/server.js';

const project = 'http://localhost:3000';

// Exercise the real preview and confirmation without opening a port or touching user data.
function fixture(annotations) {
  const server = Object.create(LocalAnnotationsServer.prototype);
  const saved = [];
  const removed = [];
  server.loadAnnotations = async () => annotations;
  server.saveAnnotations = async rows => saved.push(rows);
  server.recentlyDeleted = new Map();
  server.removeAttachmentFiles = async row => removed.push(row.id);
  return { server, saved, removed };
}

test('preview and deletion stay on the selected project', async () => {
  const own = { id: 'a', url: project + '/a', comment: 'here' };
  const other = { id: 'b', url: 'http://localhost:30001/b', comment: 'keep' };
  const { server, saved, removed } = fixture([own, other]);
  const url_pattern = project + '/*';
  const preview = await server.deleteProjectAnnotations({ url_pattern });
  assert.deepEqual(preview.urls_affected, [own.url]);
  assert.equal(saved.length, 0);
  const result = await server.deleteProjectAnnotations({ url_pattern, confirm: true });
  assert.equal(result.count, 1);
  assert.deepEqual(saved, [[other]]);
  assert.deepEqual(removed, ['a']);
  assert.deepEqual([...server.recentlyDeleted.keys()], ['a']);
});

for (const confirm of [false, true]) {
  test(`optional comments and truncation (confirm=${confirm})`, async () => {
    const url = project + '/design';
    const { server, saved } = fixture([
      { id: 'a', url },
      { id: 'b', url, comment: 'x'.repeat(101) }
    ]);
    const result = await server.deleteProjectAnnotations({ url_pattern: project + '/', confirm });
    const rows = confirm ? result.deleted_annotations : result.preview[url];
    assert.deepEqual(rows.map(row => row.comment), ['', 'x'.repeat(100) + '...']);
    assert.deepEqual(saved, confirm ? [[]] : []);
  });
}

test('project and path filters respect boundaries and retain exact matches', () => {
  const { server } = fixture([]);
  const rows = [project, project + '/app/page', project + '/apple', 'http://localhost:30001/',
    'https://localhost:3000/', 'invalid'].map(url => ({ url }));
  const match = pattern => server.filterByUrlPattern(rows, pattern);
  assert.deepEqual(match(project + '/'), rows.slice(0, 3));
  assert.deepEqual(match(project + '/app/*'), [rows[1]]);
  assert.deepEqual(match(project + '/app/page'), [rows[1]]);
  assert.deepEqual(match('*'), []);
});
