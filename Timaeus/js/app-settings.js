/* Desktop preferences, theme previews and the controls that edit them. */
(function (global) {
  'use strict';
  const {MF,PF} = global;
  const {App} = MF;
  const H = App._internal;
  const {byId} = H;

  var DEFAULTS = H.DEFAULTS;
  var THEME_NAMES = H.THEME_NAMES;
  var TYPORA_THEME_NAMES = { github: 'GitHub', newsprint: 'Newsprint', night: 'Night', pixyll: 'Pixyll', whitey: 'Whitey' };

  App.prototype.toggleFocusMode = function () {
    this.settings.focusMode = !this.settings.focusMode;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    this.toast(this.settings.focusMode ? '已开启专注模式 (F8)' : '已关闭专注模式');
  };
  App.prototype.toggleTypewriter = function () {
    this.settings.typewriter = !this.settings.typewriter;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    if (this.settings.typewriter && this.editor) this.editor.keepTypewriterScroll();
    this.toast(this.settings.typewriter ? '已开启打字机模式 (F9)' : '已关闭打字机模式');
  };
  App.prototype.toggleToolbar = function () {
    this.settings.showToolbar = this.settings.showToolbar === false;
    this.applySettings(); this.saveSettings(); this.syncSettingsUI();
    this.virt.invalidateAll();
  };

  App.prototype.setTheme = function (t) {
    var imported = isTyporaTheme(t) && this.typoraThemes?.[t.slice(7)];
    if (!imported && (typeof t !== 'string' || !Object.prototype.hasOwnProperty.call(THEME_NAMES, t))) t = DEFAULTS.theme;
    // A colour change needn't end the draft or collapse its selection. Keep
    // the same refusal for IME and drafts that cannot be read back safely.
    if (this.editor.composing || this.sourcePane?.composing) return false;
    try {
      if (this.editor.hasUncommittedChanges() && !this.editor.snapshotEdit()) return false;
    } catch (_) {
      this.toast('暂时无法读取正在编辑的内容，已保留当前主题。');
      return false;
    }
    this.settings.theme = t;
    this.saveSettings();
    this.applyTheme(t);
    this.syncSettingsUI();
    this.refreshSettingsView();
    return true;
  };
  function isTyporaTheme(t) { return typeof t === 'string' && t.startsWith('typora:') && t.length > 7; }

  App.prototype.themeForDisplay = function () {
    var theme = this.settings.theme;
    return this._typoraReady && isTyporaTheme(theme) && !this.typoraThemes?.[theme.slice(7)]
      ? DEFAULTS.theme : theme;
  };
  App.prototype.applyTheme = function (t) {
    var vars = isTyporaTheme(t) && this.typoraThemes?.[t.slice(7)];
    if (isTyporaTheme(t) && !vars) {
      if (!this._typoraReady) return;
      t = DEFAULTS.theme;
    }
    var root = document.documentElement;
    if (this._themeKeys) { this._themeKeys.forEach(function (k) { root.style.removeProperty(k); }); this._themeKeys = null; }
    if (vars) {
      this._themeKeys = Object.keys(vars);
      this._themeKeys.forEach(function (k) { root.style.setProperty(k, vars[k]); });
    }
    root.setAttribute('data-theme', vars ? 'typora' : t);
    if (this.sourcePane?.active) this.sourcePane.layout();
    if (global.mermaid) {
      var theme = vars ? vars['--mermaid-theme'] || 'default' : (/^(dark|nord|terminal)$/.test(t) ? 'dark' : 'default');
      try { global.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: theme }); } catch (e) {}
    }
    if (PF.setThemeBg) {
      try {
        var rgb = getComputedStyle(document.body).backgroundColor.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
        var bg = rgb ? '#' + rgb.slice(1).map(function (n) { return Number(n).toString(16).padStart(2, '0'); }).join('') : null;
        Promise.resolve(PF.setThemeBg(bg)).catch(function () {});
      } catch (e) {}
    }
  };
  App.prototype.loadTyporaThemes = async function () {
    var raw;
    try { raw = await PF.typoraRaw(); } catch (e) {}
    if (raw && raw.files) {
      this.typoraThemes = Object.create(null);
      Object.keys(raw.files).forEach(function (key) {
        if (key.indexOf('/') >= 0 || !/\.css$/.test(key) || /\.dark\.css$/.test(key)) return;
        try {
          this.typoraThemes[key.replace(/\.css$/, '')] = MF.Typora.compile(MF.Typora.resolve(raw.files[key], raw.files, key, 0));
        } catch (e) {}
      }, this);
    }
    this._typoraReady = true;
    this.applyTheme(this.settings.theme);
    this.buildThemeMenu();
    this.syncSettingsUI();
    this.refreshSettingsView();
  };
  App.prototype.themeName = function (t) {
    if (Object.prototype.hasOwnProperty.call(THEME_NAMES, t)) return THEME_NAMES[t];
    var name = t && t.indexOf('typora:') === 0 ? t.slice(7) : t;
    if (!name) return THEME_NAMES.light;
    var key = name.toLowerCase();
    return Object.prototype.hasOwnProperty.call(TYPORA_THEME_NAMES, key)
      ? TYPORA_THEME_NAMES[key] : name.charAt(0).toUpperCase() + name.slice(1);
  };
  App.prototype.toggleTheme = function () { this.toggleMenu('theme-menu', true); };

  App.prototype.makeThemeOption = function (value, colors) {
    var name = this.themeName(value);
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'theme-option'; btn.setAttribute('data-theme-value', value); btn.title = name;
    btn.setAttribute('role', 'menuitemradio');
    btn.tabIndex = -1;
    var swatch = document.createElement('span'); swatch.className = 'theme-swatch'; swatch.textContent = 'Aa';
    swatch.setAttribute('aria-hidden', 'true');
    if (colors) {
      ['--bg', '--fg', '--accent', '--bg-image'].forEach(function (name) {
        var color = colors[name];
        if (color) swatch.style.setProperty(name, color);
      });
    } else {
      swatch.setAttribute('data-preview-theme', value);
    }
    var label = document.createElement('span'); label.className = 'theme-name'; label.textContent = name;
    btn.appendChild(swatch); btn.appendChild(label);
    return btn;
  };
  App.prototype.buildThemeMenu = function () {
    var menu = byId('theme-menu'), grid = byId('theme-grid'), tg = byId('typora-theme-grid');
    var focused = document.activeElement;
    var focusedImport = tg.contains(focused) ? focused.getAttribute('data-theme-value') : null;
    var focusedFallback = focused === grid.firstElementChild && !menu.querySelector('.active');
    var self = this;
    if (!grid.firstElementChild) {
      Object.keys(THEME_NAMES).forEach(function (name) { grid.appendChild(self.makeThemeOption(name)); });
    }
    var typora = this.typoraThemes || {};
    var keys = Object.keys(typora);
    tg.replaceChildren();
    keys.forEach(function (key) { tg.appendChild(self.makeThemeOption('typora:' + key, typora[key])); });
    byId('typora-theme-section').classList.toggle('hidden', !keys.length);
    this.syncThemeMenu();
    if (this.openMenu === 'theme-menu') {
      this.positionMenu();
      if (focusedImport || focusedFallback) {
        var restored = Array.from(tg.children).find(function (btn) { return btn.getAttribute('data-theme-value') === focusedImport; });
        (restored || menu.querySelector('.active') || grid.firstElementChild).focus();
      }
    }
  };
  App.prototype.syncThemeMenu = function () {
    var current = this.themeForDisplay();
    var options = byId('theme-menu').querySelectorAll('[data-theme-value]');
    for (var i = 0; i < options.length; i++) {
      var active = options[i].getAttribute('data-theme-value') === current;
      options[i].classList.toggle('active', active);
      options[i].setAttribute('aria-checked', String(active));
    }
    var label = byId('theme-current');
    if (label) label.textContent = this.themeName(current);
  };

  /* ---------------- settings ---------------- */
  function validSettings(value) {
    if (!value || typeof value !== 'object') return null;
    var prototype = Object.getPrototypeOf(value);
    return (prototype === Object.prototype || prototype === null) && Object.keys(value).length ? value : null;
  }

  function normalizeSettings(raw) {
    var s = raw || {};
    var settings = Object.assign({}, DEFAULTS);
    Object.keys(DEFAULTS).forEach(function (k) {
      if (typeof DEFAULTS[k] === 'boolean' && typeof s[k] === 'boolean') settings[k] = s[k];
    });
    if (s.gfm === false) {
      ['tables', 'tasks', 'strike', 'autolink'].forEach(function (k) {
        if (typeof s[k] !== 'boolean') settings[k] = false;
      });
    }
    function boundedNumber(k, min, max) {
      var value = s[k];
      var number = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
      return Math.max(min, Math.min(max, number || DEFAULTS[k]));
    }
    settings.fontSize = boundedNumber('fontSize', 12, 32);
    settings.lineWidth = boundedNumber('lineWidth', 560, 1400);
    if (s.clickMode === 'double') settings.clickMode = 'double';
    if (typeof s.theme === 'string' && (Object.prototype.hasOwnProperty.call(THEME_NAMES, s.theme) || isTyporaTheme(s.theme))) settings.theme = s.theme;
    return settings;
  }

  function readDesktopSettings() {
    try { return validSettings(PF.loadSettingsSync()); } catch (e) { return null; }
  }

  App.prototype.loadSettings = function () {
    var raw = readDesktopSettings(), seed = false;
    if (!raw) {
      try { raw = validSettings(JSON.parse(localStorage.getItem('markflow.settings'))); } catch (e) {}
      seed = !!raw && PF.isElectron;
    }
    this.settings = normalizeSettings(raw);
    this._settingsBaseline = Object.assign({}, this.settings);
    this._settingsPending = new Map();
    this._settingsVersion = -1;
    this._settingsRequest = 0;
    if (raw) this.mirrorSettings();
    this._settingsSeed = seed;
    if (seed) this.saveSettings();
  };
  App.prototype.mirrorSettings = function () {
    try { localStorage.setItem('markflow.settings', JSON.stringify(this.settings)); } catch (e) {}
  };
  // Compare each key to its latest pending or confirmed value. A successful
  // receipt for line width cannot confirm a failed font size in another patch.
  function changedSettings(app) {
    return Object.keys(DEFAULTS).filter(key => {
      const pending = app._settingsPending.get(key);
      return app.settings[key] !== (pending ? pending.value : app._settingsBaseline[key]);
    });
  }
  function settingsWarning(app,failed) {
    const el = app.dom?.settings?.querySelector('#settings-error');
    if (el) el.hidden = !failed;
    if (failed) app.toast('偏好设置尚未写入磁盘，请检查配置目录权限后重试。','error');
  }
  App.prototype.saveSettings = function () {
    clearTimeout(this._settingsTimer);
    this._settingsTimer = null;
    this.mirrorSettings();
    if (!PF.isElectron) return;
    const keys = changedSettings(this);
    const seed = this._settingsSeed && !keys.length;
    if (!keys.length && !seed) {
      if (!this._settingsPending.size) settingsWarning(this,false);
      return this._settingsWrite;
    }
    var requestId = ++this._settingsRequest;
    var data = Object.assign({}, this.settings);
    for (var key of keys) this._settingsPending.set(key, { requestId: requestId, value: data[key] });
    return this._settingsWrite = PF.patchSettings({ data, changedKeys: keys, requestId, seed: !!seed })
      .catch(function () { return null; }).then(receipt => {
        var ok = receipt && receipt.ok && receipt.requestId === requestId;
        for (var key of keys) {
          if (this._settingsPending.get(key)?.requestId !== requestId) continue;
          this._settingsPending.delete(key);
          if (ok && receipt.version >= this._settingsVersion) this._settingsBaseline[key] = data[key];
        }
        if (ok) {
          this._settingsSeed = false;
          this.syncDesktopSettings(receipt);
        }
        if (requestId === this._settingsRequest) this._settingsWrite = null;
        if (!this._settingsPending.size && !this._settingsTimer) {
          settingsWarning(this,this._settingsSeed || changedSettings(this).length > 0);
        }
        return !!ok;
      });
  };
  App.prototype.hasPendingSettings = function () {
    return !!(this._settingsTimer || this._settingsWrite || this._settingsSeed ||
      (PF.isElectron && this._settingsPending && (this._settingsPending.size || changedSettings(this).length)));
  };
  App.prototype.flushSettings = async function () {
    if (!PF.isElectron || !this._settingsPending) return true;
    if (this._settingsTimer || !this._settingsPending.size) this.saveSettings();
    var timer;
    try {
      return await Promise.race([
        Promise.resolve(this._settingsWrite).then(ok => ok !== false && !this.hasPendingSettings()),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), 2000); })
      ]);
    } finally { clearTimeout(timer); }
  };
  App.prototype.syncDesktopSettings = function (receipt) {
    if (!receipt || receipt.version < this._settingsVersion) return;
    var settings = normalizeSettings(receipt.settings);
    var previous = this._settingsBaseline;
    var changed = Object.keys(settings).filter(function (k) {
      return settings[k] !== previous[k] && !this._settingsPending.has(k) && this.settings[k] === previous[k];
    }, this);
    this._settingsVersion = receipt.version;
    if (!changed.length) return;
    var syntaxChanged = changed.some(function (key) {
      return /^(tables|tasks|strike|autolink|mark|footnotes|math|frontmatter|html|sanitize)$/.test(key);
    });
    const apply = () => {
      for (const key of changed) this.settings[key] = previous[key] = settings[key];
      this.mirrorSettings();
      this.applySettings();
      if (changed.includes('theme')) this.applyTheme(this.settings.theme);
      if (changed.includes('recovery')) this.scheduleRecovery?.();
      if (changed.includes('autoSave')) this.scheduleAutoSave();
      if (changed.includes('autoSave') || changed.includes('recovery')) this.updateFileStatus();
      this.syncSettingsUI();
    };
    if (syntaxChanged) this.changeSyntax(apply);
    else {
      apply();
      this.refreshSettingsView(changed.includes('theme'));
    }
  };
  App.prototype.refreshSettingsView = function (theme = true) {
    // The live page is styled by CSS. Only Mermaid bakes colours into its SVG.
    if (theme) this.virt.forEachMounted((el,i) => {
      const b = this.doc.getBlock(i);
      if (i !== this.editor.editing && b?.type === 'code' && b.lang === 'mermaid') this.renderMermaid(el,b);
    });
    this.virt.invalidateAll();
  };
  App.prototype.applySettings = function () {
    var r = document.documentElement.style;
    r.setProperty('--font-size', this.settings.fontSize + 'px');
    r.setProperty('--line-width', this.settings.lineWidth + 'px');
    if (this.sourcePane?.active) this.sourcePane.layout();
    document.body.classList.toggle('focus-mode', !!this.settings.focusMode);
    document.body.classList.toggle('typewriter-mode', !!this.settings.typewriter);
    if (this.dom.toolbar) {
      this.dom.toolbar.classList.toggle('hidden', this.settings.showToolbar === false);
      this.dom.toolbar.classList.toggle('compact', this.settings.compactToolbar);
    }
    if (this.openMenu) this.positionMenu();
  };
  const sliders = { 'set-font':'fontSize', 'set-width':'lineWidth' };
  function showSlider(input) {
    document.querySelector('output[for="'+input.id+'"]').textContent = input.value + 'px';
    const fraction = (input.valueAsNumber - input.min)/(input.max - input.min);
    input.style.setProperty('--filled',fraction*100+'%');
  }

  // Both directions use the same keys. Recovery still owns its asynchronous
  // acknowledgement, and syntax changes still go through changeSyntax.
  const extensions = [...Object.keys(H.EXTENSION_PRESETS.extAll),'sanitize'];
  const switches = {
    'hide-recent':'hideRecent', recovery:'recovery', autosave:'autoSave',
    'smart-paste-spaces':'smartPasteSpaces', focus:'focusMode', typewriter:'typewriter',
    toolbar:'showToolbar', 'compact-toolbar':'compactToolbar',
    ...Object.fromEntries(extensions.map(key => [key,key]))
  };

  App.prototype.syncSettingsUI = function () {
    const s = this.settings;
    for (const [id,key] of Object.entries(sliders)) {
      const input = byId(id);
      input.value = s[key];
      showSlider(input);
    }
    for (const radio of this.dom.settings.querySelectorAll('input[name="click-mode"]'))
      radio.checked = radio.value === s.clickMode;
    for (const [id,key] of Object.entries(switches))
      byId('set-'+id).checked = s[key] ?? DEFAULTS[key];
    byId('set-sanitize').disabled = s.html === false;
    byId('sanitize-note').textContent = s.html === false ? '开启原始 HTML 渲染后可用。' : '渲染原始 HTML 时过滤不安全的内容。';
    this.syncExtensionPresets();
    this.syncThemeMenu();
    this.updateChrome();
  };
  App.prototype.syncExtensionPresets = function () {
    var s = this.settings;
    var presets = H.EXTENSION_PRESETS;
    Object.keys(presets).forEach(function (name) {
      var expected = presets[name];
      var active = Object.keys(expected).every(function (k) { return (s[k] !== false) === expected[k]; });
      var btn = document.querySelector('[data-act="' + name + '"]');
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  App.prototype.bindSettings = function () {
    const self = this, layer = this.dom.settings;
    for (const [id,key] of Object.entries(sliders)) {
      const input = byId(id);
      input.addEventListener('input', function () {
        self.settings[key] = input.valueAsNumber;
        showSlider(input);
        self.applySettings();
        self.virt.invalidateAll();
        clearTimeout(self._settingsTimer);
        self._settingsTimer = setTimeout(() => self.saveSettings(), 180);
      });
      input.addEventListener('change', () => self.saveSettings());
    }
    byId('recent-controls').hidden = !PF.isElectron;
    layer.addEventListener('change',({target}) => {
      if (target.name === 'click-mode' && target.checked) {
        this.settings.clickMode = target.value;
        return this.saveSettings();
      }
      if (target.type !== 'checkbox') return;
      const key = switches[target.id.slice(4)];
      if (!key || key === 'recovery' || target.checked === this.settings[key]) return;
      if (extensions.includes(key)) return this.setExtensions({[key]:target.checked});
      if (key === 'focusMode') return this.toggleFocusMode();
      if (key === 'typewriter') return this.toggleTypewriter();
      if (key === 'showToolbar') return this.toggleToolbar();
      this.settings[key] = target.checked;
      if (key === 'compactToolbar') this.applySettings();
      this.saveSettings();
      if (key === 'autoSave') {
        this.scheduleAutoSave();
        this.updateFileStatus();
      }
    });
  };

  App.prototype.confirmReset = async function () {
    const choice = await this.showDialog({
      title:'恢复默认设置？',
      message:byId('settings-reset-note').textContent,
      tone:'warning',icon:'i-settings',keepPanel:true,
      buttons:[{id:'cancel',label:'取消',default:true},{id:'reset',label:'恢复默认设置',primary:true}]
    });
    return choice === 'reset' && this.resetSettings();
  };
  App.prototype.resetSettings = function () {
    const ok = this.changeSyntax(() => {
      this.settings = Object.assign({}, DEFAULTS, {hideRecent:this.settings.hideRecent});
      this.saveSettings();
      this.scheduleAutoSave();
      this.applyTheme(this.settings.theme);
      this.applySettings();
      this.syncSettingsUI();
    });
    if (ok) this.toast('已恢复默认设置');
    return ok;
  };
  App.prototype.setExtensions = function (map) {
    const ok = this.changeSyntax(() => {
      Object.assign(this.settings, map);
      this.saveSettings();
      this.syncSettingsUI();
    });
    if (!ok) this.syncSettingsUI();
    return ok;
  };
})(typeof window !== 'undefined' ? window : globalThis);
