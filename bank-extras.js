// Conservative recognition and verified relocation of documents outside the statement workflow.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {samePath}=require('./daily-bank-watcher');
function classifyOtherDocument(pages){
  const text=pages.join('\n').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  // Any statement or account evidence requires normal review.
  if(/conta\s+corrente|conta\s+atual|periodo\s+do\s+extrato|investimentos\s*[-–]?\s*fundos|consultas\s*[-–]\s*investimentos|rendimento\s+bruto|saldo\s+anterior|extrato\s+de\s+conta/.test(text))return '';
  const rules=[
    ['boleto bancário',/\bboleto\s+(?:bancario|de\s+cobranca)\b/,/linha\s+digitavel|beneficiario|nosso\s+numero/],
    ['nota fiscal',/\b(?:danfe|nota\s+fiscal\s+eletronica)\b/,/chave\s+de\s+acesso|ncm|protocolo\s+de\s+autorizacao/],
    ['comprovante de pagamento',/\bcomprovante\s+(?:de\s+)?(?:pagamento|pix|transferencia)\b/,/id\s+(?:da\s+)?transacao|endtoendid|autenticacao\s+(?:bancaria|digital)|dados\s+do\s+(?:pagador|recebedor)/],
    ['relatório de arrecadação',/\brelatorio\s+(?:de\s+)?arrecadacao\b/,/total\s+arrecadado|receita\s+detalhada|codigo\s+de\s+receita/]
  ];
  const matches=rules.filter(([,title,evidence])=>title.test(text)&&evidence.test(text));
  return matches.length===1?matches[0][0]:'';
}
function blockingDirectory(root){return path.join(root,'12 - DEZEMBRO','BLOQUEIO');}
async function hash(file){
  const h=crypto.createHash('sha256');for await(const part of fs.createReadStream(file))h.update(part);return h.digest('hex');
}
async function moveBlockedDocuments(root,items,validateSource=()=>true){
  if(!items.length)return [];
  const realRoot=await fs.promises.realpath(root),month=path.join(realRoot,'12 - DEZEMBRO');
  await fs.promises.mkdir(month,{recursive:true});
  const realMonth=await fs.promises.realpath(month);
  if(!samePath(path.dirname(realMonth),realRoot))throw new Error('A pasta mensal está fora do diretório de extratos.');
  const destination=path.join(realMonth,'BLOQUEIO');await fs.promises.mkdir(destination,{recursive:true});
  const realDest=await fs.promises.realpath(destination);
  if(!samePath(path.dirname(realDest),realMonth))throw new Error('BLOQUEIO está fora da pasta mensal.');
  const results=[];
  for(const item of items){
    const result={name:path.basename(item.file),source:item.file,reason:item.reason||'Documento diferente',destination:'',moved:false};
    try{
      if(!item.reason||!validateSource(item.file))throw new Error('Origem não autorizada.');
      const source=await fs.promises.realpath(item.file),before=await fs.promises.stat(source);
      if(!before.isFile()||path.extname(source).toLowerCase()!=='.pdf'||samePath(path.dirname(source),realDest))throw new Error('Origem inválida.');
      if(before.size!==item.size||before.mtimeMs!==item.mtimeMs)throw new Error('O arquivo mudou após a identificação.');
      const ext=path.extname(source),stem=path.basename(source,ext);
      let target='';
      for(let n=0;n<1000;n++){
        const candidate=path.join(realDest,stem+(n?' ('+n+')':'')+ext);
        try{await fs.promises.copyFile(source,candidate,fs.constants.COPYFILE_EXCL);target=candidate;break;}
        catch(error){if(error.code!=='EEXIST')throw error;}
      }
      if(!target)throw new Error('Não foi possível criar um nome livre em BLOQUEIO.');
      try{
        const [a,b,after]=await Promise.all([hash(source),hash(target),fs.promises.stat(source)]);
        if(a!==b||before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw new Error('A cópia não pôde ser verificada.');
        await fs.promises.unlink(source);
      }catch(error){await fs.promises.unlink(target).catch(()=>{});throw error;}
      result.moved=true;result.destination=target;
    }catch(error){result.error=error.message;}
    results.push(result);
  }
  return results;
}
async function inspectMergePlan(files,bank,validateSource){
  if(!Array.isArray(files)||files.length>250)return null;
  const records=[];
  for(const file of files){
    if(!validateSource(file))throw new Error('Um PDF selecionado não está acessível.');
    const stat=await fs.promises.stat(file);
    let info;try{info=await bank.inspectDailySource(file,{full:require('./daily-bank-watcher').isDateNamedPdf(path.basename(file))});}
    catch{info={kind:'desconhecido',reason:'PDF ilegível ou protegido'};}
    if(info?.kind==='ignorar')throw new Error('O arquivo '+path.basename(file)+' já contém múltiplos extratos. Retire-o da seleção.');
    records.push({...info,file,size:stat.size,mtimeMs:stat.mtimeMs});
  }
  return require('./daily-bank-watcher').buildBatch(records);
}
module.exports={classifyOtherDocument,blockingDirectory,moveBlockedDocuments,inspectMergePlan};
