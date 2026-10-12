import { type Component, createResource, Show } from 'solid-js';
import { Doughnut } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { ColumnDistributionStat } from '../../types/chart';
import { Chart, ArcElement, Tooltip, Legend } from 'chart.js';

Chart.register(ArcElement, Tooltip, Legend);

export const ProgressCircle: Component<{ projectId: string }> = (props) => {
  const [data] = createResource(
    () => props.projectId,
    async (id) => {
      try {
        if (!id) return [];
        const stats = await invoke<ColumnDistributionStat[]>('get_column_distribution', { projectId: id });
        return stats || [];
      } catch (err) {
        console.error('Failed to load column distribution:', err);
        return [];
      }
    }
  );

  const chartData = () => {
    const stats = data() || [];
    const colors = ['#475569', '#38bdf8', '#fbbf24', '#818cf8', '#34d399', '#f43f5e', '#a855f7'];
    
    return {
      labels: stats.map(s => s.column_name),
      datasets: [
        {
          data: stats.map(s => s.count),
          backgroundColor: colors.slice(0, stats.length),
          borderColor: '#101017',
          borderWidth: 2,
        }
      ]
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: '68%',
    plugins: {
      legend: {
        position: 'right' as const,
        labels: {
          color: '#94a3b8',
          boxWidth: 12,
          padding: 12,
          font: { size: 12 }
        }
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
              Brak zadań w kolumnach.
            </div>
          }
        >
          <Doughnut data={chartData()} options={chartOptions} width={400} height={250} />
        </Show>
      </Show>
    </div>
  );
};
