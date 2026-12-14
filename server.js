const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const db = require('./db');

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'pockettrack_super_secure_jwt_secret_student_2026';
const DEFAULT_USER_EMAIL = 'princeshrivastva12@gmail.com';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Initialize Neon Postgres schema once on startup when configured
if (db.isDbConfigured()) {
  db.ensureSchema()
    .then(() => {
      console.log('✅ Connected to Neon Serverless Postgres Cloud Database');
    })
    .catch((err) => {
      console.error('❌ Neon Postgres Connection Error:', err.message);
    });
} else {
  console.log('⚠️  DATABASE_URL is not set in .env. Server running in local demo mode.');
}

// JWT Helper
function generateToken(id) {
  return jwt.sign({ id }, JWT_SECRET, { expiresIn: '30d' });
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    defaultCurrency: row.default_currency || '₹',
    isVerified: Boolean(row.is_verified),
    createdAt: row.created_at
  };
}

function formatTransaction(row) {
  if (!row) return null;
  return {
    _id: row.id,
    id: row.id,
    userId: row.user_id,
    title: row.title,
    amount: Number(row.amount),
    type: row.type,
    account: row.account,
    from_account: row.from_account,
    to_account: row.to_account,
    category: row.category,
    date: row.date,
    notes: row.notes || '',
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
  };
}

// Auth Helper to extract user from token
async function getAuthUser(req) {
  let token = null;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.id) return null;

    if (!db.isDbConfigured()) {
      if (decoded.id === 'demo-user') {
        return {
          id: 'demo-user',
          name: 'Prince Shrivastva',
          email: DEFAULT_USER_EMAIL,
          default_currency: '₹',
          is_verified: true,
          created_at: new Date().toISOString()
        };
      }
      return null;
    }

    if (!UUID_REGEX.test(decoded.id)) return null;

    const { rows } = await db.query(
      'SELECT id, name, email, default_currency, is_verified, created_at, updated_at FROM users WHERE id = $1 LIMIT 1',
      [decoded.id]
    );
    return rows[0] || null;
  } catch (err) {
    return null;
  }
}

// Middleware: Require Authentication
async function requireAuth(req, res, next) {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Authentication required. Please log in.' });
  }
  req.user = user;
  next();
}

// Middleware: Optional Authentication (attaches req.user if token present)
async function optionalAuth(req, res, next) {
  req.user = await getAuthUser(req);
  next();
}

async function findOrCreateDefaultUser() {
  let { rows } = await db.query(
    'SELECT id, name, email, default_currency, is_verified, created_at FROM users WHERE email = $1 LIMIT 1',
    [DEFAULT_USER_EMAIL]
  );
  if (rows[0]) return rows[0];

  ({ rows } = await db.query(
    'SELECT id, name, email, default_currency, is_verified, created_at FROM users ORDER BY created_at ASC LIMIT 1'
  ));
  if (rows[0]) return rows[0];

  const userId = crypto.randomUUID();
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash('password123', salt);

  const inserted = await db.query(
    `INSERT INTO users (id, name, email, password_hash, default_currency, is_verified)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (email) DO UPDATE SET updated_at = NOW()
     RETURNING id, name, email, default_currency, is_verified, created_at`,
    [userId, 'Prince Shrivastva', DEFAULT_USER_EMAIL, passwordHash, '₹', false]
  );
  return inserted.rows[0];
}

// Helper: Get active or default primary user so data is ALWAYS accessible
async function getActiveOrDefaultUserId(req, { createIfMissing = false } = {}) {
  if (req.user && req.user.id) return req.user.id;
  if (!db.isDbConfigured()) return null;

  try {
    if (createIfMissing) {
      const user = await findOrCreateDefaultUser();
      return user ? user.id : null;
    }

    const { rows } = await db.query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [DEFAULT_USER_EMAIL]
    );
    if (rows[0]) return rows[0].id;

    const fallback = await db.query('SELECT id FROM users ORDER BY created_at ASC LIMIT 1');
    return fallback.rows[0] ? fallback.rows[0].id : null;
  } catch (e) {
    return null;
  }
}

// Fallback in-memory demo data
let localDemoStore = [
  {
    _id: 'demo-1',
    id: 'demo-1',
    userId: null,
    title: 'Monthly Pocket Money from Parents',
    amount: 5000,
    type: 'income',
    account: 'UPI',
    from_account: null,
    to_account: null,
    category: 'Pocket Money',
    date: new Date(),
    notes: 'Direct transfer to UPI'
  },
  {
    _id: 'demo-2',
    id: 'demo-2',
    userId: null,
    title: 'Campus ATM Cash Withdrawal',
    amount: 1500,
    type: 'transfer',
    account: 'UPI',
    from_account: 'UPI',
    to_account: 'Cash',
    category: 'Transfer',
    date: new Date(),
    notes: 'Cash in pocket'
  }
];

