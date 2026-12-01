/* Testes das regras de classificação, com textos inventados. Rodar: node --test testes/ */
'use strict';
var test = require('node:test');
var assert = require('assert');
var R = require('../regras.js');
var D = require('../dados.js');

test('instituição: grafias diferentes viram a mesma', function () {
  ['POLÍCIA MILITAR', 'POLÍCIA MILITAR ', 'POLIÍCIA MILITAR', 'POLICIA MILITAR', 'BRIGADA MILITAR', 'POLÍCIA MILITAR (BPMChoque)']
    .forEach(function (t) { assert.strictEqual(R.lerInstituicao(t).nome, 'Polícia Militar', t); });
  ['BOMBEIRO MILITAR', 'BOMBEIROS MILITAR'].forEach(function (t) { assert.strictEqual(R.lerInstituicao(t).nome, 'Corpo de Bombeiros Militar'); });
  ['GUARDA MUNICIPAL', 'GUARDA  MUNICIPAL', 'Guarda Municipal'].forEach(function (t) {
    var i = R.lerInstituicao(t); assert.strictEqual(i.nome, 'Guarda Municipal'); assert.strictEqual(i.esfera, 'Municipal');
  });
  assert.strictEqual(R.lerInstituicao('PP/IIOC').nome, 'Polícia Penal');
  assert.strictEqual(R.lerInstituicao('').nome, 'Sem instituição');
});

test('instituição: combinações viram "Várias instituições" com os membros', function () {
  var i = R.lerInstituicao('CBM, PM, PC');
  assert.strictEqual(i.nome, 'Várias instituições');
  assert.deepStrictEqual(i.membros, ['Corpo de Bombeiros Militar', 'Polícia Militar', 'Polícia Civil']);
  assert.strictEqual(i.esfera, 'Estadual');
  assert.deepStrictEqual(R.lerInstituicao('PM/PC').membros, ['Polícia Militar', 'Polícia Civil']);
  assert.deepStrictEqual(R.lerInstituicao('POLÍCIA MILITAR e POLÍCIA CIVIL').membros, ['Polícia Militar', 'Polícia Civil']);
  assert.strictEqual(R.lerInstituicao('FEISP/SSP-PI').nome, 'Secretaria de Segurança e órgãos integrados');
});

test('instituição: "SECRETARIA" sozinha depende do local', function () {
  assert.strictEqual(R.lerInstituicao('SECRETARIA', R.lerLocal('Cidade Exemplo/PE')).esfera, 'Municipal');
  assert.strictEqual(R.lerInstituicao('SECRETARIA', R.lerLocal('Tocantins')).esfera, 'Estadual');
});

test('local: estado por extenso, cidade/UF e órgão no lugar da cidade', function () {
  assert.strictEqual(R.lerLocal('Distrito Federal').uf, 'DF');
  assert.strictEqual(R.lerLocal('Espirito santo').uf, 'ES');
  assert.deepStrictEqual([R.lerLocal('Rio de Janeiro/PM').uf, R.lerLocal('Rio de Janeiro/PM').cidade], ['RJ', null]);
  var l = R.lerLocal(' Cidade Exemplo/SP ');
  assert.deepStrictEqual([l.uf, l.cidade], ['SP', 'Cidade Exemplo']);
  assert.strictEqual(R.lerLocal('Cidade Teste//RR').uf, 'RR');
  assert.strictEqual(R.lerLocal(' Cidade Teste - SP').uf, 'SP');
  assert.strictEqual(R.lerLocal('Maceió').uf, 'AL');
  assert.strictEqual(R.lerLocal('IBAMA').federal, true);
  assert.strictEqual(R.lerLocal('Lugar Desconhecido').uf, null);
});

