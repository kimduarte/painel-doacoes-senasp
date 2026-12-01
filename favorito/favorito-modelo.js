(function(){
var U='__ENDERECO_DO_PAINEL__';
var O=U.split('/').slice(0,3).join('/');
var k=String(Math.random()).slice(2)+String(Date.now());
var w=window.open(U+String.fromCharCode(35)+k,'painelDoacoesSenasp');
if(!w){alert('O navegador bloqueou a janela do painel. Permita pop-ups para este site e clique no favorito de novo.');return;}
var id=String(Date.now())+String(Math.random()).slice(2,8);
var ok=false;
window.addEventListener('message',function(e){if(e.origin===O&&e.data&&e.data.tipo==='recebido'&&e.data.id===id){ok=true;}});
function env(m){m.id=id;m.senha=k;var n=0;var t=setInterval(function(){if(ok||n>400){clearInterval(t);return;}n++;try{w.postMessage(m,O);}catch(x){}},300);}
var q='';
try{q=decodeURIComponent(location.search+location.hash);}catch(x){q=location.search+location.hash;}
var g=(q.match(/sourcedoc=\{?([0-9a-fA-F-]{36})/i)||[])[1];
if(!g){env({tipo:'erro',motivo:'sem-planilha'});return;}
var nm=(q.match(/[?&]file=([^&]+)/i)||[])[1]||'planilha.xlsx';
var p=location.pathname;
var i=p.toLowerCase().indexOf('/_layouts/');
var b=(i>=0?p.slice(0,i):'').replace(/^\/:\w:\/\w(?=\/|$)/,'');
var s=location.origin+b;
var a=String.fromCharCode(39);
function baixar(u){return fetch(u,{credentials:'include'}).then(function(r){if(!r.ok){throw new Error('HTTP '+r.status);}return r.arrayBuffer();}).then(function(d){var v=new Uint8Array(d);if(v.length<4||v[0]!==80||v[1]!==75){throw new Error('nao-e-xlsx');}return d;});}
baixar(s+'/_layouts/15/download.aspx?UniqueId='+g).catch(function(){return baixar(s+'/_api/web/GetFileById('+a+g+a+')/$value');}).then(function(d){env({tipo:'planilha',dados:d,nome:nm});},function(x){env({tipo:'erro',motivo:'nao-baixou',detalhe:String(x&&x.message||x)});});
})();
