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
