-- Falha com exceção se alguma permissão estiver errada.
create function pg_temp.sou(letra text, email text, provedor text default 'google') returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', '00000000-0000-0000-0000-00000000000' || letra, 'email', email,
    'app_metadata', jsonb_build_object('providers', jsonb_build_array(provedor)), 'user_metadata', jsonb_build_object('full_name', 'Pessoa ' || letra))::text, false) $$;
create function pg_temp.barra(comando text) returns void language plpgsql as $$
begin
  begin execute comando; exception when insufficient_privilege or check_violation or unique_violation then return; end;
  raise exception 'devia ter barrado: %', comando;
end $$;
create function pg_temp.linhas(comando text, esperado int) returns void language plpgsql as $$
declare n int; begin execute comando; get diagnostics n = row_count;
  if n <> esperado then raise exception '% linhas em vez de %: %', n, esperado, comando; end if; end $$;
set role authenticated;

select pg_temp.sou('a', 'ana@exp.rec.br');
insert into tilibra_eventos (nome) values ('Evento 1');
insert into tilibra_reunioes (id, evento_id, nome) select '10000000-0000-0000-0000-000000000001', id, 'Reunião 1' from tilibra_eventos;
insert into tilibra_falas (id, reuniao_id, inicio, texto, pessoa) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 0, 'Bom dia', 0);
insert into tilibra_falas (id, reuniao_id, inicio, texto, pessoa) values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 0, 'Bom dia', 1)
  on conflict (id) do update set reuniao_id = excluded.reuniao_id, inicio = excluded.inicio, texto = excluded.texto, pessoa = excluded.pessoa;
select pg_temp.linhas($$select 1 from tilibra_reunioes where dono_nome = 'Pessoa a' and dono = auth.uid()$$, 1);
select pg_temp.linhas($$update tilibra_reunioes set nomes = '{"0":"Ana"}', estado = 'encerrada'$$, 1);
select pg_temp.barra($$insert into tilibra_eventos (nome) values ('evento 1')$$);
select pg_temp.barra($$insert into tilibra_eventos (nome) values ('../fora')$$);
select pg_temp.barra($$insert into tilibra_eventos (nome) values ('.git')$$);
select pg_temp.barra($$update tilibra_reunioes set arquivo = 'outra.md'$$);
select pg_temp.barra($$update tilibra_reunioes set dono = '00000000-0000-0000-0000-00000000000b'$$);
select pg_temp.barra($$delete from tilibra_reunioes$$);

-- Outra pessoa da EXP lê, mas não muda a reunião dos outros.
select pg_temp.sou('b', 'bruno@exp.rec.br');
select pg_temp.linhas('select 1 from tilibra_falas', 1);
select pg_temp.linhas($$update tilibra_reunioes set nome = 'X'$$, 0);
select pg_temp.linhas($$update tilibra_falas set texto = 'X'$$, 0);
select pg_temp.barra($$insert into tilibra_falas (id, reuniao_id, inicio, texto, pessoa) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 1, 'X', 0)$$);

-- Mas anota em qualquer reunião, e só mexe nas próprias anotações.
insert into tilibra_anotacoes (id, reuniao_id, fala_id, texto, apagada, criada_em) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Pedir orçamento', false, now());
insert into tilibra_anotacoes (id, reuniao_id, fala_id, texto, apagada, criada_em) values ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Pedir orçamento', true, now())
  on conflict (id) do update set reuniao_id = excluded.reuniao_id, fala_id = excluded.fala_id, texto = excluded.texto, apagada = excluded.apagada, criada_em = excluded.criada_em;
select pg_temp.linhas($$select 1 from tilibra_anotacoes where autor_nome = 'Pessoa b' and apagada$$, 1);
select pg_temp.barra($$update tilibra_anotacoes set autor_nome = 'Outra'$$);
select pg_temp.sou('a', 'ana@exp.rec.br');
select pg_temp.linhas('select 1 from tilibra_anotacoes', 1);
select pg_temp.linhas($$update tilibra_anotacoes set texto = 'X'$$, 0);

