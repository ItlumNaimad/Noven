import { type Component, Show } from 'solid-js';
import Lightbulb from 'lucide-solid/icons/lightbulb';
import Package from 'lucide-solid/icons/package';
import Settings from 'lucide-solid/icons/settings';
import X from 'lucide-solid/icons/x';
import type { LanguageAdvisory } from '../utils/languageAdvisor';

export interface LanguageSuggestionBannerProps {
  advisory: LanguageAdvisory;
  onSearchMarketplace: (query: string) => void;
  onOpenSettings?: () => void;
  onDismiss: () => void;
}

export const LanguageSuggestionBanner: Component<LanguageSuggestionBannerProps> = (
  props
) => {
  return (
    <div
      role="region"
      aria-label={`Sugestia narzędzi dla języka ${props.advisory.displayName}`}
      data-testid="language-suggestion-banner"
      title={props.advisory.installHint || undefined}
      style={{
        display: 'flex',
        'align-items': 'center',
        'justify-content': 'space-between',
        gap: '10px',
        padding: '5px 10px',
        'min-height': '32px',
        background: 'var(--bg-tertiary, #252532)',
        'border-bottom': '1px solid var(--border, #2a2a3a)',
        color: 'var(--text-primary, #e4e1e6)',
        'font-family': 'var(--font-ui, inherit)',
        'font-size': '12px',
        'flex-shrink': '0',
      }}
    >
      <div
        style={{
          display: 'flex',
          'align-items': 'center',
          gap: '8px',
          'min-width': '0',
          flex: '1',
          overflow: 'hidden',
        }}
        title={props.advisory.installHint || undefined}
      >
        <Lightbulb
          size={14}
          style={{
            color: 'var(--accent, #6366f1)',
            'flex-shrink': '0',
          }}
        />
        <span
          style={{
            'font-weight': '600',
            color: 'var(--text-primary, #e4e1e6)',
            'white-space': 'nowrap',
            'flex-shrink': '0',
          }}
        >
          {props.advisory.displayName}
        </span>
        <span
          style={{
            color: 'var(--border, #2a2a3a)',
            'flex-shrink': '0',
          }}
          aria-hidden="true"
        >
          |
        </span>
        <span
          style={{
            color: 'var(--text-secondary, #c7c4d7)',
            'white-space': 'nowrap',
            overflow: 'hidden',
            'text-overflow': 'ellipsis',
          }}
          title={props.advisory.installHint || undefined}
        >
          <span>Linter: </span>
          <strong style={{ color: 'var(--text-primary, #e4e1e6)', 'font-weight': '500' }}>
            {props.advisory.linter}
          </strong>
          <span style={{ color: 'var(--text-muted, #908fa0)', margin: '0 6px' }}>•</span>
          <span>Kompilator/LSP: </span>
          <strong style={{ color: 'var(--text-primary, #e4e1e6)', 'font-weight': '500' }}>
            {props.advisory.compilerOrLsp}
          </strong>
        </span>
      </div>

      <div
        style={{
          display: 'flex',
          'align-items': 'center',
          gap: '5px',
          'flex-shrink': '0',
        }}
      >
        <button
          type="button"
          data-testid="lang-banner-search-btn"
          onClick={() => props.onSearchMarketplace(props.advisory.marketplaceQuery)}
          title={`Szukaj w Marketplace: ${props.advisory.marketplaceQuery}`}
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            gap: '4px',
            padding: '3px 8px',
            'border-radius': '5px',
            'font-size': '11px',
            'font-weight': '500',
            border: '1px solid var(--accent, #6366f1)',
            background: 'var(--accent-subtle, rgba(99, 102, 241, 0.14))',
            color: 'var(--text-primary, #e4e1e6)',
            cursor: 'pointer',
            'white-space': 'nowrap',
          }}
        >
          <Package size={12} />
          <span>Szukaj pakietu</span>
        </button>

        <Show when={props.onOpenSettings}>
          <button
            type="button"
            data-testid="lang-banner-settings-btn"
            onClick={() => props.onOpenSettings?.()}
            title="Otwórz ustawienia"
            style={{
              display: 'inline-flex',
              'align-items': 'center',
              gap: '4px',
              padding: '3px 8px',
              'border-radius': '5px',
              'font-size': '11px',
              'font-weight': '500',
              border: '1px solid var(--border, #2a2a3a)',
              background: 'var(--bg-secondary, #1f1f22)',
              color: 'var(--text-secondary, #c7c4d7)',
              cursor: 'pointer',
              'white-space': 'nowrap',
            }}
          >
            <Settings size={12} />
            <span>Ustawienia</span>
          </button>
        </Show>

        <button
          type="button"
          data-testid="lang-banner-dismiss-btn"
          onClick={() => props.onDismiss()}
          title="Ukryj sugestię"
          aria-label="Ukryj sugestię języka"
          style={{
            display: 'inline-flex',
            'align-items': 'center',
            'justify-content': 'center',
            width: '22px',
            height: '22px',
            'border-radius': '5px',
            border: '1px solid transparent',
            background: 'transparent',
            color: 'var(--text-muted, #908fa0)',
            cursor: 'pointer',
          }}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
};
