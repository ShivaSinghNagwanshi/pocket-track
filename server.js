const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config();

const User = require('./models/User');
const Transaction = require('./models/Transaction');
const { sendOtpEmail } = require('./services/email');
const { createOtpRecord, verifyOtpRecord } = require('./services/otpStore');

const app = express();
const PORT = process.env.PORT || 5000;
const MONGODB_URI = process.env.MONGODB_URI;
const DEV_JWT_FALLBACK = 'pockettrack_dev_jwt_secret_change_in_production';
const JWT_SECRET = process.env.JWT_SECRET || DEV_JWT_FALLBACK;

if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('🚨 CRITICAL: JWT_SECRET is not set in production! Set JWT_SECRET in your environment variables.');
  } else {
    console.warn('⚠️  JWT_SECRET is not set. Using development fallback secret (do not use in production).');
  }
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database Connection Manager (with connection reuse for Serverless & Vercel)
let cachedDbPromise = null;

async function connectToDatabase() {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (!MONGODB_URI) {
    return null;
  }

  if (!cachedDbPromise) {
    cachedDbPromise = mongoose.connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 5000,
    }).then((conn) => {
      console.log('✅ Connected to MongoDB Atlas Cloud Database permanently');
      return conn;
    }).catch((err) => {
      cachedDbPromise = null;
      console.error('❌ MongoDB Connection Error:', err.message);
      throw err;
    });
  }

  await cachedDbPromise;
  return mongoose.connection;
}

// Initial connection attempt on process startup
if (MONGODB_URI) {
  connectToDatabase().catch((err) => {
    console.log('ℹ️  Ensure your IP is whitelisted (0.0.0.0/0) in MongoDB Atlas Network Access.');
  });
} else {
  console.log('⚠️  MONGODB_URI is not set in .env. Server running in fallback mode.');
}

// Auto-connect middleware for all API requests
app.use(async (req, res, next) => {
  if (req.path.startsWith('/api') && MONGODB_URI && mongoose.connection.readyState !== 1) {
    try {
      await connectToDatabase();
    } catch (e) {
      // Continue so route handlers can provide fallback response
    }
  }
  next();
});

// In-memory user store fallback when MongoDB is not connected
const localUsersById = new Map();
const localUsersByEmail = new Map();

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    defaultCurrency: user.defaultCurrency || '₹',
    createdAt: user.createdAt
  };
}

async function findUserByEmail(cleanEmail) {
  if (mongoose.connection.readyState === 1) {
    return await User.findOne({ email: cleanEmail });
  }
  return localUsersByEmail.get(cleanEmail) || null;
}

async function findUserById(id) {
  if (mongoose.connection.readyState === 1) {
    return await User.findOne({ _id: id }).select('-password');
  }
  const user = localUsersById.get(id);
  if (!user) return null;
  const { password, ...safeUser } = user;
  return safeUser;
}

async function createUserRecord({ name, email, password }) {
  const userId = crypto.randomUUID();
  if (mongoose.connection.readyState === 1) {
    return await User.create({
      _id: userId,
      name,
      email,
      password
    });
  }
  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);
  const user = {
    _id: userId,
    name,
    email,
    password: hashedPassword,
    defaultCurrency: '₹',
    createdAt: new Date(),
    async matchPassword(enteredPassword) {
      return await bcrypt.compare(enteredPassword, this.password);
    }
  };
  localUsersById.set(userId, user);
  localUsersByEmail.set(email, user);
  return user;
}

// JWT Helper
function generateToken(id) {
  return jwt.sign({ id }, JWT_SECRET, { expiresIn: '30d' });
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
    return await findUserById(decoded.id);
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

// Fallback in-memory transaction store (isolated per authenticated userId)
let localDemoStore = [];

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

// ==========================================
// 1. AUTHENTICATION ROUTES
// ==========================================

const EMAIL_REGEX = /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,})+$/;

// Request 6-digit Email OTP (signup or passwordless login)
app.post('/api/auth/request-otp', async (req, res) => {
  try {
    const { email, purpose } = req.body;

    if (!email || !EMAIL_REGEX.test(String(email).trim())) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }

    if (!['signup', 'login'].includes(purpose)) {
      return res.status(400).json({ success: false, error: "Purpose must be 'signup' or 'login'." });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existingUser = await findUserByEmail(cleanEmail);

    if (purpose === 'signup' && existingUser) {
      return res.status(400).json({ success: false, error: 'An account with this email already exists. Please sign in.' });
    }

    if (purpose === 'login' && !existingUser) {
      return res.status(404).json({ success: false, error: 'No account found with this email address.' });
    }

    const otpResult = await createOtpRecord(cleanEmail, purpose);
    if (otpResult.rateLimited) {
      return res.status(429).json({
        success: false,
        error: `Please wait ${otpResult.retryAfterSeconds}s before requesting another verification code.`,
        retryAfterSeconds: otpResult.retryAfterSeconds
      });
    }

    const emailResult = await sendOtpEmail({
      to: cleanEmail,
      otp: otpResult.otp,
      purpose
    });

    return res.json({
      success: true,
      sent: emailResult.sent,
      devMode: emailResult.devMode,
      expiresInSeconds: 600,
      message: emailResult.devMode
        ? 'Verification code generated (dev mode: check server console).'
        : 'Verification code sent to your email.'
    });
  } catch (err) {
    console.error('Request OTP error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to send verification code.' });
  }
});

