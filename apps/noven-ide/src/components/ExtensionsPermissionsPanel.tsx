import { type Component, For, Show, createEffect, createMemo, createSignal } from 'solid-js';
import { invoke } from '@tauri-apps/api/core';
import AlertTriangle from 'lucide-solid/icons/triangle-alert';
import ChevronDown from 'lucide-solid/icons/chevron-down';
import ChevronRight from 'lucide-solid/icons/chevron-right';
import FileCode from 'lucide-solid/icons/file-code';
import Lock from 'lucide-solid/icons/lock';
import ShieldAlert from 'lucide-solid/icons/shield-alert';

export type ExtensionPermission = 'fs_read' | 'fs_write' | 'network' | 'commands';

export interface ExtensionManifest {
  id: string;
  name: string;
  version: string;
  entry_wasm: string;
  permissions: ExtensionPermission[];
  description: string;
}

export interface PermissionAuditEvent {
  timestamp: string;
  extension_id: string;
  permission: ExtensionPermission;
  action: 'grant' | 'revoke' | 'check_allow' | 'check_deny' | string;
  allowed: boolean;
  reason: string;
}

export interface InstalledExtension {
  manifest: ExtensionManifest;
  granted_permissions: Record<ExtensionPermission, boolean>;
  audit_trail: PermissionAuditEvent[];
  enabled: boolean;
}

export interface ExtensionsPermissionsPanelProps {
  extensions?: InstalledExtension[];
  onTogglePermission?: (
    extensionId: string,
    permission: ExtensionPermission,
    granted: boolean
  ) => void | Promise<void>;
}

const PERMISSION_META: ReadonlyArray<{
  key: ExtensionPermission;
  label: string;
  description: string;
  highRisk: boolean;
}> = [
  {
    key: 'fs_read',
    label: 'fs_read',
    description: 'Read workspace files inside sandbox scope',
    highRisk: false,
  },
  {
    key: 'fs_write',
    label: 'fs_write',
    description: 'Modify or create files on disk',
    highRisk: true,
  },
  {
    key: 'network',
    label: 'network',
    description: 'Perform outbound network requests',
    highRisk: true,
  },
  {
    key: 'commands',
    label: 'commands',
    description: 'Invoke registered IDE commands',
    highRisk: false,
  },
];

function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const win = window as unknown as Record<string, unknown>;
  return Boolean(win.__TAURI_INTERNALS__ || win.__TAURI__);
}