test('categorias de equipamento', function () {
  var c = function (t) { return R.classificar(t); };
  assert.deepStrictEqual(c('CAMINHONETE 4X4 CARACTERIZADA'), ['Veículos']);
  assert.deepStrictEqual(c('Rastreadores Veiculares'), ['Rastreadores']);
  assert.deepStrictEqual(c('Conjunto de combate a incêndio florestal para pick-up 600 litros'), ['Combate a incêndio']);
  assert.deepStrictEqual(c('ABTF'), ['Veículos']);
  assert.deepStrictEqual(c('LANCHA DE FISCALIZAÇÃO FLUVIAL COM CARRETA DE TRANSPORTE'), ['Embarcações']);
  assert.deepStrictEqual(c('Computadores de Mergulho'), ['Mergulho, resgate e salvamento']);
  assert.deepStrictEqual(c('PRESILHA PARA BARRA'), ['Atividade física']);
  assert.deepStrictEqual(c('FUZIL JAMMER ANTIDRONE'), ['Drones e aeronaves']);
  assert.deepStrictEqual(c('FARDAS OPERACIONAIS'), ['Uniformes e fardamento']);
  assert.deepStrictEqual(c('CAPACETES DE COMBATE A INCÊNDIO'), ['Combate a incêndio']);
  assert.deepStrictEqual(c('MUNIÇÃO LETAL'), ['Armamento e munições']);
  assert.deepStrictEqual(c('BENS PARA O CENTRO INTEGRADO'), ['Outros']);
  assert.deepStrictEqual(c(''), ['Sem descrição']);
  var mista = c('VEÍCULOS, EQUIP. BALÍSTICO E OPERACIONAIS, EPI, MUNIÇÕES');
  ['Veículos', 'Armamento e munições', 'Proteção balística e EPI', 'Equipamentos táticos e operacionais'].forEach(function (x) { assert.ok(mista.indexOf(x) >= 0, x); });
});

test('fase do processo', function () {
  var d = new Date(Date.UTC(2026, 0, 5));
  assert.strictEqual(R.fase(d, null, null), 'aguardando');
  assert.strictEqual(R.fase(d, null, 'EM ANDAMENTO'), 'aguardando');
  assert.strictEqual(R.fase(d, d, 'EM ANDAMENTO'), 'tratamento');
  assert.strictEqual(R.fase(d, d, 'D.O.U - Publicado, Email enviado'), 'concluido');
  ['CANCELADO/SUBSTITUÍDO TD Nº 1', 'Substituído pleo TD nº 2/26 - x', 'Excluído - substituído pelo TD 3/26', 'CANCELADO - UNIFICADO AO TD Nº 4',
    'EXCLUÍDO/DEVOLVIDO A ÁREA DEMANDANTE A PEDIDO', 'SUbstituído pelo TD nº 5'].forEach(function (t) { assert.strictEqual(R.fase(null, d, t), 'cancelado', t); });
});

test('números: quantidade com ponto de milhar, valor em texto', function () {
  assert.strictEqual(R.lerQuantidade(1.852), 1852);
  assert.strictEqual(R.lerQuantidade(3.05), 3050);
  assert.strictEqual(R.lerQuantidade('1.852'), 1852);
  assert.strictEqual(R.lerQuantidade(12), 12);
  assert.strictEqual(R.lerQuantidade(' '), null);
  assert.strictEqual(R.lerValor('R$ 336.165,64'), 336165.64);
  assert.strictEqual(R.lerValor(1234.5), 1234.5);
});

test('datas: número de série do Excel e texto', function () {
  assert.strictEqual(R.lerData(46027).toISOString().slice(0, 10), '2026-01-05');
  assert.strictEqual(R.lerData(46027, true).toISOString().slice(0, 10), '2030-01-06');
  assert.strictEqual(R.lerData('15/03/2026').toISOString().slice(0, 10), '2026-03-15');
  assert.strictEqual(R.lerData('texto'), null);
  assert.strictEqual(R.hojeBrasilia(new Date('2026-12-02T02:00:00Z')).toISOString().slice(0, 10), '2026-12-01');
});

test('dias úteis iguais ao DIATRABALHOTOTAL do Excel', function () {
  var d = function (s) { return new Date(s + 'T00:00:00Z'); };
  assert.strictEqual(R.diasUteis(d('2026-01-05'), d('2026-01-05')), 1);
  assert.strictEqual(R.diasUteis(d('2025-12-26'), d('2026-01-05')), 7);
  assert.strictEqual(R.diasUteis(d('2026-01-03'), d('2026-01-04')), 0);
  assert.strictEqual(R.faixa(7), 'até 7 dias'); assert.strictEqual(R.faixa(61), 'mais de 60 dias');
});

