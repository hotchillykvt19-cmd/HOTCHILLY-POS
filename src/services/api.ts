import type { Order } from '../types/pos.ts';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

const OFFLINE_QUEUE_KEY = 'hotchilly_offline_orders_v1';

export function getOfflineQueue(): Order[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function enqueueOfflineOrder(order: Order): void {
  const queue = getOfflineQueue();
  queue.push({ ...order, offlineCreated: true });
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
}

export function clearOfflineQueue(): void {
  localStorage.removeItem(OFFLINE_QUEUE_KEY);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(path, {
    ...options,
    headers,
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as T;
}

export async function syncOfflineOrders(): Promise<number> {
  const queue = getOfflineQueue();
  if (queue.length === 0 || !navigator.onLine || !authToken) return 0;
  let synced = 0;
  const remaining: Order[] = [];
  for (const order of queue) {
    try {
      await apiRequest('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ ...order, sentToKitchen: order.status === 'Sent' }),
      });
      synced++;
    } catch {
      remaining.push(order);
    }
  }
  if (remaining.length === 0) clearOfflineQueue();
  else localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
  return synced;
}

export function fmtMoney(amount: number, currency = 'USD'): string {
  const symbol = currency === 'INR' ? '₹' : currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : '$';
  const n = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${n.toFixed(2)}`;
}
