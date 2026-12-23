const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),os=require('os'),path=require('path');
const {readSessionWorkbook,clearWorkbookCache,closeWorkbookCache}=require('../workbook-session-cache');
const {color,rgbTint}=require('../workbook-preview-style');
// A small stored ZIP keeps the fixture independent of external spreadsheet tools.
function zip(files){
  const local=[],central=[];let offset=0;
  function crc32(buf){
    let crc=0xffffffff;
    for(const byte of buf){crc^=byte;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
    return (crc^0xffffffff)>>>0;
  }
  for(const [name,value] of Object.entries(files)){
    const n=Buffer.from(name),data=Buffer.from(value),crc=crc32(data),l=Buffer.alloc(30),c=Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt32LE(crc,14);
    l.writeUInt32LE(data.length,18);l.writeUInt32LE(data.length,22);l.writeUInt16LE(n.length,26);
    c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt32LE(crc,16);
    c.writeUInt32LE(data.length,20);c.writeUInt32LE(data.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
    local.push(l,n,data);central.push(c,n);offset+=l.length+n.length+data.length;
  }
  const dir=Buffer.concat(central),end=Buffer.alloc(22),count=Object.keys(files).length;
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(count,8);end.writeUInt16LE(count,10);
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(offset,16);
  return Buffer.concat([...local,dir,end]);
}
function fixture(){
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  return zip({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
    '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Dados" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml':'<styleSheet xmlns="'+ns+'"><fonts count="2"><font><sz val="11"/><color rgb="FF000000"/></font><font><b/><i/><sz val="12"/><color rgb="FFFF0000"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF00AA66"/></patternFill></fill></fills><borders count="2"><border/><border><bottom style="thin"><color rgb="FF112233"/></bottom></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="2" fontId="1" fillId="2" borderId="1" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'"><dimension ref="A1:C3"/><cols><col min="1" max="1" width="24" customWidth="1"/></cols><sheetData><row r="1"><c r="A1" s="1" t="inlineStr"><is><t>Título</t></is></c></row><row r="2"><c r="B2" s="1"><v>1234.5</v></c></row><row r="3"><c r="C3" s="1"/></row></sheetData><mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells></worksheet>'
  });
}
test('recupera preenchimento, fonte, borda, alinhamento e mesclagem no leitor do Explorador',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'atlas-style-')),file=path.join(root,'formatada.xlsx');
  try{
    fs.writeFileSync(file,fixture());
    const normal=await readSessionWorkbook(file,{profile:'arrec'});
    assert.equal(normal.formatting,undefined);
    const data=await readSessionWorkbook(file,{profile:'explorer'}),f=data.formatting,s=f.styles[0][0];
    assert.equal(data.rows[0][0],'Título');
    assert.equal(s.background,'#00AA66');assert.equal(s.color,'#FF0000');
    assert.equal(s.bold,true);assert.equal(s.italic,true);assert.equal(s.align,'center');
    assert.equal(s.vertical,'top');assert.equal(s.wrap,true);assert.equal(s.fontSize,12);
    assert.equal(s.borders.bottom.color,'#112233');assert.equal(f.styles[1][1].numeric,true);
    assert.equal(f.styles[2][2].background,'#00AA66');
    assert.deepEqual(f.merges,[{r:0,c:0,rows:1,columns:3}]);assert.ok(f.widths[0]>90);
    const window=await readSessionWorkbook(file,{profile:'explorer',sheet:'Dados',offset:1,columnOffset:1});
    assert.equal(window.formatting.styles[0][0].numeric,true);
    assert.equal(window.formatting.styles[1][1].background,'#00AA66');
  }finally{await clearWorkbookCache(root);fs.rmSync(root,{recursive:true,force:true});closeWorkbookCache();}
});
test('resolve cores de tema, índice e tonalidade sem aceitar CSS arbitrário',()=>{
  const book={Themes:{themeElements:{clrScheme:[{rgb:'FFFFFF'},{rgb:'123456'}]}}};
  assert.equal(color({theme:0},book),'#FFFFFF');assert.equal(color({theme:1},book),'#123456');
  assert.equal(color({indexed:2},book),'#FF0000');assert.equal(color({rgb:'red;display:none'},book),undefined);
  assert.equal(rgbTint('000000',1),'FFFFFF');assert.equal(rgbTint('FFFFFF',-1),'000000');
});
