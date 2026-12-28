export type Role = 'Manager' | 'Cashier' | 'Waiter' | 'Kitchen' | 'Bar';

export type OrderType = 'Dine-In' | 'Takeaway' | 'Delivery' | 'QR Table' | 'Kiosk';

export type DeliveryPlatform = 'Direct' | 'Website' | 'UberEats' | 'DoorDash' | 'Swiggy' | 'QR Table' | 'Kiosk';

export type CourseType = 'Appetizer' | 'Main' | 'Dessert' | 'Drink';

export type KdsStage = 'To Cook' | 'Preparing' | 'Ready' | 'Completed';

export type DeliveryStage = 'Incoming' | 'Accepted' | 'Preparing' | 'Out for Delivery' | 'Delivered';

export type PrinterRoute = 'Kitchen' | 'Bar';

export type PaymentMethod = 'Cash' | 'Card' | 'External Terminal' | 'eWallet' | 'Gift Card' | 'Check';

export type TableShape = 'round' | 'square' | 'rect';

export type TableStatus = 'Available' | 'Occupied' | 'Cooking' | 'Ready' | 'Reserved';

export interface StaffUser {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  branchId: string;
  hourlyRate: number;
  active: boolean;
  hasPin: boolean;
  createdAt: string;
}

export interface StoredStaffUser extends StaffUser {
  passwordHash: string;
  passwordSalt: string;
  pinHash?: string;
  pinSalt?: string;
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  currency: string;
  taxRate: number; // percentage e.g. 8.5
  serviceChargeRate: number; // percentage for Dine-In
  active: boolean;
}

export interface FloorZone {
  id: string;
  branchId: string;
  name: string;
  bgTone: string;
}

export interface FloorWall {
  id: string;
  zoneId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  label?: string;
}

export interface FloorTable {
  id: string;
  branchId: string;
  zoneId: string;
  name: string;
  seats: number;
  shape: TableShape;
  x: number;
  y: number;
  w: number;
  h: number;
  status: TableStatus;
  activeOrderId?: string | null;
}

export interface MenuVariant {
  id: string;
  name: string;
  priceDelta: number;
}

export interface RecipeItem {
  ingredientId: string;
  qty: number;
}

export interface MenuItem {
  id: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  subCategory: string;
  price: number;
  cost: number;
  taxRate: number;
  printerRoute: PrinterRoute;
  courseDefault: CourseType;
  prepMinutes: number;
  spiceLevel: 'Mild' | 'Medium' | 'Hot' | 'Fiery' | 'None';
  isCombo?: boolean;
  comboSuggestId?: string;
  soldByWeight?: boolean;
  snoozed: boolean;
  image?: string;
  description: string;
  variants: MenuVariant[];
  recipe: RecipeItem[];
  sortOrder: number;
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  variantName?: string;
  printerRoute: PrinterRoute;
  course: CourseType;
  seat: number;
  qty: number; // can be fractional for weight items
  unitPrice: number;
  discountPct: number;
  taxRate: number;
  notes: string;
  spiceLevel?: string;
  allergies?: string;
  courseHeld: boolean;
  kdsStage: KdsStage;
  sentToKitchen: boolean;
  paidQty?: number;
}

export interface PaymentEntry {
  id: string;
  method: PaymentMethod;
  amount: number;
  currency: string;
  fxRate: number;
  reference?: string;
  giftCardCode?: string;
  timestamp: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  branchId: string;
  type: OrderType;
  platform: DeliveryPlatform;
  tableId?: string | null;
  tableName?: string;
  customerId?: string | null;
  customerName?: string;
  cashierId: string;
  cashierName: string;
  guestCount: number;
  items: OrderItem[];
  subtotal: number;
  discountTotal: number;
  serviceCharge: number;
  taxTotal: number;
  tipAmount: number;
  total: number;
  payments: PaymentEntry[];
  status: 'Open' | 'Sent' | 'Paid' | 'Cancelled';
  kdsStage: KdsStage;
  deliveryStage?: DeliveryStage;
  deliveryAddress?: string;
  deliveryFee?: number;
  invoiceRequested?: boolean;
  companyName?: string;
  pricelistId?: string;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  offlineCreated?: boolean;
}

