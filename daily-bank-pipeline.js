// Daily workflow. Only files identified by the local monitor can enter this pipeline.
const fs=require('fs'),path=require('path');
const {moveBlockedDocuments}=require('./bank-extras');
const {monthName,dayFolder,validDate,samePath,archiveSources}=require('./daily-bank-watcher');

async function runDailyPipeline({root,batch,bank,emit=()=>{},remember=()=>{}}){
  const report={date:batch.date,sourceFolder:'',output:'',moved:0,total:batch.files.length,blocked:[]};
  let sessionId='';
  const progress=(stage,message,extra={})=>emit({stage,message,...report,...extra});
  try{
    if(!validDate(batch.date)||!Array.isArray(batch.snapshots)||batch.snapshots.length!==batch.files.length)
      throw new Error('O lote não tem uma data ou uma lista de origens válida.');
    const [year,month,day]=batch.date.split('-');
    // The configured directory is the 2026 financial archive.
    if(year!=='2026')throw new Error('A data do extrato não pertence ao diretório financeiro de 2026.');
    const realRoot=await fs.promises.realpath(root);
    const monthDir=path.join(realRoot,monthName(Number(month)));
    report.output=path.join(monthDir,day+'.'+month+'.pdf');
    report.sourceFolder=path.join(monthDir,'RASCUNHO',dayFolder(batch.date));
    progress('prepare','Conferindo a data, os arquivos e o destino…');
    await fs.promises.mkdir(monthDir,{recursive:true});
    const realMonth=await fs.promises.realpath(monthDir);
    if(!samePath(path.dirname(realMonth),realRoot))throw new Error('A pasta mensal está fora do diretório de extratos.');
    const draft=path.join(realMonth,'RASCUNHO');
    await fs.promises.mkdir(draft,{recursive:true});
    if(!samePath(path.dirname(await fs.promises.realpath(draft)),realMonth))throw new Error('RASCUNHO está fora da pasta mensal.');
    const dest=path.join(draft,dayFolder(batch.date));
    await fs.promises.mkdir(dest,{recursive:true});
    const realDest=await fs.promises.realpath(dest);
    if(!samePath(path.dirname(realDest),await fs.promises.realpath(draft)))throw new Error('A pasta do dia está fora de RASCUNHO.');
    try{await fs.promises.access(report.output);throw new Error('Já existe um PDF unificado para esta data. Nenhum arquivo foi movido.');}
    catch(error){if(error.code!=='ENOENT')throw error;}
    if((await fs.promises.readdir(realDest)).some(name=>/\.pdf$/i.test(name)))throw new Error('A pasta do dia já contém PDFs. Confira os originais existentes antes de continuar.');
    const names=new Set();
    for(const item of batch.snapshots){
      const real=await fs.promises.realpath(item.file),stat=await fs.promises.stat(real);
      if(!samePath(path.dirname(real),realRoot)||!stat.isFile()||stat.size!==item.size||stat.mtimeMs!==item.mtimeMs)
        throw new Error('Um original mudou ou está fora da pasta monitorada. Aguarde uma nova detecção.');
      const name=path.basename(real).toLowerCase();
      if(names.has(name))throw new Error('Há nomes de arquivos repetidos no lote.');
      names.add(name);
      try{await fs.promises.access(path.join(realDest,path.basename(real)));throw new Error('Já existe um original com o mesmo nome na pasta do dia.');}
      catch(error){if(error.code!=='ENOENT')throw error;}
    }
    const extras=batch.extras||[];
    if(extras.length){
      progress('prepare','Encaminhando documentos diferentes para BLOQUEIO…');
      const allowed=new Set(extras.map(x=>path.resolve(x.file)));
      for(const item of extras){
        if(!samePath(path.dirname(await fs.promises.realpath(item.file)),realRoot))
          throw new Error('Um documento excedente está fora da pasta monitorada.');
      }
      report.blocked=await moveBlockedDocuments(realRoot,extras,file=>allowed.has(path.resolve(file)));
      if(report.blocked.some(x=>!x.moved))throw new Error('Não foi possível mover todos os documentos diferentes. Confira o resumo.');
    }
    progress('move','Movendo e verificando os PDFs originais…');
    const moves=await archiveSources(realRoot,report.output,batch.snapshots,realDest,(done,total)=>progress('move','Movendo e verificando os PDFs originais…',{done,total}));
    report.moved=moves.filter(x=>x.moved).length;
    if(report.moved!==moves.length){
      const failures=moves.filter(x=>!x.moved).map(x=>path.basename(x.file)+': '+x.error).join('; ');
      throw new Error('A movimentação foi parcial. Confira os arquivos antes de unificar. '+failures);
    }
    const files=batch.snapshots.map(x=>path.join(realDest,path.basename(x.file)));
    const allowed=new Set(files.map(x=>path.resolve(x)));
    progress('analyze','Originais organizados. Identificando os pares na ordem das contas…',{done:report.total,total:report.total});
    const session=await bank.analyzeDailyBatch({mode:'merge',pdfPaths:files,date:batch.date,outputPath:report.output,exclusiveOutput:true},file=>allowed.has(path.resolve(file)));
    sessionId=session.sessionId;
    if(session.mergeIssues.length)throw new Error('Há pendências nos pares: '+session.mergeIssues.map(x=>(x.accountKey||'Conta não identificada')+' · '+x.problems.join(' ')).join('; '));
    progress('merge','Unificando conta corrente e aplicação na ordem padrão…');
    const result=await bank.runDailyMergeBatch(sessionId);sessionId='';
    remember(result);
    report.pairs=result.accepted.length;
    progress('complete','Unificação concluída e PDF salvo.');
    return report;
  }catch(error){
    if(sessionId)bank.cancelDailyBatch(sessionId);
    progress('error',error.message||'Não foi possível concluir a rotina.');
    return {...report,error:error.message};
  }
}
module.exports={runDailyPipeline};
