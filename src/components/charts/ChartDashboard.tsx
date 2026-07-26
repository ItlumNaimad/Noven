import { type Component } from 'solid-js';
import { BarChart } from './BarChart';
import { ProgressCircle } from './ProgressCircle';
import { VelocityChart } from './VelocityChart';
import '../../styles/charts.css';

export const ChartDashboard: Component<{ projectId: string }> = (props) => {
  return (
    <div class="charts-dashboard">
       <div class="chart-card">
         <div class="chart-header">
           <h3 class="chart-title">Ukończone Zadania (Ost. 14 dni)</h3>
         </div>
         <div class="chart-container">
            <BarChart projectId={props.projectId} days={14} />
         </div>
       </div>
       <div class="chart-card">
         <div class="chart-header">
           <h3 class="chart-title">Rozkład Zadań w Kolumnach</h3>
         </div>
         <div class="chart-container">
            <ProgressCircle projectId={props.projectId} />
         </div>
       </div>
       <div class="chart-card">
         <div class="chart-header">
           <h3 class="chart-title">Prędkość Zespołu (Velocity)</h3>
         </div>
         <div class="chart-container">
            <VelocityChart projectId={props.projectId} />
         </div>
       </div>
    </div>
  );
};
