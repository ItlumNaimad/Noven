export interface GitHubIntegration {
  id: string;
  project_id: string;
  repo_owner: string;
  repo_name: string;
  project_v2_number?: number | null;
  project_v2_node_id?: string | null;
  sync_direction: 'bidirectional' | 'pull_only' | 'push_only';
  auto_sync_interval_mins: number;
  sync_labels: boolean;
  sync_milestones: boolean;
  last_synced_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GitHubColumnMapping {
  id: string;
  integration_id: string;
  column_id: string;
  github_status_name: string;
  github_state: 'open' | 'closed';
  status_label?: string | null;
  github_field_option_id?: string | null;
}

export interface GitHubColumnMappingInput {
  column_id: string;
  github_status_name: string;
  github_state: 'open' | 'closed';
  status_label?: string | null;
  github_field_option_id?: string | null;
}

export interface GitHubTaskLink {
  task_id: string;
  integration_id: string;
  github_issue_id: number;
  github_issue_number: number;
  github_node_id: string;
  github_project_item_id?: string | null;
  github_html_url: string;
  github_updated_at: string;
  local_hash_at_sync: string;
  last_synced_at: string;
  sync_status: 'synced' | 'pending_push' | 'pending_pull' | 'conflict';
}

export interface GitHubAuthStatus {
  is_authenticated: boolean;
  username?: string | null;
  avatar_url?: string | null;
  auth_method?: 'cli' | 'pat' | null;
  error?: string | null;
}

export interface GitHubRepoInfo {
  id: number;
  name: string;
  full_name: string;
  owner: string;
  is_private: boolean;
  html_url: string;
  description?: string | null;
  open_issues_count: number;
}

export interface GitHubProjectV2Info {
  id: string;
  number: number;
  title: string;
  url: string;
  owner_login: string;
}

export interface GitHubProjectV2StatusOption {
  id: string;
  name: string;
}

export interface GitHubProjectV2StatusField {
  field_id: string;
  field_name: string;
  options: GitHubProjectV2StatusOption[];
}

export interface GitHubSyncSummary {
  pulled_issues: number;
  pushed_tasks: number;
  updated_tasks: number;
  closed_issues: number;
  conflicts: number;
  message: string;
}

export interface GitHubIntegrationWithMappings {
  integration: GitHubIntegration;
  mappings: GitHubColumnMapping[];
}

export interface GitHubConflictDetail {
  task_id: string;
  github_issue_number: number;
  github_html_url: string;
  local_title: string;
  local_description: string;
  local_column_name: string;
  local_updated_at: string;
  remote_title: string;
  remote_description: string;
  remote_state: string;
  remote_updated_at: string;
}
