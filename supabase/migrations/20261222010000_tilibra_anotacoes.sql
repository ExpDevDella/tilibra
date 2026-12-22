-- Tilibra: anotações presas a uma fala. Qualquer pessoa da EXP anota; cada um só muda as próprias.
create unique index tilibra_falas_da_reuniao on public.tilibra_falas (id, reuniao_id);

create table public.tilibra_anotacoes (
  id uuid primary key,
  reuniao_id uuid not null references public.tilibra_reunioes (id) on delete cascade,
  fala_id uuid not null,
  autor uuid not null default auth.uid() references auth.users (id),
  autor_nome text not null default public.tilibra_meu_nome(),
  texto text not null check (char_length(texto) between 1 and 2000),
  apagada boolean not null default false,
  criada_em timestamptz not null default now(),
  foreign key (fala_id, reuniao_id) references public.tilibra_falas (id, reuniao_id) on delete cascade
);
create index tilibra_anotacoes_reuniao on public.tilibra_anotacoes (reuniao_id, criada_em);
create index tilibra_anotacoes_fala on public.tilibra_anotacoes (fala_id, reuniao_id);
create index tilibra_anotacoes_autor on public.tilibra_anotacoes (autor);

alter table public.tilibra_anotacoes enable row level security;
create policy ler on public.tilibra_anotacoes for select to authenticated using ((select public.tilibra_sou_da_exp()));
create policy criar on public.tilibra_anotacoes for insert to authenticated with check ((select public.tilibra_sou_da_exp()) and autor = (select auth.uid()));
create policy mudar on public.tilibra_anotacoes for update to authenticated
  using ((select public.tilibra_sou_da_exp()) and autor = (select auth.uid())) with check (autor = (select auth.uid()));

revoke all on public.tilibra_anotacoes from public, anon, authenticated;
grant select on public.tilibra_anotacoes to authenticated;
grant insert (id, reuniao_id, fala_id, texto, apagada, criada_em), update (id, reuniao_id, fala_id, texto, apagada, criada_em) on public.tilibra_anotacoes to authenticated;
grant all on public.tilibra_anotacoes to service_role;
