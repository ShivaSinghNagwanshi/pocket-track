const express = require('express');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const { query, isDbConfigured, ensureSchema } = require('./db');
const { sendOtpEmail } = require('./services/email');
const { createOtpRecord, verifyOtpRecord } = require('./services/otpStore');

const app = express();
const PORT = process.env.PORT || 5000;
const DEV_JWT_FALLBACK = 'pockettrack_dev_only_jwt_secret_change_in_production';
const JWT_SECRET = process.env.JWT_SECRET || DEV_JWT_FALLBACK;

if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('CRITICAL: JWT_SECRET is not set in production environment!');
  } else {
    console.warn('WARN: JWT_SECRET is not set. Using development fallback secret.');
  }
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database connection state (Neon Serverless Postgres)
let dbReady = false;

async function initDatabase() {
  if (!isDbConfigured()) return false;
  try {
    await ensureSchema();
    dbReady = true;
    return true;
  } catch (err) {
    dbReady = false;
    console.error('Neon Postgres Schema/Connection Error:', err.message);
    return false;
  }
}

if (isDbConfigured()) {
  initDatabase().then((ok) => {
    if (ok) console.log('Connected to Neon Serverless Postgres');
  });
} else {
  console.log('DATABASE_URL is not set in .env. Server running in local demo mode.');
}

// Ensure Neon schema before API requests when DATABASE_URL is configured
app.use(async (req, res, next) => {
  if (req.path.startsWith('/api') && isDbConfigured() && !dbReady) {
    await initDatabase();
  }
  next();
});

// In-memory fallback stores when DATABASE_URL is not configured
const localUsers = new Map(); // id -> user
const localTransactions = []; // array of tx objects
const localIous = [];
const localGoals = [];
const localRecurring = [];

function generateToken(id) {
  return jwt.sign({ id }, JWT_SECRET, { expiresIn: '30d' });
}

function sanitizeUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    defaultCurrency: user.default_currency || user.defaultCurrency || '₹',
    isVerified: Boolean(user.is_verified ?? user.isVerified ?? false),
    createdAt: user.created_at || user.createdAt
  };
}

function formatTransaction(row) {
  return {
    id: row.id,
    _id: row.id,
    userId: row.user_id ?? row.userId,
    title: row.title,
    amount: Number(row.amount),
    type: row.type,
    account: row.account || null,
    from_account: row.from_account || null,
    to_account: row.to_account || null,
    category: row.category,
    date: row.date,
    notes: row.notes || '',
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : row.created_at
  };
}

async function getAuthUser(req) {
  let token = null;
  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
    token = req.headers.authorization.split(' ')[1];
  }
  if (!token) return null;

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (!decoded || !decoded.id) return null;

    if (dbReady) {
      const result = await query(
        'SELECT id, name, email, default_currency, is_verified, created_at FROM users WHERE id = $1 LIMIT 1',
        [decoded.id]
      );
      return result.rows[0] || null;
    }

    return localUsers.get(decoded.id) || null;
  } catch (err) {
    return null;
  }
}

async function requireAuth(req, res, next) {
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, error: 'Authentication required. Please sign in.' });
  }
  req.user = user;
  next();
}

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

function findLocalUserByEmail(email) {
  for (const user of localUsers.values()) {
    if (user.email === email) return user;
  }
  return null;
}

// ==========================================
// 1. AUTHENTICATION & RESEND OTP ROUTES
// ==========================================

