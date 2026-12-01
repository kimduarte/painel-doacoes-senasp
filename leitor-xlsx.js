/* Leitor de .xlsx feito só com recursos do navegador (sem enviar nada para lugar nenhum).
   Um .xlsx é um arquivo .zip com arquivos XML dentro. Aqui abrimos o zip, descompactamos
   e lemos só a aba pedida, devolvendo uma tabela (linhas x colunas) com os valores já
   calculados que o Excel guardou. */
(function (raiz) {
  'use strict';

  function u16(v, o) { return v[o] | (v[o + 1] << 8); }
  function u32(v, o) { return (v[o] | (v[o + 1] << 8) | (v[o + 2] << 16) | (v[o + 3] << 24)) >>> 0; }

  /** Lista os arquivos dentro do zip: {nome: {metodo, ini, tam}} */
  function indiceZip(bytes) {
    var v = new Uint8Array(bytes);
    var fim = -1;
    for (var i = v.length - 22; i >= Math.max(0, v.length - 65557); i--) {
      if (v[i] === 0x50 && v[i + 1] === 0x4b && v[i + 2] === 0x05 && v[i + 3] === 0x06) { fim = i; break; }
    }
    if (fim < 0) throw new Error('O arquivo não é um .xlsx válido (zip sem índice).');
    var total = u16(v, fim + 10), pos = u32(v, fim + 16), arquivos = {};
    var dec = new TextDecoder('utf-8');
    for (var n = 0; n < total; n++) {
      if (u32(v, pos) !== 0x02014b50) throw new Error('Índice do .xlsx corrompido.');
      var metodo = u16(v, pos + 10), tamComp = u32(v, pos + 20);
      var lnome = u16(v, pos + 28), lextra = u16(v, pos + 30), lcom = u16(v, pos + 32);
      var local = u32(v, pos + 42);
      var nome = dec.decode(v.subarray(pos + 46, pos + 46 + lnome));
      var ini = local + 30 + u16(v, local + 26) + u16(v, local + 28);
      arquivos[nome.replace(/^\//, '')] = { metodo: metodo, ini: ini, tam: tamComp };
      pos += 46 + lnome + lextra + lcom;
    }
    return { v: v, arquivos: arquivos };
  }

  function lerArquivo(zip, nome) {
    var a = zip.arquivos[nome];
    if (!a) return Promise.resolve(null);
    var dados = zip.v.subarray(a.ini, a.ini + a.tam);
    if (a.metodo === 0) return Promise.resolve(new TextDecoder('utf-8').decode(dados));
    if (a.metodo !== 8) return Promise.reject(new Error('Compactação não suportada no .xlsx.'));
    var fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(fluxo).text();
  }

  function xml(texto) {
    var doc = new DOMParser().parseFromString(texto, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML inválido dentro do .xlsx.');
    return doc;
  }
  function tags(no, nome) { return no.getElementsByTagNameNS('*', nome); }
  function filhos(no, nome) {
    var r = [];
    for (var c = no.firstElementChild; c; c = c.nextElementSibling) if (c.localName === nome) r.push(c);
    return r;
  }
  function textoRico(no) { // junta os <t>, ignorando a leitura fonética <rPh>
    var s = '';
    var ts = tags(no, 't');
    for (var i = 0; i < ts.length; i++) {
      var p = ts[i].parentNode;
      if (p && p.localName === 'rPh') continue;
      s += ts[i].textContent;
    }
    return s;
  }
  function colunaDe(ref) {
    var m = /^([A-Z]+)/.exec(ref || '');
    if (!m) return -1;
    var n = 0;
    for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
    return n - 1;
  }

  /** Abre o .xlsx: devolve {abas:[nomes], data1904, lerAba(nome) -> Promise<{linhas:[[...]], numLinha:[...]}>} */
  function abrir(bytes) {
    var zip = indiceZip(bytes);
    return Promise.all([
      lerArquivo(zip, 'xl/workbook.xml'),
      lerArquivo(zip, 'xl/_rels/workbook.xml.rels'),
      lerArquivo(zip, 'xl/sharedStrings.xml')
    ]).then(function (r) {
      if (!r[0] || !r[1]) throw new Error('O arquivo não parece ser uma planilha do Excel.');
      var wb = xml(r[0]), rels = xml(r[1]);
      var alvo = {};
      var rs = tags(rels, 'Relationship');
      for (var i = 0; i < rs.length; i++) alvo[rs[i].getAttribute('Id')] = rs[i].getAttribute('Target');
      var abas = [], caminho = {};
      var ss = tags(wb, 'sheet');
      for (var j = 0; j < ss.length; j++) {
        var nome = ss[j].getAttribute('name');
        var rid = ss[j].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || ss[j].getAttribute('r:id');
        var t = alvo[rid] || '';
        t = t.charAt(0) === '/' ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
        abas.push(nome); caminho[nome] = t;
      }
      var pr = tags(wb, 'workbookPr')[0];
      var data1904 = !!(pr && /^(1|true)$/.test(pr.getAttribute('date1904') || ''));
      var compartilhadas = [];
      if (r[2]) {
        var sis = tags(xml(r[2]), 'si');
        for (var k = 0; k < sis.length; k++) compartilhadas.push(textoRico(sis[k]));
      }
      return {
        abas: abas,
        data1904: data1904,
        lerAba: function (nomeAba) {
          return lerArquivo(zip, caminho[nomeAba]).then(function (txt) {
            if (txt === null) throw new Error('A aba "' + nomeAba + '" não foi encontrada no arquivo.');
            return lerPlanilha(xml(txt), compartilhadas);
          });
        }
      };
    });
  }

  function lerPlanilha(doc, compartilhadas) {
    var linhas = [], numLinha = [];
    var rows = tags(doc, 'row');
    var proxima = 1;
    for (var i = 0; i < rows.length; i++) {
      var rAttr = parseInt(rows[i].getAttribute('r'), 10);
      var nl = isFinite(rAttr) ? rAttr : proxima;
      proxima = nl + 1;
      var linha = [], col = 0, temAlgo = false;
      var cs = filhos(rows[i], 'c');
      for (var j = 0; j < cs.length; j++) {
        var c = cs[j];
        var ci = colunaDe(c.getAttribute('r'));
        if (ci < 0) ci = col;
        col = ci + 1;
        var tipo = c.getAttribute('t') || 'n';
        var vNo = filhos(c, 'v')[0];
        var bruto = vNo ? vNo.textContent : null;
        var valor = null;
        if (tipo === 's') valor = bruto === null ? null : compartilhadas[+bruto];
        else if (tipo === 'inlineStr') { var is = filhos(c, 'is')[0]; valor = is ? textoRico(is) : null; }
        else if (tipo === 'str') valor = bruto;
        else if (tipo === 'b') valor = bruto === null ? null : bruto === '1';
        else if (tipo === 'e') valor = null;
        else if (bruto !== null && bruto !== '') { valor = Number(bruto); if (!isFinite(valor)) valor = bruto; }
        if (valor !== null && valor !== '') temAlgo = true;
        linha[ci] = valor;
      }
      if (temAlgo) { linhas.push(linha); numLinha.push(nl); }
    }
    return { linhas: linhas, numLinha: numLinha };
  }

  /** Confere se os bytes começam com "PK" (assinatura de zip/xlsx). */
  function pareceXlsx(bytes) {
    var v = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
    return v.length >= 2 && v[0] === 0x50 && v[1] === 0x4b;
  }

  raiz.LeitorXlsx = { abrir: abrir, pareceXlsx: pareceXlsx };
})(this);
