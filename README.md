# Painel de Doações SENASP

Página estática que mostra a situação dos processos de doação a partir da planilha
**CONTROLE DE PROCESSOS - DOAÇÕES SENASP** (aba "Controle de Processos <ano>" mais recente),
mantida no SharePoint (Excel Online).

**Nenhum dado fica aqui.** O repositório só tem o código. A planilha é lida no navegador de
quem abre o painel e não é enviada para lugar nenhum: a página é proibida pelo próprio navegador
de fazer conexões de rede (regra `connect-src 'none'`).

## Como usar

1. Abra a planilha no Excel do SharePoint, no navegador.
2. Clique no favorito **Painel Doações**. Ele baixa a planilha com o seu login e a entrega ao painel.
3. Se o favorito não conseguir, o painel oferece **Escolher o arquivo .xlsx** (baixe pelo Excel:
   Arquivo → Criar uma cópia → Baixar uma cópia).
4. A última planilha lida fica guardada no seu navegador. Abrindo o painel direto, ela aparece
   com a data e a hora da leitura (horário de Brasília).

## Regras usadas

- **Fases:** Cancelado/substituído (ANDAMENTO fala em cancelado, substituído, excluído, unificado
  ou devolvido) → Concluído (publicado / e-mail enviado) → Aguardando início (sem a coluna DATA)
  → Em tratamento (o resto).
- **Tempos** em dias úteis, contados como a coluna DIAS ATIVO (`DIATRABALHOTOTAL`): segunda a sexta,
  incluindo o primeiro e o último dia, sem feriados.
- **Valor e itens** não somam os cancelados/substituídos.
- **Instituições combinadas** (PM/PC etc.) aparecem como "Várias instituições"; o filtro de uma
  instituição inclui essas linhas.
- **Quantidade** gravada como 1,852 (ponto de milhar lido como vírgula) vira 1.852.
- As colunas são achadas pelo título; a instituição é a coluna sem título antes de
  "DESCRIÇÃO DOS BENS".

Arquivos: `regras.js` (classificação), `dados.js` (colunas e registros), `leitor-xlsx.js`
(lê o .xlsx sem bibliotecas externas), `painel.js` (tela), `vendor/` (ECharts 5.6.0, licença Apache-2.0).

## Favorito

```bash
node favorito/gerar-favorito.js https://SEU-USUARIO.github.io/painel-doacoes-senasp/
```

O código gerado não tem aspas duplas, `%` nem `#` (num favorito `javascript:` o navegador decodifica
`%xx` antes de rodar).

## Testes (só com dados inventados)

```bash
npm test
```

```bash
bash testes/rodar-tudo.sh
```

O segundo cria uma planilha inventada, sobe um "SharePoint de mentira" local (HTTPS, com
Doc.aspx/download.aspx/GetFileById e login por cookie) e testa o caminho todo no navegador
(Playwright): favorito, janela reaproveitada, falhas, escolha manual, memória do navegador,
segurança das mensagens, filtros, tabela, CSV e tela de celular.
