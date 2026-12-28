import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { createInitialStore, type PersistedStore } from './src/data/seedData.ts';
import type {
  AccountingEntry,
  Order,
  OrderItem,
  PaymentEntry,
  PosBootstrapData,
  Role,
  StaffUser,
  StoredStaffUser,
} from './src/types/pos.ts';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'pos-store.json');

const ENV_ADMIN_LOGIN = (process.env.ADMIN_LOGIN || 'admin').trim().toLowerCase();
const ENV_ADMIN_PASSCODE = (process.env.ADMIN_PASSCODE || '').trim();

// --- Crypto Helpers ---
function hashSecret(value: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(value, salt, 64).toString('hex');
  return { hash, salt };
}

function verifySecret(value: string, storedHash: string, storedSalt: string): boolean {
  try {
    const derived = crypto.scryptSync(value, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function sanitizeStaff(user: StoredStaffUser): StaffUser {
  const { passwordHash: _ph, passwordSalt: _ps, pinHash: _pih, pinSalt: _pis, ...safe } = user;
  return safe;
}

// --- Persistent JSON Store ---
let store: PersistedStore = loadStore();

function loadStore(): PersistedStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as PersistedStore;
      if (parsed && Array.isArray(parsed.menu) && Array.isArray(parsed.branches)) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('Failed to load store, initializing fresh data:', err);
  }
  const initial = createInitialStore();
  saveStore(initial);
  return initial;
}

function saveStore(next: PersistedStore = store): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// --- In-Memory Session Store (Bearer tokens held in JS/React memory only) ---
interface Session {
  token: string;
  userId: string;
  loginId: string;
  name: string;
  role: Role;
  branchId: string;
  expiresAt: number;
}

const sessions = new Map<string, Session>();
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;

function issueSession(user: StaffUser): Session {
  const token = crypto.randomBytes(32).toString('hex');
  const session: Session = {
    token,
    userId: user.id,
    loginId: user.loginId,
    name: user.name,
    role: user.role,
    branchId: user.branchId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  sessions.set(token, session);
  return session;
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return null;
}

interface AuthedRequest extends Request {
  sessionUser?: Session;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please log in with your Staff ID.' });
    return;
  }
  const session = sessions.get(token);
  if (!session || session.expiresAt < Date.now()) {
    if (session) sessions.delete(token);
    res.status(401).json({ error: 'Session expired. Please log in again.' });
    return;
  }
  req.sessionUser = session;
  next();
}

function requireRoles(...roles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.sessionUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.sessionUser.role)) {
      res.status(403).json({ error: `Access denied. Requires role: ${roles.join(' or ')}.` });
      return;
    }
    next();
  };
}

// --- Shared Gemini Client (server-only) ---
const aiClient = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// --- Order Math Helper ---
function computeOrderTotals(order: Order, branchTaxRate: number, serviceChargeRate: number): Order {
  let subtotal = 0;
  let discountTotal = 0;
  let taxTotal = 0;

  for (const item of order.items) {
    const lineGross = Math.max(0, Number(item.qty) || 0) * Math.max(0, Number(item.unitPrice) || 0);
    const lineDisc = lineGross * (Math.min(100, Math.max(0, Number(item.discountPct) || 0)) / 100);
    const lineNet = lineGross - lineDisc;
    const rate = typeof item.taxRate === 'number' ? item.taxRate : branchTaxRate;
    subtotal += lineGross;
    discountTotal += lineDisc;
    taxTotal += lineNet * (rate / 100);
  }

  const netSubtotal = Math.max(0, subtotal - discountTotal);
  const serviceCharge = order.type === 'Dine-In' ? netSubtotal * (serviceChargeRate / 100) : 0;
  const deliveryFee = order.type === 'Delivery' ? Number(order.deliveryFee || 0) : 0;
  const tipAmount = Math.max(0, Number(order.tipAmount || 0));
  const total = netSubtotal + serviceCharge + taxTotal + deliveryFee + tipAmount;

  return {
    ...order,
    subtotal: Number(subtotal.toFixed(2)),
    discountTotal: Number(discountTotal.toFixed(2)),
    serviceCharge: Number(serviceCharge.toFixed(2)),
    taxTotal: Number(taxTotal.toFixed(2)),
    tipAmount: Number(tipAmount.toFixed(2)),
    total: Number(total.toFixed(2)),
  };
}

function buildBootstrapPayload(): PosBootstrapData {
  return {
    branches: store.branches,
    zones: store.zones,
    walls: store.walls,
    tables: store.tables,
    menu: store.menu,
    orders: store.orders,
    reservations: store.reservations,
    customers: store.customers,
    giftCards: store.giftCards,
    pricelists: store.pricelists,
    ingredients: store.ingredients,
    purchaseOrders: store.purchaseOrders,
    cashSessions: store.cashSessions,
    cashMovements: store.cashMovements,
    accountingEntries: store.accountingEntries,
    shifts: store.shifts,
    staff: store.staff.map(sanitizeStaff),
    campaigns: store.campaigns,
  };
}

function deductRecipeStock(order: Order): void {
  for (const line of order.items) {
    const product = store.menu.find((m) => m.id === line.menuItemId);
    if (!product || !product.recipe?.length) continue;
    for (const r of product.recipe) {
      const ing = store.ingredients.find((i) => i.id === r.ingredientId);
      if (ing) {
        ing.stockQty = Number(Math.max(0, ing.stockQty - r.qty * line.qty).toFixed(3));
      }
    }
  }
}

function updateTableStatusFromOrder(order: Order): void {
  if (!order.tableId) return;
  const table = store.tables.find((t) => t.id === order.tableId);
  if (!table) return;
  if (order.status === 'Paid' || order.status === 'Cancelled') {
    if (table.activeOrderId === order.id) {
      table.activeOrderId = null;
      table.status = 'Available';
    }
    return;
  }
  table.activeOrderId = order.id;
  if (order.kdsStage === 'Ready') table.status = 'Ready';
  else if (order.kdsStage === 'Preparing') table.status = 'Cooking';
  else table.status = 'Occupied';
}

function makeEnvAdminUser(): StaffUser {
  return {
    id: 'env-admin',
    loginId: ENV_ADMIN_LOGIN,
    name: 'Restaurant Owner',
    role: 'Manager',
    branchId: store.branches[0]?.id || 'br-main',
    hourlyRate: 0,
    active: true,
    hasPin: false,
    createdAt: new Date().toISOString(),
  };
}

// --- Express App ---
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));