// Helper to compute summary calculations
function calculateSummary(transactions) {
  let upiBalance = 0;
  let cashBalance = 0;
  let totalPocketMoney = 0;
  let totalSpent = 0;
  const categoryMap = {};

  transactions.forEach((tx) => {
    const amt = Number(tx.amount) || 0;
    const txType = tx.type;

    if (txType === 'income') {
      totalPocketMoney += amt;
      if (tx.account === 'UPI') upiBalance += amt;
      else if (tx.account === 'Cash') cashBalance += amt;
    } else if (txType === 'expense') {
      totalSpent += amt;
      if (tx.account === 'UPI') upiBalance -= amt;
      else if (tx.account === 'Cash') cashBalance -= amt;

      const cat = tx.category || 'Other Expense';
      categoryMap[cat] = (categoryMap[cat] || 0) + amt;
    } else if (txType === 'transfer') {
      const fromAcc = tx.from_account || (tx.account === 'UPI' ? 'UPI' : 'Cash');
      const toAcc = tx.to_account || (fromAcc === 'UPI' ? 'Cash' : 'UPI');

      if (fromAcc === 'UPI') upiBalance -= amt;
      else if (fromAcc === 'Cash') cashBalance -= amt;

      if (toAcc === 'UPI') upiBalance += amt;
      else if (toAcc === 'Cash') cashBalance += amt;
    }
  });

  return {
    upiBalance,
    cashBalance,
    totalBalance: upiBalance + cashBalance,
    totalPocketMoney,
    totalSpent,
    remainingPocketMoney: totalPocketMoney - totalSpent,
    spendRatio: totalPocketMoney > 0 ? parseFloat(((totalSpent / totalPocketMoney) * 100).toFixed(1)) : 0,
    categoryBreakdown: categoryMap
  };
}

async function getUserSummary(userId) {
  const { rows } = userId
    ? await db.query('SELECT * FROM transactions WHERE user_id = $1', [userId])
    : await db.query('SELECT * FROM transactions');
  return calculateSummary(rows.map(formatTransaction));
}

// ==========================================
// 1. AUTHENTICATION ROUTES
// ==========================================

