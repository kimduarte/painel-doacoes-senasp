#!/usr/bin/env node
/* Teste de ponta a ponta com um "SharePoint de mentira" e uma planilha INVENTADA.
   Uso: node testes/ponta-a-ponta.js <planilha-inventada.xlsx> <esperado.json> <pasta-de-saida>
   - sobe um servidor HTTPS local que finge ser teste-my.sharepoint.com (Doc.aspx, download.aspx, GetFileById)
   - sobe um servidor local com o painel
   - roda o código do favorito na página "da planilha" e confere o painel no navegador (Playwright) */
'use strict';
var fs = require('fs');
var path = require('path');
var http = require('http');
var https = require('https');
var childProcess = require('child_process');
var assert = require('assert');
var { chromium } = require('playwright');
var favorito = require('../favorito/gerar-favorito.js');

var XLSX = process.argv[2], ESPERADO = JSON.parse(fs.readFileSync(process.argv[3], 'utf8')), SAIDA = process.argv[4];
fs.mkdirSync(SAIDA, { recursive: true });
var RAIZ = path.join(__dirname, '..');
var GUID = '1a2b3c4d-0000-4000-8000-123456789abc';
var HOST = 'teste-my.sharepoint.com';
var PORTA_PAINEL = 8123;
var PAINEL = 'http://127.0.0.1:' + PORTA_PAINEL + '/';
var bytesPlanilha = fs.readFileSync(XLSX);

// ---------- certificado de teste ----------
var cert = path.join(SAIDA, 'cert.pem'), chave = path.join(SAIDA, 'chave.pem');
childProcess.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', chave, '-out', cert, '-days', '1',
  '-subj', '/CN=' + HOST, '-addext', 'subjectAltName=DNS:' + HOST], { stdio: 'ignore' });

// ---------- SharePoint de mentira ----------
var modo = { download: 'ok', api: 'ok' };
var pedidos = [];
var sp = https.createServer({ key: fs.readFileSync(chave), cert: fs.readFileSync(cert) }, function (req, res) {
  var u = new URL(req.url, 'https://' + HOST);
  var caminho = decodeURIComponent(u.pathname);
  var logado = /FedAuth=sessao-de-teste/.test(req.headers.cookie || '');
  pedidos.push({ caminho: caminho, busca: u.search, logado: logado });
  if (/\/_layouts\/15\/doc2?\.aspx$/i.test(caminho)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': 'FedAuth=sessao-de-teste; Path=/; Secure; HttpOnly; SameSite=None' });
    return res.end('<!doctype html><title>Excel de mentira</title><h1>Planilha (SharePoint de mentira)</h1>');
  }
  if (/\/_layouts\/15\/download\.aspx$/i.test(caminho)) {
    if (modo.download !== 'ok' || !logado || u.searchParams.get('UniqueId') !== GUID) { res.writeHead(modo.download === 'ok' ? 403 : 500); return res.end('erro'); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(bytesPlanilha);
  }
  if (caminho.indexOf("/_api/web/GetFileById('" + GUID + "')/$value") >= 0) {
    if (modo.api !== 'ok' || !logado) { res.writeHead(404); return res.end('nao'); }
    if (modo.api === 'html') { res.writeHead(200); return res.end('<html>login</html>'); }
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' }); return res.end(bytesPlanilha);
  }
  res.writeHead(404); res.end('nao encontrado');
});

// ---------- servidor do painel (arquivos estáticos) ----------
var TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
var painel = http.createServer(function (req, res) {
  var p = decodeURIComponent(new URL(req.url, PAINEL).pathname);
  if (p === '/') p = '/index.html';
  var arq = path.normalize(path.join(RAIZ, p));
  if (arq.indexOf(RAIZ) !== 0 || /testes|favorito/.test(path.relative(RAIZ, arq)) || !fs.existsSync(arq) || fs.statSync(arq).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TIPOS[path.extname(arq)] || 'application/octet-stream' });
  fs.createReadStream(arq).pipe(res);
});

