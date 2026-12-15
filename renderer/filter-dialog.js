const $=id=>document.getElementById(id);let selected=-1,kind='',folder='';
function finish(value){window.atlas.filterDialogResult(value)}
$('close').onclick=$('cancel').onclick=()=>finish(null);
$('confirm').onclick=()=>finish(kind==='offer'?'open':selected);
$('change').onclick=()=>finish('change');
async function scan(){selected=-1;$('confirm').disabled=true;$('folderName').textContent=folder||'Nenhuma pasta escolhida';$('files').replaceChildren();$('hint').textContent=folder?'Analisando os PDFs…':'Escolha a pasta onde ficam os PDFs.';$('count').textContent='';if(!folder)return;
  try{const files=await window.atlas.filterDialogScan();$('count').textContent=`${files.length} arquivo(s)`;$('hint').textContent=files.length?'Selecione o PDF que deseja consultar.':'Nenhum PDF com duas ou mais páginas foi encontrado.';
    for(const file of files){const button=document.createElement('button');button.className='file';const icon=document.createElement('strong');icon.textContent='PDF';const info=document.createElement('div'),name=document.createElement('b'),detail=document.createElement('span');name.textContent=file.name;detail.textContent=[file.date,file.pages+' páginas',file.likely?'Conta corrente e aplicação detectadas':'Confira o conteúdo',file.location].filter(Boolean).join(' · ');info.append(name,detail);button.append(icon,info);button.onclick=()=>{document.querySelectorAll('.file').forEach(b=>b.classList.remove('selected'));button.classList.add('selected');selected=file.index;$('confirm').disabled=false};$('files').append(button);}
  }catch(error){$('hint').textContent=error.message;}}
$('browse').onclick=async()=>{try{folder=await window.atlas.filterDialogFolder();await scan()}catch(e){$('hint').textContent=e.message}};
window.atlas.filterDialogInit().then(data=>{kind=data.kind;if(kind==='offer'){$('offer').hidden=false;$('title').textContent=data.pdfName?'Planilha e PDF identificados':'Planilha identificada';
  $('description').textContent=`O Atlas reconheceu a planilha Excel ${data.workbook}. ${data.source==='recent'?'O último PDF unificado foi localizado.':data.pdfName?'O PDF selecionado está pronto para consulta.':'Escolha o PDF unificado para consultar as contas.'}`;
  $('recognized-pdf').textContent=data.pdfName||'Nenhum PDF unificado disponível';
  $('pdf-location').textContent=data.pdfPath||( 'Selecione um PDF para continuar.');
  $('change').hidden=!data.pdfName;
  $('confirm').textContent=data.pdfName?'Abrir consulta →':'Selecionar PDF →';
  $('cancel').textContent='Cancelar';}else{folder=data.folder||'';$('eyebrow').textContent='SELEÇÃO DO PDF';$('title').textContent='Escolha o PDF unificado';$('description').textContent='Os arquivos com extratos de conta corrente e aplicação aparecem primeiro.';$('picker').hidden=false;$('confirm').textContent='Abrir PDF selecionado →';$('cancel').textContent='Cancelar';scan();}}).catch(e=>{$('description').textContent=e.message});
