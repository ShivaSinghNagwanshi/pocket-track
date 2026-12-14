/**
 * PocketTrack: Student Multi-Account Ledger
 * Frontend SPA Controller
 */

const CATEGORIES = {
  expense: [
    { id: 'Food & Canteen', icon: 'fa-utensils', color: '#D97706' },
    { id: 'College & Academics', icon: 'fa-graduation-cap', color: '#0F766E' },
    { id: 'Transport & Metro', icon: 'fa-bus', color: '#0369A1' },
    { id: 'Entertainment & Hangouts', icon: 'fa-film', color: '#9333EA' },
    { id: 'Online Shopping', icon: 'fa-bag-shopping', color: '#BE123C' },
    { id: 'Recharge & Bills', icon: 'fa-bolt', color: '#CA8A04' },
    { id: 'Hostel & Rent', icon: 'fa-house', color: '#0D9488' },
    { id: 'Other Expense', icon: 'fa-ellipsis', color: '#6B7280' }
  ],
  income: [
    { id: 'Pocket Money', icon: 'fa-wallet', color: '#15803D' },
    { id: 'Internship / Stipend', icon: 'fa-laptop-code', color: '#0369A1' },
    { id: 'Gifts & Cash', icon: 'fa-gift', color: '#0F766E' },
    { id: 'Other Income', icon: 'fa-plus', color: '#6B7280' }
  ]
};

class PocketTrackApp {
  constructor() {
    this.currentView = 'dashboard';
    this.chart = null;
    this.chartType = 'doughnut';
    this.chartFilterAccount = 'all';
    this.deferredInstallPrompt = null;
    this.lastFocusedElement = null;

    // Auth & OTP State
    this.token = localStorage.getItem('pt_jwt_token') || null;
    this.user = this.safeParseJSON(localStorage.getItem('pt_user'));
    this.authMode = 'login'; // 'login' | 'signup'
    this.loginMethod = 'password'; // 'password' | 'otp'
    this.loginOtpRequested = false;
    this.signupStep = 1; // 1 | 2
    this.cooldownTimers = { login: null, signup: null };

    // Preferences
    this.currency = localStorage.getItem('pt_currency') || (this.user && this.user.defaultCurrency) || '₹';
    this.theme = localStorage.getItem('pt_theme') || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

    // Data & UI State
    this.transactions = [];
    this.summary = {
      upiBalance: 0,
      cashBalance: 0,
      totalBalance: 0,
      totalPocketMoney: 0,
      totalSpent: 0,
      remainingPocketMoney: 0,
      spendRatio: 0,
      categoryBreakdown: {}
    };
    this.displayedBalances = { upi: 0, cash: 0, pocket: 0 };
    this.dataStatus = 'loading'; // 'loading' | 'ready' | 'error'

    this.filters = {
      account: 'all',
      type: 'all',
      category: 'all',
      search: '',
      sort: 'date-desc'
    };

    this.cacheDOM();
    this.initTheme();
    this.bindEvents();
    this.setupOtpGrid(this.loginOtpGrid);
    this.setupOtpGrid(this.signupOtpGrid);
    this.updateUserUI();
    this.populateCategoryOptions('expense');
    this.populateFilterCategories();
    this.setDefaultDate();
    this.updateHeaderDate();
    this.initPWA();
    this.checkCloudStatus();
    this.initSession();
  }

  safeParseJSON(str) {
    try {
      return str ? JSON.parse(str) : null;
    } catch {
      return null;
    }
  }

