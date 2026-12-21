// Daily workflow. Only files identified by the local monitor can enter this pipeline.
const fs=require('fs'),path=require('path');
const {moveBlockedDocuments}=require('./bank-extras');
const {monthName,dayFolder,validDate,samePath,inside,archiveSources,isIncomingSource}=require('./daily-bank-watcher');

async function emptySourceFolders(root,sources){
  const realRoot=await fs.promises.realpath(root),empty=[];
  for(const dir of new Set((sources||[]).map(item=>path.dirname(item.file)))){
    try{
      const real=await fs.promises.realpath(dir);
      if(inside(realRoot,real)&&(await fs.promises.readdir(real)).length===0)empty.push(real);
    }catch{/* A moved or disconnected source folder is not offered for deletion. */}
  }
  return empty;
}

async function archiveUnifiedSources({root,output,date,sourcePaths}){
  if(!validDate(date)||!Array.isArray(sourcePaths)||!sourcePaths.length||sourcePaths.length>250)
    throw new Error('Não foi possível confirmar a data ou os PDFs originais.');
  const [year,month]=date.split('-');
  if(year!=='2026'||path.extname(output).toLowerCase()!=='.pdf')
    throw new Error('A data ou o nome do PDF não corresponde ao diretório financeiro.');
  const realRoot=await fs.promises.realpath(root),monthPath=path.join(realRoot,monthName(+month));
  await fs.promises.mkdir(monthPath,{recursive:true});
  const monthDir=await fs.promises.realpath(monthPath);
  if(!samePath(path.dirname(monthDir),realRoot)||path.basename(monthDir)!==monthName(+month))
    throw new Error('Não foi possível confirmar a pasta mensal do extrato.');
  const outputStat=await fs.promises.stat(output);
  if(!outputStat.isFile())throw new Error('O PDF unificado ainda não está disponível.');
  const draft=path.join(monthDir,'RASCUNHO');
  await fs.promises.mkdir(draft,{recursive:true});
  const realDraft=await fs.promises.realpath(draft);
  if(!samePath(path.dirname(realDraft),monthDir))throw new Error('A pasta RASCUNHO está fora da pasta mensal.');
  const destination=path.join(realDraft,dayFolder(date));
  await fs.promises.mkdir(destination,{recursive:true});
  const realDestination=await fs.promises.realpath(destination);
  if(!samePath(path.dirname(realDestination),realDraft))throw new Error('A pasta do dia está fora de RASCUNHO.');
  const snapshots=[];
  for(const file of sourcePaths){
    const real=await fs.promises.realpath(file),stat=await fs.promises.stat(real);
    if(!stat.isFile()||!isIncomingSource(realRoot,real,true))
      throw new Error('Um PDF original não está dentro da pasta diária monitorada.');
    snapshots.push({file:real,size:stat.size,mtimeMs:stat.mtimeMs,identifiedOriginal:true});
  }
  const moves=await archiveSources(realRoot,output,snapshots,realDestination,()=>{},path.join(monthDir,'RASCUNHO'));
  const parents=[...new Set(snapshots.map(item=>path.dirname(item.file)))];
  const emptyFolders=[];
  for(const dir of parents){
    if(!samePath(dir,realRoot)&&inside(realRoot,dir)){
      try{if((await fs.promises.readdir(dir)).length===0)emptyFolders.push(dir);}catch{}
    }
  }
  return {destination:realDestination,moved:moves.filter(item=>item.moved).length,
    failed:moves.filter(item=>!item.moved).map(item=>({name:path.basename(item.file),error:item.error})),emptyFolders};
}

async function runDailyPipeline({root,batch,bank,emit=()=>{},remember=()=>{}}){
  const report={date:batch.date,sourceFolder:'',output:'',moved:0,total:batch.files.length,pairs:batch.pairs||0,currentOnly:batch.currentOnly||0,blocked:[]};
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
      if(!isIncomingSource(realRoot,real,item.identifiedOriginal===true)||!stat.isFile()||stat.size!==item.size||stat.mtimeMs!==item.mtimeMs)
        throw new Error('Um original mudou ou está fora da pasta monitorada. Aguarde uma nova detecção.');
      const name=(item.archiveName||path.basename(real)).toLowerCase();
      if(names.has(name))throw new Error('Há nomes de arquivos repetidos no lote.');
      names.add(name);
      try{await fs.promises.access(path.join(realDest,item.archiveName||path.basename(real)));throw new Error('Já existe um original com o mesmo nome na pasta do dia.');}
      catch(error){if(error.code!=='ENOENT')throw error;}
    }
    const extras=batch.extras||[];
    if(extras.length){
      progress('prepare','Encaminhando documentos sem par para BLOQUEIO…');
      const allowed=new Set(extras.map(x=>path.resolve(x.file)));
      for(const item of extras){
        if(!samePath(path.dirname(await fs.promises.realpath(item.file)),realRoot))
          throw new Error('Um documento excedente está fora da pasta monitorada.');
      }
      report.blocked=await moveBlockedDocuments(realRoot,extras,file=>allowed.has(path.resolve(file)));
      if(report.blocked.some(x=>!x.moved))throw new Error('Não foi possível mover todos os documentos sem par. Confira o resumo.');
    }
    progress('move','Movendo e verificando os PDFs originais…');
    const moves=await archiveSources(realRoot,report.output,batch.snapshots,realDest,(done,total)=>progress('move','Movendo e verificando os PDFs originais…',{done,total}));
    report.moved=moves.filter(x=>x.moved).length;
    if(report.moved!==moves.length){
      const failures=moves.filter(x=>!x.moved).map(x=>path.basename(x.file)+': '+x.error).join('; ');
      throw new Error('A movimentação foi parcial. Confira os arquivos antes de unificar. '+failures);
    }
    report.emptyFolders=await emptySourceFolders(realRoot,batch.snapshots);
    const files=batch.snapshots.map(x=>path.join(realDest,x.archiveName||path.basename(x.file)));
    const allowed=new Set(files.map(x=>path.resolve(x)));
    progress('analyze','Originais organizados. Identificando os pares na ordem das contas…',{done:report.total,total:report.total});
    const session=await bank.analyzeDailyBatch({mode:'merge',pdfPaths:files,date:batch.date,outputPath:report.output,exclusiveOutput:true},file=>allowed.has(path.resolve(file)));
    sessionId=session.sessionId;
    if(session.mergeIssues.length)throw new Error('Há pendências nos pares: '+session.mergeIssues.map(x=>(x.accountKey||'Conta não identificada')+' · '+x.problems.join(' ')).join('; '));
    progress('merge','Unificando conta corrente e aplicação na ordem padrão…');
    const result=await bank.runDailyMergeBatch(sessionId);sessionId='';
    remember(result);
    report.pairs=result.accepted.filter(item=>item.files.length===2).length;
    report.currentOnly=result.accepted.filter(item=>item.files.length===1).length;
    progress('complete','Unificação concluída e PDF salvo.');
    return report;
  }catch(error){
    if(sessionId)bank.cancelDailyBatch(sessionId);
    progress('error',error.message||'Não foi possível concluir a rotina.');
    return {...report,error:error.message};
  }
}
module.exports={runDailyPipeline,archiveUnifiedSources,emptySourceFolders};

