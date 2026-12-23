const crypto=require('crypto');
const SECTIONS=['priority','review','notes','routines'];
const cleanText=(v,max)=>String(v??'').trim().slice(0,max);
function validDay(value){
  if(!value)return '';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new Error('Data inválida.');
  const d=new Date(value+'T12:00:00Z');
  if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==value)throw new Error('Data inválida.');
  return value;
}
function updateWorkspacePanel(current,action,payload={},authorize=()=>false){
  const state={goals:[...(current?.goals||[])],sections:{...Object.fromEntries(SECTIONS.map(s=>[s,true])),...current?.sections}};
  if(action==='settings'){
    for(const key of SECTIONS)if(typeof payload[key]==='boolean')state.sections[key]=payload[key];
  }else if(action==='delete'){
    state.goals=state.goals.filter(g=>g.id!==payload.id);
  }else if(action==='toggle'){
    const i=state.goals.findIndex(g=>g.id===payload.id);if(i<0)throw new Error('Objetivo não encontrado.');
    state.goals[i]={...state.goals[i],done:!!payload.done};
  }else if(action==='save'){
    const title=cleanText(payload.title,160);if(!title)throw new Error('Informe o título do objetivo.');
    const old=state.goals.find(g=>g.id===payload.id);
    if(payload.id&&!old)throw new Error('Objetivo não encontrado.');
    const paths=[...new Set((Array.isArray(payload.paths)?payload.paths:[]).filter(p=>typeof p==='string'))].slice(0,30);
    // Previously linked paths may be offline. New links must be accessible.
    if(paths.some(p=>!old?.paths?.includes(p)&&!authorize(p)))throw new Error('Um dos itens selecionados não está acessível.');
    const goal={id:old?.id||crypto.randomUUID(),title,description:cleanText(payload.description,1000),
      kind:payload.kind==='review'?'review':'priority',date:validDay(String(payload.date||'')),paths,
      done:!!old?.done,updatedAt:new Date().toISOString()};
    state.goals=state.goals.filter(g=>g.id!==goal.id);state.goals.unshift(goal);
    if(state.goals.length>500)throw new Error('Limite de objetivos atingido. Remova objetivos antigos.');
  }else throw new Error('Ação inválida.');
  return state;
}
module.exports={SECTIONS,validDay,updateWorkspacePanel};