  cacheDOM() {
    this.views = {
      dashboard: document.getElementById('viewDashboard'),
      add: document.getElementById('viewAdd'),
      transfer: document.getElementById('viewTransfer'),
      analytics: document.getElementById('viewAnalytics'),
      history: document.getElementById('viewHistory'),
      settings: document.getElementById('viewSettings')
    };

    // Header & Context
    this.brandHomeBtn = document.getElementById('brandHomeBtn');
    this.themeToggleBtn = document.getElementById('themeToggleBtn');
    this.themeIcon = document.getElementById('themeIcon');
    this.mobileSettingsBtn = document.getElementById('mobileSettingsBtn');
    this.authBtn = document.getElementById('authBtn');
    this.authBtnText = document.getElementById('authBtnText');
    this.cloudStatusDot = document.getElementById('cloudStatusDot');
    this.cloudStatusText = document.getElementById('cloudStatusText');
    this.userWelcomeText = document.getElementById('userWelcomeText');
    this.headerDateDisplay = document.getElementById('headerDateDisplay');
    this.activeCurrencyDisplay = document.getElementById('activeCurrencyDisplay');

    // Dashboard
    this.dashboardLoadingState = document.getElementById('dashboardLoadingState');
    this.dashboardErrorState = document.getElementById('dashboardErrorState');
    this.dashboardErrorText = document.getElementById('dashboardErrorText');
    this.retryDashboardBtn = document.getElementById('retryDashboardBtn');
    this.dashboardCardsGrid = document.getElementById('dashboardCardsGrid');
    this.dashboardEmptyNotice = document.getElementById('dashboardEmptyNotice');
    this.statUpiBalance = document.getElementById('statUpiBalance');
    this.statCashBalance = document.getElementById('statCashBalance');
    this.statPocketMoneyTotal = document.getElementById('statPocketMoneyTotal');

    // Record Form
    this.transactionForm = document.getElementById('transactionForm');
    this.txTypeSegment = document.getElementById('txTypeSegment');
    this.txType = document.getElementById('txType');
    this.txAccount = document.getElementById('txAccount');
    this.btnTypeExpense = document.getElementById('btnTypeExpense');
    this.btnTypeIncome = document.getElementById('btnTypeIncome');
    this.accountLabelUPI = document.getElementById('accountLabelUPI');
    this.accountLabelCash = document.getElementById('accountLabelCash');
    this.txTitle = document.getElementById('txTitle');
    this.txAmount = document.getElementById('txAmount');
    this.amountSymbolPrefix = document.getElementById('amountSymbolPrefix');
    this.txCategory = document.getElementById('txCategory');
    this.txDate = document.getElementById('txDate');
    this.txNotes = document.getElementById('txNotes');
    this.submitBtn = document.getElementById('submitBtn');
    this.submitBtnText = document.getElementById('submitBtnText');

    // Transfer Form
    this.transferForm = document.getElementById('transferForm');
    this.transferFrom = document.getElementById('transferFrom');
    this.transferTo = document.getElementById('transferTo');
    this.transferAmount = document.getElementById('transferAmount');
    this.transferCurrencyPrefix = document.getElementById('transferCurrencyPrefix');
    this.transferNotes = document.getElementById('transferNotes');
    this.transferSubmitBtn = document.getElementById('transferSubmitBtn');

    // Analytics
    this.analyticsLoadingState = document.getElementById('analyticsLoadingState');
    this.analyticsErrorState = document.getElementById('analyticsErrorState');
    this.retryAnalyticsBtn = document.getElementById('retryAnalyticsBtn');
    this.analyticsContentGrid = document.getElementById('analyticsContentGrid');
    this.expenseChartCanvas = document.getElementById('expenseChart');
    this.chartCenterOverlay = document.getElementById('chartCenterOverlay');
    this.chartCenterAmount = document.getElementById('chartCenterAmount');
    this.chartCenterSubtext = document.getElementById('chartCenterSubtext');
    this.noDataChart = document.getElementById('noDataChart');
    this.categoryLeaderboard = document.getElementById('categoryLeaderboard');
    this.chartCategoryCount = document.getElementById('chartCategoryCount');
    this.chartFilterAll = document.getElementById('chartFilterAll');
    this.chartFilterUPI = document.getElementById('chartFilterUPI');
    this.chartFilterCash = document.getElementById('chartFilterCash');
    this.chartViewDonut = document.getElementById('chartViewDonut');
    this.chartViewBar = document.getElementById('chartViewBar');
    this.exportCsvBtn = document.getElementById('exportCsvBtn');

    // Passbook
    this.searchInput = document.getElementById('searchInput');
    this.clearSearchBtn = document.getElementById('clearSearchBtn');
    this.tabFilterAll = document.getElementById('tabFilterAll');
    this.tabFilterUPI = document.getElementById('tabFilterUPI');
    this.tabFilterCash = document.getElementById('tabFilterCash');
    this.filterCategory = document.getElementById('filterCategory');
    this.filterType = document.getElementById('filterType');
    this.filterSort = document.getElementById('filterSort');
    this.txCountBadge = document.getElementById('txCountBadge');
    this.historyLoadingState = document.getElementById('historyLoadingState');
    this.historyErrorState = document.getElementById('historyErrorState');
    this.retryHistoryBtn = document.getElementById('retryHistoryBtn');
    this.transactionList = document.getElementById('transactionList');
    this.emptyState = document.getElementById('emptyState');
    this.emptyStateTitle = document.getElementById('emptyStateTitle');
    this.emptyStateDesc = document.getElementById('emptyStateDesc');
    this.clearAllFiltersBtn = document.getElementById('clearAllFiltersBtn');

    // Settings
    this.settingsUserAvatarLetter = document.getElementById('settingsUserAvatarLetter');
    this.settingsUserName = document.getElementById('settingsUserName');
    this.settingsUserEmail = document.getElementById('settingsUserEmail');
    this.settingsAuthActionBtn = document.getElementById('settingsAuthActionBtn');
    this.settingsLogoutBtn = document.getElementById('settingsLogoutBtn');
    this.currencySelector = document.getElementById('currencySelector');
    this.settingsInstallBtn = document.getElementById('settingsInstallBtn');
    this.settingsDbStatus = document.getElementById('settingsDbStatus');
    this.settingsDbDesc = document.getElementById('settingsDbDesc');
    this.footerDbLabel = document.getElementById('footerDbLabel');

    // Auth Modal
    this.authModal = document.getElementById('authModal');
    this.authModalContent = document.getElementById('authModalContent');
    this.closeAuthModalBtn = document.getElementById('closeAuthModalBtn');
    this.authTabSegment = document.getElementById('authTabSegment');
    this.tabAuthLogin = document.getElementById('tabAuthLogin');
    this.tabAuthSignup = document.getElementById('tabAuthSignup');
    this.authErrorAlert = document.getElementById('authErrorAlert');
    this.authErrorMsg = document.getElementById('authErrorMsg');
    this.authInfoAlert = document.getElementById('authInfoAlert');
    this.authInfoMsg = document.getElementById('authInfoMsg');

    // Login Panel
    this.authLoginPanel = document.getElementById('authLoginPanel');
    this.loginMethodPasswordBtn = document.getElementById('loginMethodPasswordBtn');
    this.loginMethodOtpBtn = document.getElementById('loginMethodOtpBtn');
    this.loginForm = document.getElementById('loginForm');
    this.loginEmail = document.getElementById('loginEmail');
    this.loginPasswordField = document.getElementById('loginPasswordField');
    this.loginPassword = document.getElementById('loginPassword');
    this.loginOtpSection = document.getElementById('loginOtpSection');
    this.loginOtpGrid = document.getElementById('loginOtpGrid');
    this.loginResendOtpBtn = document.getElementById('loginResendOtpBtn');
    this.loginEditEmailBtn = document.getElementById('loginEditEmailBtn');
    this.loginSubmitBtn = document.getElementById('loginSubmitBtn');
    this.loginSubmitText = document.getElementById('loginSubmitText');
    this.continueGuestBtn = document.getElementById('continueGuestBtn');

    // Signup Panel
    this.authSignupPanel = document.getElementById('authSignupPanel');
    this.signupForm = document.getElementById('signupForm');
    this.signupStep1Fields = document.getElementById('signupStep1Fields');
    this.signupName = document.getElementById('signupName');
    this.signupEmail = document.getElementById('signupEmail');
    this.signupPassword = document.getElementById('signupPassword');
    this.signupStep2Otp = document.getElementById('signupStep2Otp');
    this.signupOtpTargetEmail = document.getElementById('signupOtpTargetEmail');
    this.signupOtpGrid = document.getElementById('signupOtpGrid');
    this.signupResendOtpBtn = document.getElementById('signupResendOtpBtn');
    this.signupBackStepBtn = document.getElementById('signupBackStepBtn');
    this.signupSubmitBtn = document.getElementById('signupSubmitBtn');
    this.signupSubmitText = document.getElementById('signupSubmitText');

    // Install Modal
    this.installAppBtn = document.getElementById('installAppBtn');
    this.installModal = document.getElementById('installModal');
    this.installModalContent = document.getElementById('installModalContent');
    this.closeInstallModalBtn = document.getElementById('closeInstallModalBtn');
    this.dismissInstallModalBtn = document.getElementById('dismissInstallModalBtn');
    this.nativeInstallPromptBox = document.getElementById('nativeInstallPromptBox');
    this.triggerNativeInstallBtn = document.getElementById('triggerNativeInstallBtn');

    this.toastContainer = document.getElementById('toastContainer');
  }