async function archiveExistingBatch({root,batch,bank,emit=()=>{}}){
  const report={date:batch.date,sourceFolder:'',output:'',moved:0,total:batch.snapshots.length,pairs:batch.pairs,currentOnly:batch.currentOnly||0,blocked:[]};
  const progress=(stage,message,extra={})=>emit({stage,message,...report,...extra});
  try{
    if(!batch.archiveOnly||!validDate(batch.date))throw new Error('Lote inválido.');
    const [year,month,day]=batch.date.split('-');
    if(year!=='2026')throw new Error('Data fora do diretório financeiro de 2026.');
    const realRoot=await fs.promises.realpath(root),monthDir=path.join(realRoot,monthName(+month));
    report.output=path.join(monthDir,day+'.'+month+'.pdf');
    const stat=await fs.promises.stat(report.output);
    if(stat.size!==batch.outputSnapshot?.size||stat.mtimeMs!==batch.outputSnapshot?.mtimeMs)
      throw new Error('O PDF unificado mudou. Confira o lote novamente.');
    progress('prepare','Conferindo todas as páginas do unificado existente…');
    if(!await bank.verifyExistingMerge(report.output,batch.files))throw new Error('O unificado não corresponde integralmente aos originais.');
    const after=await fs.promises.stat(report.output);
    if(after.size!==stat.size||after.mtimeMs!==stat.mtimeMs)throw new Error('O unificado mudou durante a conferência.');
    for(const item of batch.snapshots){
      const real=await fs.promises.realpath(item.file),s=await fs.promises.stat(real);
      if(!isIncomingSource(realRoot,real,item.identifiedOriginal===true)||s.size!==item.size||s.mtimeMs!==item.mtimeMs)
        throw new Error('Um original mudou. Nenhum arquivo foi movido.');
    }
    const realMonth=await fs.promises.realpath(monthDir);
    if(!samePath(path.dirname(realMonth),realRoot))throw new Error('Pasta mensal inválida.');
    const draft=path.join(realMonth,'RASCUNHO');await fs.promises.mkdir(draft,{recursive:true});
    const realDraft=await fs.promises.realpath(draft);
    if(!samePath(path.dirname(realDraft),realMonth))throw new Error('RASCUNHO fora da pasta mensal.');
    report.sourceFolder=path.join(realDraft,dayFolder(batch.date));await fs.promises.mkdir(report.sourceFolder,{recursive:true});
    const dest=await fs.promises.realpath(report.sourceFolder);
    if(!samePath(path.dirname(dest),realDraft))throw new Error('Pasta do dia inválida.');
    const names=new Set();
    for(const item of batch.snapshots){
      const name=(item.archiveName||path.basename(item.file)).toLowerCase();
      if(names.has(name))throw new Error('Nomes de destino duplicados.');names.add(name);
      try{await fs.promises.access(path.join(dest,item.archiveName||path.basename(item.file)));throw new Error('Já existe um arquivo no destino.');}
      catch(e){if(e.code!=='ENOENT')throw e;}
    }
    const moves=await archiveSources(realRoot,report.output,batch.snapshots,dest,(done,total)=>progress('move','Arquivando originais conferidos…',{done,total}));
    report.moved=moves.filter(x=>x.moved).length;
    if(report.moved!==moves.length)throw new Error('Arquivamento parcial. Confira a pasta do dia antes de continuar.');
    report.emptyFolders=await emptySourceFolders(realRoot,batch.snapshots);
    progress('complete','Unificado existente confirmado. Originais organizados.');
    return report;
  }catch(error){progress('error',error.message);return {...report,error:error.message};}
}
module.exports.archiveExistingBatch=archiveExistingBatch;