// Verify 6-digit Email OTP
app.post('/api/auth/verify-otp', async (req, res) => {
  try {
    const { email, otp, purpose } = req.body;

    if (!email || !EMAIL_REGEX.test(String(email).trim())) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }

    if (!['signup', 'login'].includes(purpose)) {
      return res.status(400).json({ success: false, error: "Purpose must be 'signup' or 'login'." });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const result = await verifyOtpRecord(cleanEmail, purpose, otp, { consume: false });

    if (!result.valid) {
      return res.status(result.status || 400).json({ success: false, error: result.error });
    }

    return res.json({
      success: true,
      verified: true,
      message: 'Email verified successfully.'
    });
  } catch (err) {
    console.error('Verify OTP error:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to verify code.' });
  }
});

// Signup: Register new user (requires verified OTP)
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { name, email, password, otp } = req.body;

    if (!name || !email || !password || !otp) {
      return res.status(400).json({
        success: false,
        error: 'Please enter Name, Email, Password, and the 6-digit verification code.'
      });
    }

    if (!EMAIL_REGEX.test(String(email).trim())) {
      return res.status(400).json({ success: false, error: 'Please provide a valid email address.' });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ success: false, error: 'Password must be at least 6 characters long.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(400).json({ success: false, error: 'An account with this email already exists. Please log in.' });
    }

    const otpResult = await verifyOtpRecord(cleanEmail, 'signup', otp, { consume: true });
    if (!otpResult.valid) {
      return res.status(otpResult.status || 400).json({ success: false, error: otpResult.error });
    }

    const newUser = await createUserRecord({
      name: String(name).trim(),
      email: cleanEmail,
      password: String(password)
    });

    const token = generateToken(newUser._id);

    return res.status(201).json({
      success: true,
      token,
      user: sanitizeUser(newUser),
      message: 'Account created successfully! Your data is saved permanently.'
    });
  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ success: false, error: err.message || 'Server error during signup.' });
  }
});

