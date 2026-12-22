-- Tilibra: o resumo em PNG, guardado no Git ao lado do .md.
alter table public.tilibra_reunioes add column imagem text;
comment on column public.tilibra_reunioes.imagem is 'Caminho do PNG do resumo no repositório de notas. Só a função tilibra-git grava.';