  bindEvents() {
    // Navigation buttons (top + mobile bottom + quick jumps)
    document.querySelectorAll('[data-view]').forEach((btn) => {
      btn.addEventListener('click', () => this.switchView(btn.dataset.view));
    });
    document.querySelectorAll('[data-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const opts = btn.dataset.type ? { type: btn.dataset.type } : {};
        this.switchView(btn.dataset.jump, opts);
      });
    });

    if (this.brandHomeBtn) this.brandHomeBtn.addEventListener('click', () => this.switchView('dashboard'));
    if (this.mobileSettingsBtn) this.mobileSettingsBtn.addEventListener('click', () => this.switchView('settings'));
    if (this.themeToggleBtn) this.themeToggleBtn.addEventListener('click', () => this.toggleTheme());

    // Retries
    if (this.retryDashboardBtn) this.retryDashboardBtn.addEventListener('click', () => this.fetchTransactions());
    if (this.retryAnalyticsBtn) this.retryAnalyticsBtn.addEventListener('click', () => this.fetchTransactions());
    if (this.retryHistoryBtn) this.retryHistoryBtn.addEventListener('click', () => this.fetchTransactions());

    // Currency
    if (this.currencySelector) {
      this.currencySelector.addEventListener('change', (e) => {
        this.currency = e.target.value;
        localStorage.setItem('pt_currency', this.currency);
        this.updateUserUI();
        this.render();
        this.showToast(`Currency updated to ${this.currency}`, 'info');
      });
    }

    // Record Form
    if (this.btnTypeExpense) this.btnTypeExpense.addEventListener('click', () => this.setType('expense'));
    if (this.btnTypeIncome) this.btnTypeIncome.addEventListener('click', () => this.setType('income'));
    document.querySelectorAll('input[name="txAccountRadio"]').forEach((radio) => {
      radio.addEventListener('change', (e) => this.setAccount(e.target.value));
    });
    document.querySelectorAll('.preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        this.applyPreset(chip.dataset);
      });
    });
    if (this.transactionForm) this.transactionForm.addEventListener('submit', (e) => this.handleTransactionSubmit(e));

    // Transfer Form (auto-pair opposite account when changed)
    if (this.transferFrom && this.transferTo) {
      this.transferFrom.addEventListener('change', () => {
        this.transferTo.value = this.transferFrom.value === 'UPI' ? 'Cash' : 'UPI';
      });
      this.transferTo.addEventListener('change', () => {
        this.transferFrom.value = this.transferTo.value === 'UPI' ? 'Cash' : 'UPI';
      });
    }
    if (this.transferForm) this.transferForm.addEventListener('submit', (e) => this.handleTransferSubmit(e));

    // Passbook Filters
    if (this.searchInput) {
      this.searchInput.addEventListener('input', (e) => {
        this.filters.search = e.target.value.toLowerCase().trim();
        if (this.clearSearchBtn) this.clearSearchBtn.classList.toggle('hidden', !this.filters.search);
        this.renderHistoryList();
      });
    }
    if (this.clearSearchBtn) {
      this.clearSearchBtn.addEventListener('click', () => {
        this.searchInput.value = '';
        this.filters.search = '';
        this.clearSearchBtn.classList.add('hidden');
        this.renderHistoryList();
      });
    }
    if (this.clearAllFiltersBtn) {
      this.clearAllFiltersBtn.addEventListener('click', () => this.resetPassbookFilters());
    }
    if (this.tabFilterAll) this.tabFilterAll.addEventListener('click', () => this.setHistoryAccountFilter('all'));
    if (this.tabFilterUPI) this.tabFilterUPI.addEventListener('click', () => this.setHistoryAccountFilter('UPI'));
    if (this.tabFilterCash) this.tabFilterCash.addEventListener('click', () => this.setHistoryAccountFilter('Cash'));
    if (this.filterCategory) {
      this.filterCategory.addEventListener('change', (e) => {
        this.filters.category = e.target.value;
        this.renderHistoryList();
      });
    }
    if (this.filterType) {
      this.filterType.addEventListener('change', (e) => {
        this.filters.type = e.target.value;
        this.renderHistoryList();
      });
    }
    if (this.filterSort) {
      this.filterSort.addEventListener('change', (e) => {
        this.filters.sort = e.target.value;
        this.renderHistoryList();
      });
    }

    // Analytics Filters
    if (this.chartFilterAll) this.chartFilterAll.addEventListener('click', () => this.setChartAccountFilter('all'));
    if (this.chartFilterUPI) this.chartFilterUPI.addEventListener('click', () => this.setChartAccountFilter('UPI'));
    if (this.chartFilterCash) this.chartFilterCash.addEventListener('click', () => this.setChartAccountFilter('Cash'));
    if (this.chartViewDonut) this.chartViewDonut.addEventListener('click', () => this.setChartView('doughnut'));
    if (this.chartViewBar) this.chartViewBar.addEventListener('click', () => this.setChartView('bar'));
    if (this.exportCsvBtn) this.exportCsvBtn.addEventListener('click', () => this.exportToCSV());

    // Auth Modal & Triggers
    if (this.authBtn) this.authBtn.addEventListener('click', () => this.openAuthModal('login'));
    if (this.settingsAuthActionBtn) this.settingsAuthActionBtn.addEventListener('click', () => this.openAuthModal('login'));
    if (this.settingsLogoutBtn) this.settingsLogoutBtn.addEventListener('click', () => this.signOut());
    if (this.closeAuthModalBtn) this.closeAuthModalBtn.addEventListener('click', () => this.closeAuthModal());
    if (this.continueGuestBtn) this.continueGuestBtn.addEventListener('click', () => this.closeAuthModal());

    if (this.tabAuthLogin) this.tabAuthLogin.addEventListener('click', () => this.setAuthMode('login'));
    if (this.tabAuthSignup) this.tabAuthSignup.addEventListener('click', () => this.setAuthMode('signup'));

    if (this.loginMethodPasswordBtn) this.loginMethodPasswordBtn.addEventListener('click', () => this.setLoginMethod('password'));
    if (this.loginMethodOtpBtn) this.loginMethodOtpBtn.addEventListener('click', () => this.setLoginMethod('otp'));
    if (this.loginEditEmailBtn) {
      this.loginEditEmailBtn.addEventListener('click', () => {
        this.loginOtpRequested = false;
        this.clearOtpGrid(this.loginOtpGrid);
        this.updateAuthUI();
      });
    }
    if (this.loginResendOtpBtn) this.loginResendOtpBtn.addEventListener('click', () => this.requestLoginOtp());
    if (this.loginForm) this.loginForm.addEventListener('submit', (e) => this.handleLoginSubmit(e));

    if (this.signupBackStepBtn) {
      this.signupBackStepBtn.addEventListener('click', () => {
        this.signupStep = 1;
        this.clearOtpGrid(this.signupOtpGrid);
        this.updateAuthUI();
      });
    }
    if (this.signupResendOtpBtn) this.signupResendOtpBtn.addEventListener('click', () => this.requestSignupOtp());
    if (this.signupForm) this.signupForm.addEventListener('submit', (e) => this.handleSignupSubmit(e));

    // Modal backdrop click
    if (this.authModal) {
      this.authModal.addEventListener('click', (e) => {
        if (e.target === this.authModal) this.closeAuthModal();
      });
    }
    if (this.installModal) {
      this.installModal.addEventListener('click', (e) => {
        if (e.target === this.installModal) this.closeInstallModal();
      });
    }

    // Install Modal Triggers
    if (this.installAppBtn) this.installAppBtn.addEventListener('click', () => this.openInstallModal());
    if (this.settingsInstallBtn) this.settingsInstallBtn.addEventListener('click', () => this.openInstallModal());
    if (this.closeInstallModalBtn) this.closeInstallModalBtn.addEventListener('click', () => this.closeInstallModal());
    if (this.dismissInstallModalBtn) this.dismissInstallModalBtn.addEventListener('click', () => this.closeInstallModal());

    // Keyboard Shortcuts
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.switchView('history');
        if (this.searchInput) this.searchInput.focus();
      } else if (e.key === 'Escape') {
        if (this.authModal && !this.authModal.classList.contains('hidden')) this.closeAuthModal();
        if (this.installModal && !this.installModal.classList.contains('hidden')) this.closeInstallModal();
      }
    });
  }

  // ==========================================
  // NAVIGATION
  // ==========================================
  switchView(viewName, options = {}) {
    if (!this.views[viewName]) return;
    this.currentView = viewName;

    Object.entries(this.views).forEach(([key, el]) => {
      if (!el) return;
      el.classList.toggle('active-view', key === viewName);
    });

    document.querySelectorAll('[data-view]').forEach((btn) => {
      const isMatch = btn.dataset.view === viewName;
      btn.classList.toggle('nav-active', isMatch);
      if (isMatch) {
        btn.setAttribute('aria-current', 'page');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    if (viewName === 'add' && options.type) {
      this.setType(options.type);
    }
    if (viewName === 'analytics') {
      this.renderChart();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ==========================================
  // SESSION & API CLIENT
  // ==========================================
  getAuthHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (this.token) headers['Authorization'] = `Bearer ${this.token}`;
    return headers;
  }

  async initSession() {
    if (this.token) {
      try {
        const res = await fetch('/api/auth/me', { headers: this.getAuthHeaders() });
        const data = await res.json();
        if (res.ok && data.success && data.user) {
          this.user = data.user;
          localStorage.setItem('pt_user', JSON.stringify(this.user));
        } else {
          this.token = null;
          this.user = null;
          localStorage.removeItem('pt_jwt_token');
          localStorage.removeItem('pt_user');
        }
      } catch {
        // Keep existing cached user if offline
      }
      this.updateUserUI();
    }
    await this.fetchTransactions();
  }

  async checkCloudStatus() {
    try {
      const res = await fetch('/api/status');
      const data = await res.json();
      const connected = Boolean(data.connected);
      const label = connected ? 'Neon Postgres' : 'Local Fallback';
      const dotColor = connected ? 'var(--cash)' : '#D97706';

      if (this.cloudStatusDot) this.cloudStatusDot.style.backgroundColor = dotColor;
      if (this.cloudStatusText) this.cloudStatusText.textContent = label;
      if (this.settingsDbStatus) {
        this.settingsDbStatus.textContent = label;
        this.settingsDbStatus.style.color = dotColor;
      }
      if (this.settingsDbDesc) {
        this.settingsDbDesc.textContent = connected
          ? 'Your ledger entries are synced with Neon Postgres.'
          : 'Running in local fallback mode until Neon Postgres is configured.';
      }
      if (this.footerDbLabel) this.footerDbLabel.textContent = label;
    } catch {
      if (this.cloudStatusText) this.cloudStatusText.textContent = 'Offline';
    }
  }

  setDataStatus(status, errorMsg = '') {
    this.dataStatus = status;
    const isLoading = status === 'loading';
    const isError = status === 'error';
    const isReady = status === 'ready';

    if (this.dashboardLoadingState) this.dashboardLoadingState.classList.toggle('hidden', !isLoading);
    if (this.dashboardErrorState) this.dashboardErrorState.classList.toggle('hidden', !isError);
    if (this.dashboardErrorText && errorMsg) this.dashboardErrorText.textContent = errorMsg;
    if (this.dashboardCardsGrid) this.dashboardCardsGrid.classList.toggle('hidden', !isReady);

    if (this.historyLoadingState) this.historyLoadingState.classList.toggle('hidden', !isLoading);
    if (this.historyErrorState) this.historyErrorState.classList.toggle('hidden', !isError);
    if (this.transactionList) this.transactionList.classList.toggle('hidden', !isReady);

    if (this.analyticsLoadingState) this.analyticsLoadingState.classList.toggle('hidden', !isLoading);
    if (this.analyticsErrorState) this.analyticsErrorState.classList.toggle('hidden', !isError);
    if (this.analyticsContentGrid) this.analyticsContentGrid.classList.toggle('hidden', !isReady);
  }

  async fetchTransactions() {
    this.setDataStatus('loading');
    try {
      const res = await fetch('/api/transactions', { headers: this.getAuthHeaders() });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to load transactions.');
      }
      this.transactions = data.transactions || [];
      this.summary = data.summary || this.summary;
      this.setDataStatus('ready');
      this.render();
    } catch (err) {
      this.setDataStatus('error', err.message || 'Could not reach the server.');
    }
  }

  async handleTransactionSubmit(e) {
    e.preventDefault();
    const title = this.txTitle.value.trim();
    const amount = parseFloat(this.txAmount.value);
    const type = this.txType.value;
    const account = this.txAccount.value;
    const category = this.txCategory.value;
    const date = this.txDate.value;
    const notes = this.txNotes.value.trim();

    if (!title || isNaN(amount) || amount <= 0) {
      this.showToast('Enter a valid description and amount.', 'error');
      return;
    }

    this.setButtonLoading(this.submitBtn, true, 'Saving...');
    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({ title, amount, type, account, category, date, notes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to save transaction.');
      }

      this.transactions.unshift(data.transaction);
      this.summary = data.summary;
      this.transactionForm.reset();
      this.setDefaultDate();
      this.setType('expense');
      this.setAccount('UPI');
      this.setDataStatus('ready');
      this.render();

      const msg = type === 'income' ? `Pocket money added to ${account}.` : `Expense recorded from ${account}.`;
      this.showToast(msg, 'success');
      setTimeout(() => this.switchView('dashboard'), 250);
    } catch (err) {
      this.showToast(err.message || 'Network error saving transaction.', 'error');
    } finally {
      const label = this.txType.value === 'income' ? 'Add Pocket Money' : 'Record Expense';
      this.setButtonLoading(this.submitBtn, false, label);
    }
  }

  async handleTransferSubmit(e) {
    e.preventDefault();
    const fromAccount = this.transferFrom.value;
    const toAccount = this.transferTo.value;
    const amount = parseFloat(this.transferAmount.value);
    const notes = this.transferNotes.value.trim();

    if (isNaN(amount) || amount <= 0) {
      this.showToast('Enter a valid transfer amount.', 'error');
      return;
    }
    if (fromAccount === toAccount) {
      this.showToast('Source and destination accounts must differ.', 'error');
      return;
    }

    this.setButtonLoading(this.transferSubmitBtn, true, 'Transferring...');
    try {
      const res = await fetch('/api/transactions/transfer', {
        method: 'POST',
        headers: this.getAuthHeaders(),
        body: JSON.stringify({ fromAccount, toAccount, amount, notes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Transfer failed.');
      }

      (data.transactions || []).forEach((t) => this.transactions.unshift(t));
      this.summary = data.summary;
      this.transferForm.reset();
      this.transferFrom.value = 'UPI';
      this.transferTo.value = 'Cash';
      this.setDataStatus('ready');
      this.render();
      this.showToast(`Transferred ${this.formatCurrency(amount)} from ${fromAccount} to ${toAccount}.`, 'success');
      setTimeout(() => this.switchView('dashboard'), 250);
    } catch (err) {
      this.showToast(err.message || 'Network error executing transfer.', 'error');
    } finally {
      this.setButtonLoading(this.transferSubmitBtn, false, 'Complete Transfer');
    }
  }

  async deleteTransaction(id) {
    if (!confirm('Delete this transaction permanently?')) return;
    try {
      const res = await fetch(`/api/transactions/${id}`, {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete transaction.');
      }
      this.transactions = this.transactions.filter((t) => t._id !== id && t.id !== id);
      this.summary = data.summary;
      this.render();
      this.showToast('Transaction deleted.', 'info');
    } catch (err) {
      this.showToast(err.message || 'Error deleting transaction.', 'error');
    }
  }

  // ==========================================
  // AUTH & OTP MODAL FLOWS
  // ==========================================
  openAuthModal(mode = 'login') {
    if (!this.authModal) return;
    this.lastFocusedElement = document.activeElement;
    this.authMode = mode;
    this.loginOtpRequested = false;
    this.signupStep = 1;
    this.clearAuthAlerts();
    this.updateAuthUI();

    this.authModal.classList.remove('hidden');
    requestAnimationFrame(() => {
      this.authModalContent.classList.remove('scale-95', 'opacity-0');
      this.authModalContent.classList.add('scale-100', 'opacity-100');
    });
    if (this.closeAuthModalBtn) this.closeAuthModalBtn.focus();
  }

  closeAuthModal() {
    if (!this.authModal) return;
    this.authModalContent.classList.remove('scale-100', 'opacity-100');
    this.authModalContent.classList.add('scale-95', 'opacity-0');
    setTimeout(() => {
      this.authModal.classList.add('hidden');
      if (this.lastFocusedElement && typeof this.lastFocusedElement.focus === 'function') {
        this.lastFocusedElement.focus();
      }
    }, 150);
  }

  setAuthMode(mode) {
    this.authMode = mode;
    this.clearAuthAlerts();
    this.updateAuthUI();
  }

  setLoginMethod(method) {
    this.loginMethod = method;
    this.loginOtpRequested = false;
    this.clearAuthAlerts();
    this.clearOtpGrid(this.loginOtpGrid);
    this.updateAuthUI();
  }

  updateAuthUI() {
    const isLogin = this.authMode === 'login';
    if (this.authTabSegment) this.authTabSegment.dataset.activeIndex = isLogin ? '0' : '1';
    if (this.tabAuthLogin) this.tabAuthLogin.setAttribute('aria-selected', String(isLogin));
    if (this.tabAuthSignup) this.tabAuthSignup.setAttribute('aria-selected', String(!isLogin));

    if (this.authLoginPanel) this.authLoginPanel.classList.toggle('hidden', !isLogin);
    if (this.authSignupPanel) this.authSignupPanel.classList.toggle('hidden', isLogin);

    // Login method UI
    const isOtpLogin = this.loginMethod === 'otp';
    if (this.loginMethodPasswordBtn && this.loginMethodOtpBtn) {
      this.loginMethodPasswordBtn.classList.toggle('ledger-surface', !isOtpLogin);
      this.loginMethodPasswordBtn.classList.toggle('font-bold', !isOtpLogin);
      this.loginMethodPasswordBtn.style.color = !isOtpLogin ? 'var(--text-primary)' : 'var(--text-muted)';

      this.loginMethodOtpBtn.classList.toggle('ledger-surface', isOtpLogin);
      this.loginMethodOtpBtn.classList.toggle('font-bold', isOtpLogin);
      this.loginMethodOtpBtn.style.color = isOtpLogin ? 'var(--text-primary)' : 'var(--text-muted)';
    }

    if (this.loginPasswordField) this.loginPasswordField.classList.toggle('hidden', isOtpLogin);
    if (this.loginPassword) this.loginPassword.required = !isOtpLogin;
    if (this.loginOtpSection) this.loginOtpSection.classList.toggle('hidden', !(isOtpLogin && this.loginOtpRequested));
    if (this.loginEmail) this.loginEmail.readOnly = isOtpLogin && this.loginOtpRequested;

    if (this.loginSubmitText) {
      if (!isOtpLogin) {
        this.loginSubmitText.textContent = 'Sign In';
      } else {
        this.loginSubmitText.textContent = this.loginOtpRequested ? 'Verify & Sign In' : 'Send Sign-In Code';
      }
    }

    // Signup step UI
    const isSignupStep2 = this.signupStep === 2;
    if (this.signupStep1Fields) this.signupStep1Fields.classList.toggle('hidden', isSignupStep2);
    if (this.signupStep2Otp) this.signupStep2Otp.classList.toggle('hidden', !isSignupStep2);
    if (this.signupSubmitText) {
      this.signupSubmitText.textContent = isSignupStep2 ? 'Verify & Create Account' : 'Send Verification Code';
    }
  }

  clearAuthAlerts() {
    if (this.authErrorAlert) this.authErrorAlert.classList.add('hidden');
    if (this.authInfoAlert) this.authInfoAlert.classList.add('hidden');
  }

  showAuthError(msg) {
    if (this.authInfoAlert) this.authInfoAlert.classList.add('hidden');
    if (this.authErrorAlert && this.authErrorMsg) {
      this.authErrorMsg.textContent = msg;
      this.authErrorAlert.classList.remove('hidden');
    }
  }

  showAuthInfo(msg) {
    if (this.authErrorAlert) this.authErrorAlert.classList.add('hidden');
    if (this.authInfoAlert && this.authInfoMsg) {
      this.authInfoMsg.textContent = msg;
      this.authInfoAlert.classList.remove('hidden');
    }
  }

  setupOtpGrid(gridEl) {
    if (!gridEl) return;
    const inputs = Array.from(gridEl.querySelectorAll('.otp-box'));
    inputs.forEach((input, idx) => {
      input.addEventListener('input', (e) => {
        const digit = e.target.value.replace(/\D/g, '').slice(-1);
        e.target.value = digit;
        if (digit && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
      });

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && !e.target.value && idx > 0) {
          inputs[idx - 1].focus();
        } else if (e.key === 'ArrowLeft' && idx > 0) {
          inputs[idx - 1].focus();
        } else if (e.key === 'ArrowRight' && idx < inputs.length - 1) {
          inputs[idx + 1].focus();
        }
      });

      input.addEventListener('paste', (e) => {
        e.preventDefault();
        const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
        if (!pasted) return;
        pasted.split('').forEach((ch, i) => {
          if (inputs[i]) inputs[i].value = ch;
        });
        const focusIdx = Math.min(pasted.length, inputs.length) - 1;
        if (inputs[focusIdx]) inputs[focusIdx].focus();
      });
    });
  }

  getOtpValue(gridEl) {
    if (!gridEl) return '';
    return Array.from(gridEl.querySelectorAll('.otp-box')).map((i) => i.value.trim()).join('');
  }

  clearOtpGrid(gridEl) {
    if (!gridEl) return;
    gridEl.querySelectorAll('.otp-box').forEach((i) => { i.value = ''; });
  }

  startResendCooldown(key, btn) {
    if (!btn) return;
    if (this.cooldownTimers[key]) clearInterval(this.cooldownTimers[key]);
    let remaining = 30;
    btn.disabled = true;
    btn.textContent = `Resend in ${remaining}s`;

    this.cooldownTimers[key] = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(this.cooldownTimers[key]);
        this.cooldownTimers[key] = null;
        btn.disabled = false;
        btn.textContent = 'Resend Code';
      } else {
        btn.textContent = `Resend in ${remaining}s`;
      }
    }, 1000);
  }

  async handleLoginSubmit(e) {
    e.preventDefault();
    this.clearAuthAlerts();
    const email = this.loginEmail.value.trim();
    if (!email) {
      this.showAuthError('Enter your email address.');
      return;
    }

    if (this.loginMethod === 'password') {
      const password = this.loginPassword.value;
      if (!password) {
        this.showAuthError('Enter your password.');
        return;
      }
      this.setButtonLoading(this.loginSubmitBtn, true, 'Signing in...');
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Sign in failed.');
        }
        this.completeAuthSuccess(data);
      } catch (err) {
        this.showAuthError(err.message || 'Network error during sign in.');
      } finally {
        this.setButtonLoading(this.loginSubmitBtn, false, 'Sign In');
      }
      return;
    }

    // Email OTP Login
    if (!this.loginOtpRequested) {
      await this.requestLoginOtp();
    } else {
      const otp = this.getOtpValue(this.loginOtpGrid);
      if (otp.length !== 6) {
        this.showAuthError('Enter the complete 6-digit code.');
        return;
      }
      this.setButtonLoading(this.loginSubmitBtn, true, 'Verifying...');
      try {
        const res = await fetch('/api/auth/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, otp, purpose: 'login' })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Invalid or expired verification code.');
        }
        this.completeAuthSuccess(data);
      } catch (err) {
        this.showAuthError(err.message || 'Could not verify code.');
      } finally {
        this.setButtonLoading(this.loginSubmitBtn, false, 'Verify & Sign In');
      }
    }
  }

  async requestLoginOtp() {
    this.clearAuthAlerts();
    const email = this.loginEmail.value.trim();
    if (!email) {
      this.showAuthError('Enter your email address first.');
      return;
    }
    this.setButtonLoading(this.loginSubmitBtn, true, 'Sending code...');
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, purpose: 'login' })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not send sign-in code.');
      }
      this.loginOtpRequested = true;
      this.updateAuthUI();
      this.showAuthInfo(`6-digit code sent to ${email}.`);
      this.startResendCooldown('login', this.loginResendOtpBtn);
      const firstBox = this.loginOtpGrid && this.loginOtpGrid.querySelector('.otp-box');
      if (firstBox) firstBox.focus();
    } catch (err) {
      this.showAuthError(err.message || 'Failed to send code.');
    } finally {
      this.setButtonLoading(
        this.loginSubmitBtn,
        false,
        this.loginOtpRequested ? 'Verify & Sign In' : 'Send Sign-In Code'
      );
    }
  }

  async handleSignupSubmit(e) {
    e.preventDefault();
    this.clearAuthAlerts();

    if (this.signupStep === 1) {
      await this.requestSignupOtp();
    } else {
      const name = this.signupName.value.trim();
      const email = this.signupEmail.value.trim();
      const password = this.signupPassword.value;
      const otp = this.getOtpValue(this.signupOtpGrid);

      if (otp.length !== 6) {
        this.showAuthError('Enter the complete 6-digit verification code.');
        return;
      }

      this.setButtonLoading(this.signupSubmitBtn, true, 'Creating account...');
      try {
        const res = await fetch('/api/auth/verify-otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, otp, purpose: 'signup' })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Verification failed. Check your code and try again.');
        }
        this.completeAuthSuccess(data);
      } catch (err) {
        this.showAuthError(err.message || 'Could not verify account.');
      } finally {
        this.setButtonLoading(this.signupSubmitBtn, false, 'Verify & Create Account');
      }
    }
  }

  async requestSignupOtp() {
    this.clearAuthAlerts();
    const name = this.signupName.value.trim();
    const email = this.signupEmail.value.trim();
    const password = this.signupPassword.value;

    if (!name || !email || password.length < 6) {
      this.showAuthError('Enter your name, valid email, and a password of at least 6 characters.');
      return;
    }

    this.setButtonLoading(this.signupSubmitBtn, true, 'Sending code...');
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password, purpose: 'signup' })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not send verification code.');
      }
      this.signupStep = 2;
      if (this.signupOtpTargetEmail) this.signupOtpTargetEmail.textContent = email;
      this.updateAuthUI();
      this.showAuthInfo(`Verification code sent to ${email}.`);
      this.startResendCooldown('signup', this.signupResendOtpBtn);
      const firstBox = this.signupOtpGrid && this.signupOtpGrid.querySelector('.otp-box');
      if (firstBox) firstBox.focus();
    } catch (err) {
      this.showAuthError(err.message || 'Failed to send verification code.');
    } finally {
      this.setButtonLoading(
        this.signupSubmitBtn,
        false,
        this.signupStep === 2 ? 'Verify & Create Account' : 'Send Verification Code'
      );
    }
  }

  completeAuthSuccess(data) {
    this.token = data.token;
    this.user = data.user;
    localStorage.setItem('pt_jwt_token', this.token);
    localStorage.setItem('pt_user', JSON.stringify(this.user));

    if (this.user && this.user.defaultCurrency) {
      this.currency = this.user.defaultCurrency;
      localStorage.setItem('pt_currency', this.currency);
    }

    this.updateUserUI();
    this.closeAuthModal();
    this.fetchTransactions();
    this.showToast(`Signed in as ${this.user ? this.user.name : 'User'}.`, 'success');
  }

  signOut() {
    this.token = null;
    this.user = null;
    localStorage.removeItem('pt_jwt_token');
    localStorage.removeItem('pt_user');
    this.updateUserUI();
    this.fetchTransactions();
    this.showToast('Signed out. Viewing Guest Preview.', 'info');
  }

  updateUserUI() {
    const isSignedIn = Boolean(this.user && this.user.name);
    const displayName = isSignedIn ? this.user.name : 'Guest Preview';
    const initial = displayName.charAt(0).toUpperCase();

    if (this.authBtnText) this.authBtnText.textContent = displayName;
    if (this.userWelcomeText) {
      this.userWelcomeText.textContent = isSignedIn ? `Signed in as ${displayName}` : 'Guest Preview';
    }
    if (this.settingsUserName) this.settingsUserName.textContent = displayName;
    if (this.settingsUserEmail) {
      this.settingsUserEmail.textContent = isSignedIn ? (this.user.email || '') : 'Sign in to sync across devices';
    }
    if (this.settingsUserAvatarLetter) this.settingsUserAvatarLetter.textContent = initial;
    if (this.settingsAuthActionBtn) {
      this.settingsAuthActionBtn.textContent = isSignedIn ? 'Switch Account' : 'Sign In';
    }
    if (this.settingsLogoutBtn) {
      this.settingsLogoutBtn.classList.toggle('hidden', !isSignedIn);
    }

    const currencyMap = { '₹': '₹ INR', '$': '$ USD', '€': '€ EUR', '£': '£ GBP', 'AED': 'AED' };
    if (this.activeCurrencyDisplay) this.activeCurrencyDisplay.textContent = currencyMap[this.currency] || this.currency;
    if (this.currencySelector) this.currencySelector.value = this.currency;
    if (this.amountSymbolPrefix) this.amountSymbolPrefix.textContent = this.currency;
    if (this.transferCurrencyPrefix) this.transferCurrencyPrefix.textContent = this.currency;
  }

  // ==========================================
  // RENDERING & COUNTER ANIMATION
  // ==========================================
  render() {
    this.renderHomeBalances();
    this.renderHistoryList();
    this.renderChart();
  }

  formatCurrency(amount) {
    const num = Number(amount) || 0;
    const absVal = Math.abs(num);
    const formatted = absVal.toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
    return `${num < 0 ? '-' : ''}${this.currency}${formatted}`;
  }

  animateBalance(el, key, targetValue) {
    if (!el) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const startValue = this.displayedBalances[key] || 0;
    const target = Number(targetValue) || 0;

    if (reducedMotion || startValue === target) {
      this.displayedBalances[key] = target;
      el.textContent = this.formatCurrency(target);
      return;
    }

    const duration = 360;
    const startTime = performance.now();

    const step = (now) => {
      const elapsed = Math.min((now - startTime) / duration, 1);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const current = startValue + (target - startValue) * eased;
      el.textContent = this.formatCurrency(current);

      if (elapsed < 1) {
        requestAnimationFrame(step);
      } else {
        this.displayedBalances[key] = target;
        el.textContent = this.formatCurrency(target);
      }
    };

    requestAnimationFrame(step);
  }

  renderHomeBalances() {
    const s = this.summary || {};
    this.animateBalance(this.statUpiBalance, 'upi', s.upiBalance);
    this.animateBalance(this.statCashBalance, 'cash', s.cashBalance);
    this.animateBalance(this.statPocketMoneyTotal, 'pocket', s.totalPocketMoney);

    if (this.dashboardEmptyNotice) {
      const showEmpty = this.dataStatus === 'ready' && this.transactions.length === 0;
      this.dashboardEmptyNotice.classList.toggle('hidden', !showEmpty);
    }
  }

  getFilteredTransactions() {
    return this.transactions
      .filter((t) => {
        if (this.filters.account !== 'all') {
          const matchAcc = t.account === this.filters.account || t.from_account === this.filters.account || t.to_account === this.filters.account;
          if (!matchAcc) return false;
        }
        if (this.filters.type !== 'all' && t.type !== this.filters.type) return false;
        if (this.filters.category !== 'all' && t.category !== this.filters.category) return false;
        if (this.filters.search) {
          const hay = `${t.title || ''} ${t.category || ''} ${t.notes || ''} ${t.account || ''}`.toLowerCase();
          if (!hay.includes(this.filters.search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (this.filters.sort === 'date-desc') return new Date(b.date) - new Date(a.date);
        if (this.filters.sort === 'date-asc') return new Date(a.date) - new Date(b.date);
        if (this.filters.sort === 'amount-desc') return Number(b.amount) - Number(a.amount);
        if (this.filters.sort === 'amount-asc') return Number(a.amount) - Number(b.amount);
        return 0;
      });
  }

  hasActiveFilters() {
    return (
      this.filters.account !== 'all' ||
      this.filters.type !== 'all' ||
      this.filters.category !== 'all' ||
      Boolean(this.filters.search)
    );
  }

  resetPassbookFilters() {
    this.filters = { account: 'all', type: 'all', category: 'all', search: '', sort: 'date-desc' };
    if (this.searchInput) this.searchInput.value = '';
    if (this.clearSearchBtn) this.clearSearchBtn.classList.add('hidden');
    if (this.filterCategory) this.filterCategory.value = 'all';
    if (this.filterType) this.filterType.value = 'all';
    if (this.filterSort) this.filterSort.value = 'date-desc';
    this.setHistoryAccountFilter('all');
  }

  renderHistoryList() {
    if (!this.transactionList || !this.emptyState) return;
    const list = this.getFilteredTransactions();
    if (this.txCountBadge) this.txCountBadge.textContent = String(list.length);

    if (list.length === 0) {
      this.transactionList.innerHTML = '';
      this.emptyState.classList.remove('hidden');

      const filteredEmpty = this.transactions.length > 0 && this.hasActiveFilters();
      if (this.emptyStateTitle) {
        this.emptyStateTitle.textContent = filteredEmpty ? 'No matching transactions' : 'No transactions yet';
      }
      if (this.emptyStateDesc) {
        this.emptyStateDesc.textContent = filteredEmpty
          ? 'Try clearing your search or account filters.'
          : 'Record your first expense or pocket money deposit to build your statement.';
      }
      if (this.clearAllFiltersBtn) {
        this.clearAllFiltersBtn.classList.toggle('hidden', !filteredEmpty);
      }
      return;
    }

    this.emptyState.classList.add('hidden');
    this.transactionList.innerHTML = list.map((t) => this.renderTransactionItemHTML(t)).join('');
  }

  renderTransactionItemHTML(t) {
    const isIncome = t.type === 'income';
    const isTransfer = t.type === 'transfer';
    const id = t._id || t.id;
    const dateStr = t.date ? new Date(t.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';

    let iconClass = 'fa-receipt';
    let badgeBg = 'var(--expense-subtle)';
    let badgeColor = 'var(--expense)';
    let amountPrefix = '-';
    let amountColor = 'var(--expense)';

    if (isIncome) {
      badgeBg = 'var(--cash-subtle)';
      badgeColor = 'var(--cash)';
      amountPrefix = '+';
      amountColor = 'var(--cash)';
    } else if (isTransfer) {
      badgeBg = 'var(--upi-subtle)';
      badgeColor = 'var(--upi)';
      amountPrefix = '';
      amountColor = 'var(--upi)';
      iconClass = 'fa-right-left';
    }

    const allCats = [...CATEGORIES.expense, ...CATEGORIES.income];
    const matchedCat = allCats.find((c) => c.id === t.category);
    if (!isTransfer && matchedCat) iconClass = matchedCat.icon;

    const accLabel = isTransfer
      ? `${this.escapeHTML(t.from_account || t.account)} to ${this.escapeHTML(t.to_account || '')}`
      : this.escapeHTML(t.account || 'UPI');

    return `
      <article class="ledger-surface rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <span class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style="background-color: ${badgeBg}; color: ${badgeColor};">
            <i class="fa-solid ${iconClass} text-sm" aria-hidden="true"></i>
          </span>
          <div class="min-w-0">
            <p class="text-sm font-bold truncate" style="color: var(--text-primary);">${this.escapeHTML(t.title)}</p>
            <p class="text-xs truncate mt-0.5" style="color: var(--text-muted);">
              <span>${this.escapeHTML(t.category)}</span>
              <span> &middot; </span>
              <span>${accLabel}</span>
              ${dateStr ? `<span> &middot; </span><span class="tabular-mono">${dateStr}</span>` : ''}
            </p>
            ${t.notes ? `<p class="text-[11px] truncate mt-0.5" style="color: var(--text-muted);">${this.escapeHTML(t.notes)}</p>` : ''}
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <span class="text-sm sm:text-base font-bold tabular-mono" style="color: ${amountColor};">${amountPrefix}${this.formatCurrency(t.amount)}</span>
          <button type="button" onclick="window.app.deleteTransaction('${this.escapeHTML(id)}')" aria-label="Delete ${this.escapeHTML(t.title)}" class="tactile-press w-11 h-11 rounded-xl flex items-center justify-center" style="color: var(--text-muted);">
            <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
          </button>
        </div>
      </article>
    `;
  }

  // ==========================================
  // ANALYTICS & CHART
  // ==========================================
  renderChart() {
    if (!this.expenseChartCanvas || typeof Chart === 'undefined') return;

    const expenses = this.transactions.filter((t) => {
      if (t.type !== 'expense') return false;
      if (this.chartFilterAccount !== 'all' && t.account !== this.chartFilterAccount) return false;
      return true;
    });

    const catMap = {};
    let totalSpent = 0;
    expenses.forEach((t) => {
      const cat = t.category || 'Other Expense';
      const amt = Number(t.amount) || 0;
      catMap[cat] = (catMap[cat] || 0) + amt;
      totalSpent += amt;
    });

    const entries = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    if (this.chartCenterAmount) this.chartCenterAmount.textContent = this.formatCurrency(totalSpent);
    if (this.chartCenterSubtext) {
      this.chartCenterSubtext.textContent = this.chartFilterAccount === 'all' ? 'all accounts' : `${this.chartFilterAccount} only`;
    }
    if (this.chartCategoryCount) {
      this.chartCategoryCount.textContent = `${entries.length} ${entries.length === 1 ? 'Category' : 'Categories'}`;
    }

    const isEmpty = entries.length === 0;
    if (this.noDataChart) this.noDataChart.classList.toggle('hidden', !isEmpty);
    if (this.chartCenterOverlay) {
      this.chartCenterOverlay.classList.toggle('hidden', isEmpty || this.chartType === 'bar');
    }

    this.renderLeaderboard(entries, totalSpent);

    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
    if (isEmpty) return;

    const labels = entries.map(([cat]) => cat);
    const values = entries.map(([, val]) => val);
    const colors = labels.map((label) => {
      const found = CATEGORIES.expense.find((c) => c.id === label);
      return found ? found.color : '#6B7280';
    });

    const isDark = document.documentElement.classList.contains('dark');
    const textColor = isDark ? '#D1D5DB' : '#4B5563';
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';

    this.chart = new Chart(this.expenseChartCanvas.getContext('2d'), {
      type: this.chartType,
      data: {
        labels,
        datasets: [{
          data: values,
          backgroundColor: colors,
          borderColor: isDark ? '#16191E' : '#FFFFFF',
          borderWidth: this.chartType === 'doughnut' ? 3 : 0,
          borderRadius: this.chartType === 'bar' ? 6 : 0
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        cutout: this.chartType === 'doughnut' ? '68%' : undefined,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.label}: ${this.formatCurrency(ctx.raw)}`
            }
          }
        },
        scales: this.chartType === 'bar' ? {
          x: { ticks: { color: textColor, font: { size: 11 } }, grid: { display: false } },
          y: { ticks: { color: textColor, font: { size: 11 } }, grid: { color: gridColor } }
        } : undefined
      }
    });
  }

  renderLeaderboard(entries, totalSpent) {
    if (!this.categoryLeaderboard) return;
    if (entries.length === 0) {
      this.categoryLeaderboard.innerHTML = '<p class="text-xs py-4 text-center" style="color: var(--text-muted);">No expense categories to display.</p>';
      return;
    }

    this.categoryLeaderboard.innerHTML = entries.map(([cat, val]) => {
      const pct = totalSpent > 0 ? Math.round((val / totalSpent) * 100) : 0;
      const found = CATEGORIES.expense.find((c) => c.id === cat);
      const color = found ? found.color : '#6B7280';
      return `
        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-xs gap-2">
            <span class="font-semibold truncate" style="color: var(--text-primary);">${this.escapeHTML(cat)}</span>
            <span class="font-bold tabular-mono shrink-0" style="color: var(--text-primary);">${this.formatCurrency(val)} <span style="color: var(--text-muted);">(${pct}%)</span></span>
          </div>
          <div class="h-2 rounded-full overflow-hidden" style="background-color: var(--bg-subtle);">
            <div class="h-full rounded-full" style="width: ${pct}%; background-color: ${color};"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  setChartAccountFilter(account) {
    this.chartFilterAccount = account;
    const map = { all: this.chartFilterAll, UPI: this.chartFilterUPI, Cash: this.chartFilterCash };
    Object.entries(map).forEach(([key, btn]) => {
      if (!btn) return;
      const active = key === account;
      btn.classList.toggle('ledger-surface', active);
      btn.classList.toggle('font-bold', active);
      btn.style.color = active ? 'var(--text-primary)' : 'var(--text-muted)';
    });
    this.renderChart();
  }

  setChartView(type) {
    this.chartType = type;
    if (this.chartViewDonut && this.chartViewBar) {
      const isDonut = type === 'doughnut';
      this.chartViewDonut.classList.toggle('ledger-surface', isDonut);
      this.chartViewDonut.style.color = isDonut ? 'var(--text-primary)' : 'var(--text-muted)';
      this.chartViewBar.classList.toggle('ledger-surface', !isDonut);
      this.chartViewBar.style.color = !isDonut ? 'var(--text-primary)' : 'var(--text-muted)';
    }
    this.renderChart();
  }

  exportToCSV() {
    if (this.transactions.length === 0) {
      this.showToast('No transactions available to export.', 'info');
      return;
    }
    const headers = ['Date', 'Title', 'Type', 'Account', 'Category', 'Amount', 'Notes'];
    const rows = this.transactions.map((t) => [
      t.date ? new Date(t.date).toISOString().split('T')[0] : '',
      `"${String(t.title || '').replace(/"/g, '""')}"`,
      t.type || '',
      t.type === 'transfer' ? `${t.from_account}->${t.to_account}` : (t.account || ''),
      `"${String(t.category || '').replace(/"/g, '""')}"`,
      t.amount || 0,
      `"${String(t.notes || '').replace(/"/g, '""')}"`
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pockettrack-ledger-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('CSV exported.', 'success');
  }

  // ==========================================
  // FORM HELPERS
  // ==========================================
  setType(type) {
    const isIncome = type === 'income';
    if (this.txType) this.txType.value = type;
    if (this.txTypeSegment) this.txTypeSegment.dataset.activeIndex = isIncome ? '1' : '0';
    if (this.btnTypeExpense) this.btnTypeExpense.setAttribute('aria-selected', String(!isIncome));
    if (this.btnTypeIncome) this.btnTypeIncome.setAttribute('aria-selected', String(isIncome));

    if (this.submitBtn) {
      this.submitBtn.style.backgroundColor = isIncome ? 'var(--cash)' : 'var(--expense)';
    }
    if (this.submitBtnText) {
      this.submitBtnText.textContent = isIncome ? 'Add Pocket Money' : 'Record Expense';
    }
    this.populateCategoryOptions(type);
  }

  setAccount(account) {
    if (this.txAccount) this.txAccount.value = account;
    const isUpi = account === 'UPI';

    if (this.accountLabelUPI) {
      this.accountLabelUPI.style.borderColor = isUpi ? 'var(--upi)' : 'var(--border-subtle)';
      this.accountLabelUPI.style.backgroundColor = isUpi ? 'var(--upi-subtle)' : 'var(--bg-subtle)';
      const radio = this.accountLabelUPI.querySelector('input');
      if (radio) radio.checked = isUpi;
    }
    if (this.accountLabelCash) {
      this.accountLabelCash.style.borderColor = !isUpi ? 'var(--cash)' : 'var(--border-subtle)';
      this.accountLabelCash.style.backgroundColor = !isUpi ? 'var(--cash-subtle)' : 'var(--bg-subtle)';
      const radio = this.accountLabelCash.querySelector('input');
      if (radio) radio.checked = !isUpi;
    }
  }

  applyPreset({ title, amount, cat, acc, type }) {
    this.setType(type || 'expense');
    this.setAccount(acc || 'UPI');
    if (this.txTitle) this.txTitle.value = title || '';
    if (this.txAmount) this.txAmount.value = amount || '';
    if (this.txCategory && cat) this.txCategory.value = cat;
  }

  populateCategoryOptions(type) {
    if (!this.txCategory) return;
    const list = CATEGORIES[type] || CATEGORIES.expense;
    this.txCategory.innerHTML = list.map((c) => `<option value="${this.escapeHTML(c.id)}">${this.escapeHTML(c.id)}</option>`).join('');
  }

  populateFilterCategories() {
    if (!this.filterCategory) return;
    const all = [...new Set([...CATEGORIES.expense, ...CATEGORIES.income].map((c) => c.id))];
    this.filterCategory.innerHTML = '<option value="all">All Categories</option>' +
      all.map((c) => `<option value="${this.escapeHTML(c)}">${this.escapeHTML(c)}</option>`).join('');
  }

  setHistoryAccountFilter(account) {
    this.filters.account = account;
    const map = { all: this.tabFilterAll, UPI: this.tabFilterUPI, Cash: this.tabFilterCash };
    Object.entries(map).forEach(([key, btn]) => {
      if (!btn) return;
      const active = key === account;
      btn.classList.toggle('ledger-surface', active);
      btn.classList.toggle('font-bold', active);
      btn.style.color = active ? 'var(--text-primary)' : 'var(--text-muted)';
    });
    this.renderHistoryList();
  }

  setDefaultDate() {
    if (this.txDate) {
      this.txDate.value = new Date().toISOString().split('T')[0];
    }
  }

  updateHeaderDate() {
    if (this.headerDateDisplay) {
      this.headerDateDisplay.textContent = new Date().toLocaleDateString('en-IN', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      });
    }
  }

  // ==========================================
  // THEME & PWA
  // ==========================================
  initTheme() {
    const isDark = this.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    if (this.themeIcon) {
      this.themeIcon.className = isDark ? 'fa-solid fa-sun text-sm' : 'fa-solid fa-moon text-sm';
    }
  }

  toggleTheme() {
    this.theme = this.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('pt_theme', this.theme);
    this.initTheme();
    this.renderChart();
  }

  initPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      if (this.installAppBtn) this.installAppBtn.classList.remove('hidden');
      if (this.nativeInstallPromptBox) this.nativeInstallPromptBox.classList.remove('hidden');
    });
    if (this.triggerNativeInstallBtn) {
      this.triggerNativeInstallBtn.addEventListener('click', async () => {
        if (!this.deferredInstallPrompt) return;
        this.deferredInstallPrompt.prompt();
        await this.deferredInstallPrompt.userChoice;
        this.deferredInstallPrompt = null;
        this.closeInstallModal();
      });
    }
  }

  openInstallModal() {
    if (!this.installModal) return;
    this.lastFocusedElement = document.activeElement;
    this.installModal.classList.remove('hidden');
    requestAnimationFrame(() => {
      this.installModalContent.classList.remove('scale-95', 'opacity-0');
      this.installModalContent.classList.add('scale-100', 'opacity-100');
    });
    if (this.closeInstallModalBtn) this.closeInstallModalBtn.focus();
  }

  closeInstallModal() {
    if (!this.installModal) return;
    this.installModalContent.classList.remove('scale-100', 'opacity-100');
    this.installModalContent.classList.add('scale-95', 'opacity-0');
    setTimeout(() => {
      this.installModal.classList.add('hidden');
      if (this.lastFocusedElement && typeof this.lastFocusedElement.focus === 'function') {
        this.lastFocusedElement.focus();
      }
    }, 150);
  }

  // ==========================================
  // UTILITIES
  // ==========================================
  setButtonLoading(btn, isLoading, text) {
    if (!btn) return;
    btn.disabled = isLoading;
    const span = btn.querySelector('span');
    if (span) span.textContent = text;
    else btn.textContent = text;
  }

  escapeHTML(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  showToast(message, type = 'info') {
    if (!this.toastContainer) return;
    const toast = document.createElement('div');
    toast.className = 'toast-item pointer-events-auto';
    const colorMap = {
      success: 'var(--cash)',
      error: 'var(--expense)',
      info: 'var(--accent-text)'
    };
    const iconMap = {
      success: 'fa-circle-check',
      error: 'fa-circle-exclamation',
      info: 'fa-circle-info'
    };

    toast.innerHTML = `
      <i class="fa-solid ${iconMap[type] || iconMap.info}" style="color: ${colorMap[type] || colorMap.info};" aria-hidden="true"></i>
      <span>${this.escapeHTML(message)}</span>
    `;
    this.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-exit');
      setTimeout(() => toast.remove(), 200);
    }, 3200);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new PocketTrackApp();
});
