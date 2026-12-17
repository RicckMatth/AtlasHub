// Default order follows the account tabs supplied by the operator.
const DEFAULT_ACCOUNT_SHEETS=Object.freeze([
  'Conta 5.262-0 BB','Conta 6.198-0 BB','Conta 3.700-1 BB','Conta 7.898-0 BB',
  'Conta 11.436-7 BB','Conta 11.475-8 BB','Conta 11.746-3','Conta 16.000-8 BB',
  'Conta 12.117-7','Conta 12.159-2','Conta 12.818-X','612000-8','600013-4',
  '17112-3','9.538-9','9.489-7','Conta 1.095-6 Itaú'
]);


// Match account worksheets without treating unrelated numbers in a title as accounts.
function worksheetAccountKey(name) {
  const match=String(name||'').match(/(?:^|\s)(\d[\d.]*\s*[-–]\s*[0-9X])(?=\s|$)/i);
  return match?match[1].toUpperCase().replace(/[^0-9X]/g,'').replace(/^0+/,''):'';
}

function orderMergeGroups(groups, sheetNames) {
  const sheets=new Map(), issues=[];
  for (const [index,name] of (sheetNames||[]).entries()) {
    const key=worksheetAccountKey(name);
    if (!key) continue;
    const matches=sheets.get(key)||[];
    matches.push({name,index});
    sheets.set(key,matches);
  }
  if (!sheets.size) throw new Error('Nenhuma aba com número de conta foi identificada na planilha mãe.');
  const groupCounts=new Map();
  for (const group of groups) {
    if (group.accountKey) groupCounts.set(group.accountKey,(groupCounts.get(group.accountKey)||0)+1);
  }
  for (const group of groups) {
    if (!group.accountKey) continue; // The existing PDF validation reports this.
    const matches=sheets.get(group.accountKey)||[];
    let problem='';
    if (!matches.length) problem='Conta não encontrada nas abas da planilha mãe.';
    else if (matches.length>1) problem='Mais de uma aba da planilha corresponde a esta conta.';
    else if (groupCounts.get(group.accountKey)>1) problem='Há mais de um grupo de agência para esta conta. Confira os extratos.';
    if (problem) issues.push({accountKey:group.accountKey,files:group.documents.map(d=>d.fileName),problems:[problem]});
    else group.worksheet=matches[0].name;
  }
  const ordered=groups.slice().sort((a,b)=>{
    const position=group=>group.worksheet?(sheets.get(group.accountKey)?.[0]?.index??Infinity):Infinity;
    return position(a)-position(b)||0;
  });
  return {groups:ordered,issues};
}

module.exports={DEFAULT_ACCOUNT_SHEETS,worksheetAccountKey,orderMergeGroups};
