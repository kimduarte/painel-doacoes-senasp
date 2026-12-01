#!/usr/bin/env python3
"""Cria uma planilha INVENTADA no mesmo formato da planilha de controle de doações.

Nenhum dado aqui é real: nomes, processos, valores e datas são gerados.
Uso: python3 testes/criar_planilha_inventada.py <saida.xlsx> <esperado.json> [AAAA-MM-DD de hoje]
"""
import datetime as dt
import json
import random
import sys

from openpyxl import Workbook

saida, esperado_json = sys.argv[1], sys.argv[2]
hoje = dt.date.fromisoformat(sys.argv[3]) if len(sys.argv) > 3 else dt.date(2026, 12, 1)
rnd = random.Random(2026)

TITULOS = ['ORDEM', 'DATA DE RECEBIMENTO', 'DIAS ATIVO', 'CIDADE/UF', 'PROCESSO', 'T. D. n.º /2026', 'SEI', 'CONTRATO', ' ',
           'DESCRIÇÃO DOS BENS', 'POLÍTICA PÚBLICA/PROGRAMA/EMENDA/PROJETO', 'QUANTIDADE', 'VALOR TOTAL DA DOAÇÃO (R$)',
           'RESPONSÁVEL', 'DATA (MM/DD/AAAA)', 'ANDAMENTO']

ESTADOS = ['Acre', 'Alagoas', 'Amapá', 'Amazonas', 'Bahia', 'Ceará', 'Distrito Federal', 'Espírito Santo', 'Espirito santo', 'Goiás',
           'Maranhão', 'Mato Grosso', 'Mato Grosso do Sul', 'Minas Gerais', 'Minas Gerais/BM', 'Pará', 'Paraíba', 'Paraná', 'Pernambuco',
           'Piauí', 'Rio de Janeiro/PM', 'Rio de Janeiro/PC', 'Rio Grande do Norte', 'Rio Grande do Sul', 'Rondônia', 'Roraima',
           'Santa Catarina', 'São Paulo', 'Sergipe', 'Tocantins', 'Tocantins/PM']
CIDADES = ['Cidade Alfa/SP', 'Cidade Beta/PR', ' Cidade Gama/PE', 'Cidade Delta/GO', 'Cidade Épsilon/RJ', 'Cidade Zeta/MG',
           'Cidade Eta/BA', 'Cidade Teta - SP', 'Cidade Iota//RR', 'Cidade Kapa/CE', 'Maceió']
INST_ESTADUAIS = ['POLÍCIA MILITAR', 'POLÍCIA MILITAR ', 'POLIÍCIA MILITAR', 'POLÍCIA CIVIL', 'POLICIA CIVIL', 'BOMBEIRO MILITAR',
                  'BOMBEIROS MILITAR', 'SECRETARIA DE SEGURANÇA', 'PERÍCIA', 'POLÍCIA CIENTÍFICA', 'PM/PC', 'PM/BM', 'CBM, PM, PC',
                  'SECRETARIA', 'BRIGADA MILITAR']
