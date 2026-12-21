(() => {
  const dialog = document.getElementById('appUpdateDialog');
  if (!dialog || !window.atlas?.onAppUpdateAvailable) return;

  const current = document.getElementById('appUpdateCurrent');
  const version = document.getElementById('appUpdateVersion');
  const fileName = document.getElementById('appUpdateFileName');
  const sourcePath = document.getElementById('appUpdateSourcePath');
  const status = document.getElementById('appUpdateStatus');
  const error = document.getElementById('appUpdateError');
  const later = document.getElementById('appUpdateLater');
  const close = document.getElementById('appUpdateClose');
  const apply = document.getElementById('appUpdateApply');
  let offer = null;
  let applying = false;

  function setBusy(value) {
    applying = value;
    later.disabled = value;
    close.disabled = value;
    apply.disabled = value;
    apply.querySelector('span').textContent = value ? 'Preparando instalador…' : 'Atualizar agora';
    dialog.setAttribute('aria-busy', String(value));
  }

  function show(update) {
    if (!update?.version || !update?.currentVersion || !update?.fileName) return;
    offer = update;
    current.textContent = update.currentVersion;
    version.textContent = update.version;
    fileName.textContent = update.fileName;
    fileName.title = update.fileName;
    sourcePath.textContent = update.directory || 'Pasta compartilhada';
    sourcePath.title = sourcePath.textContent;
    status.hidden = true;
    error.hidden = true;
    if (!dialog.open) {
      dialog.showModal();
      later.focus({preventScroll: true});
    }
  }

  function defer() {
    if (!offer || applying) return;
    dialog.close();
    offer = null;
  }

  async function applyUpdate() {
    if (!offer || applying) return;
    setBusy(true);
    error.hidden = true;
    status.textContent = 'Copiando o instalador para este computador e conferindo o arquivo…';
    status.hidden = false;
    try {
      await window.atlas.applyAppUpdate(offer.version);
      status.textContent = 'Instalador iniciado. O Atlas Hub será fechado para continuar.';
      apply.querySelector('span').textContent = 'Instalador iniciado';
    } catch (reason) {
      error.textContent = reason?.message || 'Não foi possível abrir o instalador. Tente novamente.';
      error.hidden = false;
      status.hidden = true;
      setBusy(false);
    }
  }

  later.addEventListener('click', () => void defer());
  close.addEventListener('click', () => void defer());
  apply.addEventListener('click', () => void applyUpdate());
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    void defer();
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) void defer();
  });
  window.atlas.onAppUpdateAvailable(show);
  window.atlas.onAppUpdateLaunching(update => {
    if (!update || !offer || update.version !== offer.version) return;
    status.textContent = 'Instalador iniciado. O Atlas Hub será fechado para continuar.';
    status.hidden = false;
  });
})();