export const ExtensionsPermissionsPanel: Component<ExtensionsPermissionsPanelProps> = (props) => {
  const [loadedExtensions, setLoadedExtensions] = createSignal<InstalledExtension[]>([]);
  const [expandedAudit, setExpandedAudit] = createSignal<Record<string, boolean>>({});
  const [errorMessage, setErrorMessage] = createSignal<string | null>(null);

  createEffect(() => {
    if (props.extensions !== undefined) return;
    if (!isTauriRuntime()) return;
    void invoke<InstalledExtension[]>('ext_list_extensions')
      .then((list) => {
        setLoadedExtensions(list);
        setErrorMessage(null);
      })
      .catch((err) => {
        setErrorMessage(err instanceof Error ? err.message : String(err));
      });
  });

  const extensions = createMemo<InstalledExtension[]>(
    () => props.extensions ?? loadedExtensions()
  );

  const toggleAudit = (extensionId: string) => {
    setExpandedAudit((prev) => ({ ...prev, [extensionId]: !prev[extensionId] }));
  };

  const handleToggle = async (
    ext: InstalledExtension,
    permission: ExtensionPermission,
    nextGranted: boolean
  ) => {
    setErrorMessage(null);
    if (props.onTogglePermission) {
      await props.onTogglePermission(ext.manifest.id, permission, nextGranted);
      return;
    }
    if (!isTauriRuntime()) return;
    try {
      const updated = await invoke<InstalledExtension>('ext_set_permission', {
        extensionId: ext.manifest.id,
        permission,
        granted: nextGranted,
      });
      setLoadedExtensions((prev) =>
        prev.map((item) => (item.manifest.id === updated.manifest.id ? updated : item))
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section
      class="extensions-sandbox-panel"
      data-testid="extensions-permissions-panel"
      aria-label="Extensions WASM Sandbox Permissions"
    >
      <div class="explorer-head-row">
        <span
          class="explorer-ws-name"
          style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}
        >
          <Lock size={13} />
          <span>Extensions Sandbox</span>
        </span>
        <span
          data-testid="extensions-count-badge"
          style={{
            'font-size': '11px',
            opacity: '0.8',
            padding: '1px 6px',
            'border-radius': '10px',
            border: '1px solid var(--border-color, rgba(255,255,255,0.14))',
          }}
        >
          {extensions().length}
        </span>
      </div>

      <Show when={errorMessage()}>
        {(msg) => (
          <div
            role="alert"
            data-testid="extensions-error-banner"
            style={{
              margin: '6px 8px',
              padding: '6px 8px',
              'font-size': '11px',
              'border-radius': '4px',
              border: '1px solid #ef4444',
              color: '#fca5a5',
              background: 'rgba(239,68,68,0.12)',
            }}
          >
            {msg()}
          </div>
        )}
      </Show>

      <div class="explorer-tree-scroll">
        <Show
          when={extensions().length > 0}
          fallback={
            <div class="explorer-empty" data-testid="extensions-empty-state">
              No WASM extensions (.nvpkg) registered in this workspace.
            </div>
          }
        >
          <For each={extensions()}>
            {(ext) => {
              const declaredSet = () => new Set(ext.manifest.permissions);
              const deniedCount = () => ext.audit_trail.filter((e) => !e.allowed).length;
              const highRiskGranted = () =>
                Boolean(ext.granted_permissions.fs_write || ext.granted_permissions.network);
              const isAuditOpen = () => Boolean(expandedAudit()[ext.manifest.id]);

              return (
                <article
                  data-testid={`ext-card-${ext.manifest.id}`}
                  style={{
                    margin: '8px',
                    padding: '8px',
                    'border-radius': '6px',
                    border: highRiskGranted()
                      ? '1px solid rgba(245, 158, 11, 0.55)'
                      : '1px solid var(--border-color, rgba(255,255,255,0.12))',
                    background: 'var(--bg-elevated, rgba(255,255,255,0.03))',
                    display: 'flex',
                    'flex-direction': 'column',
                    gap: '6px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      gap: '6px',
                    }}
                  >
                    <div style={{ display: 'flex', 'align-items': 'center', gap: '6px', 'min-width': '0' }}>
                      <FileCode size={13} />
                      <strong style={{ 'font-size': '12px' }}>{ext.manifest.name}</strong>
                      <span style={{ 'font-size': '10px', opacity: '0.7' }}>
                        v{ext.manifest.version}
                      </span>
                    </div>
                    <span
                      data-testid={`ext-status-${ext.manifest.id}`}
                      style={{
                        'font-size': '10px',
                        padding: '1px 6px',
                        'border-radius': '999px',
                        color: ext.enabled ? '#6ee7b7' : '#fca5a5',
                        border: ext.enabled
                          ? '1px solid rgba(16,185,129,0.45)'
                          : '1px solid rgba(239,68,68,0.45)',
                      }}
                    >
                      {ext.enabled ? 'enabled' : 'disabled'}
                    </span>
                  </div>

                  <div style={{ 'font-size': '10px', opacity: '0.72', 'word-break': 'break-all' }}>
                    {ext.manifest.id} • {ext.manifest.entry_wasm}
                  </div>

                  <Show when={ext.manifest.description}>
                    <div style={{ 'font-size': '11px', opacity: '0.88' }}>
                      {ext.manifest.description}
                    </div>
                  </Show>

                  <Show when={highRiskGranted()}>
                    <div
                      role="note"
                      data-testid={`ext-high-risk-banner-${ext.manifest.id}`}
                      style={{
                        display: 'flex',
                        'align-items': 'center',
                        gap: '6px',
                        padding: '4px 6px',
                        'border-radius': '4px',
                        'font-size': '10px',
                        color: '#fde68a',
                        background: 'rgba(245, 158, 11, 0.14)',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                      }}
                    >
                      <ShieldAlert size={12} />
                      <span>Elevated access granted (fs_write or network enabled).</span>
                    </div>
                  </Show>

                  <div style={{ display: 'flex', 'flex-direction': 'column', gap: '4px' }}>
                    <For each={PERMISSION_META}>
                      {(perm) => {
                        const isDeclared = () => declaredSet().has(perm.key);
                        const isGranted = () => Boolean(ext.granted_permissions[perm.key]);

                        return (
                          <label
                            data-testid={`ext-perm-row-${ext.manifest.id}-${perm.key}`}
                            style={{
                              display: 'flex',
                              'align-items': 'center',
                              'justify-content': 'space-between',
                              gap: '6px',
                              padding: '3px 4px',
                              'border-radius': '4px',
                              'font-size': '11px',
                              opacity: isDeclared() ? '1' : '0.45',
                              cursor: isDeclared() ? 'pointer' : 'not-allowed',
                            }}
                            title={
                              isDeclared()
                                ? perm.description
                                : `${perm.label} is not declared in manifest`
                            }
                          >
                            <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '6px' }}>
                              <input
                                type="checkbox"
                                data-testid={`ext-toggle-${ext.manifest.id}-${perm.key}`}
                                checked={isGranted()}
                                disabled={!isDeclared()}
                                onChange={(e) =>
                                  void handleToggle(ext, perm.key, e.currentTarget.checked)
                                }
                              />
                              <span style={{ 'font-family': 'monospace' }}>{perm.label}</span>
                              <Show when={perm.highRisk}>
                                <span
                                  data-testid={`ext-warning-${ext.manifest.id}-${perm.key}`}
                                  style={{
                                    display: 'inline-flex',
                                    'align-items': 'center',
                                    gap: '3px',
                                    'font-size': '10px',
                                    padding: '0 4px',
                                    'border-radius': '4px',
                                    color: '#fcd34d',
                                    background: 'rgba(245, 158, 11, 0.16)',
                                    border: '1px solid rgba(245, 158, 11, 0.4)',
                                  }}
                                >
                                  <AlertTriangle size={10} />
                                  <span>{isGranted() ? 'high risk' : 'sensitive'}</span>
                                </span>
                              </Show>
                            </span>
                            <span style={{ 'font-size': '10px', opacity: '0.7' }}>
                              {!isDeclared() ? 'undeclared' : isGranted() ? 'allowed' : 'denied'}
                            </span>
                          </label>
                        );
                      }}
                    </For>
                  </div>

                  <button
                    type="button"
                    data-testid={`ext-audit-badge-${ext.manifest.id}`}
                    aria-expanded={isAuditOpen()}
                    onClick={() => toggleAudit(ext.manifest.id)}
                    style={{
                      display: 'inline-flex',
                      'align-items': 'center',
                      'justify-content': 'space-between',
                      gap: '6px',
                      width: '100%',
                      padding: '4px 6px',
                      'border-radius': '4px',
                      border: '1px solid var(--border-color, rgba(255,255,255,0.12))',
                      background: 'transparent',
                      color: 'inherit',
                      'font-size': '10px',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ display: 'inline-flex', 'align-items': 'center', gap: '4px' }}>
                      <Show when={isAuditOpen()} fallback={<ChevronRight size={11} />}>
                        <ChevronDown size={11} />
                      </Show>
                      <span>Audit trail: {ext.audit_trail.length}</span>
                    </span>
                    <Show when={deniedCount() > 0}>
                      <span
                        data-testid={`ext-audit-denied-${ext.manifest.id}`}
                        style={{ color: '#fca5a5' }}
                      >
                        {deniedCount()} denied
                      </span>
                    </Show>
                  </button>

                  <Show when={isAuditOpen()}>
                    <div
                      data-testid={`ext-audit-list-${ext.manifest.id}`}
                      style={{
                        display: 'flex',
                        'flex-direction': 'column',
                        gap: '3px',
                        padding: '4px 6px',
                        'border-radius': '4px',
                        background: 'rgba(0,0,0,0.2)',
                        'font-size': '10px',
                      }}
                    >
                      <Show
                        when={ext.audit_trail.length > 0}
                        fallback={<span style={{ opacity: '0.65' }}>No audit events recorded.</span>}
                      >
                        <For each={[...ext.audit_trail].reverse().slice(0, 10)}>
                          {(event) => (
                            <div
                              data-testid={`ext-audit-entry-${ext.manifest.id}`}
                              style={{
                                display: 'flex',
                                'flex-direction': 'column',
                                color: event.allowed ? '#a7f3d0' : '#fecaca',
                              }}
                            >
                              <span>
                                [{event.action}] {event.permission} —{' '}
                                {event.allowed ? 'allow' : 'deny'}
                              </span>
                              <span style={{ opacity: '0.78' }}>{event.reason}</span>
                            </div>
                          )}
                        </For>
                      </Show>
                    </div>
                  </Show>
                </article>
              );
            }}
          </For>
        </Show>
      </div>
    </section>
  );
};
