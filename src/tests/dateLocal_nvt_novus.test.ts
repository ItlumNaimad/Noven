import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  formatLocalDateISO,
  parseLocalDate,
  startOfLocalToday,
  isDateOverdue,
  diffLocalDaysFromToday,
} from '../utils/dateLocal';
import {
  normalizeMarkdownForNvt,
  shouldParseAsNvt,
  sanitizeExtractedTaskTitle,
} from '../utils/nvtHelpers';

const mockInvoke = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: mockInvoke,
}));

import {
  novusMessages,
  novusConversations,
  activeConversationId,
  addNovusMessage,
  clearNovusChat,
  loadNovusConversations,
  selectNovusConversation,
  startNewNovusThread,
  renameNovusThread,
  deleteNovusThread,
} from '../stores/novusChatStore';

describe('dateLocal helpers', () => {
  it('formats local dates without UTC day shift', () => {
    const lateNight = new Date(2026, 10, 5, 23, 55, 0);
    const earlyMorning = new Date(2026, 0, 1, 0, 5, 0);
    expect(formatLocalDateISO(lateNight)).toBe('2026-11-05');
    expect(formatLocalDateISO(earlyMorning)).toBe('2026-01-01');
  });

  it('parses YYYY-MM-DD strictly at local midnight and rejects invalid calendar dates', () => {
    const parsed = parseLocalDate('2026-11-05');
    expect(parsed).not.toBeNull();
    expect(parsed!.getFullYear()).toBe(2026);
    expect(parsed!.getMonth()).toBe(10);
    expect(parsed!.getDate()).toBe(5);
    expect(parsed!.getHours()).toBe(0);

    expect(parseLocalDate('2026-02-30')).toBeNull();
    expect(parseLocalDate('')).toBeNull();
    expect(parseLocalDate(null)).toBeNull();
  });

  it('evaluates isDateOverdue accurately against local today and completion state', () => {
    const now = new Date(2026, 10, 12, 18, 30, 0);
    expect(startOfLocalToday(now).getHours()).toBe(0);

    expect(isDateOverdue('2026-11-11', false, now)).toBe(true);
    expect(isDateOverdue('2026-11-11', true, now)).toBe(false);
    expect(isDateOverdue('2026-11-12', false, now)).toBe(false);
    expect(isDateOverdue('2026-11-13', false, now)).toBe(false);
  });

  it('calculates diffLocalDaysFromToday across negative, zero, and positive offsets', () => {
    const now = new Date(2026, 10, 12, 23, 45, 0);
    expect(diffLocalDaysFromToday('2026-11-10', now)).toBe(-2);
    expect(diffLocalDaysFromToday('2026-11-12', now)).toBe(0);
    expect(diffLocalDaysFromToday('2026-11-15', now)).toBe(3);
    expect(diffLocalDaysFromToday('invalid', now)).toBeNull();
  });
});

describe('nvtHelpers', () => {
  it('converts markdown bold outside code blocks and inline code while preserving code literals', () => {
    const input = [
      'To jest **ważna zmiana** w projekcie.',
      'Nie zmieniaj `**inline_code**` ani:',
      '```ts',
      'const x = "**nie_ruszaj**";',
      '```',
      'A tutaj **drugi akcent**.',
    ].join('\n');

    const normalized = normalizeMarkdownForNvt(input);
    expect(normalized).toContain('*{ważna zmiana}');
    expect(normalized).toContain('`**inline_code**`');
    expect(normalized).toContain('const x = "**nie_ruszaj**";');
    expect(normalized).toContain('*{drugi akcent}');
  });

  it('detects NovumText and Markdown structures for conditional rich rendering', () => {
    expect(shouldParseAsNvt('Zwykły krótki tekst bez znaczników.')).toBe(false);
    expect(shouldParseAsNvt('Sprawdź @task{912a}')).toBe(true);
    expect(shouldParseAsNvt('Spotkanie @event{ev12} oraz calendar{days=7}')).toBe(true);
    expect(shouldParseAsNvt('# Nagłówek sekcji')).toBe(true);
    expect(shouldParseAsNvt('+[ ] Zrób testy jednostkowe')).toBe(true);
    expect(shouldParseAsNvt('Tekst *{pogrubiony}')).toBe(true);
  });

  it('sanitizes checkbox prefixes and @task{} annotations without stripping normal words', () => {
    expect(sanitizeExtractedTaskTitle('+[ ] Zaimplementować endpoint API @task{912a}')).toBe(
      'Zaimplementować endpoint API'
    );
    expect(sanitizeExtractedTaskTitle('+[] Napisać dokumentację Open Beta')).toBe(
      'Napisać dokumentację Open Beta'
    );
    expect(sanitizeExtractedTaskTitle('- [x] Zamknąć sprint')).toBe('Zamknąć sprint');
    expect(sanitizeExtractedTaskTitle('1. Dodać testy E2E')).toBe('Dodać testy E2E');
  });
});

