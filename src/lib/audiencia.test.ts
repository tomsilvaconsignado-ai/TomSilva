import test from 'node:test';
import assert from 'node:assert/strict';
import { aparelhoDoVisitante, ehRobo, origemDaVisita, serieDoPeriodo, somarAnuncios, somarDias, variacao, visitaAtual } from './audiencia';

const SITE = 'https://www.folhadaregiaonline.com.br/';

test('origem da visita', () => {
  assert.equal(origemDaVisita('', SITE, ''), 'direto');
  assert.equal(origemDaVisita(`${SITE}noticia/x/`, SITE, ''), 'direto');
  assert.equal(origemDaVisita('https://www.google.com.br/', SITE, ''), 'google');
  assert.equal(origemDaVisita('https://l.instagram.com/', SITE, ''), 'instagram');
  assert.equal(origemDaVisita('', `${SITE}?fbclid=abc`, ''), 'facebook');
  assert.equal(origemDaVisita('android-app://com.whatsapp/', SITE, ''), 'whatsapp');
  assert.equal(origemDaVisita('https://outrosite.com/', SITE, ''), 'outros');
});

test('aparelho e robôs', () => {
  assert.equal(aparelhoDoVisitante('Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari'), 'celular');
  assert.equal(aparelhoDoVisitante('Mozilla/5.0 (Linux; Android 14; SM-X200) Chrome/130 Safari'), 'tablet');
  assert.equal(aparelhoDoVisitante('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130'), 'computador');
  assert.ok(ehRobo('Mozilla/5.0 (compatible; Googlebot/2.1)'));
  assert.ok(!ehRobo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130'));
});

test('visita continua até 30 minutos parado, mantendo a origem', () => {
  const primeira = visitaAtual(null, 0, 'google');
  const segunda = visitaAtual(JSON.stringify(primeira), 29 * 60000, 'direto');
  assert.equal(segunda.id, primeira.id);
  assert.equal(segunda.origem, 'google');
  assert.notEqual(visitaAtual(JSON.stringify(segunda), 60 * 60000, 'direto').id, primeira.id);
  assert.match(visitaAtual('{estragado', 0, 'direto').id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('contas do relatório', () => {
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.deepEqual(serieDoPeriodo({ '2026-12-02': 5 }, '2026-12-01', '2026-12-03').map(x => x.total), [0, 5, 0]);
  assert.deepEqual(serieDoPeriodo({ '2026-01-02': 5, '2026-01-03': 1, '2026-03-31': 2 }, '2026-01-01', '2026-03-31'),
    [{ nome: '01/2026', total: 6 }, { nome: '02/2026', total: 0 }, { nome: '03/2026', total: 2 }]);
  assert.equal(variacao(15, 10), 50);
  assert.equal(variacao(15, 0), null);
  const a = { patrocinador: 'X', titulo: 'A', dia: '2026-12-01', exibicoes: 10, cliques: 1 };
  assert.deepEqual(somarAnuncios([a, { ...a, titulo: 'B', exibicoes: 5 }], 'patrocinador'), [{ nome: 'X', exibicoes: 15, cliques: 2 }]);
});
