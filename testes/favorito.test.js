/* Testes do código do favorito. Rodar: node --test testes/ */
'use strict';
var test = require('node:test');
var assert = require('assert');
var vm = require('vm');
var F = require('../favorito/gerar-favorito.js');

var ENDERECO = 'https://exemplo.github.io/painel-doacoes-senasp/';

test('o favorito não tem aspas duplas, "%", "#" nem quebra de linha e é JavaScript válido', function () {
  var fav = F.gerar(ENDERECO);
  assert.deepStrictEqual(F.conferir(fav), []);
  assert.ok(fav.indexOf('"') < 0 && fav.indexOf('%') < 0 && fav.indexOf('#') < 0);
  assert.doesNotThrow(function () { new vm.Script(fav.slice('javascript:'.length)); });
  // o navegador decodifica %xx antes de rodar: sem "%", o código continua igual
  assert.strictEqual(decodeURIComponent(fav), fav);
});

test('endereços perigosos são recusados', function () {
  ['http://x/painel', "https://x/'/", 'https://x/a b/', 'https://x/%20/', 'https://x/#/'].forEach(function (e) {
    assert.throws(function () { F.gerar(e); }, e);
  });
});

test('o conferidor acha os problemas', function () {
  assert.ok(F.conferir('javascript:alert("oi")').length);
  assert.ok(F.conferir('javascript:alert(1)%20').length);
  assert.ok(F.conferir('javascript:(function(){').length);
});

/** Roda o favorito num "navegador" simulado e devolve o que ele fez. */
function simular(endereco, respostas) {
  var chamadas = [], mensagens = [], abertas = [];
  var janela = { postMessage: function (m, origem) { mensagens.push({ m: m, origem: origem }); } };
  var ouvintes = [];
  var url = new URL(endereco);
  var ctx = {
    location: { search: url.search, hash: url.hash, pathname: url.pathname, origin: url.origin },
    window: {
      open: function (u, nome) { abertas.push([u, nome]); return janela; },
      addEventListener: function (t, f) { ouvintes.push(f); }
    },
    alert: function () {},
    fetch: function (u, op) {
      chamadas.push([u, op && op.credentials]);
      var r = respostas(u);
      return Promise.resolve({ ok: r.ok, status: r.status || 200, arrayBuffer: function () { return Promise.resolve(r.bytes || new ArrayBuffer(0)); } });
    },
    setInterval: function (f) { f(); return 1; }, clearInterval: function () {},
    Uint8Array: Uint8Array, String: String, Math: Math, Date: Date, Error: Error, decodeURIComponent: decodeURIComponent, Promise: Promise
  };
  vm.runInNewContext(F.gerar(ENDERECO).slice('javascript:'.length), ctx);
  return new Promise(function (ok) { setTimeout(function () { ok({ chamadas: chamadas, mensagens: mensagens, abertas: abertas }); }, 50); });
}
var xlsx = new Uint8Array([0x50, 0x4b, 3, 4, 0]).buffer;

test('lê o GUID do sourcedoc, tira o /:x:/r e baixa com o login', async function () {
  var r = await simular('https://exemplo-my.sharepoint.com/:x:/r/personal/fulano/_layouts/15/doc2.aspx?sourcedoc=%7B7f3e9a10-1111-4abc-9def-0123456789ab%7D&action=view',
    function () { return { ok: true, bytes: xlsx }; });
  assert.deepStrictEqual(r.chamadas[0], ['https://exemplo-my.sharepoint.com/personal/fulano/_layouts/15/download.aspx?UniqueId=7f3e9a10-1111-4abc-9def-0123456789ab', 'include']);
  assert.strictEqual(r.abertas[0][1], 'painelDoacoesSenasp');
  assert.ok(r.abertas[0][0].indexOf(ENDERECO + '#') === 0);
  assert.strictEqual(r.mensagens[0].origem, 'https://exemplo.github.io');
  assert.strictEqual(r.mensagens[0].m.tipo, 'planilha');
  assert.strictEqual(r.mensagens[0].m.senha, r.abertas[0][0].split('#')[1]);
});

test('se download.aspx falha, usa GetFileById; se não for xlsx, avisa erro', async function () {
  var r = await simular('https://exemplo-my.sharepoint.com/sites/setor/_layouts/15/Doc.aspx?sourcedoc={7f3e9a10-1111-4abc-9def-0123456789ab}',
    function (u) { return /download/.test(u) ? { ok: false, status: 403 } : { ok: true, bytes: xlsx }; });
  assert.strictEqual(r.chamadas[1][0], "https://exemplo-my.sharepoint.com/sites/setor/_api/web/GetFileById('7f3e9a10-1111-4abc-9def-0123456789ab')/$value");
  assert.strictEqual(r.mensagens[0].m.tipo, 'planilha');
  var r2 = await simular('https://exemplo-my.sharepoint.com/sites/setor/_layouts/15/Doc.aspx?sourcedoc={7f3e9a10-1111-4abc-9def-0123456789ab}',
    function () { return { ok: true, bytes: new TextEncoder().encode('<html>').buffer }; });
  assert.deepStrictEqual([r2.mensagens[0].m.tipo, r2.mensagens[0].m.motivo], ['erro', 'nao-baixou']);
});

test('sem sourcedoc: avisa o painel que não achou a planilha', async function () {
  var r = await simular('https://exemplo-my.sharepoint.com/personal/fulano/_layouts/15/onedrive.aspx', function () { return { ok: true }; });
  assert.strictEqual(r.chamadas.length, 0);
  assert.deepStrictEqual([r.mensagens[0].m.tipo, r.mensagens[0].m.motivo], ['erro', 'sem-planilha']);
});
