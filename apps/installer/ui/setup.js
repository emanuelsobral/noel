const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const { getCurrentWindow } = window.__TAURI__.window;
const appWindow = getCurrentWindow();

const viewReady = document.getElementById('viewReady');
const viewUninstall = document.getElementById('viewUninstall');
const viewProgress = document.getElementById('viewProgress');
const viewDone = document.getElementById('viewDone');
const errorBox = document.getElementById('errorBox');
const errorText = document.getElementById('errorText');
document.getElementById('btnErrorClose').addEventListener('click', () => clearError());

const versionText = document.getElementById('versionText');
const installDirInput = document.getElementById('installDirInput');
const chkDesktop = document.getElementById('chkDesktop');
const sizeNote = document.getElementById('sizeNote');
const btnInstall = document.getElementById('btnInstall');
const btnBrowse = document.getElementById('btnBrowse');
const btnLaunch = document.getElementById('btnLaunch');
const btnFinishClose = document.getElementById('btnFinishClose');
const btnUninstall = document.getElementById('btnUninstall');
const btnCancelUninstall = document.getElementById('btnCancelUninstall');

const progressLabel = document.getElementById('progressLabel');
const progressPct = document.getElementById('progressPct');
const progressFill = document.getElementById('progressFill');
const doneTitle = document.getElementById('doneTitle');
const doneSub = document.getElementById('doneSub');

let currentInstallDir = '';
let isUninstallMode = false;

function showView(target) {
  [viewReady, viewUninstall, viewProgress, viewDone].forEach((v) => v.classList.add('hidden'));
  target.classList.remove('hidden');
  const busy = target === viewProgress;
  document.querySelector('.shell').classList.toggle('busy', busy);
  document.getElementById('btnClose').disabled = busy;
  if (busy) {
    progressLabel.textContent = 'Preparando…';
    progressPct.textContent = '0%';
    progressFill.style.width = '0%';
    progressFill.parentElement.setAttribute('aria-valuenow', '0');
  }
}

function showError(msg) {
  errorText.textContent = msg;
  errorBox.classList.remove('hidden');
}

function clearError() {
  errorBox.classList.add('hidden');
  errorText.textContent = '';
}

document.getElementById('btnMinimize').addEventListener('click', () => appWindow.minimize());
document.getElementById('btnClose').addEventListener('click', () => appWindow.close());
btnFinishClose.addEventListener('click', () => appWindow.close());
btnCancelUninstall.addEventListener('click', () => appWindow.close());

const progressReady = listen('install-progress', (event) => {
  const { percent, message } = event.payload;
  progressLabel.textContent = message.replaceAll('N.o.e.L', 'NOEL');
  progressFill.parentElement.setAttribute('aria-valuenow', String(percent));
  progressPct.textContent = `${percent}%`;
  progressFill.style.width = `${percent}%`;
});

btnBrowse.addEventListener('click', async () => {
  try {
    const picked = await window.__TAURI__.dialog.open({
      directory: true,
      multiple: false,
      defaultPath: installDirInput.value || undefined,
      title: 'Escolha a pasta de instalação do NOEL',
    });
    if (typeof picked === 'string' && picked.trim()) {
      const base = picked.trim().replace(/[\\/]+$/, '');
      installDirInput.value = base.toLowerCase().endsWith('\\noel') ? base : `${base}\\Noel`;
    }
  } catch (err) {
    showError(String(err));
  }
});

btnInstall.addEventListener('click', async () => {
  clearError();
  currentInstallDir = installDirInput.value.trim();
  if (!currentInstallDir) {
    showError('Informe uma pasta de instalação.');
    return;
  }
  showView(viewProgress);
  try {
    await invoke('start_install', {
      installDir: currentInstallDir,
      createDesktopShortcut: chkDesktop.checked,
    });
    doneTitle.textContent = 'NOEL instalado com sucesso!';
    doneSub.textContent = `Instalado em ${currentInstallDir}`;
    btnLaunch.classList.remove('hidden');
    showView(viewDone);
  } catch (err) {
    showError(String(err));
    showView(viewReady);
  }
});

btnUninstall.addEventListener('click', async () => {
  clearError();
  showView(viewProgress);
  try {
    await invoke('start_uninstall', { installDir: currentInstallDir });
    doneTitle.textContent = 'NOEL removido';
    doneSub.textContent = 'Seus dados pessoais da biblioteca foram preservados.';
    btnLaunch.classList.add('hidden');
    showView(viewDone);
  } catch (err) {
    showError(String(err));
    showView(viewUninstall);
  }
});

btnLaunch.addEventListener('click', async () => {
  try {
    await invoke('launch_installed_app', { installDir: currentInstallDir });
  } catch (err) {
    showError(String(err));
  }
});

(async () => {
  try {
    await progressReady;
    const info = await invoke('get_installer_info');
    versionText.textContent = `v${info.version} · Windows x64`;
    currentInstallDir = info.default_install_dir;
    installDirInput.value = info.default_install_dir;
    isUninstallMode = info.is_uninstall;

    if (info.payload_size_bytes > 0) {
      const mb = (info.payload_size_bytes / (1024 * 1024)).toFixed(1).replace('.', ',');
      sizeNote.textContent = `Espaço necessário: ~${mb} MB`;
    }
    document.getElementById('progressTitle').textContent = info.is_uninstall
      ? 'Removendo NOEL'
      : info.is_update
        ? 'Atualizando NOEL'
        : 'Instalando NOEL';
    if (info.is_update) {
      document.getElementById('readyTitle').textContent = 'Atualizar NOEL';
      btnInstall.textContent = 'Atualizar';
    }
    if (isUninstallMode) {
      showView(viewUninstall);
    } else {
      showView(viewReady);
    }
  } catch (err) {
    showError(`Erro ao inicializar instalador: ${err}`);
  }
})();
