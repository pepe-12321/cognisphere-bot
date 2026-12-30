import { invokeTauri, isTauri } from './tauri';

export interface LocalModel {
  id: string;
  name: string;
  sizeBytes?: number | null;
}

export interface LocalServer {
  available: boolean;
  baseUrl: string;
  models: LocalModel[];
  error?: string | null;
}

export interface HardwareInfo {
  cpuCores: number;
  totalMemoryMb: number;
  platform: string;
}

export interface LocalModelsReport {
  ollama: LocalServer;
  lmStudio: LocalServer;
  hardware: HardwareInfo;
}

function emptyReport(error: string): LocalModelsReport {
  return {
    ollama: { available: false, baseUrl: 'http://127.0.0.1:11434', models: [], error },
    lmStudio: { available: false, baseUrl: 'http://127.0.0.1:1234', models: [], error },
    hardware: { cpuCores: 1, totalMemoryMb: 0, platform: 'unknown' },
  };
}

export async function detectLocalModels(): Promise<LocalModelsReport> {
  if (isTauri()) {
    try {
      const report = await invokeTauri<LocalModelsReport>('detect_local_models');
      return {
        ollama: {
          ...report.ollama,
          models: Array.isArray(report.ollama?.models) ? report.ollama.models : [],
        },
        lmStudio: {
          ...report.lmStudio,
          models: Array.isArray(report.lmStudio?.models) ? report.lmStudio.models : [],
        },
        hardware: report.hardware ?? { cpuCores: 1, totalMemoryMb: 0, platform: 'unknown' },
      };
    } catch (error) {
      return emptyReport(error instanceof Error ? error.message : 'No se pudieron detectar modelos locales.');
    }
  }
  // Desarrollo en navegador: intenta localhost directamente (sujeto a CORS).
  const probe = async (baseUrl: string, path: string, key: 'models' | 'data'): Promise<LocalServer> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1200);
      const response = await fetch(`${baseUrl}${path}`, { signal: controller.signal });
      clearTimeout(timer);
      if (!response.ok) {
        return { available: false, baseUrl, models: [], error: `HTTP ${response.status}` };
      }
      const payload = (await response.json()) as Record<string, unknown>;
      const raw = Array.isArray(payload[key]) ? (payload[key] as Array<Record<string, unknown>>) : [];
      const models = raw
        .map((item) => String(item.name ?? item.id ?? '').trim())
        .filter(Boolean)
        .map((id) => ({ id, name: id }));
      return { available: true, baseUrl, models };
    } catch {
      return { available: false, baseUrl, models: [], error: 'No está en ejecución o no responde en localhost.' };
    }
  };
  const [ollama, lmStudio] = await Promise.all([
    probe('http://127.0.0.1:11434', '/api/tags', 'models'),
    probe('http://127.0.0.1:1234', '/v1/models', 'data'),
  ]);
  return {
    ollama,
    lmStudio,
    hardware: {
      cpuCores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1,
      totalMemoryMb:
        typeof navigator !== 'undefined'
          ? Math.round(((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 0) * 1024)
          : 0,
      platform: 'browser',
    },
  };
}

export function formatBytes(value: number | null | undefined): string {
  if (!value || value <= 0) return '';
  const gb = value / 1_073_741_824;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  const mb = value / 1_048_576;
  return `${Math.round(mb)} MB`;
}

export function recommendLocalPreset(report: LocalModelsReport): 'ollama' | 'lmstudio' | null {
  if (report.ollama.available && report.ollama.models.length > 0) return 'ollama';
  if (report.lmStudio.available && report.lmStudio.models.length > 0) return 'lmstudio';
  if (report.ollama.available) return 'ollama';
  if (report.lmStudio.available) return 'lmstudio';
  return null;
}

export function localModelIds(server: LocalServer): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const model of server.models) {
    const id = model.id.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result.slice(0, 30);
}
