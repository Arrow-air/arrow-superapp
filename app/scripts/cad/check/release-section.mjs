// Offline regression fixture, not a second source of CAD data. Split the release by pinned
// record reference. Use the editor's JSON.stringify number formatting and Git feature lines.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const [, , name, record] = process.argv;
const doc = JSON.parse(readFileSync(0, 'utf8'));
const features = doc.features.filter(f => f.records_blob === 'blobs/' + record + '.records');
assert.equal(features.length, 1);
const [feature] = features;
const parents = new Map(doc.components.map(c => [c.id, c.parent]));
function belongs(id) {
  while (parents.get(id)) id = parents.get(id);
  return id === feature.component;
}
doc.name = name;
doc.features = features;
doc.components = doc.components.filter(c => belongs(c.id));
doc.occurrences = doc.occurrences.filter(o => belongs(o.component));
delete doc.assembly;
const bodies = new Set(feature.body_names);
for (const key of ['body_components', 'body_offsets', 'materials', 'file_materials']) {
  const entries = Object.entries(doc[key]).filter(([body]) => bodies.has(body));
  if (entries.length) doc[key] = Object.fromEntries(entries);
  else delete doc[key];
}

const sorted = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value;
const lines = Object.keys(doc).sort().map(key => {
  const text = key === 'features' ? '[\n    ' + JSON.stringify(feature, sorted) + '\n  ]'
    : JSON.stringify(doc[key], sorted);
  return '  ' + JSON.stringify(key) + ': ' + text;
});
process.stdout.write('{\n' + lines.join(',\n') + '\n}\n');