export interface Reservation {
  id: string;
  branchId: string;
  guestName: string;
  phone: string;
  email?: string;
  partySize: number;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  source: 'Website' | 'Google Maps' | 'Phone' | 'Walk-In';
  tableId?: string | null;
  notes: string;
  status: 'Pending' | 'Confirmed' | 'Seated' | 'Completed' | 'No-Show';
  createdAt: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  email: string;
  company?: string;
  loyaltyPoints: number;
  eWalletBalance: number;
  totalSpent: number;
  visits: number;
  tags: string[];
  lastVisit?: string;
}

export interface GiftCard {
  id: string;
  code: string;
  initialAmount: number;
  balance: number;
  customerName?: string;
  expiresAt: string;
  active: boolean;
  createdAt: string;
}

export interface Pricelist {
  id: string;
  name: string;
  orderType: OrderType | 'All';
  discountPct: number;
  happyHourWindow?: string;
  minQty?: number;
  active: boolean;
}

export interface RawIngredient {
  id: string;
  branchId: string;
  sku: string;
  name: string;
  unit: 'kg' | 'L' | 'pcs' | 'g';
  stockQty: number;
  reorderLevel: number;
  unitCost: number;
  supplier: string;
}

export interface PurchaseOrder {
  id: string;
  branchId: string;
  poNumber: string;
  ingredientId: string;
  ingredientName: string;
  qty: number;
  unit: string;
  totalCost: number;
  supplier: string;
  status: 'Ordered' | 'Received';
  createdAt: string;
}

export interface CashMovement {
  id: string;
  sessionId: string;
  type: 'In' | 'Out';
  amount: number;
  reason: string;
  staffName: string;
  timestamp: string;
}

export interface CashSession {
  id: string;
  branchId: string;
  openedBy: string;
  openedAt: string;
  openingFloat: number;
  cashSales: number;
  cardSales: number;
  otherSales: number;
  tipsTotal: number;
  taxTotal: number;
  expectedCash: number;
  countedCash?: number;
  variance?: number;
  closedBy?: string;
  closedAt?: string;
  status: 'Open' | 'Closed';
}

export interface AccountingEntry {
  id: string;
  branchId: string;
  date: string;
  reference: string;
  account: string;
  description: string;
  debit: number;
  credit: number;
  paymentMethod?: string;
}

export interface StaffShift {
  id: string;
  branchId: string;
  staffId: string;
  staffName: string;
  role: Role;
  date: string;
  scheduledStart: string;
  scheduledEnd: string;
  clockIn?: string;
  clockOut?: string;
  hoursWorked: number;
  status: 'Scheduled' | 'Clocked In' | 'Completed';
}

export interface MarketingCampaign {
  id: string;
  name: string;
  channel: 'Email' | 'SMS';
  audience: string;
  message: string;
  recipients: number;
  sentAt: string;
}

export interface PosBootstrapData {
  branches: Branch[];
  zones: FloorZone[];
  walls: FloorWall[];
  tables: FloorTable[];
  menu: MenuItem[];
  orders: Order[];
  reservations: Reservation[];
  customers: Customer[];
  giftCards: GiftCard[];
  pricelists: Pricelist[];
  ingredients: RawIngredient[];
  purchaseOrders: PurchaseOrder[];
  cashSessions: CashSession[];
  cashMovements: CashMovement[];
  accountingEntries: AccountingEntry[];
  shifts: StaffShift[];
  staff: StaffUser[];
  campaigns: MarketingCampaign[];
}

export type AppModule =
  | 'floor'
  | 'register'
  | 'kds'
  | 'reservations'
  | 'delivery'
  | 'qr-kiosk'
  | 'loyalty'
  | 'backend';

export type BackendTab =
  | 'reporting'
  | 'inventory'
  | 'menu'
  | 'accounting'
  | 'hr'
  | 'branches';
