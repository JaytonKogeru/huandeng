const desktop = window.huandengDesktop;
const themeSelect = document.getElementById('ui-theme');
const systemThemeQuery = window.matchMedia('(prefers-color-scheme: dark)');
const applyDesktopTheme = (value) => {
  if (value !== 'system' && value !== 'light' && value !== 'dark') return;
  themeSelect.value = value;
  document.documentElement.style.colorScheme = value === 'system' ? 'light dark' : value;
  document.documentElement.dataset.themeMode =
    value === 'system' ? (systemThemeQuery.matches ? 'dark' : 'light') : value;
};
systemThemeQuery.addEventListener('change', () => {
  if (document.documentElement.style.colorScheme === 'light dark') applyDesktopTheme('system');
});
let themeBroadcast = false;
desktop.onThemeChanged?.((value) => {
  themeBroadcast = true;
  applyDesktopTheme(value);
});
void desktop
  .getTheme?.()
  .then((value) => {
    if (!themeBroadcast) applyDesktopTheme(value);
  })
  .catch(() => {});
let appearanceBroadcast = false;
const applyAppearance = (value) => {
  document.documentElement.dataset.hdAppearance = value === 'classic' ? 'classic' : 'glass';
};
desktop.onAppearanceChanged?.((value) => {
  appearanceBroadcast = true;
  applyAppearance(value);
});
void desktop
  .getAppearance?.()
  .then((value) => {
    if (!appearanceBroadcast) applyAppearance(value);
  })
  .catch(() => {});
const statusElement = document.getElementById('status');
const projectList = document.getElementById('recent-projects');
const pageTitle = document.getElementById('page-title');
const pageIntro = document.getElementById('page-intro');
const lastOpened = document.getElementById('recent-last-opened');
const recentCount = document.getElementById('recent-count');
const emptyRecents = document.getElementById('empty-recents');
const openButton = document.getElementById('open-project');
const folderButton = document.getElementById('open-folder');
const dropZone = document.getElementById('project-drop');
const newButton = document.getElementById('new-project');
let busy = false;
let locale = 'zh-CN';
let recentProjects = [];
const localeSelect = document.getElementById('ui-locale');
const english = {
  项目入口: 'Project actions',
  幻灯编辑器: 'Slide editor',
  打开项目: 'Open project',
  '打开 PPTD': 'Open PPTD',
  打开文件夹: 'Open folder',
  '也可以将项目文件夹或 .pptd 文件拖到这里': 'Or drop a project folder or .pptd file here',
  新建项目: 'New project',
  '项目是一个文件夹。可以打开文件夹或其中的 .pptd 清单；移动或分享时保留整个文件夹。':
    'A project is a folder. Open the folder or its .pptd manifest; keep the whole folder when moving or sharing it.',
  '独立页面，持续演进。': 'Independent slides. Evolving stories.',
  '编辑 · 编排 · 演示': 'Edit · Arrange · Present',
  工作空间: 'Workspace',
  开始一个项目: 'Start a project',
  '新建项目或打开已有项目。': 'Create a project or open an existing one.',
  继续项目: 'Continue a project',
  '打开最近的文稿，从上次的进度继续。': 'Open a recent project and pick up where you left off.',
  最近项目: 'Recent projects',
  最近打开: 'Last opened',
  暂无最近项目: 'No recent projects',
  '项目会出现在这里，方便下次继续。': 'Your projects will appear here for easy access.',
  文件保存在你选择的位置: 'Files stay in the location you choose',
  界面语言: 'Interface language',
  界面外观: 'Interface theme',
  跟随系统: 'Follow system',
  浅色: 'Light',
  深色: 'Dark',
  '正在打开项目…': 'Opening project…',
  '正在新建项目…': 'Creating project…',
  今天: 'Today',
  昨天: 'Yesterday',
  文件已移动: 'File moved',
  '正在打开「{title}」…': 'Opening “{title}”…',
};
function t(message, values) {
  const template = locale === 'en' && Object.hasOwn(english, message) ? english[message] : message;
  return values
    ? template.replace(/\{(\w+)\}/g, (match, key) =>
        values[key] === undefined ? match : String(values[key]),
      )
    : template;
}
function applyLocale(next) {
  locale = next === 'en' ? 'en' : 'zh-CN';
  document.documentElement.lang = locale;
  localeSelect.value = locale;
  for (const element of document.querySelectorAll('[data-ui-text]'))
    element.textContent = t(element.dataset.uiText);
  for (const element of document.querySelectorAll('[data-ui-aria]'))
    element.setAttribute('aria-label', t(element.dataset.uiAria));
  renderProjects(recentProjects);
  document.body.dataset.localeReady = 'true';
}
localeSelect.addEventListener('change', () => {
  const previous = locale;
  void desktop
    .setLocale(localeSelect.value)
    .then(applyLocale)
    .catch((error) => {
      localeSelect.value = previous;
      statusElement.textContent = errorMessage(error);
      statusElement.dataset.state = 'error';
    });
});
let localeBroadcast = false;
desktop.onLocaleChanged?.((value) => {
  localeBroadcast = true;
  applyLocale(value);
});
themeSelect.addEventListener('change', () => {
  themeSelect.disabled = true;
  void desktop
    .setTheme(themeSelect.value)
    .then(applyDesktopTheme)
    .catch(async (error) => {
      applyDesktopTheme(await desktop.getTheme());
      statusElement.textContent = errorMessage(error);
      statusElement.dataset.state = 'error';
    })
    .finally(() => {
      themeSelect.disabled = false;
    });
});

