#!/usr/bin/env node
/* Gera o código do favorito para um endereço de painel.
   Uso: node favorito/gerar-favorito.js https://usuario.github.io/painel-doacoes-senasp/ */
'use strict';
var fs = require('fs');
var path = require('path');

function gerar(endereco) {
  if (!/^https?:\/\/[^\s'"%#\\]+\/$/.test(endereco)) {
    throw new Error('Endereço inválido (precisa começar com http(s):// e terminar com "/", sem aspas, espaços, "%" ou "#"): ' + endereco);
  }
  var modelo = fs.readFileSync(path.join(__dirname, 'favorito-modelo.js'), 'utf8');
  var codigo = modelo.split('__ENDERECO_DO_PAINEL__').join(endereco)
    .split('\n').map(function (l) { return l.trim(); }).filter(Boolean).join('');
  return 'javascript:' + codigo;
}

/** Confere as regras de um favorito "javascript:" e devolve a lista de problemas (vazia = ok). */
function conferir(favorito) {
  var problemas = [];
  if (favorito.indexOf('javascript:') !== 0) problemas.push('não começa com javascript:');
  if (favorito.indexOf('"') >= 0) problemas.push('tem aspas duplas');
  if (favorito.indexOf('%') >= 0) problemas.push('tem o caractere %');
  if (favorito.indexOf('#') >= 0) problemas.push('tem o caractere #');
  if (/[\r\n]/.test(favorito)) problemas.push('tem quebra de linha');
  try { new Function(favorito.slice('javascript:'.length)); } catch (e) { problemas.push('não é JavaScript válido: ' + e.message); }
  return problemas;
}

module.exports = { gerar: gerar, conferir: conferir };

if (require.main === module) {
  var fav = gerar(process.argv[2] || '');
  var p = conferir(fav);
  if (p.length) { console.error('Problemas: ' + p.join('; ')); process.exit(1); }
  process.stdout.write(fav + '\n');
}