async function handleRequestOtp(req, res) {
  try {
    const { email, purpose } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPurpose = purpose === 'login' ? 'login' : 'signup';

    if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'Please enter a valid email address.' });
    }

    if (dbReady) {
      const existing = await query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
      if (cleanPurpose === 'signup' && existing.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'An account with this email already exists. Please sign in.' });
      }
      if (cleanPurpose === 'login' && existing.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'No account found with this email address.' });
      }
    } else {
      const existing = findLocalUserByEmail(cleanEmail);
      if (cleanPurpose === 'signup' && existing) {
        return res.status(400).json({ success: false, error: 'An account with this email already exists. Please sign in.' });
      }
      if (cleanPurpose === 'login' && !existing) {
        return res.status(404).json({ success: false, error: 'No account found with this email address.' });
      }
    }

    const record = await createOtpRecord(cleanEmail, cleanPurpose);
    if (record.rateLimited) {
      return res.status(429).json({
        success: false,
        error: `Please wait ${record.retryAfterSeconds}s before requesting another code.`
      });
    }

    const delivery = await sendOtpEmail({
      to: cleanEmail,
      otp: record.otp,
      purpose: cleanPurpose
    });

    return res.json({
      success: true,
      sent: delivery.sent,
      devMode: delivery.devMode,
      message: delivery.message
    });
  } catch (err) {
    console.error('OTP request error:', err);
    return res.status(500).json({ success: false, error: 'Failed to send verification code.' });
  }
}

app.post('/api/auth/request-otp', handleRequestOtp);
app.post('/api/auth/send-otp', handleRequestOtp);

app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { email, otp, purpose } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPurpose = purpose === 'login' ? 'login' : 'signup';

    if (!cleanEmail) {
      return res.status(400).json({ success: false, error: 'Email address is required.' });
    }

    const result = await verifyOtpRecord(cleanEmail, cleanPurpose, otp, { consume: false });
    if (!result.valid) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }

    return res.json({
      success: true,
      verified: true,
      message: 'Verification code confirmed.'
    });
  } catch (err) {
    console.error('OTP verify error:', err);
    return res.status(500).json({ success: false, error: 'Failed to verify code.' });
  }
});

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password, otp } = req.body || {};

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, error: 'Please enter Name, Email, and Password.' });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();

    const otpCheck = await verifyOtpRecord(cleanEmail, 'signup', otp, { consume: true });
    if (!otpCheck.valid) {
      return res.status(otpCheck.status || 400).json({ success: false, error: otpCheck.error });
    }

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(String(password), 10);

    if (dbReady) {
      const existing = await query('SELECT id FROM users WHERE email = $1 LIMIT 1', [cleanEmail]);
      if (existing.rows.length > 0) {
        return res.status(400).json({ success: false, error: 'An account with this email already exists. Please sign in.' });
      }

      const inserted = await query(
        `INSERT INTO users (id, name, email, password_hash, default_currency, is_verified)
         VALUES ($1, $2, $3, $4, '₹', TRUE)
         RETURNING id, name, email, default_currency, is_verified, created_at`,
        [userId, name.trim(), cleanEmail, passwordHash]
      );
      const user = inserted.rows[0];
      const token = generateToken(user.id);

      return res.status(201).json({
        success: true,
        token,
        user: sanitizeUser(user),
        message: 'Account verified and created successfully.'
      });
    }

    if (findLocalUserByEmail(cleanEmail)) {
      return res.status(400).json({ success: false, error: 'An account with this email already exists. Please sign in.' });
    }

    const newUser = {
      id: userId,
      name: name.trim(),
      email: cleanEmail,
      password_hash: passwordHash,
      default_currency: '₹',
      is_verified: true,
      created_at: new Date().toISOString()
    };
    localUsers.set(userId, newUser);
    const token = generateToken(userId);

    return res.status(201).json({
      success: true,
      token,
      user: sanitizeUser(newUser),
      message: 'Account verified and created successfully.'
    });
  } catch (err) {
    console.error('Signup error:', err);
    return res.status(500).json({ success: false, error: 'Server error during signup.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password, otp } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();

    if (!cleanEmail || (!password && !otp)) {
      return res.status(400).json({ success: false, error: 'Please provide your email and either a password or verification code.' });
    }

    let user = null;
    if (dbReady) {
      const result = await query(
        'SELECT id, name, email, password_hash, default_currency, is_verified, created_at FROM users WHERE email = $1 LIMIT 1',
        [cleanEmail]
      );
      user = result.rows[0] || null;
    } else {
      user = findLocalUserByEmail(cleanEmail);
    }

    if (!user) {
      return res.status(401).json({ success: false, error: 'No account found with this email address.' });
    }

    if (otp) {
      const otpCheck = await verifyOtpRecord(cleanEmail, 'login', otp, { consume: true });
      if (!otpCheck.valid) {
        return res.status(otpCheck.status || 401).json({ success: false, error: otpCheck.error });
      }
      if (dbReady && !user.is_verified) {
        await query('UPDATE users SET is_verified = TRUE, updated_at = NOW() WHERE id = $1', [user.id]);
        user.is_verified = true;
      } else {
        user.is_verified = true;
      }
    } else {
      const isMatch = await bcrypt.compare(String(password), user.password_hash);
      if (!isMatch) {
        return res.status(401).json({ success: false, error: 'Incorrect password. Please try again.' });
      }
    }

    const token = generateToken(user.id);
    return res.json({
      success: true,
      token,
      user: sanitizeUser(user),
      message: `Welcome back, ${user.name}!`
    });
  } catch (err) {
    console.error('Login error:', err);
    return res.status(500).json({ success: false, error: 'Server error during login.' });
  }
});

