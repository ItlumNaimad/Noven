import type { LiteFormat } from '@noven/editor';

export type IdeMode = 'welcome' | 'lite' | 'full';

export type ViewSplitMode = 'code' | 'split' | 'preview';

export interface RecentWorkspace {
  id: string;
  name: string;
  path: string;
  stack: string;
  lastOpened: string;
  preferredMode: 'lite' | 'full';
}

export interface Tier1Pack {
  id: string;
  name: string;
  languages: string;
  transport: string;
  status: 'Ready' | 'Installed' | 'Available';
}

export interface LiteTab {
  id: string;
  title: string;
  path: string;
  format: LiteFormat;
  content: string;
  dirty: boolean;
}

export interface LockEntry {
  resource: string;
  locked_by: string;
  created_at: string;
  until: string;
  files?: string[];
  purpose?: string | null;
}

export interface IdeStatusResponse {
  app_name: string;
  identifier: string;
  version: string;
  source: string;
  active_locks_count: number;
  nvt_core_ready: boolean;
}

export interface NvtPreviewResult {
  html: string;
  node_count: number;
  directive_count: number;
  task_count: number;
  parse_ms: number;
}
