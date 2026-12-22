-- Tilibra: eventos (pastas), reuniões (notas) e falas.
-- Mora no mesmo Supabase do Backstage. Só acrescenta tabelas com o prefixo tilibra_; não toca em nada do Backstage.
-- Quem entra com o Google da EXP lê tudo. Cada reunião só é alterada por quem a gravou.

create function public.tilibra_sou_da_exp() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(lower(auth.jwt() ->> 'email') like '%@exp.rec.br', false)
     and coalesce(auth.jwt() -> 'app_metadata' -> 'providers' ? 'google', false)
$$;

create function public.tilibra_meu_nome() returns text
language sql stable set search_path = '' as $$
  select left(coalesce(nullif(trim(auth.jwt() -> 'user_metadata' ->> 'full_name'), ''), split_part(auth.jwt() ->> 'email', '@', 1)), 120)
$$;

-- O nome vira pasta ou arquivo no Git e no Obsidian: sem os caracteres que eles não aceitam.
create function public.tilibra_nome_valido(nome text) returns boolean
language sql immutable set search_path = '' as $$
  select nome = trim(nome) and char_length(nome) between 1 and 80
     and nome !~ '[/\\:*?"<>|#^\[\][:cntrl:]]' and nome !~ '^\.' and nome !~ '\.$'
$$;

create table public.tilibra_eventos (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (public.tilibra_nome_valido(nome)),
  criado_por uuid not null default auth.uid() references auth.users (id),
  criado_em timestamptz not null default now()
);
create unique index tilibra_eventos_nome on public.tilibra_eventos (lower(nome));
create index tilibra_eventos_criado_por on public.tilibra_eventos (criado_por);

create table public.tilibra_reunioes (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.tilibra_eventos (id),
  nome text not null check (public.tilibra_nome_valido(nome)),
  dono uuid not null default auth.uid() references auth.users (id),
  dono_nome text not null default public.tilibra_meu_nome(),
  estado text not null default 'gravando' check (estado in ('gravando', 'encerrada')),
  marcos jsonb not null default '[]' check (jsonb_typeof(marcos) = 'array'),
  nomes jsonb not null default '{}' check (jsonb_typeof(nomes) = 'object'),
  duracao real not null default 0,
  criada_em timestamptz not null default now(),
  arquivo text,
  salva_em timestamptz
);
comment on column public.tilibra_reunioes.marcos is 'Início e retomadas: [{audio: segundos, relogio: milissegundos}]';
comment on column public.tilibra_reunioes.nomes is 'Nome dado a cada voz: {"0": "Ana"}';
comment on column public.tilibra_reunioes.arquivo is 'Caminho no repositório de notas. Só a função tilibra-git grava.';
create unique index tilibra_reunioes_nome on public.tilibra_reunioes (evento_id, lower(nome));
create index tilibra_reunioes_dono on public.tilibra_reunioes (dono);

create table public.tilibra_falas (
  id uuid primary key,
  reuniao_id uuid not null references public.tilibra_reunioes (id) on delete cascade,
  inicio real not null check (inicio >= 0),
  texto text not null check (char_length(texto) <= 5000),
  pessoa smallint not null check (pessoa between 0 and 99),
  corrigida boolean not null default false
);
create index tilibra_falas_reuniao on public.tilibra_falas (reuniao_id, inicio);

create function public.tilibra_reuniao_minha(reuniao uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.tilibra_reunioes r where r.id = reuniao and r.dono = (select auth.uid()))
$$;

alter table public.tilibra_eventos enable row level security;
alter table public.tilibra_reunioes enable row level security;
alter table public.tilibra_falas enable row level security;

create policy ler on public.tilibra_eventos for select to authenticated using ((select public.tilibra_sou_da_exp()));
create policy criar on public.tilibra_eventos for insert to authenticated with check ((select public.tilibra_sou_da_exp()) and criado_por = (select auth.uid()));

create policy ler on public.tilibra_reunioes for select to authenticated using ((select public.tilibra_sou_da_exp()));
create policy criar on public.tilibra_reunioes for insert to authenticated with check ((select public.tilibra_sou_da_exp()) and dono = (select auth.uid()));
create policy mudar on public.tilibra_reunioes for update to authenticated
  using ((select public.tilibra_sou_da_exp()) and dono = (select auth.uid())) with check (dono = (select auth.uid()));

create policy ler on public.tilibra_falas for select to authenticated using ((select public.tilibra_sou_da_exp()));
create policy criar on public.tilibra_falas for insert to authenticated with check ((select public.tilibra_sou_da_exp()) and public.tilibra_reuniao_minha(reuniao_id));
create policy mudar on public.tilibra_falas for update to authenticated
  using ((select public.tilibra_sou_da_exp()) and public.tilibra_reuniao_minha(reuniao_id)) with check (public.tilibra_reuniao_minha(reuniao_id));

revoke all on public.tilibra_eventos, public.tilibra_reunioes, public.tilibra_falas from public, anon, authenticated;
grant select on public.tilibra_eventos, public.tilibra_reunioes, public.tilibra_falas to authenticated;
grant insert (nome) on public.tilibra_eventos to authenticated;
grant insert (id, evento_id, nome, marcos) on public.tilibra_reunioes to authenticated;
grant update (nome, estado, marcos, nomes, duracao) on public.tilibra_reunioes to authenticated;
grant insert, update on public.tilibra_falas to authenticated;
grant all on public.tilibra_eventos, public.tilibra_reunioes, public.tilibra_falas to service_role;
