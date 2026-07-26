import { type Component, createResource, onMount } from 'solid-js';
import { Bar } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { DailyCompletedStat } from '../../types/chart';
import { Chart, Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, BarElement } from 'chart.js';

onMount(() => {
    Chart.register(Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, BarElement);
});

export const BarChart: Component<{ projectId: string, days?: number }> = (props) => {
  const [data] = createResource(
    () => props.projectId,
    async (id) => {
      const stats = await invoke<DailyCompletedStat[]>('get_daily_completed', { projectId: id, days: props.days || 14 });
      return stats;
    }
  );

  const chartData = () => {
    const stats = data() || [];
    return {
      labels: stats.map(s => s.date),
      datasets: [
        {
          label: 'Ukończone zadania',
          data: stats.map(s => s.completed),
          backgroundColor: '#6366f1',
          borderRadius: 4,
        }
      ]
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false }
    },
    scales: {
      y: { beginAtZero: true, ticks: { precision: 0 } }
    }
  };

  return (
    <div style="height: 100%; width: 100%;">
      {data.loading ? <div>Ładowanie...</div> : <Bar data={chartData()} options={chartOptions} width={400} height={250} />}
    </div>
  );
};