app.get('/api/auth/me', requireAuth, async (req, res) => {
  return res.json({
    success: true,
    user: sanitizeUser(req.user)
  });
});

app.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const { name, defaultCurrency } = req.body || {};

    if (dbReady) {
      const updatedName = name ? name.trim() : req.user.name;
      const updatedCurrency = defaultCurrency || req.user.default_currency || '₹';
      const result = await query(
        `UPDATE users SET name = $1, default_currency = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING id, name, email, default_currency, is_verified, created_at`,
        [updatedName, updatedCurrency, req.user.id]
      );
      return res.json({
        success: true,
        user: sanitizeUser(result.rows[0]),
        message: 'Profile updated successfully.'
      });
    }

    if (name) req.user.name = name.trim();
    if (defaultCurrency) req.user.default_currency = defaultCurrency;
    return res.json({
      success: true,
      user: sanitizeUser(req.user),
      message: 'Profile updated successfully.'
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to update profile.' });
  }
});

// ==========================================
// 2. TRANSACTION ROUTES (STRICTLY AUTHENTICATED)
// ==========================================

app.get('/api/status', async (req, res) => {
  if (isDbConfigured() && !dbReady) {
    await initDatabase();
  }
  res.json({
    connected: dbReady,
    engine: dbReady ? 'Neon Postgres' : 'Local Demo Mode',
    mode: dbReady ? 'Neon Serverless Postgres (Cloud DB)' : 'Local Demo Mode (DATABASE_URL Not Configured)',
    message: dbReady
      ? 'Connected to Neon Serverless Postgres.'
      : 'Running in local demo mode. Set DATABASE_URL in .env for Neon Postgres persistence.'
  });
});

app.get('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { account, type, category } = req.query;
    const userId = req.user.id;

    if (dbReady) {
      const conditions = ['user_id = $1'];
      const params = [userId];
      let idx = 2;

      if (account && account !== 'all') {
        conditions.push(`(account = $${idx} OR from_account = $${idx} OR to_account = $${idx})`);
        params.push(account);
        idx++;
      }
      if (type && type !== 'all') {
        conditions.push(`type = $${idx}`);
        params.push(type);
        idx++;
      }
      if (category && category !== 'all') {
        conditions.push(`category = $${idx}`);
        params.push(category);
        idx++;
      }

      const filteredRes = await query(
        `SELECT * FROM transactions WHERE ${conditions.join(' AND ')} ORDER BY date DESC, created_at DESC`,
        params
      );
      const allRes = await query(
        'SELECT * FROM transactions WHERE user_id = $1 ORDER BY date DESC, created_at DESC',
        [userId]
      );

      const transactions = filteredRes.rows.map(formatTransaction);
      const summary = calculateSummary(allRes.rows.map(formatTransaction));

      return res.json({
        success: true,
        transactions,
        summary,
        isCloud: true,
        authenticated: true,
        user: sanitizeUser(req.user)
      });
    }

    const userAll = localTransactions.filter((t) => t.userId === userId);
    let filtered = [...userAll];
    if (account && account !== 'all') {
      filtered = filtered.filter((t) => t.account === account || t.from_account === account || t.to_account === account);
    }
    if (type && type !== 'all') filtered = filtered.filter((t) => t.type === type);
    if (category && category !== 'all') filtered = filtered.filter((t) => t.category === category);
    filtered.sort((a, b) => new Date(b.date) - new Date(a.date));

    return res.json({
      success: true,
      transactions: filtered,
      summary: calculateSummary(userAll),
      isCloud: false,
      authenticated: true,
      user: sanitizeUser(req.user)
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Failed to load transactions.' });
  }
});

