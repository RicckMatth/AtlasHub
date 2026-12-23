const test=require('node:test'),assert=require('node:assert/strict');
const {rootCandidates,discoverAccessibleRoots}=require('../root-discovery');

test('seleciona raízes essenciais sem varrer letras de unidade inexistentes',()=>{
  const roots=rootCandidates({platform:'win32',home:'C:\\Users\\Ana',systemDrive:'C:\\',
    mappedRoots:['G:\\','U:\\'],quickFolders:{desktop:'C:\\Users\\Ana\\Desktop'},
    financialRoot:'G:\\DICOF\\Financeiro 2026',networkShares:['\\\\cluster\\publico']});
  assert.deepEqual(roots,['C:\\Users\\Ana','C:\\','G:\\','U:\\','C:\\Users\\Ana\\Desktop',
    'G:\\DICOF\\Financeiro 2026','\\\\cluster\\publico\\']);
  assert.equal(roots.some(x=>/^([D-F]|[H-T]|[V-Z]):\\$/i.test(x)),false);
});

test('uma unidade de rede sem resposta não bloqueia os outros diretórios',async()=>{
  const started=Date.now(),roots=await discoverAccessibleRoots(['C:\\','G:\\','U:\\'],{
    timeoutMs:15,concurrency:3,isReadableDirectory:folder=>folder==='G:\\'
      ?new Promise(()=>{}):Promise.resolve(folder==='C:\\')
  });
  assert.deepEqual(roots,['C:\\']);assert.ok(Date.now()-started<250);
});

test('raízes de unidades repetidas ignoram diferenças entre maiúsculas e minúsculas',()=>{
  const roots=rootCandidates({platform:'win32',home:'C:\\Users\\Ana',mappedRoots:['G:\\','g:\\']});
  assert.deepEqual(roots,['C:\\Users\\Ana','G:\\']);
});