test('programa/emenda: emendas juntas e separadas pelo número', function () {
  var a = R.lerPrograma('EMENDA Nº 11110001/DEP. EXEMPLO'), b = R.lerPrograma(' Emenda nº  11110001. DEP.EXEMPLO');
  assert.strictEqual(a.grupo, 'Emendas parlamentares'); assert.strictEqual(a.detalhe, b.detalhe);
  assert.strictEqual(R.lerPrograma('PROJETO MANEJO DO FOGO').grupo, R.lerPrograma('PROJETO DE MANEJO INTEGRADO DO FOGO').grupo);
  assert.strictEqual(R.lerPrograma('EXTRALEGADO ').grupo, 'EXTRALEGADO');
});

test('responsável e tipo de termo', function () {
  assert.strictEqual(R.lerResponsavel('ANA  EXEMPLO '), 'ANA EXEMPLO');
  assert.strictEqual(R.lerResponsavel('Q'), 'Não identificado (“Q”)');
  assert.strictEqual(R.lerResponsavel(null), 'Sem responsável');
  assert.strictEqual(R.tipoInstrumento('01/CESSÃO DE USO'), 'Cessão de uso');
  assert.strictEqual(R.tipoInstrumento('TR 03'), 'Termo de transferência');
  assert.strictEqual(R.tipoInstrumento(12), 'Termo de doação');
});

test('aba e colunas achadas pelo título', function () {
  assert.strictEqual(D.escolherAba(['Controle de Processos 2026', 'Controle de Processos 2025', 'Controle de Processos- 2024', 'BASE']).nome, 'Controle de Processos 2026');
  assert.strictEqual(D.escolherAba(['Controle de Processos- 2027', 'Controle de Processos 2026']).ano, 2027);
  assert.strictEqual(D.escolherAba(['Outra']), null);
  // coluna nova inserida no meio não atrapalha
  var titulos = ['ORDEM', 'DATA DE RECEBIMENTO', 'DIAS ATIVO', 'NOVA COLUNA', 'CIDADE/UF', 'PROCESSO', 'T. D. n.º /2027', 'SEI', 'CONTRATO', ' ',
    'DESCRIÇÃO DOS BENS', 'POLÍTICA PÚBLICA/PROGRAMA/EMENDA/PROJETO', 'QUANTIDADE', 'VALOR TOTAL DA DOAÇÃO (R$)', 'RESPONSÁVEL', 'DATA (MM/DD/AAAA)', 'ANDAMENTO'];
  var m = D.acharColunas([titulos]);
  assert.strictEqual(m.col.instituicao, 9); assert.strictEqual(m.col.local, 4); assert.strictEqual(m.col.inicio, 15); assert.strictEqual(m.col.td, 6);
  assert.deepStrictEqual(m.faltando, []);
});

test('montar registros: ignora linhas só com ORDEM e calcula tempos', function () {
  var titulos = ['ORDEM', 'DATA DE RECEBIMENTO', 'DIAS ATIVO', 'CIDADE/UF', 'PROCESSO', 'T. D. n.º /2026', 'SEI', 'CONTRATO', ' ',
    'DESCRIÇÃO DOS BENS', 'POLÍTICA PÚBLICA/PROGRAMA/EMENDA/PROJETO', 'QUANTIDADE', 'VALOR TOTAL DA DOAÇÃO (R$)', 'RESPONSÁVEL', 'DATA (MM/DD/AAAA)', 'ANDAMENTO'];
  var linhas = [titulos,
    [1, 46027, null, 'Acre', '00000.000001/2026-01', 1, 1, '1/2025', 'PM/PC', 'DRONES', 'VIGIA', 2, 100, 'ANA EXEMPLO', 46029, 'EM ANDAMENTO'],
    [2, 46027, null, 'Cidade X/SP', '00000.000002/2026-02'],
    [3], [4]];
  var res = D.montarRegistros({ linhas: linhas, numLinha: [1, 2, 3, 4, 5] }, { hoje: new Date(Date.UTC(2026, 0, 9)) });
  assert.strictEqual(res.registros.length, 2);
  var a = res.registros[0], b = res.registros[1];
  assert.strictEqual(a.fase, 'tratamento'); assert.strictEqual(a.diasEspera, 3); assert.strictEqual(a.diasTratamento, 3);
  assert.strictEqual(b.fase, 'aguardando'); assert.strictEqual(b.diasAguardando, 5); assert.strictEqual(b.uf, 'SP');
});
