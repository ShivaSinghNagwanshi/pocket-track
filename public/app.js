/**
 * PocketTrack: Student Multi-Account Ledger
 * Frontend SPA Controller
 */

const CATEGORIES = {
  expense: [
    { id: 'Food & Canteen', icon: 'fa-utensils', color: '#D97706' },
    { id: 'College & Academics', icon: 'fa-graduation-cap', color: '#0D7A6F' },
    { id: 'Transport & Metro', icon: 'fa-bus', color: '#0369A1' },
    { id: 'Entertainment & Hangouts', icon: 'fa-film', color: '#C2410C' },
    { id: 'Online Shopping', icon: 'fa-bag-shopping', color: '#BE123C' },
    { id: 'Recharge & Bills', icon: 'fa-bolt', color: '#CA8A04' },
    { id: 'Hostel & Rent', icon: 'fa-house', color: '#0F766E' },
    { id: 'Other Expense', icon: 'fa-ellipsis', color: '#6B7280' }
  ],
  income: [
    { id: 'Pocket Money', icon: 'fa-wallet', color: '#15803D' },
    { id: 'Internship / Stipend', icon: 'fa-laptop-code', color: '#0369A1' },
    { id: 'Gifts & Cash', icon: 'fa-gift', color: '#0D7A6F' },
    { id: 'Other Income', icon: 'fa-plus', color: '#6B7280' }
  ]
};

const DEFAULT_PRESETS = [
  { id: 'preset-chai', label: 'Chai ₹30', title: 'Canteen Chai & Samosa', amount: 30, category: 'Food & Canteen', account: 'UPI', type: 'expense', builtin: true },
  { id: 'preset-lunch', label: 'Lunch ₹90', title: 'Canteen Lunch Thali', amount: 90, category: 'Food & Canteen', account: 'Cash', type: 'expense', builtin: true },
  { id: 'preset-metro', label: 'Metro ₹200', title: 'Metro Card Recharge', amount: 200, category: 'Transport & Metro', account: 'UPI', type: 'expense', builtin: true },
  { id: 'preset-print', label: 'Print ₹40', title: 'College Printout', amount: 40, category: 'College & Academics', account: 'Cash', type: 'expense', builtin: true },
  { id: 'preset-allowance', label: 'Allowance ₹3,000', title: 'Pocket Money from Parents', amount: 3000, category: 'Pocket Money', account: 'UPI', type: 'income', builtin: true }
];

