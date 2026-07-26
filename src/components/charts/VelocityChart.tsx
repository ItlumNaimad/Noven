import { type Component, createResource, onMount } from 'solid-js';
import { Line } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { SprintVelocityStat } from '../../types/chart';
import { Chart, Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, PointElement, LineElement } from 'chart.js';

onMount(() => {
    Chart.register(Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, PointElement, LineElement);
});

export const VelocityChart: Component<{ projectId: string, limit?: number }> = (props) => {
  const [data] = createResource(
    () => props.projectId,
    async (id) => {
      const stats = await invoke<SprintVelocityStat[]>('get_velocity_data', { projectId: id, limit: props.limit || 5 });
      return stats;
    }
  );

  const chartData = () => {
    const stats = data() || [];
    return {
      labels: stats.map(s => s.sprint_name),
      datasets: [
        {
          label: 'Prędkość (Velocity)',
          data: stats.map(s => s.velocity),
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.2)',
          fill: true,
          tension: 0.3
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
      y: { beginAtZero: true }
    }
  };

  return (
    <div style="height: 100%; width: 100%;">
      {data.loading ? <div>Ładowanie...</div> : <Line data={chartData()} options={chartOptions} width={400} height={250} />}
    </div>
  );
};
