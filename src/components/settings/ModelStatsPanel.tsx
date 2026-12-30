import { useEffect, useState } from 'react';
import { Activity, Trash2 } from 'lucide-react';
import {
  averageLatencyMs,
  clearModelStats,
  getModelStats,
  subscribeModelStats,
  successRate,
  type ModelStat,
} from '../../lib/modelStats';
import { Button } from '../ui/Button';

export function ModelStatsPanel() {
  const [stats, setStats] = useState<ModelStat[]>([]);
  const refresh = () => setStats(getModelStats());
  useEffect(() => {
    refresh();
    return subscribeModelStats(refresh);
  }, []);

  return (
    <div className="rounded-xl border border-line bg-panel/40 p-3.5" data-model-stats>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-2">
            <Activity className="h-3.5 w-3.5 text-accent" />
            Rendimiento local de modelos
          </p>
          <p className="mt-1 max-w-[560px] text-[11.5px] leading-relaxed text-ink-4">
            Latencia, tasa de éxito, tokens y coste estimado por modelo. Se calcula y guarda solo en
            este dispositivo; no se envía telemetría.
          </p>
        </div>
        {stats.length > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              clearModelStats();
              refresh();
            }}
            className="h-7 rounded-lg px-2.5 text-[11px]"
          >
            <Trash2 className="h-3 w-3" />
            Limpiar métricas
          </Button>
        ) : null}
      </div>
      {stats.length === 0 ? (
        <p className="mt-3 rounded-lg border border-dashed border-line-strong bg-canvas/40 px-3 py-3 text-[11.5px] text-ink-4">
          Aún no hay llamadas registradas. Cuando el router use tus proveedores verás aquí la
          latencia media y la tasa de éxito por modelo.
        </p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left">
            <thead>
              <tr className="border-b border-line font-mono text-[8.5px] uppercase tracking-[0.1em] text-ink-4">
                <th className="py-2 pr-2 font-medium">Modelo</th>
                <th className="px-2 py-2 font-medium">Peticiones</th>
                <th className="px-2 py-2 font-medium">Éxito</th>
                <th className="px-2 py-2 font-medium">Latencia media</th>
                <th className="px-2 py-2 font-medium">Tokens</th>
                <th className="py-2 pl-2 font-medium">Coste est.</th>
              </tr>
            </thead>
            <tbody>
              {stats.slice(0, 12).map((stat) => (
                <tr
                  key={`${stat.accountId}::${stat.model}`}
                  className="border-b border-line/60 text-[11.5px] text-ink-2 last:border-b-0"
                >
                  <td className="max-w-[220px] py-2 pr-2">
                    <p className="truncate font-mono text-[10.5px] text-ink-2" title={stat.model}>
                      {stat.model}
                    </p>
                    <p className="truncate text-[10px] text-ink-4">{stat.accountName}</p>
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums text-ink-3">{stat.requests}</td>
                  <td className="px-2 py-2 font-mono tabular-nums text-ink-3">
                    {successRate(stat)}%
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums text-ink-3">
                    {averageLatencyMs(stat)} ms
                  </td>
                  <td className="px-2 py-2 font-mono tabular-nums text-ink-3">
                    {stat.inputTokens + stat.outputTokens}
                  </td>
                  <td className="py-2 pl-2 font-mono tabular-nums text-ink-3">
                    {stat.estimatedCostUsd > 0 ? `$${stat.estimatedCostUsd.toFixed(4)}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