INST_MUNICIPAIS = ['GUARDA MUNICIPAL', 'GUARDA  MUNICIPAL', 'Guarda Municipal', 'SECRETARIA MUNICIPAL']
BENS = [
    ('CAMINHONETE 4X4 CARACTERIZADA', 1, 6, 250_000), ('CAMIONETA/SUV DE GRANDE PORTE CARACTERIZADA', 1, 4, 320_000),
    ('VEÍCULO TIPO FURGÃO', 1, 3, 280_000), ('MOTOCICLETA 850CC', 1, 5, 90_000), ('Rastreadores Veiculares', 10, 200, 900),
    ('LANCHA DE FISCALIZAÇÃO FLUVIAL', 1, 2, 600_000), ('MOTO AQUÁTICA', 1, 3, 120_000), ('DRONES', 1, 10, 35_000),
    ('BATERIA RECARREGAVEL PARA DRONES', 4, 40, 1_500), ('DESKTOP, MONITOR, NOTEBOOK E UNIDADES DE ARMAZENAMENTO', 5, 120, 6_000),
    ('NOBREAKS', 5, 60, 2_000), ('ARMAS ELETRÔNICAS DE INCAPACITAÇÃO NEUROMUSCULAR', 10, 150, 9_000), ('MUNIÇÕES LETAIS', 1000, 50000, 4),
    ('COLETE BALÍSTICO', 20, 300, 2_500), ('UNIFORMES E EQUIPAMENTOS', 200, 3000, 100), ('Bomba Costal', 10, 80, 900),
    ('Conjunto de combate a incêndio florestal para pick-up 600 litros', 1, 4, 45_000), ('RÁDIO PORTÁTIL', 5, 50, 7_000),
    ('EQUIPAMENTOS DE MERGULHO', 1, 10, 15_000), ('Equipamentos de Atividade Física', 5, 40, 3_000),
    ('CADEIRAS DE ESCRITÓRIO', 10, 80, 900), ('MATERIAIS DE APH', 5, 60, 1_200), ('Equipamentos de Brechas (Kit de Arrombamento)', 1, 10, 20_000),
    ('VEÍCULOS, EQUIP. BALÍSTICO E OPERACIONAIS, EPI, MUNIÇÕES', 1, 50, 30_000), ('BENS PARA O CENTRO INTEGRADO', 1, 20, 10_000),
]
PROGRAMAS = ['EXTRALEGADO', 'EXTRALEGADO ', 'ENFOC', 'VIGIA', 'PROJETO DE MANEJO INTEGRADO DO FOGO', 'PROJETO MANEJO DO FOGO',
             'EMENDA Nº 11110001/DEP. EXEMPLO', 'EMENDA Nº 11110001/DEP.EXEMPLO', ' Emenda nº 22220002/SEN. MODELO',
             'EMENDA Nº 33330003/BANCADA XX', 'PRONASCI', 'Qualificação do Uso da Força']
RESPONSAVEIS = ['ANA EXEMPLO', 'ANA EXEMPLO ', 'BRUNO FICTÍCIO', 'BRUNO  FICTÍCIO', 'CARLA MODELO']
CANCELAMENTOS = ['CANCELADO/SUBSTITUÍDO TD Nº 9{:02d}', 'Substituído pelo TD nº 9{:02d} - troca de secretário',
                 'Substituído pleo TD nº 9{:02d}/26 - alterar valor do item', 'CANCELADO - UNIFICADO AO TD Nº 9{:02d}',
                 'EXCLUÍDO/DEVOLVIDO A ÁREA DEMANDANTE A PEDIDO']


def dias_uteis(a, b):
    n, d = 0, a
    while d <= b:
        if d.weekday() < 5:
            n += 1
        d += dt.timedelta(1)
    return n


def dia_util(d):
    while d.weekday() >= 5:
        d += dt.timedelta(1)
    return d


wb = Workbook()
ws = wb.active
ws.title = 'Controle de Processos 2026'
ws.append(TITULOS)

esperado = {'fases': {'aguardando': 0, 'tratamento': 0, 'concluido': 0, 'cancelado': 0}, 'valor': 0.0, 'itens': 0, 'linhas': 0,
            'responsaveis': {}, 'quantidade_corrigida': 0}