function ouvir(srv, porta) { return new Promise(function (ok) { srv.listen(porta, '127.0.0.1', ok); }); }
function esperar(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

var codigoFavorito = favorito.gerar(PAINEL);
assert.deepStrictEqual(favorito.conferir(codigoFavorito), [], 'favorito com problema');
// o navegador decodifica %xx antes de rodar o favorito; como não há "%", o código fica igual
var corpoFavorito = decodeURIComponent(codigoFavorito.slice('javascript:'.length));
assert.strictEqual(corpoFavorito, codigoFavorito.slice('javascript:'.length));

var problemas = [];
function vigiar(page, nome) {
  page.on('pageerror', function (e) { problemas.push(nome + ': erro de script: ' + e.message); });
  page.on('console', function (m) { if (m.type() === 'error') problemas.push(nome + ': console: ' + m.text()); });
}

async function principal() {
  await ouvir(sp, 443);
  await ouvir(painel, PORTA_PAINEL);
  var navegador = await chromium.launch({ args: ['--host-resolver-rules=MAP ' + HOST + ' 127.0.0.1', '--ignore-certificate-errors', '--no-proxy-server'] });
  var contexto = await navegador.newContext({
    ignoreHTTPSErrors: true, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 2, locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo', acceptDownloads: true
  });
  await contexto.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: PAINEL.slice(0, -1) });
  await contexto.clock.setFixedTime(new Date(ESPERADO.hoje + 'T14:30:00-03:00'));
  await contexto.addInitScript(function () {
    document.addEventListener('securitypolicyviolation', function (e) { console.error('CSP bloqueou: ' + e.violatedDirective + ' ' + e.blockedURI); });
  });
  var ok = function (t) { console.log('  ✔ ' + t); };

  // ===== 1. fluxo normal: endereço doc2.aspx com prefixo /:x:/r =====
  console.log('1. Favorito na planilha (doc2.aspx, download.aspx)');
  var sharepoint = await contexto.newPage(); vigiar(sharepoint, 'sharepoint');
  sharepoint.on('dialog', function (d) { problemas.push('alerta na planilha: ' + d.message()); console.log('    (alerta: ' + d.message() + ')'); d.dismiss(); });
  await sharepoint.goto('https://' + HOST + '/:x:/r/personal/fulano_teste/_layouts/15/doc2.aspx?sourcedoc=%7B' + GUID + '%7D&action=view&file=CONTROLE%20INVENTADO.xlsx&activeCell=%27Controle%20de%20Processos%202026%27!A97');
  var popupP = contexto.waitForEvent('page');
  await sharepoint.evaluate(corpoFavorito);
  var p = await popupP; vigiar(p, 'painel');
  await p.waitForSelector('#tela-painel:not([hidden])', { timeout: 20000 });
  var dl = pedidos.filter(function (x) { return /download\.aspx/i.test(x.caminho); });
  assert.strictEqual(dl.length, 1); assert.strictEqual(dl[0].caminho, '/personal/fulano_teste/_layouts/15/download.aspx'); assert.ok(dl[0].logado, 'download sem o login (cookie)');
  ok('baixou de /personal/fulano_teste/_layouts/15/download.aspx com o login (cookie)');
  assert.strictEqual(new URL(p.url()).hash, '', 'senha deveria sair do endereço');
  ok('a senha do "#" foi retirada do endereço do painel');
  var resumo = await p.evaluate(function () {
    var rs = window.__painel.registros();
    var f = {}; rs.forEach(function (r) { f[r.fase] = (f[r.fase] || 0) + 1; });
    var ativos = rs.filter(function (r) { return r.fase !== 'cancelado'; });
    var resp = {}; rs.forEach(function (r) { resp[r.responsavel] = (resp[r.responsavel] || 0) + 1; });
    return {
      n: rs.length, fases: f, valor: Math.round(ativos.reduce(function (a, r) { return a + (r.valor || 0); }, 0) * 100) / 100,
      itens: ativos.reduce(function (a, r) { return a + (r.quantidade || 0); }, 0), resp: resp,
      antiga: rs.some(function (r) { return r.descricao === 'NÃO DEVE APARECER'; }),
      origem: document.getElementById('origem').textContent, cartoes: document.getElementById('cartoes').innerText
    };
  });
  assert.strictEqual(resumo.n, ESPERADO.linhas); ok(resumo.n + ' linhas lidas (as linhas vazias do fim foram ignoradas)');
  assert.ok(!resumo.antiga); ok('leu só a aba "Controle de Processos 2026"');
  assert.deepStrictEqual(resumo.fases, ESPERADO.fases); ok('fases: ' + JSON.stringify(resumo.fases));
  assert.strictEqual(resumo.valor, ESPERADO.valor); ok('valor total sem cancelados confere: ' + resumo.valor);
  assert.strictEqual(resumo.itens, ESPERADO.itens); ok('itens conferem (inclui "2.500" em texto e 1,852 corrigido): ' + resumo.itens);
  var espResp = {}; Object.keys(ESPERADO.responsaveis).forEach(function (k) { espResp[k === 'Q' ? 'Não identificado (“Q”)' : k] = ESPERADO.responsaveis[k]; });
  assert.deepStrictEqual(resumo.resp, espResp); ok('responsáveis com grafias juntadas: ' + Object.keys(resumo.resp).join(', '));
  assert.ok(/Planilha lida em 01\/12\/2026 às 14:30/.test(resumo.origem), resumo.origem); ok('mostra data e hora da leitura em Brasília');
  assert.ok(resumo.cartoes.indexOf(String(ESPERADO.fases.tratamento)) >= 0);
  await esperar(500);
  await p.screenshot({ path: path.join(SAIDA, '1-visao-geral.png') });
  await p.locator('.grade').screenshot({ path: path.join(SAIDA, '2-graficos.png') });
  await p.locator('.tabela-bloco').scrollIntoViewIfNeeded();
  await p.evaluate(function () { window.scrollTo(0, document.querySelector('.tabela-bloco').getBoundingClientRect().top + window.scrollY - 10); });
  await p.screenshot({ path: path.join(SAIDA, '3-tabela.png') });
  await p.evaluate(function () { window.scrollTo(0, 0); });

  // ===== interação: cartão, gráfico, chips, tabela, detalhe, copiar, CSV =====
  console.log('2. Filtros cruzados, tabela, detalhe e CSV');
  await p.click('[data-cartao="tratamento"]');
  var n = await p.evaluate(function () { return window.__painel.filtrados().length; });
  assert.strictEqual(n, ESPERADO.fases.tratamento); ok('clicar no cartão "Em tratamento" filtra o painel (' + n + ')');
  // clicar numa barra do gráfico de tipo de equipamento
  var ponto = await p.evaluate(function () {
    var el = document.getElementById('g-categoria');
    var g = echarts.getInstanceByDom(el);
    var opt = g.getOption();
    var nome = opt.yAxis[0].data[0];
    var px = g.convertToPixel({ seriesIndex: 0 }, [opt.series[0].data[0].value / 2, 0]);
    var r = el.getBoundingClientRect();
    return { x: r.left + px[0], y: r.top + px[1] + window.scrollY, nome: nome };
  });
  await p.evaluate(function (y) { window.scrollTo(0, y - 300); }, ponto.y);
  var sy = await p.evaluate(function () { return window.scrollY; });
  await p.mouse.move(ponto.x, ponto.y - sy);
  await esperar(300);
  await p.mouse.click(ponto.x, ponto.y - sy);
  var filtros = await p.evaluate(function () { var f = window.__painel.filtros(); var o = {}; Object.keys(f).forEach(function (k) { o[k] = Array.from(f[k]); }); return o; });
  assert.deepStrictEqual(filtros.categoria, [ponto.nome]); ok('clicar na barra "' + ponto.nome + '" filtra o painel inteiro');
  var chips = await p.innerText('#chips');
  assert.ok(/Fase: Em tratamento/.test(chips) && chips.indexOf('Categoria: ' + ponto.nome) >= 0); ok('filtros aparecem como chips');
  var filtrados = await p.evaluate(function () { return window.__painel.filtrados().map(function (r) { return [r.fase, r.categorias]; }); });
  assert.ok(filtrados.length > 0 && filtrados.every(function (x) { return x[0] === 'tratamento' && x[1].indexOf(ponto.nome) >= 0; }));
  await p.evaluate(function () { window.scrollTo(0, 0); });
  await esperar(400);
  await p.screenshot({ path: path.join(SAIDA, '4-filtrado.png') });
  // busca livre
  await p.fill('#f-busca', 'Cidade Alfa');
  await esperar(600);
  var busca = await p.evaluate(function () { return window.__painel.filtrados().every(function (r) { return /Cidade Alfa/.test(r.localTexto); }); });
  assert.ok(busca); ok('busca livre funciona');
  await p.click('#limpar-tudo');
  assert.strictEqual(await p.evaluate(function () { return window.__painel.filtrados().length; }), ESPERADO.linhas); ok('"Limpar todos os filtros" volta ao total');
  // instituição: PM inclui as combinações
  await p.selectOption('#f-instituicao', 'Polícia Militar');
  var pm = await p.evaluate(function () { return window.__painel.filtrados().map(function (r) { return r.instituicao; }); });
  assert.ok(pm.indexOf('Várias instituições') >= 0 && pm.every(function (x) { return x === 'Polícia Militar' || x === 'Várias instituições'; }));
  ok('filtro "Polícia Militar" inclui as linhas combinadas (PM/PC etc.)');
  await p.click('#limpar-tudo');
  // ordenação
  await p.click('th button[data-ord="valor"]');
  var valores = await p.evaluate(function () { return window.__painel.filtrados().slice(0, 20).map(function (r) { return r.valor === null ? -1 : r.valor; }); });
  assert.ok(valores.every(function (v, i) { return i === 0 || valores[i - 1] >= v; })); ok('ordenação da tabela por valor');
  // copiar
  await p.locator('#tabela tbody .copiar').first().click();
  await p.waitForSelector('#aviso-rapido:not([hidden])');
  var copiado = await p.evaluate(function () { return navigator.clipboard.readText(); });
  assert.ok(/^99999\.\d{6}\/2026-\d{2}$/.test(copiado), copiado); ok('botão "copiar" copia o número do processo (' + copiado + ')');
  // detalhe
  await p.locator('#tabela tbody tr').first().click();
  await p.waitForSelector('#detalhe[open]');
  assert.ok(/linha \d+ da planilha/.test(await p.innerText('#detalhe'))); ok('clicar na linha abre o detalhe');
  await p.screenshot({ path: path.join(SAIDA, '5-detalhe.png') });
  await p.click('#detalhe-fechar');
  // CSV
  await p.selectOption('#f-fase', 'concluido');
  var dlP = p.waitForEvent('download');
  await p.click('#exportar');
  var down = await dlP;
  var csvPath = path.join(SAIDA, 'exportado.csv');
  await down.saveAs(csvPath);
  var csv = fs.readFileSync(csvPath, 'utf8');
  assert.strictEqual(csv.charCodeAt(0), 0xfeff, 'CSV sem BOM');
  var linhasCsv = csv.slice(1).split('\r\n').filter(Boolean);
  assert.strictEqual(linhasCsv.length, ESPERADO.fases.concluido + 1);
  assert.ok(/^Linha da planilha;Ordem;Data de recebimento;/.test(linhasCsv[0]) && /Concluído/.test(linhasCsv[1]) && /Instituição/.test(linhasCsv[0]));
  assert.ok(/;\d+,\d{2};/.test(linhasCsv[1]), 'valor com vírgula decimal');
  ok('CSV exportado: ' + (linhasCsv.length - 1) + ' linhas, com ";" e acentos (UTF-8 com BOM)');
  await p.click('#limpar-tudo');

  // ===== 3. reaproveita a janela e usa o endereço alternativo quando download.aspx falha =====
  console.log('3. Segunda vez: mesma janela; download.aspx falha e usa GetFileById');
  modo.download = 'falha';
  var novas = 0; contexto.on('page', function () { novas++; });
  await sharepoint.goto('https://' + HOST + '/personal/fulano_teste/_layouts/15/Doc.aspx?sourcedoc={' + GUID + '}&file=Outra.xlsx');
  await sharepoint.evaluate(corpoFavorito);
  await p.waitForFunction(function () { return /Outra\.xlsx/.test(document.getElementById('origem').textContent); }, null, { timeout: 20000 });
  assert.strictEqual(novas, 0, 'abriu outra janela em vez de reaproveitar');
  assert.ok(pedidos.some(function (x) { return x.caminho === "/personal/fulano_teste/_api/web/GetFileById('" + GUID + "')/$value" && x.logado; }));
  ok('reaproveitou a mesma janela do painel e baixou pelo GetFileById');

  // ===== 4. os dois falham: painel avisa e oferece escolher o arquivo =====
  console.log('4. Os dois downloads falham');
  modo.api = 'falha';
  var p2P = contexto.waitForEvent('page');
  await p.close(); await esperar(1000);
  await sharepoint.evaluate(corpoFavorito);
  var p2 = await p2P; vigiar(p2, 'painel2');
  // a última planilha já está guardada; o painel espera o favorito, que avisa a falha
  await p2.waitForFunction(function () {
    var t = document.getElementById('faixa-status').textContent + document.getElementById('espera-titulo').textContent;
    return /Não foi possível pegar a planilha pelo favorito/.test(t);
  }, null, { timeout: 10000 });
  ok('o favorito avisou a falha e o painel mostrou a mensagem (sem esperar 15 s)');
  await p2.screenshot({ path: path.join(SAIDA, '6-favorito-falhou.png') });
  await p2.setInputFiles('#arquivo-espera', XLSX);
  await p2.waitForSelector('#tela-painel:not([hidden])');
  assert.ok(/arquivo escolhido no computador/.test(await p2.innerText('#origem'))); ok('escolher o .xlsx manualmente funciona');

  // ===== 5. página sem planilha =====
  console.log('5. Favorito fora da planilha');
  await sharepoint.goto('https://' + HOST + '/personal/fulano_teste/_layouts/15/Doc.aspx');
  await sharepoint.evaluate(corpoFavorito);
  await p2.waitForFunction(function () { return /não achou a planilha/.test(document.getElementById('faixa-status').textContent); }, null, { timeout: 10000 });
  ok('avisa que não achou a planilha na página');

  // ===== 6. abrir o painel direto: usa a última leitura guardada =====
  console.log('6. Abrir o painel sem o SharePoint');
  var p3 = await contexto.newPage(); vigiar(p3, 'painel3');
  await p3.goto(PAINEL);
  await p3.waitForSelector('#tela-painel:not([hidden])');
  var orig3 = await p3.innerText('#origem');
  assert.ok(/última leitura guardada neste navegador/.test(orig3) && /01\/12\/2026 às 14:30/.test(orig3), orig3); ok('reabre a última planilha guardada, com data e hora: ' + orig3.slice(0, 60) + '…');

  // ===== 7. segurança: mensagens de origem errada ou com senha errada são ignoradas =====
  console.log('7. Segurança das mensagens');
  var nova = await contexto.newPage(); vigiar(nova, 'painel4');
  await nova.goto(PAINEL + '#senhaCertaDeTeste123');
  await nova.evaluate(function (b64) {
    var bytes = Uint8Array.from(atob(b64), function (c) { return c.charCodeAt(0); }).buffer;
    window.postMessage({ tipo: 'planilha', id: 'x1', senha: 'senhaCertaDeTeste123', dados: bytes }, '*'); // origem errada (o próprio painel)
  }, bytesPlanilha.toString('base64'));
  var outraP = contexto.waitForEvent('page');
  await sharepoint.evaluate(function (args) {
    var w = window.open(args[0], 'outraJanela');
    setTimeout(function () {
      var bytes = Uint8Array.from(atob(args[1]), function (c) { return c.charCodeAt(0); }).buffer;
      w.postMessage({ tipo: 'planilha', id: 'x2', senha: 'senhaErrada123', dados: bytes }, '*');
    }, 800);
  }, [PAINEL + '#outraSenhaDeTeste', bytesPlanilha.toString('base64')]);
  var outra = await outraP; vigiar(outra, 'painel5');
  await esperar(2000);
  assert.ok(await nova.isVisible('#tela-espera'), 'painel aceitou mensagem de origem errada');
  ok('mensagem vinda de fora do *.sharepoint.com foi ignorada');
  assert.ok(await outra.isVisible('#tela-espera'), 'aceitou senha errada');
  ok('mensagem do SharePoint com senha errada foi ignorada');
  await nova.waitForFunction(function () { return /não chegou do SharePoint/.test(document.getElementById('espera-titulo').textContent); }, null, { timeout: 20000 });
  assert.ok(await nova.isVisible('#usar-ultima')); ok('depois de ~15 s sem resposta, oferece escolher o arquivo ou usar a última leitura');
  await nova.screenshot({ path: path.join(SAIDA, '7-espera-sem-resposta.png') });

  // ===== 8. tela de celular (sem rolagem lateral) =====
  console.log('8. Tela estreita');
  await p3.setViewportSize({ width: 390, height: 844 });
  await esperar(500);
  var largura = await p3.evaluate(function () { return document.documentElement.scrollWidth; });
  await p3.screenshot({ path: path.join(SAIDA, '8-celular.png') });
  assert.ok(largura <= 390, 'rolagem lateral: ' + largura); ok('sem rolagem lateral em tela de 390 px');

  await navegador.close();
  sp.close(); painel.close();
  var reais = problemas.filter(function (x) { return !/Failed to load resource: the server responded with a status of (403|404|500)/.test(x); });
  if (reais.length) { console.error('\nPROBLEMAS NO NAVEGADOR:\n' + reais.join('\n')); process.exit(1); }
  console.log('\nTudo certo. Capturas em ' + SAIDA);
}

principal().catch(function (e) { console.error(e); process.exit(1); });
