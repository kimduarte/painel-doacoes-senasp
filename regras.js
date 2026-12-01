/* Regras de leitura e classificação da planilha de doações (sem dados reais aqui). */
(function (raiz) {
  'use strict';

  // ---------- utilidades de texto ----------
  function limpar(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[   ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function chave(s) { // maiúsculas, sem acento, espaços simples
    return limpar(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  }

  // ---------- UF ----------
  var ESTADOS = {
    AC: 'ACRE', AL: 'ALAGOAS', AP: 'AMAPA', AM: 'AMAZONAS', BA: 'BAHIA', CE: 'CEARA',
    DF: 'DISTRITO FEDERAL', ES: 'ESPIRITO SANTO', GO: 'GOIAS', MA: 'MARANHAO', MT: 'MATO GROSSO',
    MS: 'MATO GROSSO DO SUL', MG: 'MINAS GERAIS', PA: 'PARA', PB: 'PARAIBA', PR: 'PARANA',
    PE: 'PERNAMBUCO', PI: 'PIAUI', RJ: 'RIO DE JANEIRO', RN: 'RIO GRANDE DO NORTE',
    RS: 'RIO GRANDE DO SUL', RO: 'RONDONIA', RR: 'RORAIMA', SC: 'SANTA CATARINA', SP: 'SAO PAULO',
    SE: 'SERGIPE', TO: 'TOCANTINS'
  };
  var NOME_PARA_UF = {};
  Object.keys(ESTADOS).forEach(function (uf) { NOME_PARA_UF[ESTADOS[uf]] = uf; });
  // capitais e cidades conhecidas que às vezes vêm sem UF
  var CIDADE_PARA_UF = {
    'RIO BRANCO': 'AC', 'MACEIO': 'AL', 'MACAPA': 'AP', 'MANAUS': 'AM', 'SALVADOR': 'BA',
    'FORTALEZA': 'CE', 'BRASILIA': 'DF', 'VITORIA': 'ES', 'GOIANIA': 'GO', 'SAO LUIS': 'MA',
    'CUIABA': 'MT', 'CAMPO GRANDE': 'MS', 'BELO HORIZONTE': 'MG', 'BELEM': 'PA',
    'JOAO PESSOA': 'PB', 'CURITIBA': 'PR', 'RECIFE': 'PE', 'TERESINA': 'PI',
    'NATAL': 'RN', 'PORTO ALEGRE': 'RS', 'PORTO VELHO': 'RO', 'BOA VISTA': 'RR',
    'FLORIANOPOLIS': 'SC', 'ARACAJU': 'SE', 'PALMAS': 'TO',
    'SAO CAETANO DO SUL': 'SP'
  };
  // grafias erradas de cidades já vistas
  var CIDADE_ALIAS = { 'IATATIAIA': 'ITATIAIA', 'SANTA LUIZA': 'SANTA LUZIA', 'SAO VICENTE FERRER': 'SAO VICENTE FERRER' };
  var ORGAOS_FEDERAIS_LOCAL = ['PRESIDENCIA', 'CENSIPAM', 'DFNSP', 'IBAMA', 'POLICIA FEDERAL', 'PRF'];

  function nomeCidade(txt) { // "SAO JOSE DOS PINHAIS" -> "São José dos Pinhais" (mantém grafia original limpa)
    return limpar(txt);
  }

  /** Lê a coluna CIDADE/UF. Devolve {uf, cidade, chaveCidade, obs}. uf null = não identificada. */
  function lerLocal(bruto) {
    var original = limpar(bruto);
    var k = chave(bruto);
    if (!k) return { uf: null, cidade: null, obs: 'sem local' };
    // separa por "/" ou " - " ou "-" no fim
    var partes = k.split(/\s*\/+\s*|\s+-\s+|-(?=[A-Z]{2}$)/).filter(Boolean);
    var partesOrig = original.split(/\s*\/+\s*|\s+-\s+|-(?=[A-Za-z]{2}$)/).filter(Boolean);
    var ultimo = partes[partes.length - 1];
    if (partes.length >= 2 && ESTADOS[ultimo]) {
      var c = partes.slice(0, -1).join(' ');
      if (NOME_PARA_UF[c] === ultimo) return { uf: ultimo, cidade: null };
      if (/DEPARTAMENTO|POLICIA|DETRAN/.test(c)) return { uf: ultimo, cidade: null };
      c = CIDADE_ALIAS[c] || c;
      return { uf: ultimo, cidade: partesOrig.slice(0, -1).join(' '), chaveCidade: c };
    }
    // "Estado/PM", "Estado/BM" ...
    if (NOME_PARA_UF[partes[0]]) return { uf: NOME_PARA_UF[partes[0]], cidade: null };
    if (CIDADE_PARA_UF[partes[0]]) return { uf: CIDADE_PARA_UF[partes[0]], cidade: partesOrig[0], chaveCidade: partes[0] };
    for (var i = 0; i < ORGAOS_FEDERAIS_LOCAL.length; i++) {
      if (k.indexOf(ORGAOS_FEDERAIS_LOCAL[i]) >= 0) return { uf: null, cidade: null, federal: true };
    }
    return { uf: null, cidade: partesOrig[0], chaveCidade: partes[0], obs: 'UF não identificada' };
  }

  // ---------- Instituição ----------
  // cada regra: [nome canônico, esfera, teste sobre um pedaço já em chave()]
  var INST = [
    ['Polícia Militar', 'Estadual', /^(PM|MILITAR|POLI?I?CIA MILITAR|BRIGADA MILITAR|BATALHAO.*|COMPANHIA DE OPERACOES DE DIVISA)$/],
    ['Polícia Civil', 'Estadual', /^(PC|CIVIL|POLICIA CIVIL|POLICIA JUDICIARIA.*)$/],
    ['Corpo de Bombeiros Militar', 'Estadual', /^(CBM|BM|BOMBEIROS? MILITAR(ES)?)$/],
    ['Perícia / Polícia Científica', 'Estadual', /^(PERICIA.*|POLICIA (CIENTIFICA|TECNICA).*)$/],
    ['Polícia Penal', 'Estadual', /^(PP|DEPEN|POLICIA PENAL|PENAL)$/],
    ['Secretaria de Segurança e órgãos integrados', 'Estadual',
      /^(SECRETARIA DE SEGURANCA.*|SSP.*|FEISP.*|FORCA ESTADUAL.*|.*INTELIGENCIA.*|.*OPERACOES AEREAS|UNIDADE AEREA|GRUPAMENTO AEREO|.*POL\.? AEREO|DOF|GGIF|GRAESP|CISP)$/],
    ['Detran', 'Estadual', /^DETRAN$/],
    ['Guarda Municipal', 'Municipal', /^GUARDA MUNICIPAL$/],
    ['Secretaria / órgão municipal', 'Municipal', /^(SECRETARIA MUNICIPAL|PREFEITURA.*|DEFESA CIVIL)$/],
    ['Polícia Federal', 'Federal', /^(PF|POLICIA FEDERAL)$/],
    ['Polícia Rodoviária Federal', 'Federal', /^(PRF|POLICIA RODOVIARIA FEDERAL)$/],
    ['Outros órgãos federais', 'Federal', /^(IBAMA|CENSIPAM|DFNSP|SECRETARIA-GERAL DA PRESIDENCIA)$/]
  ];

  function casarPedaco(p, local) {
    if (!p) return null;
    if (p === 'SECRETARIA') { // decide pelo local: cidade -> municipal; estado -> estadual
      return local && local.cidade ? ['Secretaria / órgão municipal', 'Municipal'] : ['Secretaria de Segurança e órgãos integrados', 'Estadual'];
    }
    for (var i = 0; i < INST.length; i++) if (INST[i][2].test(p)) return [INST[i][0], INST[i][1]];
    return null;
  }

  /** Lê a coluna sem título (instituição). Devolve {nome, esfera, membros[], original}. */
  function lerInstituicao(bruto, local) {
    var k = chave(bruto).replace(/\s*\(.*?\)\s*/g, ' ').trim();
    if (!k) return { nome: 'Sem instituição', esfera: 'Não informada', membros: [], original: '' };
    var inteiro = /[\/,;]|\sE\s|\s-\s/.test(k) ? null : casarPedaco(k, local);
    var membros = [];
    if (inteiro) membros.push(inteiro);
    else {
      var pedacos = k.split(/\s*[\/,;]\s*|\s+E\s+|\s+-\s+/).filter(Boolean);
      var desconhecido = false;
      pedacos.forEach(function (p) {
        var m = casarPedaco(p, local);
        if (m) { if (!membros.some(function (x) { return x[0] === m[0]; })) membros.push(m); }
        else desconhecido = true;
      });
      if (!membros.length || (desconhecido && membros.length < 2)) {
        // "SECRETARIA DE SEGURANCA/PM" etc. caem aqui se algo não casar
        if (!membros.length) return { nome: 'Outra: ' + limpar(bruto), esfera: 'Não classificada', membros: [], original: limpar(bruto), naoReconhecida: true };
      }
    }
    if (membros.length === 1) return { nome: membros[0][0], esfera: membros[0][1], membros: [membros[0][0]], original: limpar(bruto) };
    var esferas = membros.map(function (m) { return m[1]; }).filter(function (e, i, a) { return a.indexOf(e) === i; });
    return { nome: 'Várias instituições', esfera: esferas.length === 1 ? esferas[0] : esferas.join(' + '), membros: membros.map(function (m) { return m[0]; }), original: limpar(bruto) };
  }

  // ---------- Categorias de equipamento ----------
  // ordem importa só para "exclusões"; uma descrição pode cair em várias.
  var CATEGORIAS = [
    ['Veículos', /\b(CAMINHONETES?|CAMIONETES?|CAMIONETAS?|CAMIONTE|SUV'?S?|SEDAN|FURGAO|MOTOCICLETAS?|MICRO-?ONIBUS|CAMINHAO|CARRETAS?|VEICULOS?|AUTOMOTORE?S?|AUTOMORES|PICK-?UP|S10|RANGER|L200|TRAILBLAZER|AIRCROSS|ABTF?S?)\b/,
      /RASTREADOR|(KIT|PARA) PICK-?UP|COM CARRETA/],
    ['Embarcações', /\b(LANCHAS?|MOTO AQUATICA|BOTE)\b/],
    ['Drones e aeronaves', /\b(DRONES?|AEROSTATO|ANTIDRONE)\b/],
    ['Informática e audiovisual', /\b(DESKTOPS?|NOTE?BOOKS?|MONITOR(ES)?|WORKSTATION|NOBREAKS?|STORAGE|ARMAZENAMENTO|SWITCH|VIDEO ?WALL|TELEVISOR|MICROCOMPUTADOR(ES)?|COMPUTADORES DE MESA|INFORMATICA|TIC|CAIXAS? ACUSTICAS?|RACK|CAMERA FILMADORA)\b/,
      /COMPUTADORES DE MERGULHO/],
    ['Armamento e munições', /\b(PISTOLAS?|FUZIL|MUNICOES?|MUNICAO|GRANADAS?|INCAPACITACAO NEUROMUSCULAR|ARMAS?|ARMAMENTOS?|TASER|IMPO|LANCADORES|ESPARGIDORES|PRODUTOS CONTROLADOS|PCE|CDC|CONTROLE DE DISTURBIOS|PORTA CARTUCHOS)\b/,
      /FUZIL JAMMER ANTIDRONE/],
    ['Proteção balística e EPI', /\b(COLETES? BALISTICOS?|COLETES|CAPACETES?|ESCUDOS?|BALISTIC[AO]S?|EPI|ANTITUMULTO|PROTETOR DE JOELHO|MASCARAS? CONTRA GASES|EQUIP\.? DE PROTECAO)\b/,
      /COLETES (TIPO JAQUETA|EQUILIBRADORES)|CAPACETES DE COMBATE|PROTECAO BALISTICA PARCIAL|COM PROTECAO BALISTICA|C\/PROTECAO|PROTECAO BALISTICA$/],
    ['Uniformes e fardamento', /\b(UNIFORMES?|FARDAS?|FARDAMENTOS?|CAPAS DE CHUVA|MACACOES|B[L]?OTAS)\b/],
    ['Combate a incêndio', /\b(BOMBAS? COSTA(L|IS)|SOPRADOR(ES)?|ABAFADORES|COMBATE A INCEN[CD]IO|COMB A INCENDIO|CONJUNTO DE CI|KIT (ACOPLAVEL|PICK-?UP)|CAPACETES DE COMBATE|MOCHILAS COSTAIS)\b/],
    ['Rastreadores', /\bRASTREADOR(ES)?\b/],
    ['Comunicação', /\b(RADIOS?|CELULAR|SMARTPHONE|TRANSCEPTOR(ES)?)\b/],
    ['Mergulho, resgate e salvamento', /\b(MERGULHO|CILINDROS? DE AR|REGULADORES|MASCARA FULL FACE|COLETES (TIPO JAQUETA|EQUILIBRADORES)|SALVAMENTO|RESGATE|FLUTUADORES)\b/,
      /AUTO SALVAMENTO/],
    ['Atividade física', /\b(ATIVIDADE FISICA|ANILHAS?|DUMBBELL?|ESTEIRAS?|ERGOMETRICAS?|ERGOMETRICA|COLCHONETES|CANELEIRA|PRESILHA PARA BARRA)\b/],
    ['Mobiliário', /\b(CADEIRAS?|SOFAS?|ESTACAO DE TRABALHO|BENS MOVEIS)\b/],
    ['Perícia, saúde e laboratório', /\b(APH|PRE-HOSPITALAR|MESAS? GINECOLOGICA|NECROPSIA|LOCAL DE CRIME|CENTRIFUGA|PIPETAS|LABORATORIO|FREE?ZER|TORNIQUETES)\b/],
    ['Equipamentos táticos e operacionais', /\b(BRECHAS|ARROMBAMENTO|ALGEMAS?|BASTO(ES|ES PERSEGUIDORES)|BASTAO|CINTOS? DE GUARNICAO|APETRECHOS TATICOS|EQUIP\.? TATICOS|OPERACIONAIS|BINOCULOS?|BUSSOLAS|GPS|BARRACAS?|RACAO OPERACIONAL|CINOTECNICOS|LANTERNAS|TORRE DE ILUMINACAO|CAMERA TERMOGRAFICA|MOCHILAS)\b/,
      /FARDAS OPERACIONAIS/]
  ];

  /** Classifica a descrição dos bens. Devolve lista de categorias (nunca vazia). */
  function classificar(descricao) {
    var k = chave(descricao);
    if (!k) return ['Sem descrição'];
    var cats = [];
    CATEGORIAS.forEach(function (c) {
      if (c[1].test(k) && !(c[2] && c[2].test(k) && !casaFora(c, k))) cats.push(c[0]);
    });
    return cats.length ? cats : ['Outros'];
  }
  // exclusão só vale se, retirando o trecho excluído, a regra não casar de novo
  function casaFora(c, k) {
    var semExcluido = k.replace(new RegExp(c[2].source, 'g'), ' ');
    return c[1].test(semExcluido);
  }

  // ---------- Andamento / fase ----------
  function lerAndamento(bruto) {
    var k = chave(bruto);
    if (!k) return { tipo: 'vazio' };
    if (/CANCELAD|SUBSTITU|EXCLUID|UNIFICADO|DEVOLVIDO/.test(k)) return { tipo: 'cancelado' };
    if (/PUBLICAD|EMAIL ENVIADO|E-MAIL ENVIADO/.test(k)) return { tipo: 'concluido' };
    if (/ANDAMENTO/.test(k)) return { tipo: 'andamento' };
    return { tipo: 'outro' };
  }

  /** Fase: 'aguardando' | 'tratamento' | 'concluido' | 'cancelado' */
  function fase(recebido, inicio, andamentoBruto) {
    var a = lerAndamento(andamentoBruto).tipo;
    if (a === 'cancelado') return 'cancelado';
    if (a === 'concluido') return 'concluido';
    if (!inicio) return 'aguardando';
    return 'tratamento';
  }

  // ---------- números ----------
  function lerQuantidade(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') {
      if (Number.isInteger(v)) return v;
      return Math.round(v * 1000); // "1.852" digitado vira 1,852 no Excel: é milhar
    }
    var s = limpar(v).replace(/\./g, '').replace(',', '.');
    if (!s) return null;
    var n = Number(s);
    return isFinite(n) ? Math.round(n) : null;
  }
  function lerValor(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return v;
    var s = limpar(v).replace(/R\$\s*/i, '').replace(/\./g, '').replace(',', '.');
    var n = Number(s);
    return s && isFinite(n) ? n : null;
  }
  function lerResponsavel(v) {
    var s = limpar(v).toUpperCase();
    if (!s) return 'Sem responsável';
    if (s.length < 3) return 'Não identificado (“' + limpar(v) + '”)';
    return s;
  }
  function tipoInstrumento(td) {
    var k = chave(td);
    if (/CESSAO/.test(k)) return 'Cessão de uso';
    if (/^TR\b/.test(k)) return 'Termo de transferência';
    return 'Termo de doação';
  }

  // ---------- dias ----------
  function diasCorridos(a, b) { return Math.round((b - a) / 86400000); }
  function diasUteis(a, b) { // igual ao DIATRABALHOTOTAL/NETWORKDAYS do Excel (conta início e fim, sem feriados)
    if (!a || !b) return null;
    var sinal = 1; if (b < a) { var t = a; a = b; b = t; sinal = -1; }
    var n = 0, d = new Date(a.getTime());
    while (d <= b) { var w = d.getUTCDay(); if (w !== 0 && w !== 6) n++; d.setUTCDate(d.getUTCDate() + 1); }
    return sinal * n;
  }
  function faixa(d) {
    if (d === null || d === undefined) return null;
    if (d <= 7) return 'até 7 dias';
    if (d <= 15) return '8 a 15 dias';
    if (d <= 30) return '16 a 30 dias';
    if (d <= 60) return '31 a 60 dias';
    return 'mais de 60 dias';
  }

  // ---------- Programa / emenda (coluna K) ----------
  /** Devolve {grupo, detalhe, emenda}. grupo junta todas as emendas; detalhe separa cada emenda pelo número. */
  function lerPrograma(bruto) {
    var original = limpar(bruto).replace(/[“”]/g, '"');
    var k = chave(bruto);
    if (!k) return { grupo: 'Sem programa', detalhe: 'Sem programa', emenda: false };
    if (/\bEMENDAS?\b/.test(k)) {
      var m = k.match(/(\d[\d.]{5,}\d)/);
      var num = m ? m[1].replace(/\./g, '') : null;
      return { grupo: 'Emendas parlamentares', detalhe: num ? 'Emenda nº ' + num : 'Emenda (sem número)', emenda: true };
    }
    var nome;
    if (/MANEJO (INTEGRADO )?DO FOGO/.test(k)) nome = 'Projeto Manejo Integrado do Fogo';
    else if (/QUALIFICACAO (DE|DO) USO DA FORCA/.test(k)) nome = 'Projeto de Qualificação do Uso da Força';
    else if (/PRONASCI/.test(k)) nome = 'Pronasci';
    else nome = original.toUpperCase();
    return { grupo: nome, detalhe: nome, emenda: false };
  }

  // ---------- datas ----------
  /** Converte valor da planilha em data (meia-noite UTC). Aceita número de série do Excel, Date ou texto dd/mm/aaaa. */
  function lerData(v, data1904) {
    if (v === null || v === undefined || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate()));
    if (typeof v === 'number') {
      if (!(v > 0) || v > 2958465) return null;
      var serie = Math.floor(v) + (data1904 ? 1462 : 0);
      return new Date(Math.round((serie - 25569) * 86400000));
    }
    var s = limpar(v);
    var m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})$/);
    if (m) {
      var d = +m[1], mes = +m[2], a = +m[3];
      if (a < 100) a += 2000;
      if (mes > 12 && d <= 12) { var t = d; d = mes; mes = t; }
      var r = new Date(Date.UTC(a, mes - 1, d));
      return r.getUTCMonth() === mes - 1 ? r : null;
    }
    m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return null;
  }
  /** Data de hoje no horário de Brasília, como meia-noite UTC (mesma convenção das datas da planilha). */
  function hojeBrasilia(agora) {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(agora || new Date()).split('-');
    return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
  }
  function quantidadeCorrigida(v) { return typeof v === 'number' && !Number.isInteger(v); }

  var api = {
    lerPrograma: lerPrograma, lerData: lerData, hojeBrasilia: hojeBrasilia, quantidadeCorrigida: quantidadeCorrigida,
    limpar: limpar, chave: chave, lerLocal: lerLocal, lerInstituicao: lerInstituicao,
    classificar: classificar, lerAndamento: lerAndamento, fase: fase, lerQuantidade: lerQuantidade,
    lerValor: lerValor, lerResponsavel: lerResponsavel, tipoInstrumento: tipoInstrumento,
    diasCorridos: diasCorridos, diasUteis: diasUteis, faixa: faixa, ESTADOS: ESTADOS,
    CATEGORIAS: CATEGORIAS.map(function (c) { return c[0]; })
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.Regras = api;
})(this);
