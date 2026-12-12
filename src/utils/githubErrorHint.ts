export interface ProjectsV2WarningInfo {
  isScopeError: boolean;
  title: string;
  actionSummary: string;
  cliCommand?: string;
}

/**
 * Zamienia surowe (często wielokrotnie powtórzone) błędy GitHub GraphQL / uprawnień
 * na zwięzły komunikat z konkretną instrukcją działania dla użytkownika.
 */
export function formatProjectsV2Warning(
  rawError: string | null | undefined,
  authMethod?: string | null
): ProjectsV2WarningInfo | null {
  const trimmed = rawError?.trim();
  if (!trimmed) return null;

  const lower = trimmed.toLowerCase();
  const isScopeError =
    lower.includes('read:project') ||
    lower.includes('required scopes') ||
    lower.includes('resource not accessible') ||
    lower.includes('brak uprawnienia') ||
    lower.includes("scope 'project'") ||
    lower.includes('scope „project”') ||
    (lower.includes('scope') && lower.includes('project'));

  if (isScopeError) {
    if (authMethod === 'cli') {
      return {
        isScopeError: true,
        title: 'Brak dostępu do Projects v2 (Issues działają normalnie)',
        actionSummary:
          'Odśwież uprawnienia GitHub CLI w terminalu i kliknij „Odśwież listy”, albo wklej własny Token PAT:',
        cliCommand: 'gh auth refresh -s project',
      };
    }

    return {
      isScopeError: true,
      title: 'Brak dostępu do Projects v2 (Issues działają normalnie)',
      actionSummary:
        'Twój Token PAT nie ma uprawnienia „project” (Classic) ani „Account → Projects: Read & write” (Fine-grained). Zmień token, aby wybierać tablice:',
    };
  }

  let clean = trimmed
    .replace(/^(GitHub GraphQL(?: błąd)?:\s*)+/i, '')
    .replace(/^(Błąd połączenia GraphQL GitHub:\s*)+/i, '')
    .trim();

  if (clean.length > 160) {
    clean = `${clean.slice(0, 157).trimEnd()}...`;
  }

  return {
    isScopeError: false,
    title: 'Nie udało się pobrać tablic Projects v2',
    actionSummary: clean || 'Sprawdź połączenie z GitHub i spróbuj ponownie.',
  };
}
