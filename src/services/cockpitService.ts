import { invoke } from '@tauri-apps/api/core';
import type { CalendarEvent, DailyCockpitData } from '../types/cockpit';
import type { Task } from '../types/kanban';

export const cockpitService = {
  async getCockpitData(): Promise<DailyCockpitData> {
    return await invoke<DailyCockpitData>('get_daily_cockpit_data');
  },

  async scheduleTask(taskId: string, scheduledDate: string | null): Promise<Task> {
    return await invoke<Task>('schedule_task', {
      taskId,
      scheduledDate,
    });
  },

  async setProjectTargetDate(projectId: string, targetDate: string | null): Promise<void> {
    return await invoke<void>('set_project_target_date', {
      projectId,
      targetDate,
    });
  },

  async listCalendarEvents(startDate?: string, endDate?: string, projectId?: string): Promise<CalendarEvent[]> {
    return await invoke<CalendarEvent[]>('list_calendar_events', {
      startDate: startDate || null,
      endDate: endDate || null,
      projectId: projectId || null,
    });
  },

  async createCalendarEvent(event: Partial<CalendarEvent>): Promise<CalendarEvent> {
    const payload: CalendarEvent = {
      id: event.id || '',
      project_id: event.project_id || null,
      title: event.title || 'Nowe wydarzenie',
      description: event.description || '',
      event_date: event.event_date || new Date().toISOString().split('T')[0],
      end_date: event.end_date || null,
      event_type: event.event_type || 'event',
      color: event.color || '#6366f1',
      all_day: event.all_day ?? true,
    };
    return await invoke<CalendarEvent>('create_calendar_event', { event: payload });
  },

  async updateCalendarEvent(event: CalendarEvent): Promise<void> {
    return await invoke<void>('update_calendar_event', { event });
  },

  async deleteCalendarEvent(id: string): Promise<void> {
    return await invoke<void>('delete_calendar_event', { id });
  },

  async quickCompleteTask(taskId: string): Promise<Task> {
    return await invoke<Task>('quick_complete_task', { taskId });
  },

  async pickAndImportIcs(projectId?: string): Promise<number> {
    return await invoke<number>('pick_and_import_ics', {
      projectId: projectId || null,
    });
  },

  async importIcsContent(icsContent: string, projectId?: string): Promise<number> {
    return await invoke<number>('import_ics_content', {
      icsContent,
      projectId: projectId || null,
    });
  },
};
