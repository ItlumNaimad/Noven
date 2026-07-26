import { type Component, createResource, onMount } from 'solid-js';
import { Doughnut } from 'solid-chartjs';
import { invoke } from '@tauri-apps/api/core';
import type { ColumnDistributionStat } from '../../types/chart';
import { Chart, ArcElement } from 'chart.js';

onMount(() => {
    Chart.register(ArcElement);
});

export const ProgressCircle: Component<{ projectId: string }> = (props) => {
  const [data] = createResource(
    () => props.projectId,
    async (id) => {
      const stats = await invoke<ColumnDistributionStat[]>('get_column_distribution', { projectId: id });
      return stats;
    }
  );

  const chartData = () => {
    const stats = data() || [];
    // Użyjmy domyślnych kolorów
    const colors = ['#64748b', '#3b82f6', '#f59e0b', '#8b5cf6', '#22c55e'];
    
    return {
      labels: stats.map(s => s.column_name),
      datasets: [
        {
          data: stats.map(s => s.count),
          backgroundColor: colors.slice(0, stats.length),
          borderWidth: 0,
        }
      ]
    };
  };

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'right' as const }
    }
  };

  return (
    <div style="height: 100%; width: 100%;">
      {data.loading ? <div>Ładowanie...</div> : <Doughnut data={chartData()} options={chartOptions} width={400} height={250} />}
    </div>
  );
};