app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { title, amount, type, account, category, date, notes } = req.body || {};

    if (!title || !amount || !category) {
      return res.status(400).json({ success: false, error: 'Please provide Title, Amount, and Category.' });
    }

    const numAmount = parseFloat(parseFloat(amount).toFixed(2));
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be greater than zero.' });
    }

    const txId = crypto.randomUUID();
    const parsedDate = date ? new Date(date) : new Date();
    const validDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    const userId = req.user.id;
    const txType = type === 'income' ? 'income' : 'expense';
    const txAccount = account === 'Cash' ? 'Cash' : 'UPI';

    if (dbReady) {
      const inserted = await query(
        `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
         VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, $8, $9)
         RETURNING *`,
        [txId, userId, title.trim(), numAmount, txType, txAccount, category.trim(), validDate.toISOString(), notes ? notes.trim() : '']
      );
      const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
      const summary = calculateSummary(allRes.rows.map(formatTransaction));

      return res.status(201).json({
        success: true,
        transaction: formatTransaction(inserted.rows[0]),
        summary
      });
    }

    const newTx = {
      id: txId,
      _id: txId,
      userId,
      title: title.trim(),
      amount: numAmount,
      type: txType,
      account: txAccount,
      from_account: null,
      to_account: null,
      category: category.trim(),
      date: validDate.toISOString(),
      notes: notes ? notes.trim() : '',
      created_at: new Date().toISOString()
    };
    localTransactions.unshift(newTx);
    const userAll = localTransactions.filter((t) => t.userId === userId);
    return res.status(201).json({ success: true, transaction: newTx, summary: calculateSummary(userAll) });
  } catch (error) {
    return res.status(400).json({ success: false, error: 'Failed to create transaction.' });
  }
});

app.post('/api/transactions/transfer', requireAuth, async (req, res) => {
  try {
    const { fromAccount, toAccount, amount, notes } = req.body || {};
    const numAmount = parseFloat(parseFloat(amount).toFixed(2));

    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a valid transfer amount.' });
    }
    if (!['UPI', 'Cash'].includes(fromAccount) || !['UPI', 'Cash'].includes(toAccount)) {
      return res.status(400).json({ success: false, error: 'Invalid account selected.' });
    }
    if (fromAccount === toAccount) {
      return res.status(400).json({ success: false, error: 'Source and destination accounts must be different.' });
    }

    const txId = crypto.randomUUID();
    const userId = req.user.id;
    const memo = notes ? String(notes).trim() : `Transfer from ${fromAccount} to ${toAccount}`;

    if (dbReady) {
      const inserted = await query(
        `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
         VALUES ($1, $2, $3, $4, 'transfer', $5, $6, $7, 'Transfer', NOW(), $8)
         RETURNING *`,
        [txId, userId, `Transfer to ${toAccount}`, numAmount, fromAccount, fromAccount, toAccount, memo]
      );
      const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
      const summary = calculateSummary(allRes.rows.map(formatTransaction));
      return res.json({ success: true, transactions: [formatTransaction(inserted.rows[0])], summary });
    }

    const transferTx = {
      id: txId,
      _id: txId,
      userId,
      title: `Transfer to ${toAccount}`,
      amount: numAmount,
      type: 'transfer',
      account: fromAccount,
      from_account: fromAccount,
      to_account: toAccount,
      category: 'Transfer',
      date: new Date().toISOString(),
      notes: memo,
      created_at: new Date().toISOString()
    };
    localTransactions.unshift(transferTx);
    const userAll = localTransactions.filter((t) => t.userId === userId);
    return res.json({ success: true, transactions: [transferTx], summary: calculateSummary(userAll) });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Failed to process transfer.' });
  }
});

