export type Check = {
  id: number;
  ok: boolean;
  kind: string;
  reason: string | null;
  host: string;
  url: string;
  at: number;
  status: number | null;
  ms: number | null;
  score: number;
  secure?: boolean;
  certDays?: number | null;
  locked: boolean;
  timing?: Record<'lookup' | 'connect' | 'secure' | 'wait' | 'download', number>;
  bytes?: number;
  redirects?: { status: number; url: string }[];
  hardening?: { key: string; meaning: string; present: boolean }[];
};
export type Monitor = {
  id: string;
  kind: 'uptime' | 'cron';
  name: string;
  key: string;
  state: 'waiting' | 'up' | 'down';
  paused: 0 | 1;
  uptime: number | null;
  config: { url?: string; everyMin: number };
  runs: { at: number; outcome: string; ms: number | null; reason: string | null }[];
};
export type Project = { id: string; name: string; key: string; example: 0 | 1 };
export type Log = { id: number; at: number; level: string; message: string };
export type Speed = { kind: 'page' | 'request'; name: string; count: number; typical: number; slow: number; failRate: number; happy: number };
export type Issue = {
  id: number;
  project_id: string;
  type: string;
  message: string;
  culprit: string | null;
  level: string;
  status: 'open' | 'resolved' | 'archived';
  label: string;
  priority: 'low' | 'medium' | 'high';
  events: number;
  users: number;
  first_seen: number;
  last_seen: number;
  /** Events in each of the last 24 hours, oldest first. */
  hourly: number[];
};
export type IssueDetail = Issue & {
  grouped_by: string;
  back: number;
  stored: number;
  breakdown: { name: string; values: { value: string; share: number }[] }[];
  activity: { at: number; text: string }[];
  latest?: {
    at: number;
    release: string | null;
    environment: string;
    frames?: { file?: string; function?: string; line?: number; inApp?: boolean }[];
    trail?: { at?: number; kind: string; text: string }[];
  };
};
export type Health = {
  sessions: number;
  crashed: number;
  users: number;
  sessionRate: number | null;
  userRate: number | null;
  open: number;
  ever: boolean;
  errorsToday: number;
  peopleToday: number;
  releases: { release: string; share: number; stage: string; sessions: number; sessionRate: number | null }[];
};
export type Alert = { id: number; at: number; title: string; body: string; target: string; read: 0 | 1 };
export type Me = { id: string; email: string | null; /** Paid, or inside the free trial. */
  pro: boolean; paid: boolean; trialUntil: number | null; billing: boolean; quietFrom: number | null; quietTo: number | null; push: boolean };