class PocketTrackApp {
  constructor() {
    this.currentView = 'dashboard';
    this.chart = null;
    this.chartType = 'doughnut';
    this.chartFilterAccount = 'all';
    this.chartPeriod = 'month'; // 'month' | '30d' | 'all'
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
    this.displayedBalances = { total: 0, upi: 0, cash: 0, pocket: 0, spent: 0 };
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
    this.renderPresets();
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

    // Dashboard & Budget
    this.guestBanner = document.getElementById('guestBanner');
    this.loadDemoBtn = document.getElementById('loadDemoBtn');
    this.bannerSignInBtn = document.getElementById('bannerSignInBtn');
    this.dashboardLoadingState = document.getElementById('dashboardLoadingState');
    this.dashboardErrorState = document.getElementById('dashboardErrorState');
    this.dashboardErrorText = document.getElementById('dashboardErrorText');
    this.retryDashboardBtn = document.getElementById('retryDashboardBtn');
    this.dashboardCardsGrid = document.getElementById('dashboardCardsGrid');
    this.dashboardEmptyNotice = document.getElementById('dashboardEmptyNotice');
    this.statTotalBalance = document.getElementById('statTotalBalance');
    this.statUpiBalance = document.getElementById('statUpiBalance');
    this.statCashBalance = document.getElementById('statCashBalance');
    this.statPocketMoneyTotal = document.getElementById('statPocketMoneyTotal');
    this.statTotalSpent = document.getElementById('statTotalSpent');
    this.allowanceUsedPct = document.getElementById('allowanceUsedPct');
    this.allowanceProgressFill = document.getElementById('allowanceProgressFill');
    this.upiWalletCard = document.getElementById('upiWalletCard');
    this.cashWalletCard = document.getElementById('cashWalletCard');
    this.homeRecentList = document.getElementById('homeRecentList');

    this.budgetMonthLabel = document.getElementById('budgetMonthLabel');
    this.toggleBudgetEditBtn = document.getElementById('toggleBudgetEditBtn');
    this.budgetEditForm = document.getElementById('budgetEditForm');
    this.budgetCapInput = document.getElementById('budgetCapInput');
    this.budgetUnsetState = document.getElementById('budgetUnsetState');
    this.setFirstBudgetBtn = document.getElementById('setFirstBudgetBtn');
    this.budgetActiveState = document.getElementById('budgetActiveState');
    this.budgetDailySafe = document.getElementById('budgetDailySafe');
    this.budgetDailyLabel = document.getElementById('budgetDailyLabel');
    this.budgetMonthSpent = document.getElementById('budgetMonthSpent');
    this.budgetCapDisplay = document.getElementById('budgetCapDisplay');
    this.budgetProgressFill = document.getElementById('budgetProgressFill');
    this.budgetRemainingText = document.getElementById('budgetRemainingText');

    // Record Form & Split Bill & Presets
    this.presetChipsContainer = document.getElementById('presetChipsContainer');
    this.saveCustomPresetBtn = document.getElementById('saveCustomPresetBtn');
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

    this.toggleSplitBillBtn = document.getElementById('toggleSplitBillBtn');
    this.splitBillPanel = document.getElementById('splitBillPanel');
    this.splitSharePreview = document.getElementById('splitSharePreview');
    this.customSplitCount = document.getElementById('customSplitCount');
    this.applyCustomSplitBtn = document.getElementById('applyCustomSplitBtn');

    // Transfer Form
    this.transferForm = document.getElementById('transferForm');
    this.transferFrom = document.getElementById('transferFrom');
    this.transferTo = document.getElementById('transferTo');
    this.swapTransferBtn = document.getElementById('swapTransferBtn');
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
    this.chartPeriodMonth = document.getElementById('chartPeriodMonth');
    this.chartPeriod30d = document.getElementById('chartPeriod30d');
    this.chartPeriodAll = document.getElementById('chartPeriodAll');
    this.chartFilterAll = document.getElementById('chartFilterAll');
    this.chartFilterUPI = document.getElementById('chartFilterUPI');
    this.chartFilterCash = document.getElementById('chartFilterCash');
    this.chartViewDonut = document.getElementById('chartViewDonut');
    this.chartViewBar = document.getElementById('chartViewBar');
    this.exportCsvBtn = document.getElementById('exportCsvBtn');
    this.splitUpiPct = document.getElementById('splitUpiPct');
    this.splitCashPct = document.getElementById('splitCashPct');
    this.splitUpiBar = document.getElementById('splitUpiBar');
    this.splitCashBar = document.getElementById('splitCashBar');
    this.analyticsAvgExpense = document.getElementById('analyticsAvgExpense');
    this.analyticsTopCategory = document.getElementById('analyticsTopCategory');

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
    this.passbookSyncHint = document.getElementById('passbookSyncHint');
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
    this.clearSandboxBtn = document.getElementById('clearSandboxBtn');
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

    // Dashboard wallet filters & sandbox actions
    if (this.upiWalletCard) {
      this.upiWalletCard.addEventListener('click', () => {
        this.setHistoryAccountFilter('UPI');
        this.switchView('history');
      });
    }
    if (this.cashWalletCard) {
      this.cashWalletCard.addEventListener('click', () => {
        this.setHistoryAccountFilter('Cash');
        this.switchView('history');
      });
    }
    if (this.loadDemoBtn) this.loadDemoBtn.addEventListener('click', () => this.loadSandboxSampleMonth());
    if (this.bannerSignInBtn) this.bannerSignInBtn.addEventListener('click', () => this.openAuthModal('login'));
    if (this.clearSandboxBtn) this.clearSandboxBtn.addEventListener('click', () => this.clearSandbox());

    // Budget cap controls
    const openBudgetForm = () => {
      if (!this.budgetEditForm) return;
      const isHidden = this.budgetEditForm.classList.contains('hidden');
      this.budgetEditForm.classList.toggle('hidden', !isHidden);
      if (isHidden && this.budgetCapInput) {
        const cap = this.getMonthlyBudgetCap();
        this.budgetCapInput.value = cap ? String(cap) : '';
        this.budgetCapInput.focus();
      }
    };
    if (this.toggleBudgetEditBtn) this.toggleBudgetEditBtn.addEventListener('click', openBudgetForm);
    if (this.setFirstBudgetBtn) this.setFirstBudgetBtn.addEventListener('click', openBudgetForm);
    if (this.budgetEditForm) {
      this.budgetEditForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = parseFloat(this.budgetCapInput.value);
        if (!Number.isFinite(val) || val <= 0) {
          this.showToast('Enter a valid positive budget cap.', 'error');
          return;
        }
        this.saveMonthlyBudgetCap(val);
        this.budgetEditForm.classList.add('hidden');
        this.renderBudgetCard();
        this.showToast(`Monthly budget cap set to ${this.formatCurrency(val)}.`, 'success');
      });
    }

    // Retries
    if (this.retryDashboardBtn) this.retryDashboardBtn.addEventListener('click', () => this.fetchTransactions());
    if (this.retryAnalyticsBtn) this.retryAnalyticsBtn.addEventListener('click', () => this.fetchTransactions());
    if (this.retryHistoryBtn) this.retryHistoryBtn.addEventListener('click', () => this.fetchTransactions());

    // Currency
    if (this.currencySelector) {
      this.currencySelector.addEventListener('change', async (e) => {
        this.currency = e.target.value;
        localStorage.setItem('pt_currency', this.currency);
        if (this.token) {
          fetch('/api/auth/profile', {
            method: 'PUT',
            headers: this.getAuthHeaders(),
            body: JSON.stringify({ defaultCurrency: this.currency })
          }).catch(() => {});
        }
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
    if (this.saveCustomPresetBtn) this.saveCustomPresetBtn.addEventListener('click', () => this.saveCurrentAsPreset());
    if (this.transactionForm) this.transactionForm.addEventListener('submit', (e) => this.handleTransactionSubmit(e));

    // Split Bill Helper
    if (this.toggleSplitBillBtn && this.splitBillPanel) {
      this.toggleSplitBillBtn.addEventListener('click', () => {
        this.splitBillPanel.classList.toggle('hidden');
        this.updateSplitPreview();
      });
    }
    if (this.txAmount) {
      this.txAmount.addEventListener('input', () => this.updateSplitPreview());
    }
    document.querySelectorAll('.split-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.applySplit(parseInt(btn.dataset.split, 10)));
    });
    if (this.applyCustomSplitBtn) {
      this.applyCustomSplitBtn.addEventListener('click', () => {
        const count = parseInt(this.customSplitCount.value, 10);
        this.applySplit(count);
      });
    }

    // Transfer Form
    if (this.transferFrom && this.transferTo) {
      this.transferFrom.addEventListener('change', () => {
        this.transferTo.value = this.transferFrom.value === 'UPI' ? 'Cash' : 'UPI';
      });
      this.transferTo.addEventListener('change', () => {
        this.transferFrom.value = this.transferTo.value === 'UPI' ? 'Cash' : 'UPI';
      });
    }
    if (this.swapTransferBtn && this.transferFrom && this.transferTo) {
      this.swapTransferBtn.addEventListener('click', () => {
        const prevFrom = this.transferFrom.value;
        this.transferFrom.value = this.transferTo.value;
        this.transferTo.value = prevFrom;
      });
    }
    document.querySelectorAll('.transfer-quick-amt').forEach((btn) => {
      btn.addEventListener('click', () => {
        const add = parseFloat(btn.dataset.addTransfer) || 0;
        const curr = parseFloat(this.transferAmount.value) || 0;
        this.transferAmount.value = String(curr + add);
        this.transferAmount.focus();
      });
    });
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
    if (this.chartPeriodMonth) this.chartPeriodMonth.addEventListener('click', () => this.setChartPeriod('month'));
    if (this.chartPeriod30d) this.chartPeriod30d.addEventListener('click', () => this.setChartPeriod('30d'));
    if (this.chartPeriodAll) this.chartPeriodAll.addEventListener('click', () => this.setChartPeriod('all'));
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
      const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        this.switchView('history');
        if (this.searchInput) this.searchInput.focus();
      } else if (!isTyping && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.metaKey) {
        this.switchView('add', { type: 'expense' });
        if (this.txTitle) this.txTitle.focus();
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
  // LOCAL GUEST SANDBOX & SUMMARY CALCULATOR
  // ==========================================
  getSandboxTransactions() {
    return this.safeParseJSON(localStorage.getItem('pt_sandbox_tx')) || [];
  }

  saveSandboxTransactions(list) {
    localStorage.setItem('pt_sandbox_tx', JSON.stringify(list));
  }

  computeSummaryClient(transactions) {
    let upiBalance = 0;
    let cashBalance = 0;
    let totalPocketMoney = 0;
    let totalSpent = 0;
    const categoryMap = {};

    transactions.forEach((tx) => {
      const amt = Number(tx.amount) || 0;
      if (tx.type === 'income') {
        totalPocketMoney += amt;
        if (tx.account === 'UPI') upiBalance += amt;
        else if (tx.account === 'Cash') cashBalance += amt;
      } else if (tx.type === 'expense') {
        totalSpent += amt;
        if (tx.account === 'UPI') upiBalance -= amt;
        else if (tx.account === 'Cash') cashBalance -= amt;
        const cat = tx.category || 'Other Expense';
        categoryMap[cat] = (categoryMap[cat] || 0) + amt;
      } else if (tx.type === 'transfer') {
        const fromAcc = tx.from_account || tx.account || 'UPI';
        const toAcc = tx.to_account || (fromAcc === 'UPI' ? 'Cash' : 'UPI');
        if (fromAcc === 'UPI') upiBalance -= amt;
        else if (fromAcc === 'Cash') cashBalance -= amt;
        if (toAcc === 'UPI') upiBalance += amt;
        else if (toAcc === 'Cash') cashBalance += amt;
      }
    });

    return {
      upiBalance: parseFloat(upiBalance.toFixed(2)),
      cashBalance: parseFloat(cashBalance.toFixed(2)),
      totalBalance: parseFloat((upiBalance + cashBalance).toFixed(2)),
      totalPocketMoney: parseFloat(totalPocketMoney.toFixed(2)),
      totalSpent: parseFloat(totalSpent.toFixed(2)),
      remainingPocketMoney: parseFloat((totalPocketMoney - totalSpent).toFixed(2)),
      spendRatio: totalPocketMoney > 0 ? parseFloat(((totalSpent / totalPocketMoney) * 100).toFixed(1)) : 0,
      categoryBreakdown: categoryMap
    };
  }

  loadSandboxSampleMonth() {
    const now = new Date();
    const dayStr = (daysAgo) => {
      const d = new Date(now);
      d.setDate(d.getDate() - daysAgo);
      return d.toISOString();
    };
    const samples = [
      { id: 'sb-1', title: 'Monthly Pocket Money', amount: 5000, type: 'income', account: 'UPI', category: 'Pocket Money', date: dayStr(5), notes: 'Monthly allowance transfer' },
      { id: 'sb-2', title: 'Campus ATM Withdrawal', amount: 1500, type: 'transfer', account: 'UPI', from_account: 'UPI', to_account: 'Cash', category: 'Transfer', date: dayStr(4), notes: 'Cash for canteen & auto' },
      { id: 'sb-3', title: 'Semester Textbooks', amount: 640, type: 'expense', account: 'UPI', category: 'College & Academics', date: dayStr(3), notes: 'Data structures workbook' },
      { id: 'sb-4', title: 'Metro Card Top-up', amount: 300, type: 'expense', account: 'UPI', category: 'Transport & Metro', date: dayStr(2), notes: 'Commute pass' },
      { id: 'sb-5', title: 'Canteen Lunch & Chai', amount: 140, type: 'expense', account: 'Cash', category: 'Food & Canteen', date: dayStr(1), notes: 'My share (1/2 of ₹280)' },
      { id: 'sb-6', title: 'Lab Printout & Binding', amount: 60, type: 'expense', account: 'Cash', category: 'College & Academics', date: dayStr(0), notes: 'Practical file' }
    ];
    this.saveSandboxTransactions(samples);
    if (!this.getMonthlyBudgetCap()) {
      this.saveMonthlyBudgetCap(4500);
    }
    this.fetchTransactions();
    this.showToast('Sample student month loaded in sandbox.', 'success');
  }

  clearSandbox() {
    localStorage.removeItem('pt_sandbox_tx');
    if (!this.token) {
      this.fetchTransactions();
      this.showToast('Guest sandbox cleared.', 'info');
    } else {
      this.showToast('Local sandbox cache cleared.', 'info');
    }
  }

  // ==========================================
  // MONTHLY BUDGET CAP HELPERS
  // ==========================================
  getBudgetStorageKey() {
    return `pt_budget_cap_${this.user && this.user.id ? this.user.id : 'guest'}`;
  }

  getMonthlyBudgetCap() {
    const val = parseFloat(localStorage.getItem(this.getBudgetStorageKey()));
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  saveMonthlyBudgetCap(val) {
    localStorage.setItem(this.getBudgetStorageKey(), String(val));
  }

  renderBudgetCard() {
    const now = new Date();
    if (this.budgetMonthLabel) {
      this.budgetMonthLabel.textContent = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    }
    const cap = this.getMonthlyBudgetCap();
    if (!cap) {
      if (this.budgetUnsetState) this.budgetUnsetState.classList.remove('hidden');
      if (this.budgetActiveState) this.budgetActiveState.classList.add('hidden');
      return;
    }

    if (this.budgetUnsetState) this.budgetUnsetState.classList.add('hidden');
    if (this.budgetActiveState) this.budgetActiveState.classList.remove('hidden');

    const month = now.getMonth();
    const year = now.getFullYear();
    const monthSpent = this.transactions
      .filter((t) => {
        if (t.type !== 'expense' || !t.date) return false;
        const d = new Date(t.date);
        return d.getMonth() === month && d.getFullYear() === year;
      })
      .reduce((acc, t) => acc + (Number(t.amount) || 0), 0);

    const remaining = cap - monthSpent;
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysLeft = Math.max(1, daysInMonth - now.getDate() + 1);
    const dailySafe = remaining > 0 ? remaining / daysLeft : 0;
    const pct = Math.min(100, Math.round((monthSpent / cap) * 100));

    if (this.budgetDailySafe) this.budgetDailySafe.textContent = this.formatCurrency(dailySafe);
    if (this.budgetDailyLabel) {
      this.budgetDailyLabel.textContent = `safe spend/day (${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left)`;
    }
    if (this.budgetMonthSpent) this.budgetMonthSpent.textContent = this.formatCurrency(monthSpent);
    if (this.budgetCapDisplay) this.budgetCapDisplay.textContent = this.formatCurrency(cap);
    if (this.budgetProgressFill) {
      this.budgetProgressFill.style.width = `${pct}%`;
      this.budgetProgressFill.style.backgroundColor =
        pct >= 100 ? 'var(--expense)' : pct >= 75 ? 'var(--warn)' : 'var(--cash)';
    }
    if (this.budgetRemainingText) {
      if (remaining >= 0) {
        this.budgetRemainingText.textContent = `${this.formatCurrency(remaining)} remaining in budget (${pct}% used)`;
        this.budgetRemainingText.style.color = 'var(--text-secondary)';
      } else {
        this.budgetRemainingText.textContent = `Over monthly cap by ${this.formatCurrency(Math.abs(remaining))}`;
        this.budgetRemainingText.style.color = 'var(--expense)';
      }
    }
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
        // Keep cached user if offline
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
      const dotColor = connected ? 'var(--cash)' : 'var(--warn)';

      if (this.cloudStatusDot) this.cloudStatusDot.style.backgroundColor = dotColor;
      if (this.cloudStatusText) this.cloudStatusText.textContent = label;
      if (this.settingsDbStatus) {
        this.settingsDbStatus.textContent = label;
        this.settingsDbStatus.style.color = dotColor;
      }
      if (this.settingsDbDesc) {
        this.settingsDbDesc.textContent = connected
          ? 'Your ledger entries are synced with Neon Postgres.'
          : 'Running in local fallback mode until DATABASE_URL is configured.';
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
    if (!this.token) {
      const localList = this.getSandboxTransactions();
      this.transactions = localList;
      this.summary = this.computeSummaryClient(localList);
      this.setDataStatus('ready');
      this.render();
      return;
    }

    this.setDataStatus('loading');
    try {
      const res = await fetch('/api/transactions', { headers: this.getAuthHeaders() });
      if (res.status === 401) {
        this.token = null;
        this.user = null;
        localStorage.removeItem('pt_jwt_token');
        localStorage.removeItem('pt_user');
        this.updateUserUI();
        return this.fetchTransactions();
      }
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

  // ==========================================
  // TRANSACTIONS & TRANSFERS (CLOUD OR SANDBOX)
  // ==========================================
  async handleTransactionSubmit(e) {
    e.preventDefault();
    const title = this.txTitle.value.trim();
    const amount = parseFloat(this.txAmount.value);
    const type = this.txType.value;
    const account = this.txAccount.value;
    const category = this.txCategory.value;
    const date = this.txDate.value || new Date().toISOString().split('T')[0];
    const notes = this.txNotes.value.trim();

    if (!title || isNaN(amount) || amount <= 0) {
      this.showToast('Enter a valid description and amount.', 'error');
      return;
    }

    if (!this.token) {
      const list = this.getSandboxTransactions();
      const newTx = {
        id: `sb-${Date.now()}`,
        title,
        amount: parseFloat(amount.toFixed(2)),
        type,
        account,
        category,
        date: new Date(date).toISOString(),
        notes
      };
      list.unshift(newTx);
      this.saveSandboxTransactions(list);
      this.transactions = list;
      this.summary = this.computeSummaryClient(list);
      this.resetRecordFormAfterSave();
      this.showToast(type === 'income' ? `Added ${this.formatCurrency(amount)} to ${account} (sandbox).` : `Recorded ${this.formatCurrency(amount)} expense (sandbox).`, 'success');
      setTimeout(() => this.switchView('dashboard'), 200);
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
      this.resetRecordFormAfterSave();

      const msg = type === 'income' ? `Pocket money added to ${account}.` : `Expense recorded from ${account}.`;
      this.showToast(msg, 'success');
      setTimeout(() => this.switchView('dashboard'), 220);
    } catch (err) {
      this.showToast(err.message || 'Network error saving transaction.', 'error');
    } finally {
      const label = this.txType.value === 'income' ? 'Add Pocket Money' : 'Record Expense';
      this.setButtonLoading(this.submitBtn, false, label);
    }
  }

  resetRecordFormAfterSave() {
    this.transactionForm.reset();
    this.setDefaultDate();
    this.setType('expense');
    this.setAccount('UPI');
    if (this.splitBillPanel) this.splitBillPanel.classList.add('hidden');
    this.setDataStatus('ready');
    this.render();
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

    if (!this.token) {
      const list = this.getSandboxTransactions();
      list.unshift({
        id: `sb-${Date.now()}`,
        title: `Transfer to ${toAccount}`,
        amount: parseFloat(amount.toFixed(2)),
        type: 'transfer',
        account: fromAccount,
        from_account: fromAccount,
        to_account: toAccount,
        category: 'Transfer',
        date: new Date().toISOString(),
        notes: notes || `Transfer from ${fromAccount} to ${toAccount}`
      });
      this.saveSandboxTransactions(list);
      this.transactions = list;
      this.summary = this.computeSummaryClient(list);
      this.transferForm.reset();
      this.transferFrom.value = 'UPI';
      this.transferTo.value = 'Cash';
      this.setDataStatus('ready');
      this.render();
      this.showToast(`Transferred ${this.formatCurrency(amount)} from ${fromAccount} to ${toAccount} (sandbox).`, 'success');
      setTimeout(() => this.switchView('dashboard'), 200);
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
      setTimeout(() => this.switchView('dashboard'), 220);
    } catch (err) {
      this.showToast(err.message || 'Network error executing transfer.', 'error');
    } finally {
      this.setButtonLoading(this.transferSubmitBtn, false, 'Complete Transfer');
    }
  }

  async deleteTransaction(id, rowEl = null) {
    if (!this.token) {
      if (rowEl) rowEl.classList.add('row-exit');
      setTimeout(() => {
        const list = this.getSandboxTransactions().filter((t) => t.id !== id && t._id !== id);
        this.saveSandboxTransactions(list);
        this.transactions = list;
        this.summary = this.computeSummaryClient(list);
        this.render();
        this.showToast('Entry removed from sandbox.', 'info');
      }, rowEl ? 160 : 0);
      return;
    }

    try {
      const res = await fetch(`/api/transactions/${id}`, {
        method: 'DELETE',
        headers: this.getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to delete transaction.');
      }
      if (rowEl) rowEl.classList.add('row-exit');
      setTimeout(() => {
        this.transactions = this.transactions.filter((t) => t._id !== id && t.id !== id);
        this.summary = data.summary;
        this.render();
        this.showToast('Transaction deleted.', 'info');
      }, rowEl ? 160 : 0);
    } catch (err) {
      this.showToast(err.message || 'Error deleting transaction.', 'error');
    }
  }

  repeatTransaction(id) {
    const tx = this.transactions.find((t) => (t._id || t.id) === id);
    if (!tx) return;
    if (tx.type === 'transfer') {
      this.switchView('transfer');
      if (this.transferFrom) this.transferFrom.value = tx.from_account || 'UPI';
      if (this.transferTo) this.transferTo.value = tx.to_account || 'Cash';
      if (this.transferAmount) this.transferAmount.value = tx.amount;
      if (this.transferNotes) this.transferNotes.value = tx.notes || '';
      return;
    }
    this.switchView('add', { type: tx.type });
    this.setAccount(tx.account || 'UPI');
    if (this.txTitle) this.txTitle.value = tx.title || '';
    if (this.txAmount) this.txAmount.value = tx.amount || '';
    if (this.txCategory && tx.category) this.txCategory.value = tx.category;
    if (this.txNotes) this.txNotes.value = tx.notes || '';
    this.setDefaultDate();
    this.showToast('Pre-filled from past entry. Adjust and save.', 'info');
  }

  // ==========================================
  // SPLIT BILL & CUSTOM PRESETS
  // ==========================================
  updateSplitPreview() {
    if (!this.splitSharePreview || !this.txAmount) return;
    const amt = parseFloat(this.txAmount.value);
    if (!Number.isFinite(amt) || amt <= 0) {
      this.splitSharePreview.textContent = 'Enter total amount first';
      return;
    }
    this.splitSharePreview.textContent = `Total: ${this.formatCurrency(amt)}`;
  }

  applySplit(people) {
    const total = parseFloat(this.txAmount ? this.txAmount.value : '');
    if (!Number.isFinite(total) || total <= 0) {
      this.showToast('Enter the total bill amount before splitting.', 'error');
      return;
    }
    if (!Number.isFinite(people) || people < 2 || people > 50) {
      this.showToast('Split count must be between 2 and 50.', 'error');
      return;
    }
    const share = parseFloat((total / people).toFixed(2));
    this.txAmount.value = String(share);
    if (this.txNotes && !this.txNotes.value.trim()) {
      this.txNotes.value = `My share (1/${people} of ${this.formatCurrency(total)})`;
    }
    this.updateSplitPreview();
    this.showToast(`Updated amount to your 1/${people} share: ${this.formatCurrency(share)}`, 'success');
  }

  getCustomPresets() {
    return this.safeParseJSON(localStorage.getItem('pt_custom_presets')) || [];
  }

  saveCurrentAsPreset() {
    const title = this.txTitle ? this.txTitle.value.trim() : '';
    const amount = parseFloat(this.txAmount ? this.txAmount.value : '');
    const category = this.txCategory ? this.txCategory.value : '';
    const account = this.txAccount ? this.txAccount.value : 'UPI';
    const type = this.txType ? this.txType.value : 'expense';

    if (!title || !Number.isFinite(amount) || amount <= 0) {
      this.showToast('Fill in Description and Amount first to save a preset.', 'info');
      return;
    }

    const custom = this.getCustomPresets();
    const shortTitle = title.length > 14 ? title.slice(0, 14) : title;
    custom.unshift({
      id: `custom-${Date.now()}`,
      label: `${shortTitle} ${this.currency}${amount}`,
      title,
      amount,
      category,
      account,
      type,
      builtin: false
    });
    localStorage.setItem('pt_custom_presets', JSON.stringify(custom.slice(0, 6)));
    this.renderPresets();
    this.showToast(`Saved "${shortTitle}" as a quick preset.`, 'success');
  }

  removeCustomPreset(id) {
    const custom = this.getCustomPresets().filter((p) => p.id !== id);
    localStorage.setItem('pt_custom_presets', JSON.stringify(custom));
    this.renderPresets();
  }

  renderPresets() {
    if (!this.presetChipsContainer) return;
    const all = [...this.getCustomPresets(), ...DEFAULT_PRESETS];
    this.presetChipsContainer.innerHTML = all.map((p) => {
      const style = p.type === 'income'
        ? 'background-color: var(--cash-subtle); color: var(--cash); border: 1px solid transparent;'
        : '';
      const cls = p.type === 'income' ? '' : 'ledger-subtle';
      return `
        <div class="inline-flex items-center rounded-xl overflow-hidden ${cls}" style="${style}">
          <button type="button" class="preset-chip tactile-press min-h-[40px] px-3 text-xs font-semibold tabular-mono" data-preset-id="${this.escapeHTML(p.id)}">${this.escapeHTML(p.label)}</button>
          ${!p.builtin ? `<button type="button" class="remove-preset-btn min-w-[32px] min-h-[40px] pr-2 text-[11px]" aria-label="Remove preset ${this.escapeHTML(p.title)}" data-remove-preset="${this.escapeHTML(p.id)}" style="color: var(--text-muted);"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>` : ''}
        </div>
      `;
    }).join('');

    this.presetChipsContainer.querySelectorAll('.preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = all.find((p) => p.id === btn.dataset.presetId);
        if (found) this.applyPreset(found);
      });
    });
    this.presetChipsContainer.querySelectorAll('.remove-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.removeCustomPreset(btn.dataset.removePreset));
    });
  }

  // ==========================================
  // AUTH & RESEND OTP MODAL FLOWS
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

    // Email OTP Login -> /api/auth/login with { email, otp }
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
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, otp })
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
      this.showAuthInfo(data.devMode ? `Dev mode: check server console for code sent to ${email}.` : `6-digit code sent to ${email}.`);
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
        const res = await fetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password, otp })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Verification failed. Check your code and try again.');
        }
        this.completeAuthSuccess(data);
      } catch (err) {
        this.showAuthError(err.message || 'Could not create account.');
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
        body: JSON.stringify({ email, purpose: 'signup' })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Could not send verification code.');
      }
      this.signupStep = 2;
      if (this.signupOtpTargetEmail) this.signupOtpTargetEmail.textContent = email;
      this.updateAuthUI();
      this.showAuthInfo(data.devMode ? `Dev mode: check server console for code sent to ${email}.` : `Verification code sent to ${email}.`);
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
    this.showToast('Signed out. Viewing Guest Sandbox.', 'info');
  }

  updateUserUI() {
    const isSignedIn = Boolean(this.token && this.user && this.user.name);
    const displayName = isSignedIn ? this.user.name : 'Guest Sandbox';
    const initial = displayName.charAt(0).toUpperCase();

    if (this.guestBanner) this.guestBanner.classList.toggle('hidden', isSignedIn);
    if (this.authBtnText) this.authBtnText.textContent = displayName;
    if (this.userWelcomeText) {
      this.userWelcomeText.textContent = isSignedIn ? `Signed in as ${displayName}` : 'Guest Sandbox (Browser Local)';
    }
    if (this.passbookSyncHint) {
      this.passbookSyncHint.textContent = isSignedIn ? 'Synced with Neon Postgres' : 'Saved in browser sandbox';
    }
    if (this.settingsUserName) this.settingsUserName.textContent = displayName;
    if (this.settingsUserEmail) {
      this.settingsUserEmail.textContent = isSignedIn ? (this.user.email || '') : 'Sign in with Email OTP to sync across devices';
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
  // RENDERING & ANIMATIONS
  // ==========================================
  render() {
    this.renderHomeBalances();
    this.renderBudgetCard();
    this.renderHomeRecentActivity();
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
    this.animateBalance(this.statTotalBalance, 'total', s.totalBalance);
    this.animateBalance(this.statUpiBalance, 'upi', s.upiBalance);
    this.animateBalance(this.statCashBalance, 'cash', s.cashBalance);
    this.animateBalance(this.statPocketMoneyTotal, 'pocket', s.totalPocketMoney);
    this.animateBalance(this.statTotalSpent, 'spent', s.totalSpent);

    const ratio = Number(s.spendRatio) || 0;
    const clamped = Math.min(100, Math.max(0, ratio));
    if (this.allowanceUsedPct) this.allowanceUsedPct.textContent = `${ratio}%`;
    if (this.allowanceProgressFill) {
      this.allowanceProgressFill.style.width = `${clamped}%`;
      this.allowanceProgressFill.style.backgroundColor =
        ratio >= 95 ? 'var(--expense)' : ratio >= 75 ? 'var(--warn)' : 'var(--accent)';
    }
  }

  renderHomeRecentActivity() {
    if (!this.homeRecentList || !this.dashboardEmptyNotice) return;
    const sorted = [...this.transactions].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
    const isEmpty = this.dataStatus === 'ready' && sorted.length === 0;
    this.dashboardEmptyNotice.classList.toggle('hidden', !isEmpty);
    this.homeRecentList.classList.toggle('hidden', isEmpty);

    if (isEmpty) {
      this.homeRecentList.innerHTML = '';
      return;
    }

    this.homeRecentList.innerHTML = sorted.map((t) => {
      const isIncome = t.type === 'income';
      const isTransfer = t.type === 'transfer';
      const id = t._id || t.id;
      const prefix = isIncome ? '+' : isTransfer ? '' : '-';
      const color = isIncome ? 'var(--cash)' : isTransfer ? 'var(--upi)' : 'var(--expense)';
      const bg = isIncome ? 'var(--cash-subtle)' : isTransfer ? 'var(--upi-subtle)' : 'var(--expense-subtle)';
      const allCats = [...CATEGORIES.expense, ...CATEGORIES.income];
      const matched = allCats.find((c) => c.id === t.category);
      const icon = isTransfer ? 'fa-right-left' : (matched ? matched.icon : 'fa-receipt');
      const acc = isTransfer ? `${t.from_account || 'UPI'} to ${t.to_account || 'Cash'}` : (t.account || 'UPI');
      const d = t.date ? new Date(t.date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) : '';

      return `
        <div class="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-9 h-9 rounded-lg flex items-center justify-center shrink-0" style="background-color: ${bg}; color: ${color};">
              <i class="fa-solid ${icon} text-xs" aria-hidden="true"></i>
            </span>
            <div class="min-w-0">
              <p class="text-sm font-bold truncate" style="color: var(--text-primary);">${this.escapeHTML(t.title)}</p>
              <p class="text-xs truncate" style="color: var(--text-muted);">${this.escapeHTML(acc)}${d ? ` &middot; <span class="tabular-mono">${d}</span>` : ''}</p>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-sm font-bold tabular-mono" style="color: ${color};">${prefix}${this.formatCurrency(t.amount)}</span>
            <button type="button" onclick="window.app.repeatTransaction('${this.escapeHTML(id)}')" aria-label="Repeat ${this.escapeHTML(t.title)}" title="Repeat entry" class="tactile-press w-9 h-9 rounded-lg ledger-subtle flex items-center justify-center" style="color: var(--text-muted);">
              <i class="fa-solid fa-rotate-right text-[11px]" aria-hidden="true"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // ==========================================
  // PASSBOOK WITH DATE GROUPING
  // ==========================================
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

  formatDateGroupLabel(dateValue) {
    if (!dateValue) return 'Undated';
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return 'Undated';
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);

    const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (sameDay(d, today)) return 'Today';
    if (sameDay(d, yesterday)) return 'Yesterday';
    return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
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

    // Group by date when sorted chronologically; flat list when sorted by amount
    if (this.filters.sort === 'date-desc' || this.filters.sort === 'date-asc') {
      const groups = new Map();
      list.forEach((tx) => {
        const label = this.formatDateGroupLabel(tx.date);
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(tx);
      });

      this.transactionList.innerHTML = Array.from(groups.entries()).map(([label, items]) => `
        <div class="space-y-2">
          <div class="flex items-center justify-between px-1">
            <span class="text-xs font-bold uppercase tracking-wider" style="color: var(--text-muted);">${this.escapeHTML(label)}</span>
            <span class="text-[11px] tabular-mono" style="color: var(--text-muted);">${items.length} ${items.length === 1 ? 'entry' : 'entries'}</span>
          </div>
          <div class="space-y-2">${items.map((t) => this.renderTransactionItemHTML(t)).join('')}</div>
        </div>
      `).join('');
    } else {
      this.transactionList.innerHTML = `<div class="space-y-2">${list.map((t) => this.renderTransactionItemHTML(t)).join('')}</div>`;
    }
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
      <article class="ledger-surface ledger-interactive rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3">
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

        <div class="flex items-center gap-1.5 shrink-0">
          <span class="text-sm sm:text-base font-bold tabular-mono mr-1" style="color: ${amountColor};">${amountPrefix}${this.formatCurrency(t.amount)}</span>
          <button type="button" onclick="window.app.repeatTransaction('${this.escapeHTML(id)}')" aria-label="Repeat ${this.escapeHTML(t.title)}" title="Repeat entry" class="tactile-press w-10 h-10 rounded-xl flex items-center justify-center ledger-subtle" style="color: var(--text-muted);">
            <i class="fa-solid fa-rotate-right text-xs" aria-hidden="true"></i>
          </button>
          <button type="button" onclick="window.app.deleteTransaction('${this.escapeHTML(id)}', this.closest('article'))" aria-label="Delete ${this.escapeHTML(t.title)}" title="Delete entry" class="tactile-press w-10 h-10 rounded-xl flex items-center justify-center" style="color: var(--text-muted);">
            <i class="fa-solid fa-trash-can text-xs" aria-hidden="true"></i>
          </button>
        </div>
      </article>
    `;
  }

  // ==========================================
  // ANALYTICS (PERIOD + WALLET MIX + CHART)
  // ==========================================
  filterByPeriod(transactions) {
    if (this.chartPeriod === 'all') return transactions;
    const now = new Date();
    if (this.chartPeriod === 'month') {
      const m = now.getMonth();
      const y = now.getFullYear();
      return transactions.filter((t) => {
        if (!t.date) return false;
        const d = new Date(t.date);
        return d.getMonth() === m && d.getFullYear() === y;
      });
    }
    // 30d
    const cutoff = new Date(now);
    cutoff.setDate(now.getDate() - 30);
    return transactions.filter((t) => t.date && new Date(t.date) >= cutoff);
  }

  setChartPeriod(period) {
    this.chartPeriod = period;
    const map = { month: this.chartPeriodMonth, '30d': this.chartPeriod30d, all: this.chartPeriodAll };
    Object.entries(map).forEach(([key, btn]) => {
      if (!btn) return;
      const active = key === period;
      btn.classList.toggle('ledger-surface', active);
      btn.classList.toggle('font-bold', active);
      btn.style.color = active ? 'var(--text-primary)' : 'var(--text-muted)';
    });
    this.renderChart();
  }

  renderChart() {
    const periodExpenses = this.filterByPeriod(this.transactions).filter((t) => t.type === 'expense');

    // Compute UPI vs Cash split across period expenses (regardless of account filter)
    let upiSpent = 0;
    let cashSpent = 0;
    periodExpenses.forEach((t) => {
      const amt = Number(t.amount) || 0;
      if (t.account === 'Cash') cashSpent += amt;
      else upiSpent += amt;
    });
    const combinedSplit = upiSpent + cashSpent;
    const upiPct = combinedSplit > 0 ? Math.round((upiSpent / combinedSplit) * 100) : 0;
    const cashPct = combinedSplit > 0 ? 100 - upiPct : 0;
    if (this.splitUpiPct) this.splitUpiPct.textContent = `${upiPct}%`;
    if (this.splitCashPct) this.splitCashPct.textContent = `${cashPct}%`;
    if (this.splitUpiBar) this.splitUpiBar.style.width = `${upiPct}%`;
    if (this.splitCashBar) this.splitCashBar.style.width = `${cashPct}%`;

    const expenses = periodExpenses.filter((t) =>
      this.chartFilterAccount === 'all' || t.account === this.chartFilterAccount
    );

    const catMap = {};
    let totalSpent = 0;
    expenses.forEach((t) => {
      const cat = t.category || 'Other Expense';
      const amt = Number(t.amount) || 0;
      catMap[cat] = (catMap[cat] || 0) + amt;
      totalSpent += amt;
    });

    const entries = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

    if (this.analyticsAvgExpense) {
      const avg = expenses.length > 0 ? totalSpent / expenses.length : 0;
      this.analyticsAvgExpense.textContent = this.formatCurrency(avg);
    }
    if (this.analyticsTopCategory) {
      this.analyticsTopCategory.textContent = entries.length > 0 ? entries[0][0] : 'None';
    }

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

    if (!this.expenseChartCanvas || typeof Chart === 'undefined') return;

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
          borderColor: isDark ? '#14181F' : '#FFFFFF',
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
            <div class="h-full rounded-full meter-fill" style="width: ${pct}%; background-color: ${color};"></div>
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

  applyPreset(p) {
    this.setType(p.type || 'expense');
    this.setAccount(p.account || 'UPI');
    if (this.txTitle) this.txTitle.value = p.title || '';
    if (this.txAmount) this.txAmount.value = p.amount || '';
    if (this.txCategory && p.category) this.txCategory.value = p.category;
    this.updateSplitPreview();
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