app.put('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const { title, amount, type, account, category, date, notes } = req.body || {};

    if (!title || !amount || !category) {
      return res.status(400).json({ success: false, error: 'Please provide Title, Amount, and Category.' });
    }
    const numAmount = parseFloat(parseFloat(amount).toFixed(2));
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Amount must be greater than zero.' });
    }
    const txType = ['income', 'expense', 'transfer'].includes(type) ? type : 'expense';
    const txAccount = account === 'Cash' ? 'Cash' : 'UPI';
    const parsedDate = date ? new Date(date) : new Date();
    const validDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;

    if (dbReady) {
      const updated = await query(
        `UPDATE transactions
         SET title = $1, amount = $2, type = $3, account = $4, category = $5, date = $6, notes = $7
         WHERE id = $8 AND user_id = $9
         RETURNING *`,
        [title.trim(), numAmount, txType, txAccount, category.trim(), validDate.toISOString(), notes ? String(notes).trim() : '', id, userId]
      );
      if (updated.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Transaction not found.' });
      }
      const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
      return res.json({
        success: true,
        transaction: formatTransaction(updated.rows[0]),
        summary: calculateSummary(allRes.rows.map(formatTransaction))
      });
    }

    const tx = localTransactions.find((t) => (t.id === id || t._id === id) && t.userId === userId);
    if (!tx) {
      return res.status(404).json({ success: false, error: 'Transaction not found.' });
    }
    tx.title = title.trim();
    tx.amount = numAmount;
    tx.type = txType;
    tx.account = txAccount;
    tx.category = category.trim();
    tx.date = validDate.toISOString();
    tx.notes = notes ? String(notes).trim() : '';

    const userAll = localTransactions.filter((t) => t.userId === userId);
    return res.json({ success: true, transaction: tx, summary: calculateSummary(userAll) });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Failed to update transaction.' });
  }
});

app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    if (dbReady) {
      const deleted = await query(
        'DELETE FROM transactions WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, userId]
      );
      if (deleted.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'Transaction not found or unauthorized.' });
      }
      const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
      const summary = calculateSummary(allRes.rows.map(formatTransaction));
      return res.json({ success: true, message: 'Transaction permanently deleted from Neon Postgres.', summary });
    }

    const idx = localTransactions.findIndex((t) => (t.id === id || t._id === id) && t.userId === userId);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'Transaction not found.' });
    }
    localTransactions.splice(idx, 1);
    const userAll = localTransactions.filter((t) => t.userId === userId);
    return res.json({ success: true, message: 'Transaction deleted successfully.', summary: calculateSummary(userAll) });
  } catch (error) {
    return res.status(500).json({ success: false, error: 'Failed to delete transaction.' });
  }
});

// ==========================================
// 3. FRIENDS IOU / SPLIT TRACKER ROUTES
// ==========================================

app.get('/api/ious', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    if (dbReady) {
      const result = await query(
        'SELECT * FROM ious WHERE user_id = $1 ORDER BY settled ASC, created_at DESC',
        [userId]
      );
      return res.json({
        success: true,
        ious: result.rows.map((r) => ({ ...r, amount: Number(r.amount) }))
      });
    }
    const items = localIous
      .filter((i) => i.user_id === userId)
      .sort((a, b) => Number(a.settled) - Number(b.settled) || new Date(b.created_at) - new Date(a.created_at));
    return res.json({ success: true, ious: items });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load IOUs.' });
  }
});

