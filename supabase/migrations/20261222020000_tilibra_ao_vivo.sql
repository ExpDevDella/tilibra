-- Tilibra: reunião compartilhada. Falas ao vivo, quem está presente e reuniões que só abre quem tem o link.
alter table public.tilibra_reunioes
  add column visibilidade text not null default 'equipe' check (visibilidade in ('equipe', 'link')),
  add column viva_em timestamptz,
  drop constraint tilibra_reunioes_estado_check,
  add constraint tilibra_reunioes_estado_check check (estado in ('gravando', 'pausada', 'encerrada'));
comment on column public.tilibra_reunioes.viva_em is 'Último sinal do computador que grava. Sem sinal há 2 minutos, a gravação caiu.';

-- Só a duração conta como sinal: trocar um nome numa reunião interrompida não a faz parecer viva.
-- O horário vem do banco, para o relógio errado de um computador não atrapalhar.
create function public.tilibra_marcar_viva() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.estado <> 'encerrada' and new.dono = auth.uid() then new.viva_em := now(); end if;
  return new;
end $$;
create trigger tilibra_viva before update of duracao on public.tilibra_reunioes for each row execute function public.tilibra_marcar_viva();

-- Segundos desde o último sinal, contados pelo relógio do banco. Vazio se encerrou ou se nunca deu sinal.
create function public.tilibra_sinal_ha(r public.tilibra_reunioes) returns real language sql stable set search_path = '' as $$
  select case when r.estado <> 'encerrada' then extract(epoch from now() - r.viva_em)::real end
$$;

-- Quem abriu o link. O id da reunião é impossível de adivinhar, então conhecer o id é ter o link.
create table public.tilibra_participantes (
  reuniao_id uuid not null references public.tilibra_reunioes (id) on delete cascade,
  usuario uuid not null references auth.users (id),
  entrou_em timestamptz not null default now(),
  primary key (usuario, reuniao_id)
);
create index tilibra_participantes_reuniao on public.tilibra_participantes (reuniao_id);
alter table public.tilibra_participantes enable row level security;
create policy ler on public.tilibra_participantes for select to authenticated using (usuario = (select auth.uid()));
revoke all on public.tilibra_participantes from public, anon, authenticated;
grant select on public.tilibra_participantes to authenticated;
grant all on public.tilibra_participantes to service_role;

create function public.tilibra_entrar(reuniao uuid) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not public.tilibra_sou_da_exp() or not exists (select 1 from public.tilibra_reunioes where id = reuniao) then return false; end if;
  insert into public.tilibra_participantes (reuniao_id, usuario) values (reuniao, auth.uid()) on conflict do nothing;
  return true;
end $$;
revoke all on function public.tilibra_entrar(uuid) from public, anon;
grant execute on function public.tilibra_entrar(uuid) to authenticated;

drop policy ler on public.tilibra_reunioes;
create policy ler on public.tilibra_reunioes for select to authenticated using (
  (select public.tilibra_sou_da_exp()) and (visibilidade = 'equipe' or dono = (select auth.uid())
    or id in (select p.reuniao_id from public.tilibra_participantes p where p.usuario = (select auth.uid()))));

-- Falas e anotações seguem a reunião: só vê quem vê a reunião.
drop policy ler on public.tilibra_falas;
create policy ler on public.tilibra_falas for select to authenticated using (reuniao_id in (select id from public.tilibra_reunioes));
drop policy ler on public.tilibra_anotacoes;
create policy ler on public.tilibra_anotacoes for select to authenticated using (reuniao_id in (select id from public.tilibra_reunioes));
drop policy criar on public.tilibra_anotacoes;
create policy criar on public.tilibra_anotacoes for insert to authenticated
  with check (autor = (select auth.uid()) and reuniao_id in (select id from public.tilibra_reunioes));
drop policy mudar on public.tilibra_anotacoes;
create policy mudar on public.tilibra_anotacoes for update to authenticated
  using (autor = (select auth.uid()) and reuniao_id in (select id from public.tilibra_reunioes))
  with check (autor = (select auth.uid()) and reuniao_id in (select id from public.tilibra_reunioes));

grant insert (visibilidade), update (visibilidade) on public.tilibra_reunioes to authenticated;

alter publication supabase_realtime add table public.tilibra_reunioes, public.tilibra_falas, public.tilibra_anotacoes;

-- Canal com a lista de presentes: só entra quem vê a reunião. O Realtime exige ler 'broadcast' para entrar; enviar, ninguém pode.
create policy tilibra_presenca_ler on realtime.messages for select to authenticated
  using (extension in ('broadcast', 'presence') and (select realtime.topic()) in (select 'tilibra:' || id from public.tilibra_reunioes));
create policy tilibra_presenca_entrar on realtime.messages for insert to authenticated
  with check (extension = 'presence' and (select realtime.topic()) in (select 'tilibra:' || id from public.tilibra_reunioes));
