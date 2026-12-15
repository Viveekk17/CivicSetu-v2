/**
 * charts.js — thin wrappers around Chart.js (loaded from the CDN as window.Chart)
 * so every chart in the app uses the same colours and fonts.
 *
 * Each function takes a <canvas>, draws the chart and returns the Chart object.
 * Call chart.destroy() before drawing a new chart on the same canvas.
 */
export const COLORS = {
  primary: '#14248a',
  secondary: '#998fc7',
  accent: '#d4c2fc',
  success: '#10b981',
  warning: '#f59e0b',
  danger: '#ef4444',
  info: '#0ea5e9',
  grid: 'rgba(20, 36, 138, 0.06)',
  text: '#8a8590',
};

function applyDefaults() {
  const { Chart } = window;
  Chart.defaults.font.family = "'Poppins', system-ui, sans-serif";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = COLORS.text;
  Chart.defaults.plugins.legend.display = false;
  Chart.defaults.plugins.tooltip.backgroundColor = '#28262c';
  Chart.defaults.plugins.tooltip.padding = 10;
  Chart.defaults.plugins.tooltip.cornerRadius = 8;
  Chart.defaults.maintainAspectRatio = false;
}

let ready = false;
function chart(canvas, config) {
  if (!ready) { applyDefaults(); ready = true; }
  return new window.Chart(canvas, config);
}

const axes = {
  x: { grid: { display: false } },
  y: { beginAtZero: true, grid: { color: COLORS.grid }, ticks: { precision: 0 } },
};

/** Line chart with a soft gradient fill under the line. */
export function lineChart(canvas, labels, data, label = 'Value') {
  const ctx = canvas.getContext('2d');
  const fill = ctx.createLinearGradient(0, 0, 0, canvas.clientHeight || 300);
  fill.addColorStop(0, 'rgba(20, 36, 138, 0.25)');
  fill.addColorStop(1, 'rgba(20, 36, 138, 0)');

  return chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label, data, fill: true, backgroundColor: fill,
        borderColor: COLORS.primary, borderWidth: 2.5, tension: 0.35,
        cubicInterpolationMode: 'monotone', // smooth, but never dips below the real values
        pointRadius: 3, pointBackgroundColor: '#fff', pointBorderColor: COLORS.primary, pointHoverRadius: 6,
      }],
    },
    options: { scales: axes, interaction: { mode: 'index', intersect: false } },
  });
}

/** Bar chart; pass several datasets as [{ label, data, color }]. */
export function barChart(canvas, labels, datasets, { stacked = false, horizontal = false } = {}) {
  return chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: datasets.map((d) => ({
        label: d.label, data: d.data, backgroundColor: d.color || COLORS.primary,
        borderRadius: 6, maxBarThickness: 28,
      })),
    },
    options: {
      indexAxis: horizontal ? 'y' : 'x',
      // Horizontal bars swap the axes: the numbers are then on x
      scales: horizontal
        ? { x: { ...axes.y, stacked }, y: { ...axes.x, stacked } }
        : { x: { ...axes.x, stacked }, y: { ...axes.y, stacked } },
      plugins: { legend: { display: datasets.length > 1, position: 'bottom', labels: { usePointStyle: true, boxWidth: 8 } } },
    },
  });
}

/** Doughnut chart. colors: one colour per slice. */
export function donutChart(canvas, labels, data, colors) {
  return chart(canvas, {
    type: 'doughnut',
    data: { labels, datasets: [{ data, backgroundColor: colors, borderWidth: 0, hoverOffset: 6 }] },
    options: {
      cutout: '70%',
      plugins: { legend: { display: true, position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, padding: 14 } } },
    },
  });
}
