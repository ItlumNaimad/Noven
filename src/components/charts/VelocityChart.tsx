import { type Component, createResource, Show } from 'solid-js';
import { Line } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { SprintVelocityStat } from '../../types/chart';
import { Chart, Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, PointElement, LineElement } from 'chart.js';

Chart.register(Title, Tooltip, Legend, Colors, CategoryScale, LinearScale, PointElement, LineElement);

export const VelocityChart: Component<{ projectId: string, limit?: number }> = (props) => {
  const [data] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        if (!id) return [];
        const stats = await invoke<SprintVelocityStat[]>('get_velocity_data', { projectId: id, limit: props.limit || 5 });
        return stats || [];
      } catch (err) {
        console.error('Failed to get velocity data:', err);
        return [];
      }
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
          borderColor: '#818cf8',
          backgroundColor: 'rgba(99, 102, 241, 0.15)',
          borderWidth: 2.5,
          pointRadius: 4,
          pointBackgroundColor: '#818cf8',
          pointBorderColor: '#0b0b0e',
          pointBorderWidth: 2,
          pointHoverRadius: 6,
          fill: true,
          tension: 0.25,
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
      y: {
        beginAtZero: true,
        ticks: { color: '#94a3b8', precision: 0 },
        grid: { color: 'rgba(255, 255, 255, 0.05)' }
      },
      x: {
        ticks: { color: '#94a3b8' },
        grid: { color: 'rgba(255, 255, 255, 0.03)' }
      }
    }
  };

  return (
    <div style="height: 100%; width: 100%; display: flex; align-items: center; justify-content: center;">
      <Show when={!data.loading} fallback={<div>Ładowanie...</div>}>
        <Show
          when={(data() || []).length > 0}
          fallback={
            <div style="color: var(--text-muted); font-size: 14px; text-align: center; padding: 24px;">
              Brak danych prędkości (ukończonych sprintów).
            </div>
          }
        >
          <Line data={chartData()} options={chartOptions} width={400} height={250} />
        </Show>
      </Show>
    </div>
  );
};
