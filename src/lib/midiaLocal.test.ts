import test from 'node:test';
import assert from 'node:assert/strict';
import { urlDaMidia } from './midiaLocal';
import { ANUNCIOS_LOCAIS } from '../data/anunciosLocais';

const SUPABASE = 'https://qqjqbdpemydxdzlufgfo.supabase.co/storage/v1/object/public/media/ads/';
const algum = Object.entries(ANUNCIOS_LOCAIS)[0];

test('vídeo de anúncio que está no site passa a vir do próprio site', () => {
  assert.equal(urlDaMidia(`${SUPABASE}${algum[0]}`, '/'), `/anuncios/${algum[1]}`);
  assert.equal(urlDaMidia(`${SUPABASE}${algum[0]}?t=1`, '/'), `/anuncios/${algum[1]}`);
  assert.equal(urlDaMidia(`${SUPABASE}${algum[0]}`, '/portal/'), `/portal/anuncios/${algum[1]}`);
  assert.equal(urlDaMidia(`${SUPABASE}${algum[0]}`, './'), `/anuncios/${algum[1]}`);
});

test('o que não está no site fica como está', () => {
  for (const u of [
    `${SUPABASE}1794856114193-va8wkg.mp4`,                  // vídeo ainda só no Supabase
    `${SUPABASE}foto.jpg`,                                   // imagem
    'https://outro.supabase.co/storage/v1/object/public/images/public/1790682390811_x.mp4',
    'data:video/mp4;base64,AAAA', '', undefined,
  ]) assert.equal(urlDaMidia(u as string, '/'), u);
});

test('todo mapa aponta para um arquivo que existe em public/anuncios', async () => {
  const { existsSync } = await import('node:fs');
  for (const local of new Set(Object.values(ANUNCIOS_LOCAIS))) assert.ok(existsSync(`public/anuncios/${local}`), local);
});
