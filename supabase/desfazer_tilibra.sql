-- Remove tudo o que as migrations do Tilibra criaram. Apaga as notas do banco (os .md continuam no Git).
drop table if exists public.tilibra_anotacoes, public.tilibra_falas, public.tilibra_reunioes, public.tilibra_eventos;
drop function if exists public.tilibra_reuniao_minha(uuid), public.tilibra_nome_valido(text), public.tilibra_meu_nome(), public.tilibra_sou_da_exp();