function errorMessage(error) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/^Error invoking remote method 'huandeng:[^']+': Error: /, '');
}

function setBusy(value) {
  busy = value;
  projectList.setAttribute('aria-busy', String(value));
  for (const button of document.querySelectorAll('button')) {
    button.disabled = value || button.dataset.missing === 'true';
  }
}

async function run(action, message) {
  if (busy) return;
  setBusy(true);
  statusElement.dataset.state = 'busy';
  statusElement.textContent = message;
  try {
    await action();
    statusElement.textContent = '';
    statusElement.dataset.state = 'idle';
  } catch (error) {
    statusElement.textContent = errorMessage(error);
    statusElement.dataset.state = 'error';
  } finally {
    setBusy(false);
  }
}

openButton.addEventListener('click', () => run(() => desktop.openProject(), t('正在打开项目…')));
folderButton.addEventListener('click', () =>
  run(() => desktop.openProjectFolder(), t('正在打开项目…')),
);
newButton.addEventListener('click', () => run(() => desktop.newProject(), t('正在新建项目…')));
document.addEventListener('dragover', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
  dropZone.dataset.active = String(!busy);
});
document.addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) delete dropZone.dataset.active;
});
document.addEventListener('drop', (event) => {
  if (!event.dataTransfer.types.includes('Files')) return;
  event.preventDefault();
  delete dropZone.dataset.active;
  const files = Array.from(event.dataTransfer.files);
  if (files.length) void run(() => desktop.openDroppedProjects(files), t('正在打开项目…'));
});
desktop.onStatus(({ message }) => {
  if (!message && busy) return;
  statusElement.textContent = message;
  statusElement.dataset.state = message ? 'busy' : 'idle';
});

if (desktop.platform === 'darwin') {
  for (const key of document.querySelectorAll('kbd')) {
    key.textContent = key.textContent.replace('Ctrl', '⌘');
  }
  openButton.setAttribute('aria-keyshortcuts', 'Meta+O');
  folderButton.setAttribute('aria-keyshortcuts', 'Meta+Shift+O');
  newButton.setAttribute('aria-keyshortcuts', 'Meta+N');
}

function icon(viewBox, paths, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  if (className) svg.setAttribute('class', className);
  for (const d of paths) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function openedDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return t('今天');
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return t('昨天');
  return new Intl.DateTimeFormat(locale, {
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}),
    month: 'numeric',
    day: 'numeric',
  }).format(date);
}

function renderProjects(projects) {
  projectList.replaceChildren();
  const hasProjects = projects.length > 0;
  const canContinue = projects.some((project) => !project.missing);
  pageTitle.textContent = t(canContinue ? '继续项目' : '开始一个项目');
  pageIntro.textContent = t(
    canContinue ? '打开最近的文稿，从上次的进度继续。' : '新建项目或打开已有项目。',
  );
  openButton.classList.toggle('primary', canContinue);
  newButton.classList.toggle('primary', !canContinue);
  emptyRecents.hidden = hasProjects;
  lastOpened.hidden = !hasProjects;
  recentCount.textContent = projects.length ? String(projects.length) : '';
  for (const project of projects) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'project';
    button.title = project.entryPath;
    button.disabled = project.missing || busy;
    button.dataset.missing = String(Boolean(project.missing));
    button.dataset.entry = project.entryPath;
    const projectIcon = document.createElement('span');
    projectIcon.className = 'project-icon';
    projectIcon.append(icon('0 0 24 24', ['M4 3h12l4 4v14H4z', 'M15 3v5h5M8 12h8M8 16h5']));
    const body = document.createElement('span');
    body.className = 'project-body';
    const title = document.createElement('strong');
    title.textContent = project.title || project.entryPath.split(/[\\/]/).slice(-2, -1)[0];
    const location = document.createElement('small');
    location.textContent = project.missing
      ? `${t('文件已移动')} · ${project.entryPath}`
      : project.entryPath;
    const time = document.createElement('span');
    time.className = 'project-time';
    time.textContent = openedDate(project.openedAt);
    if (time.textContent) time.title = new Date(project.openedAt).toLocaleString(locale);
    body.append(title, location);
    button.append(projectIcon, body, time, icon('0 0 24 24', ['M9 6l6 6-6 6'], 'project-arrow'));
    button.addEventListener('click', () =>
      run(
        () => desktop.openRecent(project.entryPath),
        t('正在打开「{title}」…', { title: title.textContent }),
      ),
    );
    projectList.append(button);
  }
}

desktop.onRecentsChanged?.(() => {
  void desktop
    .recentProjects()
    .then((projects) => {
      recentProjects = projects;
      renderProjects(projects);
    })
    .catch((error) => {
      statusElement.textContent = errorMessage(error);
    });
});

void (desktop.getLocale?.() ?? Promise.resolve('zh-CN'))
  .then((initialLocale) => {
    if (!localeBroadcast) applyLocale(initialLocale);
  })
  .catch(() => applyLocale(locale));
void desktop
  .recentProjects()
  .then((projects) => {
    recentProjects = projects;
    renderProjects(projects);
  })
  .catch((error) => {
    statusElement.textContent = errorMessage(error);
    statusElement.dataset.state = 'error';
  });
