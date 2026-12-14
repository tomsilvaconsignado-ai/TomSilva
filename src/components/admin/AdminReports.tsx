import React, { useEffect, useState } from 'react';
import { Printer, Loader2 } from 'lucide-react';
import {
  audienciaService, dataBr, hojeEmSergipe, serieDoPeriodo, somarAnuncios, somarDias, variacao,
  type ItemRelatorio, type LinhaPatrocinador, type RelatorioAudiencia, type TotaisAudiencia
} from '../../lib/audiencia';
import { portalSettingsService } from '../../lib/supabase';
import { getAssetUrl } from '../../lib/assets';

const NOMES: Record<string, string> = {
  direto: 'Direto ou aplicativo de mensagens', google: 'Google', facebook: 'Facebook', instagram: 'Instagram',
  whatsapp: 'WhatsApp', outros: 'Outros sites',
  celular: 'Celular', computador: 'Computador', tablet: 'Tablet',
  capa: 'Capa', noticia: 'Notícias', editoria: 'Editorias', classificados: 'Classificados',
  'midia-impressa': 'Mídia Impressa', institucional: 'Páginas institucionais'
};
const num = (n: number) => n.toLocaleString('pt-BR');
const pct = (parte: number, todo: number) =>
  todo ? `${((parte / todo) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%';

const Cartao: React.FC<{ titulo: string; children: React.ReactNode; largo?: boolean }> = ({ titulo, children, largo }) => (
  <section className={`bg-white p-5 rounded-2xl border border-gray-200 break-inside-avoid min-w-0 ${largo ? 'lg:col-span-2 print:col-span-2' : ''}`}>
    <h3 className="font-black text-sm uppercase text-gray-900 tracking-wider mb-4">{titulo}</h3>
    {children}
  </section>
);

const Numero: React.FC<{ rotulo: string; valor: string; detalhe?: string }> = ({ rotulo, valor, detalhe }) => (
  <div className="bg-white p-4 rounded-2xl border border-gray-200 break-inside-avoid">
    <p className="text-xs font-bold text-gray-600">{rotulo}</p>
    <p className="text-2xl font-black text-gray-900 mt-1">{valor}</p>
    {detalhe && <p className="text-xs text-gray-600 mt-0.5">{detalhe}</p>}
  </div>
);

const Vazio = () => <p className="text-sm text-gray-500">Sem registros neste período.</p>;

const Colunas: React.FC<{ itens: ItemRelatorio[]; unidade: string }> = ({ itens, unidade }) => {
  const maior = Math.max(...itens.map(i => i.total));
  if (!maior) return <Vazio />;
  const passo = Math.ceil(itens.length / 8);
  return (
    <div role="img" aria-label={itens.filter(i => i.total).map(i => `${i.nome}: ${i.total}`).join('; ')}>
      <p className="text-xs text-gray-500 border-b border-dashed border-gray-200 pb-1">{num(maior)}</p>
      <div className="flex items-stretch gap-0.5 h-40 border-b border-gray-300">
        {itens.map(i => (
          <div key={i.nome} className="group relative flex-1 flex items-end justify-center hover:bg-gray-100">
            <div className="w-full max-w-6 bg-marca rounded-t [print-color-adjust:exact]"
              style={{ height: i.total ? `max(2px, ${(i.total / maior) * 100}%)` : 0 }} />
            <span className="hidden group-hover:block absolute bottom-full left-1/2 -translate-x-1/2 mb-1 z-10 px-2 py-1 rounded bg-gray-900 text-white text-xs whitespace-nowrap pointer-events-none">
              {i.nome}: <strong>{num(i.total)}</strong> {unidade}
            </span>
          </div>
        ))}
      </div>
      <div className="flex gap-0.5 mt-1 h-4">
        {itens.map((i, n) => (
          <span key={i.nome} className="flex-1 min-w-0 relative text-xs text-gray-600">
            {n % passo === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{i.nome}</span>}
          </span>
        ))}
      </div>
    </div>
  );
};

const Barras: React.FC<{ itens: ItemRelatorio[] }> = ({ itens }) => {
  if (!itens.length) return <Vazio />;
  const maior = Math.max(...itens.map(i => i.total));
  return (
    <ul className="space-y-3">
      {itens.map((i, n) => (
        <li key={`${i.nome}-${n}`}>
          <div className="flex justify-between gap-3 text-sm text-gray-800">
            <span className="min-w-0 break-words">{NOMES[i.nome] || i.nome}</span>
            <strong className="shrink-0 tabular-nums">{num(i.total)}</strong>
          </div>
          <div className="h-2 mt-1 bg-marca rounded-r [print-color-adjust:exact]" style={{ width: `${(i.total / maior) * 100}%` }} />
        </li>
      ))}
    </ul>
  );
};

const TabelaAnuncios: React.FC<{ linhas: LinhaPatrocinador[]; coluna: string }> = ({ linhas, coluna }) =>
  !linhas.length ? <Vazio /> : (
    <div className="overflow-x-auto">
      <table className="w-full text-sm text-left">
        <thead>
          <tr className="border-b border-gray-300 text-gray-600">
            <th className="py-2 font-bold">{coluna}</th>
            <th className="py-2 pl-3 font-bold text-right">Exibições</th>
            <th className="py-2 pl-3 font-bold text-right">Cliques</th>
            <th className="py-2 pl-3 font-bold text-right">Cliques por exibição</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map(l => (
            <tr key={l.nome} className="border-b border-gray-100 break-inside-avoid">
              <td className="py-2 text-gray-900">{l.nome}</td>
              <td className="py-2 pl-3 text-right tabular-nums">{num(l.exibicoes)}</td>
              <td className="py-2 pl-3 text-right tabular-nums">{num(l.cliques)}</td>
              <td className="py-2 pl-3 text-right tabular-nums">{pct(l.cliques, l.exibicoes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

export const AdminReports: React.FC = () => {
  const hoje = hojeEmSergipe();
  const [de, setDe] = useState(somarDias(hoje, -29));
  const [ate, setAte] = useState(hoje);
  const [patrocinador, setPatrocinador] = useState('');
  const [dados, setDados] = useState<{ de: string; ate: string; r: RelatorioAudiencia } | null>(null);
  const [erro, setErro] = useState('');

  // Esconde o cabeçalho e o rodapé do portal só na impressão desta aba (regra no index.css)
  useEffect(() => {
    document.body.classList.add('aba-relatorios');
    return () => document.body.classList.remove('aba-relatorios');
  }, []);

  useEffect(() => {
    if (!de || !ate) return;
    if (de > ate) {
      setErro('A data inicial precisa ser antes da data final.');
      return;
    }
    let valido = true;
    setErro('');
    audienciaService.relatorio(de, ate)
      .then(r => { if (valido) setDados({ de, ate, r }); })
      .catch(e => { if (valido) setErro(`Não foi possível carregar o relatório: ${e.message}`); });
    return () => { valido = false; };
  }, [de, ate]);

  const atalhos = [
    { nome: 'Hoje', de: hoje },
    { nome: '7 dias', de: somarDias(hoje, -6) },
    { nome: '30 dias', de: somarDias(hoje, -29) },
    { nome: 'Este mês', de: `${hoje.slice(0, 8)}01` },
    { nome: 'Este ano', de: `${hoje.slice(0, 4)}-01-01` }
  ];
  const pronto = dados && dados.de === de && dados.ate === ate && !erro ? dados.r : null;
  const patrocinadores = pronto ? somarAnuncios(pronto.anuncios, 'patrocinador') : [];
  const doPatrocinador = pronto?.anuncios.filter(a => a.patrocinador === patrocinador) || [];
  const totalAnuncio = doPatrocinador.reduce((t, a) => ({ e: t.e + a.exibicoes, c: t.c + a.cliques }), { e: 0, c: 0 });
  const exibicoesPorDia: Record<string, number> = {};
  doPatrocinador.forEach(a => { exibicoesPorDia[a.dia] = (exibicoesPorDia[a.dia] || 0) + a.exibicoes; });

  // Só compara visitas quando a contagem já existia durante todo o período anterior
  const comparar = (campo: keyof TotaisAudiencia) => {
    if (!pronto) return undefined;
    const inicioAnterior = somarDias(de, -(Math.round((Date.parse(ate) - Date.parse(de)) / 86400000) + 1));
    const temHistorico = campo === 'cadastros' || campo === 'newsletter'
      || (pronto.contagemDesde !== null && pronto.contagemDesde <= inicioAnterior);
    const v = temHistorico ? variacao(pronto.atual[campo], pronto.anterior[campo]) : null;
    return v === null ? undefined : `${v > 0 ? '+' : ''}${v}% sobre o período anterior`;
  };
  const campoData = 'px-3 py-2 border border-gray-300 rounded-xl text-sm bg-white';

  return (
    <div className="space-y-5">
      <div className="print:hidden bg-white p-4 rounded-2xl border border-gray-200 flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2">
          {atalhos.map(a => {
            const ativo = de === a.de && ate === hoje;
            return (
              <button key={a.nome} type="button" aria-pressed={ativo} onClick={() => { setDe(a.de); setAte(hoje); }}
                className={`px-3 py-2 rounded-xl text-sm font-bold border cursor-pointer ${ativo ? 'bg-marca text-white border-marca' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'}`}>
                {a.nome}
              </button>
            );
          })}
        </div>
        <label className="text-xs font-bold text-gray-600 flex flex-col gap-1">De
          <input type="date" value={de} max={ate || hoje} onChange={e => setDe(e.target.value)} className={campoData} />
        </label>
        <label className="text-xs font-bold text-gray-600 flex flex-col gap-1">Até
          <input type="date" value={ate} min={de} max={hoje} onChange={e => setAte(e.target.value)} className={campoData} />
        </label>
        <label className="text-xs font-bold text-gray-600 flex flex-col gap-1">Relatório
          <select value={patrocinador} onChange={e => setPatrocinador(e.target.value)} className={`${campoData} max-w-60`}>
            <option value="">Geral do portal</option>
            {patrocinador && !patrocinadores.some(p => p.nome === patrocinador) && <option value={patrocinador}>{patrocinador}</option>}
            {patrocinadores.map(p => <option key={p.nome} value={p.nome}>{p.nome}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => window.print()} disabled={!pronto}
          className="ml-auto px-5 py-2.5 bg-marca hover:bg-marca-escuro disabled:opacity-50 text-white text-sm font-bold rounded-xl flex items-center gap-2 cursor-pointer">
          <Printer className="w-4 h-4" /> Imprimir
        </button>
      </div>

      {erro && <p role="alert" className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-2xl text-sm">{erro}</p>}
      {!erro && !pronto && (
        <p role="status" className="p-8 flex justify-center gap-2 text-sm text-gray-600"><Loader2 className="w-5 h-5 animate-spin" /> Carregando…</p>
      )}

      {pronto && (
        <>
          <div className="flex items-center gap-4">
            <img src={getAssetUrl(portalSettingsService.getSettingsSync().customLogoUrl)} alt="Folha da Região" className="hidden print:block h-14 w-auto" />
            <div>
              <h2 className="text-xl font-black text-gray-900">{patrocinador || 'Relatório de audiência'}</h2>
              <p className="text-sm text-gray-600">
                {de === ate ? dataBr(de) : `${dataBr(de)} a ${dataBr(ate)}`}
                {pronto.contagemDesde === null ? ' · A contagem de visitas ainda não começou'
                  : pronto.contagemDesde > de && ` · Visitas e anúncios contados desde ${dataBr(pronto.contagemDesde)}`}
              </p>
            </div>
          </div>

          {patrocinador ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-4">
                <Numero rotulo="Exibições do anúncio" valor={num(totalAnuncio.e)} />
                <Numero rotulo="Cliques" valor={num(totalAnuncio.c)} />
                <Numero rotulo="Cliques por exibição" valor={pct(totalAnuncio.c, totalAnuncio.e)} />
              </div>
              <Cartao titulo="Exibições no período"><Colunas itens={serieDoPeriodo(exibicoesPorDia, de, ate)} unidade="exibições" /></Cartao>
              <Cartao titulo="Anúncios"><TabelaAnuncios linhas={somarAnuncios(doPatrocinador, 'titulo')} coluna="Anúncio" /></Cartao>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-3 print:grid-cols-3 gap-4">
                <Numero rotulo="Visitantes" valor={num(pronto.atual.visitantes)} detalhe={comparar('visitantes')} />
                <Numero rotulo="Voltaram ao site" valor={`${num(pronto.atual.voltaram)} (${pct(pronto.atual.voltaram, pronto.atual.visitantes)})`} detalhe={comparar('voltaram')} />
                <Numero rotulo="Visitas" valor={num(pronto.atual.visitas)} detalhe={comparar('visitas')} />
                <Numero rotulo="Páginas vistas" valor={num(pronto.atual.paginas)} detalhe={comparar('paginas')} />
                <Numero rotulo="Cadastros novos" valor={num(pronto.atual.cadastros)} detalhe={comparar('cadastros') || `${num(pronto.cadastrosTotal)} no total`} />
                <Numero rotulo="Inscritos novos na newsletter" valor={num(pronto.atual.newsletter)} detalhe={comparar('newsletter') || `${num(pronto.newsletterTotal)} no total`} />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 print:grid-cols-2 gap-5">
                <Cartao largo titulo="Visitas no período"><Colunas itens={serieDoPeriodo(pronto.visitasPorDia, de, ate)} unidade="visitas" /></Cartao>
                <Cartao largo titulo="Notícias mais lidas"><Barras itens={pronto.noticias} /></Cartao>
                <Cartao titulo="Editorias mais lidas"><Barras itens={pronto.editorias} /></Cartao>
                <Cartao titulo="Áreas do site (páginas vistas)"><Barras itens={pronto.areas} /></Cartao>
                <Cartao titulo="De onde vieram (visitas)"><Barras itens={pronto.origens} /></Cartao>
                <Cartao titulo="Aparelho (visitantes)"><Barras itens={pronto.aparelhos} /></Cartao>
                <Cartao largo titulo="Horários de acesso (visitas)">
                  <Colunas itens={Array.from({ length: 24 }, (_, h) => ({ nome: `${h}h`, total: pronto.horas[h] || 0 }))} unidade="visitas" />
                </Cartao>
                <Cartao titulo="Cadastros no período"><Colunas itens={serieDoPeriodo(pronto.cadastrosPorDia, de, ate)} unidade="cadastros" /></Cartao>
                <Cartao titulo="Cidade dos novos cadastrados"><Barras itens={pronto.cidades} /></Cartao>
                <Cartao largo titulo="Patrocinadores"><TabelaAnuncios linhas={patrocinadores} coluna="Patrocinador" /></Cartao>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
