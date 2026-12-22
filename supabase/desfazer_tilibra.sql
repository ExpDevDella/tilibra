-- Remove tudo o que as migrations do Tilibra criaram. Apaga as notas do banco (os .md continuam no Git).
drop policy if exists tilibra_presenca_ler on realtime.messages;
drop policy if exists tilibra_presenca_entrar on realtime.messages;
drop table if exists public.tilibra_tarefas, public.tilibra_participantes, public.tilibra_anotacoes, public.tilibra_falas, public.tilibra_reunioes, public.tilibra_eventos cascade;
drop function if exists public.tilibra_entrar(uuid), public.tilibra_marcar_viva(), public.tilibra_reuniao_minha(uuid), public.tilibra_nome_valido(text), public.tilibra_meu_nome(), public.tilibra_sou_da_exp();
