// Zagon: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const { parseVideoTitle } = require('../js/youtube.js');

const cases = [
  ['Ansambel Saša Avsenika - Na Golici (Official Video)', 'Nekdo', 'Na Golici', 'Ansambel Saša Avsenika', []],
  ['Na Golici - Ansambel bratov Avsenik', 'Nekdo', 'Na Golici', 'Ansambel bratov Avsenik', []],
  ['Šuštarska polka - Lojze Slak', 'Lojze Slak - Topic', 'Šuštarska polka', 'Lojze Slak', ['polka']],
  ['Modrijani - Ti moja rožica | Uradni videospot', 'Modrijani', 'Ti moja rožica', 'Modrijani', []],
  ['Pastirček (valček, instrumental)', 'Janez Novak', 'Pastirček (valček, instrumental)', 'Janez Novak', ['valček', 'instrumental']],
  ['Čakaj me OFFICIAL VIDEO 4K', 'Trio Test', 'Čakaj me', 'Trio Test', []],
  ['Slakova polka (Shdow)', 'X', 'Slakova polka (Shdow)', 'X', ['polka']],
];
for (const [raw, channel, title, artist, categories] of cases) {
  test(raw, () => assert.deepStrictEqual(parseVideoTitle(raw, channel), { title, artist, categories }));
}
test('znan izvajalec na drugem mestu', () => {
  assert.strictEqual(parseVideoTitle('Trompetni odmev - Avsenik', 'Kanal', ['Avsenik']).artist, 'Avsenik');
});
