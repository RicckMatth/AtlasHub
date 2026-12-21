(() => {
  const dialog = document.getElementById('emptyFoldersDialog');
  if (!dialog || !window.atlas) return;

  const list = document.getElementById('emptyFoldersList');
  const count = document.getElementById('emptyFoldersCount');
  const prompt = document.getElementById('emptyFoldersPrompt');
  const description = document.getElementById('emptyFoldersDescription');
  const error = document.getElementById('emptyFoldersError');
  const keepButton = document.getElementById('emptyFoldersKeep');
  const deleteButton = document.getElementById('emptyFoldersDelete');
  const closeButton = document.getElementById('emptyFoldersClose');
  let active = false;
  let submitting = false;
  let activeToken = '';
  let settleRequest = null;

  function folderName(folder) {
    return String(folder).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || String(folder);
  }

  function renderFolders(folders) {
    list.replaceChildren();
    const many = folders.length !== 1;
    count.textContent = `${folders.length} ${many ? 'pastas' : 'pasta'}`;
    prompt.textContent = many ? 'Os PDFs originais foram organizados' : 'O PDF original foi organizado';
    description.textContent = many
      ? 'Estas pastas ficaram vazias. Deseja removê-las?'
      : 'Esta pasta ficou vazia. Deseja removê-la?';

    for (const folder of folders) {
      const item = document.createElement('li');
      const icon = document.createElement('span');
      const copy = document.createElement('span');
      const name = document.createElement('strong');
      const path = document.createElement('small');
      icon.className = 'empty-folders-row-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3.5 7.25A1.75 1.75 0 0 1 5.25 5.5h4l1.8 1.9h7.7a1.75 1.75 0 0 1 1.75 1.75v8.6a1.75 1.75 0 0 1-1.75 1.75H5.25A1.75 1.75 0 0 1 3.5 17.75z"/><path d="M3.75 9h16.5"/></svg>';
      copy.className = 'empty-folders-row-copy';
      name.textContent = folderName(folder);
      path.textContent = folder;
      path.title = folder;
      copy.append(name, path);
      item.append(icon, copy);
      list.append(item);
    }
  }

  function setBusy(value) {
    submitting = value;
    dialog.setAttribute('aria-busy', String(value));
    keepButton.disabled = value;
    deleteButton.disabled = value;
    closeButton.disabled = value;
    deleteButton.querySelector('span').textContent = value ? 'Conferindo pastas…' : 'Apagar pastas vazias';
  }

  function complete(result) {
    const settle = settleRequest;
    settleRequest = null;
    activeToken = '';
    active = false;
    setBusy(false);
    if (dialog.open) dialog.close();
    settle?.(result);
  }

  async function resolve(confirmed) {
    if (!active || submitting || !activeToken) return;
    setBusy(true);
    error.hidden = true;
    error.textContent = '';
    try {
      const result = await window.atlas.resolveEmptyDailyFolders(activeToken, confirmed);
      complete(result);
    } catch (reason) {
      error.textContent = reason?.message || 'Não foi possível atualizar as pastas. Tente novamente.';
      error.hidden = false;
      setBusy(false);
    }
  }

  async function confirmEmptyFolders(token) {
    if (active) return {cancelled: true, deleted: [], failed: [], kept: []};
    active = true;
    activeToken = String(token);
    try {
      const review = await window.atlas.reviewEmptyDailyFolders(activeToken);
      if (!review.requiresConfirmation) {
        active = false;
        activeToken = '';
        return review;
      }
      renderFolders(review.folders || []);
      error.hidden = true;
      return await new Promise(resolveRequest => {
        settleRequest = resolveRequest;
        dialog.showModal();
        keepButton.focus({preventScroll: true});
      });
    } catch (reason) {
      active = false;
      activeToken = '';
      throw reason;
    }
  }

  keepButton.addEventListener('click', () => void resolve(false));
  closeButton.addEventListener('click', () => void resolve(false));
  deleteButton.addEventListener('click', () => void resolve(true));
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    void resolve(false);
  });
  dialog.addEventListener('click', event => {
    if (event.target === dialog) void resolve(false);
  });

  window.confirmEmptyDailyFolders = confirmEmptyFolders;
})();
