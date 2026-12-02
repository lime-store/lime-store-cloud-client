const path = require('node:path')
const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron')
const { autoUpdater } = require('electron-updater')
const { parseStartUrl, isAllowedUrl } = require('./url')

const APP_ID = 'top.lime-store.client'
const UPDATE_CHECK_INTERVAL = 4 * 60 * 60 * 1000
const UPDATE_CHECK_DELAY = 10 * 1000
const startUrl = parseStartUrl(process.argv)
const icon = path.join(__dirname, '..', 'build', 'icon.png')
const webPreferences = { contextIsolation: true, nodeIntegration: false, sandbox: true }

let mainWindow = null
let updateState = 'idle' // idle | checking | available | downloading | downloaded
let manualCheck = false
let updateTimer = null

function openMainWindow () {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    backgroundColor: '#ffffff',
    icon,
    webPreferences
  })
  mainWindow.loadURL(startUrl.href)
  mainWindow.once('ready-to-show', () => mainWindow.show())
  mainWindow.on('closed', () => { mainWindow = null })
}

function focusedContents () {
  return BrowserWindow.getFocusedWindow()?.webContents ?? mainWindow?.webContents
}

/** Выход за пределы своего домена — в системный браузер, а не внутри окна. */
function openExternal (url) {
  if (url.startsWith('http:') || url.startsWith('https:')) shell.openExternal(url)
}

function showMessage (options) {
  return mainWindow
    ? dialog.showMessageBox(mainWindow, options)
    : dialog.showMessageBox(options)
}

function setupAutoUpdater () {
  if (!app.isPackaged) return

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => { updateState = 'checking' })

  autoUpdater.on('update-available', async (info) => {
    updateState = 'available'
    manualCheck = false
    const { response } = await showMessage({
      type: 'info',
      title: 'Доступно обновление',
      message: `Доступна новая версия LimeStore ${info.version}.`,
      detail: 'Обновление скачается и установится автоматически после перезапуска приложения.',
      buttons: ['Обновить', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (response === 0) downloadUpdate()
  })

  autoUpdater.on('update-not-available', async () => {
    updateState = 'idle'
    if (!manualCheck) return
    manualCheck = false
    await showMessage({
      type: 'info',
      title: 'Обновления',
      message: 'У вас установлена последняя версия LimeStore.',
      buttons: ['ОК'],
      noLink: true
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    mainWindow?.setProgressBar(progress.percent / 100)
  })

  autoUpdater.on('update-downloaded', async (info) => {
    updateState = 'downloaded'
    mainWindow?.setProgressBar(-1)
    const { response } = await showMessage({
      type: 'info',
      title: 'Обновление готово',
      message: `Версия ${info.version} загружена.`,
      detail: 'Приложение перезапустится и установит обновление.',
      buttons: ['Перезапустить и обновить', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (response === 0) autoUpdater.quitAndInstall(false, true)
  })

  autoUpdater.on('error', (error) => {
    updateState = 'idle'
    mainWindow?.setProgressBar(-1)
    console.error('Ошибка обновления:', error)
    if (!manualCheck) return
    manualCheck = false
    dialog.showErrorBox('Не удалось проверить обновления', error?.message ?? String(error))
  })

  const scheduleCheck = () => {
    if (updateState !== 'idle') return
    autoUpdater.checkForUpdates().catch((error) => {
      updateState = 'idle'
      console.error('Не удалось проверить обновления:', error)
    })
  }

  setTimeout(scheduleCheck, UPDATE_CHECK_DELAY)
  updateTimer = setInterval(scheduleCheck, UPDATE_CHECK_INTERVAL)
  app.on('before-quit', () => clearInterval(updateTimer))
}

async function downloadUpdate () {
  if (updateState === 'downloading' || updateState === 'downloaded') return
  updateState = 'downloading'
  try {
    await autoUpdater.downloadUpdate()
  } catch (error) {
    updateState = 'idle'
    mainWindow?.setProgressBar(-1)
    dialog.showErrorBox('Не удалось скачать обновление', error?.message ?? String(error))
  }
}

async function checkForUpdatesManually () {
  if (!app.isPackaged) {
    await showMessage({
      type: 'info',
      title: 'Обновления',
      message: 'Проверка обновлений доступна только в установленной версии приложения.',
      buttons: ['ОК'],
      noLink: true
    })
    return
  }

  if (updateState === 'downloaded') {
    const { response } = await showMessage({
      type: 'info',
      title: 'Обновление готово',
      message: 'Обновление уже загружено. Перезапустить приложение и установить его?',
      buttons: ['Перезапустить и обновить', 'Позже'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    })
    if (response === 0) autoUpdater.quitAndInstall(false, true)
    return
  }

  if (updateState === 'downloading') {
    await showMessage({
      type: 'info',
      title: 'Обновления',
      message: 'Обновление уже скачивается.',
      buttons: ['ОК'],
      noLink: true
    })
    return
  }

  if (updateState === 'available') {
    downloadUpdate()
    return
  }

  manualCheck = true
  updateState = 'checking'
  try {
    await autoUpdater.checkForUpdates()
  } catch (error) {
    updateState = 'idle'
    manualCheck = false
    dialog.showErrorBox('Не удалось проверить обновления', error?.message ?? String(error))
  }
}

function buildMenu () {
  return Menu.buildFromTemplate([
    {
      label: 'Файл',
      submenu: [
        {
          label: 'Печать',
          accelerator: 'CmdOrCtrl+P',
          click: () => focusedContents()?.print({ silent: false })
        },
        { type: 'separator' },
        { label: 'Проверить обновления…', click: () => { checkForUpdatesManually() } },
        { type: 'separator' },
        { label: 'Выход', accelerator: 'Alt+F4', role: 'quit' }
      ]
    },
    {
      label: 'Вид',
      submenu: [
        { label: 'Назад', accelerator: 'Alt+Left', click: () => {
          const contents = focusedContents()
          if (contents?.navigationHistory.canGoBack()) contents.navigationHistory.goBack()
        } },
        { label: 'Обновить', accelerator: 'CmdOrCtrl+R', click: () => focusedContents()?.reload() }
      ]
    }
  ])
}

function guardContents (contents) {
  contents.setWindowOpenHandler(({ url }) => {
    // Печать идёт через window.open('', '_blank') + document.write: окно должно быть настоящим.
    if (url === 'about:blank' || isAllowedUrl(url, startUrl)) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon, webPreferences } }
    }
    openExternal(url)
    return { action: 'deny' }
  })

  const keepInside = (event, url) => {
    if (isAllowedUrl(url, startUrl)) return
    event.preventDefault()
    openExternal(url)
  }
  contents.on('will-navigate', keepInside)
  contents.on('will-redirect', keepInside)
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.setAppUserModelId(APP_ID)

  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.on('web-contents-created', (_event, contents) => guardContents(contents))

  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    Menu.setApplicationMenu(buildMenu())
    openMainWindow()
    setupAutoUpdater()
  })

  app.on('window-all-closed', () => app.quit())
}
