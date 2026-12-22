-- Tilibra: resumo da reunião e as tarefas tiradas dos comentários e das falas.
alter table public.tilibra_reunioes
  add column resumo jsonb check (jsonb_typeof(resumo) = 'array');
comment on column public.tilibra_reunioes.resumo is 'Tópicos do resumo: ["..."]. Vazio enquanto não foi gerado.';
grant update (resumo) on public.tilibra_reunioes to authenticated;

create table public.tilibra_tarefas (
  id uuid primary key,
  reuniao_id uuid not null references public.tilibra_reunioes (id) on delete cascade,
  origem text not null check (origem in ('comentario', 'fala')),
  fala_id uuid,
  ordem smallint not null,
  texto text not null check (char_length(texto) between 1 and 500),
  quem text not null default '' check (char_length(quem) <= 60),
  prazo text not null default '' check (char_length(prazo) <= 60),
  feita boolean not null default false,
  apagada boolean not null default false,
  foreign key (fala_id, reuniao_id) references public.tilibra_falas (id, reuniao_id) on delete cascade
);
create index tilibra_tarefas_reuniao on public.tilibra_tarefas (reuniao_id, ordem);
create index tilibra_tarefas_fala on public.tilibra_tarefas (fala_id, reuniao_id);

-- Quem gravou cria as tarefas. Quem vê a reunião marca como feita ou tira da lista; o texto ninguém muda.
alter table public.tilibra_tarefas enable row level security;
create policy ler on public.tilibra_tarefas for select to authenticated using (reuniao_id in (select id from public.tilibra_reunioes));
create policy criar on public.tilibra_tarefas for insert to authenticated with check ((select public.tilibra_sou_da_exp()) and public.tilibra_reuniao_minha(reuniao_id));
create policy mudar on public.tilibra_tarefas for update to authenticated
  using (reuniao_id in (select id from public.tilibra_reunioes)) with check (reuniao_id in (select id from public.tilibra_reunioes));

revoke all on public.tilibra_tarefas from public, anon, authenticated;
grant select on public.tilibra_tarefas to authenticated;
grant insert (id, reuniao_id, origem, fala_id, ordem, texto, quem, prazo), update (feita, apagada) on public.tilibra_tarefas to authenticated;
grant all on public.tilibra_tarefas to service_role;

alter publication supabase_realtime add table public.tilibra_tarefas;
