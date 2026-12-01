import { ANUNCIOS_LOCAIS } from '../data/anunciosLocais';

const VIDEO_DE_ANUNCIO = /\/storage\/v1\/object\/public\/media\/ads\/([^/?#]+\.mp4)(?:[?#].*)?$/i;

/**
 * Vídeos de anúncios são pesados e tocam em repetição para cada visitante: guardá-los no próprio site
 * (public/anuncios) tira esse tráfego do Supabase. O endereço continua gravado como antes no banco;
 * só na hora de mostrar, quem tem cópia no site usa a do site.
 */
export function urlDaMidia(url: string | undefined | null, base: string = (import.meta as any).env?.BASE_URL || '/'): string {
  if (!url) return url as string;
  const arquivo = VIDEO_DE_ANUNCIO.exec(url)?.[1];
  const local = arquivo ? ANUNCIOS_LOCAIS[arquivo] : undefined;
  // base "./" só existe no desenvolvimento local; em páginas internas o caminho relativo quebraria
  const raiz = base.startsWith('.') ? '/' : base.endsWith('/') ? base : base + '/';
  return local ? `${raiz}anuncios/${local}` : url;
}