app.post('/api/ious', requireAuth, async (req, res) => {
  try {
    const { person_name, amount, direction, note } = req.body || {};
    const numAmount = parseFloat(parseFloat(amount).toFixed(2));
    if (!person_name || !Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a friend name and valid amount.' });
    }
    const dir = direction === 'i_owe' ? 'i_owe' : 'owed_to_me';
    const id = crypto.randomUUID();
    const userId = req.user.id;

    if (dbReady) {
      const inserted = await query(
        `INSERT INTO ious (id, user_id, person_name, amount, direction, note, settled)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE) RETURNING *`,
        [id, userId, person_name.trim(), numAmount, dir, note ? String(note).trim() : '']
      );
      const row = inserted.rows[0];
      return res.status(201).json({ success: true, iou: { ...row, amount: Number(row.amount) } });
    }

    const iou = {
      id,
      user_id: userId,
      person_name: person_name.trim(),
      amount: numAmount,
      direction: dir,
      note: note ? String(note).trim() : '',
      settled: false,
      settled_at: null,
      created_at: new Date().toISOString()
    };
    localIous.unshift(iou);
    return res.status(201).json({ success: true, iou });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to create IOU.' });
  }
});

app.post('/api/ious/:id/settle', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const { account, logTransaction = true } = req.body || {};
    const txAccount = account === 'Cash' ? 'Cash' : 'UPI';
    const userId = req.user.id;

    let iou = null;
    if (dbReady) {
      const resIou = await query(
        'UPDATE ious SET settled = TRUE, settled_at = NOW() WHERE id = $1 AND user_id = $2 RETURNING *',
        [id, userId]
      );
      if (resIou.rows.length === 0) {
        return res.status(404).json({ success: false, error: 'IOU not found.' });
      }
      iou = { ...resIou.rows[0], amount: Number(resIou.rows[0].amount) };
    } else {
      iou = localIous.find((i) => i.id === id && i.user_id === userId);
      if (!iou) return res.status(404).json({ success: false, error: 'IOU not found.' });
      iou.settled = true;
      iou.settled_at = new Date().toISOString();
    }

    let createdTx = null;
    let summary = null;
    if (logTransaction) {
      const txId = crypto.randomUUID();
      const txType = iou.direction === 'owed_to_me' ? 'income' : 'expense';
      const txTitle = iou.direction === 'owed_to_me'
        ? `Settled by ${iou.person_name}`
        : `Paid back ${iou.person_name}`;
      const txCategory = txType === 'income' ? 'Other Income' : 'Other Expense';
      const txNotes = iou.note ? `IOU settlement: ${iou.note}` : 'IOU settlement';

      if (dbReady) {
        const txRes = await query(
          `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
           VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, NOW(), $8) RETURNING *`,
          [txId, userId, txTitle, iou.amount, txType, txAccount, txCategory, txNotes]
        );
        createdTx = formatTransaction(txRes.rows[0]);
        const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
        summary = calculateSummary(allRes.rows.map(formatTransaction));
      } else {
        createdTx = {
          id: txId,
          _id: txId,
          userId,
          title: txTitle,
          amount: iou.amount,
          type: txType,
          account: txAccount,
          from_account: null,
          to_account: null,
          category: txCategory,
          date: new Date().toISOString(),
          notes: txNotes,
          created_at: new Date().toISOString()
        };
        localTransactions.unshift(createdTx);
        summary = calculateSummary(localTransactions.filter((t) => t.userId === userId));
      }
    }

    return res.json({ success: true, iou, transaction: createdTx, summary });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to settle IOU.' });
  }
});

app.delete('/api/ious/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    if (dbReady) {
      const del = await query('DELETE FROM ious WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'IOU not found.' });
      return res.json({ success: true });
    }
    const idx = localIous.findIndex((i) => i.id === id && i.user_id === userId);
    if (idx === -1) return res.status(404).json({ success: false, error: 'IOU not found.' });
    localIous.splice(idx, 1);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete IOU.' });
  }
});

// ==========================================
// 4. SAVINGS GOALS ROUTES
// ==========================================