// Auto-Login / Default Session (Guarantees instant access on any device)
app.post('/api/auth/auto-login', async (req, res) => {
  try {
    if (!db.isDbConfigured()) {
      const token = generateToken('demo-user');
      return res.json({
        success: true,
        token,
        user: {
          id: 'demo-user',
          name: 'Prince Shrivastva',
          email: DEFAULT_USER_EMAIL,
          defaultCurrency: '₹'
        },
        isDemo: true
      });
    }

    const user = await findOrCreateDefaultUser();
    const token = generateToken(user.id);
    return res.json({
      success: true,
      token,
      user: formatUser(user)
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Signup: Register new user
app.post('/api/auth/signup', async (req, res) => {
  try {
    if (!db.isDbConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'Database is not configured. Set DATABASE_URL to create an account.'
      });
    }

    const { name, email, password } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'Please enter Name, Email, and Password.' });
    }

    if (password.length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existing = await db.query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
    if (existing.rows[0]) {
      return res.status(400).json({ success: false, error: 'An account with this email already exists. Please log in.' });
    }

    const userId = crypto.randomUUID();
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const { rows } = await db.query(
      `INSERT INTO users (id, name, email, password_hash)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, default_currency, is_verified, created_at`,
      [userId, name.trim(), cleanEmail, passwordHash]
    );

    const newUser = rows[0];
    const token = generateToken(newUser.id);

    return res.status(201).json({
      success: true,
      token,
      user: formatUser(newUser),
      message: 'Account created successfully! Your data is saved permanently.'
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ success: false, error: err.message || 'Server error during signup.' });
  }
});

// Login: Authenticate existing user
app.post('/api/auth/login', async (req, res) => {
  try {
    if (!db.isDbConfigured()) {
      return res.status(503).json({
        success: false,
        error: 'Database is not configured. Set DATABASE_URL to log in.'
      });
    }

    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, error: 'Please provide both email and password.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const { rows } = await db.query(
      'SELECT id, name, email, password_hash, default_currency, is_verified, created_at FROM users WHERE email = $1 LIMIT 1',
      [cleanEmail]
    );
    const user = rows[0];

    if (!user) {
      return res.status(401).json({ success: false, error: 'No account found with this email address.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ success: false, error: 'Incorrect password. Please try again.' });
    }

    const token = generateToken(user.id);

    return res.json({
      success: true,
      token,
      user: formatUser(user),
      message: `Welcome back, ${user.name}!`
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, error: err.message || 'Server error during login.' });
  }
});

// Get Current User Profile
app.get('/api/auth/me', requireAuth, async (req, res) => {
  res.json({
    success: true,
    user: formatUser(req.user)
  });
});

// Update Profile Settings (Currency preference, name)
app.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const { name, defaultCurrency } = req.body;

    if (!db.isDbConfigured()) {
      return res.json({
        success: true,
        user: {
          id: req.user.id,
          name: name ? name.trim() : req.user.name,
          email: req.user.email,
          defaultCurrency: defaultCurrency || req.user.default_currency || '₹'
        },
        message: 'Profile updated successfully.'
      });
    }

    const { rows } = await db.query(
      `UPDATE users
       SET name = COALESCE($1, name),
           default_currency = COALESCE($2, default_currency),
           updated_at = NOW()
       WHERE id = $3
       RETURNING id, name, email, default_currency, is_verified, created_at`,
      [name ? name.trim() : null, defaultCurrency || null, req.user.id]
    );

    res.json({
      success: true,
      user: formatUser(rows[0]),
      message: 'Profile updated successfully.'
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// 2. TRANSACTION ROUTES (USER-PARTITIONED & ALWAYS ACCESSIBLE)
// ==========================================

// Database Connection Status
app.get('/api/status', async (req, res) => {
  if (!db.isDbConfigured()) {
    return res.json({
      connected: false,
      mode: 'Local Demo Mode (DATABASE_URL Not Configured)',
      message: 'Running in demo storage. Add your Neon Postgres DATABASE_URL in .env to persist to the cloud.'
    });
  }

  try {
    await db.query('SELECT 1');
    return res.json({
      connected: true,
      mode: 'Neon Serverless Postgres (Permanent Cloud DB)',
      message: 'Connected permanently to Neon Serverless Postgres cloud database.'
    });
  } catch (err) {
    return res.json({
      connected: false,
      mode: 'Neon Serverless Postgres (Connection Error)',
      message: `Neon Postgres connection failed: ${err.message}`
    });
  }
});

// Get All Transactions for Active User (Always Accessible)
app.get('/api/transactions', optionalAuth, async (req, res) => {
  try {
    const { account, type, category } = req.query;

    if (db.isDbConfigured()) {
      const userId = await getActiveOrDefaultUserId(req);
      const conditions = [];
      const params = [];

      if (userId) {
        params.push(userId);
        conditions.push(`user_id = $${params.length}`);
      }

      if (account && account !== 'all') {
        params.push(account);
        const idx = params.length;
        conditions.push(`(account = $${idx} OR from_account = $${idx} OR to_account = $${idx})`);
      }

      const hasSubFilters = (account && account !== 'all') || (type && type !== 'all') || (category && category !== 'all');

      if (type && type !== 'all') {
        params.push(type);
        conditions.push(`type = $${params.length}`);
      }

      if (category && category !== 'all') {
        params.push(category);
        conditions.push(`category = $${params.length}`);
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const { rows } = await db.query(
        `SELECT * FROM transactions ${whereClause} ORDER BY date DESC, created_at DESC`,
        params
      );

      const transactions = rows.map(formatTransaction);
      const summary = hasSubFilters ? await getUserSummary(userId) : calculateSummary(transactions);

      return res.json({
        success: true,
        transactions,
        summary,
        isCloud: true,
        authenticated: !!req.user,
        user: req.user ? { id: req.user.id, name: req.user.name, email: req.user.email } : null
      });
    } else {
      let filtered = [...localDemoStore];
      if (account && account !== 'all') {
        filtered = filtered.filter((t) => t.account === account || t.from_account === account || t.to_account === account);
      }
      if (type && type !== 'all') filtered = filtered.filter((t) => t.type === type);
      if (category && category !== 'all') filtered = filtered.filter((t) => t.category === category);

      filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
      const summary = calculateSummary(localDemoStore);

      return res.json({ success: true, transactions: filtered, summary, isCloud: false, authenticated: !!req.user });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Create a Transaction (Always Saves Permanently to Active User)
app.post('/api/transactions', optionalAuth, async (req, res) => {
  try {
    const { title, amount, type, account, category, date, notes } = req.body;

    if (!title || !amount || !category) {
      return res.status(400).json({ success: false, error: 'Please provide Title, Amount, and Category.' });
    }

    const numericAmount = parseFloat(parseFloat(amount).toFixed(2));
    if (isNaN(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be greater than zero.' });
    }

    const txId = crypto.randomUUID();
    const parsedDate = date ? new Date(date) : new Date();
    const validDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const txType = type || 'expense';
    const txAccount = account || 'UPI';

    if (db.isDbConfigured()) {
      const userId = await getActiveOrDefaultUserId(req, { createIfMissing: true });
      const { rows } = await db.query(
        `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          txId,
          userId,
          title.trim(),
          numericAmount,
          txType,
          txAccount,
          null,
          null,
          category.trim(),
          validDate.toISOString(),
          notes ? notes.trim() : ''
        ]
      );

      const newTx = formatTransaction(rows[0]);
      const summary = await getUserSummary(userId);
      return res.status(201).json({ success: true, transaction: newTx, summary });
    } else {
      const newTx = {
        _id: txId,
        id: txId,
        userId: null,
        title: title.trim(),
        amount: numericAmount,
        type: txType,
        account: txAccount,
        from_account: null,
        to_account: null,
        category: category.trim(),
        date: validDate,
        notes: notes ? notes.trim() : '',
        created_at: new Date().toISOString(),
        createdAt: new Date()
      };
      localDemoStore.unshift(newTx);
      const summary = calculateSummary(localDemoStore);
      return res.status(201).json({ success: true, transaction: newTx, summary });
    }
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Quick Account Transfer (Always Saves Permanently to Active User)
app.post('/api/transactions/transfer', optionalAuth, async (req, res) => {
  try {
    const { fromAccount, toAccount, amount, notes } = req.body;
    const numAmount = parseFloat(amount);

    if (!numAmount || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a valid transfer amount.' });
    }

    if (fromAccount === toAccount) {
      return res.status(400).json({ success: false, error: 'Source and destination accounts must be different.' });
    }

    const txId = crypto.randomUUID();
    const memo = notes || `Transfer from ${fromAccount} to ${toAccount}`;

    if (db.isDbConfigured()) {
      const userId = await getActiveOrDefaultUserId(req, { createIfMissing: true });
      const { rows } = await db.query(
        `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          txId,
          userId,
          `Transfer to ${toAccount}`,
          parseFloat(numAmount.toFixed(2)),
          'transfer',
          fromAccount,
          fromAccount,
          toAccount,
          'Transfer',
          new Date().toISOString(),
          memo
        ]
      );

      const createdTransfer = formatTransaction(rows[0]);
      const summary = await getUserSummary(userId);
      return res.json({ success: true, transactions: [createdTransfer], summary });
    } else {
      const transferTx = {
        _id: txId,
        id: txId,
        userId: null,
        title: `Transfer to ${toAccount}`,
        amount: numAmount,
        type: 'transfer',
        account: fromAccount,
        from_account: fromAccount,
        to_account: toAccount,
        category: 'Transfer',
        date: new Date(),
        notes: memo,
        created_at: new Date().toISOString()
      };
      localDemoStore.unshift(transferTx);
      const summary = calculateSummary(localDemoStore);
      return res.json({ success: true, transactions: [transferTx], summary });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Delete a Transaction
app.delete('/api/transactions/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;

    if (db.isDbConfigured()) {
      if (!UUID_REGEX.test(id)) {
        return res.status(404).json({ success: false, error: 'Transaction not found or unauthorized.' });
      }

      const userId = await getActiveOrDefaultUserId(req);
      const { rows } = userId
        ? await db.query('DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId])
        : await db.query('DELETE FROM transactions WHERE id = $1 RETURNING id', [id]);

      if (!rows[0]) {
        return res.status(404).json({ success: false, error: 'Transaction not found or unauthorized.' });
      }

      const summary = await getUserSummary(userId);
      return res.json({ success: true, message: 'Transaction permanently deleted from Neon Postgres.', summary });
    } else {
      const initialLength = localDemoStore.length;
      localDemoStore = localDemoStore.filter((t) => t._id !== id && t.id !== id);
      if (localDemoStore.length === initialLength) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }
      const summary = calculateSummary(localDemoStore);
      return res.json({ success: true, message: 'Transaction deleted successfully.', summary });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Serve frontend for all standard requests
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server locally if run directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`🚀 Student Expense Tracker server running at: http://localhost:${PORT}`);
  });
}

module.exports = app;
