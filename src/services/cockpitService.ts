import { invoke } from '@tauri-apps/api/core';
import type { CalendarEvent, DailyCockpitData, DaySchedule } from '../types/cockpit';
import type { Task } from '../types/kanban';
import { formatLocalDateISO } from '../utils/dateLocal';

export const cockpitService = {
  async getCockpitData(): Promise<DailyCockpitData> {
    return await invoke<DailyCockpitData>('get_daily_cockpit_data');
  },

  async getWeekSchedule(weekStart?: string, projectId?: string): Promise<DaySchedule[]> {
    return await invoke<DaySchedule[]>('get_week_schedule', {
      weekStart: weekStart || null,
      projectId: projectId || null,
    });
  },

  async getCalendarEvent(query: string): Promise<CalendarEvent | null> {
    return await invoke<CalendarEvent | null>('get_calendar_event', { query });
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
      short_id: event.short_id ?? null,
      project_id: event.project_id || null,
      title: event.title || 'Nowe wydarzenie',
      description: event.description || '',
      event_date: event.event_date || formatLocalDateISO(),
      end_date: event.end_date || null,
      event_type: event.event_type || 'event',
      color: event.color || '#6366f1',
      all_day: event.all_day ?? true,
      location: event.location || '',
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
