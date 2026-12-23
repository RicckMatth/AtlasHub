// Read the formatting metadata that SheetJS does not attach to individual cells.
const posix=require('path').posix;
const indexed=['000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF',
  '000000','FFFFFF','FF0000','00FF00','0000FF','FFFF00','FF00FF','00FFFF',
  '800000','008000','000080','808000','800080','008080','C0C0C0','808080',
  '9999FF','993366','FFFFCC','CCFFFF','660066','FF8080','0066CC','CCCCFF',
  '000080','FF00FF','FFFF00','00FFFF','800080','800000','008080','0000FF',
  '00CCFF','CCFFFF','CCFFCC','FFFF99','99CCFF','FF99CC','CC99FF','FFCC99',
  '3366FF','33CCCC','99CC00','FFCC00','FF9900','FF6600','666699','969696',
  '003366','339966','003300','333300','993300','993366','333399','333333'];
function attr(tag){
  const result={};
  for(const m of tag.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))result[m[1]]=m[2]??m[3];
  return result;
}
function rgbTint(hex,tint){
  if(!tint)return hex;
  const [r,g,b]=[0,2,4].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min,l=(max+min)/2;
  let h=0,s=0;
  if(d){
    s=d/(1-Math.abs(2*l-1));
    h=max===r?((g-b)/d)%6:max===g?(b-r)/d+2:(r-g)/d+4;
    h=((h/6)%1+1)%1;
  }
  const light=tint<0?l*(1+tint):l*(1-tint)+tint;
  const c=(1-Math.abs(2*light-1))*s,x=c*(1-Math.abs((h*6)%2-1)),m=light-c/2;
  const v=h*6<1?[c,x,0]:h*6<2?[x,c,0]:h*6<3?[0,c,x]:h*6<4?[0,x,c]:h*6<5?[x,0,c]:[c,0,x];
  return v.map(n=>Math.round(Math.max(0,Math.min(1,n+m))*255).toString(16).padStart(2,'0')).join('').toUpperCase();
}
function color(value,book){
  if(!value)return undefined;
  let hex=value.theme!==undefined?book.Themes?.themeElements?.clrScheme?.[Number(value.theme)]?.rgb:undefined;
  if(!hex&&typeof value.rgb==='string'&&/^[a-f\d]{6,8}$/i.test(value.rgb))hex=value.rgb.slice(-6);
  if(!hex&&(value.indexed!==undefined||value.index!==undefined))hex=indexed[Number(value.indexed??value.index)];
  if(!/^[a-f\d]{6}$/i.test(hex||''))return undefined;
  const tint=Number(value.tint||0);
  return '#'+rgbTint(hex,Number.isFinite(tint)?Math.max(-1,Math.min(1,tint)):0);
}
function xmlFile(book,name){
  const content=book.files?.[name]?.content;
  return content?Buffer.from(content).toString('utf8'):'';
}
function sheetXml(book,name){
  const sheet=book.Workbook?.Sheets?.find(s=>s.name===name);
  if(!sheet?.id)return '';
  const rels=xmlFile(book,'xl/_rels/workbook.xml.rels');
  for(const m of rels.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)){
    const a=attr(m[1]);if(a.Id!==sheet.id||!a.Target||a.TargetMode==='External')continue;
    const file=a.Target.startsWith('/')?a.Target.slice(1):posix.normalize(posix.join('xl',a.Target));
    return xmlFile(book,file);
  }
  return '';
}
function borderStyles(book){
  const xml=xmlFile(book,'xl/styles.xml'),group=xml.match(/<(?:\w+:)?borders\b[^>]*>([\s\S]*?)<\/(?:\w+:)?borders>/);
  if(!group)return [];
  return [...group[1].matchAll(/<(?:\w+:)?border\b[^>]*?(?:\/>|>[\s\S]*?<\/(?:\w+:)?border>)/g)].map(m=>{
    const result={};
    for(const side of ['left','right','top','bottom']){
      const match=m[0].match(new RegExp('<(?:\\w+:)?'+side+'\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/(?:\\w+:)?'+side+'>)'));
      if(!match)continue;
      const a=attr(match[1]),c=match[2]?.match(/<(?:\w+:)?color\b([^>]*)\/?>/);
      if(a.style)result[side]={style:a.style,color:c?color(attr(c[1]),book):undefined};
    }
    return result;
  });
}
function styleFor(book,index,borders){
  const xf=book.Styles?.CellXf?.[index];if(!xf)return {};
  const fill=book.Styles.Fills?.[xf.fillId],font=book.Styles.Fonts?.[xf.fontId],align=xf.alignment||{};
  const result={};
  if(fill?.patternType==='solid'){const c=color(fill.fgColor,book);if(c)result.background=c;}
  if(font){
    const c=color(font.color,book);if(c)result.color=c;
    if(font.bold)result.bold=true;if(font.italic)result.italic=true;
    if(font.underline)result.underline=true;if(font.strike)result.strike=true;
    if(Number(font.sz)>0)result.fontSize=Math.min(24,Math.max(7,Number(font.sz)));
  }
  if(['left','right','center','justify'].includes(align.horizontal))result.align=align.horizontal;
  if(['top','center','bottom'].includes(align.vertical))result.vertical=align.vertical;
  if(align.wrapText===true||align.wrapText==='1')result.wrap=true;
  if(borders[xf.borderId]&&Object.keys(borders[xf.borderId]).length)result.borders=borders[xf.borderId];
  return result;
}
function previewFormatting(book,sheetName,offset,columnOffset,rowCount,columnCount,utils){
  const sheet=book.Sheets[sheetName],xml=sheetXml(book,sheetName),styles=Array.from({length:rowCount},()=>Array(columnCount).fill(null));
  const borders=borderStyles(book),cache=new Map();
  function get(index){if(!cache.has(index))cache.set(index,styleFor(book,index,borders));return cache.get(index);}
  if(xml){
    for(const m of xml.matchAll(/<(?:\w+:)?c\b([^>]*?)\/?>/g)){
      const a=attr(m[1]);if(!a.r)continue;
      let pos;try{pos=utils.decode_cell(a.r);}catch{continue;}
      if(pos.r>=offset+rowCount)break;
      const r=pos.r-offset,c=pos.c-columnOffset;
      if(r<0||c<0||r>=rowCount||c>=columnCount)continue;
      styles[r][c]={...get(Number(a.s||0))};
      const cell=sheet[a.r];if(cell?.t==='n')styles[r][c].numeric=true;
    }
  }else{
    // Legacy formats expose only the fill through SheetJS.
    for(let r=0;r<rowCount;r++)for(let c=0;c<columnCount;c++){
      const cell=sheet[utils.encode_cell({r:r+offset,c:c+columnOffset})];
      const bg=cell?.s?.patternType==='solid'?color(cell.s.fgColor,book):undefined;
      if(bg||cell?.t==='n')styles[r][c]={background:bg,numeric:cell?.t==='n'};
    }
  }
  const merges=[];
  for(const m of sheet['!merges']||[]){
    const sr=m.s.r-offset,sc=m.s.c-columnOffset,er=m.e.r-offset,ec=m.e.c-columnOffset;
    if(sr<0||sc<0||sr>=rowCount||sc>=columnCount)continue;
    merges.push({r:sr,c:sc,rows:Math.min(er,rowCount-1)-sr+1,columns:Math.min(ec,columnCount-1)-sc+1});
  }
  const widths=Array.from({length:columnCount},(_,i)=>{
    const w=sheet['!cols']?.[i+columnOffset];return w?.hidden?0:Math.min(220,Math.max(42,w?.wpx||90));
  });
  const heights=Array.from({length:rowCount},(_,i)=>{
    const h=sheet['!rows']?.[i+offset];return h?.hidden?0:Math.min(100,Math.max(18,h?.hpx||22));
  });
  return {styles,merges,widths,heights};
}
module.exports={previewFormatting,color,rgbTint};
