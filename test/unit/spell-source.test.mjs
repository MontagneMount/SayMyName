import test from 'node:test';
import assert from 'node:assert/strict';
import { myWordsToSpellItems } from '../../src/lib/spellSource.js';

test('myWordsToSpellItems：保持热度顺序、去重、挑含该词的例句', () => {
  const r = myWordsToSpellItems([
    {
      word: 'weather',
      heat: 3,
      contexts: [
        { text: 'No match here.', segId: 's1' },
        { text: 'The weather is nice.', segId: 's2' },
      ],
    },
    { word: 'quiet', heat: 2, contexts: [] },
    { word: 'Weather', heat: 1, contexts: [] },
    { word: '', heat: 1 },
    { word: 'a.b', heat: 1 },
  ]);
  assert.deepEqual(
    r.map((x) => x.target),
    ['weather', 'quiet'],
  );
  assert.equal(r[0].sentence, 'The weather is nice.');
  assert.equal(r[0].segId, 's2');
  assert.equal(r[1].sentence, '');
  assert.equal(r[0].weight, 3);
});

test('myWordsToSpellItems：空输入', () => {
  assert.deepEqual(myWordsToSpellItems(null), []);
  assert.deepEqual(myWordsToSpellItems([]), []);
});
