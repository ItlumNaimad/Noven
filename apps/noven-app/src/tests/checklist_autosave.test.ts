import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  createChecklistAutosaveController,
  type ChecklistAutosaveStatus,
} from '../utils/checklistAutosave';

describe('createChecklistAutosaveController', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('coalesces rapid schedule calls and saves only the latest value after 500ms default delay', async () => {
    const onSave = vi.fn(async (_val: string) => {});
    const statuses: ChecklistAutosaveStatus[] = [];
    const controller = createChecklistAutosaveController({
      onSave,
      onStatusChange: (s) => statuses.push(s),
    });

    expect(controller.getStatus()).toBe('idle');

    controller.schedule('- [x] One');
    await vi.advanceTimersByTimeAsync(200);
    controller.schedule('- [x] One\n- [x] Two');
    await vi.advanceTimersByTimeAsync(350);
    expect(onSave).not.toHaveBeenCalled();
    expect(controller.hasPending()).toBe(true);

    controller.schedule('- [x] One\n- [x] Two\n- [x] Three');
    await vi.advanceTimersByTimeAsync(499);
    expect(onSave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('- [x] One\n- [x] Two\n- [x] Three');
    expect(controller.getStatus()).toBe('saved');
    expect(controller.hasPending()).toBe(false);
    expect(statuses).toEqual(['pending', 'pending', 'pending', 'saving', 'saved']);
  });

  it('resets saved status back to idle after savedResetMs when configured', async () => {
    const onSave = vi.fn(async () => {});
    const controller = createChecklistAutosaveController({
      delayMs: 500,
      savedResetMs: 1500,
      onSave,
    });

    controller.schedule('updated');
    await vi.advanceTimersByTimeAsync(500);
    expect(controller.getStatus()).toBe('saved');

    await vi.advanceTimersByTimeAsync(1499);
    expect(controller.getStatus()).toBe('saved');

    await vi.advanceTimersByTimeAsync(1);
    expect(controller.getStatus()).toBe('idle');
  });

  it('flush persists pending changes immediately and is a no-op when nothing is pending', async () => {
    const onSave = vi.fn(async (_val: string) => {});
    const controller = createChecklistAutosaveController({ delayMs: 500, onSave });

    await controller.flush();
    expect(onSave).not.toHaveBeenCalled();

    controller.schedule('- [x] Flush me');
    expect(controller.hasPending()).toBe(true);

    await controller.flush();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledWith('- [x] Flush me');
    expect(controller.getStatus()).toBe('saved');
    expect(controller.hasPending()).toBe(false);

    // Timer was cleared by flush so advancing time does not double-save
    await vi.advanceTimersByTimeAsync(1000);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('cancel clears pending timer without calling onSave and resets status to idle', async () => {
    const onSave = vi.fn(async () => {});
    const statuses: ChecklistAutosaveStatus[] = [];
    const controller = createChecklistAutosaveController({
      delayMs: 500,
      onSave,
      onStatusChange: (s) => statuses.push(s),
    });

    controller.schedule('- [x] Discard me');
    expect(controller.getStatus()).toBe('pending');

    controller.cancel();
    expect(controller.getStatus()).toBe('idle');
    expect(controller.hasPending()).toBe(false);

    await vi.advanceTimersByTimeAsync(1000);
    expect(onSave).not.toHaveBeenCalled();
    expect(statuses).toEqual(['pending', 'idle']);
  });

  it('ignores stale completion from an older overlapping save', async () => {
    let resolveFirst!: () => void;
    let resolveSecond!: () => void;
    const onSave = vi
      .fn<(val: string) => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveFirst = resolve;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            resolveSecond = resolve;
          })
      );

    const statuses: ChecklistAutosaveStatus[] = [];
    const controller = createChecklistAutosaveController({
      delayMs: 500,
      onSave,
      onStatusChange: (s) => statuses.push(s),
    });

    controller.schedule('v1');
    const flush1 = controller.flush();
    expect(controller.getStatus()).toBe('saving');

    controller.schedule('v2');
    expect(controller.getStatus()).toBe('pending');

    // Stale v1 finishes while v2 is still pending -> must not flip status to 'saved'
    resolveFirst();
    await flush1;
    expect(controller.getStatus()).toBe('pending');

    const flush2 = controller.flush();
    expect(controller.getStatus()).toBe('saving');

    resolveSecond();
    await flush2;
    expect(controller.getStatus()).toBe('saved');
    expect(statuses).toEqual(['pending', 'saving', 'pending', 'saving', 'saved']);
  });

  it('suppresses status updates from an in-flight save after cancel()', async () => {
    let resolveSave!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        })
    );
    const statuses: ChecklistAutosaveStatus[] = [];
    const controller = createChecklistAutosaveController({
      delayMs: 500,
      onSave,
      onStatusChange: (s) => statuses.push(s),
    });

    controller.schedule('v1');
    const flushPromise = controller.flush();
    expect(controller.getStatus()).toBe('saving');

    controller.cancel();
    expect(controller.getStatus()).toBe('idle');

    resolveSave();
    await flushPromise;
    expect(controller.getStatus()).toBe('idle');
    expect(statuses).toEqual(['pending', 'saving', 'idle']);
  });

  it('transitions to error on save failure, reports error, and recovers on next schedule', async () => {
    const boom = new Error('SQLite busy');
    const onSave = vi
      .fn<(val: string) => Promise<void>>()
      .mockRejectedValueOnce(boom)
      .mockResolvedValueOnce(undefined);
    const statusEvents: Array<{ status: ChecklistAutosaveStatus; error?: unknown }> = [];

    const controller = createChecklistAutosaveController({
      delayMs: 500,
      onSave,
      onStatusChange: (status, error) => statusEvents.push({ status, error }),
    });

    controller.schedule('attempt-1');
    await vi.advanceTimersByTimeAsync(500);
    expect(controller.getStatus()).toBe('error');
    expect(statusEvents.at(-1)).toEqual({ status: 'error', error: boom });

    controller.schedule('attempt-2');
    await vi.advanceTimersByTimeAsync(500);
    expect(controller.getStatus()).toBe('saved');
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});
