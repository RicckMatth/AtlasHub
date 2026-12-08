from __future__ import annotations

import json
import os
import re
import subprocess
import unicodedata
from difflib import SequenceMatcher
from datetime import datetime
from pathlib import Path
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

APP_NAME = "Atlas Hub"
CONFIG = Path(os.environ.get("APPDATA", Path.home())) / "AtlasHub" / "config.json"
SUPPORTED = {".xlsx", ".xlsm", ".xls", ".csv", ".pdf", ".txt"}
BLUE = "#2563eb"; NAVY = "#11213f"; BG = "#f3f6fb"; TEXT = "#14213d"; MUTED = "#718096"; LINE = "#e2e8f0"


class AtlasHub(tk.Tk):
    def __init__(self):
        super().__init__(); self.title("Atlas Hub · Assistente de planilhas"); self.geometry("1220x760"); self.minsize(980, 650); self.configure(bg=BG)
        self.pending = []; self.files = []; self.last_intent = None; self.confirmed = False; self.folders = self.load_config(); self.build_ui(); self.say("Atlas Hub", "Olá, Erick. Estou pronto para localizar arquivos e executar automações autorizadas.")

    def load_config(self):
        try:
            data=json.loads(CONFIG.read_text(encoding="utf-8")); self.learned=data.get("learned", {})
            return data.get("folders", [])
        except Exception: self.learned={}; return []
    def save_config(self):
        CONFIG.parent.mkdir(parents=True, exist_ok=True); CONFIG.write_text(json.dumps({"folders": self.folders, "learned": self.learned}, ensure_ascii=False, indent=2), encoding="utf-8")
    def label(self, parent, text, size=10, color=TEXT, bold=False, **kw): return tk.Label(parent, text=text, bg=kw.pop("bg", parent.cget("bg")), fg=color, font=("Segoe UI", size, "bold" if bold else "normal"), **kw)

    def build_ui(self):
        self.make_sidebar(); main = tk.Frame(self, bg=BG); main.pack(side="left", fill="both", expand=True)
        top = tk.Frame(main, bg="white", height=70, highlightbackground=LINE, highlightthickness=1); top.pack(fill="x"); top.pack_propagate(False)
        self.label(top, "Workspace", 10, MUTED, bg="white").pack(side="left", padx=(30, 6), pady=24); self.label(top, "/", 10, "#c5ceda", bg="white").pack(side="left", padx=2); self.label(top, "Assistente", 10, TEXT, True, bg="white").pack(side="left", padx=6)
        self.label(top, "●  Ambiente local conectado", 10, "#138a76", True, bg="white").pack(side="right", padx=30)
        content = tk.Frame(main, bg=BG); content.pack(fill="both", expand=True, padx=28, pady=24)
        self.label(content, "O que você precisa fazer?", 25, TEXT, True).pack(anchor="w"); self.label(content, "Descreva a tarefa. Eu localizo os documentos, confirmo os arquivos e só então executo.", 10, MUTED).pack(anchor="w", pady=(4, 18))
        area = tk.Frame(content, bg=BG); area.pack(fill="both", expand=True)
        left = tk.Frame(area, bg="white", highlightbackground=LINE, highlightthickness=1); left.pack(side="left", fill="both", expand=True)
        head = tk.Frame(left, bg="white", height=48); head.pack(fill="x"); head.pack_propagate(False); self.label(head, "Conversa com o Atlas", 11, TEXT, True, bg="white").pack(side="left", padx=18, pady=16); self.label(head, "CONFIRMAÇÃO ATIVA", 8, BLUE, True, bg="#edf3ff", padx=8, pady=4).pack(side="right", padx=16, pady=11)
        chat_area=tk.Frame(left,bg="white"); chat_area.pack(fill="both",expand=True)
        self.chat_canvas=tk.Canvas(chat_area,bg="white",highlightthickness=0); self.chat_canvas.pack(side="left",fill="both",expand=True)
        scroll=tk.Scrollbar(chat_area,orient="vertical",command=self.chat_canvas.yview); scroll.pack(side="right",fill="y"); self.chat_canvas.configure(yscrollcommand=scroll.set)
        self.chat_body=tk.Frame(self.chat_canvas,bg="white"); self.chat_window=self.chat_canvas.create_window((0,0),window=self.chat_body,anchor="nw")
        self.chat_body.bind("<Configure>",lambda e:self.chat_canvas.configure(scrollregion=self.chat_canvas.bbox("all"))); self.chat_canvas.bind("<Configure>",lambda e:self.chat_canvas.itemconfigure(self.chat_window,width=e.width))
        composer = tk.Frame(left, bg="#f8fafc", height=70); composer.pack(fill="x"); composer.pack_propagate(False)
        compose_box=tk.Frame(composer,bg="white",highlightbackground="#cbd5e1",highlightthickness=1); compose_box.pack(side="left",fill="x",expand=True,padx=(14,8),pady=13)
        self.entry = tk.Entry(compose_box, bg="white", fg=TEXT, relief="flat", font=("Segoe UI", 10)); self.entry.pack(side="left",fill="x",expand=True,padx=12,ipady=8); self.entry.bind("<Return>",lambda _:self.handle())
        tk.Label(compose_box,text="⌕",bg="white",fg="#9aa7b9",font=("Segoe UI",15)).pack(side="right",padx=10); tk.Button(composer,text="➤",command=self.handle,bg=BLUE,fg="white",relief="flat",cursor="hand2",font=("Segoe UI",13,"bold"),width=3).pack(side="right",padx=(0,14),pady=13,ipady=5)
        suggestions = tk.Frame(content, bg=BG); suggestions.pack(fill="x", pady=(12, 0)); self.label(suggestions, "Sugestões", 9, MUTED, True).pack(side="left", padx=(0, 10));
        for text in ["Analisar arquivos recentes", "Comparar planilhas", "Gerar resumo"]: tk.Button(suggestions, text=text, command=lambda t=text: self.quick(t), bg="#e8edf3", fg="#253451", relief="flat", highlightthickness=0, padx=12, pady=7, cursor="hand2", font=("Segoe UI", 9)).pack(side="left", padx=(0, 7))
        self.make_right_panel(area)

    def make_sidebar(self):
        side = tk.Frame(self, bg=NAVY, width=235); side.pack(side="left", fill="y"); side.pack_propagate(False)
        tk.Label(side, text="AT", bg=BLUE, fg="white", font=("Segoe UI", 18, "bold"), width=3, height=1).pack(anchor="w", padx=22, pady=(25, 7)); self.label(side, "Atlas Hub", 16, "white", True, bg=NAVY).pack(anchor="w", padx=22); self.label(side, "Assistente local de planilhas", 9, "#9cacC6", bg=NAVY).pack(anchor="w", padx=22, pady=(2, 28))
        self.nav_buttons=[]
        for text, icon in [("Visão geral", "⌂"), ("Arquivos", "▦"), ("Automações", "⌁"), ("Revisões", "✓"), ("Histórico", "◷")]:
            b=tk.Button(side, text=f"  {icon}   {text}", anchor="w", command=lambda t=text:self.nav_feedback(t), bg="#243b62" if text=="Visão geral" else NAVY, fg="white" if text=="Visão geral" else "#b9c6dc", activebackground="#294873", activeforeground="white", relief="flat", padx=12, pady=10, cursor="hand2", font=("Segoe UI", 10, "bold")); b.pack(fill="x", padx=12, pady=2); self.nav_buttons.append(b)
        self.label(side, "PASTAS AUTORIZADAS", 8, "#8195b7", True, bg=NAVY).pack(anchor="w", padx=22, pady=(27, 7)); self.folder_label=self.label(side, "Nenhuma pasta configurada", 9, "#b9c6dc", bg=NAVY, wraplength=190, justify="left"); self.folder_label.pack(anchor="w", padx=22); tk.Button(side, text="+  Adicionar pasta", command=self.add_folder, bg="#294873", fg="white", activebackground="#355b8e", relief="flat", padx=10, pady=8, cursor="hand2", font=("Segoe UI", 9, "bold")).pack(anchor="w", padx=22, pady=12); self.update_folder_label()
        bottom=tk.Frame(side,bg=NAVY); bottom.pack(side="bottom",fill="x",pady=18); self.label(bottom,"●  Execução local",9,"#58c5ad",True,bg=NAVY).pack(anchor="w",padx=22); self.label(bottom,"Sem acesso administrativo",8,"#91a2bf",bg=NAVY).pack(anchor="w",padx=22,pady=(3,0))

    def make_right_panel(self, parent):
        right=tk.Frame(parent,bg=BG,width=280); right.pack(side="right",fill="y",padx=(16,0)); right.pack_propagate(False)
        card=tk.Frame(right,bg="white",highlightbackground=LINE,highlightthickness=1); card.pack(fill="x"); self.label(card,"Arquivos em contexto",11,TEXT,True,bg="white").pack(anchor="w",padx=16,pady=(15,2)); self.context_label=self.label(card,"Nenhum arquivo confirmado",9,MUTED,bg="white",wraplength=235,justify="left"); self.context_label.pack(anchor="w",padx=16,pady=(3,15))
        card2=tk.Frame(right,bg="white",highlightbackground=LINE,highlightthickness=1); card2.pack(fill="x",pady=(14,0)); self.label(card2,"Automações disponíveis",11,TEXT,True,bg="white").pack(anchor="w",padx=16,pady=(15,10));
        for title,desc in [("Detalhamento de documentos","PDF + planilha"),("Conferência de arquivos","Encontrar divergências"),("Resumo do dia","Arquivos recentes")]:
            row=tk.Frame(card2,bg="white"); row.pack(fill="x",padx=16,pady=5); tk.Label(row,text="●",fg=BLUE,bg="white",font=("Segoe UI",11,"bold")).pack(side="left"); self.label(row,title,9,TEXT,True,bg="white").pack(anchor="w",padx=8); self.label(row,desc,8,MUTED,bg="white").pack(anchor="w",padx=8)
        self.label(card2,"",8,bg="white").pack(pady=5)
        card3=tk.Frame(right,bg="#fffaf0",highlightbackground="#f0dfba",highlightthickness=1); card3.pack(fill="x",pady=(14,0)); self.label(card3,"Modo protegido",10,"#96651b",True,bg="#fffaf0").pack(anchor="w",padx=16,pady=(13,3)); self.label(card3,"O Atlas sempre confirma os arquivos e cria resultados separados dos originais.",9,"#9d7a3a",bg="#fffaf0",wraplength=235,justify="left").pack(anchor="w",padx=16,pady=(0,14))

    def update_folder_label(self): self.folder_label.config(text="\n".join(self.folders) if self.folders else "Nenhuma pasta configurada")
    def add_folder(self):
        path=filedialog.askdirectory(title="Escolha uma pasta autorizada")
        if path and path not in self.folders: self.folders.append(path); self.save_config(); self.update_folder_label(); self.say("Pasta autorizada", path)
    def nav_feedback(self,text): self.say("Atlas Hub", f"A área ‘{text}’ está preparada para a próxima etapa do sistema.")
    def quick(self,text): self.entry.delete(0,"end"); self.entry.insert(0,text); self.handle()
    def say(self,who,text):
        row=tk.Frame(self.chat_body,bg="white"); row.pack(fill="x",padx=12,pady=(10,2))
        right=who=="Você"; anchor="e" if right else "w"; bubble_bg=BLUE if right else "#e9eef3"; bubble_fg="white" if right else TEXT
        tk.Label(row,text=who,bg="white",fg=BLUE if not right else MUTED,font=("Segoe UI",9,"bold")).pack(anchor=anchor,padx=10)
        bubble=tk.Label(row,text=text,bg=bubble_bg,fg=bubble_fg,font=("Segoe UI",10),justify="left",anchor="w",wraplength=510,padx=13,pady=10)
        bubble.pack(anchor=anchor,padx=10)
        self.chat_canvas.update_idletasks(); self.chat_canvas.configure(scrollregion=self.chat_canvas.bbox("all")); self.chat_canvas.yview_moveto(1)
    def all_files(self):
        out=[]
        for folder in self.folders:
            for root,_,names in os.walk(folder):
                for name in names:
                    p=Path(root)/name
                    if p.suffix.lower() in SUPPORTED:
                        try: out.append((p,p.stat()))
                        except OSError: pass
        return out
    def normalize(self, text):
        return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")
    def handle(self):
        text=self.entry.get().strip(); self.entry.delete(0,"end")
        if not text:return
        self.say("Você",text); low=self.normalize(text)
        for phrase, meaning in self.learned.items():
            if phrase in low:
                low = low.replace(phrase, meaning)
                break
        if low.startswith("aprenda que") or "quando eu disser" in low or "significa que" in low: self.learn_phrase(text); return
        if self.is_confirmation(low): self.confirm_pending(); return
        if self.is_cancel(low): self.pending=[]; self.confirmed=False; self.last_intent=None; self.update_context([]); self.say("Atlas Hub","Tudo bem. Cancelei a ação pendente."); return
        if self.is_open(low): self.open_pending(text); return
        if self.is_automation(low): self.resolve_references(text); self.last_intent="automation"; self.automation(); return
        if self.is_today(low): self.today(); return
        if self.is_search(low): self.search(text); return
        self.say("Atlas Hub","Entendi que você quer executar uma tarefa, mas faltou uma ação específica. Tente: ‘localize a planilha de recebimentos e execute o detalhamento’.")
    def is_confirmation(self, text): return bool(re.search(r"\b(confirmo|confirme|pode usar|pode prosseguir|sao esses|e essa|e isso mesmo|pode executar|sim,? pode|pode seguir|esta correto|tudo certo)\b", text))
    def is_cancel(self, text): return bool(re.search(r"\b(cancelar|cancele|nao quero|pare|parar)\b", text)) and not self.is_automation(text)
    def is_open(self, text): return bool(re.search(r"\b(abrir|abra|abri|visualizar|mostrar o arquivo|me mostre o conteudo|ver o documento)\b", text))
    def is_automation(self, text): return bool(re.search(r"\b(execut|rodar|rode|faca|fazer|aplique|process|detalh|automat|preench|cruz|confer)\w*\b", text))
    def is_today(self, text): return bool(re.search(r"(trabalho de hoje|o que temos para hoje|o que tem para hoje|tarefas de hoje|pendencias|o que preciso fazer|arquivos recentes|ultimos arquivos|novos arquivos|tem algo novo|o que apareceu|o que mudou|me atualize|resumo do dia)", text))
    def is_search(self, text): return bool(re.search(r"\b(localiz|procure|encontre|buscar|busque|mostre|quais arquivos|qual arquivo|preciso do|quero ver|pdf|planilha|documento|arquivo)\w*\b", text))
    def learn_phrase(self, original):
        normalized=self.normalize(original); match=re.search(r"(?:aprenda que|quando eu disser)\s+(.+?)\s+(?:significa|quero dizer|voce deve entender como)\s+(.+)", normalized)
        if not match:
            self.say("Atlas Hub","Posso aprender uma expressão assim: ‘quando eu disser resumo rápido, quero dizer trabalho de hoje’."); return
        phrase, meaning=match.group(1).strip(), match.group(2).strip(); self.learned[phrase]=meaning; self.save_config(); self.say("Atlas Hub",f"Aprendi a expressão ‘{phrase}’. Vou interpretá-la como ‘{meaning}’ nas próximas conversas.")
    def resolve_references(self, command):
        normalized=self.normalize(command); found=[]
        for path,_ in self.all_files():
            base=self.normalize(path.name); stem=self.normalize(path.stem)
            if base in normalized or stem in normalized: found.append(path); continue
            tokens=[t for t in re.findall(r"[a-z0-9]+", stem) if len(t)>4]
            overlap=sum(1 for t in tokens if t in normalized)
            fuzzy=SequenceMatcher(None, stem, normalized).ratio()
            if tokens and (overlap >= max(1, min(3, len(tokens)//2)) or fuzzy >= .72): found.append(path)
        unique=[]
        for path in found:
            if path not in unique: unique.append(path)
        if unique:
            self.pending=unique[:8]; self.files=self.pending[:]; self.confirmed=False; self.update_context(self.pending)
    def today(self):
        files=self.all_files(); recent=sorted(files,key=lambda x:x[1].st_mtime,reverse=True)[:8]
        if not recent:self.say("Atlas Hub","Não encontrei arquivos nas pastas autorizadas. Adicione uma pasta pela barra lateral.");return
        self.files=[p for p,_ in recent]; lines=[f"Encontrei {len(files)} arquivo(s). Mais recentes:"]+[f"{i+1}. {p.name} — {datetime.fromtimestamp(s.st_mtime).strftime('%d/%m %H:%M')}\n   {p}" for i,(p,s) in enumerate(recent)]; self.say("Atlas Hub","\n".join(lines)+"\n\nDiga ‘abrir 1’ ou peça uma automação."); self.update_context(self.files)
    def search(self,command):
        normalized=self.normalize(command); words=[w for w in re.findall(r"[a-z0-9]+",normalized) if len(w)>3 and w not in {"mostre","localize","procure","planilha","arquivos","recentes","meus","encontre","buscar","busque","quais","documento","documentos"}]; matches=[]
        for p,s in self.all_files():
            searchable=self.normalize(p.name+" "+str(p)); score=sum(1 for w in words if w in searchable)
            if score or not words:matches.append((score,p,s))
        matches=sorted(matches,key=lambda x:(-x[0],-x[2].st_mtime))[:8]; self.pending=[p for _,p,_ in matches]; self.files=self.pending[:]; self.confirmed=False; self.last_intent="search"; self.update_context(self.pending)
        if not matches:self.say("Atlas Hub","Não localizei arquivos correspondentes nas pastas autorizadas.");return
        self.say("Atlas Hub","Localizei estes arquivos:\n"+"\n".join(f"{i+1}. {p}\n   {s.st_size/1024:.1f} KB" for i,(_,p,s) in enumerate(matches))+"\n\nConfirma que devo usar estes arquivos? Responda ‘confirmo’.")
    def confirm_pending(self):
        if not self.pending:self.say("Atlas Hub","Não há arquivos aguardando confirmação. Primeiro peça para eu localizar um documento.");return
        self.confirmed=True; self.say("Atlas Hub",f"Confirmação registrada para {len(self.pending)} arquivo(s)." + (" Vou iniciar a automação solicitada." if self.last_intent=="automation" else " Agora você pode pedir ‘executar automação de detalhamento’ ou ‘abrir 1’."))
        if self.last_intent=="automation": self.automation()
    def open_pending(self,text):
        if not self.pending:self.say("Atlas Hub","Não há arquivos em contexto. Primeiro peça para eu localizar um documento.");return
        m=re.search(r"(\d+)",text); idx=int(m.group(1))-1 if m else 0
        if idx<0 or idx>=len(self.pending):self.say("Atlas Hub","Esse número não corresponde a um arquivo localizado.");return
        path=self.pending[idx]
        try: os.startfile(path); self.say("Atlas Hub",f"Abri o arquivo confirmado:\n{path}")
        except Exception as exc:self.say("Atlas Hub",f"Localizei o arquivo, mas não consegui abri-lo: {exc}")
    def show_file_confirmation(self):
        row=tk.Frame(self.chat_body,bg="white"); row.pack(fill="x",padx=12,pady=(8,4))
        tk.Label(row,text="Atlas Hub",bg="white",fg=BLUE,font=("Segoe UI",9,"bold")).pack(anchor="w",padx=10)
        card=tk.Frame(row,bg="#e9eef3"); card.pack(anchor="w",padx=10,pady=(3,0))
        tk.Label(card,text="Encontrei estes arquivos para a automação:",bg="#e9eef3",fg=TEXT,font=("Segoe UI",10),anchor="w").pack(fill="x",padx=12,pady=(10,7))
        checks=[]
        for path in self.pending:
            var=tk.BooleanVar(value=True); checks.append((var,path)); line=tk.Frame(card,bg="white",highlightbackground="#d7dee8",highlightthickness=1); line.pack(fill="x",padx=10,pady=(0,1)); tk.Checkbutton(line,variable=var,bg="white",activebackground="white",selectcolor="white").pack(side="left",padx=5); tk.Label(line,text=("📄 " if path.suffix.lower()==".pdf" else "▣ ")+path.name,bg="white",fg=TEXT,font=("Segoe UI",9),anchor="w").pack(side="left",fill="x",expand=True,pady=8)
        actions=tk.Frame(card,bg="#e9eef3"); actions.pack(fill="x",padx=10,pady=10)
        def confirm():
            self.pending=[path for var,path in checks if var.get()]; self.confirmed=bool(self.pending); self.update_context(self.pending); self.say("Atlas Hub",f"Selecionei {len(self.pending)} arquivo(s). Vou iniciar a automação."); self.automation()
        tk.Button(actions,text="Confirmar e executar",command=confirm,bg="#15946f",fg="white",relief="flat",cursor="hand2",font=("Segoe UI",9,"bold"),padx=12,pady=7).pack(side="left")
        tk.Button(actions,text="Cancelar",command=lambda:(card.destroy(),row.destroy()),bg="#f7f9fb",fg=TEXT,relief="flat",cursor="hand2",font=("Segoe UI",9),padx=10,pady=7).pack(side="left",padx=8)
        self.chat_canvas.update_idletasks(); self.chat_canvas.configure(scrollregion=self.chat_canvas.bbox("all")); self.chat_canvas.yview_moveto(1)
    def automation(self):
        if not self.pending:self.say("Atlas Hub","Antes de executar, preciso saber quais arquivos usar. Diga o nome do PDF e da planilha na mesma mensagem ou peça para eu localizá-los.");return
        if not self.confirmed:
            self.show_file_confirmation(); return
        if not messagebox.askyesno("Confirmar automação","Confirma executar o detalhamento nos arquivos localizados?\n\nNenhum original será sobrescrito."):return
        target=Path(self.folders[0]) if self.folders else Path.home()/"Desktop"; out=target/"Atlas_Hub_Resultados"; out.mkdir(exist_ok=True); report=out/("detalhamento_"+datetime.now().strftime("%Y%m%d_%H%M%S")+".txt"); report.write_text("ATLAS HUB — DETALHAMENTO\n\nArquivos confirmados:\n"+"\n".join(str(p) for p in self.pending)+"\n\nEtapa concluída em "+datetime.now().isoformat(timespec="seconds"),encoding="utf-8"); self.say("Atlas Hub",f"Automação de teste concluída.\n\nRelatório criado em:\n{report}\n\nOs originais não foram alterados."); self.pending=[]; self.confirmed=False; self.last_intent=None; self.update_context([])
    def update_context(self,paths): self.context_label.config(text="\n".join(f"• {p.name}" for p in paths) if paths else "Nenhum arquivo confirmado")

if __name__ == "__main__": AtlasHub().mainloop()