N = 420
linha = 2
for i in range(1, N + 1):
    rec = dia_util(dt.date(2026, 1, 5) + dt.timedelta(days=int((i / N) * 320) + rnd.randint(0, 6)))
    if rec > hoje:
        rec = dia_util(hoje - dt.timedelta(days=3))
    estadual = rnd.random() < 0.78
    local = rnd.choice(ESTADOS) if estadual else rnd.choice(CIDADES)
    inst = rnd.choice(INST_ESTADUAIS) if estadual else rnd.choice(INST_MUNICIPAIS)
    bem, qmin, qmax, unit = rnd.choice(BENS)
    qtd = rnd.randint(qmin, qmax)
    valor = round(qtd * unit * rnd.uniform(0.85, 1.15), 2)
    resp = rnd.choice(RESPONSAVEIS)
    prog = rnd.choice(PROGRAMAS)
    idade = (hoje - rec).days
    sorteio = rnd.random()
    if idade < 25 and sorteio < 0.8:
        fase = 'aguardando'
    elif sorteio < 0.06:
        fase = 'cancelado'
    elif sorteio < 0.30 or idade < 40:
        fase = 'tratamento'
    else:
        fase = 'concluido'
    inicio = None if fase == 'aguardando' else min(hoje, dia_util(rec + dt.timedelta(days=rnd.choice([0, 1, 2, 3, 5, 7, 9, 14, 20, 35]))))
    andamento = {'aguardando': None, 'tratamento': 'EM ANDAMENTO', 'concluido': 'D.O.U - Publicado, Email enviado',
                 'cancelado': rnd.choice(CANCELAMENTOS).format(i % 100)}[fase]
    processo = '99999.{:06d}/2026-{:02d}'.format(100000 + i * 7, i % 97)
    td = i
    if i % 53 == 0:
        td = '{:02d}/CESSÃO DE USO'.format(i // 53)
    row = [i, rec, None, local, processo, td, 90000000 + i, '{}/2025'.format(i % 60 + 1), inst, bem, prog, qtd, valor, resp, inicio, andamento]
    # casos especiais de formato
    if i == 7:
        row[11] = 1.852; qtd = 1852  # ponto de milhar lido como vírgula
    if i == 9:
        row[11] = '2.500'; qtd = 2500  # quantidade como texto
    if i == 11 and fase != 'aguardando':
        row[12] = 'R$ 1.234,56'; valor = 1234.56
    if i == 13 and row[1] is not None:
        row[1] = rec.strftime('%d/%m/%Y')  # data como texto
    if i == 17 and fase != 'aguardando':
        row[13] = 'Q'
    if fase == 'aguardando':
        row[8] = row[9] = row[10] = row[11] = row[12] = row[13] = None
    if fase == 'cancelado':
        row[1] = None  # como na planilha real: cancelados costumam vir sem data de recebimento
        row[12] = 0
    ws.append(row)
    ws.cell(linha, 3).value = '=IF(B{0}="", "", IF(AND(O{0}="", P{0}=""), NETWORKDAYS(B{0}, TODAY()), IF(AND(O{0}<>"", P{0}<>""), NETWORKDAYS(B{0}, O{0}), "")))'.format(linha)
    for c in (2, 15):
        if isinstance(ws.cell(linha, c).value, (dt.date, dt.datetime)):
            ws.cell(linha, c).number_format = 'dd/mm/yyyy'
    linha += 1

    esperado['linhas'] += 1
    esperado['fases'][fase] += 1
    if fase != 'cancelado' and fase != 'aguardando':
        esperado['valor'] += valor if not (fase == 'cancelado') else 0
        esperado['itens'] += qtd
    if row[11] == 1.852:
        esperado['quantidade_corrigida'] += 1
    r = (row[13] or '').strip()
    r = ' '.join(r.split()) or 'Sem responsável'
    esperado['responsaveis'][r] = esperado['responsaveis'].get(r, 0) + 1

# linhas vazias no fim: só ORDEM e a fórmula da coluna C (como na planilha real)
for j in range(N + 1, N + 150):
    ws.append([j])
    ws.cell(linha, 3).value = '=IF(B{0}="", "", "")'.format(linha)
    linha += 1

# aba antiga, com dados diferentes, que NÃO deve ser lida
antiga = wb.create_sheet('Controle de Processos 2025')
antiga.append(TITULOS)
antiga.append([1, dt.date(2025, 3, 3), None, 'Acre', '99999.000001/2025-01', 1, 1, '1/2024', 'POLÍCIA MILITAR', 'NÃO DEVE APARECER',
               'EXTRALEGADO', 1, 1.0, 'PESSOA ANTIGA', dt.date(2025, 3, 4), 'EM ANDAMENTO'])
wb.create_sheet('BASE SECRETARIAS').append(['qualquer coisa'])

esperado['valor'] = round(esperado['valor'], 2)
esperado['hoje'] = hoje.isoformat()
wb.save(saida)
with open(esperado_json, 'w', encoding='utf-8') as f:
    json.dump(esperado, f, ensure_ascii=False, indent=1)
print('ok', saida, esperado['fases'])
