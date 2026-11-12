import { type Component, createResource } from 'solid-js';
import { Bar } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { DailyCompletedStat } from '../../types/chart';
import { Chart, Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, BarElement } from 'chart.js';

Chart.register(Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, BarElement);

export const BarChart: Component<{ projectId: string; days?: number; groupSlug?: string }> = (props) => {
  const [data] = createResource(
    () => ({
      id: props.projectId,
      days: props.days || 14,
      groupSlug: props.groupSlug,
    }),
    async ({ id, days, groupSlug }) => {
      try {
        const stats = await invoke<DailyCompletedStat[]>('get_daily_completed', {
          projectId: id,
          days,
          groupSlug: groupSlug || null,
        });
        return stats;
      } catch (err) {
        console.error('Failed to get daily completed stats:', err);
        return [];
      }
    }
  );

  const chartData = () => {
    const stats = data() || [];
    return {
      labels: stats.map((s) => s.date),
      datasets: [
        {
          label: 'Ukończone zadania',
          data: stats.map((s) => s.completed),
          backgroundColor: 'rgba(99, 102, 241, 0.85)',
          hoverBackgroundColor: '#818cf8',
          borderRadius: 6,
          borderSkipped: false,
        },
      ],
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (context: any) => `Ukończone: ${context.parsed.y} zadań`,
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          precision: 0,
          color: '#9ca3af',
        },
        grid: {
          color: 'rgba(255, 255, 255, 0.06)',
        },
      },
      x: {
        ticks: {
          color: '#9ca3af',
        },
        grid: {
          color: 'rgba(255, 255, 255, 0.04)',
        },
      },
    },
  };

  return (
    <div style="height: 100%; width: 100%;">
      {data.loading ? (
        <div class="chart-loading">Ładowanie statystyk...</div>
      ) : (data() || []).length === 0 ? (
        <div class="chart-empty">
          <p>Brak ukończonych zadań w wybranym okresie</p>
          <span>Oznacz atomy jako wykonane, aby zobaczyć dzienną dynamikę.</span>
        </div>
      ) : (
        <Bar data={chartData()} options={chartOptions} width={400} height={250} />
      )}
    </div>
  );
};
