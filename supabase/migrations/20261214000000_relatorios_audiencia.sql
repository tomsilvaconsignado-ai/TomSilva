-- ==============================================================================
-- MIGRAÇÃO: Relatórios de audiência (aba Relatórios do painel)
--
-- 1. audience_views: uma linha por página vista. O visitante é um código aleatório
--    criado no aparelho; não guarda nome, e-mail, conta nem endereço IP.
-- 2. ad_daily_metrics: exibições e cliques dos anúncios por dia.
-- 3. audience_report(): números prontos por período, só para administradores.
-- Ninguém lê nem grava direto nas tabelas: só pelas funções abaixo.
-- Pode ser executada mais de uma vez sem duplicar nada.
-- ==============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.audience_views (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'America/Maceio')::date,
  visitor_id UUID NOT NULL,
  session_id UUID NOT NULL,
  page TEXT NOT NULL,
  article_id TEXT,
  source TEXT NOT NULL,
  device TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audience_views_day ON public.audience_views(day);
CREATE INDEX IF NOT EXISTS idx_audience_views_visitor ON public.audience_views(visitor_id, day);
CREATE INDEX IF NOT EXISTS idx_audience_views_created_at ON public.audience_views(created_at);

-- Nome e título ficam copiados para o relatório continuar certo se o anúncio for excluído
CREATE TABLE IF NOT EXISTS public.ad_daily_metrics (
  ad_id TEXT NOT NULL,
  day DATE NOT NULL,
  sponsor_name TEXT NOT NULL,
  title TEXT NOT NULL,
  impressions INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ad_id, day)
);
CREATE INDEX IF NOT EXISTS idx_ad_daily_metrics_day ON public.ad_daily_metrics(day);

ALTER TABLE public.audience_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ad_daily_metrics ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audience_views, public.ad_daily_metrics FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_page_view(
  p_visitor UUID, p_session UUID, p_page TEXT, p_article_id TEXT, p_source TEXT, p_device TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_visitor IS NULL OR p_session IS NULL
    OR COALESCE(p_page, '') NOT IN ('capa', 'noticia', 'editoria', 'classificados', 'midia-impressa', 'institucional')
    OR COALESCE(p_source, '') NOT IN ('direto', 'google', 'facebook', 'instagram', 'whatsapp', 'outros')
    OR COALESCE(p_device, '') NOT IN ('celular', 'computador', 'tablet')
    OR ((p_page = 'noticia') IS DISTINCT FROM (p_article_id IS NOT NULL))
    OR (p_article_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.articles a WHERE a.id = p_article_id))
    OR public.is_editor_or_admin() THEN
    RETURN;
  END IF;

  -- shortcut: teto de 10 mil páginas por hora contra enxurrada falsa; subir se o portal chegar perto disso
  IF (SELECT count(*) FROM (
        SELECT 1 FROM public.audience_views v WHERE v.created_at > now() - interval '1 hour' LIMIT 10000
      ) r) >= 10000 THEN
    RETURN;
  END IF;

  INSERT INTO public.audience_views (visitor_id, session_id, page, article_id, source, device)
  VALUES (p_visitor, p_session, p_page, p_article_id, p_source, p_device);
END;
$$;