describe('novusChatStore persistence & state helpers', () => {
  beforeEach(() => {
    mockInvoke.mockReset();
    clearNovusChat();
    startNewNovusThread();
  });

  it('adds messages and clears chat cleanly', () => {
    addNovusMessage({
      id: 'm-1',
      role: 'user',
      content: 'Pokaż ryzyka w sprincie',
      spectrum_mode: 'balanced',
      timestamp: '2026-11-12T00:00:00Z',
    });
    expect(novusMessages()).toHaveLength(1);

    clearNovusChat();
    expect(novusMessages()).toHaveLength(0);
  });

  it('loads, selects, renames, and deletes persisted conversations via invoke', async () => {
    const convA = {
      id: 'conv-a',
      project_id: 'proj-1',
      title: 'Analiza Sprintu 5',
      spectrum_mode: 'balanced',
      message_count: 2,
      created_at: '2026-11-12T00:00:00Z',
      updated_at: '2026-11-12T00:05:00Z',
    };
    mockInvoke.mockResolvedValueOnce([convA]);

    const loaded = await loadNovusConversations('proj-1', false);
    expect(mockInvoke).toHaveBeenCalledWith('novus_list_conversations', {
      projectId: 'proj-1',
      includeGlobal: false,
    });
    expect(loaded).toHaveLength(1);
    expect(novusConversations()[0].title).toBe('Analiza Sprintu 5');

    mockInvoke.mockResolvedValueOnce([
      {
        id: 'msg-1',
        conversation_id: 'conv-a',
        role: 'assistant',
        content: 'Rekomendacja: zamknij zaległe zadania.',
        problems_json: JSON.stringify(['Termin: dziś']),
        related_notes_json: JSON.stringify([{ id: 'n1', title: 'Spec', score: 0.9, project_name: 'Noven' }]),
        related_tasks_json: JSON.stringify([]),
        suggested_tasks_json: JSON.stringify([{ title: 'Domknij wydanie', priority: 'high' }]),
        spectrum_mode: 'balanced',
        model_name: 'qwen2.5:7b',
        created_at: '2026-11-12T00:05:00Z',
      },
    ]);

    const msgs = await selectNovusConversation('conv-a');
    expect(activeConversationId()).toBe('conv-a');
    expect(msgs).toHaveLength(1);
    expect(msgs[0].problems).toEqual(['Termin: dziś']);
    expect(msgs[0].nuts?.[0].title).toBe('Spec');
    expect(msgs[0].suggested_tasks?.[0].title).toBe('Domknij wydanie');
    expect(msgs[0].model_used).toBe('qwen2.5:7b');

    mockInvoke.mockResolvedValueOnce(undefined);
    await renameNovusThread('conv-a', 'Nowy Tytuł Analizy');
    expect(mockInvoke).toHaveBeenCalledWith('novus_rename_conversation', {
      conversationId: 'conv-a',
      title: 'Nowy Tytuł Analizy',
    });
    expect(novusConversations()[0].title).toBe('Nowy Tytuł Analizy');

    mockInvoke.mockResolvedValueOnce(undefined);
    await deleteNovusThread('conv-a');
    expect(mockInvoke).toHaveBeenCalledWith('novus_delete_conversation', {
      conversationId: 'conv-a',
    });
    expect(novusConversations()).toHaveLength(0);
    expect(activeConversationId()).toBeNull();
    expect(novusMessages()).toHaveLength(0);
  });
});
