/* Painel de doações SENASP: recebe a planilha (favorito, arquivo ou última leitura), filtra e desenha. */
(function () {
  'use strict';
  var R = window.Regras, D = window.Dados, X = window.LeitorXlsx;

  // ---------------- configuração ----------------
  var ORIGEM_SHAREPOINT = /^https:\/\/[a-z0-9-]+\.sharepoint\.com$/i;
  var ESPERA_MS = 15000;
  var FASES = [
    ['aguardando', 'Aguardando início'],
    ['tratamento', 'Em tratamento'],
    ['concluido', 'Concluído'],
    ['cancelado', 'Cancelado/substituído']
  ];
  var NOME_FASE = {}; FASES.forEach(function (f) { NOME_FASE[f[0]] = f[1]; });
  var COR = {
    barra: '#1351b4', barraApagada: '#c5d4eb', recebidos: '#6a4ce2',
    aguardando: '#f47230', tratamento: '#257de0', concluido: '#008a17', cancelado: '#8c8c8c',
    faixas: ['#84b9f3', '#519ced', '#2370cd', '#1757ac', '#0e3d7e'],
    texto: '#1b1f24', texto2: '#4f5862', grade: '#e9edf2'
  };
  var FAIXAS = ['até 7 dias', '8 a 15 dias', '16 a 30 dias', '31 a 60 dias', 'mais de 60 dias'];
  var MEDIDAS_TEMPO = {
    diasTratamento: 'Em tratamento há',
    diasAguardando: 'Aguardando início há',
    diasEspera: 'Espera até começar',
    diasDesdeRecebimento: 'Desde o recebimento'
  };
  var DIM_NOME = {
    anoReceb: 'Ano de recebimento', mesReceb: 'Mês de recebimento', mesInicio: 'Mês de início', fase: 'Fase',
    uf: 'UF', instituicao: 'Instituição', esfera: 'Esfera', categoria: 'Categoria', responsavel: 'Responsável',
    tipoTermo: 'Tipo de termo', programa: 'Programa', emenda: 'Emenda', faixa: 'Tempo'
  };
  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // ---------------- estado ----------------
  var registros = [];
  var filtros = {};      // dim -> Set de valores
  var busca = '';
  var medida = 'n';      // n | valor | itens
  var medidaTempo = 'diasTratamento';
  var separarEmendas = false;
  var ordem = { col: 'recebido', dir: -1 };
  var limiteTabela = 50;
  var filtradosAtual = [];
  var graficos = {};
  var senha = '';
  var jaRecebidos = {};
  var temporizador = null;
  var ultimaGuardada = null;

  // ---------------- utilidades ----------------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var fmtInt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
  var fmtDec = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
  var fmtMoeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
  var fmtCompacto = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
  function moedaCompacta(v) { return 'R$ ' + fmtCompacto.format(v || 0); }
  function fmtMedida(v, m) { return m === 'valor' ? moedaCompacta(v) : fmtInt.format(v || 0); }
  function fmtMedidaLonga(v, m) { return m === 'valor' ? fmtMoeda.format(v || 0) : fmtInt.format(v || 0); }
  function dataBr(d) {
    if (!d) return '';
    return String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + d.getUTCFullYear();
  }
  function mesChave(d) { return d ? d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') : null; }
  function mesNome(k) { var p = k.split('-'); return MESES[+p[1] - 1] + '/' + p[0]; }
  function agoraBrasilia(d) {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    }).format(d).replace(',', ' às');
  }
  function media(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : null; }
  function mediana(a) {
    if (!a.length) return null;
    var s = a.slice().sort(function (x, y) { return x - y; }), n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  }
  function avisoRapido(t) {
    var el = $('aviso-rapido'); el.textContent = t; el.hidden = false;
    clearTimeout(avisoRapido.t); avisoRapido.t = setTimeout(function () { el.hidden = true; }, 2200);
  }
  function semValor(t) { return '<span class="vazio">' + esc(t) + '</span>'; }
  function seloFase(f) { return '<span class="fase fase-' + f + '">' + esc(NOME_FASE[f]) + '</span>'; }
  function diasDoRegistro(r) {
    if (r.fase === 'tratamento') return { d: r.diasTratamento, t: 'em tratamento' };
    if (r.fase === 'aguardando') return { d: r.diasAguardando, t: 'aguardando' };
    if (r.fase === 'concluido') return { d: r.diasEspera, t: 'espera até começar' };
    return { d: null, t: '' };
  }

  // ---------------- filtros ----------------
  function chaveTexto(r) {
    if (!r._busca) {
      r._busca = R.chave([r.ordem, r.processo, r.td, r.sei, r.contrato, r.localTexto, r.uf, r.cidade, r.instTexto, r.instituicao,
        r.descricao, r.categorias.join(' '), r.programaTexto, r.emenda, r.responsavel, r.andamento, NOME_FASE[r.fase]].join(' | '));
    }
    return r._busca;
  }
  function valorDim(r, dim) {
    switch (dim) {
      case 'anoReceb': return r.recebido ? String(r.recebido.getUTCFullYear()) : 'Sem data';
      case 'mesReceb': return mesChave(r.recebido) || 'Sem data';
      case 'mesInicio': return mesChave(r.inicio) || 'Sem data';
      default: return r[dim];
    }
  }
  function passa(r, exceto) {
    var ex = Array.isArray(exceto) ? exceto : [exceto];
    for (var dim in filtros) {
      if (ex.indexOf(dim) >= 0) continue;
      var s = filtros[dim];
      if (!s || !s.size) continue;
      if (dim === 'instituicao') {
        if (!s.has(r.instituicao) && !r.membros.some(function (m) { return s.has(m); })) return false;
      } else if (dim === 'categoria') {
        if (!r.categorias.some(function (c) { return s.has(c); })) return false;
      } else if (dim === 'faixa') {
        var ok = false;
        s.forEach(function (v) { var p = v.split('|'); if (R.faixa(r[p[0]]) === p[1]) ok = true; });
        if (!ok) return false;
      } else if (!s.has(valorDim(r, dim))) return false;
    }
    if (busca && ex.indexOf('busca') < 0) {
      var t = chaveTexto(r);
      var palavras = R.chave(busca).split(' ');
      for (var i = 0; i < palavras.length; i++) if (palavras[i] && t.indexOf(palavras[i]) < 0) return false;
    }
    return true;
  }
  function filtrar(exceto) { return registros.filter(function (r) { return passa(r, exceto); }); }
  function alternar(dim, valor, unico) {
    var s = filtros[dim] || new Set();
    if (s.has(valor)) s.delete(valor);
    else { if (unico) s.clear(); s.add(valor); }
    if (s.size) filtros[dim] = s; else delete filtros[dim];
    limiteTabela = 50;
    atualizar();
  }
  function definir(dim, valores) {
    if (valores && valores.length) filtros[dim] = new Set(valores); else delete filtros[dim];
    limiteTabela = 50;
    atualizar();
  }
  function rotuloValor(dim, v) {
    if (dim === 'fase') return NOME_FASE[v] || v;
    if (dim === 'mesReceb' || dim === 'mesInicio') return v === 'Sem data' ? v : mesNome(v);
    if (dim === 'faixa') { var p = v.split('|'); return MEDIDAS_TEMPO[p[0]] + ' ' + p[1] + ' (dias úteis)'; }
    return v;
  }

  // ---------------- agrupamento ----------------
  function agrupar(lista, chaveFn) {
    var m = new Map();
    lista.forEach(function (r) {
      var ks = chaveFn(r);
      if (!Array.isArray(ks)) ks = [ks];
      ks.forEach(function (k) {
        if (k === null || k === undefined) return;
        var g = m.get(k);
        if (!g) { g = { nome: k, n: 0, valor: 0, itens: 0 }; m.set(k, g); }
        g.n++;
        if (r.fase !== 'cancelado') { g.valor += r.valor || 0; g.itens += r.quantidade || 0; }
      });
    });
    return Array.from(m.values());
  }

  // ---------------- gráficos ----------------
  function grafico(id) {
    if (!graficos[id]) {
      graficos[id] = echarts.init($(id), null, { renderer: 'canvas' });
    }
    return graficos[id];
  }
  function tooltipBase() {
    return {
      backgroundColor: '#fff', borderColor: '#d9dee6', borderWidth: 1, padding: [8, 10],
      textStyle: { color: COR.texto, fontSize: 12 }, extraCssText: 'box-shadow:0 4px 14px rgba(7,29,65,.15);border-radius:6px;'
    };
  }
  function linhasTooltip(g) {
    return '<b>' + esc(g.nome) + '</b><br>' +
      fmtInt.format(g.n) + ' processo' + (g.n === 1 ? '' : 's') + '<br>' +
      fmtMoeda.format(g.valor) + ' (sem cancelados)<br>' +
      fmtInt.format(g.itens) + ' ite' + (g.itens === 1 ? 'm' : 'ns');
  }

  /** Barras horizontais clicáveis. dim = dimensão do filtro; grupos = [{nome,n,valor,itens}] */
  function barras(id, dim, grupos, opcoes) {
    opcoes = opcoes || {};
    var sel = filtros[dim];
    grupos = grupos.slice().sort(function (a, b) { return (b[medida] - a[medida]) || (b.n - a.n) || String(a.nome).localeCompare(String(b.nome)); });
    var max = opcoes.max || 30;
    if (grupos.length > max) {
      var resto = grupos.slice(max - 1);
      grupos = grupos.slice(0, max - 1);
      grupos.push(resto.reduce(function (acc, g) { acc.n += g.n; acc.valor += g.valor; acc.itens += g.itens; return acc; },
        { nome: 'Demais (' + resto.length + ')', n: 0, valor: 0, itens: 0, demais: true }));
    }
    var el = $(id);
    var vertical = !!opcoes.vertical;
    el.style.height = (vertical ? 240 : Math.max(140, grupos.length * 26 + 20)) + 'px';
    var g = grafico(id);
    g.resize();
    if (!grupos.length) {
      g.clear();
      g.setOption({ title: { text: 'Nenhum processo com os filtros atuais', left: 'center', top: 'middle', textStyle: { fontSize: 13, fontWeight: 400, color: COR.texto2 } } });
      return;
    }
    var eixoCategoria = {
      type: 'category', inverse: !vertical, data: grupos.map(function (x) { return x.nome; }),
      axisTick: { show: false }, axisLine: { show: vertical, lineStyle: { color: '#c3cad4' } },
      axisLabel: vertical ? { color: COR.texto, fontSize: 11, interval: 0, formatter: function (v) { return v.length <= 3 ? v : /federal/i.test(v) ? 'Fed.' : 'sem UF'; } } : { width: 170, overflow: 'truncate', color: COR.texto, fontSize: 12, margin: 8 }
    };
    var eixoValor = { type: 'value', show: false, max: function (v) { return v.max * 1.02; } };
    g.setOption({
      animation: false,
      grid: vertical ? { left: 4, right: 4, top: 22, bottom: 4, containLabel: true } : { left: 4, right: 62, top: 4, bottom: 4, containLabel: true },
      tooltip: Object.assign(tooltipBase(), {
        trigger: 'item',
        formatter: function (p) { return linhasTooltip(grupos[p.dataIndex]) + (grupos[p.dataIndex].demais ? '' : '<br><i style="color:#6b7480">clique para filtrar</i>'); }
      }),
      xAxis: vertical ? eixoCategoria : eixoValor,
      yAxis: vertical ? eixoValor : eixoCategoria,
      series: [{
        type: 'bar', barMaxWidth: vertical ? 22 : 16, barCategoryGap: '30%',
        data: grupos.map(function (x) {
          var ativo = !sel || !sel.size || sel.has(x.nome);
          return {
            value: x[medida], cursor: x.demais ? 'default' : 'pointer',
            itemStyle: { color: ativo ? (opcoes.cor || COR.barra) : COR.barraApagada, borderRadius: vertical ? [4, 4, 0, 0] : [0, 4, 4, 0] }
          };
        }),
        label: {
          show: true, position: vertical ? 'top' : 'right', color: COR.texto2, fontSize: vertical ? 10 : 11,
          formatter: function (p) { return fmtMedida(p.value, medida); }
        },
        emphasis: { itemStyle: { color: '#0c3d8a' } }
      }]
    }, { replaceMerge: ['series', 'xAxis', 'yAxis', 'legend', 'title', 'grid'] });
    g.off('click');
    g.on('click', function (p) {
      var x = grupos[p.dataIndex];
      if (!x || x.demais) return;
      alternar(dim, x.nome);
    });
  }

  function desenharMensal() {
    var listaR = filtrar('mesReceb');
    var listaI = filtrar('mesInicio');
    var meses = new Set();
    listaR.forEach(function (r) { if (r.recebido) meses.add(mesChave(r.recebido)); });
    listaI.forEach(function (r) { if (r.inicio) meses.add(mesChave(r.inicio)); });
    meses = Array.from(meses).sort();
    var soma = function (lst, chaveFn, mes, filtro) {
      return lst.reduce(function (acc, r) {
        if (chaveFn(r) !== mes || (filtro && !filtro(r))) return acc;
        if (medida === 'n') return acc + 1;
        if (r.fase === 'cancelado') return acc;
        return acc + ((medida === 'valor' ? r.valor : r.quantidade) || 0);
      }, 0);
    };
    var recebidos = meses.map(function (m) { return soma(listaR, function (r) { return mesChave(r.recebido); }, m); });
    var porFase = ['concluido', 'tratamento', 'cancelado'].map(function (f) {
      return meses.map(function (m) { return soma(listaI, function (r) { return mesChave(r.inicio); }, m, function (r) { return r.fase === f; }); });
    });
    var selR = filtros.mesReceb, selI = filtros.mesInicio;
    var cor = function (base, m, sel) { return !sel || !sel.size || sel.has(m) ? base : COR.barraApagada; };
    var g = grafico('g-mensal');
    if (!meses.length) { g.clear(); return; }
    var nomesSerie = ['Recebidos no mês', 'Iniciados no mês · hoje concluídos', 'Iniciados no mês · ainda em tratamento', 'Iniciados no mês · cancelados'];
    g.setOption({
      animation: false,
      legend: { top: 0, left: 0, itemWidth: 12, itemHeight: 12, textStyle: { color: COR.texto, fontSize: 12 }, data: nomesSerie },
      grid: { left: 8, right: 12, top: 34, bottom: 4, containLabel: true },
      tooltip: Object.assign(tooltipBase(), {
        trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(19,81,180,.06)' } },
        formatter: function (ps) {
          var m = meses[ps[0].dataIndex];
          var iniciados = ps.filter(function (p) { return p.seriesIndex > 0; }).reduce(function (a, p) { return a + p.value; }, 0);
          return '<b>' + mesNome(m) + '</b><br>' + ps.map(function (p) {
            return p.marker + esc(p.seriesName) + ': <b>' + fmtMedidaLonga(p.value, medida) + '</b>';
          }).join('<br>') + '<br>Total iniciados: <b>' + fmtMedidaLonga(iniciados, medida) + '</b>' +
            '<br><i style="color:#6b7480">clique numa barra para filtrar o mês</i>';
        }
      }),
      xAxis: { type: 'category', data: meses.map(mesNome), axisTick: { show: false }, axisLine: { lineStyle: { color: '#c3cad4' } }, axisLabel: { color: COR.texto2 } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: COR.grade } }, axisLabel: { color: COR.texto2, formatter: function (v) { return medida === 'valor' ? moedaCompacta(v) : fmtCompacto.format(v); } } },
      series: [
        { name: nomesSerie[0], type: 'bar', stack: 'r', barMaxWidth: 18, data: recebidos.map(function (v, i) { return { value: v, itemStyle: { color: cor(COR.recebidos, meses[i], selR), borderRadius: [4, 4, 0, 0] } }; }) },
        { name: nomesSerie[1], type: 'bar', stack: 'i', barMaxWidth: 18, itemStyle: { color: COR.concluido, borderColor: '#fff', borderWidth: 1 }, data: porFase[0].map(function (v, i) { return { value: v, itemStyle: { color: cor(COR.concluido, meses[i], selI) } }; }) },
        { name: nomesSerie[2], type: 'bar', stack: 'i', barMaxWidth: 18, itemStyle: { color: COR.tratamento, borderColor: '#fff', borderWidth: 1 }, data: porFase[1].map(function (v, i) { return { value: v, itemStyle: { color: cor(COR.tratamento, meses[i], selI) } }; }) },
        { name: nomesSerie[3], type: 'bar', stack: 'i', barMaxWidth: 18, itemStyle: { color: COR.cancelado, borderColor: '#fff', borderWidth: 1, borderRadius: [4, 4, 0, 0] }, data: porFase[2].map(function (v, i) { return { value: v, itemStyle: { color: cor(COR.cancelado, meses[i], selI) } }; }) }
      ]
    }, { replaceMerge: ['series', 'xAxis', 'yAxis', 'legend', 'title', 'grid'] });
    g.off('click');
    g.on('click', function (p) {
      alternar(p.seriesIndex === 0 ? 'mesReceb' : 'mesInicio', meses[p.dataIndex]);
    });
  }

  function desenharTempos() {
    var base = filtrar('faixa');
    var medidas = [['diasEspera', 'Espera até começar'], ['diasTratamento', 'Em tratamento há'], ['diasAguardando', 'Aguardando início há']];
    $('tempos-resumo').innerHTML = medidas.map(function (m) {
      var v = base.map(function (r) { return r[m[0]]; }).filter(function (x) { return x !== null && x !== undefined; });
      return '<div class="tempo"><div class="rotulo">' + esc(m[1]) + '</div>' +
        (v.length ? '<div class="valor">' + fmtDec.format(media(v)) + '</div><div class="unidade">dias úteis em média</div><div class="sub">mediana ' + fmtDec.format(mediana(v)) + ' · ' + fmtInt.format(v.length) + ' processo' + (v.length === 1 ? '' : 's') + '</div>'
          : '<div class="valor-vazio">sem dados</div><div class="sub">nenhum processo nesta situação</div>') + '</div>';
    }).join('');
    var contagem = FAIXAS.map(function () { return 0; });
    base.forEach(function (r) { var f = R.faixa(r[medidaTempo]); if (f) contagem[FAIXAS.indexOf(f)]++; });
    var sel = filtros.faixa;
    var g = grafico('g-faixas');
    g.setOption({
      animation: false,
      grid: { left: 8, right: 12, top: 18, bottom: 22, containLabel: true },
      tooltip: Object.assign(tooltipBase(), {
        trigger: 'item',
        formatter: function (p) { return '<b>' + esc(MEDIDAS_TEMPO[medidaTempo]) + ' ' + esc(FAIXAS[p.dataIndex]) + '</b><br>' + fmtInt.format(p.value) + ' processo' + (p.value === 1 ? '' : 's') + '<br><i style="color:#6b7480">clique para filtrar</i>'; }
      }),
      xAxis: { type: 'category', data: ['até 7', '8 a 15', '16 a 30', '31 a 60', 'mais de 60'], name: 'dias úteis', nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: COR.texto2, fontSize: 11 }, axisTick: { show: false }, axisLine: { lineStyle: { color: '#c3cad4' } }, axisLabel: { color: COR.texto2, fontSize: 11, interval: 0 } },
      yAxis: { type: 'value', show: false },
      series: [{
        type: 'bar', barMaxWidth: 34,
        data: contagem.map(function (v, i) {
          var k = medidaTempo + '|' + FAIXAS[i];
          var ativo = !sel || !sel.size || sel.has(k);
          return { value: v, itemStyle: { color: ativo ? COR.faixas[i] : COR.barraApagada, borderRadius: [4, 4, 0, 0] } };
        }),
        label: { show: true, position: 'top', color: COR.texto2, fontSize: 11, formatter: function (p) { return fmtInt.format(p.value); } }
      }]
    }, { replaceMerge: ['series', 'xAxis', 'yAxis', 'legend', 'title', 'grid'] });
    g.off('click');
    g.on('click', function (p) { alternar('faixa', medidaTempo + '|' + FAIXAS[p.dataIndex]); });
  }

  function desenharParados(lista) {
    var abertos = lista.filter(function (r) { return r.fase === 'tratamento' || r.fase === 'aguardando'; })
      .map(function (r) { return { r: r, d: diasDoRegistro(r).d }; })
      .filter(function (x) { return x.d !== null; })
      .sort(function (a, b) { return b.d - a.d; }).slice(0, 15);
    if (!abertos.length) { $('parados').innerHTML = '<p class="vazio">Nenhum processo aberto com os filtros atuais.</p>'; return; }
    $('parados').innerHTML = '<ol class="parados">' + abertos.map(function (x) {
      var r = x.r;
      return '<li data-i="' + registros.indexOf(r) + '" tabindex="0" title="Ver detalhe">' +
        '<div class="parado-topo"><span class="processo">' + (r.processo ? esc(r.processo) : semValor('sem nº')) + '</span>' +
        '<span class="dias-selo"><b>' + fmtInt.format(x.d) + '</b> dias úteis</span></div>' +
        '<div class="parado-desc">' + (r.descricao ? esc(r.descricao) : semValor('sem descrição')) + '</div>' +
        '<div class="parado-meta">' + seloFase(r.fase) + ' · ' + esc(r.instituicao === 'Várias instituições' ? r.instTexto : r.instituicao) + ' · ' +
        esc(r.cidade ? r.cidade + '/' + r.uf : r.uf) + ' · ' + (r.responsavel === 'Sem responsável' ? semValor('sem responsável') : esc(r.responsavel)) + '</div></li>';
    }).join('') + '</ol>';
  }

  function desenharResponsaveis() {
    // carga: ignora o filtro de fase e o próprio filtro de responsável
    var base = filtrar(['responsavel', 'fase']);
    var porResp = new Map();
    base.forEach(function (r) {
      var p = porResp.get(r.responsavel);
      if (!p) { p = { nome: r.responsavel, trat: [], conc: 0, canc: 0, aguard: 0, espera: [], valorTrat: 0 }; porResp.set(r.responsavel, p); }
      if (r.fase === 'tratamento') { p.trat.push(r.diasTratamento); p.valorTrat += r.valor || 0; }
      if (r.fase === 'concluido') p.conc++;
      if (r.fase === 'cancelado') p.canc++;
      if (r.fase === 'aguardando') p.aguard++;
      if (r.diasEspera !== null) p.espera.push(r.diasEspera);
    });
    var lista = Array.from(porResp.values()).sort(function (a, b) { return b.trat.length - a.trat.length || b.conc - a.conc; });
    var sel = filtros.responsavel;
    var g = grafico('g-responsavel');
    var comCarga = lista.filter(function (p) { return p.trat.length; });
    $('g-responsavel').style.height = Math.max(140, comCarga.length * 30 + 40) + 'px';
    g.resize();
    g.setOption({
      animation: false,
      title: { text: 'Processos em tratamento agora', left: 0, top: 0, textStyle: { fontSize: 12, fontWeight: 600, color: COR.texto2 } },
      grid: { left: 8, right: 50, top: 26, bottom: 4, containLabel: true },
      tooltip: Object.assign(tooltipBase(), {
        trigger: 'item',
        formatter: function (p) {
          var x = comCarga[p.dataIndex];
          return '<b>' + esc(x.nome) + '</b><br>' + x.trat.length + ' em tratamento<br>há ' + fmtDec.format(media(x.trat.filter(function (d) { return d !== null; })) || 0) +
            ' dias úteis em média<br>' + fmtMoeda.format(x.valorTrat) + '<br><i style="color:#6b7480">clique para filtrar</i>';
        }
      }),
      xAxis: { type: 'value', show: false },
      yAxis: { type: 'category', inverse: true, data: comCarga.map(function (x) { return x.nome; }), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: COR.texto, fontSize: 12 } },
      series: [{
        type: 'bar', barMaxWidth: 16,
        data: comCarga.map(function (x) {
          var ativo = !sel || !sel.size || sel.has(x.nome);
          return { value: x.trat.length, cursor: 'pointer', itemStyle: { color: ativo ? COR.tratamento : COR.barraApagada, borderRadius: [0, 4, 4, 0] } };
        }),
        label: { show: true, position: 'right', color: COR.texto2, fontSize: 11 }
      }]
    }, { replaceMerge: ['series', 'xAxis', 'yAxis', 'legend', 'title', 'grid'] });
    if (!comCarga.length) g.setOption({ title: { text: 'Nenhum processo em tratamento com os filtros atuais', textStyle: { fontWeight: 400 } } });
    g.off('click');
    g.on('click', function (p) { alternar('responsavel', comCarga[p.dataIndex].nome); });
    $('t-responsavel').innerHTML = '<table class="tabela-responsaveis"><thead><tr><th>Responsável</th><th class="num">Em tratamento</th>' +
      '<th class="num">Há quanto tempo (média / mediana)</th><th class="num">Concluídos</th><th class="num">Espera até começar (média)</th><th class="num">Cancelados</th></tr></thead><tbody>' +
      lista.map(function (p) {
        var t = p.trat.filter(function (d) { return d !== null; });
        return '<tr data-r="' + esc(p.nome) + '" title="Filtrar por este responsável"><td>' + esc(p.nome) + '</td><td class="num">' + fmtInt.format(p.trat.length) + '</td>' +
          '<td class="num">' + (t.length ? fmtDec.format(media(t)) + ' / ' + fmtDec.format(mediana(t)) + ' dias úteis' : '<span class="vazio">—</span>') + '</td>' +
          '<td class="num">' + fmtInt.format(p.conc) + '</td>' +
          '<td class="num">' + (p.espera.length ? fmtDec.format(media(p.espera)) + ' dias úteis' : '<span class="vazio">—</span>') + '</td>' +
          '<td class="num">' + fmtInt.format(p.canc) + '</td></tr>';
      }).join('') + '</tbody></table><p class="nota">Esta parte não muda com o filtro de fase, para mostrar sempre a carga em tratamento.</p>';
  }

  // ---------------- cartões ----------------
  function desenharCartoes() {
    var semFase = filtrar('fase');
    var todos = filtrar();
    var conta = {}; FASES.forEach(function (f) { conta[f[0]] = 0; });
    semFase.forEach(function (r) { conta[r.fase]++; });
    var ativos = todos.filter(function (r) { return r.fase !== 'cancelado'; });
    var valor = ativos.reduce(function (a, r) { return a + (r.valor || 0); }, 0);
    var itens = ativos.reduce(function (a, r) { return a + (r.quantidade || 0); }, 0);
    var med = function (lst, campo) {
      var v = lst.map(function (r) { return r[campo]; }).filter(function (x) { return x !== null; });
      return v.length ? 'mediana ' + fmtDec.format(mediana(v)) + ' dias úteis' : '';
    };
    var sel = filtros.fase;
    var selIgual = function (lista) { return sel && sel.size === lista.length && lista.every(function (x) { return sel.has(x); }); };
    var processosSei = new Set(semFase.map(function (r) { return r.processo; }).filter(Boolean)).size;
    var cartoes = [
      { id: 'total', rotulo: 'Total de processos', valor: fmtInt.format(semFase.length), sub: fmtInt.format(processosSei) + ' nº SEI distintos', cor: '#071d41', fases: [], ativo: !sel },
      { id: 'aguardando', rotulo: 'Aguardando início', valor: fmtInt.format(conta.aguardando), sub: med(semFase.filter(function (r) { return r.fase === 'aguardando'; }), 'diasAguardando'), cor: COR.aguardando, fases: ['aguardando'] },
      { id: 'tratamento', rotulo: 'Em tratamento', valor: fmtInt.format(conta.tratamento), sub: med(semFase.filter(function (r) { return r.fase === 'tratamento'; }), 'diasTratamento'), cor: COR.tratamento, fases: ['tratamento'] },
      { id: 'concluido', rotulo: 'Concluídos', valor: fmtInt.format(conta.concluido), sub: 'D.O.U. publicado / e-mail enviado', cor: COR.concluido, fases: ['concluido'] },
      { id: 'cancelado', rotulo: 'Cancelados/substituídos', valor: fmtInt.format(conta.cancelado), sub: 'não entram em valor e itens', cor: COR.cancelado, fases: ['cancelado'] },
      { id: 'valor', rotulo: 'Valor total', valor: moedaCompacta(valor), sub: fmtMoeda.format(valor), cor: COR.barra, fases: ['aguardando', 'tratamento', 'concluido'] },
      { id: 'itens', rotulo: 'Itens doados', valor: fmtInt.format(itens), sub: 'soma da coluna QUANTIDADE', cor: COR.barra, fases: ['aguardando', 'tratamento', 'concluido'] }
    ];
    $('cartoes').innerHTML = cartoes.map(function (c) {
      var pressionado = c.id === 'total' ? !sel : selIgual(c.fases);
      return '<button type="button" class="cartao" data-cartao="' + c.id + '" aria-pressed="' + (pressionado ? 'true' : 'false') + '" style="--cor:' + c.cor + '"' +
        ' title="' + (c.id === 'total' ? 'Mostrar todas as fases' : c.fases.length > 1 ? 'Filtrar: sem os cancelados' : 'Filtrar: ' + esc(c.rotulo)) + '">' +
        '<span class="rotulo">' + esc(c.rotulo) + '</span><span class="valor">' + esc(c.valor) + '</span><span class="sub">' + esc(c.sub) + '</span></button>';
    }).join('');
    $('cartoes').querySelectorAll('[data-cartao]').forEach(function (b) {
      b.addEventListener('click', function () {
        var c = cartoes.filter(function (x) { return x.id === b.getAttribute('data-cartao'); })[0];
        if (c.id === 'total' || (selIgual(c.fases))) definir('fase', []);
        else definir('fase', c.fases);
      });
    });
  }

  // ---------------- chips e selects ----------------
  function desenharChips() {
    var html = [];
    Object.keys(filtros).forEach(function (dim) {
      filtros[dim].forEach(function (v) {
        var extra = '';
        if (dim === 'instituicao' && v !== 'Várias instituições') {
          var comb = filtrar().filter(function (r) { return r.instituicao === 'Várias instituições' && r.membros.indexOf(v) >= 0; }).length;
          if (comb) extra = ' (inclui ' + comb + ' de várias instituições)';
        }
        html.push('<span class="chip">' + esc(DIM_NOME[dim] + ': ' + rotuloValor(dim, v) + extra) +
          '<button type="button" data-dim="' + esc(dim) + '" data-v="' + esc(v) + '" aria-label="Remover filtro ' + esc(rotuloValor(dim, v)) + '">✕</button></span>');
      });
    });
    if (busca) html.push('<span class="chip">' + esc('Busca: “' + busca + '”') + '<button type="button" data-busca="1" aria-label="Limpar busca">✕</button></span>');
    if (html.length) html.push('<button type="button" class="limpar" id="limpar-tudo">Limpar todos os filtros</button>');
    else html.push('<span class="nota" style="margin:0">Nenhum filtro ativo: mostrando todos os processos da planilha.</span>');
    $('chips').innerHTML = html.join('');
    $('chips').querySelectorAll('button[data-dim]').forEach(function (b) {
      b.addEventListener('click', function () { alternar(b.getAttribute('data-dim'), b.getAttribute('data-v')); });
    });
    var bb = $('chips').querySelector('[data-busca]');
    if (bb) bb.addEventListener('click', function () { busca = ''; $('f-busca').value = ''; atualizar(); });
    var lt = $('limpar-tudo');
    if (lt) lt.addEventListener('click', function () { filtros = {}; busca = ''; $('f-busca').value = ''; limiteTabela = 50; atualizar(); });
  }

  var SELECTS = ['anoReceb', 'mesReceb', 'fase', 'uf', 'instituicao', 'esfera', 'categoria', 'responsavel', 'tipoTermo'];
  function opcoesDim(dim) {
    var m = new Map();
    registros.forEach(function (r) {
      var vs = dim === 'categoria' ? r.categorias : dim === 'instituicao' ? [r.instituicao].concat(r.membros) : [valorDim(r, dim)];
      vs.forEach(function (v) { if (v !== null && v !== undefined) m.set(v, (m.get(v) || 0) + 1); });
    });
    var arr = Array.from(m.keys());
    if (dim === 'fase') arr = FASES.map(function (f) { return f[0]; }).filter(function (f) { return m.has(f); });
    else if (dim === 'mesReceb' || dim === 'anoReceb') arr.sort().reverse();
    else arr.sort(function (a, b) { return String(a).localeCompare(String(b), 'pt-BR'); });
    return arr;
  }
  function montarSelects() {
    SELECTS.forEach(function (dim) {
      var el = $('f-' + dim);
      el.innerHTML = '<option value="">Todos</option><option value="__varios" disabled hidden>vários selecionados</option>' +
        opcoesDim(dim).map(function (v) { return '<option value="' + esc(v) + '">' + esc(rotuloValor(dim, v)) + '</option>'; }).join('');
      el.onchange = function () { definir(dim, el.value ? [el.value] : []); };
    });
  }
  function sincronizarSelects() {
    SELECTS.forEach(function (dim) {
      var s = filtros[dim], el = $('f-' + dim);
      el.value = !s || !s.size ? '' : s.size === 1 ? Array.from(s)[0] : '__varios';
    });
  }

  // ---------------- tabela ----------------
  var COLUNAS = [
    { id: 'ordem', nome: 'Ordem', val: function (r) { return +r.ordem || 0; }, html: function (r) { return esc(r.ordem); }, cls: 'num' },
    { id: 'recebido', nome: 'Recebido', val: function (r) { return r.recebido ? +r.recebido : -Infinity; }, html: function (r) { return r.recebido ? dataBr(r.recebido) : semValor('sem data'); } },
    { id: 'processo', nome: 'Processo', val: function (r) { return r.processo; }, html: function (r) { return r.processo ? '<span class="processo">' + esc(r.processo) + '<button type="button" class="copiar" data-copiar="' + esc(r.processo) + '" title="Copiar o número do processo" aria-label="Copiar o processo ' + esc(r.processo) + '">copiar</button></span>' : semValor('sem nº'); } },
    { id: 'uf', nome: 'Destino', val: function (r) { return r.uf + ' ' + (r.cidade || ''); }, html: function (r) { return esc(r.cidade ? r.cidade + '/' + r.uf : r.uf); } },
    { id: 'instituicao', nome: 'Instituição', val: function (r) { return r.instituicao; }, html: function (r) { return r.instituicao === 'Sem instituição' ? semValor('sem instituição') : esc(r.instituicao === 'Várias instituições' ? r.instTexto : r.instituicao); } },
    { id: 'descricao', nome: 'Bens', val: function (r) { return r.descricao; }, html: function (r) { return r.descricao ? esc(r.descricao) + '<br><span class="vazio" style="font-style:normal">' + esc(r.categorias.join(' · ')) + '</span>' : semValor('sem descrição'); }, cls: 'desc' },
    { id: 'valor', nome: 'Valor (R$)', val: function (r) { return r.valor === null ? -Infinity : r.valor; }, html: function (r) { return r.valor === null ? semValor('sem valor') : fmtMoeda.format(r.valor); }, cls: 'num' },
    { id: 'quantidade', nome: 'Itens', val: function (r) { return r.quantidade === null ? -Infinity : r.quantidade; }, html: function (r) { return r.quantidade === null ? semValor('—') : fmtInt.format(r.quantidade); }, cls: 'num' },
    { id: 'responsavel', nome: 'Responsável', val: function (r) { return r.responsavel; }, html: function (r) { return r.responsavel === 'Sem responsável' ? semValor('sem responsável') : esc(r.responsavel); } },
    { id: 'inicio', nome: 'Início', val: function (r) { return r.inicio ? +r.inicio : -Infinity; }, html: function (r) { return r.inicio ? dataBr(r.inicio) : semValor('sem data'); } },
    { id: 'fase', nome: 'Fase', val: function (r) { return FASES.map(function (f) { return f[0]; }).indexOf(r.fase); }, html: function (r) { return seloFase(r.fase); } },
    { id: 'dias', nome: 'Dias úteis', val: function (r) { var d = diasDoRegistro(r).d; return d === null ? -Infinity : d; }, html: function (r) { var x = diasDoRegistro(r); return x.d === null ? semValor('—') : '<b>' + fmtInt.format(x.d) + '</b><br><span class="vazio" style="font-style:normal">' + esc(x.t) + '</span>'; }, cls: 'num' }
  ];
  function ordenar(lista) {
    var c = COLUNAS.filter(function (x) { return x.id === ordem.col; })[0];
    return lista.slice().sort(function (a, b) {
      var va = c.val(a), vb = c.val(b);
      var r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va || '').localeCompare(String(vb || ''), 'pt-BR');
      return r * ordem.dir || (a.linha - b.linha);
    });
  }
  function desenharTabela(lista) {
    filtradosAtual = ordenar(lista);
    $('contagem-tabela').textContent = '· ' + fmtInt.format(lista.length) + (lista.length === 1 ? ' linha' : ' linhas');
    $('tabela').querySelector('thead').innerHTML = '<tr>' + COLUNAS.map(function (c) {
      var s = ordem.col === c.id ? (ordem.dir > 0 ? 'ascending' : 'descending') : 'none';
      return '<th scope="col" aria-sort="' + s + '" class="' + (c.cls || '') + '"><button type="button" data-ord="' + c.id + '">' + esc(c.nome) + '</button></th>';
    }).join('') + '</tr>';
    var mostrar = filtradosAtual.slice(0, limiteTabela);
    $('tabela').querySelector('tbody').innerHTML = mostrar.length ? mostrar.map(function (r) {
      return '<tr data-i="' + registros.indexOf(r) + '" tabindex="0">' + COLUNAS.map(function (c) { return '<td class="' + (c.cls || '') + '">' + c.html(r) + '</td>'; }).join('') + '</tr>';
    }).join('') : '<tr><td colspan="' + COLUNAS.length + '" class="vazio">Nenhum processo com os filtros atuais.</td></tr>';
    var resta = filtradosAtual.length - mostrar.length;
    $('mostrar-mais').hidden = resta <= 0;
    $('mostrar-mais').textContent = 'Mostrar mais ' + Math.min(50, resta) + ' (faltam ' + resta + ')';
    $('tabela').querySelectorAll('th button').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-ord');
        if (ordem.col === id) ordem.dir = -ordem.dir; else { ordem.col = id; ordem.dir = (id === 'ordem' || id === 'processo' || id === 'uf' || id === 'instituicao' || id === 'descricao' || id === 'responsavel' || id === 'fase') ? 1 : -1; }
        desenharTabela(lista);
      });
    });
  }

  function copiar(texto) {
    var ok = function () { avisoRapido('Processo ' + texto + ' copiado.'); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(texto).then(ok, function () { copiarAntigo(texto) && ok(); });
    } else if (copiarAntigo(texto)) ok();
  }
  function copiarAntigo(texto) {
    var t = document.createElement('textarea');
    t.value = texto; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(t);
    return ok;
  }

  function abrirDetalhe(r) {
    var linhas = function (pares) {
      return '<dl>' + pares.map(function (p) {
        return '<dt>' + esc(p[0]) + '</dt><dd>' + (p[1] === null || p[1] === undefined || p[1] === '' ? semValor(p[2] || 'não informado') : p[1]) + '</dd>';
      }).join('') + '</dl>';
    };
    var dias = function (d) { return d === null || d === undefined ? null : fmtInt.format(d) + ' dias úteis'; };
    $('detalhe-titulo').textContent = 'Processo ' + (r.processo || '(sem número)');
    $('detalhe-corpo').innerHTML =
      '<p style="margin:0 0 10px">' + seloFase(r.fase) + ' · linha ' + esc(r.linha) + ' da planilha' +
      (r.processo ? ' <button type="button" class="copiar" data-copiar="' + esc(r.processo) + '">copiar processo</button>' : '') + '</p>' +
      linhas([
        ['Ordem', esc(r.ordem)],
        ['Data de recebimento', r.recebido ? dataBr(r.recebido) : null, 'sem data'],
        ['Início do tratamento (DATA)', r.inicio ? dataBr(r.inicio) : null, 'sem data'],
        ['Andamento', esc(r.andamento), 'sem andamento'],
        ['Responsável', r.responsavel === 'Sem responsável' ? null : esc(r.responsavel), 'sem responsável'],
        ['Processo', esc(r.processo)],
        ['T. D. nº', esc(r.td)],
        ['Tipo de termo', esc(r.tipoTermo)],
        ['SEI', esc(r.sei)],
        ['Contrato', esc(r.contrato)]
      ]) +
      '<h3>Destino</h3>' + linhas([
        ['Cidade/UF (como na planilha)', esc(r.localTexto)],
        ['UF', esc(r.uf)],
        ['Cidade', r.cidade ? esc(r.cidade) : null, 'órgão estadual / não se aplica'],
        ['Instituição (como na planilha)', esc(r.instTexto), 'sem instituição'],
        ['Instituição (padronizada)', esc(r.instituicao + (r.membros.length > 1 ? ': ' + r.membros.join(' + ') : ''))],
        ['Esfera', esc(r.esfera)]
      ]) +
      '<h3>Bens</h3>' + linhas([
        ['Descrição dos bens', esc(r.descricao), 'sem descrição'],
        ['Tipo de equipamento', esc(r.categorias.join(' · '))],
        ['Programa / emenda (como na planilha)', esc(r.programaTexto), 'sem programa'],
        ['Programa (agrupado)', esc(r.programa + (r.emenda !== r.programa ? ' · ' + r.emenda : ''))],
        ['Quantidade', r.quantidade === null ? null : fmtInt.format(r.quantidade) + (r.quantidadeCorrigida ? ' <span class="vazio">(na planilha: ' + esc(String(r.quantidadeOriginal).replace('.', ',')) + ' — ponto de milhar corrigido)</span>' : ''), 'sem quantidade'],
        ['Valor total', r.valor === null ? null : fmtMoeda.format(r.valor), 'sem valor']
      ]) +
      '<h3>Tempos (dias úteis, como a coluna DIAS ATIVO)</h3>' + linhas([
        ['Espera até começar', dias(r.diasEspera), '—'],
        ['Em tratamento há', dias(r.diasTratamento), '—'],
        ['Aguardando início há', dias(r.diasAguardando), '—'],
        ['Desde o recebimento', dias(r.diasDesdeRecebimento), '—']
      ]);
    var dlg = $('detalhe');
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  // ---------------- exportar CSV ----------------
  function exportarCsv() {
    var cab = ['Linha da planilha', 'Ordem', 'Data de recebimento', 'Cidade/UF (planilha)', 'UF', 'Cidade', 'Processo', 'T. D. nº', 'Tipo de termo', 'SEI', 'Contrato',
      'Instituição (planilha)', 'Instituição (padronizada)', 'Esfera', 'Descrição dos bens', 'Tipo de equipamento', 'Programa/emenda (planilha)', 'Programa (agrupado)', 'Emenda',
      'Quantidade', 'Valor total (R$)', 'Responsável', 'Início do tratamento', 'Andamento', 'Fase', 'Espera até começar (dias úteis)', 'Em tratamento há (dias úteis)',
      'Aguardando início há (dias úteis)', 'Desde o recebimento (dias úteis)'];
    var num = function (v, casas) { return v === null || v === undefined ? '' : Number(v).toFixed(casas).replace('.', ','); };
    var linhas = filtradosAtual.map(function (r) {
      return [r.linha, r.ordem, dataBr(r.recebido), r.localTexto, r.uf, r.cidade || '', r.processo, r.td, r.tipoTermo, r.sei, r.contrato,
        r.instTexto, r.instituicao + (r.membros.length > 1 ? ' (' + r.membros.join(' + ') + ')' : ''), r.esfera, r.descricao, r.categorias.join(' + '), r.programaTexto,
        r.programa, r.emenda !== r.programa ? r.emenda : '', num(r.quantidade, 0), num(r.valor, 2), r.responsavel, dataBr(r.inicio), r.andamento, NOME_FASE[r.fase],
        num(r.diasEspera, 0), num(r.diasTratamento, 0), num(r.diasAguardando, 0), num(r.diasDesdeRecebimento, 0)];
    });
    var cel = function (v) {
      var s = String(v === null || v === undefined ? '' : v);
      if (/^[=+\-@]/.test(s) && !/^-?\d/.test(s)) s = "'" + s; // evita que o Excel trate texto como fórmula
      return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var csv = '﻿' + [cab].concat(linhas).map(function (l) { return l.map(cel).join(';'); }).join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    var hoje = R.hojeBrasilia();
    a.href = URL.createObjectURL(blob);
    a.download = 'doacoes-senasp-' + hoje.toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    avisoRapido(fmtInt.format(linhas.length) + ' linhas exportadas.');
  }

  // ---------------- desenhar tudo ----------------
  function atualizar() {
    var lista = filtrar();
    sincronizarSelects();
    desenharChips();
    desenharCartoes();
    desenharMensal();
    desenharTempos();
    desenharParados(lista);
    barras('g-categoria', 'categoria', agrupar(filtrar('categoria'), function (r) { return r.categorias; }));
    barras('g-instituicao', 'instituicao', agrupar(filtrar('instituicao'), function (r) { return r.instituicao; }));
    barras('g-uf', 'uf', agrupar(filtrar('uf'), function (r) { return r.uf; }), { max: 30, vertical: true });
    if (separarEmendas) barras('g-programa', 'emenda', agrupar(filtrar('emenda'), function (r) { return r.emenda; }), { max: 20 });
    else barras('g-programa', 'programa', agrupar(filtrar('programa'), function (r) { return r.programa; }), { max: 15 });
    desenharResponsaveis();
    desenharTabela(lista);
  }

  // ---------------- carregar planilha ----------------
  function mostrarTela(qual) {
    $('tela-espera').hidden = qual !== 'espera';
    $('tela-painel').hidden = qual !== 'painel';
  }
  function telaEspera(titulo, texto, comAcoes, girando) {
    if (registros.length) { // painel já tem dados: avisa na faixa sem esconder o painel
      faixaStatus(titulo + (texto ? ' ' + texto : ''), comAcoes);
      return;
    }
    mostrarTela('espera');
    $('espera-titulo').textContent = titulo;
    $('espera-texto').textContent = texto || '';
    $('espera-acoes').hidden = !comAcoes;
    $('espera-girando').hidden = !girando;
    $('usar-ultima').hidden = !(comAcoes && ultimaGuardada);
    if (ultimaGuardada) $('usar-ultima').textContent = 'Abrir a última planilha lida (' + agoraBrasilia(new Date(ultimaGuardada.lidaEm)) + ')';
  }
  function faixaStatus(texto, comEscolha) {
    var f = $('faixa-status');
    if (!texto) { f.hidden = true; f.innerHTML = ''; return; }
    f.hidden = false;
    f.innerHTML = '<span>' + esc(texto) + '</span>' + (comEscolha ? '<label class="botao secundario">Escolher o arquivo .xlsx<input type="file" accept=".xlsx" hidden id="arquivo-faixa"></label>' : '');
    var inp = $('arquivo-faixa');
    if (inp) inp.addEventListener('change', aoEscolherArquivo);
  }

  function carregar(bytes, info) {
    if (!X.pareceXlsx(bytes)) return Promise.reject(new Error('O arquivo recebido não é um .xlsx.'));
    var hoje = R.hojeBrasilia();
    return X.abrir(bytes).then(function (wb) {
      var aba = D.escolherAba(wb.abas);
      if (!aba) throw new Error('Não achei a aba “Controle de Processos <ano>” nesta planilha. Abas encontradas: ' + wb.abas.join(', ') + '.');
      return wb.lerAba(aba.nome).then(function (tab) {
        var res = D.montarRegistros(tab, { data1904: wb.data1904, hoje: hoje });
        registros = res.registros;
        filtros = {}; busca = ''; $('f-busca').value = ''; limiteTabela = 50;
        var lidaEm = info.lidaEm ? new Date(info.lidaEm) : new Date();
        $('origem').textContent = 'Planilha lida em ' + agoraBrasilia(lidaEm) + ' (horário de Brasília) · aba “' + aba.nome + '” · ' +
          fmtInt.format(registros.length) + ' linhas · ' + info.origem + (info.nome ? ' · ' + info.nome : '');
        $('avisos').innerHTML = res.avisos.length ? '<details><summary>Avisos sobre os dados (' + res.avisos.length + ')</summary><ul>' +
          res.avisos.map(function (a) { return '<li>' + esc(a) + '</li>'; }).join('') + '</ul></details>' : '';
        mostrarTela('painel');
        faixaStatus('');
        montarSelects();
        atualizar();
        Object.keys(graficos).forEach(function (k) { graficos[k].resize(); });
        document.title = 'Painel de Doações SENASP · ' + aba.nome;
        if (!info.daMemoria) guardar(bytes, info.origem, info.nome, lidaEm);
      });
    });
  }
  function erroCarregar(e) {
    console.error(e);
    telaEspera('Não consegui ler a planilha.', (e && e.message ? e.message : String(e)) + ' Escolha o arquivo .xlsx baixado do SharePoint.', true, false);
  }
  function aoEscolherArquivo(ev) {
    var f = ev.target.files && ev.target.files[0];
    ev.target.value = '';
    if (!f) return;
    pararEspera();
    f.arrayBuffer().then(function (b) { return carregar(b, { origem: 'arquivo escolhido no computador', nome: f.name }); }).catch(erroCarregar);
  }

  // ---------------- memória do navegador (IndexedDB) ----------------
  function banco() {
    return new Promise(function (ok, falha) {
      if (!window.indexedDB) return falha(new Error('sem IndexedDB'));
      var req = indexedDB.open('painelDoacoesSenasp', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('planilha'); };
      req.onsuccess = function () { ok(req.result); };
      req.onerror = function () { falha(req.error); };
    });
  }
  function guardar(bytes, origem, nome, lidaEm) {
    return banco().then(function (db) {
      return new Promise(function (ok) {
        var tx = db.transaction('planilha', 'readwrite');
        var reg = { bytes: bytes, origem: origem, nome: nome || '', lidaEm: lidaEm.toISOString() };
        tx.objectStore('planilha').put(reg, 'ultima');
        tx.oncomplete = function () { ultimaGuardada = reg; ok(); };
        tx.onerror = function () { ok(); };
      });
    }).catch(function () { /* sem memória: o painel funciona igual */ });
  }
  function lerUltima() {
    return banco().then(function (db) {
      return new Promise(function (ok) {
        var req = db.transaction('planilha', 'readonly').objectStore('planilha').get('ultima');
        req.onsuccess = function () { ok(req.result || null); };
        req.onerror = function () { ok(null); };
      });
    }).catch(function () { return null; });
  }
  function abrirUltima() {
    if (!ultimaGuardada) return;
    pararEspera();
    carregar(ultimaGuardada.bytes, { origem: 'última leitura guardada neste navegador (' + ultimaGuardada.origem + ')', nome: ultimaGuardada.nome, lidaEm: ultimaGuardada.lidaEm, daMemoria: true })
      .catch(erroCarregar);
  }

  // ---------------- receber do favorito ----------------
  function lerSenhaDoEndereco() {
    var h = (location.hash || '').replace(/^#/, '');
    if (/^[A-Za-z0-9_-]{8,}$/.test(h)) {
      senha = h;
      history.replaceState(null, '', location.pathname + location.search);
      return true;
    }
    return false;
  }
  function pararEspera() { clearTimeout(temporizador); temporizador = null; }
  function esperarFavorito() {
    pararEspera();
    telaEspera('Recebendo a planilha do SharePoint…', 'Deixe a janela da planilha aberta enquanto o painel recebe o arquivo.', false, true);
    temporizador = setTimeout(function () {
      telaEspera('A planilha não chegou do SharePoint.', 'Em vez disso, baixe a planilha (Arquivo → Criar uma cópia → Baixar uma cópia) e escolha o arquivo aqui.', true, false);
    }, ESPERA_MS);
  }
  var MOTIVOS = {
    'sem-planilha': 'O favorito não achou a planilha nesta página. Abra a planilha no Excel do SharePoint e clique no favorito de novo, ou escolha o arquivo .xlsx baixado.',
    'nao-baixou': 'O favorito não conseguiu baixar a planilha com o seu login. Baixe a planilha (Arquivo → Criar uma cópia → Baixar uma cópia) e escolha o arquivo aqui.'
  };
  window.addEventListener('message', function (ev) {
    if (!ORIGEM_SHAREPOINT.test(ev.origin)) return;
    var d = ev.data;
    if (!d || typeof d !== 'object' || !senha || d.senha !== senha || typeof d.id !== 'string') return;
    try { if (ev.source) ev.source.postMessage({ tipo: 'recebido', id: d.id }, ev.origin); } catch (e) { /* janela da planilha fechada */ }
    if (jaRecebidos[d.id]) return;
    jaRecebidos[d.id] = true;
    pararEspera();
    if (d.tipo === 'planilha' && d.dados instanceof ArrayBuffer) {
      telaEspera('Lendo a planilha…', '', false, true);
      carregar(d.dados, { origem: 'SharePoint (favorito)', nome: typeof d.nome === 'string' ? d.nome : '' }).catch(erroCarregar);
    } else if (d.tipo === 'erro') {
      telaEspera('Não foi possível pegar a planilha pelo favorito.', MOTIVOS[d.motivo] || MOTIVOS['nao-baixou'], true, false);
    }
  });
  window.addEventListener('hashchange', function () {
    if (lerSenhaDoEndereco()) esperarFavorito();
  });

  // ---------------- eventos da tela ----------------
  function ligarEventos() {
    ['arquivo-topo', 'arquivo-espera'].forEach(function (id) { $(id).addEventListener('change', aoEscolherArquivo); });
    $('usar-ultima').addEventListener('click', abrirUltima);
    var t;
    $('f-busca').addEventListener('input', function () {
      clearTimeout(t);
      t = setTimeout(function () { busca = $('f-busca').value.trim(); limiteTabela = 50; atualizar(); }, 250);
    });
    document.querySelectorAll('.medida button').forEach(function (b) {
      b.addEventListener('click', function () {
        medida = b.getAttribute('data-medida');
        document.querySelectorAll('.medida button').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
        atualizar();
      });
    });
    $('medida-tempo').addEventListener('change', function () { medidaTempo = $('medida-tempo').value; desenharTempos(); });
    $('separar-emendas').addEventListener('change', function () { separarEmendas = $('separar-emendas').checked; atualizar(); });
    $('mostrar-mais').addEventListener('click', function () { limiteTabela += 50; desenharTabela(filtrar()); });
    $('exportar').addEventListener('click', exportarCsv);
    $('detalhe-fechar').addEventListener('click', function () { $('detalhe').close(); });
    $('detalhe').addEventListener('click', function (e) { if (e.target === $('detalhe')) $('detalhe').close(); });
    document.addEventListener('click', function (e) {
      var c = e.target.closest('[data-copiar]');
      if (c) { e.stopPropagation(); copiar(c.getAttribute('data-copiar')); return; }
      var tr = e.target.closest('tr[data-i], li[data-i]');
      if (tr) { abrirDetalhe(registros[+tr.getAttribute('data-i')]); return; }
      var rr = e.target.closest('tr[data-r]');
      if (rr) alternar('responsavel', rr.getAttribute('data-r'));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.matches && e.target.matches('tr[data-i], li[data-i]')) abrirDetalhe(registros[+e.target.getAttribute('data-i')]);
    });
    var rt;
    window.addEventListener('resize', function () {
      clearTimeout(rt);
      rt = setTimeout(function () { Object.keys(graficos).forEach(function (k) { graficos[k].resize(); }); }, 150);
    });
  }

  // ---------------- início ----------------
  ligarEventos();
  var veioDoFavorito = lerSenhaDoEndereco();
  if (veioDoFavorito) esperarFavorito();
  lerUltima().then(function (u) {
    ultimaGuardada = u;
    if (veioDoFavorito) return;
    if (u) abrirUltima();
    else telaEspera('Nenhuma planilha carregada ainda.', 'Abra a planilha “CONTROLE DE PROCESSOS - DOAÇÕES SENASP” no Excel do SharePoint e clique no favorito do painel. Ou escolha aqui o arquivo .xlsx baixado.', true, false);
  });

  // usado pelos testes automáticos
  window.__painel = { registros: function () { return registros; }, filtros: function () { return filtros; }, filtrados: function () { return filtradosAtual; } };
})();
