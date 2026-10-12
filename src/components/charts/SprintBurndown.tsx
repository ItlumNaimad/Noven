import { type Component, createResource, Show } from 'solid-js';
import { Line } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { BurndownPoint } from '../../types/chart';
import {
  Chart,
  Title,
  Tooltip,
  Legend,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Filler,
} from 'chart.js';

Chart.register(Title, Tooltip, Legend, CategoryScale, LinearScale, PointElement, LineElement, Filler);

export const SprintBurndown: Component<{ projectId: string; sprintId?: string }> = (props) => {
  const [data] = createResource(
    () => ({ projectId: props.projectId, sprintId: props.sprintId }),
    async ({ projectId, sprintId }) => {
      try {
        const points = await invoke<BurndownPoint[]>('get_burndown_data', {
          projectId,
          sprintId: sprintId || null,
        });
        return points;
      } catch (err) {
        console.error('Failed to get burndown data:', err);
        return [];
      }
    }
  );

  const chartData = () => {
    const points = data() || [];
    const labels = points.map((p, idx) => {
      const parts = p.date.split('-');
      const shortDate = parts.length === 3 ? `${parts[1]}/${parts[2]}` : p.date;
      return `D${idx + 1} (${shortDate})`;
    });

    return {
      labels,
      datasets: [
        {
          label: 'Linia idealna (Ideal)',
          data: points.map((p) => p.ideal),
          borderColor: 'rgba(148, 163, 184, 0.45)',
          borderDash: [5, 5],
          borderWidth: 1.5,
          pointRadius: 0,
          fill: false,
          tension: 0,
        },
        {
          label: 'Pozostałe zadania (Remaining)',
          data: points.map((p) => p.remaining),
          borderColor: '#38bdf8',
          backgroundColor: 'rgba(56, 189, 248, 0.12)',
          borderWidth: 2.5,
          pointRadius: 4,
          pointBackgroundColor: '#38bdf8',
          pointBorderColor: '#0b0b0e',
          pointBorderWidth: 2,
          pointHoverRadius: 6,
          fill: true,
          tension: 0.2,
        },
      ],
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: true,
        position: 'top' as const,
        labels: {
          color: '#9ca3af',
          font: { size: 12 },
          boxWidth: 14,
        },
      },
      tooltip: {
        mode: 'index' as const,
        intersect: false,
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
          maxRotation: 45,
          minRotation: 0,
        },
        grid: {
          color: 'rgba(255, 255, 255, 0.04)',
        },
      },
    },
  };

  return (
    <div style="height: 100%; width: 100%; display: flex; flex-direction: column; justify-content: center; align-items: center;">
      <Show when={!data.loading} fallback={<div class="chart-loading">Obliczanie Burndown Chart...</div>}>
        <Show
          when={(data() || []).length > 0}
          fallback={
            <div style="color: var(--text-muted); font-size: 14px; text-align: center; padding: 24px;">
              Brak aktywnego sprintu lub danych do wykresu burndown.
            </div>
          }
        >
          <div style="height: 100%; width: 100%; min-height: 250px;">
            <Line data={chartData()} options={chartOptions} width={400} height={250} />
          </div>
        </Show>
      </Show>
    </div>
  );
};