// Login: Authenticate existing user via password OR passwordless OTP
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password, otp } = req.body;

    if (!email || (!password && !otp)) {
      return res.status(400).json({
        success: false,
        error: 'Please provide your email and either a password or a 6-digit verification code.'
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const user = await findUserByEmail(cleanEmail);

    if (!user) {
      return res.status(401).json({ success: false, error: 'No account found with this email address.' });
    }

    if (otp) {
      const otpResult = await verifyOtpRecord(cleanEmail, 'login', otp, { consume: true });
      if (!otpResult.valid) {
        return res.status(otpResult.status || 401).json({ success: false, error: otpResult.error });
      }
    } else {
      const isMatch = await user.matchPassword(String(password));
      if (!isMatch) {
        return res.status(401).json({ success: false, error: 'Incorrect password. Please try again.' });
      }
    }

    const token = generateToken(user._id);

    return res.json({
      success: true,
      token,
      user: sanitizeUser(user),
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
    user: sanitizeUser(req.user)
  });
});

// Update Profile Settings (Currency preference, name)
app.put('/api/auth/profile', requireAuth, async (req, res) => {
  try {
    const { name, defaultCurrency } = req.body;
    if (typeof req.user.save === 'function') {
      if (name) req.user.name = name.trim();
      if (defaultCurrency) req.user.defaultCurrency = defaultCurrency;
      await req.user.save();
    } else {
      const stored = localUsersById.get(req.user._id);
      if (stored) {
        if (name) stored.name = name.trim();
        if (defaultCurrency) stored.defaultCurrency = defaultCurrency;
        req.user = stored;
      }
    }

    res.json({
      success: true,
      user: sanitizeUser(req.user),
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
app.get('/api/status', (req, res) => {
  const isConnected = mongoose.connection.readyState === 1;
  res.json({
    connected: isConnected,
    mode: isConnected ? 'MongoDB Atlas (Permanent Cloud DB)' : 'Local Demo Mode (Cloud URI Not Configured)',
    message: isConnected
      ? 'Connected permanently to MongoDB Atlas cloud database.'
      : 'Running in demo storage. Add your MongoDB Atlas connection string in .env to persist to the cloud.'
  });
});

// Get All Transactions for Authenticated User
app.get('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { account, type, category } = req.query;
    const isConnected = mongoose.connection.readyState === 1;
    const userId = req.user._id;

    if (isConnected) {
      const filter = { userId };

      if (account && account !== 'all') {
        filter.$or = [
          { account: account },
          { from_account: account },
          { to_account: account }
        ];
      }
      if (type && type !== 'all') filter.type = type;
      if (category && category !== 'all') filter.category = category;

      const transactions = await Transaction.find(filter).sort({ date: -1, createdAt: -1 });
      const allTxForSummary = await Transaction.find({ userId });
      const summary = calculateSummary(allTxForSummary);

      return res.json({
        success: true,
        transactions,
        summary,
        isCloud: true,
        authenticated: true,
        user: sanitizeUser(req.user)
      });
    } else {
      const userTransactions = localDemoStore.filter((t) => t.userId === userId);
      let filtered = [...userTransactions];
      if (account && account !== 'all') {
        filtered = filtered.filter((t) => t.account === account || t.from_account === account || t.to_account === account);
      }
      if (type && type !== 'all') filtered = filtered.filter((t) => t.type === type);
      if (category && category !== 'all') filtered = filtered.filter((t) => t.category === category);

      filtered.sort((a, b) => new Date(b.date) - new Date(a.date));
      const summary = calculateSummary(userTransactions);

      return res.json({
        success: true,
        transactions: filtered,
        summary,
        isCloud: false,
        authenticated: true,
        user: sanitizeUser(req.user)
      });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Create a Transaction (Authenticated User)
app.post('/api/transactions', requireAuth, async (req, res) => {
  try {
    const { title, amount, type, account, category, date, notes } = req.body;

    if (!title || !amount || !category) {
      return res.status(400).json({ success: false, error: 'Please provide Title, Amount, and Category.' });
    }

    const txId = crypto.randomUUID();
    const parsedDate = date ? new Date(date) : new Date();
    const userId = req.user._id;

    const txPayload = {
      _id: txId,
      id: txId,
      userId: userId,
      title: title.trim(),
      amount: parseFloat(parseFloat(amount).toFixed(2)),
      type: type || 'expense',
      account: account || 'UPI',
      from_account: null,
      to_account: null,
      category: category.trim(),
      date: isNaN(parsedDate.getTime()) ? new Date() : parsedDate,
      notes: notes ? notes.trim() : '',
      created_at: new Date().toISOString()
    };

    const isConnected = mongoose.connection.readyState === 1;

    if (isConnected) {
      const newTx = await Transaction.create(txPayload);
      const allTx = await Transaction.find({ userId });
      const summary = calculateSummary(allTx);
      return res.status(201).json({ success: true, transaction: newTx, summary });
    } else {
      const newTx = {
        ...txPayload,
        createdAt: new Date()
      };
      localDemoStore.unshift(newTx);
      const userTransactions = localDemoStore.filter((t) => t.userId === userId);
      const summary = calculateSummary(userTransactions);
      return res.status(201).json({ success: true, transaction: newTx, summary });
    }
  } catch (error) {
    res.status(400).json({ success: false, error: error.message });
  }
});

// Quick Account Transfer (Authenticated User)
app.post('/api/transactions/transfer', requireAuth, async (req, res) => {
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
    const userId = req.user._id;
    const memo = notes || `Transfer from ${fromAccount} to ${toAccount}`;

    const transferTx = {
      _id: txId,
      id: txId,
      userId: userId,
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

    const isConnected = mongoose.connection.readyState === 1;

    if (isConnected) {
      const createdTransfer = await Transaction.create(transferTx);
      const allTx = await Transaction.find({ userId });
      const summary = calculateSummary(allTx);
      return res.json({ success: true, transactions: [createdTransfer], summary });
    } else {
      localDemoStore.unshift(transferTx);
      const userTransactions = localDemoStore.filter((t) => t.userId === userId);
      const summary = calculateSummary(userTransactions);
      return res.json({ success: true, transactions: [transferTx], summary });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// Delete a Transaction (Authenticated User)
app.delete('/api/transactions/:id', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const isConnected = mongoose.connection.readyState === 1;
    const userId = req.user._id;

    if (isConnected) {
      const deleteQuery = {
        $or: [{ _id: id }, { id: id }],
        userId
      };

      const deleted = await Transaction.findOneAndDelete(deleteQuery);

      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Transaction not found or unauthorized.' });
      }

      const allTx = await Transaction.find({ userId });
      const summary = calculateSummary(allTx);
      return res.json({ success: true, message: 'Transaction permanently deleted from MongoDB Atlas.', summary });
    } else {
      const initialLength = localDemoStore.length;
      localDemoStore = localDemoStore.filter((t) => !((t._id === id || t.id === id) && t.userId === userId));
      if (localDemoStore.length === initialLength) {
        return res.status(404).json({ success: false, error: 'Transaction not found or unauthorized.' });
      }
      const userTransactions = localDemoStore.filter((t) => t.userId === userId);
      const summary = calculateSummary(userTransactions);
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
