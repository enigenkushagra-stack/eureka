import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { API_URL } from './config';

const KEY = 'eureka.token';
const web = Platform.OS === 'web';

export class ApiError extends Error {
  status: number;
  upgrade: boolean;
  constructor(status: number, message: string, upgrade = false) {
    super(message);
    this.status = status;
    this.upgrade = upgrade;
  }
}

async function send(method: string, path: string, body: unknown, token?: string) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 20_000);
  try {
    const res = await fetch(API_URL + path, {
      method,
      signal: stop.signal,
      credentials: web ? 'include' : 'omit',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong.', data.code === 'upgrade');
    return data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, 'No connection to Eureka. Check your internet and try again.');
  } finally {
    clearTimeout(timer);
  }
}

// One shared start, so parallel first requests cannot create two accounts.
let pending: Promise<string | undefined> | null = null;
/**
 * Phones keep a token in the system's secure storage. Browsers get a cookie that page scripts cannot read,
 * so there is nothing to return for them.
 */
function access() {
  pending ??= (async () => {
    if (web) {
      const old = await AsyncStorage.getItem(KEY);
      await send('POST', '/v1/session', {}, old ?? undefined);
      if (old) await AsyncStorage.removeItem(KEY);
      return undefined;
    }
    const saved = await SecureStore.getItemAsync(KEY);
    if (saved) return saved;
    const made = await send('POST', '/v1/devices', {});
    await SecureStore.setItemAsync(KEY, made.token);
    return made.token as string;
  })().catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const used = access();
  const token = await used;
  try {
    return await send(method, `/v1${path}`, body, token);
  } catch (error) {
    if (!web || !(error instanceof ApiError) || error.status !== 401) throw error;
    // The session ended, here or in another tab. Start a new one and try once more.
    if (pending === used) pending = null;
    await access();
    return send(method, `/v1${path}`, body);
  }
}

export async function eraseAccount() {
  await api('DELETE', '/me');
  if (!web) await SecureStore.deleteItemAsync(KEY);
  pending = null;
}

/** Loads on focus, so every screen is current when it is returned to. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api<T>('GET', path));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [path]);
  useFocusEffect(useCallback(() => void reload(), [reload]));
  return { data, error, reload };
}