-- Mesma função de antes (os totais continuam iguais), agora também somando por dia
CREATE OR REPLACE FUNCTION public.increment_ad_metric(p_ad_id TEXT, p_metric TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sponsor TEXT;
  v_title TEXT;
BEGIN
  IF p_metric = 'click' THEN
    UPDATE public.ads SET clicks_count = COALESCE(clicks_count, 0) + 1 WHERE id = p_ad_id AND active = true
      RETURNING sponsor_name, title INTO v_sponsor, v_title;
  ELSIF p_metric = 'impression' THEN
    UPDATE public.ads SET impressions_count = COALESCE(impressions_count, 0) + 1 WHERE id = p_ad_id AND active = true
      RETURNING sponsor_name, title INTO v_sponsor, v_title;
  END IF;

  IF v_title IS NULL OR public.is_editor_or_admin() THEN
    RETURN;
  END IF;

  INSERT INTO public.ad_daily_metrics AS m (ad_id, day, sponsor_name, title, impressions, clicks)
  VALUES (p_ad_id, (now() AT TIME ZONE 'America/Maceio')::date, COALESCE(v_sponsor, ''), v_title,
          (p_metric = 'impression')::int, (p_metric = 'click')::int)
  ON CONFLICT (ad_id, day) DO UPDATE SET
    impressions = m.impressions + EXCLUDED.impressions,
    clicks = m.clicks + EXCLUDED.clicks,
    sponsor_name = EXCLUDED.sponsor_name,
    title = EXCLUDED.title;
END;
$$;

-- Totais de um período (usada duas vezes pelo relatório: período escolhido e anterior)
CREATE OR REPLACE FUNCTION public.audience_totals(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  WITH v AS (
    SELECT visitor_id, session_id, day FROM public.audience_views WHERE day BETWEEN p_from AND p_to
  ), por_visitante AS (
    SELECT visitor_id, max(day) AS ultimo FROM v GROUP BY visitor_id
  )
  SELECT jsonb_build_object(
    'visitantes', (SELECT count(*) FROM por_visitante),
    -- voltou: já tinha visitado em algum dia anterior, dentro ou fora do período
    'voltaram', (SELECT count(*) FROM por_visitante p WHERE EXISTS (
      SELECT 1 FROM public.audience_views a WHERE a.visitor_id = p.visitor_id AND a.day < p.ultimo)),
    'visitas', (SELECT count(DISTINCT session_id) FROM v),
    'paginas', (SELECT count(*) FROM v),
    'cadastros', (SELECT count(*) FROM public.profiles p WHERE p.role = 'reader'
      AND (p.created_at AT TIME ZONE 'America/Maceio')::date BETWEEN p_from AND p_to),
    'newsletter', (SELECT count(*) FROM public.newsletter_subscribers n
      WHERE (n.created_at AT TIME ZONE 'America/Maceio')::date BETWEEN p_from AND p_to)
  );
$$;

CREATE OR REPLACE FUNCTION public.audience_report(p_from DATE, p_to DATE)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Acesso restrito a administradores.' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_to - p_from > 1100 THEN
    RAISE EXCEPTION 'Período inválido.' USING ERRCODE = '22023';
  END IF;

  RETURN (
    WITH v AS (
      SELECT * FROM public.audience_views WHERE day BETWEEN p_from AND p_to
    ), cad AS (
      SELECT (created_at AT TIME ZONE 'America/Maceio')::date AS day, NULLIF(btrim(city), '') AS city
      FROM public.profiles
      WHERE role = 'reader' AND (created_at AT TIME ZONE 'America/Maceio')::date BETWEEN p_from AND p_to
    )
    SELECT jsonb_build_object(
      'contagemDesde', (SELECT min(day) FROM public.audience_views),
      'atual', public.audience_totals(p_from, p_to),
      'anterior', public.audience_totals(p_from - (p_to - p_from + 1), p_from - 1),
      'cadastrosTotal', (SELECT count(*) FROM public.profiles WHERE role = 'reader'),
      'newsletterTotal', (SELECT count(*) FROM public.newsletter_subscribers),
      'visitasPorDia', COALESCE((SELECT jsonb_object_agg(day, n) FROM (
        SELECT day, count(DISTINCT session_id) n FROM v GROUP BY day) t), '{}'),
      'cadastrosPorDia', COALESCE((SELECT jsonb_object_agg(day, n) FROM (
        SELECT day, count(*) n FROM cad GROUP BY day) t), '{}'),
      'horas', COALESCE((SELECT jsonb_object_agg(h, n) FROM (
        SELECT extract(hour FROM created_at AT TIME ZONE 'America/Maceio')::int h, count(DISTINCT session_id) n
        FROM v GROUP BY 1) t), '{}'),
      'noticias', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', nome, 'total', n) ORDER BY n DESC, nome) FROM (
        SELECT COALESCE(a.title, 'Notícia excluída') nome, count(*) n
        FROM v LEFT JOIN public.articles a ON a.id = v.article_id
        WHERE v.page = 'noticia' GROUP BY a.id, 1 ORDER BY n DESC, nome LIMIT 10) t), '[]'),
      'editorias', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', nome, 'total', n) ORDER BY n DESC, nome) FROM (
        SELECT a.category nome, count(*) n
        FROM v JOIN public.articles a ON a.id = v.article_id
        GROUP BY 1 ORDER BY n DESC, nome LIMIT 10) t), '[]'),
      'areas', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', page, 'total', n) ORDER BY n DESC, page) FROM (
        SELECT page, count(*) n FROM v GROUP BY page) t), '[]'),
      'origens', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', source, 'total', n) ORDER BY n DESC, source) FROM (
        SELECT source, count(DISTINCT session_id) n FROM v GROUP BY source) t), '[]'),
      'aparelhos', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', device, 'total', n) ORDER BY n DESC, device) FROM (
        SELECT device, count(DISTINCT visitor_id) n FROM v GROUP BY device) t), '[]'),
      'cidades', COALESCE((SELECT jsonb_agg(jsonb_build_object('nome', nome, 'total', n) ORDER BY n DESC, nome) FROM (
        SELECT COALESCE(min(city), 'Não informada') nome, count(*) n
        FROM cad GROUP BY lower(city) ORDER BY n DESC, nome LIMIT 10) t), '[]'),
      'anuncios', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'patrocinador', COALESCE(NULLIF(btrim(sponsor_name), ''), title), 'titulo', title, 'dia', day,
          'exibicoes', impressions, 'cliques', clicks) ORDER BY day)
        FROM public.ad_daily_metrics WHERE day BETWEEN p_from AND p_to), '[]')
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_page_view(UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.record_page_view(UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.increment_ad_metric(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.increment_ad_metric(TEXT, TEXT) TO anon, authenticated, service_role;
REVOKE EXECUTE ON FUNCTION public.audience_totals(DATE, DATE) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.audience_report(DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.audience_report(DATE, DATE) TO authenticated, service_role;

COMMIT;
