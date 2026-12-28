import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, use, useCallback, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';
import type { Me, Project } from './types';

const KEY = 'eureka.project';
type State = {
  projects: Project[] | null;
  me: Me | null;
  current: Project | null;
  error: string | null;
  choose: (id: string) => void;
  refresh: () => Promise<void>;
};
const Context = createContext<State | null>(null);

/** Which app the person is looking at, shared by Issues, Speed and Logs. */
export function ProjectProvider({ children }: { children: ReactNode }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    try {
      const [list, account, saved] = await Promise.all([api<Project[]>('GET', '/projects'), api<Me>('GET', '/me'), AsyncStorage.getItem(KEY)]);
      setChosen((now) => now ?? saved);
      setProjects(list);
      setMe(account);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  const choose = useCallback((id: string) => {
    setChosen(id);
    void AsyncStorage.setItem(KEY, id);
  }, []);
  const current = projects?.find((p) => p.id === chosen) ?? projects?.[0] ?? null;
  return <Context value={{ projects, me, current, error, choose, refresh }}>{children}</Context>;
}

export function useProject() {
  const state = use(Context);
  if (!state) throw new Error('useProject needs a ProjectProvider');
  return state;
}
