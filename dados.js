/* Transforma a tabela lida do Excel em "registros" prontos para o painel. Sem acesso à rede. */
(function (raiz) {
  'use strict';
  var R = (typeof module !== 'undefined' && module.exports) ? require('./regras.js') : raiz.Regras;

  /** Escolhe a aba "Controle de Processos <ano>" do ano mais recente. */
  function escolherAba(nomes) {
    var melhor = null, ano = -1;
    nomes.forEach(function (n) {
      var m = R.chave(n).match(/^CONTROLE\s+DE\s+PROCESSOS\s*-?\s*(\d{4})$/);
      if (m && +m[1] > ano) { ano = +m[1]; melhor = n; }
    });
    return melhor ? { nome: melhor, ano: ano } : null;
  }

  var TITULOS = {
    ordem: /^ORDEM$/,
    recebimento: /^DATA DE RECEBIMENTO/,
    diasAtivo: /^DIAS ATIVO/,
    local: /^CIDADE/,
    processo: /^PROCESSO$/,
    td: /^T\.?\s*D\b/,
    sei: /^SEI$/,
    contrato: /^CONTRATO/,
    instituicao: /^(INSTITUICAO|ORGAO|DESTINATARIO|DESTINACAO|BENEFICIARIO)/,
    descricao: /^DESCRICAO DOS BENS/,
    programa: /^(POLITICA PUBLICA|PROGRAMA|EMENDA)/,
    quantidade: /^QUANTIDADE/,
    valor: /^VALOR TOTAL/,
    responsavel: /^RESPONSAVEL/,
    inicio: /^DATA(\s*\(.*\))?$/,
    andamento: /^ANDAMENTO/
  };
  var NOMES = {
    recebimento: 'DATA DE RECEBIMENTO', local: 'CIDADE/UF', processo: 'PROCESSO', td: 'T. D. n.º',
    instituicao: 'instituição (coluna sem título antes de DESCRIÇÃO DOS BENS)', descricao: 'DESCRIÇÃO DOS BENS',
    programa: 'POLÍTICA PÚBLICA/PROGRAMA/EMENDA/PROJETO', quantidade: 'QUANTIDADE', valor: 'VALOR TOTAL DA DOAÇÃO (R$)',
    responsavel: 'RESPONSÁVEL', inicio: 'DATA (MM/DD/AAAA)', andamento: 'ANDAMENTO'
  };
  var OBRIGATORIAS = ['descricao', 'recebimento', 'inicio', 'andamento'];

  /** Acha a linha de títulos e a posição de cada coluna pelo título. */
  function acharColunas(linhas) {
    for (var i = 0; i < Math.min(linhas.length, 20); i++) {
      var l = linhas[i] || [];
      var ks = [];
      for (var c = 0; c < l.length; c++) ks[c] = R.chave(l[c]);
      if (ks.indexOf('DESCRICAO DOS BENS') < 0 && !ks.some(function (k) { return /^DESCRICAO DOS BENS/.test(k || ''); })) continue;
      var col = {};
      Object.keys(TITULOS).forEach(function (nome) {
        for (var c2 = 0; c2 < ks.length; c2++) {
          if (ks[c2] && TITULOS[nome].test(ks[c2]) && !Object.keys(col).some(function (o) { return col[o] === c2; })) { col[nome] = c2; break; }
        }
      });
      if (col.instituicao === undefined && col.descricao > 0 && !ks[col.descricao - 1]) col.instituicao = col.descricao - 1;
      var faltando = OBRIGATORIAS.filter(function (n) { return col[n] === undefined; });
      var avisos = Object.keys(NOMES).filter(function (n) { return col[n] === undefined && OBRIGATORIAS.indexOf(n) < 0; })
        .map(function (n) { return 'Coluna não encontrada: ' + NOMES[n] + '.'; });
      return { linhaTitulo: i, col: col, faltando: faltando.map(function (n) { return NOMES[n]; }), avisos: avisos };
    }
    return null;
  }

  function diasUteisOuNulo(a, b) { return a && b ? R.diasUteis(a, b) : null; }

  /**
   * Converte a aba em registros.
   * tabela: {linhas, numLinha}; opcoes: {data1904, hoje (Date UTC)}
   */
  function montarRegistros(tabela, opcoes) {
    opcoes = opcoes || {};
    var mapa = acharColunas(tabela.linhas);
    if (!mapa) throw new Error('Não achei a linha de títulos (com "DESCRIÇÃO DOS BENS") na aba.');
    if (mapa.faltando.length) throw new Error('Faltam colunas na planilha: ' + mapa.faltando.join(', ') + '.');
    var c = mapa.col, hoje = opcoes.hoje || R.hojeBrasilia();
    var pegar = function (l, nome) { return c[nome] === undefined ? null : (l[c[nome]] === undefined ? null : l[c[nome]]); };
    var registros = [], avisos = mapa.avisos.slice(), corrigidas = 0;
    for (var i = mapa.linhaTitulo + 1; i < tabela.linhas.length; i++) {
      var l = tabela.linhas[i];
      var temDado = ['recebimento', 'local', 'processo', 'instituicao', 'descricao', 'andamento', 'inicio'].some(function (n) {
        var v = pegar(l, n); return v !== null && R.limpar(v) !== '';
      });
      if (!temDado) continue;
      var recebido = R.lerData(pegar(l, 'recebimento'), opcoes.data1904);
      var inicio = R.lerData(pegar(l, 'inicio'), opcoes.data1904);
      var local = R.lerLocal(pegar(l, 'local'));
      var inst = R.lerInstituicao(pegar(l, 'instituicao'), local);
      var qBruta = pegar(l, 'quantidade');
      if (R.quantidadeCorrigida(qBruta)) corrigidas++;
      var programa = R.lerPrograma(pegar(l, 'programa'));
      var fase = R.fase(recebido, inicio, pegar(l, 'andamento'));
      var aberto = fase === 'aguardando' || fase === 'tratamento';
      var r = {
        linha: tabela.numLinha[i],
        ordem: R.limpar(pegar(l, 'ordem')),
        recebido: recebido,
        localTexto: R.limpar(pegar(l, 'local')),
        uf: local.uf || (local.federal ? 'Órgão federal (sem UF)' : 'UF não identificada'),
        cidade: local.cidade ? R.limpar(local.cidade) : null,
        processo: R.limpar(pegar(l, 'processo')),
        td: R.limpar(pegar(l, 'td')),
        tipoTermo: R.tipoInstrumento(pegar(l, 'td')),
        sei: R.limpar(pegar(l, 'sei')),
        contrato: R.limpar(pegar(l, 'contrato')),
        instTexto: inst.original,
        instituicao: inst.nome,
        membros: inst.membros,
        esfera: inst.esfera,
        descricao: R.limpar(pegar(l, 'descricao')),
        categorias: R.classificar(pegar(l, 'descricao')),
        programaTexto: R.limpar(pegar(l, 'programa')),
        programa: programa.grupo,
        emenda: programa.detalhe,
        quantidade: R.lerQuantidade(qBruta),
        quantidadeOriginal: qBruta,
        quantidadeCorrigida: R.quantidadeCorrigida(qBruta),
        valor: R.lerValor(pegar(l, 'valor')),
        responsavel: R.lerResponsavel(pegar(l, 'responsavel')),
        inicio: inicio,
        andamento: R.limpar(pegar(l, 'andamento')),
        fase: fase,
        // tempos em dias úteis, contados como a coluna DIAS ATIVO (inclui o 1º e o último dia; sem feriados)
        diasEspera: fase === 'cancelado' ? null : diasUteisOuNulo(recebido, inicio),
        diasTratamento: fase === 'tratamento' ? diasUteisOuNulo(inicio, hoje) : null,
        diasAguardando: fase === 'aguardando' ? diasUteisOuNulo(recebido, hoje) : null,
        diasDesdeRecebimento: aberto ? diasUteisOuNulo(recebido, hoje) : null
      };
      if (r.fase === 'aguardando' && !recebido) avisos.push('Linha ' + r.linha + ': sem data de recebimento e sem início.');
      registros.push(r);
    }
    if (corrigidas) avisos.push(corrigidas + ' quantidade(s) gravada(s) com ponto de milhar lido como vírgula (ex.: 1,852) foram multiplicadas por 1.000.');
    var semUf = registros.filter(function (r) { return r.uf === 'UF não identificada'; });
    if (semUf.length) avisos.push(semUf.length + ' linha(s) com UF não identificada na coluna CIDADE/UF: ' + semUf.map(function (r) { return '“' + r.localTexto + '” (linha ' + r.linha + ')'; }).join(', ') + '.');
    return { registros: registros, avisos: avisos, colunas: c };
  }

  var api = { escolherAba: escolherAba, acharColunas: acharColunas, montarRegistros: montarRegistros };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Dados = api;
})(this);
