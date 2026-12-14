import { supabase } from './supabase';

// Contagem de público do portal: códigos aleatórios guardados no aparelho, sem dados pessoais
const CHAVE_VISITANTE = 'folha_visitante';
const CHAVE_VISITA = 'folha_visita';
const CHAVE_EQUIPE = 'folha_equipe';
const PAUSA_ENTRE_VISITAS = 30 * 60 * 1000;

export type PaginaPortal = 'capa' | 'noticia' | 'editoria' | 'classificados' | 'midia-impressa' | 'institucional';
export interface ItemRelatorio { nome: string; total: number }
export interface TotaisAudiencia {
  visitantes: number; voltaram: number; visitas: number; paginas: number; cadastros: number; newsletter: number;
}
export interface AnuncioDia { patrocinador: string; titulo: string; dia: string; exibicoes: number; cliques: number }
export interface RelatorioAudiencia {
  contagemDesde: string | null;
  atual: TotaisAudiencia;
  anterior: TotaisAudiencia;
  cadastrosTotal: number;
  newsletterTotal: number;
  visitasPorDia: Record<string, number>;
  cadastrosPorDia: Record<string, number>;
  horas: Record<string, number>;
  noticias: ItemRelatorio[];
  editorias: ItemRelatorio[];
  areas: ItemRelatorio[];
  origens: ItemRelatorio[];
  aparelhos: ItemRelatorio[];
  cidades: ItemRelatorio[];
  anuncios: AnuncioDia[];
}

export function origemDaVisita(referrer: string, endereco: string, agente: string): string {
  const url = new URL(endereco);
  const pista = `${referrer} ${url.searchParams.get('utm_source') || ''}`.toLowerCase();
  if (/whatsapp|wa\.me/.test(pista)) return 'whatsapp';
  if (/instagram/.test(pista) || /instagram/i.test(agente)) return 'instagram';
  if (/facebook|fb\.com|fb\.me/.test(pista) || /FBAN|FBAV/.test(agente) || url.searchParams.has('fbclid')) return 'facebook';
  if (/google/.test(pista)) return 'google';
  if (!referrer || referrer.includes(url.host)) return 'direto';
  return 'outros';
}

export function aparelhoDoVisitante(agente: string): string {
  if (/iPad|Tablet/i.test(agente) || (/Android/i.test(agente) && !/Mobile/i.test(agente))) return 'tablet';
  return /Mobi|iPhone|Android/i.test(agente) ? 'celular' : 'computador';
}

export const ehRobo = (agente: string): boolean =>
  /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|preview|monitor/i.test(agente);

// crypto.randomUUID só existe em navegadores mais novos
function novoCodigo(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Continua a visita em andamento ou começa outra depois de 30 minutos parado. */
export function visitaAtual(salva: string | null, agora: number, origem: string) {
  try {
    const v = salva ? JSON.parse(salva) : null;
    if (v?.id && v.origem && agora - v.ultima < PAUSA_ENTRE_VISITAS) {
      return { id: v.id as string, origem: v.origem as string, ultima: agora };
    }
  } catch { /* valor estragado: começa outra visita */ }
  return { id: novoCodigo(), origem, ultima: agora };
}

export const audienciaService = {
  // Aparelho usado pela equipe deixa de contar, mesmo depois de sair da conta
  marcarAparelhoDaEquipe(): void {
    try { localStorage.setItem(CHAVE_EQUIPE, '1'); } catch { /* armazenamento bloqueado */ }
  },

  registrarPagina(pagina: PaginaPortal, articleId: string | null): void {
    if (!supabase || navigator.webdriver || ehRobo(navigator.userAgent) || location.hostname === 'localhost') return;
    try {
      if (localStorage.getItem(CHAVE_EQUIPE)) return;
      let visitante = localStorage.getItem(CHAVE_VISITANTE);
      if (!visitante) {
        visitante = novoCodigo();
        localStorage.setItem(CHAVE_VISITANTE, visitante);
      }
      const visita = visitaAtual(localStorage.getItem(CHAVE_VISITA), Date.now(),
        origemDaVisita(document.referrer, location.href, navigator.userAgent));
      localStorage.setItem(CHAVE_VISITA, JSON.stringify(visita));
      supabase.rpc('record_page_view', {
        p_visitor: visitante, p_session: visita.id, p_page: pagina, p_article_id: articleId,
        p_source: visita.origem, p_device: aparelhoDoVisitante(navigator.userAgent)
      }).then(({ error }) => {
        if (error) console.warn('Aviso: visita não registrada:', error.message);
      });
    } catch { /* armazenamento bloqueado pelo navegador: não conta */ }
  },

  async relatorio(de: string, ate: string): Promise<RelatorioAudiencia> {
    if (!supabase) throw new Error('Banco de dados não configurado.');
    const { data, error } = await supabase.rpc('audience_report', { p_from: de, p_to: ate });
    if (error) throw new Error(error.message);
    return data as RelatorioAudiencia;
  }
};

// ---------- Contas do relatório ----------

/** Data de hoje em Sergipe (AAAA-MM-DD). */
export const hojeEmSergipe = (): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Maceio', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export const somarDias = (dia: string, n: number): string => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const dataBr = (dia: string): string => dia.split('-').reverse().join('/');

/** Preenche os dias sem movimento com zero; acima de 62 dias, soma por mês. */
export function serieDoPeriodo(porDia: Record<string, number>, de: string, ate: string): ItemRelatorio[] {
  const dias: string[] = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) dias.push(d);
  if (dias.length <= 62) return dias.map(d => ({ nome: dataBr(d).slice(0, 5), total: porDia[d] || 0 }));
  const meses = new Map<string, number>();
  for (const d of dias) {
    const mes = `${d.slice(5, 7)}/${d.slice(0, 4)}`;
    meses.set(mes, (meses.get(mes) || 0) + (porDia[d] || 0));
  }
  return [...meses].map(([nome, total]) => ({ nome, total }));
}

/** Variação em relação ao período anterior; null quando não há base para comparar. */
export const variacao = (atual: number, anterior: number): number | null =>
  anterior > 0 ? Math.round(((atual - anterior) / anterior) * 100) : null;

export interface LinhaPatrocinador { nome: string; exibicoes: number; cliques: number }
export function somarAnuncios(anuncios: AnuncioDia[], por: 'patrocinador' | 'titulo'): LinhaPatrocinador[] {
  const soma = new Map<string, LinhaPatrocinador>();
  for (const a of anuncios) {
    const linha = soma.get(a[por]) || { nome: a[por], exibicoes: 0, cliques: 0 };
    linha.exibicoes += a.exibicoes;
    linha.cliques += a.cliques;
    soma.set(a[por], linha);
  }
  return [...soma.values()].sort((x, y) => y.exibicoes - x.exibicoes || x.nome.localeCompare(y.nome));
}
