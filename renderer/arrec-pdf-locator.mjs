const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function cents(value){
  const s=String(value).replace(/[-.,]/g,'');
  const n=Number(s)*(String(value).startsWith('-')?-1:1);
  return Number.isSafeInteger(n)?n:null;
}
// Locate the amount on the same line as its label. Never guess between duplicate labels.
export function locateAmounts(items,entries){
  const lines=[];
  for(const item of items){
    if(!item.str?.trim()||!item.transform)continue;
    const y=Number(item.transform[5]),x=Number(item.transform[4]);
    let line=lines.find(l=>Math.abs(l.y-y)<3);
    if(!line){line={y,parts:[]};lines.push(line);}
    line.parts.push({str:item.str.trim(),x,y,width:Number(item.width||0),height:Number(item.height||0)});
  }
  const labels=new Map();
  for(const entry of entries)for(const label of entry.pdfLabels||[]){
    const key=normalize(label),ids=labels.get(key)||new Set();ids.add(entry.id);labels.set(key,ids);
  }
  const results=[];
  for(const line of lines){
    let text='';const spans=[];
    for(const part of line.parts.sort((a,b)=>a.x-b.x)){
      if(text)text+=' ';
      const start=text.length;text+=part.str;spans.push({...part,start,end:text.length});
    }
    const match=text.match(/^(.*?)\s*:\s*(-?[\d.]+,\d{2})\s*$/);
    if(!match)continue;
    const ids=labels.get(normalize(match[1]));
    if(!ids||ids.size!==1)continue;
    const end=match.index+match[0].trimEnd().length;
    const span=spans.find(s=>end>s.start&&end<=s.end);
    if(!span||!span.width)continue;
    results.push({id:[...ids][0],cents:cents(match[2]),x:span.x+span.width*(end-span.start)/span.str.length,
      y:span.y,height:span.height});
  }
  return results;
}