-- Quem gravou cria as tarefas; quem vê a reunião só marca e tira.
select pg_temp.linhas($$update tilibra_reunioes set resumo = '["Tudo certo."]'$$, 1);
select pg_temp.barra($$update tilibra_reunioes set resumo = '"texto"'$$);
insert into tilibra_tarefas (id, reuniao_id, origem, fala_id, ordem, texto, quem) values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'fala', '20000000-0000-0000-0000-000000000001', 0, 'Pedir orçamento', 'Ana');
insert into tilibra_tarefas (id, reuniao_id, origem, fala_id, ordem, texto, quem) values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'fala', null, 0, 'De novo', '') on conflict (id) do nothing;
select pg_temp.sou('b', 'bruno@exp.rec.br');
select pg_temp.linhas($$update tilibra_reunioes set resumo = '[]'$$, 0);
select pg_temp.linhas($$update tilibra_tarefas set feita = true where texto = 'Pedir orçamento'$$, 1);
select pg_temp.barra($$update tilibra_tarefas set texto = 'X'$$);
select pg_temp.barra($$insert into tilibra_tarefas (id, reuniao_id, origem, ordem, texto) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', 'fala', 1, 'X')$$);
select pg_temp.barra($$delete from tilibra_tarefas$$);

-- Conta de fora, e-mail parecido e cadastro sem Google não veem nem criam nada.
select pg_temp.sou('c', 'carla@gmail.com');
select pg_temp.linhas('select 1 from tilibra_eventos', 0);
select pg_temp.linhas('select 1 from tilibra_anotacoes', 0);
select pg_temp.linhas('update tilibra_tarefas set feita = false', 0);
select pg_temp.barra($$insert into tilibra_anotacoes (id, reuniao_id, fala_id, texto) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'X')$$);
select pg_temp.barra($$insert into tilibra_eventos (nome) values ('Y')$$);
select pg_temp.sou('c', 'carla@xexp.rec.br');
select pg_temp.linhas('select 1 from tilibra_reunioes', 0);
select pg_temp.sou('c', 'carla@exp.rec.br', 'email');
select pg_temp.linhas('select 1 from tilibra_falas', 0);

-- Reunião reservada: some para a equipe e só abre para quem tem o link.
select pg_temp.sou('a', 'ana@exp.rec.br');
select pg_temp.linhas($$select 1 from tilibra_reunioes r where public.tilibra_sinal_ha(r) is null$$, 1);
select pg_temp.linhas($$update tilibra_reunioes set estado = 'gravando', visibilidade = 'link'$$, 1);
select pg_temp.linhas($$select 1 from tilibra_reunioes r where public.tilibra_sinal_ha(r) < 120$$, 0);
select pg_temp.linhas($$update tilibra_reunioes set estado = 'gravando', duracao = 5$$, 1);
select pg_temp.linhas($$select 1 from tilibra_reunioes r where public.tilibra_sinal_ha(r) < 120$$, 1);
select pg_temp.barra($$update tilibra_reunioes set viva_em = now()$$);
select pg_temp.sou('b', 'bruno@exp.rec.br');
select set_config('realtime.topic', 'tilibra:10000000-0000-0000-0000-000000000001', false);
select pg_temp.linhas('select 1 from tilibra_reunioes', 0);
select pg_temp.linhas('update tilibra_tarefas set feita = false', 0);
select pg_temp.linhas('select 1 from tilibra_falas', 0);
select pg_temp.linhas('select 1 from tilibra_anotacoes', 0);
select pg_temp.barra($$insert into tilibra_anotacoes (id, reuniao_id, fala_id, texto) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'X')$$);
select pg_temp.barra($$insert into realtime.messages values (realtime.topic(), 'presence', '{}')$$);
select pg_temp.barra($$insert into tilibra_participantes (reuniao_id, usuario) values ('10000000-0000-0000-0000-000000000001', auth.uid())$$);
select pg_temp.linhas($$select 1 where tilibra_entrar('90000000-0000-0000-0000-000000000009')$$, 0);
select pg_temp.linhas($$select 1 where tilibra_entrar('10000000-0000-0000-0000-000000000001') and tilibra_entrar('10000000-0000-0000-0000-000000000001')$$, 1);
select pg_temp.linhas('select 1 from tilibra_reunioes', 1);
select pg_temp.linhas('select 1 from tilibra_falas', 1);
insert into tilibra_anotacoes (id, reuniao_id, fala_id, texto) values (gen_random_uuid(), '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'Pelo link');
insert into realtime.messages values (realtime.topic(), 'presence', '{}');
select pg_temp.barra($$insert into realtime.messages values (realtime.topic(), 'broadcast', '{}')$$);
select pg_temp.linhas('select 1 from realtime.messages', 1);
select pg_temp.sou('c', 'carla@gmail.com');
select pg_temp.linhas($$select 1 where tilibra_entrar('10000000-0000-0000-0000-000000000001')$$, 0);
select pg_temp.linhas('select 1 from realtime.messages', 0);
reset role;
set role anon;
select pg_temp.barra($$select tilibra_entrar('10000000-0000-0000-0000-000000000001')$$);
select pg_temp.barra('select 1 from tilibra_eventos');
reset role;
select 'permissões certas' as resultado;
