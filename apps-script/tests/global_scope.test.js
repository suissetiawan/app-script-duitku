const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Apps Script loads every .js/.gs file into ONE shared global scope, while Node
// tests load each file as its own module. Compiling all sources together catches
// duplicate top-level const/let/class names (e.g. two files declaring `_bool`),
// which would otherwise only fail at runtime in Apps Script.
test('all Apps Script sources compile together in one global scope', () => {
  const dir = path.join(__dirname, '..', 'src');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.js')).sort();
  assert.ok(files.length > 0);
  const source = files.map(f => `// ---- ${f}\n${fs.readFileSync(path.join(dir, f), 'utf8')}`).join('\n;\n');
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'apps-script-bundle.js' }));
});