app.get('/api/goals', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    if (dbReady) {
      const result = await query('SELECT * FROM savings_goals WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
      return res.json({
        success: true,
        goals: result.rows.map((r) => ({
          ...r,
          target_amount: Number(r.target_amount),
          current_amount: Number(r.current_amount)
        }))
      });
    }
    return res.json({ success: true, goals: localGoals.filter((g) => g.user_id === userId) });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load goals.' });
  }
});

app.post('/api/goals', requireAuth, async (req, res) => {
  try {
    const { title, target_amount, current_amount = 0, target_date = null } = req.body || {};
    const target = parseFloat(parseFloat(target_amount).toFixed(2));
    const current = Math.max(0, parseFloat(parseFloat(current_amount || 0).toFixed(2)) || 0);
    if (!title || !Number.isFinite(target) || target <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a goal name and valid target amount.' });
    }
    const id = crypto.randomUUID();
    const userId = req.user.id;

    if (dbReady) {
      const inserted = await query(
        `INSERT INTO savings_goals (id, user_id, title, target_amount, current_amount, target_date)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [id, userId, title.trim(), target, current, target_date || null]
      );
      const r = inserted.rows[0];
      return res.status(201).json({
        success: true,
        goal: { ...r, target_amount: Number(r.target_amount), current_amount: Number(r.current_amount) }
      });
    }

    const goal = {
      id,
      user_id: userId,
      title: title.trim(),
      target_amount: target,
      current_amount: current,
      target_date: target_date || null,
      created_at: new Date().toISOString()
    };
    localGoals.unshift(goal);
    return res.status(201).json({ success: true, goal });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to create goal.' });
  }
});

app.patch('/api/goals/:id/contribute', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const add = parseFloat(parseFloat((req.body || {}).amount).toFixed(2));
    if (!Number.isFinite(add) || add <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a valid contribution amount.' });
    }
    const userId = req.user.id;

    if (dbReady) {
      const updated = await query(
        `UPDATE savings_goals SET current_amount = current_amount + $1
         WHERE id = $2 AND user_id = $3 RETURNING *`,
        [add, id, userId]
      );
      if (updated.rows.length === 0) return res.status(404).json({ success: false, error: 'Goal not found.' });
      const r = updated.rows[0];
      return res.json({
        success: true,
        goal: { ...r, target_amount: Number(r.target_amount), current_amount: Number(r.current_amount) }
      });
    }

    const goal = localGoals.find((g) => g.id === id && g.user_id === userId);
    if (!goal) return res.status(404).json({ success: false, error: 'Goal not found.' });
    goal.current_amount = parseFloat((goal.current_amount + add).toFixed(2));
    return res.json({ success: true, goal });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to contribute to goal.' });
  }
});

app.delete('/api/goals/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    if (dbReady) {
      const del = await query('DELETE FROM savings_goals WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'Goal not found.' });
      return res.json({ success: true });
    }
    const idx = localGoals.findIndex((g) => g.id === id && g.user_id === userId);
    if (idx === -1) return res.status(404).json({ success: false, error: 'Goal not found.' });
    localGoals.splice(idx, 1);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete goal.' });
  }
});

// ==========================================
// 5. RECURRING MONTHLY BILLS ROUTES
// ==========================================

app.get('/api/recurring', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    if (dbReady) {
      const result = await query('SELECT * FROM recurring_bills WHERE user_id = $1 ORDER BY due_day ASC', [userId]);
      return res.json({
        success: true,
        bills: result.rows.map((r) => ({ ...r, amount: Number(r.amount) }))
      });
    }
    const items = localRecurring.filter((b) => b.user_id === userId).sort((a, b) => a.due_day - b.due_day);
    return res.json({ success: true, bills: items });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to load recurring bills.' });
  }
});

app.post('/api/recurring', requireAuth, async (req, res) => {
  try {
    const { title, amount, category = 'Recharge & Bills', account = 'UPI', due_day = 1 } = req.body || {};
    const numAmount = parseFloat(parseFloat(amount).toFixed(2));
    const day = Math.min(31, Math.max(1, parseInt(due_day, 10) || 1));
    const acc = account === 'Cash' ? 'Cash' : 'UPI';

    if (!title || !Number.isFinite(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, error: 'Enter a bill name and valid amount.' });
    }
    const id = crypto.randomUUID();
    const userId = req.user.id;

    if (dbReady) {
      const inserted = await query(
        `INSERT INTO recurring_bills (id, user_id, title, amount, category, account, due_day)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [id, userId, title.trim(), numAmount, String(category).trim(), acc, day]
      );
      const r = inserted.rows[0];
      return res.status(201).json({ success: true, bill: { ...r, amount: Number(r.amount) } });
    }

    const bill = {
      id,
      user_id: userId,
      title: title.trim(),
      amount: numAmount,
      category: String(category).trim(),
      account: acc,
      due_day: day,
      last_paid_month: null,
      created_at: new Date().toISOString()
    };
    localRecurring.push(bill);
    return res.status(201).json({ success: true, bill });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to create recurring bill.' });
  }
});