// Security headers suitable for AI Studio iframe preview
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// ========================
// AUTH ROUTES
// ========================
app.get('/api/auth/status', (_req, res) => {
  const hasManagerInDb = store.staff.some((s) => s.role === 'Manager' && s.active);
  const envAdminConfigured = ENV_ADMIN_PASSCODE.length > 0;
  res.json({
    needsSetup: !envAdminConfigured && !store.adminClaimed && !hasManagerInDb,
    envAdminConfigured,
    staffCount: store.staff.length,
    branches: store.branches.map((b) => ({ id: b.id, name: b.name, code: b.code })),
  });
});

app.post('/api/auth/bootstrap', (req, res) => {
  const hasManagerInDb = store.staff.some((s) => s.role === 'Manager' && s.active);
  if (ENV_ADMIN_PASSCODE.length > 0 || store.adminClaimed || hasManagerInDb) {
    res.status(409).json({ error: 'Initial manager account is already configured. Please log in.' });
    return;
  }

  const loginId = String(req.body?.loginId || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  const pin = String(req.body?.pin || '').trim();

  if (!/^[a-z0-9._-]{3,32}$/.test(loginId)) {
    res.status(400).json({ error: 'Login ID must be 3–32 characters (letters, numbers, dot, dash, underscore).' });
    return;
  }
  if (name.length < 2) {
    res.status(400).json({ error: 'Please enter the manager display name.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (pin && !/^\d{4}$/.test(pin)) {
    res.status(400).json({ error: 'PIN must be exactly 4 digits.' });
    return;
  }

  const pw = hashSecret(password);
  const pinHashed = pin ? hashSecret(pin) : undefined;

  const manager: StoredStaffUser = {
    id: `st-${crypto.randomUUID().slice(0, 8)}`,
    loginId,
    name,
    role: 'Manager',
    branchId: store.branches[0]?.id || 'br-main',
    hourlyRate: 35,
    active: true,
    hasPin: Boolean(pinHashed),
    createdAt: new Date().toISOString(),
    passwordHash: pw.hash,
    passwordSalt: pw.salt,
    pinHash: pinHashed?.hash,
    pinSalt: pinHashed?.salt,
  };

  store.staff.push(manager);
  store.adminClaimed = true;
  // Seed initial shift entry for the new manager so HR view looks active immediately
  store.shifts.push({
    id: `sh-${crypto.randomUUID().slice(0, 8)}`,
    branchId: manager.branchId,
    staffId: manager.id,
    staffName: manager.name,
    role: manager.role,
    date: new Date().toISOString().slice(0, 10),
    scheduledStart: '09:00',
    scheduledEnd: '18:00',
    clockIn: new Date().toISOString(),
    hoursWorked: 0,
    status: 'Clocked In',
  });
  saveStore();

  const safeUser = sanitizeStaff(manager);
  const session = issueSession(safeUser);
  res.status(201).json({ token: session.token, user: safeUser });
});

app.post('/api/auth/login', (req, res) => {
  const loginId = String(req.body?.loginId || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!loginId || !password) {
    res.status(400).json({ error: 'Enter both your Staff Login ID and Password.' });
    return;
  }

  // Env override check takes precedence
  if (ENV_ADMIN_PASSCODE.length > 0 && loginId === ENV_ADMIN_LOGIN) {
    const envHashed = hashSecret(ENV_ADMIN_PASSCODE);
    if (verifySecret(password, envHashed.hash, envHashed.salt)) {
      const admin = makeEnvAdminUser();
      const session = issueSession(admin);
      res.json({ token: session.token, user: admin });
      return;
    }
    res.status(401).json({ error: 'Invalid Login ID or password.' });
    return;
  }

  const found = store.staff.find((s) => s.loginId.toLowerCase() === loginId && s.active);
  if (!found || !verifySecret(password, found.passwordHash, found.passwordSalt)) {
    res.status(401).json({ error: 'Invalid Login ID or password.' });
    return;
  }

  const safeUser = sanitizeStaff(found);
  const session = issueSession(safeUser);
  res.json({ token: session.token, user: safeUser });
});

app.post('/api/auth/pin', requireAuth, (req: AuthedRequest, res) => {
  const pin = String(req.body?.pin || '').trim();
  const staffId = req.body?.staffId ? String(req.body.staffId) : '';
  if (!/^\d{4}$/.test(pin)) {
    res.status(400).json({ error: 'Enter a valid 4-digit PIN.' });
    return;
  }

  const candidates = staffId
    ? store.staff.filter((s) => s.id === staffId && s.active)
    : store.staff.filter((s) => s.active);

  const matched = candidates.find((s) => s.pinHash && s.pinSalt && verifySecret(pin, s.pinHash, s.pinSalt));
  if (!matched) {
    res.status(401).json({ error: 'PIN did not match any active staff member.' });
    return;
  }

  const oldToken = extractBearer(req);
  if (oldToken) sessions.delete(oldToken);

  const safeUser = sanitizeStaff(matched);
  const session = issueSession(safeUser);
  res.json({ token: session.token, user: safeUser });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractBearer(req);
  if (token) sessions.delete(token);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  const s = req.sessionUser!;
  if (s.userId === 'env-admin') {
    res.json({ user: makeEnvAdminUser() });
    return;
  }
  const found = store.staff.find((u) => u.id === s.userId && u.active);
  if (!found) {
    res.status(401).json({ error: 'Account no longer active.' });
    return;
  }
  res.json({ user: sanitizeStaff(found) });
});

// ========================
// PUBLIC SELF-ORDER (QR / KIOSK)
// ========================
app.get('/api/public/menu', (_req, res) => {
  res.json({
    restaurantName: 'HOT CHILLY RESTAURANT',
    branch: store.branches[0],
    menu: store.menu.map((m) => ({
      ...m,
      recipe: undefined, // hide internal recipe/cost from public menu
      cost: undefined,
    })),
    tables: store.tables.filter((t) => t.branchId === store.branches[0]?.id).map((t) => ({ id: t.id, name: t.name, seats: t.seats })),
  });
});

app.post('/api/public/self-order', (req, res) => {
  const sourceType = req.body?.type === 'Kiosk' ? 'Kiosk' : 'QR Table';
  const tableId = req.body?.tableId ? String(req.body.tableId) : null;
  const customerName = String(req.body?.customerName || (sourceType === 'Kiosk' ? 'Kiosk Guest' : 'Table Guest')).slice(0, 80);
  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

  if (rawItems.length === 0) {
    res.status(400).json({ error: 'Order must contain at least one item.' });
    return;
  }

  const branch = store.branches[0];
  const orderItems: OrderItem[] = [];

  for (const raw of rawItems.slice(0, 50)) {
    const product = store.menu.find((m) => m.id === String(raw?.menuItemId));
    if (!product || product.snoozed) {
      res.status(400).json({ error: `Item unavailable: ${String(raw?.menuItemId || 'unknown')}` });
      return;
    }
    const qty = Math.min(50, Math.max(1, Math.floor(Number(raw?.qty) || 1)));
    const variant = product.variants.find((v) => v.name === String(raw?.variantName || ''));
    const unitPrice = Number((product.price + (variant?.priceDelta || 0)).toFixed(2));
    orderItems.push({
      id: `oi-${crypto.randomUUID().slice(0, 8)}`,
      menuItemId: product.id,
      name: product.name,
      variantName: variant?.name || product.variants[0]?.name,
      printerRoute: product.printerRoute,
      course: product.courseDefault,
      seat: 1,
      qty,
      unitPrice,
      discountPct: 0,
      taxRate: product.taxRate,
      notes: String(raw?.notes || '').slice(0, 160),
      spiceLevel: raw?.spiceLevel ? String(raw.spiceLevel).slice(0, 20) : product.spiceLevel,
      courseHeld: false,
      kdsStage: 'To Cook',
      sentToKitchen: true,
    });
  }

  const table = tableId ? store.tables.find((t) => t.id === tableId) : undefined;
  const seq = store.orderSeq++;
  const draft: Order = {
    id: `ord-${seq}`,
    orderNumber: `#${seq}`,
    branchId: branch.id,
    type: sourceType,
    platform: sourceType === 'Kiosk' ? 'Kiosk' : 'QR Table',
    tableId: table?.id || null,
    tableName: table?.name,
    customerName,
    cashierId: sourceType === 'Kiosk' ? 'kiosk-self' : 'qr-self',
    cashierName: sourceType === 'Kiosk' ? 'Self-Service Kiosk' : 'QR Self-Order',
    guestCount: 1,
    items: orderItems,
    subtotal: 0,
    discountTotal: 0,
    serviceCharge: 0,
    taxTotal: 0,
    tipAmount: 0,
    total: 0,
    payments: [],
    status: 'Sent',
    kdsStage: 'To Cook',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const order = computeOrderTotals(draft, branch.taxRate, 0);
  store.orders.unshift(order);
  if (table) updateTableStatusFromOrder(order);
  saveStore();
  res.status(201).json({ order });
});

// ========================
// PROTECTED POS DATA ROUTES
// ========================
app.get('/api/bootstrap', requireAuth, (_req, res) => {
  res.json(buildBootstrapPayload());
});

// --- Tables & Floor Plan ---
app.post('/api/tables/layout', requireAuth, (req, res) => {
  const { tables, walls, zones } = req.body || {};
  if (Array.isArray(tables)) store.tables = tables;
  if (Array.isArray(walls)) store.walls = walls;
  if (Array.isArray(zones)) store.zones = zones;
  saveStore();
  res.json({ tables: store.tables, walls: store.walls, zones: store.zones });
});

app.post('/api/tables/transfer', requireAuth, (req, res) => {
  const { sourceTableId, targetTableId, mode } = req.body || {};
  const src = store.tables.find((t) => t.id === sourceTableId);
  const dst = store.tables.find((t) => t.id === targetTableId);
  if (!src || !dst || !src.activeOrderId) {
    res.status(400).json({ error: 'Select an occupied source table and a valid target table.' });
    return;
  }
  const srcOrder = store.orders.find((o) => o.id === src.activeOrderId);
  if (!srcOrder) {
    res.status(404).json({ error: 'Source order not found.' });
    return;
  }

  if (mode === 'merge' && dst.activeOrderId) {
    const dstOrder = store.orders.find((o) => o.id === dst.activeOrderId);
    if (dstOrder) {
      dstOrder.items = [...dstOrder.items, ...srcOrder.items];
      const br = store.branches.find((b) => b.id === dstOrder.branchId) || store.branches[0];
      Object.assign(dstOrder, computeOrderTotals(dstOrder, br.taxRate, br.serviceChargeRate));
      dstOrder.updatedAt = new Date().toISOString();
      srcOrder.status = 'Cancelled';
      src.activeOrderId = null;
      src.status = 'Available';
      updateTableStatusFromOrder(dstOrder);
      saveStore();
      res.json({ orders: store.orders, tables: store.tables });
      return;
    }
  }

  srcOrder.tableId = dst.id;
  srcOrder.tableName = dst.name;
  srcOrder.updatedAt = new Date().toISOString();
  src.activeOrderId = null;
  src.status = 'Available';
  dst.activeOrderId = srcOrder.id;
  updateTableStatusFromOrder(srcOrder);
  saveStore();
  res.json({ orders: store.orders, tables: store.tables });
});

// --- Orders & Billing ---
app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
  const user = req.sessionUser!;
  const body = req.body || {};
  const branch = store.branches.find((b) => b.id === body.branchId) || store.branches[0];
  const seq = store.orderSeq++;
  const table = body.tableId ? store.tables.find((t) => t.id === body.tableId) : undefined;

  const draft: Order = {
    id: body.id && typeof body.id === 'string' && !store.orders.some((o) => o.id === body.id) ? body.id : `ord-${seq}`,
    orderNumber: `#${seq}`,
    branchId: branch.id,
    type: body.type || 'Dine-In',
    platform: body.platform || 'Direct',
    tableId: table?.id || null,
    tableName: table?.name,
    customerId: body.customerId || null,
    customerName: body.customerName || (table ? `Table ${table.name}` : 'Walk-in Guest'),
    cashierId: user.userId,
    cashierName: user.name,
    guestCount: Math.max(1, Number(body.guestCount) || 1),
    items: Array.isArray(body.items) ? body.items : [],
    subtotal: 0,
    discountTotal: 0,
    serviceCharge: 0,
    taxTotal: 0,
    tipAmount: Number(body.tipAmount) || 0,
    total: 0,
    payments: [],
    status: body.sentToKitchen ? 'Sent' : 'Open',
    kdsStage: 'To Cook',
    deliveryStage: body.type === 'Delivery' ? 'Incoming' : undefined,
    deliveryAddress: body.deliveryAddress,
    deliveryFee: Number(body.deliveryFee) || 0,
    pricelistId: body.pricelistId,
    invoiceRequested: Boolean(body.invoiceRequested),
    companyName: body.companyName,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    offlineCreated: Boolean(body.offlineCreated),
  };

  const finalOrder = computeOrderTotals(draft, branch.taxRate, branch.serviceChargeRate);
  store.orders.unshift(finalOrder);
  if (table) updateTableStatusFromOrder(finalOrder);
  saveStore();
  res.status(201).json({ order: finalOrder, tables: store.tables });
});

app.patch('/api/orders/:id', requireAuth, (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const branch = store.branches.find((b) => b.id === order.branchId) || store.branches[0];
  const body = req.body || {};

  if (Array.isArray(body.items)) order.items = body.items;
  if (body.type) order.type = body.type;
  if (body.customerId !== undefined) order.customerId = body.customerId;
  if (body.customerName !== undefined) order.customerName = body.customerName;
  if (body.guestCount !== undefined) order.guestCount = Math.max(1, Number(body.guestCount) || 1);
  if (body.tipAmount !== undefined) order.tipAmount = Math.max(0, Number(body.tipAmount) || 0);
  if (body.status) order.status = body.status;
  if (body.kdsStage) order.kdsStage = body.kdsStage;
  if (body.deliveryStage) order.deliveryStage = body.deliveryStage;
  if (body.pricelistId !== undefined) order.pricelistId = body.pricelistId;
  if (body.invoiceRequested !== undefined) order.invoiceRequested = Boolean(body.invoiceRequested);
  if (body.companyName !== undefined) order.companyName = body.companyName;

  if (body.fireCourse) {
    for (const item of order.items) {
      if (item.course === body.fireCourse) {
        item.courseHeld = false;
        item.sentToKitchen = true;
      }
    }
    order.status = 'Sent';
  }

  Object.assign(order, computeOrderTotals(order, branch.taxRate, branch.serviceChargeRate));
  order.updatedAt = new Date().toISOString();
  updateTableStatusFromOrder(order);
  saveStore();
  res.json({ order, tables: store.tables });
});

app.post('/api/orders/:id/pay', requireAuth, (req: AuthedRequest, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const branch = store.branches.find((b) => b.id === order.branchId) || store.branches[0];
  const paymentsInput: PaymentEntry[] = Array.isArray(req.body?.payments) ? req.body.payments : [];
  const tipAmount = Math.max(0, Number(req.body?.tipAmount ?? order.tipAmount) || 0);
  const invoiceRequested = Boolean(req.body?.invoiceRequested ?? order.invoiceRequested);
  const companyName = req.body?.companyName ? String(req.body.companyName) : order.companyName;

  order.tipAmount = tipAmount;
  order.invoiceRequested = invoiceRequested;
  order.companyName = companyName;
  Object.assign(order, computeOrderTotals(order, branch.taxRate, branch.serviceChargeRate));

  const paidNow = paymentsInput.reduce((acc, p) => acc + Math.max(0, Number(p.amount) || 0), 0);
  if (paidNow <= 0) {
    res.status(400).json({ error: 'Add at least one payment amount.' });
    return;
  }

  // Validate gift card / eWallet balances
  for (const p of paymentsInput) {
    if (p.method === 'Gift Card' && p.giftCardCode) {
      const gc = store.giftCards.find((g) => g.code.toUpperCase() === p.giftCardCode!.toUpperCase() && g.active);
      if (!gc || gc.balance < p.amount) {
        res.status(400).json({ error: `Gift card ${p.giftCardCode} has insufficient balance or is invalid.` });
        return;
      }
      gc.balance = Number((gc.balance - p.amount).toFixed(2));
    }
    if (p.method === 'eWallet' && order.customerId) {
      const cust = store.customers.find((c) => c.id === order.customerId);
      if (!cust || cust.eWalletBalance < p.amount) {
        res.status(400).json({ error: 'Customer eWallet has insufficient balance.' });
        return;
      }
      cust.eWalletBalance = Number((cust.eWalletBalance - p.amount).toFixed(2));
    }
  }

  const normalizedPayments = paymentsInput.map((p) => ({
    ...p,
    id: p.id || `pay-${crypto.randomUUID().slice(0, 8)}`,
    timestamp: new Date().toISOString(),
  }));

  order.payments = [...order.payments, ...normalizedPayments];
  const totalPaid = order.payments.reduce((acc, p) => acc + Number(p.amount || 0), 0);
  const settled = totalPaid + 0.01 >= order.total;

  if (settled && order.status !== 'Paid') {
    order.status = 'Paid';
    order.paidAt = new Date().toISOString();
    order.updatedAt = new Date().toISOString();
    if (order.type === 'Dine-In' || order.type === 'Takeaway' || order.type === 'Kiosk') {
      order.kdsStage = order.kdsStage === 'To Cook' ? 'Preparing' : order.kdsStage;
    }
    // 1. Deduct raw ingredients via Recipe BOM
    deductRecipeStock(order);

    // 2. Award Customer Loyalty Points (1 pt per $2 spent)
    if (order.customerId) {
      const cust = store.customers.find((c) => c.id === order.customerId);
      if (cust) {
        cust.loyaltyPoints += Math.floor(order.total / 2);
        cust.totalSpent = Number((cust.totalSpent + order.total).toFixed(2));
        cust.visits += 1;
        cust.lastVisit = new Date().toISOString().slice(0, 10);
      }
    }

    // 3. Update active Cash Session
    const openSession = store.cashSessions.find((s) => s.branchId === order.branchId && s.status === 'Open');
    if (openSession) {
      for (const p of order.payments) {
        if (p.method === 'Cash') openSession.cashSales = Number((openSession.cashSales + p.amount).toFixed(2));
        else if (p.method === 'Card') openSession.cardSales = Number((openSession.cardSales + p.amount).toFixed(2));
        else openSession.otherSales = Number((openSession.otherSales + p.amount).toFixed(2));
      }
      openSession.tipsTotal = Number((openSession.tipsTotal + order.tipAmount).toFixed(2));
      openSession.taxTotal = Number((openSession.taxTotal + order.taxTotal).toFixed(2));
      const movementsNet = store.cashMovements
        .filter((m) => m.sessionId === openSession.id && m.reason !== 'Opening register float')
        .reduce((sum, m) => sum + (m.type === 'In' ? m.amount : -m.amount), 0);
      openSession.expectedCash = Number((openSession.openingFloat + openSession.cashSales + movementsNet).toFixed(2));
    }

    // 4. Create Accounting Ledger Entries
    const dateStr = new Date().toISOString().slice(0, 10);
    const methodLabel = order.payments.length > 1 ? 'Split Payment' : order.payments[0]?.method || 'Cash';
    const entries: AccountingEntry[] = [
      {
        id: `ac-${crypto.randomUUID().slice(0, 8)}`,
        branchId: order.branchId,
        date: dateStr,
        reference: order.orderNumber,
        account: '4000 · Food & Drink Sales',
        description: `${order.customerName || 'Guest'} (${order.type})`,
        debit: 0,
        credit: Number((order.subtotal - order.discountTotal + order.serviceCharge).toFixed(2)),
        paymentMethod: methodLabel,
      },
      {
        id: `ac-${crypto.randomUUID().slice(0, 8)}`,
        branchId: order.branchId,
        date: dateStr,
        reference: order.orderNumber,
        account: '2100 · Sales Tax Payable',
        description: `Sales Tax on ${order.orderNumber}`,
        debit: 0,
        credit: order.taxTotal,
        paymentMethod: methodLabel,
      },
    ];
    if (order.tipAmount > 0) {
      entries.push({
        id: `ac-${crypto.randomUUID().slice(0, 8)}`,
        branchId: order.branchId,
        date: dateStr,
        reference: order.orderNumber,
        account: '2200 · Staff Tips Payable',
        description: `Tips on ${order.orderNumber}`,
        debit: 0,
        credit: order.tipAmount,
        paymentMethod: methodLabel,
      });
    }
    store.accountingEntries.unshift(...entries);
  }

  updateTableStatusFromOrder(order);
  saveStore();
  res.json({
    order,
    tables: store.tables,
    ingredients: store.ingredients,
    customers: store.customers,
    giftCards: store.giftCards,
    cashSessions: store.cashSessions,
    accountingEntries: store.accountingEntries,
  });
});

app.post('/api/orders/:id/kds', requireAuth, (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  const { stage, route, fireCourse } = req.body || {};

  if (fireCourse) {
    for (const item of order.items) {
      if (item.course === fireCourse) {
        item.courseHeld = false;
        item.sentToKitchen = true;
      }
    }
  }

  if (stage) {
    for (const item of order.items) {
      if (!route || route === 'All' || item.printerRoute === route) {
        if (!item.courseHeld) item.kdsStage = stage;
      }
    }
    const activeItems = order.items.filter((i) => !i.courseHeld);
    if (activeItems.every((i) => i.kdsStage === 'Completed')) order.kdsStage = 'Completed';
    else if (activeItems.every((i) => i.kdsStage === 'Ready' || i.kdsStage === 'Completed')) order.kdsStage = 'Ready';
    else if (activeItems.some((i) => i.kdsStage === 'Preparing' || i.kdsStage === 'Ready')) order.kdsStage = 'Preparing';
    else order.kdsStage = 'To Cook';
  }

  order.updatedAt = new Date().toISOString();
  updateTableStatusFromOrder(order);
  saveStore();
  res.json({ order, tables: store.tables });
});

app.post('/api/delivery/:id/status', requireAuth, (req, res) => {
  const order = store.orders.find((o) => o.id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  order.deliveryStage = req.body?.deliveryStage;
  if (order.deliveryStage === 'Accepted' && order.kdsStage === 'To Cook') order.kdsStage = 'To Cook';
  if (order.deliveryStage === 'Preparing') order.kdsStage = 'Preparing';
  if (order.deliveryStage === 'Out for Delivery' || order.deliveryStage === 'Delivered') order.kdsStage = 'Completed';
  order.updatedAt = new Date().toISOString();
  saveStore();
  res.json({ order });
});

// --- Menu & Snooze ---
app.patch('/api/menu/:id/snooze', requireAuth, (req, res) => {
  const item = store.menu.find((m) => m.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }
  item.snoozed = typeof req.body?.snoozed === 'boolean' ? req.body.snoozed : !item.snoozed;
  saveStore();
  res.json({ item });
});

app.post('/api/menu', requireAuth, requireRoles('Manager'), (req, res) => {
  const b = req.body || {};
  if (!b.name || typeof b.price !== 'number') {
    res.status(400).json({ error: 'Item name and numeric price are required.' });
    return;
  }
  const newItem = {
    id: `m-${crypto.randomUUID().slice(0, 8)}`,
    sku: String(b.sku || `HCR-${store.menu.length + 700}`),
    barcode: String(b.barcode || `8901000${Math.floor(100 + Math.random() * 899)}`),
    name: String(b.name).trim(),
    category: String(b.category || 'Signature Mains'),
    subCategory: String(b.subCategory || 'General'),
    price: Number(b.price),
    cost: Number(b.cost || b.price * 0.32),
    taxRate: Number(b.taxRate ?? 8.5),
    printerRoute: (b.printerRoute === 'Bar' ? 'Bar' : 'Kitchen') as 'Kitchen' | 'Bar',
    courseDefault: b.courseDefault || 'Main',
    prepMinutes: Number(b.prepMinutes || 12),
    spiceLevel: b.spiceLevel || 'Medium',
    soldByWeight: Boolean(b.soldByWeight),
    isCombo: Boolean(b.isCombo),
    snoozed: false,
    description: String(b.description || ''),
    variants: Array.isArray(b.variants) && b.variants.length ? b.variants : [{ id: 'v-std', name: 'Standard', priceDelta: 0 }],
    recipe: Array.isArray(b.recipe) ? b.recipe : [],
    sortOrder: store.menu.length + 1,
  };
  store.menu.push(newItem);
  saveStore();
  res.status(201).json({ item: newItem, menu: store.menu });
});

app.patch('/api/menu/:id', requireAuth, requireRoles('Manager'), (req, res) => {
  const item = store.menu.find((m) => m.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Menu item not found.' });
    return;
  }
  const allowed = ['name', 'category', 'subCategory', 'price', 'cost', 'barcode', 'printerRoute', 'spiceLevel', 'description', 'snoozed', 'soldByWeight', 'recipe'];
  for (const key of allowed) {
    if (req.body?.[key] !== undefined) {
      (item as unknown as Record<string, unknown>)[key] = req.body[key];
    }
  }
  saveStore();
  res.json({ item, menu: store.menu });
});

// --- Reservations ---
app.post('/api/reservations', requireAuth, (req, res) => {
  const b = req.body || {};
  if (!b.guestName || !b.date || !b.time) {
    res.status(400).json({ error: 'Guest name, date, and time are required.' });
    return;
  }
  const created = {
    id: `res-${crypto.randomUUID().slice(0, 8)}`,
    branchId: b.branchId || store.branches[0].id,
    guestName: String(b.guestName).trim(),
    phone: String(b.phone || '').trim(),
    email: b.email ? String(b.email).trim() : undefined,
    partySize: Math.max(1, Number(b.partySize) || 2),
    date: String(b.date),
    time: String(b.time),
    source: b.source || 'Website',
    tableId: b.tableId || null,
    notes: String(b.notes || ''),
    status: b.status || 'Confirmed',
    createdAt: new Date().toISOString(),
  };
  store.reservations.unshift(created);
  if (created.tableId) {
    const table = store.tables.find((t) => t.id === created.tableId);
    if (table && table.status === 'Available') table.status = 'Reserved';
  }
  saveStore();
  res.status(201).json({ reservation: created, tables: store.tables });
});

app.patch('/api/reservations/:id', requireAuth, (req, res) => {
  const r = store.reservations.find((x) => x.id === req.params.id);
  if (!r) {
    res.status(404).json({ error: 'Reservation not found.' });
    return;
  }
  if (req.body?.status) r.status = req.body.status;
  if (req.body?.tableId !== undefined) r.tableId = req.body.tableId;
  if (req.body?.notes !== undefined) r.notes = req.body.notes;
  if (r.tableId) {
    const table = store.tables.find((t) => t.id === r.tableId);
    if (table) {
      if (r.status === 'Seated') table.status = 'Occupied';
      else if (r.status === 'Completed' || r.status === 'No-Show') {
        if (!table.activeOrderId) table.status = 'Available';
      }
    }
  }
  saveStore();
  res.json({ reservation: r, tables: store.tables });
});

// --- Customers, Loyalty, eWallet, Gift Cards, Pricelists, Campaigns ---
app.post('/api/customers', requireAuth, (req, res) => {
  const b = req.body || {};
  if (!b.name) {
    res.status(400).json({ error: 'Customer name is required.' });
    return;
  }
  const customer = {
    id: `c-${crypto.randomUUID().slice(0, 8)}`,
    name: String(b.name).trim(),
    phone: String(b.phone || '').trim(),
    email: String(b.email || '').trim(),
    company: b.company ? String(b.company).trim() : undefined,
    loyaltyPoints: 0,
    eWalletBalance: Number(b.eWalletBalance) || 0,
    totalSpent: 0,
    visits: 0,
    tags: Array.isArray(b.tags) ? b.tags : ['New'],
    lastVisit: new Date().toISOString().slice(0, 10),
  };
  store.customers.unshift(customer);
  saveStore();
  res.status(201).json({ customer });
});

app.post('/api/customers/:id/wallet', requireAuth, (req, res) => {
  const customer = store.customers.find((c) => c.id === req.params.id);
  if (!customer) {
    res.status(404).json({ error: 'Customer not found.' });
    return;
  }
  const deltaWallet = Number(req.body?.eWalletDelta || 0);
  const deltaPoints = Number(req.body?.pointsDelta || 0);
  customer.eWalletBalance = Number(Math.max(0, customer.eWalletBalance + deltaWallet).toFixed(2));
  customer.loyaltyPoints = Math.max(0, customer.loyaltyPoints + deltaPoints);
  saveStore();
  res.json({ customer });
});

app.post('/api/giftcards', requireAuth, (req, res) => {
  const amount = Math.max(5, Number(req.body?.amount) || 25);
  const code = `CHILLY-${amount}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const card = {
    id: `gc-${crypto.randomUUID().slice(0, 8)}`,
    code,
    initialAmount: amount,
    balance: amount,
    customerName: req.body?.customerName ? String(req.body.customerName).trim() : undefined,
    expiresAt: String(req.body?.expiresAt || '2027-12-31'),
    active: true,
    createdAt: new Date().toISOString().slice(0, 10),
  };
  store.giftCards.unshift(card);
  saveStore();
  res.status(201).json({ giftCard: card });
});

app.post('/api/pricelists', requireAuth, requireRoles('Manager'), (req, res) => {
  const b = req.body || {};
  const pl = {
    id: `pl-${crypto.randomUUID().slice(0, 8)}`,
    name: String(b.name || 'Promo Offer').trim(),
    orderType: b.orderType || 'All',
    discountPct: Math.min(80, Math.max(0, Number(b.discountPct) || 0)),
    happyHourWindow: b.happyHourWindow ? String(b.happyHourWindow) : undefined,
    minQty: b.minQty ? Number(b.minQty) : undefined,
    active: true,
  };
  store.pricelists.push(pl);
  saveStore();
  res.json({ pricelists: store.pricelists });
});

app.patch('/api/pricelists/:id', requireAuth, requireRoles('Manager'), (req, res) => {
  const pl = store.pricelists.find((x) => x.id === req.params.id);
  if (!pl) {
    res.status(404).json({ error: 'Pricelist not found.' });
    return;
  }
  pl.active = typeof req.body?.active === 'boolean' ? req.body.active : !pl.active;
  saveStore();
  res.json({ pricelists: store.pricelists });
});

app.post('/api/campaigns', requireAuth, requireRoles('Manager'), (req, res) => {
  const b = req.body || {};
  const recipients = store.customers.filter((c) => !b.tag || b.tag === 'All' || c.tags.includes(b.tag)).length;
  const campaign = {
    id: `cmp-${crypto.randomUUID().slice(0, 8)}`,
    name: String(b.name || 'Campaign').trim(),
    channel: (b.channel === 'SMS' ? 'SMS' : 'Email') as 'Email' | 'SMS',
    audience: String(b.tag || 'All Customers'),
    message: String(b.message || '').trim(),
    recipients: Math.max(1, recipients),
    sentAt: new Date().toISOString(),
  };
  store.campaigns.unshift(campaign);
  saveStore();
  res.status(201).json({ campaign });
});

// --- Inventory & Purchase Orders ---
app.post('/api/inventory/po', requireAuth, (req, res) => {
  const ing = store.ingredients.find((i) => i.id === req.body?.ingredientId);
  if (!ing) {
    res.status(404).json({ error: 'Ingredient not found.' });
    return;
  }
  const qty = Math.max(1, Number(req.body?.qty) || 10);
  const po = {
    id: `po-${crypto.randomUUID().slice(0, 8)}`,
    branchId: ing.branchId,
    poNumber: `PO-2026-${Math.floor(100 + Math.random() * 899)}`,
    ingredientId: ing.id,
    ingredientName: ing.name,
    qty,
    unit: ing.unit,
    totalCost: Number((qty * ing.unitCost).toFixed(2)),
    supplier: ing.supplier,
    status: 'Ordered' as const,
    createdAt: new Date().toISOString(),
  };
  store.purchaseOrders.unshift(po);
  saveStore();
  res.status(201).json({ purchaseOrder: po });
});

app.post('/api/inventory/po/:id/receive', requireAuth, (req, res) => {
  const po = store.purchaseOrders.find((p) => p.id === req.params.id);
  if (!po || po.status === 'Received') {
    res.status(404).json({ error: 'Purchase order not found or already received.' });
    return;
  }
  po.status = 'Received';
  const ing = store.ingredients.find((i) => i.id === po.ingredientId);
  if (ing) ing.stockQty = Number((ing.stockQty + po.qty).toFixed(3));
  store.accountingEntries.unshift({
    id: `ac-${crypto.randomUUID().slice(0, 8)}`,
    branchId: po.branchId,
    date: new Date().toISOString().slice(0, 10),
    reference: po.poNumber,
    account: '5000 · Cost of Goods Sold',
    description: `Stock received: ${po.qty} ${po.unit} ${po.ingredientName}`,
    debit: po.totalCost,
    credit: 0,
    paymentMethod: 'Supplier AP',
  });
  saveStore();
  res.json({ purchaseOrders: store.purchaseOrders, ingredients: store.ingredients, accountingEntries: store.accountingEntries });
});

// --- Cash Drawer Control ---
app.post('/api/cash/movement', requireAuth, (req: AuthedRequest, res) => {
  const session = store.cashSessions.find((s) => s.status === 'Open' && s.branchId === (req.body?.branchId || store.branches[0].id));
  if (!session) {
    res.status(400).json({ error: 'No open cash session found.' });
    return;
  }
  const amount = Math.max(0.01, Number(req.body?.amount) || 0);
  const type: 'In' | 'Out' = req.body?.type === 'Out' ? 'Out' : 'In';
  const movement = {
    id: `cm-${crypto.randomUUID().slice(0, 8)}`,
    sessionId: session.id,
    type,
    amount,
    reason: String(req.body?.reason || (type === 'In' ? 'Cash drop in' : 'Petty cash out')),
    staffName: req.sessionUser!.name,
    timestamp: new Date().toISOString(),
  };
  store.cashMovements.unshift(movement);
  session.expectedCash = Number((session.expectedCash + (type === 'In' ? amount : -amount)).toFixed(2));
  saveStore();
  res.status(201).json({ movement, session });
});

app.post('/api/cash/close', requireAuth, requireRoles('Manager', 'Cashier'), (req: AuthedRequest, res) => {
  const branchId = req.body?.branchId || store.branches[0].id;
  const session = store.cashSessions.find((s) => s.status === 'Open' && s.branchId === branchId);
  if (!session) {
    res.status(400).json({ error: 'No open session to close.' });
    return;
  }
  const countedCash = Math.max(0, Number(req.body?.countedCash ?? session.expectedCash));
  session.countedCash = Number(countedCash.toFixed(2));
  session.variance = Number((countedCash - session.expectedCash).toFixed(2));
  session.closedBy = req.sessionUser!.name;
  session.closedAt = new Date().toISOString();
  session.status = 'Closed';

  // Automatically open fresh next session
  const nextFloat = Math.max(0, Number(req.body?.nextOpeningFloat ?? 250));
  const nextSession = {
    id: `cs-${crypto.randomUUID().slice(0, 6)}`,
    branchId,
    openedBy: req.sessionUser!.name,
    openedAt: new Date().toISOString(),
    openingFloat: nextFloat,
    cashSales: 0,
    cardSales: 0,
    otherSales: 0,
    tipsTotal: 0,
    taxTotal: 0,
    expectedCash: nextFloat,
    status: 'Open' as const,
  };
  store.cashSessions.unshift(nextSession);
  store.cashMovements.unshift({
    id: `cm-${crypto.randomUUID().slice(0, 8)}`,
    sessionId: nextSession.id,
    type: 'In',
    amount: nextFloat,
    reason: 'Opening register float',
    staffName: req.sessionUser!.name,
    timestamp: new Date().toISOString(),
  });
  saveStore();
  res.json({ cashSessions: store.cashSessions, cashMovements: store.cashMovements });
});

// --- HR, Staff Accounts (Login ID + Password + PIN) & Shifts ---
app.post('/api/staff', requireAuth, requireRoles('Manager'), (req, res) => {
  const loginId = String(req.body?.loginId || '').trim().toLowerCase();
  const name = String(req.body?.name || '').trim();
  const password = String(req.body?.password || '');
  const pin = String(req.body?.pin || '').trim();
  const role: Role = ['Manager', 'Cashier', 'Waiter', 'Kitchen', 'Bar'].includes(req.body?.role) ? req.body.role : 'Cashier';

  if (!/^[a-z0-9._-]{3,32}$/.test(loginId)) {
    res.status(400).json({ error: 'Login ID must be 3–32 characters (letters, numbers, dot, dash, underscore).' });
    return;
  }
  if (store.staff.some((s) => s.loginId.toLowerCase() === loginId)) {
    res.status(409).json({ error: 'That Staff Login ID already exists.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (pin && !/^\d{4}$/.test(pin)) {
    res.status(400).json({ error: 'PIN must be exactly 4 digits.' });
    return;
  }

  const pw = hashSecret(password);
  const pinHashed = pin ? hashSecret(pin) : undefined;
  const user: StoredStaffUser = {
    id: `st-${crypto.randomUUID().slice(0, 8)}`,
    loginId,
    name: name || loginId,
    role,
    branchId: req.body?.branchId || store.branches[0].id,
    hourlyRate: Math.max(0, Number(req.body?.hourlyRate) || 18),
    active: true,
    hasPin: Boolean(pinHashed),
    createdAt: new Date().toISOString(),
    passwordHash: pw.hash,
    passwordSalt: pw.salt,
    pinHash: pinHashed?.hash,
    pinSalt: pinHashed?.salt,
  };
  store.staff.push(user);
  saveStore();
  res.status(201).json({ staff: store.staff.map(sanitizeStaff) });
});

app.patch('/api/staff/:id', requireAuth, requireRoles('Manager'), (req, res) => {
  const user = store.staff.find((s) => s.id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }
  if (req.body?.name) user.name = String(req.body.name).trim();
  if (req.body?.role && ['Manager', 'Cashier', 'Waiter', 'Kitchen', 'Bar'].includes(req.body.role)) user.role = req.body.role;
  if (req.body?.hourlyRate !== undefined) user.hourlyRate = Math.max(0, Number(req.body.hourlyRate) || 0);
  if (typeof req.body?.active === 'boolean') user.active = req.body.active;
  if (req.body?.password && String(req.body.password).length >= 6) {
    const pw = hashSecret(String(req.body.password));
    user.passwordHash = pw.hash;
    user.passwordSalt = pw.salt;
  }
  if (req.body?.pin && /^\d{4}$/.test(String(req.body.pin))) {
    const ph = hashSecret(String(req.body.pin));
    user.pinHash = ph.hash;
    user.pinSalt = ph.salt;
    user.hasPin = true;
  }
  saveStore();
  res.json({ staff: store.staff.map(sanitizeStaff) });
});

app.post('/api/shifts', requireAuth, requireRoles('Manager'), (req, res) => {
  const staff = store.staff.find((s) => s.id === req.body?.staffId);
  if (!staff) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }
  const shift = {
    id: `sh-${crypto.randomUUID().slice(0, 8)}`,
    branchId: staff.branchId,
    staffId: staff.id,
    staffName: staff.name,
    role: staff.role,
    date: String(req.body?.date || new Date().toISOString().slice(0, 10)),
    scheduledStart: String(req.body?.scheduledStart || '10:00'),
    scheduledEnd: String(req.body?.scheduledEnd || '18:00'),
    hoursWorked: 0,
    status: 'Scheduled' as const,
  };
  store.shifts.unshift(shift);
  saveStore();
  res.status(201).json({ shifts: store.shifts });
});

app.post('/api/shifts/clock', requireAuth, (req: AuthedRequest, res) => {
  const user = req.sessionUser!;
  const today = new Date().toISOString().slice(0, 10);
  let shift = store.shifts.find((s) => s.staffId === user.userId && s.status === 'Clocked In');
  if (shift) {
    shift.clockOut = new Date().toISOString();
    const diffMs = new Date(shift.clockOut).getTime() - new Date(shift.clockIn || shift.clockOut).getTime();
    shift.hoursWorked = Number(Math.max(0.25, diffMs / 3600000).toFixed(2));
    shift.status = 'Completed';
  } else {
    shift = {
      id: `sh-${crypto.randomUUID().slice(0, 8)}`,
      branchId: user.branchId,
      staffId: user.userId,
      staffName: user.name,
      role: user.role,
      date: today,
      scheduledStart: new Date().toTimeString().slice(0, 5),
      scheduledEnd: '22:00',
      clockIn: new Date().toISOString(),
      hoursWorked: 0,
      status: 'Clocked In',
    };
    store.shifts.unshift(shift);
  }
  saveStore();
  res.json({ shifts: store.shifts });
});

// --- Multi-Branch ---
app.post('/api/branches', requireAuth, requireRoles('Manager'), (req, res) => {
  const b = req.body || {};
  if (!b.name) {
    res.status(400).json({ error: 'Branch name is required.' });
    return;
  }
  const branch = {
    id: `br-${crypto.randomUUID().slice(0, 6)}`,
    name: String(b.name).trim(),
    code: String(b.code || `HCR-0${store.branches.length + 1}`),
    address: String(b.address || ''),
    phone: String(b.phone || ''),
    currency: String(b.currency || 'USD'),
    taxRate: Number(b.taxRate ?? 8.5),
    serviceChargeRate: Number(b.serviceChargeRate ?? 10),
    active: true,
  };
  store.branches.push(branch);
  store.zones.push({ id: `z-${branch.id}`, branchId: branch.id, name: 'Main Dining', bgTone: '#F8F9FA' });
  store.tables.push({
    id: `t-${branch.id}-1`,
    branchId: branch.id,
    zoneId: `z-${branch.id}`,
    name: 'T1',
    seats: 4,
    shape: 'square',
    x: 100,
    y: 100,
    w: 100,
    h: 90,
    status: 'Available',
  });
  saveStore();
  res.status(201).json({ branches: store.branches, zones: store.zones, tables: store.tables });
});

// ========================
// GEMINI AI RESTAURANT INSIGHTS (Server-side only)
// ========================
app.post('/api/ai/insights', requireAuth, async (req, res) => {
  const question = String(req.body?.question || '').trim().slice(0, 500);
  if (!question) {
    res.status(400).json({ error: 'Ask a question about sales, bookings, menu margins, or stock.' });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({ error: 'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.' });
    return;
  }

  const paidOrders = store.orders.filter((o) => o.status === 'Paid');
  const openOrders = store.orders.filter((o) => o.status === 'Sent' || o.status === 'Open');
  const totalRevenue = paidOrders.reduce((s, o) => s + o.total, 0);
  const lowStock = store.ingredients.filter((i) => i.stockQty <= i.reorderLevel);
  const todayReservations = store.reservations.filter((r) => r.date === new Date().toISOString().slice(0, 10));

  const dishCounts: Record<string, { qty: number; revenue: number }> = {};
  for (const o of store.orders) {
    if (o.status === 'Cancelled') continue;
    for (const item of o.items) {
      if (!dishCounts[item.name]) dishCounts[item.name] = { qty: 0, revenue: 0 };
      dishCounts[item.name].qty += item.qty;
      dishCounts[item.name].revenue += item.qty * item.unitPrice;
    }
  }

  const snapshot = {
    restaurant: 'HOT CHILLY RESTAURANT',
    timestamp: new Date().toISOString(),
    paidOrdersCount: paidOrders.length,
    openOrdersCount: openOrders.length,
    totalPaidRevenueUSD: Number(totalRevenue.toFixed(2)),
    openPipelineValueUSD: Number(openOrders.reduce((s, o) => s + o.total, 0).toFixed(2)),
    todayReservations: todayReservations.map((r) => ({ guest: r.guestName, party: r.partySize, time: r.time, source: r.source, status: r.status })),
    lowStockItems: lowStock.map((i) => ({ name: i.name, stockQty: i.stockQty, unit: i.unit, reorderLevel: i.reorderLevel })),
    topDishes: Object.entries(dishCounts).map(([name, d]) => ({ name, qty: d.qty, revenue: Number(d.revenue.toFixed(2)) })),
    branches: store.branches.map((b) => b.name),
    activeCustomers: store.customers.length,
    snoozedItems: store.menu.filter((m) => m.snoozed).map((m) => m.name),
  };

  try {
    const interaction = await aiClient.interactions.create({
      model: 'gemini-helium',
      system_instruction:
        'You are the operations analyst for HOT CHILLY RESTAURANT. Answer concisely (3–5 short sentences or crisp bullets) using ONLY the real POS snapshot provided. Never invent figures. Give practical restaurant actions where helpful.',
      input: `Live POS Data Snapshot:\n${JSON.stringify(snapshot, null, 2)}\n\nManager Question: ${question}`,
      store: false,
    });
    res.json({ answer: interaction.output_text || 'No analysis returned.' });
  } catch (err: any) {
    console.error('Gemini insights error:', err?.message || err);
    res.status(502).json({ error: err?.message || 'Could not reach the AI analytics service.' });
  }
});

// ========================
// VITE MIDDLEWARE (Dev) / STATIC (Prod)
// ========================
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HOT CHILLY RESTAURANT POS server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
