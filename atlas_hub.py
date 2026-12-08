from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

APP_NAME = "Atlas Hub"
CONFIG = Path(os.environ.get("APPDATA", Path.home())) / "AtlasHub" / "config.json"
SUPPORTED = {".xlsx", ".xlsm", ".xls", ".csv", ".pdf", ".txt"}


class AtlasHub(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("Atlas Hub · Assistente de planilhas")
        self.geometry("1120x720")
        self.minsize(900, 600)
        self.configure(bg="#f4f7fb")
        self.files = []
        self.pending = []
        self.load_config(); self.build_ui(); self.say("Atlas Hub", "Olá. Estou pronto para localizar arquivos e executar automações autorizadas.")

    def load_config(self):
        try: self.folders = json.loads(CONFIG.read_text(encoding="utf-8")).get("folders", [])
        except Exception: self.folders = []
    def save_config(self):
        CONFIG.parent.mkdir(parents=True, exist_ok=True); CONFIG.write_text(json.dumps({"folders": self.folders}, ensure_ascii=False, indent=2), encoding="utf-8")

    def build_ui(self):
        style = ttk.Style(self); style.theme_use("clam"); style.configure("Treeview", rowheight=32, font=("Segoe UI", 10)); style.configure("Treeview.Heading", font=("Segoe UI", 9, "bold"))
        self.sidebar = tk.Frame(self, bg="#14213d", width=235); self.sidebar.pack(side="left", fill="y"); self.sidebar.pack_propagate(False)
        tk.Label(self.sidebar, text="AT", bg="#185adb", fg="white", font=("Segoe UI", 18, "bold"), width=3, height=1).pack(anchor="w", padx=22, pady=(27, 5))
        tk.Label(self.sidebar, text="Atlas Hub", bg="#14213d", fg="white", font=("Segoe UI", 15, "bold")).pack(anchor="w", padx=22); tk.Label(self.sidebar, text="Assistente local de planilhas", bg="#14213d", fg="#9eadc8", font=("Segoe UI", 9)).pack(anchor="w", padx=22, pady=(0, 28))
        for label in ["Visão geral", "Arquivos", "Automações", "Revisões", "Histórico"]: tk.Label(self.sidebar, text="  " + label, bg="#213452" if label == "Visão geral" else "#14213d", fg="white" if label == "Visão geral" else "#b9c5da", anchor="w", padx=13, pady=11, font=("Segoe UI", 10, "bold")).pack(fill="x", padx=12, pady=2)
        tk.Label(self.sidebar, text="PASTAS AUTORIZADAS", bg="#14213d", fg="#7f91b1", font=("Segoe UI", 8, "bold")).pack(anchor="w", padx=22, pady=(24, 7))
        self.folder_label = tk.Label(self.sidebar, text="Nenhuma pasta configurada", bg="#14213d", fg="#b9c5da", wraplength=190, justify="left", anchor="w", font=("Segoe UI", 9)); self.folder_label.pack(anchor="w", padx=22)
        tk.Button(self.sidebar, text="+ Adicionar pasta", command=self.add_folder, bg="#2d466d", fg="white", activebackground="#3b5b87", relief="flat", padx=10, pady=8, font=("Segoe UI", 9, "bold")).pack(anchor="w", padx=22, pady=12)
        self.update_folder_label()
        main = tk.Frame(self, bg="#f4f7fb"); main.pack(side="left", fill="both", expand=True)
        header = tk.Frame(main, bg="white", height=68); header.pack(fill="x"); header.pack_propagate(False); tk.Label(header, text="Workspace  /  Assistente", bg="white", fg="#6b7890", font=("Segoe UI", 10)).pack(side="left", padx=28, pady=23); tk.Label(header, text="●  Ambiente local conectado", bg="white", fg="#15816f", font=("Segoe UI", 9, "bold")).pack(side="right", padx=28)
        body = tk.Frame(main, bg="#f4f7fb"); body.pack(fill="both", expand=True, padx=28, pady=24)
        tk.Label(body, text="O que você precisa fazer?", bg="#f4f7fb", fg="#14213d", font=("Segoe UI", 25, "bold")).pack(anchor="w"); tk.Label(body, text="Converse com seus arquivos. O Atlas sempre confirma antes de executar.", bg="#f4f7fb", fg="#6b7890", font=("Segoe UI", 11)).pack(anchor="w", pady=(5, 18))
        chat = tk.Frame(body, bg="white", highlightbackground="#e3e9f1", highlightthickness=1); chat.pack(fill="both", expand=True)
        self.log = tk.Text(chat, bg="white", fg="#253451", font=("Segoe UI", 10), relief="flat", padx=20, pady=18, state="disabled", wrap="word"); self.log.pack(fill="both", expand=True)
        bottom = tk.Frame(chat, bg="#f8fafc"); bottom.pack(fill="x", padx=12, pady=12); self.entry = tk.Entry(bottom, bg="white", fg="#253451", relief="flat", font=("Segoe UI", 11)); self.entry.pack(side="left", fill="x", expand=True, ipady=10, padx=(10, 8)); self.entry.bind("<Return>", lambda _: self.handle()); tk.Button(bottom, text="Enviar", command=self.handle, bg="#185adb", fg="white", relief="flat", padx=18, pady=9, font=("Segoe UI", 10, "bold")).pack(side="right")
        hints = tk.Frame(body, bg="#f4f7fb"); hints.pack(fill="x", pady=(12, 0));
        for text in ["Qual é o trabalho de hoje?", "Localize meus PDFs recentes", "Execute automação de detalhamento"]: tk.Button(hints, text=text, command=lambda t=text: self.quick(t), bg="white", fg="#3563b6", relief="flat", highlightbackground="#e3e9f1", highlightthickness=1, padx=12, pady=8, font=("Segoe UI", 9)).pack(side="left", padx=(0, 8))

    def update_folder_label(self): self.folder_label.config(text="\n".join(self.folders) if self.folders else "Nenhuma pasta configurada")
    def add_folder(self):
        path = filedialog.askdirectory(title="Escolha uma pasta autorizada")
        if path and path not in self.folders: self.folders.append(path); self.save_config(); self.update_folder_label(); self.say("Pasta autorizada", path)
    def quick(self, text): self.entry.delete(0, "end"); self.entry.insert(0, text); self.handle()
    def say(self, who, text):
        self.log.config(state="normal"); self.log.insert("end", f"{who}\n", "who"); self.log.insert("end", text + "\n\n"); self.log.tag_config("who", foreground="#185adb", font=("Segoe UI", 9, "bold")); self.log.see("end"); self.log.config(state="disabled")
    def handle(self):
        text = self.entry.get().strip(); self.entry.delete(0, "end")
        if not text: return
        self.say("Você", text); low = text.lower()
        if "trabalho de hoje" in low or "recent" in low or "modificad" in low: self.today()
        elif any(word in low for word in ["localize", "mostre", "procure", "pdf", "planilha"]): self.search(text)
        elif "detalhamento" in low or "automação" in low or "automacao" in low: self.automation()
        else: self.say("Atlas Hub", "Posso localizar arquivos, mostrar o trabalho recente ou iniciar uma automação autorizada. Tente: ‘qual é o trabalho de hoje?’")
    def all_files(self):
        result=[]
        for folder in self.folders:
            for root, _, names in os.walk(folder):
                for name in names:
                    path=Path(root)/name
                    if path.suffix.lower() in SUPPORTED:
                        try: result.append((path, path.stat()))
                        except OSError: pass
        return result
    def today(self):
        files=self.all_files(); recent=sorted(files, key=lambda x:x[1].st_mtime, reverse=True)[:10]
        if not recent: self.say("Atlas Hub", "Não encontrei arquivos nas pastas autorizadas. Adicione uma pasta pela barra lateral."); return
        lines=[f"Encontrei {len(files)} arquivo(s). Os mais recentes são:"]+[f"• {p.name} — {datetime.fromtimestamp(s.st_mtime).strftime('%d/%m %H:%M')} — {p}" for p,s in recent]; self.say("Atlas Hub", "\n".join(lines)+"\n\nPosso abrir um deles ou iniciar uma automação depois da sua confirmação.")
    def search(self, command):
        words=[w for w in re.findall(r"[\wÀ-ÿ]+", command.lower()) if len(w)>3 and w not in {"mostre","localize","procure","planilha","arquivos","recentes"}]; matches=[]
        for path, stat in self.all_files():
            score=sum(1 for w in words if w in path.name.lower() or w in str(path).lower())
            if score or not words: matches.append((score, path, stat))
        matches=sorted(matches, key=lambda x:(-x[0], -x[2].st_mtime))[:8]; self.pending=[p for _,p,_ in matches]
        if not matches: self.say("Atlas Hub", "Não localizei arquivos correspondentes nas pastas autorizadas."); return
        lines=["Localizei estes arquivos. Confirme quais devo usar:"]+[f"{i+1}. {p} ({s.st_size/1024:.1f} KB)" for i,(_,p,s) in enumerate(matches)]; self.say("Atlas Hub", "\n".join(lines)+"\n\nResponda ‘confirmo’ para usar os arquivos listados.")
    def automation(self):
        if not self.pending: self.say("Atlas Hub", "Antes de executar, preciso saber quais arquivos usar. Peça para eu localizar o PDF e a planilha."); return
        if not messagebox.askyesno("Confirmar automação", "Confirma executar a automação de detalhamento nos arquivos localizados?\n\nNenhum original será sobrescrito."): return
        target=Path(self.folders[0]) if self.folders else Path.home()/"Desktop"; out=target/"Atlas_Hub_Resultados"; out.mkdir(exist_ok=True)
        report=out/("detalhamento_"+datetime.now().strftime("%Y%m%d_%H%M%S")+".txt"); report.write_text("ATLAS HUB — DETALHAMENTO\n\nArquivos confirmados:\n"+"\n".join(str(p) for p in self.pending)+"\n\nEtapa concluída em "+datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
        self.say("Atlas Hub", f"Automação concluída em modo de teste.\n\nRelatório criado: {report}\n\nOs arquivos originais não foram alterados."); self.pending=[]

if __name__ == "__main__": AtlasHub().mainloop()