app.post('/api/recurring/:id/pay', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    let bill = null;
    if (dbReady) {
      const updated = await query(
        'UPDATE recurring_bills SET last_paid_month = $1 WHERE id = $2 AND user_id = $3 RETURNING *',
        [monthKey, id, userId]
      );
      if (updated.rows.length === 0) return res.status(404).json({ success: false, error: 'Bill not found.' });
      bill = { ...updated.rows[0], amount: Number(updated.rows[0].amount) };
    } else {
      bill = localRecurring.find((b) => b.id === id && b.user_id === userId);
      if (!bill) return res.status(404).json({ success: false, error: 'Bill not found.' });
      bill.last_paid_month = monthKey;
    }

    const txAccount = (req.body && req.body.account) === 'Cash' ? 'Cash' : (bill.account || 'UPI');
    const txId = crypto.randomUUID();
    let createdTx = null;
    let summary = null;

    if (dbReady) {
      const txRes = await query(
        `INSERT INTO transactions (id, user_id, title, amount, type, account, from_account, to_account, category, date, notes)
         VALUES ($1, $2, $3, $4, 'expense', $5, NULL, NULL, $6, NOW(), $7) RETURNING *`,
        [txId, userId, bill.title, bill.amount, txAccount, bill.category, `Monthly recurring bill (${monthKey})`]
      );
      createdTx = formatTransaction(txRes.rows[0]);
      const allRes = await query('SELECT * FROM transactions WHERE user_id = $1', [userId]);
      summary = calculateSummary(allRes.rows.map(formatTransaction));
    } else {
      createdTx = {
        id: txId,
        _id: txId,
        userId,
        title: bill.title,
        amount: bill.amount,
        type: 'expense',
        account: txAccount,
        from_account: null,
        to_account: null,
        category: bill.category,
        date: new Date().toISOString(),
        notes: `Monthly recurring bill (${monthKey})`,
        created_at: new Date().toISOString()
      };
      localTransactions.unshift(createdTx);
      summary = calculateSummary(localTransactions.filter((t) => t.userId === userId));
    }

    return res.json({ success: true, bill, transaction: createdTx, summary });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to pay recurring bill.' });
  }
});

app.delete('/api/recurring/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    if (dbReady) {
      const del = await query('DELETE FROM recurring_bills WHERE id = $1 AND user_id = $2 RETURNING id', [id, userId]);
      if (del.rows.length === 0) return res.status(404).json({ success: false, error: 'Bill not found.' });
      return res.json({ success: true });
    }
    const idx = localRecurring.findIndex((b) => b.id === id && b.user_id === userId);
    if (idx === -1) return res.status(404).json({ success: false, error: 'Bill not found.' });
    localRecurring.splice(idx, 1);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, error: 'Failed to delete recurring bill.' });
  }
});

// Serve frontend for all standard requests
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`PocketTrack server running at: http://localhost:${PORT}`);
  });
}

module.exports = app;
