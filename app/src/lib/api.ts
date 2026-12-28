import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { API_URL } from './config';

const KEY = 'eureka.token';
const vault =
  Platform.OS === 'web'
    ? { get: () => AsyncStorage.getItem(KEY), set: (v: string) => AsyncStorage.setItem(KEY, v), clear: () => AsyncStorage.removeItem(KEY) }
    : { get: () => SecureStore.getItemAsync(KEY), set: (v: string) => SecureStore.setItemAsync(KEY, v), clear: () => SecureStore.deleteItemAsync(KEY) };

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

// One shared sign-up, so parallel first requests cannot create two accounts.
let pending: Promise<string> | null = null;
function token() {
  pending ??= (async () => {
    const saved = await vault.get();
    if (saved) return saved;
    const made = await send('POST', '/v1/devices', {});
    await vault.set(made.token);
    return made.token as string;
  })().catch((error) => {
    pending = null;
    throw error;
  });
  return pending;
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  return send(method, `/v1${path}`, body, await token());
}

export async function eraseAccount() {
  await api('DELETE', '/me');
  await vault.clear();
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
